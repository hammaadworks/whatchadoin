# whatchadoin for Obsidian (`obsidian_apple`)

The whatchadoin planner (routine, habits, goals, money, tasks) as an Obsidian plugin. Everything you plan is stored in **one JSON file inside your vault**, so whatever syncs your vault (iCloud on Apple devices) syncs your planner, and any AI agent that can read files can work with it.

Release line `obsidian_apple`: built and tested for Mac + iPhone/iPad with the vault in iCloud. It has no Apple-only code, so other platforms should work, but they are not tested yet.

## Install

**BRAT (easiest, gets updates):** install the *BRAT* community plugin → "Add beta plugin" → `hammaadworks/whatchadoin` → enable **whatchadoin**.

**Manual:** from the latest GitHub release download `main.js`, `manifest.json`, `styles.css` into `<your vault>/.obsidian/plugins/whatchadoin/`, then Settings → Community plugins → enable **whatchadoin**.

Open it with the calendar-check ribbon icon or the command **Open whatchadoin**. On iPhone, wait for iCloud to finish syncing the plugin folder (main.js is ~2 MB) before enabling it.

## Where things live

| What | Where | Synced by | In git? |
|---|---|---|---|
| Your planner data | `whatchadoin/data/routine.json` (older installs: `data/whatchadoin/routine.json`; change it in plugin settings → Folders) | your vault sync (iCloud) | your choice |
| Plugin settings + AI keys | `.obsidian/plugins/whatchadoin/data.json` | your vault sync (iCloud) | keep it out (ignore `.obsidian/plugins/`) |

**One source of truth, by design.** whatchadoin keeps what changes every day: goals and their status, amounts, dates, habits, counters, money. Your notes keep the why, the plan and the story. Nothing is copied between them; they are linked:
- **Linked note** on any goal (goal form → *Link a note*; goal card → *Open*; MCP `edit_goal` with `noteLink`). Put the goal id in the note's `whatchadoin:` property to link both ways.
- **Data file location** is yours: put it anywhere in the vault (e.g. `wiki/whatchadoin/routine.json` next to your knowledge base). Changing the setting moves the file safely: copy, verify byte for byte, then remove the old one; it never overwrites a file already at the new path. The MCP server started with `--vault <vault>` reads the same setting, so the app and every agent always share one file.

API keys are never written into `routine.json`: that file is the one people commit, share and point agents at. Old versions kept the key there; the plugin moves it to `data.json` the first time it opens and blanks it in the data file.

## The three ways to use it

### 1. Obsidian + plugin (Mac, iPhone, iPad)
Install, open, plan. Edits are saved to the data file at once; changes made elsewhere (another device, an agent, git) show up within about 5 seconds. If iCloud ever makes a conflict copy (`routine 2.json`), a banner tells you; merge or delete it.

### 2. Obsidian + plugin + Claude Code (or any MCP-capable agent) — Mac/PC
The repo ships an MCP server that reads and edits the same data file safely (atomic writes, validation, no duplicates on repeated calls). With the repo cloned and `pnpm install` done:

```
claude mcp add whatchadoin -- node --experimental-strip-types /path/to/whatchadoin/mcp-server/index.ts --vault "/path/to/your/vault"
```

On a Mac with an iCloud vault the path is `~/Library/Mobile Documents/iCloud~md~obsidian/Documents/<vault name>`. The agent edits on the Mac, iCloud carries the change, the plugin on your iPhone shows it. Coding agents do not run on iPhone itself; on the phone use option 3. Details: `mcp-server/README.md`.

### 3. Obsidian + plugin + whatchadoin_ai (any AI provider key) — everywhere, including iPhone
Inside the app: Settings → AI. Choose Anthropic (Claude), OpenAI, Google Gemini, OpenRouter, Groq, or any OpenAI-compatible URL, paste your key, and talk to the assistant panel. The plugin makes the network call through Obsidian itself, so provider CORS rules do not block it on desktop or mobile. Your key syncs to your other devices with the vault's `data.json`; "Forget AI keys" in the plugin settings removes it.

## Build from source

```
pnpm install                     # in the repo root (the app)
cd obsidian-plugin && npm install
npm run build                    # → obsidian-plugin/dist/{main.js,manifest.json,styles.css}
node build.mjs --vault ~/path/to/vault   # build and install into a vault
```

The app is built into one HTML file and embedded in `main.js`; the plugin shows it in an iframe and serves it a small bridge (`window.__WHATCHADOIN_HOST__`: read/write the data file, AI settings, HTTPS relay). The plugin manifest is `manifest.json` at the repo root, where Obsidian and BRAT look for it; `versions.json` maps plugin versions to the minimum Obsidian version.

## Release checklist
1. Bump `version` in `/manifest.json` and add it to `/versions.json`.
2. `cd obsidian-plugin && npm run build`; run `pnpm test:sync && pnpm test:safety && pnpm test:ai && pnpm test:mcp` in the root.
3. Tag the commit with the bare version (Obsidian requires `0.1.0`, not `v0.1.0`) and create a GitHub release titled `obsidian_apple <version>` with the three files from `obsidian-plugin/dist/` attached.
