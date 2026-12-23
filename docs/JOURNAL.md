# The journal and Obsidian Daily Notes (D62b, D135-D137)

I write in the Daily Gist's journal box any number of times a day. Since D135 the journal blends with the daily notes many Obsidian users already keep, instead of competing with them.

## The setting: "Journal goes to"

| Choice | Where each entry goes |
|---|---|
| **Your daily notes** | Under `## whatchadoin` in that day's daily note, as `### 9:14 pm · Trains` (time · routine). A missing day note is made from my own folder, date format and template first. Nothing else in the note changes. |
| **One note per month** (D62b) | `Journal — December 2026` in the plugin's Journal folder, as `### Wed 23 Dec · 9:14 pm · Trains`. |

- One stored value: `journalGoesTo` in the plugin's `data.json` (`.obsidian/plugins/whatchadoin/data.json`), read by the plugin, the app (Settings → General, plugin only) and the MCP server (`--vault`).
- Empty (the default) = follow Obsidian: daily notes while the core Daily Notes plugin is on, or Periodic Notes is on with its daily notes enabled; otherwise month notes. Picking one stores it.
- "What got in the way" (D64) follows the same setting (`### 9:40 pm · Trains · What got in the way`), and is read back from both places so I am never asked twice. Adding an entry ticks the journal habit in both modes.
- **Reading covers both** (read_journal, the Gist, whatchadoin_ai, MCP): month notes and the `## whatchadoin` sections of daily notes in the range, merged by date and time. Switching loses nothing. Only the section is read from a daily note, never my other writing there.
- **The switch is never silent (D141):** the first entry after the mode changes (including when Daily Notes was already on and the plugin updates) shows once where entries go now and "Change it in Settings → Journal goes to".
- **Entries never break the note (D140):** headings in an entry become level 4, an open code fence is closed, Windows line endings read fine, and the plugin appends to a note on disk that Obsidian has not indexed yet (or that differs only in case) instead of creating over it.
- **Migration: none.** Old month notes stay where they are and are read as before.

## Per surface

