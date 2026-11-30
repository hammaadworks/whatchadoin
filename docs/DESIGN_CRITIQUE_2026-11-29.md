# Design critique: whatchadoin UI (Agent C, 2026-11-29)

Read-only review. Lens: `impeccable` (Operate mode: scanability, native expectations, precision), plus design-suite, motion-design and artifact-design principles. Method: live app at localhost:5174 with the seeded data, screenshots at 390x844 (all 7 panes) and 1280x800 / 1600x900 (MyDay, Goals, wide). Nothing in the app or data was changed. Screenshots (local only, contain real data): `docs/design-shots/`.

Shots: `m-initial.png` (MyDay), `m-goals.png`, `m-tasks.png`, `m-calendar.png`, `m-counters.png`, `m-coins.png`, `m-plans.png` (390 px); `d1280-myday.png`, `d1280-goals.png`, `d1600-wide.png` (desktop).

## 1. Summary

The app is a good, dense desktop dashboard that was squeezed onto a phone by CSS (`index.css` carries 373 `!important`s, mostly in the `max-width:1400px` block). On a 390x844 screen about 330 px (39%) is chrome before any content: header card (about 100 px), tab bar card (about 62 px), pane footer strip (about 40 px), quote + copyright footer (about 60 px), plus two floating 48 px buttons that sit on top of the last rows. That is the single biggest problem for the Obsidian-pane use case.

Second problem: no pane opens on "the one thing that matters now". MyDay opens at 12 AM, hours before the day starts, instead of at now. Calendar opens scrolled to a past month. Coins opens on a data-entry form. Counters opens on a form-like card that overflows sideways. Tasks opens on an "add" box and a visibility toggle.

Third: the visual system is one mood (dark, gold, green, cyan, red, all saturated) with no clear hierarchy of colour meaning. Gold is accent, brand, active state, primary button, and money, all at once.

What works and should be kept: Source Serif brand wordmark, goal-colour left rails, the horizontal bundles in Habits, safe-area padding already present on the main wrapper (`index.css` ~l.162, 501), `focus-visible` ring (~l.1013), `100dvh` use.

## 2. Per-pane findings (390 px unless noted)

Priority: P0 = breaks the phone/Obsidian use; P1 = hurts daily use; P2 = polish.

### Global chrome (all panes)
- P0 Mic ("Voice MCP") button clipped at the right edge: header controls are 8 fixed buttons in one row (`Header.tsx`; the mic renders at x=383..422 in a 390 px viewport). Fix: on <=480 px keep only brand, routine range, one overflow/menu button (Dispatch, Private, Wallet, Voice, Settings go into it) or make the row `overflow:hidden` with the mic inside the menu.
- P0 Header is two stacked cards (brand row + routine-range row), about 100 px. Merge into one 44 px bar: logo, active-routine name as title, menu button. The 13-Oct/27-Jun range pill moves into the routine selector sheet (`RoutineSelector.tsx`).
- P0 Tab bar is a 62 px card at the TOP with 9 px labels and 36 px-tall buttons (`MobileTabBar.tsx`, `.mobile-tab-bar` in `index.css` ~l.1690-1745). Seven tabs on one row is also too many. `mobileuiv2.md` specified a BOTTOM bar of 4. Fix: bottom bar (thumb reach, iOS convention), 5 slots max: Today (MyDay), Goals, Tasks, Calendar, More (Counters, Coins, Plans, Habits). Height 49 px + safe-area-inset-bottom, 44x44 minimum targets, 11 px labels or icon-only with active label. Inside Obsidian the plugin should consider reading `env(safe-area-inset-bottom)` as 0 on desktop and leave Obsidian's own mobile toolbar room.
- P0 Footer (`App.tsx` l.1109 `app-footer`: quote widget + "Made with heart") costs about 60 px. Delete on phone; keep the quote only as an empty-state line or in the menu. Stray "Loading Habits..." is the Suspense fallback at `App.tsx` l.1016 (centered 20 px-padded div). Replace with a skeleton inside the drawer, never in the page flow.
- P0 Floating buttons: the white Habits-drawer button (`.habits-drawer-btn`, `index.css` ~l.1817) and the gold FAB (`.tab-btn-fab` ~l.1778) are stacked bottom-right and cover the last row of every list (visible in Goals, Tasks, Counters, Calendar). They are 48 px with 12 px gaps, no reserved scroll padding. Fix: one FAB only (contextual add), 56 px, placed above the bottom bar; move the Habits drawer trigger into the tab bar "More" or a header icon; add `padding-bottom: 88px` to every scroll container.
- P1 Pane footers ("Life Goals : 0 / 13", "Free Time: 15h 30m") use a 40 px strip each. Move the number into the pane title row or the list header.
- P1 Colour-only state: the lock (private) icon is red-on-red-tint, the wallet is gold. Red means "danger" elsewhere. Use neutral for state, red only for destructive.
- P1 Text sizes below 12 px are used widely (9 px tab labels, 10-11 px chips, 11 px footer; 9 `font-size` declarations of 9-11 px in `index.css`). iOS reads 11 px as the floor, 13 px for secondary text.
- P1 Desktop breakpoint is 1400 px (`@media (max-width:1400px)` in many blocks). At 1280x800 the phone layout is simply stretched: tab bar spans the whole width, FAB floats in empty space (`d1280-myday.png`). Obsidian side panes are 300-500 px wide, so the "phone" layout must be driven by the PANE width (container query on the plugin root) rather than the window width. Use `container-type:inline-size` on `.main-app-wrapper` and `@container (max-width: 700px)`.
- P2 Header title `title=` attributes only; icon buttons have no `aria-label` (tooltips do not exist on touch). Add labels.

