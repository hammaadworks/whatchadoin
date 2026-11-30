# Responsive + WCAG 2.2 AA report (Phase 3), 2026-11-29

No personal data or money figures in this text. Screenshots in `docs/design-shots/p3/` contain real data and stay local.

## Method
- Safe setup: `vite.config.ts` now honours `WHATCHADOIN_STATE_PATH` (default unchanged, all same-origin and JSON guards kept). A scratch copy of the state file served a second dev server on 5190. The real file was never written (md5 unchanged, 884be1f2...).
- `scripts/verify-layout.mjs` (Playwright + axe-core 4.10.2, tags wcag2a/2aa/21a/21aa/22aa + best-practice) per width, theme and pane: horizontal overflow, controls leaving the viewport, targets under 24px (fail) and 44px (info), truncation without a title, overlapping controls, console errors, plus optional `--flows` (overlays: open, axe, role/aria-modal/name, focus moved in, Esc closes, focus returns), `--keyboard` (70 Tab presses: visible focus, not obscured, no trap), `--landscape`, `--zoom` (320px + 200% text + WCAG 1.4.12 text-spacing override).
- Matrix: widths 320, 360, 390, 430, 768, 1024, 1280, 1440; landscape 844x390 and 667x375; light and dark; panes My Day, Goals, Tasks, Calendar, Counters, Coins, Plans (wide layouts: whole window). Overlays: header menu, More sheet, add/edit goal dialog, settings, routine picker, add counter, habits drawer.
- Data variants (scratch only): real copy; stress (200-char unbroken goal name, Arabic, emoji, 300-char tasks, 40 extra tasks, 46 counters, 520 extra coin entries, 25 overlapping blocks with white/black/yellow/grey colours, extreme colours on goals/habits/counters); empty.

## Run it again
```
WHATCHADOIN_STATE_PATH=/tmp/scratch-routine.json pnpm dev --port 5190      # scratch copy of the file, never the real one
node scripts/verify-layout.mjs --url http://localhost:5190 --widths 320,390,1280 --flows --keyboard --landscape --zoom --shots docs/design-shots/p3/run --verbose
```
Needs `playwright` (local or global, falls back to any cached Chromium or `CHROMIUM_PATH`) and `axe-core` (local, global, `AXE_PATH`, or CDN fallback). Exit code 1 on any serious/critical axe violation, page overflow, target under 24px, offscreen control, focus problem. `pnpm verify:layout` is the same.

## Issues found and fixed (before -> after)
| Issue | Before | After |
|---|---|---|
| Pinch-zoom disabled (`maximum-scale=1, user-scalable=no`), 1.4.4 | axe critical meta-viewport on every pane | removed |
| Unnamed controls: goal/habit checkboxes, public switches, colour swatches, custom colour inputs, routine "edit" buttons, habits close | axe critical label/button-name/select-name (up to 16 nodes a pane) | names added; app-wide `useA11yEnhancer` pairs unlinked `<label>`s with their field and gives title-only controls a name |
| Colour text on tinted blocks (user colours) failing contrast | axe serious color-contrast on My Day, both themes | block text and time fields use theme ink; swatches announce a colour name; checkmark ink auto-picked (`utils/colors.ts`, contrast helper) |
| Muted text tokens, white text on danger buttons, hard-coded coins chips, `#FFF` search highlight | contrast 4.1-4.45 | `--text-2/--text-3` darker/lighter per theme, `--on-danger`, tokens instead of hex |
| Targets under 24px: delete-block 18px, time fields 21px, order arrows 22x17, icon buttons 20-23px, "+5m" 15px | 116 (Calendar), 209 (wide) | 0 under 24px everywhere; icon buttons 44px on touch |
| Dialogs: no role, name, focus trap, focus return | none | `BaseModal` is `role=dialog aria-modal`, named by its title, traps Tab, returns focus; habits drawer likewise (Esc too) |
| Scrollable regions not keyboard reachable | axe serious scrollable-region-focusable (4 places) | focusable regions with a name |
| More sheet: items squashed to 33px and hiding the tab bar (my own global rule briefly beat `.more-item`; caught and fixed with `:where()`) | 33px | 56px rows, sheet sits above the tab bar, More stays the way out |
| My Day short or crowded blocks clipped controls, titles reduced to "[" | clipped times, 25 overlaps = unreadable slivers | blocks under 70px or narrow show title + time range only; tap/focus/hover opens full controls (and a wide card for crowded ones); min block height 24px; blocks are focusable groups |
| Add button covered last list rows | FAB over edit buttons | bottom padding, `scroll-padding` keeps focus clear (2.4.11) |
| Switch: 0x0 input, no focus ring, red "off" | invisible focus | input fills the switch, ring on slider, neutral off |
| Custom dropdown, text fields: no visible focus | outline none | 2px accent ring |
| Short landscape phones | 2 list rows visible | compact tab bar, footer hidden, task composer on top |
| Counters header clipped "Add Counter" at 320 (long summary chip) | offscreen | wraps |
| Truncated titles with no tooltip | h3/ellipsis without title | title set automatically |
| No h1, nothing announced for status | axe page-has-heading-one | screen-reader h1; toast live region |
| Coins mid-number breaks | amounts split across lines | fluid font size |

## Final axe (serious/critical), real data
All panes (My Day, Goals, Tasks, Calendar, Counters, Coins, Plans; wide = whole window) x light and dark at 320, 390, 1280: **0 serious, 0 critical**. 1024 and 1440 and landscape: 0 after the last fixes (final full-matrix run of 118 checks left only items fixed afterwards and re-verified in targeted runs). Overlays at 390 and 1280: 0. Keyboard walk at 390 and 1280: 0 problems. Stress (320, 390, 768, 1280 + overlays): 0 after the fixes, except console "duplicate key" errors, which come from my cloned stress data. Empty state: 0. Horizontal overflow at 320: none; 320 + 200% text + text spacing: no overflow.
Remaining minor axe notes (not serious): `empty-table-header` in Coins (10), `landmark-unique` (2).

## Empathy, copy and flow
- Calm empty states say the one next step (goals, habits, money); "A quiet day: nothing scheduled" with permission to rest; "Behind target" -> "Catching up"; "broke" wording in Coins -> "no earnings" (stored value unchanged).
- Clearing finished tasks/goals asks plainly, then shows a toast with **Undo** (10 s, live region); switches no longer paint "private" red.
- Primary add button stays in thumb reach; checkboxes and icons reach 44px on touch.

## What I reorganised and why
- My Day blocks: progressive disclosure (summary first, controls on tap) so short and overlapping blocks are readable.
- More sheet above the tab bar; short-landscape layout; task composer top-placed there.
- Toast + Undo layer; one `useA11yEnhancer` rather than editing 100 call sites.

## Remaining known issues and why
- Collapsing empty night hours in My Day and a Tasks "Today" group: not done (drag/drop time maths; no due field).
- Delete of a single My Day block, task and plan has no Undo yet (only bulk clears).
- Calendar and its day habits are still two stacked scroll regions on phones.
- Habits/Coins internals still use many inline small fonts (10-11px); sizes meet contrast but are small.
- Drag-and-drop alternatives exist (time fields, move up/down arrows) but dragging a habit onto the timeline has only the habit-add flow as alternative.
- Dropdown popovers still portal to `body`.

## Could not verify
Real iOS Safari/Obsidian iOS (safe-area, keyboard, hover-less taps), VoiceOver/TalkBack (only the DOM/accessibility tree and axe), real-device 200% OS text size, colour-blindness by eye. axe covers roughly a third of WCAG; the rest was scripted or manual.
