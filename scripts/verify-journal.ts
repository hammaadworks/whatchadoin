// The journal blends with Obsidian Daily Notes (D135, D136). Real code paths only: the plugin class on the in-memory
// vault (scripts/_fake-vault.ts), the app's journal store over the plugin's bridge methods, the MCP's on-disk store in a
// temp vault, and the shared journal tools. Fixtures only; the real vault is never read. Run: pnpm test:journal
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeBrowser, ok, passedCount } from './_harness.ts';
import { loadPlugin } from './_fake-vault.ts';
import { appendToJournalSection, dailyNotePath, fillDailyTemplate, holdsJournal, journalModeOf, journalSection, readDailyNotes, englishFormatter } from '../src/utils/dailyNotes.ts';
import { formatMoment } from '../src/utils/momentFormat.ts';
import { createDefaultState } from '../src/utils/loadState.ts';
import { journalTools } from '../src/tools/journal.ts';
import { journalText, missedText } from '../src/utils/journal.ts';
import { vaultJournal } from '../mcp-server/vaultNotes.ts';
import moment from '../obsidian-plugin/node_modules/moment/moment.js';

const core = (on: boolean) => JSON.stringify({ 'file-explorer': true, 'daily-notes': on, templates: true });
const dnJson = (o: object) => JSON.stringify(o);

// ---------- 1. reading Obsidian's setup ----------
{
    assert.deepEqual(readDailyNotes({}), { enabled: false, settings: { folder: '', format: 'YYYY-MM-DD', template: '', source: 'daily-notes' } }, 'no config: documented defaults, off');
    assert.equal(readDailyNotes({ corePlugins: core(true) }).enabled, true, 'core Daily Notes on (object form)');
    assert.equal(readDailyNotes({ corePlugins: core(false) }).enabled, false);
    assert.equal(readDailyNotes({ corePlugins: '["daily-notes","graph"]' }).enabled, true, 'older list form');
    assert.equal(readDailyNotes({ corePlugins: '{broken' }).enabled, false, 'unreadable = off');
    assert.deepEqual(readDailyNotes({ corePlugins: core(true), dailyNotes: dnJson({ folder: ' Daily ', format: 'DD-MM-YYYY', template: 'Templates/Day' }) }).settings,
        { folder: 'Daily', format: 'DD-MM-YYYY', template: 'Templates/Day', source: 'daily-notes' });
    assert.equal(readDailyNotes({ dailyNotes: dnJson({ format: '' }) }).settings.format, 'YYYY-MM-DD', 'empty format = default');
    // Periodic Notes 0.0.17 (store version): daily.enabled; its settings win
    const p17 = dnJson({ daily: { enabled: true, folder: 'Journal/Daily', format: 'YYYY/MM/YYYY-MM-DD', template: 'T/daily.md' }, weekly: { enabled: false } });
    assert.deepEqual(readDailyNotes({ corePlugins: core(false), communityPlugins: '["periodic-notes"]', periodicNotes: p17, dailyNotes: dnJson({ folder: 'X' }) }),
        { enabled: true, settings: { folder: 'Journal/Daily', format: 'YYYY/MM/YYYY-MM-DD', template: 'T/daily.md', source: 'periodic-notes' } });
    assert.equal(readDailyNotes({ communityPlugins: '[]', periodicNotes: p17 }).enabled, false, 'Periodic Notes installed but not enabled: ignored');
    assert.equal(readDailyNotes({ corePlugins: core(true), communityPlugins: '["periodic-notes"]', periodicNotes: dnJson({ daily: { enabled: false, folder: 'P' } }), dailyNotes: dnJson({ folder: 'Core' }) }).settings.folder, 'Core', 'its daily off: core settings');
    // Periodic Notes 1.0 beta (GitHub main): calendar sets
    const p1 = dnJson({ activeCalendarSet: 'b', calendarSets: [{ id: 'a', day: { enabled: true, folder: 'A' } }, { id: 'b', day: { enabled: true, folder: 'B', format: 'YYYYMMDD', templatePath: 'tpl' } }] });
    assert.deepEqual(readDailyNotes({ communityPlugins: '["periodic-notes"]', periodicNotes: p1 }).settings, { folder: 'B', format: 'YYYYMMDD', template: 'tpl', source: 'periodic-notes' });
    assert.deepEqual([journalModeOf('month', true), journalModeOf('daily', false), journalModeOf(null, true), journalModeOf(undefined, false)], ['month', 'daily', 'daily', 'month']);
}
ok('setup: core Daily Notes on/off (object and list form), absent config → defaults, Periodic Notes 0.0.17 and 1.0 shapes win when on; mode default');

