#!/usr/bin/env node
/**
 * Layout + accessibility sweep (Playwright + axe-core).
 *
 *   node scripts/verify-layout.mjs [--url http://localhost:5190] [--widths 320,390,1280]
 *        [--themes light,dark] [--panes myday,goals,tasks,calendar,counters,coins,plans]
 *        [--shots docs/design-shots/p3/run] [--landscape] [--zoom]
 *
 * Point it at a SCRATCH dev server (WHATCHADOIN_STATE_PATH=<copy> pnpm dev --port 5190),
 * never at the server that holds your real file: it clicks around but does not save.
 * Needs `playwright` (local or global) and `axe-core` (local, global, AXE_PATH, or CDN fallback).
 * Exit code 1 when any serious/critical axe violation, horizontal page overflow, or target < 24px is found.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const URL_ = arg('url', 'http://localhost:5190');
const WIDTHS = String(arg('widths', '320,360,390,430,768,1024,1440')).split(',').map(Number);
const THEMES = String(arg('themes', 'light,dark')).split(',');
const PANES = String(arg('panes', 'myday,goals,tasks,calendar,counters,coins,plans')).split(',');
const SHOTS = arg('shots', '');
const LANDSCAPE = process.argv.includes('--landscape');
const ZOOM = process.argv.includes('--zoom');
const FLOWS = process.argv.includes('--flows');
const KEYS = process.argv.includes('--keyboard');

function load(name) {
    try { return require(name); } catch { /* try global */ }
    const root = execSync('npm root -g').toString().trim();
    return require(path.join(root, name));
}
const { chromium } = load('playwright');

async function axeSource() {
    if (process.env.AXE_PATH) return fs.readFileSync(process.env.AXE_PATH, 'utf8');
    try { return fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { /* next */ }
    try { return fs.readFileSync(path.join(execSync('npm root -g').toString().trim(), 'axe-core/axe.min.js'), 'utf8'); } catch { /* next */ }
    const r = await fetch('https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.2/axe.min.js');
    return r.text();
}

/** Runs in the page. Returns structural findings. */
function pageChecks() {
    const out = { overflowX: 0, offscreen: [], tiny: [], small: [], truncated: [], overlaps: [] };
    const vw = document.documentElement.clientWidth;
    out.overflowX = Math.max(0, document.documentElement.scrollWidth - vw);
    const vis = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (!(r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0' && !el.closest('[aria-hidden="true"],[inert]'))) return false;
        // scrolled out of view inside a clipping ancestor: not on screen, so not a layout problem
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const o = getComputedStyle(p);
            if (/(hidden|auto|scroll|clip)/.test(o.overflowY + o.overflowX)) {
                const pr = p.getBoundingClientRect();
                if (r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1 || r.right <= pr.left + 1 || r.left >= pr.right - 1) return false;
            }
        }
        return true;
    };
    const label = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label').slice(0, 24)}]` : (el.textContent || '').trim().slice(0, 18) ? `"${(el.textContent || '').trim().slice(0, 18)}"` : ''}`;
    const inScrollX = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return true; } return false; };
    const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=option], [tabindex]:not([tabindex="-1"])';
    const scope = document.querySelector('[role=dialog]') || document.querySelector('.more-sheet') || document; // an open overlay is checked on its own
    const els = [...scope.querySelectorAll(sel)].filter(vis);
    for (const el of els) {
        const r = el.getBoundingClientRect();
        if (el.matches('a[href]') && el.closest('p, li, td')) { if (r.right > vw + 1 && !inScrollX(el)) out.offscreen.push(label(el)); continue; } // 2.5.8: links inside running text are exempt
        if ((r.right > vw + 1 || r.left < -1) && !inScrollX(el)) out.offscreen.push(label(el));
        const hit = (el.matches('input[type=checkbox],input[type=radio]') && el.closest('label')) ? el.closest('label').getBoundingClientRect() : r;
        if (hit.width < 24 || hit.height < 24) out.tiny.push(`${label(el)} ${Math.round(hit.width)}x${Math.round(hit.height)}`);
        else if (hit.width < 44 || hit.height < 44) out.small.push(`${label(el)} ${Math.round(hit.width)}x${Math.round(hit.height)}`);
    }
    for (const el of scope.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && vis(el) && !el.title && !el.closest('[title]')) out.truncated.push(label(el));
    }
    const top = els.filter((e) => !e.closest('.tab-btn-fab') || true).slice(0, 400);
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
        const a = top[i], b = top[j];
        if (a.contains(b) || b.contains(a)) continue;
        if (/tab-btn/.test(String(a.className) + String(b.className))) continue; // content scrolling under the bar is normal; see the scroll-end check
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 4 && h > 4 && (w * h) / Math.min(ra.width * ra.height, rb.width * rb.height) > 0.3) out.overlaps.push(`${label(a)} x ${label(b)}`);
    }
    return out;
}

