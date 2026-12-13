# Pennylope: your money's personal secretary

A single Go binary that gives you:

- a **responsive web app** (installable PWA) for PC and Android, imported from your Money Lover history
- a **desktop app mode**: the server runs inside the app, which opens in its own window and stays in the system tray
- **local storage + sync**: the PC keeps the SQLite database, and each device (phone, browser) keeps a full offline copy and syncs over home Wi-Fi
- **AI access**: a built-in **MCP server** so Claude can query and edit your finances, plus a small REST API with the same tools

```
 Android PWA (IndexedDB, offline) ─┐  HTTPS :8443, home Wi-Fi
 PC app window (IndexedDB)  ───────┼──▶ pennylope hub (SQLite) ◀── Claude (MCP: stdio or HTTP /mcp)
 Scripts (REST /api/tools/*) ──────┘  HTTP :8080, this PC only
```

## Quick start (PC)

Needs Go and Node.js (Node builds the browser app, which is written in TypeScript).

```bash
make                        # builds the browser app, then ./pennylope
./pennylope import ~/Downloads/644808423719830151-MoneyLover-2026-12-13.csv
./pennylope install            # adds "Pennylope" to your app menu (copies the binary to ~/.local/bin)
```

Later updates: `make install`, then Quit from the tray and reopen.

Then open **Pennylope** from the app launcher. It:

1. starts the server inside the app (no terminal needed),
2. opens the UI in its own window (Chrome/Chromium/Edge/Brave `--app` mode),
3. puts an icon in the system tray. Closing the window keeps sync running for your phone; use the tray's **Quit** to stop.

Tray menu: *Open Pennylope*, *Pair a phone…*, *Start when I log in* (starts in the tray at login), *Quit*.
Launching it again while it's running just opens the window.

To remove it: `pennylope uninstall` (your data stays in `~/.local/share/pennylope`).

Other ways to run it:

| Command | What it does |
|---|---|
| `pennylope app` | desktop mode (what the launcher runs) |
| `pennylope serve` | server only, logs to the terminal; open http://localhost:8080 |
| `pennylope import file.csv` | import a Money Lover export (safe to repeat: rows already imported are skipped) |
| `pennylope mcp` | MCP server on stdio for Claude |
| `pennylope token` | print the phone access token |

All commands take `-dir <path>` (default `~/.local/share/pennylope`, or `$PENNYLOPE_DIR`).

Pennylope used to be called *finmgr*. The first run of the new version moves `~/.local/share/finmgr` to `~/.local/share/pennylope` (and `finmgr.db` to `pennylope.db`), `pennylope install` removes the old launcher and command, and the old `FINMGR_*` environment variables still work.

## Phone setup (Android, once)

The phone must reach the PC over **HTTPS**: Android only installs web apps and runs them offline from secure origins. pennylope creates its own small certificate authority on first run.

1. On the PC open **Settings → Pair a phone**. It shows two QR codes.
2. **Certificate:** scan QR 1 and open it in Chrome. The setup page downloads `pennylope-ca.crt`, explains how to install it as a *CA certificate* (Settings → search "CA certificate"; don't tap the downloaded file, and don't pick "VPN & app user" or "Wi-Fi"), and turns green once the phone trusts the PC. If you skip this, Chrome says **"This app cannot be installed"**, and the PC log shows `tls: unknown certificate`.
3. **Pair:** scan QR 2 and open it in Chrome. The link carries your access token and pairs the phone.
4. In Chrome's ⋮ menu choose **Add to Home screen → Install**.

After that the app opens from your home screen, works fully offline, and syncs on its own whenever the phone is on your home Wi-Fi and the PC app is running. Edits made while you are away wait in a queue and go up when you're back.

If the PC's IP address changes, pair again from the new QR code (your local data stays on the phone and merges on the next sync).

> Firewall: on Fedora Workstation the default zone already allows ports 8080/8443. Elsewhere, run `sudo firewall-cmd --permanent --add-port={8080,8443}/tcp && sudo firewall-cmd --reload`.

## Using it with Claude (MCP)

**Claude Code** (stdio, works even when the app isn't running):

```bash
claude mcp add pennylope -- ~/.local/bin/pennylope mcp
```

or over HTTP while the app is running:

```bash
claude mcp add --transport http pennylope http://127.0.0.1:8080/mcp
```

**Claude Desktop**: add this to `claude_desktop_config.json`:

```json
{ "mcpServers": { "pennylope": { "command": "/home/YOU/.local/bin/pennylope", "args": ["mcp"] } } }
```

Tools: `list_accounts`, `list_categories`, `search_transactions`, `get_summary`,
`add_transaction`, `add_transactions`, `update_transaction`, `delete_transaction`, `list_budgets`, `set_budget`,
`create_category`, `update_category` (rename, regroup, merge, delete), `create_account`, `update_account`, `get_settings`, `update_settings`.

**Categories per account.** Each account has its own category list (like Money Lover wallets). Adding a
transaction shows only the chosen account's categories; a new account can start with a copy of another
account's list. Reports and the transaction filter combine same-named categories across accounts, while budgets
belong to one account's category. Tools take an optional `account` when a category name exists in several accounts.

**Account picker.** The picker at the top of Home, Transactions, Reports and Budgets scopes every page to one
account (balances, charts, lists, category filter, budgets, and the default account for new transactions), or to
*All accounts*. The choice is remembered on each device. Clicking an account on Home also selects it.

**Logs.** *Settings → Logs → Show logs* shows the PC server's recent log (each device's sync uploads, failed tool
calls, app errors reported by any device) and this device's own log, which also records sync failures that never
reached the PC. *Copy* puts both on the clipboard for a bug report. In desktop mode the full log is also in
`~/.local/share/pennylope/pennylope.log`.