// ---------- 2. paths from formats ----------
{
    const d = new Date(2026, 11, 23);
    const cases: Array<[string, string, string]> = [
        ['', 'YYYY-MM-DD', '2026-12-23.md'],
        ['Daily', 'DD-MM-YYYY', 'Daily/23-12-2026.md'],
        ['Journal/', 'YYYY/MM/YYYY-MM-DD', 'Journal/2026/12/2026-12-23.md'],
        ['', '[Journal] YYYY-MM-DD', 'Journal 2026-12-23.md'],
        ['./Days', 'YYYY/MMMM/YYYY-MMM-DD', 'Days/2026/December/2026-Dec-23.md'],
        ['', 'dddd, MMMM Do YYYY', 'Wednesday, December 23rd 2026.md'],
    ];
    for (const [folder, format, want] of cases) {
        assert.equal(dailyNotePath(folder, englishFormatter(d, format)!), want, format);
        assert.equal(dailyNotePath(folder, moment(d).format(format)), want, `${format}: Obsidian's moment names it the same`);
    }
    assert.equal(dailyNotePath('../out', '2026-12-23'), null, 'never leaves the vault');
    // the MCP's formatter against real moment: many formats, every ~3 days over 32 years (week years and leap days included)
    const formats = ['YYYY-MM-DD', 'DD-MM-YYYY', 'YYYY/MM/YYYY-MM-DD', '[Journal] YYYY-MM-DD', 'YYYY/MMMM/YYYY-MMM-DD', 'dddd, MMMM Do YYYY', 'gggg-[W]ww', 'GGGG-[W]WW', 'YY.M.D ddd dd do',
        'Q Qo DDD DDDD DDDo Mo e E w wo W Wo', 'H HH h hh k kk m mm s ss a A Hmm hmm Hmmss', '\\Y\\Y YYYY T', 'X x', 'Y', '[a] [[b]] YYYY'];
    let compared = 0;
    for (let t = Date.UTC(1999, 11, 20); t < Date.UTC(2032, 0, 5); t += 86_400_000 * 3 + 3_700_000) {
        const at = new Date(t);
        for (const f of formats) { compared++; assert.deepEqual(englishFormatter(at, f), moment(at).format(f), `${f} on ${at.toISOString()}`); }
    }
    assert.ok(compared > 50_000);
    assert.deepEqual(formatMoment(d, 'LL'), { ok: false, token: 'LL' }, 'a locale long-date token is reported, not guessed');
}
ok('paths: YYYY-MM-DD, DD-MM-YYYY, YYYY/MM/YYYY-MM-DD, [literal] text, names; the same as moment; never outside the vault');

// ---------- 3. the section: append, create, never touch the user's text ----------
{
    const entry = '### 9:14 pm · Trains\nA good day.';
    assert.equal(appendToJournalSection('', entry), '## whatchadoin\n\n### 9:14 pm · Trains\nA good day.\n', 'empty note');
    const mine = '---\ntags: [daily]\n---\n# Wed 23\n\nMy own words.\n\n## Tasks\n- [ ] call\n';
    const added = appendToJournalSection(mine, entry);
    assert.ok(added.startsWith(mine), 'a new section goes at the end; everything before is byte for byte');
    assert.equal(added, `${mine}\n## whatchadoin\n\n${entry}\n`);
    const second = appendToJournalSection(added, '### 10:00 pm\nLater.');
    assert.ok(second.startsWith(mine) && second.endsWith(`${entry}\n\n### 10:00 pm\nLater.\n`), 'the next entry joins the section');
    // a section in the middle: the entry goes before the next heading of the same or higher level; the rest is untouched
    const middle = '# Day\n\n## whatchadoin\n\n### 8:00 am\nFirst.\n\n### Sub of mine\nstays in\n\n## Evening\nMy evening notes.\n\n```\n## whatchadoin\n```\n';
    const out = appendToJournalSection(middle, entry);
    const cut = middle.indexOf('## Evening');
    assert.ok(out.startsWith(middle.slice(0, middle.indexOf('stays in') + 'stays in'.length)), 'before: byte for byte');
    assert.ok(out.endsWith(middle.slice(cut)), 'after the section: byte for byte (a fenced "## whatchadoin" is not the section)');
    assert.ok(out.includes(`stays in\n\n${entry}\n\n## Evening`));
    assert.equal(journalSection(out), `### 8:00 am\nFirst.\n\n### Sub of mine\nstays in\n\n${entry}`);
    assert.equal(journalSection(mine), null);
    assert.ok(holdsJournal(out) && !holdsJournal(mine) && !holdsJournal('```\n## whatchadoin\n```'));
    // template filled the way Obsidian's Daily Notes does it
    const now = new Date(2026, 11, 23, 7, 5, 9);
    const tpl = '# {{date}} / {{title}}\nmade {{time}}\n{{date:dddd D MMMM}} · {{date+1d:YYYY-MM-DD}} · {{time:HH:mm:ss}}\n← {{yesterday}} | {{tomorrow}} →\n{{unknown}}';
    for (const fmt of [englishFormatter, (x: Date, f: string) => moment(x).format(f)]) {
        assert.equal(fillDailyTemplate(tpl, '2026-12-23', now, 'DD-MM-YYYY', fmt),
            '# 23-12-2026 / 23-12-2026\nmade 07:05\nWednesday 23 December · 2026-12-24 · 07:05:09\n← 22-12-2026 | 24-12-2026 →\n{{unknown}}');
    }
}
ok('section: added at the end or joined before the next heading; text outside it byte for byte; template variables filled');