async function openPane(page, pane, width) {
    const wide = width >= 1180;
    const labelOf = { myday: 'My Day', goals: 'Goals', tasks: 'Tasks', calendar: 'Calendar' };
    if (wide) return; // all panes are on screen; the sweep covers the whole window
    const nav = page.locator('nav.mobile-tab-bar');
    if (labelOf[pane]) { await nav.getByRole('button', { name: labelOf[pane] }).first().click(); }
    else {
        await nav.getByRole('button', { name: /More|Counters|Coins|Plans/ }).last().click();
        await page.getByRole('menuitem', { name: new RegExp(`^${pane}`, 'i') }).click();
    }
    await page.waitForTimeout(350);
}

async function launch() {
    try { return await chromium.launch(); } catch (e) {
        // Playwright build and installed browser differ: use any Chromium found in the cache (or CHROMIUM_PATH).
        const cache = path.join(process.env.HOME || '', 'Library/Caches/ms-playwright');
        const found = process.env.CHROMIUM_PATH || (fs.existsSync(cache) ? execSync(`find "${cache}" -type f \\( -name chrome-headless-shell -o -name "Google Chrome for Testing" -o -name Chromium \\) | head -1`).toString().trim() : '');
        if (!found) throw e;
        return chromium.launch({ executablePath: found });
    }
}

/** Overlays and forms: each one opens, is checked like a pane, then Escape must close it and return focus. */
const FLOW_DEFS = [
    { name: 'header-menu', narrowOnly: true, pane: 'goals', open: (p) => p.getByRole('button', { name: 'Menu', exact: true }).click(), sel: '#header-controls.open' },
    { name: 'more-sheet', pane: 'goals', open: (p) => p.locator('nav.mobile-tab-bar').getByRole('button', { name: /^More/ }).click(), sel: '.more-sheet', narrowOnly: true },
    { name: 'add-goal-dialog', pane: 'goals', open: (p) => p.getByRole('button', { name: 'Add goal' }).click(), sel: '[role=dialog]', narrowOnly: true },
    { name: 'habits-drawer', pane: 'goals', open: async (p) => { await p.locator('nav.mobile-tab-bar').getByRole('button', { name: /^More/ }).click(); await p.getByRole('menuitem', { name: /^Habits/ }).click(); }, sel: '.right-pane.drawer-open', narrowOnly: true },
    { name: 'edit-goal-dialog', pane: 'goals', open: (p) => p.getByRole('button', { name: /^Edit /, exact: false }).first().click(), sel: '[role=dialog]', narrowOnly: true },
    { name: 'settings-dialog', pane: 'goals', open: (p) => p.getByRole('button', { name: 'Open sync settings' }).click(), sel: '[role=dialog]' },
    { name: 'routine-picker', pane: 'goals', open: (p) => p.locator('.header-center-wrapper button').first().click(), sel: '[role=listbox],[role=menu],.dropdown-menu,[role=dialog]' },
    { name: 'add-counter-dialog', narrowOnly: true, pane: 'counters', open: (p) => p.getByRole('button', { name: /Add counter/i }).first().click(), sel: '[role=dialog]' },
];

