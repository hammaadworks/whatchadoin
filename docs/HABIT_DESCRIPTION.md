# Writing a habit description

A habit's description is Markdown with three extras: steps you tick, links to notes, and links to counters. Keep it to what you do; the time lives in the schedule, not here.

## The rules at a glance

| You want | You write | What happens |
|---|---|---|
| A step to tick | `1. [ ] Ayat al-Kursi` or `- [ ] Ayat al-Kursi` | a checkbox, ticked per day (every day starts fresh) |
| A note under a step | indent it: `    - Meaning: "…"` | shows under the step, no checkbox |
| A link to a note | `[[Fard Zikr]]` or `[[Fard Zikr\|the set]]` | tap it to open the note in Obsidian |
| To add to a counter | on a step: `+500 @Walk` | ticking the step adds 500 to Walk; unticking takes it back |
| To add to one item of a counter | on a step: `+34 @Face-Zikr/SubhanAllah` | adds 34 to the SubhanAllah item of Face Zikr |
| A shortcut to a counter | `@Workout` or `@Face-Zikr/SubhanAllah`, no number | a chip; tap it to open that counter in Counters (adds nothing) |

## Steps

- One step per line, starting with `1. [ ]`, `2. [ ]` … or `- [ ]`.
- A tick is saved by the step's own text, so editing one step never moves a tick to another. Give each step its own words: two identical lines tick together.
- An indented line under a step (`    - …`, four spaces) is a note for that step, not a new step.

**The steps decide** (a habit with steps):
- Tick every step → the habit is done. Untick a step → the habit is not done.
- Tick the habit itself (list, Daily Gist, bundle, island, timer) → every step is ticked, and their counter links add. Untick it → every step clears and the amounts go back.
- A missed day where some steps were done carries over only the open ones: the Daily Gist's chip says "Mon · 1 left" (hover lists them). Tapping it marks that day done late and counts only the open steps' links.
- A habit without steps works exactly as before.

## Note links

- Write the note's name in double brackets: `[[Fard Zikr]]`. To show other words: `[[Fard Zikr|the set]]`.
- **Link, don't copy**: when a set already lives in a note, the step is just the link, so the two can never disagree.
- Outside Obsidian (in a browser) the name shows as plain text.

## Counter links

- Write a plus, the amount, a space, then `@` and the counter's name: `+500 @Walk`. For one item of a counter: `+34 @Face-Zikr/SubhanAllah`.
- **Spaces in names become hyphens** (`Face Zikr` → `Face-Zikr`). Capital letters do not matter.
- **Easiest way**: type `@` in the description box and pick the counter or item from the list, then type the amount in front.
- **Several links on one step** are fine: `[[Fard Zikr]] +34 @Face-Zikr/SubhanAllah +34 @Face-Zikr/Alhamdulillah`.
- In the info card each link shows as a chip, `+34 Face Zikr › SubhanAllah`. A name that matches no counter shows a red chip with `?`: fix the spelling, or pick it with `@`.
- You always write the link yourself; the app never links a habit and a counter by name.
- Items can be picked on counters whose items count on their own (Face Zikr, Workout). On an in-order counter, link the counter itself.
- Ticking the whole habit anywhere ticks its steps, so the amounts are added there too; each step adds once.
- **A past day counts for that day** (his pick 2026-12-09): ticking or unticking last Monday changes what you owe on the counter, never today's count. This week (from the "Week starts on" day in Settings, Sunday by default) still counts as this week for a weekly counter.
- **On a counter that keeps the best or latest entry** (e.g. Calisthenics, best set per week), the amount is one entry, not a count: `+8 @Calisthenics/Pullups` logs a set of 8, `+20 @Calisthenics/Dead-hang` a 20 s hold; unticking takes that entry off. A tick on a day in a closed week logs that set in that week (its best, and so the bar, can change), and unticking it takes the set off again. An item with its own unit shows it on the chip: `+20 sec Calisthenics › Dead hang`.
- Renaming a counter or item breaks its links (they turn red); rewrite them with `@`.
- A routine counter (D107) still counts a linked step on any day; on a day it is not planned, that count is an extra.

## Counter shortcuts

- Write `@` and the counter's name with **no number in front**: `@Workout`. The same name rules as counter links (hyphens for spaces, any case, `/Item` for one item).
- It shows as a chip, `Workout →`. Tapping it closes the habit and opens Counters with that counter open, so you can see what is left.
- It never adds to a count, and it can sit anywhere: on a step, in a note line, or in the text at the top.
- `+500 @Walk` is still a counter link (it adds). Only an `@` with no `+number` before it is a shortcut; an email (`a@b.com`) or a URL is neither.
- A name that matches no counter shows a red chip with `?`, like a broken link.

## For agents (MCP)

Everything above is plain text in the habit's `desc`, so `edit_habit` writes it. `toggle_habit_step` ticks one step (by text or number); `toggle_habit_log` ticks the whole habit with its steps (`late: true` for a missed day). Match counter and item names as `read_counters` lists them, with spaces as hyphens. Never add a counter link he did not ask for.

Code: `src/utils/counterLinks.ts` (parse, resolve), `components/habits/HabitDesc.tsx` (checkboxes, note links, chips), `HabitInfoModal.tsx` (a tick adds), `HabitFormModal.tsx` (`@` picker and hint). Decided with him 2026-12-09 (D104); shortcuts 2026-12-10.