### MyDay (`MyDay.tsx`, `MobileTabBar.tsx` default tab)
- P0 Opens scrolled to 12 AM; the visible 8 hours are the empty night (`m-initial.png`). It should open with "now" about a third of the way down, and show the current/next block as a top card ("Now: Haya, until 8:45 AM; Next: Barakah"). This is the "most important thing" for this pane.
- P0 A white 3 px line at 4 AM spanning the width, and dotted blocks with 9 px time chips: readability poor. Identify what the line is (current-time indicator at the wrong place, or a zero-length block); give the now-line a distinct colour and a small time label, and put it at the real time.
- P1 Template selector "Template: 6 Back Day, Not scheduled" is a large pill occupying 60 px at the top. Reduce to a 32 px text button in the title bar.
- P1 Hourly rows are 60 px for all hours incl. empty ones. Collapse empty stretches (night) to a thin band; expand on tap.
- P1 Block colours (lime, teal, gold, cyan) carry no stated meaning; time chips use lime on dark green (contrast about 3:1, fails AA at 9 px).
- P2 Zoom control 100% with tiny magnifiers (28 px) is not needed on phone; pinch is native.

### Goals (`LifePane.tsx`, `MoneyPane.tsx`, `RoutineGoalPane.tsx`, `GoalCard.tsx`)
- P0 Each goal card carries up/down reorder arrows (about 14 px), checkbox, title, description, duration chip, edit pencil, and a white "0" badge that hangs off the top-right corner and is clipped/overlapping the card edge (`m-goals.png`). Four tiny targets per row. Fix: reorder only in an "edit order" mode (long-press), pencil moves into row tap, badge moves inside the card.
- P1 First view is "Life / Routine / Money" sub-tabs + search + filter = about 140 px before the first goal. Search/filter collapse into one icon; tabs become a segmented control of 32 px. First card should be the goal due soonest or the one with a nonzero streak.
- P1 Goal rails use 3 colours (green, gold, blue) without a legend. Add a one-word label or drop to one neutral rail + one status colour.
- P2 Truncated long goal titles lose meaning; allow two lines.

### Tasks (`TasksPane.tsx`)
- P1 First thing shown is a big add box and the Private/Public toggle (about 120 px). The task list below shows every row with the same "6w" chip, so nothing is ranked. Fix: a "Today" group on top (due or starred), the add box as a one-line input pinned to the bottom above the tab bar, visibility toggle into the row menu.
- P1 Row targets: checkbox 18 px, reorder arrows 14 px. Increase checkbox hit area to 44x44 with a 22 px visual.
- P2 Empty state is not shown (data exists); add one that says what the pane is for and the single next action.

