# Design changelog: Direction A "Paper" (2026-11-29)

Presentation and layout only. No data logic, no storage layer. Screenshots (local, contain real data, not for sharing): `docs/design-shots/after/{pane}-{390|420|1280}-{light|dark}.png`.

## Tokens (`src/styles/tokens.css`)
One declaration per token with `light-dark()`; theme = system by default, `<html data-theme="light|dark">` when chosen (Header menu, persisted in `localStorage` key `whatchadoin_theme`, hook `useTheme`).

- Surfaces: `--bg`, `--surface`, `--surface-2`, `--hairline`, `--hairline-strong`, `--scrim`
- Ink: `--ink` (tint base), `--text`, `--text-strong`, `--text-2`, `--text-3`
- Meaning: `--accent` (one green), `--on-accent`, `--accent-soft`, `--danger`, `--due`, `--money` (subtle bronze, money only)
- Type `--fs-xs..xl` (12/14/16/20/28), serif for pane/now titles only; space `--s-1..6` (4px grid); `--radius` 10; `--tap` 44; `--row-h` 52; `--dur-fast/med`, `--ease-out`
- Legacy names (`--panel-bg`, `--text-secondary`, ...) are aliases, so older rules follow the theme. Gold is gone as a universal colour.

## Shell (`src/styles/shell.css`, `App.tsx`, `Header.tsx`, `MobileTabBar.tsx`)
- Layout follows the app container (`.layout`, `container: app`), not the window; no `position:fixed` (drawer, sheet and FAB are `absolute` in the root; modals portal into the root). Narrow < 1180px: one pane, bottom bar. Wide: three panes.
- Header: one 48px bar (mark, routine name, menu). Dispatch, private mode, reorder, wallet, voice, theme live in the menu (clipped mic fixed). Sync chip shows only when saving/syncing/error.
- Bottom tab bar: My Day, Goals, Tasks, Calendar, More (Counters, Coins, Plans, Habits). 56px + safe-area, 11-12px labels. One 56px add button above it. Quote footer hidden on narrow; "Loading Habits..." removed; skeleton rows for loading.
- Safe-area insets on root and bar. `prefers-reduced-motion` honoured globally; explicit transition properties (no `transition: all`).

## Per pane
- My Day: opens with the current time a third down; Now/Next card when the template is scheduled today; flat template bar; hairline grid.
- Goals: flat rows with colour dot, 2-line titles, linked count inline, 44px edit; reorder arrows hidden on narrow unless "Reorder lists" is on.
- Tasks: pinned composer above the tab bar, 22px circle checkboxes (44px hit), empty state.
- Calendar: scrolls to today on open; flat month blocks.
- Counters: sideways overflow fixed, flat rows, duplicate/delete shown when a counter is expanded, add button = FAB.
- Coins: entry form closed by default (add button opens it), explainer and duplicate wallet banner hidden on narrow, overview first.
- Plans: list first; the two "new" buttons yield to the add button on narrow; 44px filter pills.
- Modals/sheets/drawer inherit tokens; bottom sheet slides in 220ms.

## Numbers
`!important` in `index.css`: 373 to 166 (+10 documented in `shell.css`). Remaining ones mostly beat inline styles.

## Left for later
- Tasks "Today" group (no due/star field in data), one scroll surface for Calendar + day habits, collapsing empty night hours in My Day.
- Coins and Habits internals still use many inline colours/small type; Habits bundle cards still use a coloured side bar.
- Plans row delete still sits beside copy; Coins/Counters tables keep their own horizontal scroll.
- Dropdown portals still attach to `body` (matters for the Obsidian plugin); a real Obsidian/iOS check; contrast measured by eye plus tokens, not by tool.
- `GET /api/sync-config` 404 in the console belongs to the sync/vite files owned by another agent.