async function runFlows(page, size, theme, results, axeFn) {
    for (const f of FLOW_DEFS) {
        if (f.narrowOnly && size.w >= 1180) continue;
        const rec = { size: size.tag, theme, pane: 'flow:' + f.name };
        try {
            await page.goto(URL_, { waitUntil: 'networkidle' });
            await page.waitForTimeout(400);
            await page.addScriptTag({ content: await axeSource() });
            await openPane(page, f.pane, size.w);
            const opener = f.open(page);
            await opener;
            await page.waitForTimeout(450);
            const found = await page.locator(f.sel).first().isVisible().catch(() => false);
            if (!found) { rec.error = 'overlay did not open (selector ' + f.sel + ')'; results.push({ ...rec, fail: true }); continue; }
            const axe = await axeFn();
            const checks = await page.evaluate(pageChecks);
            const bad = axe.filter((v) => v.impact === 'serious' || v.impact === 'critical');
            const dlg = await page.evaluate(() => {
                const d = document.querySelector('[role=dialog]');
                if (!d) return null;
                return { modal: d.getAttribute('aria-modal') === 'true', named: !!(d.getAttribute('aria-label') || d.getAttribute('aria-labelledby')), focusInside: d.contains(document.activeElement), fits: (() => { const r = d.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1; })() };
            });
            const problems = [];
            if (dlg) {
                if (!dlg.modal) problems.push('dialog lacks aria-modal');
                if (!dlg.named) problems.push('dialog has no accessible name');
                if (!dlg.focusInside) problems.push('focus not moved into dialog');
                if (!dlg.fits) problems.push('dialog exceeds viewport');
            }
            await page.keyboard.press('Escape');
            await page.waitForTimeout(350);
            const still = await page.locator(f.sel).first().isVisible().catch(() => false);
            if (still) problems.push('Escape did not close it');
            if (dlg && !still) {
                const back = await page.evaluate(() => document.activeElement && document.activeElement !== document.body);
                if (!back) problems.push('focus not returned after close');
            }
            const fail = bad.length > 0 || checks.overflowX > 0 || checks.tiny.length > 0 || problems.length > 0;
            results.push({ ...rec, fail, axeSeriousCritical: bad, axeOther: axe.filter((v) => !bad.includes(v)), ...checks, problems, errors: [] });
            if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `flow-${f.name}-${size.tag}-${theme}.png`) });
        } catch (e) { results.push({ ...rec, fail: true, error: e.message.split('\n')[0] }); }
    }
}