// ---------- 4. the plugin on the fake vault ----------
const dailyCfg = { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'Daily', format: 'YYYY/MM/YYYY-MM-DD', template: 'Templates/Day' }) };
{
    const mine = '# My day\n\nWrote this myself.\n\n## Gratitude\n- family\n';
    const { plugin, text } = await loadPlugin({
        'Templates/Day.md': { text: '# {{date:dddd D MMMM}}\n\n## Plan\n' },
        'Daily/2026/12/2026-12-22.md': { text: mine },
    }, {}, dailyCfg);
    const setup = await plugin.journalSetup();
    assert.deepEqual([setup.mode, setup.chosen, setup.dailyNotesOn], ['daily', null, true], 'default: daily notes, because Daily Notes is on');
    const at = new Date(2026, 11, 22, 21, 14);
    let e = journalText('2026-12-22', 'Felt calm.', at, 'Trains');
    const first = await plugin.appendJournal({ title: 'Journal — December 2026', entry: e.month, date: '2026-12-22', dayEntry: e.day });
    assert.equal(first.path, 'Daily/2026/12/2026-12-22.md');
    // D141: entries used to go to the month note; the first one after the switch says where they go now, once
    assert.equal(first.notice, 'Journal entries now go to your daily notes (Daily, named YYYY/MM/YYYY-MM-DD), under "## whatchadoin". Change it in Settings → Journal goes to.');
    assert.equal(plugin.settings.lastJournalMode, 'daily');
    assert.equal(text('Daily/2026/12/2026-12-22.md'), `${mine}\n## whatchadoin\n\n### 9:14 pm · Trains\nFelt calm.\n`, 'their note: only the section added');
    assert.equal(text('whatchadoin_journal/Journal — December 2026.md'), undefined, 'no month note in daily mode');
    // a missing day note is made from the template (folders too), then the entry added
    e = journalText('2026-12-23', 'New day.', at);
    assert.deepEqual(await plugin.appendJournal({ title: 'Journal — December 2026', entry: e.month, date: '2026-12-23', dayEntry: e.day }), { path: 'Daily/2026/12/2026-12-23.md' }, 'no notice the second time');
    assert.equal(text('Daily/2026/12/2026-12-23.md'), '# Wednesday 23 December\n\n## Plan\n\n## whatchadoin\n\n### 9:14 pm\nNew day.\n');
    e = journalText('2027-01-01', 'Year one.', at);
    assert.equal((await plugin.appendJournal({ title: 'Journal — January 2027', entry: e.month, date: '2027-01-01', dayEntry: e.day })).path, 'Daily/2027/01/2027-01-01.md', 'new year folders made');
    assert.deepEqual(await plugin.journalTarget('2026-12-23'), { mode: 'daily', path: 'Daily/2026/12/2026-12-23.md', exists: true });
    assert.deepEqual(await plugin.journalTarget('2026-12-24'), { mode: 'daily', path: 'Daily/2026/12/2026-12-24.md', exists: false });
    // switching to month notes: the next entry goes to the month note; reading covers both
    await plugin.setJournalMode('month');
    e = journalText('2026-12-23', 'Back to the month.', new Date(2026, 11, 23, 22, 0));
    const back = await plugin.appendJournal({ title: 'Journal — December 2026', entry: e.month, date: '2026-12-23', dayEntry: e.day });
    assert.equal(back.path, 'whatchadoin_journal/Journal — December 2026.md');
    assert.match(back.notice, /^Journal entries now go to one note per month \(whatchadoin_journal\)\. Change it in Settings → Journal goes to\.$/, 'switching back says so too');
    assert.equal((await plugin.journalTarget('2026-12-23')).mode, 'month');
    const days = await plugin.journalDays({ from: '2026-12-01', to: '2026-12-31' });
    assert.deepEqual(days.map((d: any) => [d.date, d.note]), [['2026-12-22', 'Daily/2026/12/2026-12-22.md'], ['2026-12-23', 'Daily/2026/12/2026-12-23.md']]);
    assert.equal(days[0].text, '### 9:14 pm · Trains\nFelt calm.', 'only the section is read');
    // an old app build sends only title + entry: the month note, as before
    await plugin.setJournalMode('daily');
    assert.deepEqual(await plugin.appendJournal({ title: 'Journal — December 2026', entry: '### Thu 24 Dec · 8:00 am\nold app' }), { path: 'whatchadoin_journal/Journal — December 2026.md' });

    // the app's journal store over the plugin's bridge methods (as the srcdoc shim relays them), through the shared tools
    fakeBrowser({ host: { memos: {
        journal: (o: any) => plugin.appendJournal(o), journalPath: async (t: string) => { const p = plugin.journalPath(t); return text(p) !== undefined ? p : null; },
        read: async (p: string) => text(p) ?? '', journalDays: (r: any) => plugin.journalDays(r), journalTarget: (d: string) => plugin.journalTarget(d),
    } } });
    const { appJournalStore, missedNotedToday } = await import('../src/services/journalStore.ts');
    const { storageManager } = await import('../src/services/storageManager.ts');
    const st: any = createDefaultState();
    st.routines[0].name = 'Trains';
    st.routines[0].habits = [{ id: 'hb', name: 'Boxing 30m', duration: 30 }, { id: 'hj', name: 'Journal', duration: 5 }];
    st.routines[0].journalHabitId = 'hj';
    storageManager.setState(st, false);
    const env = { store: appJournalStore(), get: () => storageManager.getState() };
    const ctx = { today: '2026-12-23', now: new Date(2026, 11, 23, 23, 30) };
    const added = await journalTools.add_journal_entry(env, { text: 'Night note @Boxing-30m' }, ctx);
    assert.equal(added.result.note, 'Daily/2026/12/2026-12-23.md');
    assert.equal(added.state!.routines[0]!.dailyLogs!['2026-12-23']!.hj, true, 'adding ticks the journal habit, as in month mode');
    // what got in the way, daily form, read back so it is never asked twice
    await env.store.append('2026-12-23', missedText('2026-12-23', new Date(2026, 11, 23, 23, 40), [{ name: 'Boxing 30m', start: 1030, status: 'skipped', reason: 'tired' }], 'Trains'), new Date());
    assert.deepEqual([...await missedNotedToday(storageManager.getState().routines[0]!.name, '2026-12-23')], ['Boxing 30m']);
    const read = (await journalTools.read_journal(env, { month: '2026-12' }, ctx)).result as any;
    assert.deepEqual(read.entries.map((x: any) => [x.date, x.time, x.text || x.missed.map((m: any) => m.reason).join()]), [
        ['2026-12-22', '21:14', 'Felt calm.'],
        ['2026-12-23', '21:14', 'New day.'],
        ['2026-12-23', '22:00', 'Back to the month.'],
        ['2026-12-23', '23:30', 'Night note @Boxing-30m'],
        ['2026-12-23', '23:40', 'tired'],
        ['2026-12-24', '08:00', 'old app'],
    ], 'month note and daily notes merged by date and time');
    assert.deepEqual(read.entries[3].mentions, [{ name: 'Boxing 30m', id: 'hb', kind: 'habit' }]);
    const gist = (await journalTools.read_daily_gist(env, {}, ctx)).result as any;
    assert.equal(gist.journal.note, 'Daily/2026/12/2026-12-23.md');
    assert.equal(gist.journal.today.length, 4, 'today from both: the month entry, then the daily note entries');
}
ok('plugin: daily mode appends under ## whatchadoin (their text kept), makes a missing note from the template, month mode on switch, reads both; app store + shared tools merge by time; journal habit; what got in the way');

