# Product roadmap: four ways to use whatchadoin

Date: 2026-11-29. Status: proposal from Hazel, decisions marked **(Hammaad)**.

## The idea in one line
whatchadoin is **one state file + one set of tools**. Everything else is a surface over it: a UI (standalone app or Obsidian plugin) and an agent (MCP). Anything that duplicates a surface is a candidate for deletion.

```
                  ┌──────────── surfaces ────────────┐
   UI:            │ standalone app   |  Obsidian plugin │   (people touch it)
   Agent:         │ MCP server (60 tools) over the file │   (Claude Code, any AI agent)
                  └──────────────┬──────────────────────┘
                                 ▼
                    state file  (later: Supabase row + remote MCP)
```

## The four scenarios
| # | Who uses it | How | What it needs | Status |
|---|---|---|---|---|
| 1 | Standalone, no Obsidian, no agent | Browser/PWA app | Storage (file today, Supabase later), a built-in notes feature | App works; cloud storage is later |
| 2 | Agent + standalone | Claude Code etc. talk to the MCP server; the app shows the result | MCP on the file (local) or a remote MCP on Supabase (anywhere) | MCP works locally |
| 3 | Obsidian + plugin, no agent | The plugin view inside Obsidian | Host bridge, vault notes instead of built-in notes | Plugin built, private, untested in real Obsidian |
| 4 | Agent + Obsidian + plugin | The agent edits the same file the plugin shows, and can read vault notes | MCP over the file; notes are real markdown files | Works in principle; Hammaad's own setup |

These four are the ceiling: a UI surface (standalone or plugin) times an optional agent. A fifth surface (a native iOS app) would only repeat scenario 1.

## Question 1: do we keep the in-app voice button and AI?
Today it is about 4,700 lines: `useWebMCPIntegration.ts` (3,147), `toolDefinitions.ts` (941), `AIAgentApp.tsx`, `AIConfigEditor.tsx`, `WebMCPVoiceMic.tsx`, plus a user-supplied API key flow. The MCP server re-implements the same 60 tools (`mcp-server/handlers.ts`).

- It is a **second agent inside the app**, duplicating the real one in scenarios 2 and 4. Hammaad uses Hazel, so for him it is redundant.
- **WebMCP will not work in the plugin.** `navigator.modelContext` is an experimental browser API; Obsidian iOS (WKWebView, inside an iframe) does not expose it, and nothing outside the page can call it anyway. A voice feature in the plugin would have to call a model API directly with the user's own key, which is a different implementation, not the existing one.
- Obsidian users already have AI plugins (Copilot, Claude plugins). Phones have OS dictation. A bring-your-own-key voice assistant is a large security, support and cost surface for an unproven need.
- **Recommendation:** remove voice, the in-app agent and the WebMCP hook from the core app. Keep exactly one tool surface: the MCP server. Git history keeps the old code. If real users without any agent ask for it, build an optional assistant module later, deliberately, on top of the same tools. **(Hammaad: confirm removal.)**

## Question 2: Plans is just a notes app, and Obsidian already is one
- Plans stores notes and folders inside the state file (`plans.byRoutine`, `lifePlans`, ~35 references). Notes living inside a money-and-habits JSON file cannot be searched, linked, graphed or read by an agent the way markdown can.
- **Recommendation: notes become a host capability.**
  - Standalone (scenario 1): keep a minimal built-in notes feature until Supabase exists, then decide.
  - Obsidian plugin (scenarios 3, 4): the Plans tab becomes a thin list of real markdown notes in a vault folder (for example `whatchadoin/`), opened in Obsidian itself. Goals and habits can link to a note by its vault path.
  - Needs a small host interface addition: `listNotes`, `openNote`, `createNote`. The app shows the built-in pane only when the host does not provide notes.
- Migration: export existing plans to markdown files once, then stop storing note bodies in the JSON. Do it with Hammaad's yes, because it moves his content. **(Hammaad)**

## Roadmap
1. **Done:** file-first state, live refresh, revision-guarded writes, MCP, redesign, safety fixes, dead-code cleanup.
2. **Now:** responsive and accessibility pass, final audit, plugin tested in real Obsidian (desktop first, then iPhone).
3. **Slim down (needs two decisions above):** remove in-app voice/AI/WebMCP; host-provided notes; one shared tool definition for the MCP server.
4. **Plugin public:** community-plugin requirements, settings tab, first-run onboarding, neutral default data path, screenshots, release workflow.
5. **Cloud (Supabase):** login, one row per user, remote MCP (OAuth) so any agent anywhere reaches it; the standalone app becomes shareable.
6. **Later, only on demand:** optional assistant module, native app.

## Principles
- One source of truth per capability: one state file, one tool surface, one place for notes per host.
- Delete before adding. Every feature must serve one of the four scenarios.
- Hammaad's own use (scenarios 2 and 4) comes first; product bets (scenario 1 voice, public plugin) are validated with real users before big investment.