/** Tab through a pane: focus must be visible (2.4.7), not hidden under a bar (2.4.11), and never trapped (2.1.2). */
async function keyboardWalk(page, steps = 70) {
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); window.scrollTo(0, 0); });
    const seen = new Map();
    const problems = [];
    for (let i = 0; i < steps; i++) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), cy = Math.min(Math.max(r.top + Math.min(r.height / 2, 10), 1), innerHeight - 1);
            const top = document.elementFromPoint(cx, cy);
            const visibleRing = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none') || el.matches('input[type=checkbox],input[type=radio]');
            const label = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''}[${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20)}]`;
            return { label, hidden: !!top && top !== el && !el.contains(top) && !top.contains(el), visibleRing, offscreen: r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth, w: r.width, h: r.height };
        });
        if (!info) continue;
        seen.set(info.label, (seen.get(info.label) || 0) + 1);
        if (info.hidden) problems.push('focus obscured: ' + info.label);
        if (!info.visibleRing && info.w > 0) problems.push('no focus indicator: ' + info.label);
        if (info.offscreen) problems.push('focus offscreen: ' + info.label);
    }
    if (seen.size < 4 && steps >= 40) problems.push('possible keyboard trap (only ' + seen.size + ' distinct stops)');
    return [...new Set(problems)].slice(0, 8);
}

const browser = await launch();
const axeJs = await axeSource();
const results = [];
let failures = 0;
const sizes = WIDTHS.map((w) => ({ w, h: w >= 1024 ? 900 : 800, tag: String(w) }));
if (LANDSCAPE) sizes.push({ w: 844, h: 390, tag: '844x390' }, { w: 667, h: 375, tag: '667x375' });

for (const size of sizes) for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, colorScheme: theme, deviceScaleFactor: 1, hasTouch: size.w < 1024, reducedMotion: 'reduce' });
    await ctx.addInitScript((t) => { try { localStorage.setItem('whatchadoin_theme', t); } catch { /* ignore */ } }, theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/sync-config|favicon|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 160)); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 160)));
    await page.goto(URL_, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await page.addScriptTag({ content: axeJs });
    const panes = size.w >= 1180 ? ['all'] : PANES;
    for (const pane of panes) {
        try { await openPane(page, pane, size.w); } catch (e) { results.push({ size: size.tag, theme, pane, error: 'cannot open pane: ' + e.message.split('\n')[0] }); failures++; continue; }
        const axe = await page.evaluate(async () => {
            const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
            return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(' ').slice(0, 90), html: v.nodes.slice(0, 3).map((n) => n.html.slice(0, 140)) }));
        });
        const checks = await page.evaluate(pageChecks);
        const keyboard = KEYS ? await keyboardWalk(page) : [];
        const bad = axe.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        const fail = bad.length > 0 || checks.overflowX > 0 || checks.tiny.length > 0 || checks.offscreen.length > 0 || keyboard.length > 0;
        if (fail) failures++;
        results.push({ size: size.tag, theme, pane, fail, axeSeriousCritical: bad, axeOther: axe.filter((v) => !bad.includes(v)), ...checks, problems: keyboard, errors: [...errors] });
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${pane}-${size.tag}-${theme}.png`) }); }
    }
    if (FLOWS) {
        const axeFn = () => page.evaluate(async () => {
            const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
            return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(' ').slice(0, 90), html: v.nodes.slice(0, 3).map((n) => n.html.slice(0, 140)) }));
        });
        if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
        await runFlows(page, size, theme, results, axeFn);
    }
    if (ZOOM && size.w === 320) {
        // 200% text enlargement: root font-size doubled, plus WCAG 1.4.12 text-spacing override.
        await page.addStyleTag({ content: 'html{font-size:200% !important} *{line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important}' });
        await page.waitForTimeout(300);
        const c = await page.evaluate(pageChecks);
        results.push({ size: '320+200%text+spacing', theme, pane: 'current', overflowX: c.overflowX, offscreen: c.offscreen, fail: c.overflowX > 0 });
    }
    await ctx.close();
}
await browser.close();

for (const r of results) {
    const flag = r.fail ? 'FAIL' : 'ok  ';
    console.log(`${flag} ${String(r.size).padEnd(8)} ${r.theme.padEnd(5)} ${String(r.pane).padEnd(9)} axe(s/c)=${r.axeSeriousCritical?.length ?? '-'} overflowX=${r.overflowX ?? '-'} tiny<24=${r.tiny?.length ?? '-'} small<44=${r.small?.length ?? '-'} offscreen=${r.offscreen?.length ?? '-'} trunc=${r.truncated?.length ?? '-'} overlap=${r.overlaps?.length ?? '-'} errs=${r.errors?.length ?? 0}`);
    if (r.error) console.log('     ' + r.error);
    for (const x of r.problems || []) console.log('     problem: ' + x);
    for (const v of r.axeSeriousCritical || []) { console.log(`     axe ${v.impact} ${v.id} x${v.n}  ${v.sample}`); if (process.argv.includes('--verbose')) for (const h of v.html || []) console.log('        ' + h); }
    if (process.argv.includes('--verbose')) {
        for (const k of ['tiny', 'offscreen', 'truncated', 'overlaps', 'errors']) for (const x of (r[k] || []).slice(0, 6)) console.log(`     ${k}: ${x}`);
        for (const v of r.axeOther || []) console.log(`     axe(minor) ${v.impact} ${v.id} x${v.n}`);
    }
}
fs.writeFileSync(arg('out', path.join(process.cwd(), 'verify-layout-result.json')), JSON.stringify(results, null, 1));
failures = results.filter((r) => r.fail).length;
console.log(`\n${results.length} checks, ${failures} failing. Full detail: verify-layout-result.json (use --verbose for per-item lists)`);
process.exit(failures ? 1 : 0);