// ---------- 5. Public Mode hides daily journal notes everywhere (D136) ----------
{
    const { plugin } = await loadPlugin({
        'Daily/2026-12-22.md': { text: '# Tue\n\nmy plan\n\n## whatchadoin\n\n### 9:00 pm\nsecret feeling', mtime: 50 },
        'Daily/2026-12-21.md': { text: '# Mon\n\njust my plan, no journal', mtime: 60 },
        'whatchadoin_journal/Journal — December 2026.md': { text: 'month secret', mtime: 70 },
        'wiki/feeling.md': { text: 'about feeling', mtime: 80 },
    }, {}, { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'Daily' }) });
    const hide = { hideJournal: true };
    await assert.rejects(plugin.vaultRead({ path: 'Daily/2026-12-22.md', ...hide }), /journal is private/);
    await assert.rejects(plugin.vaultRead({ path: '/daily\\2026-12-22.md'.replace('daily', 'Daily'), ...hide }), /journal is private/);
    assert.equal((await plugin.vaultRead({ path: 'Daily/2026-12-21.md', ...hide })).text, '# Mon\n\njust my plan, no journal', 'a daily note without the section stays readable');
    assert.deepEqual((await plugin.vaultSearch({ query: 'feeling', ...hide })).map((h: any) => h.path), ['wiki/feeling.md']);
    assert.deepEqual((await plugin.vaultSearch({ query: '2026-12-22', ...hide })).map((h: any) => h.path), [], 'not even by name');
    assert.deepEqual(plugin.vaultList({ folder: 'Daily', ...hide }).notes.map((n: any) => n.path), ['Daily/2026-12-21.md']);
    assert.throws(() => plugin.vaultBacklinks({ path: 'Daily/2026-12-22.md', ...hide }), /journal is private/);
    assert.deepEqual((await plugin.vaultChanged({ since: 0, ...hide })).map((n: any) => n.path), ['Daily/2026-12-21.md', 'wiki/feeling.md']);
    assert.equal(plugin.vaultChangedCount({ since: 0, ...hide }), 2);
    assert.equal((await plugin.vaultRead({ path: 'Daily/2026-12-22.md' })).text.includes('secret feeling'), true, 'outside Public Mode it reads as before');
}
ok('Public Mode: notes holding ## whatchadoin are hidden whole from read, search (by text and name), list, backlinks and the rescan; other daily notes stay');