### Calendar (`CalendarPane.tsx`, with embedded `HabitsPane.tsx`)
- P0 Opens scrolled mid-list, showing the tail of a past month ("30 31") and September 2026, not the current month/today (`m-calendar.png`). Today (29 Nov) must be centered/selected on open; the title shows it, the grid does not.
- P0 Two stacked scroll panels (calendar and "Habits for 29th November"), each with its own scrollbar, inside a page that does not scroll: nested scrolling traps the thumb. Use one scroll surface, month grid compact (48 px rows) with a day-detail sheet below.
- P1 Collapse arrows are 32 px squares; "Mark Habits / Timelog / Milestones" repeats the Habits drawer pattern from other tabs: same control, two places.

### Counters (`CountersPane.tsx`, 1830 lines)
- P0 Cards overflow the pane on the right: "150 to go (0%" and "0% d" are cut off, the +1/+3 buttons row is cut at a half button, and a horizontal scrollbar appears at the bottom (`m-counters.png`). Targets 0 of 16 counters met, and the card is tall (about 330 px) so about 2 counters per screen. Fix: one counter = one 72 px row (name, value/target, a progress bar, a single +1 button 44 px); expand for +3, edit, logs.
- P1 Icons for expand/copy/edit are 14 px, 24 px apart.
- P2 "PLAIN COUNTER" green badge on every card is noise.