**Month start day.** In *Settings → Month* pick the day months start on (1–28). With 25, "December" runs
25 Nov – 24 Dec; with 5, it runs 5 Dec – 4 Jan (a month is named after the calendar month holding most of its
days). The dashboard, transaction month view, budgets, "this/last month" reports and `get_summary` with
`group_by: "month"` all follow it. Claude can read and change it with `get_settings` / `update_settings`.

**Category groups.** A category can sit inside a parent group one level deep, e.g. *Food & Beverage → Meal, Restaurants,
Dessert, Alcohol*. Reports and the dashboard roll children up into their group (tap ▸ to expand), filtering or budgeting
a group includes its children, and `get_summary` takes `group_by: "category_group"`. A group and its children must be the
same type (all expense or all income). Imports put well-known Money Lover categories into their usual groups; change
them in *Categories & Accounts* or ask Claude ("move Laundry into Bills & Utilities").

Example prompts:
- "How much did I spend on Meal and Food & Beverage each month this year?"
- "Add 120 baht lunch today and 58 for the train."
- "Find all transactions with 'Grab' in the note and move them to Transportation."
- "How much did Food & Beverage cost me per month, and which sub-category grew most?"
- "Set a 6,000 THB monthly budget for Meal and tell me how I'm doing."

Changes Claude makes show up in the open app within a couple of seconds, and reach the phone on its next sync.

**REST**: the same tools at `POST /api/tools/<name>` with a JSON body (`GET /api/tools` lists them with schemas).
From the PC no token is needed. From other devices send `Authorization: Bearer <token>`.

```bash
curl -s localhost:8080/api/tools/get_summary -d '{"from":"2026-11-01","to":"2026-11-30","group_by":"category"}'
```

## How sync works

- Every record (account, category, transaction, budget) has an id, a timestamp from a hybrid clock, the id of the device that wrote it, and a delete marker (deletes are kept as markers so they sync too).
- `POST /api/sync` sends this device's unsynced changes and gets back everything newer than its last sync position. Conflicts resolve **last write wins**.
- The PC hub numbers every change it accepts. Browsers also listen on `/api/events`, so a change made anywhere (another device, Claude, an import) shows up live.

## Data & backup

Everything is in `~/.local/share/pennylope/`:

| File | Contents |
|---|---|
| `pennylope.db` (+ `-wal`, `-shm`) | your data (SQLite) |
| `token` | phone access token (delete it and restart to change it; phones then need re-pairing) |
| `ca.crt`, `ca.key` | local certificate authority for LAN HTTPS |
| `window-profile/` | the app window's browser profile |
| `pennylope.log` | desktop-mode log |

Back up with `sqlite3 ~/.local/share/pennylope/pennylope.db ".backup pennylope-backup.db"`, or **Settings → Export CSV**.

## Development

```bash
make test        # web tests (node --test) and go test ./... (PENNYLOPE_CSV=<export.csv> also tests the real export)
make check       # TypeScript type check and go vet
make dev         # rebuilds the browser app on every save and serves it from disk: reload to see changes
```

The browser app lives in `web/src` (TypeScript, built into `web/static/app.js` by esbuild via `web/build.mjs`;
`go build` embeds `web/static`, so build the web app first, which `make` does):

- `main.ts` starts everything; `app/` has the router (pages register with `defineView`), the `data-action`
  event registry (each feature registers the actions it owns), and the logs
- `views/` one file per page; `editors/` the add/edit sheets; `penny/` the avatar, briefing and customizer
- `components/` shared UI (charts, dropdowns, sheet, toast, fragments); `data/` the IndexedDB replica and sync
  (`db.ts`), derived lookups and totals; `state/` what's on screen (month, account scope, filters)
- `lib/` pure helpers (dates, budgeting months, money, the amount calculator), tested in `web/test`
- `version.ts` is the app's version; the Go build reads it too

`web/static/sw.js` (the offline cache) is built from `src/sw/sw.ts`; its cache name changes with every build.

Layout: `internal/store` (SQLite, sync merge, queries), `internal/importer` (Money Lover CSV),
`internal/tools` (operations shared by MCP and REST), `internal/mcp`, `internal/server` (HTTP/HTTPS, auth, sync, pairing),
`internal/desktop` (app window, tray, launcher), `web` (the TypeScript PWA, see above).