// ---------- 6. the MCP on disk: same setting, same paths, same reading ----------
{
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-journal-'));
    const put = (rel: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), t); };
    const get = (rel: string) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : undefined);
    for (const [k, v] of Object.entries(dailyCfg)) put(k, v);
    put('Templates/Day.md', '# {{date:dddd D MMMM}}\n\n## Plan\n');
    const mine = '# My day\n\nWrote this myself.\n';
    put('Daily/2026/12/2026-12-22.md', mine);
    const store = vaultJournal(root);
    const at = new Date(2026, 11, 22, 21, 14);
    assert.deepEqual(await store.append('2026-12-22', journalText('2026-12-22', 'Felt calm.', at, 'Trains'), at), { note: 'Daily/2026/12/2026-12-22.md' });
    assert.equal(get('Daily/2026/12/2026-12-22.md'), `${mine}\n## whatchadoin\n\n### 9:14 pm · Trains\nFelt calm.\n`);
    await store.append('2026-12-23', journalText('2026-12-23', 'New day.', at), at);
    assert.equal(get('Daily/2026/12/2026-12-23.md'), '# Wednesday 23 December\n\n## Plan\n\n## whatchadoin\n\n### 9:14 pm\nNew day.\n', 'the same note the plugin makes');
    // the same path as the plugin for the same settings, on several formats
    for (const format of ['YYYY-MM-DD', 'DD-MM-YYYY', 'YYYY/MM/YYYY-MM-DD', '[Journal] YYYY-MM-DD', 'gggg-[W]ww-ddd']) {
        const cfg = { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'D', format }) };
        for (const [k, v] of Object.entries(cfg)) put(k, v);
        const { plugin } = await loadPlugin({}, {}, cfg);
        const viaPlugin = (await plugin.appendJournal({ title: 'x', entry: 'm', date: '2026-12-31', dayEntry: '### 1:00 am\nx' })).path;
        assert.equal((await store.append('2026-12-31', { month: 'm', day: '### 1:00 am\nx' }, at)).note, viaPlugin, `${format}: MCP and plugin pick the same note`);
    }
    for (const [k, v] of Object.entries(dailyCfg)) put(k, v);
    // the setting lives in the plugin's data.json: month mode there = month notes here
    put('.obsidian/plugins/whatchadoin/data.json', JSON.stringify({ journalGoesTo: 'month' }));
    assert.equal((await store.append('2026-12-23', journalText('2026-12-23', 'Month now.', new Date(2026, 11, 23, 22, 0)), at)).note, 'whatchadoin_journal/Journal — December 2026.md');
    const env = { store, get: () => createDefaultState() };
    const read = (await journalTools.read_journal(env, { month: '2026-12' }, { today: '2026-12-23' })).result as any;
    assert.deepEqual(read.entries.map((x: any) => x.text), ['Felt calm.', 'New day.', 'Month now.'], 'month and daily merged');
    // a format the MCP cannot name safely: the month note, and it says why
    put('.obsidian/plugins/whatchadoin/data.json', JSON.stringify({ journalGoesTo: 'daily' }));
    put('.obsidian/daily-notes.json', dnJson({ format: 'LL' }));
    const odd = await store.append('2026-12-23', journalText('2026-12-23', 'odd', at), at);
    assert.equal(odd.note, 'whatchadoin_journal/Journal — December 2026.md');
    assert.match(odd.notice!, /month note because the daily note format "LL" uses "LL"/);
    put('.obsidian/daily-notes.json', dnJson({ format: 'YYYY-MMM-DD' }));
    put('.obsidian/plugins/whatchadoin/data.json', JSON.stringify({ journalGoesTo: 'daily', momentLocale: 'fr' }));
    assert.match((await store.append('2026-12-23', journalText('2026-12-23', 'fr', at), at)).notice!, /uses "MMM", which depends on Obsidian's language \("fr"\)/);
    // review 6: en-gb shares English names but starts weeks on Monday: names pass, week tokens are refused with a reason
    put('.obsidian/plugins/whatchadoin/data.json', JSON.stringify({ journalGoesTo: 'daily', momentLocale: 'en-gb' }));
    assert.equal((await store.append('2026-12-23', journalText('2026-12-23', 'gb', at), at)).note, '2026-Dec-23.md');
    put('.obsidian/daily-notes.json', dnJson({ format: 'gggg-[W]ww' }));
    assert.match((await store.append('2026-12-23', journalText('2026-12-23', 'gb week', at), at)).notice!, /uses "gggg", which depends on Obsidian's language \("en-gb"\)/);
    // ...and reading says why the daily notes were skipped instead of "nothing was written"
    const skipped = (await journalTools.read_journal({ store, get: () => createDefaultState() }, { month: '2026-11' }, { today: '2026-12-23' })).result as any;
    assert.match(skipped.notice, /Daily notes were not read because .*"gggg"/);
    assert.match(skipped.message, /^No journal entries could be read from 2026-11 to 2026-11\. Daily notes were not read/);
    put('.obsidian/daily-notes.json', dnJson({ format: 'YYYY-MMM-DD' }));
    put('.obsidian/plugins/whatchadoin/data.json', JSON.stringify({ journalGoesTo: 'daily', momentLocale: 'fr' }));
    put('.obsidian/daily-notes.json', dnJson({ format: 'YYYY-MM-DD' }));
    assert.equal((await store.append('2026-12-23', journalText('2026-12-23', 'fr digits', at), at)).note, '2026-12-23.md', 'digits only: fine in any language');
    // the tool tells the user
    put('.obsidian/daily-notes.json', dnJson({ format: 'LL' }));
    const said = await journalTools.add_journal_entry({ store, get: () => createDefaultState() }, { text: 'via tool' }, { today: '2026-12-23', now: at });
    assert.match(said.result.message as string, /month note because/);
    fs.rmSync(root, { recursive: true, force: true });
}
ok('MCP: same setting (plugin data.json), same .obsidian config, same paths as the plugin, merged reading, falls back to the month note with a plain reason');


// ---------- 7. review fixes (2026-12-23), each on the real code path ----------
{ // review 1: a heading inside an entry can no longer end the section or the entry
    const { parseDayJournal, parseJournal, dayEntries } = await import('../src/utils/journal.ts');
    const at = new Date(2026, 11, 23, 21, 0);
    const e = journalText('2026-12-23', 'Good day\n## Wins\n- shipped\n# Big\n### Mine', at);
    assert.equal(e.day, '### 9:00 pm\nGood day\n#### Wins\n- shipped\n#### Big\n#### Mine', 'level 1-3 headings become level 4');
    let note = appendToJournalSection('# Day\n\n## Evening\nmine\n', e.day);
    note = appendToJournalSection(note, '### 10:00 pm\nNext.');
    assert.ok(note.endsWith('#### Mine\n\n### 10:00 pm\nNext.\n'), 'the next entry lands after the whole first one');
    const read = parseDayJournal(journalSection(note)!, '2026-12-23', []);
    assert.deepEqual(read.map((x) => x.text), ['Good day\n#### Wins\n- shipped\n#### Big\n#### Mine', 'Next.']);
    assert.deepEqual(parseJournal(`${e.month}\n\n${journalText('2026-12-23', 'b', at).month}`, '2026-12', []).map((x) => x.text.split('\n')[0]), ['Good day', 'b'], 'the month form too');
    // an older entry with a "### " line inside is read whole in a daily section
    assert.deepEqual(parseDayJournal('### 8:00 am\nfirst\n### My notes\nstill first\n\n### 9:00 am\nsecond', 'x', []).map((x) => x.text), ['first\n### My notes\nstill first', 'second']);
    assert.equal(dayEntries('### 8:00 am\nfirst\n### My notes\nstill first').length, 1);
}
ok('review 1: headings in an entry become level 4; the section and the entry stay whole; reading keeps odd ### lines');
{ // review 2: an unclosed code fence in an entry is closed; fences follow CommonMark
    const e = journalText('2026-12-23', 'code:\n````js\n## not a heading\n```\nstill code', new Date(2026, 11, 23, 9, 0));
    assert.equal(e.day, '### 9:00 am\ncode:\n````js\n## not a heading\n```\nstill code\n````', 'closed with the same run length; code untouched');
    const mine = '# Day\n\n## whatchadoin\n\n### 8:00 am\nx\n\n## Evening\nmy evening\n';
    let note = appendToJournalSection(mine, e.day);
    note = appendToJournalSection(note, '### 10:00 am\nNext.');
    assert.ok(note.endsWith('\n### 10:00 am\nNext.\n\n## Evening\nmy evening\n'), 'the next entry still goes before my own later section');
    // CommonMark: a closing run shorter than the opening one, or with an info string, does not close
    assert.equal(journalSection('## whatchadoin\n````\n```\n## inside\n````\n## Next\nx'), '````\n```\n## inside\n````');
    assert.equal(journalSection('~~~\n## whatchadoin\n~~~ not closed\n~~~\n## whatchadoin\nmine'), 'mine', 'a fence line with text after it does not close');
}
ok('review 2: an open fence in an entry is closed; fence rules are CommonMark (same char, at least as long, nothing after)');
{ // review 3: units keep their case, as moment: m = minutes, M = months
    const now = new Date(2026, 0, 31, 9, 0);
    const t = '{{date+30m:HH:mm}} {{date+1M:YYYY-MM-DD}} {{date+1Q:YYYY-MM-DD}} {{date+2h:HH:mm}} {{date+1y:YYYY}} {{date+1q:YYYY-MM-DD}} {{date+1D:YYYY-MM-DD}}';
    const want = moment('2026-01-31T09:00:00');
    const exp = [want.clone().add(30, 'm').format('HH:mm'), want.clone().add(1, 'M').format('YYYY-MM-DD'), want.clone().add(1, 'Q').format('YYYY-MM-DD'), want.clone().add(2, 'h').format('HH:mm'), want.clone().add(1, 'y').format('YYYY'), want.clone().add(1, 'q' as any).format('YYYY-MM-DD'), want.clone().add(1, 'D' as any).format('YYYY-MM-DD')].join(' ');
    assert.equal(exp, '09:30 2026-02-28 2026-04-30 11:00 2027 2026-01-31 2026-01-31', 'what moment itself gives');
    assert.equal(fillDailyTemplate(t, '2026-01-31', now, 'YYYY-MM-DD', englishFormatter), exp);
}
ok('review 3: template offsets read units as moment does (m minutes, M months, end-of-month clamp)');
{ // review 4: Windows line endings read the same; "What got in the way" is not asked twice
    const { parseJournal, parseDayJournal, missedNotedOn, missedNotedIn, entriesOn } = await import('../src/utils/journal.ts');
    const at = new Date(2026, 11, 23, 21, 0);
    const miss = missedText('2026-12-23', at, [{ name: 'Boxing 30m', start: 1030, status: 'skipped', reason: 'tired' }], 'Trains');
    const crlf = (x: string) => x.replace(/\n/g, '\r\n');
    const month = crlf(`${journalText('2026-12-23', 'hello', at, 'Trains').month}\n\n${miss.month}\n`);
    assert.equal(parseJournal(month, '2026-12', []).length, 2);
    assert.equal(entriesOn(month, '2026-12-23').length, 2);
    assert.deepEqual([...missedNotedOn(month, '2026-12-23', 'Trains')], ['Boxing 30m']);
    const day = crlf(`# Day\n\n## whatchadoin\n\n${miss.day}\n`);
    const section = journalSection(day)!;
    assert.deepEqual([...missedNotedIn(parseDayJournal(section, '2026-12-23', []), '2026-12-23', 'Trains')], ['Boxing 30m']);
    const added = appendToJournalSection(day, '### 10:00 pm\nnext');
    assert.ok(added.endsWith('\r\n\r\n### 10:00 pm\r\nnext\r\n') && !/[^\r]\n/.test(added), 'a CRLF note stays CRLF');
}
ok('review 4: CRLF notes read in full (month and daily), missed habits read back, CRLF kept on write');
{ // review 5: a note on disk not indexed yet, or differing only in case, is appended to, never created over
    const cfg = { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'Daily' }), 'Daily/2026-12-23.md': '# From iCloud\n' };
    const { plugin, disk, text } = await loadPlugin({}, { lastJournalMode: 'daily' }, cfg);
    assert.deepEqual(await plugin.appendJournal({ title: 'Journal — December 2026', entry: 'm', date: '2026-12-23', dayEntry: '### 9:00 am\nx' }), { path: 'Daily/2026-12-23.md' });
    assert.equal(disk('Daily/2026-12-23.md'), '# From iCloud\n\n## whatchadoin\n\n### 9:00 am\nx\n', 'appended through the adapter');
    assert.equal(text('Daily/2026-12-23.md'), undefined, 'nothing created in the index over it');
    // the month note too
    const m = await loadPlugin({}, {}, { 'whatchadoin_journal/Journal — December 2026.md': 'old month\n' });
    await m.plugin.appendJournal({ title: 'Journal — December 2026', entry: '### Wed 23 Dec · 9:00 am\ny' });
    assert.equal(m.disk('whatchadoin_journal/Journal — December 2026.md'), 'old month\n\n### Wed 23 Dec · 9:00 am\ny\n');
    // case: Obsidian indexed "daily/2026-12-23.md"; Mac file systems ignore case, so it is the same note
    const c = await loadPlugin({ 'daily/2026-12-23.md': { text: '# lower\n' } }, { lastJournalMode: 'daily' }, { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'Daily' }) }, { caseInsensitive: true });
    assert.equal((await c.plugin.appendJournal({ title: 't', entry: 'm', date: '2026-12-23', dayEntry: '### 9:00 am\nz' })).path, 'daily/2026-12-23.md');
    assert.equal(c.text('daily/2026-12-23.md'), '# lower\n\n## whatchadoin\n\n### 9:00 am\nz\n');
    assert.deepEqual((await c.plugin.journalDays({ from: '2026-12-23', to: '2026-12-23' })).map((d: any) => d.note), ['daily/2026-12-23.md'], 'and read back');
    assert.deepEqual(await c.plugin.journalTarget('2026-12-23'), { mode: 'daily', path: 'daily/2026-12-23.md', exists: true });
    // an unindexed day note is read too
    assert.deepEqual((await plugin.journalDays({ from: '2026-12-23', to: '2026-12-23' })).map((d: any) => d.text), ['### 9:00 am\nx']);
}
ok('review 5: plugin appends to an unindexed file through the adapter and to an other-case note; never creates over a file');
{ // review 7: a daily path outside the vault goes to the month note, and says so
    const { plugin } = await loadPlugin({}, { lastJournalMode: 'daily' }, { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: '../outside' }) });
    const r = await plugin.appendJournal({ title: 'Journal — December 2026', entry: 'm', date: '2026-12-23', dayEntry: '### 9:00 am\nx' });
    assert.equal(r.path, 'whatchadoin_journal/Journal — December 2026.md');
    assert.match(r.notice, /^Today's daily note would sit outside the vault \(folder "\.\.\/outside", format "YYYY-MM-DD"\), so this entry went to the month note\./);
    assert.match(r.notice, /Journal entries now go to one note per month/, 'and the mode notice, since entries really go to the month note now');
}
ok('review 7: a daily note outside the vault is never written; the entry goes to the month note with a plain notice');
{ // D141 + review 7 on screen: the app's journal tool shows the plugin's notice as a toast (chat, Talk, WebMCP)
    const { plugin, text } = await loadPlugin({}, {}, dailyCfg);
    const toasts: string[] = [];
    fakeBrowser({ host: { memos: {
        journal: (o: any) => plugin.appendJournal(o), journalPath: async () => null, read: async (p: string) => text(p) ?? '',
        journalDays: (r: any) => plugin.journalDays(r), journalTarget: (d: string) => plugin.journalTarget(d),
    } } });
    (globalThis as any).window.dispatchEvent = (ev: any) => { if (ev.type === 'app:toast') toasts.push(ev.init?.detail?.message); return true; };
    const { executeAppTool } = await import('../src/services/sharedTools.ts');
    const { storageManager } = await import('../src/services/storageManager.ts');
    storageManager.setState(createDefaultState() as any, false);
    const r1 = await executeAppTool('add_journal_entry', { text: 'first after upgrade' });
    assert.match(String(r1.message), /Journal entries now go to your daily notes \(Daily, named YYYY\/MM\/YYYY-MM-DD\)/);
    assert.deepEqual(toasts, ['Journal entries now go to your daily notes (Daily, named YYYY/MM/YYYY-MM-DD), under "## whatchadoin". Change it in Settings → Journal goes to.']);
    await executeAppTool('add_journal_entry', { text: 'second' });
    assert.equal(toasts.length, 1, 'one time only');
}
ok('D141: the first entry after the mode changes shows where entries go now and how to change it, once');
{ // review 10: the MCP reads Obsidian's config from the folder the plugin records
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-cfgdir-'));
    const put = (rel: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), t); };
    put('.config-obs/plugins/whatchadoin/data.json', JSON.stringify({ configDir: '.config-obs', journalFolder: 'J' }));
    put('.config-obs/core-plugins.json', core(true));
    put('.config-obs/daily-notes.json', dnJson({ folder: 'Days', format: 'DD-MM-YYYY' }));
    const at = new Date(2026, 11, 23, 9, 0);
    const store = vaultJournal(root);
    assert.equal((await store.append('2026-12-23', journalText('2026-12-23', 'x', at), at)).note, 'Days/23-12-2026.md');
    const { vaultConfigDir, vaultJournalFolder } = await import('../mcp-server/store.ts');
    assert.deepEqual([vaultConfigDir(root), vaultJournalFolder(root)], ['.config-obs', 'J']);
    // the plugin records it on load
    const { plugin } = await loadPlugin({}, {}, {}, { configDir: '.config-obs' });
    plugin.loadData = async () => ({}); plugin.registerView = () => {}; plugin.addRibbonIcon = () => {}; plugin.addCommand = () => {}; plugin.addSettingTab = () => {};
    plugin.registerEvent = () => {}; plugin.registerInterval = () => 0; (plugin.app as any).vault.on = () => ({}); (plugin.app as any).workspace = { onLayoutReady: () => {}, on: () => ({}) };
    await plugin.onload().catch(() => undefined);
    assert.equal(plugin.settings.configDir, '.config-obs');
    fs.rmSync(root, { recursive: true, force: true });
}
ok('review 10: the plugin records its config folder; the MCP reads Obsidian config, journal folder and settings from it');

