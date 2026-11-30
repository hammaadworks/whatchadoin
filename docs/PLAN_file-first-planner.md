# Plan: file-first planner, Obsidian plugin, leaner code, better design

Date: 2026-11-29. Owner: Hammaad. Status: Phase 0 done, Phase 1 running.
Builds on `OBSIDIAN_INTEGRATION_PLAN.md` (the vault is the database). Supabase stays the later cloud step.

## Goal
One planner state file that the app (Mac + iPhone), the MCP (Hazel) and git all share, with no server and no always-on Mac, and a UI worth opening every day on an iPhone.

## Architecture
```
iPhone / Mac Obsidian ─ plugin view ─▶ hazel/data/whatchadoin/routine.json ◀─ MCP (Hazel, Claude Code)
        (iCloud syncs the vault)            (git-tracked, private repo)
```
- The file is the single source of truth. `revision` decides who wins; stale writes are refused (see `src/services/storageManager.ts`).
- The app talks to a host through `window.__WHATCHADOIN_HOST__` (`read`, `write`, `onChange`). Without a host it falls back to the Vite `/api/state` bridge.
- `whatchadoin/data` is a symlink to `hazel/data/whatchadoin/`. Config for the plugin is plain `.obsidian` (no mobile copy exists).

## Phase 0: done
- [x] Live refresh + revision-guarded writes (`storageManager.ts`), tested both directions with Playwright at 390 px.
- [x] Data moved into the hazel repo, symlinked; seeded from the 2026-11-29 full backup (2 routines, 13 life goals, 8 money goals, 10 tasks, 220 coin entries, 16 counters).

## Phase 1: three agents in parallel, disjoint scopes
| Agent | Scope | Writes to | Output |
|---|---|---|---|
| A. Plugin | Obsidian plugin shell: view, vault read/write bridge, file watcher, mobile-safe layout, build script, install into `hazel/.obsidian/plugins/whatchadoin/` | `obsidian-plugin/` only (plus a minimal host shim file if truly needed) | Working plugin + `obsidian-plugin/README.md` |
| B. Efficiency | `ponytail-audit` + `pstack-suite` (blast radius, verification) over the whole repo | **read-only** | `docs/AUDIT_2026-11-29.md`: ranked findings, what to delete/merge/split, blast radius of each |
| C. Design | `impeccable` critique of the UI at 390x844 and 1280x800 using the seeded real data via Playwright | **read-only** | `docs/DESIGN_CRITIQUE_2026-11-29.md`: ranked issues, a concrete direction, exact change list |

## Phase 2: one agent applies, sequentially
Apply B's deletions/simplifications first, then C's design changes, then run `pnpm build`, `pnpm lint`, `pnpm test:sync`, and Playwright regression (add task, tick, delete, live refresh). One agent so edits never collide.

## Phase 3: verify and hand over
Hazel re-runs the end-to-end test (MCP edit appears in UI; UI edit appears in file), screenshots at 390 px, and leaves everything uncommitted for Hammaad's review.

## Rules for every agent
- No git writes (no commit, push, branch, tag). Leave changes in the working tree.
- Never edit `hazel/data/whatchadoin/routine.json` by hand. Use the app or the MCP. It holds Hammaad's real data.
- Never print or copy money figures or personal data into reports beyond what the task needs.
- Follow `docs/code_rules.md`. Lean, lossless, no placeholders, no dead code left behind.
- Use the dev server already running at http://localhost:5174 (do not start another).

## Product line: the Obsidian plugin (his decision 2026-11-29)
whatchadoin stays a standalone app, and the Obsidian plugin is a second distribution channel: it reaches existing Obsidian users with zero server and no account.
- **Where it lives:** `obsidian-plugin/` in this repo, developed on the branch `obsidian_apple` (branched from `local`). The app code stays shared; the plugin is a thin host around the single-file app build (see `obsidian-plugin/README.md`).
- **Now (testing):** private, installed only into Hammaad's `hazel` vault. It does not have to meet community-plugin standards yet.
- **Later phase, going public:** meet the Obsidian community-plugin submission requirements (the `obsidian` module of the `obsidian-suite` skill has the checklist), settings tab, a plugin-friendly default data path that is not hazel-specific, onboarding for a first run with no file, manifest/versioning/release workflow, a README with screenshots, then submit to the community plugin list. Decision to publish is Hammaad's.
- **Git flow:** build on `obsidian_apple`; merge into `local` only after Hammaad reviews. Hazel never commits on its own.

## Open decisions (Hammaad)
- Decided 2026-11-29: design Direction A (clean paper look, one green accent, dark twin). Direction B stays a token switch if he ever wants it.
- Move to Supabase after the plugin proves the flow.