| Surface | Behaviour |
|---|---|
| Obsidian plugin (Mac, iPhone) | Reads `.obsidian` config through the vault adapter (`app.vault.configDir`), names daily notes with Obsidian's own bundled `moment` (my Obsidian language), writes through the Vault API (`vault.process`, `vault.create`). The Gist title opens today's daily note in daily mode. |
| MCP server (`--vault <root>`) | Reads the same files from the vault's config folder (the one the plugin records as `configDir`, else the hidden folder holding the plugin's data, else `.obsidian`), names daily notes with `src/utils/momentFormat.ts` (moment's tokenizer and English rules, compared with real moment on 57,705 date/format pairs: 0 differences). It falls back to the month note, and says why in the tool's answer, when the format uses a token it does not implement (`LL`, time zones, fractions) or a locale-dependent token while Obsidian runs in another language (the plugin saves `momentLocale` for this; other English locales such as en-gb share the names but not the week rules, so only `w`/`gg`/`e` tokens are refused there). In that same case reading skips those daily notes and the answer says why; the plugin reads everything. |
| Web app | No vault: month notes only, as JSON life memos `journal-YYYY-MM`. The setting is not shown. |

## Public Mode (D108, D131, D136)

The journal is private. In Public Mode every note holding a `## whatchadoin` section is hidden **whole** from whatchadoin_ai's vault tools (read, search by text or name, list, backlinks, the goal rescan), the same as the month notes' folder; daily notes without the section stay visible. The plugin enforces it (Obsidian's index headings, plus the text whenever it reads one); the app refuses a read whose text holds the section as a second check. The journal tools refuse in Public Mode and the Gist shows no journal. The private-memo switch is unaffected.

## Facts from Obsidian (fetched 2026-12-23)

- **Daily notes plugin** ([help: Daily notes](https://obsidian.md/help/plugins/daily-notes), fetched 2026-12-23): settings Date format, New file location, Template file location; notes are named `YYYY-MM-DD` by default; the format is Moment.js and may hold folders (example `YYYY/MMMM/YYYY-MMM-DD` → `2023/January/2023-Jan-01`); the template is used the next time a daily note is created. The page names no defaults for the folder or template and does not say where settings are stored.
- **Templates** ([help: Templates](https://obsidian.md/help/plugins/templates), fetched 2026-12-23): `{{title}}`, `{{date}}` (default `YYYY-MM-DD`), `{{time}}` (default `HH:mm`); a format after a colon, e.g. `{{date:YYYY-MM-DD}}`; `{{date}}` and `{{time}}` also work in Daily notes.
- **How a daily note is made from its template** ([obsidian-daily-notes-interface `src/daily.ts`](https://github.com/liamcain/obsidian-daily-notes-interface/blob/main/src/daily.ts), fetched 2026-12-23; the library says it "mimics the behavior of the daily-notes plugin"): `{{date}}` and `{{title}}` → the note's name (the date in the daily format), `{{time}}` → now as `HH:mm`, `{{date:FORMAT}}` / `{{time:FORMAT}}` with optional offsets like `{{date+1d:…}}` (the note's date at the current clock; no format = the daily format), `{{yesterday}}`, `{{tomorrow}}`. Path = folder + name + `.md`, empty and `.` parts dropped ([`src/vault.ts`](https://github.com/liamcain/obsidian-daily-notes-interface/blob/main/src/vault.ts)). The template is found like a link (`metadataCache.getFirstLinkpathDest`). Default format `YYYY-MM-DD` ([`src/constants.ts`](https://github.com/liamcain/obsidian-daily-notes-interface/blob/main/src/constants.ts)). **Unverified:** this is a community library mirroring core, not Obsidian's own code; plain `{{date}}` meaning the daily format (not `YYYY-MM-DD`) comes from it.
- **Settings source** ([obsidian-daily-notes-interface `src/settings.ts`](https://github.com/liamcain/obsidian-daily-notes-interface/blob/main/src/settings.ts), fetched 2026-12-23): core options `folder`, `format`, `template` (trimmed; empty format = default); Periodic Notes' daily settings win when `settings.daily.enabled`.
- **Periodic Notes** ([liamcain/obsidian-periodic-notes](https://github.com/liamcain/obsidian-periodic-notes), fetched 2026-12-23): the manifest on `main` (what the community store installs) says version **0.0.17**, whose settings are `daily: {enabled, folder, format, template}` ([0.0.17 `src/settings/index.ts`](https://github.com/liamcain/obsidian-periodic-notes/blob/0.0.17/src/settings/index.ts)). The 1.0 beta code on `main` keeps `calendarSets[].day: {enabled, folder, format, templatePath}` with `activeCalendarSet` ([`src/types.ts`](https://github.com/liamcain/obsidian-periodic-notes/blob/main/src/types.ts)). Both shapes are read. Its settings file is the plugin's `data.json` (`.obsidian/plugins/periodic-notes/data.json`, Obsidian's standard place for a plugin's saved data); enabled community plugins are listed in `.obsidian/community-plugins.json`.
- **Unverified, seen in real vaults on my Mac (2026-12-23):** `.obsidian/core-plugins.json` is an object `{"daily-notes": true, …}`; older builds kept a list of ids, so both are read. `.obsidian/daily-notes.json` is absent while the Daily Notes settings are untouched, so absent = the defaults above. No official page documents either file; the code treats an unreadable or missing `core-plugins.json` as "Daily Notes off" (month notes, the old behaviour), never as on.
- A custom config folder (Obsidian lets a vault rename `.obsidian`): the plugin follows it (`app.vault.configDir`) and records it; the MCP reads the recorded one.

## Code

`src/utils/dailyNotes.ts` (settings, path, template, the `## whatchadoin` section), `src/utils/momentFormat.ts`, `src/utils/journal.ts` (both entry forms, parsing), `src/tools/journal.ts` (`JournalStore`, merged reading), `src/services/journalStore.ts` (app), `obsidian-plugin/main.ts` (`appendJournal`, `journalDays`, `journalTarget`, `journalSetup`, hiding), `mcp-server/vaultNotes.ts` (`vaultJournal`). Tests: `scripts/verify-journal.ts`.