### Coins (`CoinsPane.tsx`, 3474 lines)
- P0 Opens on a header block with explainer copy ("Live financial record of all career months worked...") and the whole "LOG EARNINGS / NEW ENTRY" form expanded (`m-coins.png`). The useful thing (this month's total vs target, and the next payout) is below the fold. Fix: first screen = one summary card; the form opens in a bottom sheet from the FAB; Expand all / Collapse all / Export CSV move into a menu.
- P1 Selects (Year, Month) use native `<select>` at 15 px with light-grey fill: breaks the theme and is OK on iOS (native picker) but the tall box is wasteful. Use a stepper for month.
- P1 "Wallet Goals" banner ("remaining", "View Goals") duplicates the header wallet pill. Show one.
- Note: money figures appear in the header pill and this banner. The brain rule says money lives in the app, fine; just avoid screenshots in shared docs.

### Plans (`PlansPane.tsx`, 2045 lines)
- P1 Two 44 px primary buttons ("+ Life Plan", "+ Routine Plan"), search, a three-way filter, and two group headers each with their own two icons, to show ONE plan (`m-plans.png`). Fix: list first; the two "new" buttons become the FAB with a choice sheet; search appears at 5+ items.
- P1 Delete (red bin) sits next to the copy icon on every row, 20 px from a tap-to-open row: a destructive control in the reach path. Move into swipe or the row menu with confirm (a `ConfirmModal` exists).
- P2 The plan list truncates the preview mid-word; show a 2-line clamp.

## 3. Cross-cutting

Touch targets: tab buttons 50x36, header icons 25-31 px tall, reorder arrows about 14 px, checkboxes 18 px, FAB 48 px. Target is 44x44 for all, 56 px for the FAB. Where the visual stays small, extend the hit area with padding or `::after` (min 44).

Safe areas: padding is applied to the wrapper (`index.css` ~l.162 and the 1400 px block), but the FAB uses `env(safe-area-inset-bottom, 16px) + 16px` (fallback 16 px, not 0, so it can double-count on desktop). When the bottom bar exists, put the inset on the bar and position the FAB relative to the bar. Inside Obsidian the plugin container is not the viewport: use the container's own padding, not `100dvh`, and read the host height (`height:100%` of the view content element).

Thumb reach: primary actions are at the top (tabs, header buttons, filters, Add Task box). Move tab bar, add, and the primary control of each pane to the bottom third.

Empty / loading / error: loading is a plain "Loading Habits..." string; list panes have no skeletons; the console shows `GET /api/sync-config 404` on every load (error surfaced as nothing in the UI). Design: skeleton rows (3 grey bars, no spinner), an empty state per pane (one line of why + one button), and a single slim banner for sync problems ("Not saved, file changed on disk. Reload") using the revision-guard result from `storageManager.ts`, which already refuses stale writes, so the UI must tell the user.

Motion: there are 18 transition/keyframe/reduced-motion matches in `index.css` and several `transition: all`. `prefers-reduced-motion` is not honoured. Keep motion functional: 120-180 ms ease-out for press states (scale .97), 220 ms sheet slide with `cubic-bezier(.2,.8,.2,1)`, list item check = 160 ms strike + fade, nothing looping. Add a global `@media (prefers-reduced-motion: reduce)` that sets durations to 0.01 ms. Replace `transition: all` with explicit properties.

Accessibility: the gold on dark (#C9A227 on #111418) is about 7:1 (fine); secondary text #9DA3AE on card fill about 5.5:1 (OK); but 9-11 px text in lime/teal/gold on tinted fills drops to about 3:1. Icon buttons lack `aria-label`. The only theme is dark (no `prefers-color-scheme` rules; emulating light changes nothing). Focus ring exists for buttons/links only; add it for inputs and `[tabindex]` and make it 2 px with offset on both themes. Also consider Dynamic Type: use `rem` for text so Obsidian's font-size setting scales it.

Obsidian-embedding constraints: (1) no outer scroll: the root must be `height:100%; overflow:hidden` inside the view's content element, with exactly one scroll container per pane; (2) compact chrome: at most 44 px top and 49 px bottom (see section 1); (3) the pane width, not window width, drives layout (container queries); (4) never use `position:fixed` for FAB or drawers (fixed is relative to the window and escapes the pane): use `position:absolute` within the relative root; (5) use Obsidian CSS variables as fallbacks only through our own tokens, so the look is ours and consistent; (6) no browser dialogs/prompts, keep `ConfirmModal`, rendered inside the root.

## 4. Two directions (Hammaad must choose)

Taste is unknown and he doubts the dark-gold look. Both options below keep the same layout and components; only tokens change, so choosing late costs little if the Phase 2 token work (change 3 below) is done first.

### Direction A: "Paper" (clean, white, thin, calm)
Mood: a quiet notebook. Content first, almost no boxes.
- Palette: bg `#FAFAF8`, surface `#FFFFFF`, hairline `#E7E5E0`, text `#1B1B1A`, secondary `#6B6A66`, accent (one) deep green `#1F6F4A`, status: done `#1F6F4A`, due `#B45309`, danger `#B3261E`. Dark twin for Obsidian dark themes: bg `#141413`, surface `#1C1C1A`, hairline `#2C2B28`, text `#ECEBE6`, accent `#5CC08A`.
- Type: system UI (San Francisco / Inter) for everything; Source Serif 4 only for the pane title and the big "now" line. Scale 12 / 14 / 16 / 20 / 28; weights 400 and 600 only; numbers `font-variant-numeric: tabular-nums`.
- Spacing: 4 px grid; rows 52 px, list gutter 16 px; separation by hairlines, not cards; radius 10 px; shadows none except the bottom sheet.
- Components: chips become text (no filled pill), checkboxes are 22 px circles, progress bars 3 px, segmented controls 32 px with a thin underline; FAB 56 px solid accent; bottom bar icons 24 px, label under only on the active tab.
- Cost: moderate. It removes the most CSS (cards, glows, gradients) so it can cut `index.css`.

### Direction B: "Ember" (dark, rich, bold, tactile)
Mood: a game-like cockpit, rewards for streaks. Evolves what exists.
- Palette: bg `#0F1115`, raised surface `#171A20`, high surface `#20242C`, border `#2B303A`, text `#F2EEE3`, secondary `#A5ABB6`, accent gold `#E0B13A` (primary actions only), second accent teal `#3CC8B4` (progress, done), danger `#E0685A`. One colour per meaning: gold = act, teal = done/progress, red = destructive. Goal-category colours become a 6 px dot, not a coloured card.
- Type: Source Serif 4 for titles and big numbers (28-40 px), Inter for UI; scale 12 / 14 / 16 / 22 / 34; numbers in JetBrains Mono only for time and counts.
- Spacing: 8 px grid; cards 14 px radius with 12 px padding and 8 px gaps; each row has a visible press state (scale .98 + brightness).
- Components: filled cards with a 1 px inner highlight, 56 px gold FAB with soft glow, haptic-like pressed state, big checkbox that fills teal with a 160 ms pop; progress rings for counters and the day.
- Cost: lower on code (tokens exist) but needs strict discipline on colour, or it stays noisy.

### Recommendation
Direction A as the DEFAULT, with B's dark twin kept as the dark mode. Reasons: on a phone inside Obsidian every card border and 12 px padding costs height; hairlines and 52 px rows win about 25% more items per screen; the app already looks "gold and busy", so the strongest improvement is subtraction; Obsidian users switch light/dark, so a two-theme token system (light default, dark follows `.theme-dark` or the media query) is needed anyway. Gold is kept only as the brand mark.
DECISION FOR HAMMAAD: A (paper, light default + dark twin) or B (dark ember only). If he wants to decide by looking: Phase 2 ships tokens for both behind a `data-theme` attribute so he can flip on his phone in one tap.

## 5. Information hierarchy per pane (first viewport must answer one question)

| Pane | One question | First viewport |
|---|---|---|
| MyDay | What am I doing now / next? | Now card + next card, then timeline from now |
| Goals | Which goal moves today? | Today's focus goal (top), then list; filter collapsed |
| Tasks | What do I do first? | "Today" group with 3 rows, input pinned at bottom |
| Calendar | What is on today and the next few days? | Compact month with today selected, day sheet under it |
| Counters | What is behind target? | Rows sorted by gap, one +1 each |
| Coins | How is this month going? | One summary card (month vs target), history below |
| Plans | Where did I leave off? | Most recently edited plan on top |

## 6. Phase 2 change list (ordered by value per effort)

1. Delete the footer on phone and the "Loading Habits..." fallback (`App.tsx` l.1016 and l.1109; `index.css` ~l.521). Effort S, gain about 60 px. Replace the fallback with a skeleton inside the drawer.
2. Fix the clipped mic: collapse header actions into one menu on <=480 px (`Header.tsx`). S, removes a visible bug.
3. Design tokens first: expand `:root` (`index.css` l.3-25) into semantic tokens (surface, surface-2, hairline, text, text-2, accent, done, danger, radius, row-h, space-1..6, dur-fast/med, tap=44px) and a `[data-theme]` switch. M, enables the A/B choice cheaply.
4. Merge the two header cards into one 44 px bar and move the routine range into `RoutineSelector.tsx`. S-M, gains about 55 px.
5. Move the tab bar to the bottom, 5 slots + More sheet, with safe-area padding (`MobileTabBar.tsx`, `index.css` ~l.1690-1745). M, biggest thumb-reach gain; gains the top 62 px back for content.
6. One FAB, 56 px, `position:absolute` inside the root, with `padding-bottom` reserve on lists; the Habits drawer trigger moves into More (`MobileTabBar.tsx`, `.tab-btn-fab`, `.habits-drawer-btn`). S-M.
7. Pane widths via container query on the root instead of `max-width:1400px` window breakpoints; root `height:100%` with one scroll container per pane (`index.css`, `App.tsx` wrapper). M; also removes many `!important`s. Required before the Obsidian plugin looks right.
8. MyDay opens at now, add "Now/Next" card and collapse empty night hours (`MyDay.tsx`). M, best "first impression" win.
9. Calendar opens on today, single scroll surface (`CalendarPane.tsx`, embedded `HabitsPane.tsx`). M.
10. Counters: one-row compact card, remove the horizontal overflow (`CountersPane.tsx`). M.
11. Coins: summary card first, entry form into a sheet (`CoinsPane.tsx`). M.
12. Tasks: Today group, pinned input, 44 px checkbox hit area (`TasksPane.tsx`). S-M.
13. Goals card slimming: reorder only in edit mode; badge inside card; 2-line titles (`GoalCard.tsx`, `LifePane.tsx`). S-M.
14. Plans: list first, delete into row menu (`PlansPane.tsx`). S.
15. Reduced motion, `aria-label`s on icon buttons, 13 px floor for secondary text, global input focus ring (`index.css`, all `*Pane.tsx`). S, can be done in one sweep.
16. Empty / loading / error states per pane plus a sync-error banner fed by `storageManager.ts`, and fix the `/api/sync-config` 404 console error. M.
17. Reduce `!important`s (373) as each block is rewritten; do not do a separate pass. Ongoing.

Verification for Phase 2: after each step take 390x844 shots of all 7 panes and one 1600x900; check `scrollWidth == clientWidth` at 360, 390, 430; check every tappable `getBoundingClientRect()` is at least 44x44; run `pnpm build`, `pnpm lint`, `pnpm test:sync`.