{ // re-review N1 (D143): an old month entry that left a fence open does not swallow the entries after it
    const { parseJournal, missedNotedOn, entriesOn, parseDayJournal, dayEntries } = await import('../src/utils/journal.ts');
    const note = '### Sun 6 Dec · 9:00 pm · Trains\nhere is code:\n```\nsnippet\n\n### Mon 7 Dec · 8:00 pm · Trains\nsecond\n\n### Tue 8 Dec · 9:40 pm · Trains · What got in the way\n- Boxing 30m (5:10 pm): skipped, tired\n';
    assert.deepEqual(parseJournal(note, '2026-12', []).map((x) => x.date), ['2026-12-06', '2026-12-07', '2026-12-08']);
    assert.deepEqual([...missedNotedOn(note, '2026-12-08', 'Trains')], ['Boxing 30m'], 'not asked again');
    assert.equal(entriesOn(note, '2026-12-07').length, 1);
    const section = '### 8:00 am\n```\nopen\n### 9:00 am\nsecond';
    assert.deepEqual(parseDayJournal(section, 'x', []).map((x) => x.text), ['```\nopen', 'second']);
    assert.equal(dayEntries(section).length, 2);
}
ok('re-review N1: an entry heading ends a fence an old entry left open (month notes and daily sections)');
{ // re-review N2 (D143): a daily note ending inside an open code block gets it closed before the section
    const mine = '# Day\n```dataview\nTABLE x';
    let note = appendToJournalSection(mine, '### 9:00 am\none');
    note = appendToJournalSection(note, '### 10:00 am\ntwo');
    assert.ok(note.startsWith(mine), 'the text above is byte for byte');
    assert.equal(note, `${mine}\n\`\`\`\n\n## whatchadoin\n\n### 9:00 am\none\n\n### 10:00 am\ntwo\n`);
    assert.equal((note.match(/^## whatchadoin$/gm) ?? []).length, 1, 'one section');
    assert.equal(journalSection(note), '### 9:00 am\none\n\n### 10:00 am\ntwo');
    assert.ok(holdsJournal(note), 'hidden in Public Mode');
    assert.equal(appendToJournalSection('````md\ncode\n', '### 9:00 am\nx'), '````md\ncode\n````\n\n## whatchadoin\n\n### 9:00 am\nx\n', 'same fence, same length');
    // through the real plugin, and Public Mode then hides the note
    const { plugin, text } = await loadPlugin({ 'Daily/2026-12-23.md': { text: mine } }, { lastJournalMode: 'daily' }, { '.obsidian/core-plugins.json': core(true), '.obsidian/daily-notes.json': dnJson({ folder: 'Daily' }) });
    for (const t of ['one', 'two']) await plugin.appendJournal({ title: 't', entry: 'm', date: '2026-12-23', dayEntry: `### 9:00 am\n${t}` });
    assert.equal((text('Daily/2026-12-23.md')!.match(/^## whatchadoin$/gm) ?? []).length, 1);
    assert.equal((await plugin.journalDays({ from: '2026-12-23', to: '2026-12-23' }))[0].text, '### 9:00 am\none\n\n### 9:00 am\ntwo');
    await assert.rejects(plugin.vaultRead({ path: 'Daily/2026-12-23.md', hideJournal: true }), /journal is private/);
}
ok('re-review N2: a note ending inside a code block gets it closed before the section: one section, readable, hidden in Public Mode');

console.log(`\nverify-journal: ${passedCount()} checks passed`);
process.exit(0);
