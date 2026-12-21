<div align="center">

<img src="web/static/icons/icon.svg" width="96" height="96" alt="Penny, Pennylope's secretary">

# Pennylope

**Your money's personal secretary.**

A self-hosted personal finance app: one Go binary on your PC, an offline app on your phone,<br>
and a built-in MCP server so Claude can answer questions about your money.

![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-PWA-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local--first-003B57?logo=sqlite&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-Claude-D97757)
![Version](https://img.shields.io/badge/version-0.1.0--alpha.2-0f8a43)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
  <img src="docs/screenshots/overview-light.png" alt="Pennylope's Overview page: Penny's daily briefing, balance, income, expense and a per-day chart" width="900">
</picture>

</div>

## Why Pennylope?

- **Your data stays home.** Everything lives in a SQLite file on your PC. There's no cloud account, no
  subscription and no third-party server. Phones sync with the PC over your home Wi-Fi. The one outside call is for
  stock prices, and it sends nothing but ticker symbols.
- **Works offline.** The phone app keeps a full copy of your data. Add expenses on the train; they sync
  when you're back home.
- **Moving from Money Lover is one command.** Import your CSV export, history included. Importing again is safe.
- **Talk to it.** Claude (Desktop or Code) connects over MCP, so you can ask *"how much did I spend on food each
  month this year?"* or *"add 120 baht lunch and 58 for the train"*.
- **Penny keeps you on track.** A friendly secretary avatar briefs you every morning on budgets at risk,
  your saving pace, goals and yesterday's spending.

## Features

### 💸 Everyday money
- **Accounts in any currency** (THB, USD…) with live balances. Totals are kept per currency. An account is a
  **Saving Account** (everyday money) or a **Stock Account** (see [Stocks](#-stocks)).
- **Net worth in your main currency** on Overview: every account added up (a stock account at market prices), with
  each one's share. Other currencies are converted at today's market rate, checked through the PC, or at a rate you
  set in **Settings → Currency**. An amount that moves with the market (share prices, an exchange rate) is marked ≈.
- **Your own Overview:** **Customize Overview** (at the bottom of Overview) shows, hides and reorders its sections,
  makes half-width cards wide, and adds extras such as **This week** and **Largest expenses**. Every device gets the
  same layout.
- **Hide amounts:** the eye on Overview (or <kbd>h</kbd> there) shows Overview's amounts as ฿••••• on that device until
  you switch it back, for opening the app where others can see the screen. Other pages show amounts as usual.
- **Adjust a balance.** Edit an account and type what it really holds in **Balance**: Pennylope adds an *Adjust Balance*
  transaction for the difference (Other Income or Other Expense), left out of reports so it doesn't count as spending.
- **Credit cards.** Add a card in **Categories & Accounts** (statement closing day, due day, limit), then mark a
  transaction **Paid with** it. The money leaves the account right away, as before; the card adds up each statement:
  what's on the last one and when it's due (**Mark paid** once you've paid it), this cycle so far, how much of the
  limit is in use, and the last six statements. Penny reminds you a few days before a bill is due. Quick add picks the
  card when you name it or write *"card"* / *"บัตร"* (*"shoes 1200 ktc"*), and a note you paid by card before
  suggests the same card.
- **Quick entry sheet** with a built-in calculator (`120+58`) and a calculator keypad on phones. Press <kbd>n</kbd>
  for a new transaction on desktop.
- **Smart category suggestions.** Type a note and Penny picks the category you usually use for it (*"dad"* →
  Gifts, *"gas"* → Transportation), with the next best ones a tap away. With no note yet, your most-used categories
  of recent weeks are there instead. It learns from your own history, on the device, offline.
- **Note suggestions.** Start typing a note and the ones you've written before show up (*"cl"* → *Claude Pro*
  ฿752.68). Pick one and it fills in the note, its category and, if you haven't typed one, last time's amount.
- **Quick add.** One line on Overview, on the phone and the computer: type *"lunch 120"*, *"grab 85 yesterday"*, *"+42000 salary"* or
  *"ข้าว 50 เมื่อวาน"* and Penny reads the amount, date and account, picks the category, shows what she understood,
  and files it on **Add** (with Undo). On a computer press <kbd>/</kbd> to start typing there; on a phone, long-press
  the app icon for a **Quick add** shortcut.
- **Transfers between accounts.** Move money from the bank to cash, or THB into a USD broker account. Both
  balances change; income, expense and reports don't. Across currencies you enter what left and what arrived, and
  the sheet shows the rate.
- **Categories per account** (like Money Lover wallets), with **groups** one level deep (*Food & Beverage →
  Meal, Café, Restaurants*). Reports and budgets roll children up into their group.
- **Search and filters**: by note, category, amount, type (income, expense or transfer), month or any date range.
- **Account picker** at the top of every page: each page shows one account at a time.

### 📈 Stocks
- **Trades with share counts.** In a Stock Account a transaction also records the **symbol**, **shares** and the
  **buy or sell price**. Leave Shares empty on a buy and it's worked out from the amount and price.
- **Your whole portfolio** on Reports: holdings grouped by symbol at **average cost** (fees included), with an
  allocation donut or bars, **invested over time**, **realized profit** from sells, and the positions you've sold out of.
  Click a holding to see its trades.
- **Unrealized profit at today's prices.** Prices are checked when you open the page, or press **↻ Refresh**. There's
  no live feed. Each holding shows its price, market value and gain or loss, in amount and %.
- **Home for a stock account** shows the portfolio instead of income and expense: invested, unrealized and realized
  profit, a portfolio donut and invested over time.
- Funds without a ticker (e.g. Thai mutual funds) are tracked by amount only, with no shares or prices.

### 📊 Reports
- Income vs expense per day or per month, spending and income **by group or category** as bars, a donut or a
  table, plus **balance over time**.
- Presets (this month, last month, 3 or 12 months, this year…) or a custom range. Click a category to drill in.
- **Week, month and year statements**: step through weeks (from Sunday or Monday, as you choose), months or years and compare each with
  the one before, the same month last year or an average. Penny's summary, totals with their change, cash flow, a start-to-end balance walk, a
  category × month heatmap (year) or spending calendar and pace (month), what changed most, budgets, the largest
  transactions and records. Export as CSV or print to PDF.
- **Payday months:** pick the day your month starts (e.g. the 25th). Every page, budget and report follows it.

### 🎯 Budgets & goals
- **Monthly budgets** per category or group, with warnings when you're spending faster than the month is passing.
- **Savings goals** with a target and an optional date. Penny works out how much to save per month and what's still
  to add this month. Each goal adds up in one of two ways:
  - **Set aside:** earmark money inside an account (🐷 Set aside / ↩️ Take out). Nothing moves, and Home shows how
    much of each account is promised to goals.
  - **Whole account:** an account kept for the goal (e.g. *Emergency fund*), whose balance is the progress.

### 🤖 Penny & Claude
- **Daily briefing** on Home: budgets at risk, payday and saving pace, the goal furthest behind, yesterday's
  expenses. In a new month's first days it opens with a **recap of the month just ended** (and of the year, after
  its last month), linking to the full statement.
- **Insights**: Penny compares this month with the same point in recent months and points out what stands out:
  *"Shopping is 120% above usual"*, *"you've spent 35% less than usual so far"*, an expense several times bigger
  than usual for its category, or *"no spending for 3 days in a row"*.
- **Customizable Penny**: face shape, hair, glasses, outfit, accessory, her name and what she calls you. Synced to
  all devices.
- **Penny on every page**, doing that page's job: noting down a new transaction, poring over a chart, feeding the piggy bank.
- **A little motion**: cards rise in, bars grow, lines draw and new entries flash. Nothing moves when your system asks
  for reduced motion.
- **MCP server** for Claude: 23 tools to search, summarize, add and fix transactions, and manage budgets, goals and
  transfers. The same tools are available as a small REST API for scripts.

### 📱 Runs everywhere you are
- **Desktop app** (Linux): runs in its own window and stays in the system tray so phones can sync, with an
  optional start at login.
- **Installable phone app** (PWA for Android and iPhone): works fully offline and syncs over HTTPS on your home Wi-Fi, set up
  with two QR codes.
- **Live updates**: a change made on any device, or by Claude, shows up on the others within seconds.
- Light and dark themes, CSV import and export, and a built-in log viewer for bug reports.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/budgets-goals.png" alt="Budgets and savings goals"><br><sub><b>Budgets &amp; Goals:</b> monthly limits, then goals with their monthly pace</sub></td>
    <td width="50%"><img src="docs/screenshots/transfer.png" alt="New transfer sheet between a THB and a USD account"><br><sub><b>Transfers:</b> between accounts and currencies, with the rate</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/reports.png" alt="Reports page"><br><sub><b>Reports:</b> trends and spending by group or category</sub></td>
    <td width="50%" align="center">
      <img src="docs/screenshots/phone-home.png" alt="Phone: Overview with Penny's briefing" width="45%">
      <img src="docs/screenshots/phone-goals.png" alt="Phone: savings goals" width="45%"><br>
      <sub><b>On the phone:</b> offline-first PWA</sub>
    </td>
  </tr>
</table>

<sub>All screenshots use made-up demo data.</sub>

## How it works

```
 Android PWA (IndexedDB, offline) ─┐  HTTPS :8443, home Wi-Fi
 PC app window (IndexedDB)  ───────┼──▶ pennylope hub (SQLite) ◀── Claude (MCP: stdio or HTTP /mcp)
 Scripts (REST /api/tools/*) ──────┘  HTTP :8080, this PC only
```

The PC runs the **hub**: one Go binary that stores everything in SQLite, serves the web app, handles sync, and
speaks MCP. Each device keeps a full replica in IndexedDB and syncs changes both ways
([details](#how-sync-works)).

## Getting started

### Requirements

- **Go** 1.27+ and **Node.js** 22+ (Node only builds the TypeScript web app)
- A Chromium-family browser (Chrome, Chromium, Edge or Brave) for the desktop window. Without one, the app opens in
  your default browser.
- Linux for the desktop install (built and used on Fedora). `pennylope serve` runs anywhere Go does.

### Install

```bash
git clone https://github.com/SarawinT/pennylope.git
cd pennylope
make install          # builds the web app and the binary, then adds Pennylope to your app menu
```

`make install` copies the binary to `~/.local/bin/pennylope`. Open **Pennylope** from your app launcher. It:

1. starts the server inside the app (no terminal needed),
2. opens the UI in its own window,
3. puts an icon in the system tray. Closing the window keeps sync running for your phone; use the tray's **Quit**
   to stop.

Tray menu: *Open Pennylope*, *Pair a phone…*, *Start when I log in*, *Quit*. Launching it again while it's running,
or clicking the tray, brings the open window to the front.

To update later: `git pull && make install`, then Quit from the tray and reopen.
To remove it: `pennylope uninstall` (your data stays in `~/.local/share/pennylope`).

### Bring your history from Money Lover

Export a CSV from Money Lover, then either use **Settings → Import Money Lover CSV** in the app, or:

```bash
pennylope import ~/Downloads/MoneyLover-export.csv
```

Accounts and categories are created as needed, and well-known categories get their usual icons and groups.
Importing the same file again only adds rows that aren't there yet.

### Commands

| Command | What it does |
|---|---|
| `pennylope app` | desktop mode (what the launcher runs) |
| `pennylope serve` | server only, logs to the terminal; open http://localhost:8080 |
| `pennylope import file.csv` | import a Money Lover export (safe to repeat) |
| `pennylope mcp` | MCP server on stdio for Claude |
| `pennylope token` | print the phone access token |
| `pennylope install` / `uninstall` | add or remove the app menu entry (Linux) |

All commands take `-dir <path>` (default `~/.local/share/pennylope`, or `$PENNYLOPE_DIR`), e.g.
`pennylope serve -dir /tmp/demo -http 127.0.0.1:8090 -https ''`.

<details>
<summary>Upgrading from <i>finmgr</i></summary>

Pennylope used to be called *finmgr*. The first run of the new version moves `~/.local/share/finmgr` to
`~/.local/share/pennylope` (and `finmgr.db` to `pennylope.db`), `pennylope install` removes the old launcher and
command, and the old `FINMGR_*` environment variables still work.
</details>

## Phone setup (Android or iPhone, once)

The phone must reach the PC over **HTTPS**: Android only installs web apps and runs them offline from secure origins.
Pennylope creates its own small certificate authority on first run.

1. On the PC open **Settings → Pair a phone**. It shows two QR codes.
2. **Certificate:** scan QR 1 and open it in Chrome. The setup page downloads `pennylope-ca.crt`, explains how to
   install it as a *CA certificate* (Settings → search "CA certificate"; don't tap the downloaded file, and don't
   pick "VPN & app user" or "Wi-Fi"), and turns green once the phone trusts the PC. If you skip this, Chrome says
   **"This app cannot be installed"**, and the PC log shows `tls: unknown certificate`.
3. **Pair:** scan QR 2 and open it in Chrome. The link carries your access token and pairs the phone.
4. In Chrome's ⋮ menu choose **Add to Home screen → Install**.

**iPhone:** the same two QR codes, opened in **Safari** (only Safari can install the certificate). The setup page
switches to iPhone steps by itself:

1. Download the certificate, tap **Allow**, then install it in **Settings → General → VPN & Device Management**.
2. Turn on full trust in **Settings → General → About → Certificate Trust Settings**. iOS installs the
   certificate without trusting it until you do.
3. Open QR 2 in Safari, then **Share → Add to Home Screen**.
4. A Home Screen app on iOS doesn't share Safari's storage, so it may open unpaired. In Safari, open
   **Settings → Pairing → Copy pairing link**; in the Home Screen app, paste it under **Settings → Pairing** and tap **Pair**.

After that the app opens from your home screen, works fully offline, and syncs on its own whenever the phone is on
your home Wi-Fi and the PC app is running. Edits made while you're away wait in a queue and go up when you're back.

If the PC's IP address changes, pair again from the new QR code (your local data stays on the phone and merges on
the next sync).

> **Firewall:** on Fedora Workstation the default zone already allows ports 8080/8443. Elsewhere, run
> `sudo firewall-cmd --permanent --add-port={8080,8443}/tcp && sudo firewall-cmd --reload`.

## Ask Claude about your money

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

Things to try:

- "How much did I spend on Food & Beverage each month this year, and which sub-category grew most?"
- "Add 120 baht lunch today and 58 for the train."
- "Find all transactions with 'Grab' in the note and move them to Transportation."
- "Set a 6,000 THB monthly budget for Meal and tell me how I'm doing."
- "Move 10,000 baht from My Money to Port USD; 285.40 dollars arrived."
- "Make a goal: Japan trip, 60,000 baht by October 2027, I've already saved 8,000. How much a month is that?"
- "My investment top-ups are recorded as an expense plus an income. Link them into transfers."
- "Bought 0.5 NVDA at 182.40 in Port USD today, 91.20 dollars."

Changes Claude makes show up in the open app within a couple of seconds, and reach the phone on its next sync.

<details>
<summary><b>All 23 tools</b></summary>

| Area | Tools |
|---|---|
| Accounts | `list_accounts`, `create_account`, `update_account` (Saving or Stock account), `adjust_balance` |
| Categories | `list_categories`, `create_category`, `update_category` (rename, regroup, merge, delete) |
| Transactions | `search_transactions`, `add_transaction`, `add_transactions`, `update_transaction`, `delete_transaction` (with symbol, shares and price in stock accounts) |
| Transfers | `add_transfer`, `update_transfer`, `link_transfer` (turn an expense + income pair into a transfer) |
| Reports | `get_summary` (by category, group, month, year, day or account) |
| Budgets | `list_budgets`, `set_budget` |
| Goals | `list_goals`, `create_goal`, `update_goal`, `add_to_goal` |
| Settings | `get_settings`, `update_settings` (month start day) |

</details>

**REST:** the same tools at `POST /api/tools/<name>` with a JSON body (`GET /api/tools` lists them with schemas).
From the PC no token is needed; from other devices send `Authorization: Bearer <token>`.

```bash
curl -s localhost:8080/api/tools/get_summary -d '{"from":"2026-11-01","to":"2026-11-30","group_by":"category"}'
```

## Concepts

<details>
<summary><b>Transfers</b></summary>

Money moved between your own accounts is a transfer: pick **🔁 Transfer** in the + sheet. It's stored as two
linked transactions, one leaving each account, so both balances change while income, expense, budgets and reports
leave it out. Between accounts in different currencies you enter both amounts (what left, what arrived). Editing or
deleting either side changes the whole transfer. Older entries recorded as an expense in one account plus an income
in another can be linked into a transfer by Claude with `link_transfer`; it asks you before linking.
</details>

<details>
<summary><b>Stock accounts</b></summary>

Pick **Stock Account** as the type in an account's settings. Its transactions get **Symbol**, **Shares** and a price:
an income is a **buy** (money into the holding, with its buy price) and an expense a **sell** (with its sell price).

- **Cost** is the average cost: a sell takes shares out at the average price paid so far, and **realized profit** is
  what the sell brought in minus that cost.
- **Market prices** come from Yahoo Finance's public quote service, through the PC (so phones get them too). Only the
  ticker symbols are sent. The PC asks when a stock page is opened or Refresh is pressed, and keeps an answer for a
  minute. When the market is closed you see the last close. A price in a different currency from the account's is
  ignored, so a USD account only values USD quotes.
- A symbol with no share counts (a fund tracked by amount) shows its cost only.

The REST endpoint is `GET /api/quotes?symbols=AMD,NVDA` (add `&fresh=1` to skip the minute cache).
</details>

<details>
<summary><b>Savings goals</b></summary>

*Budgets & Goals* lists goals under the budgets (`#/goals` opens the page at the goals). Each goal has a target, an
optional date, an account, and a mode:

- **Set aside**: you set money aside inside the account as you go. Nothing moves and reports don't change. Home
  shows how much of each account is promised to goals, and the page warns if that's more than the account holds.
- **Whole account**: an account kept for this goal; its balance is the progress. **Transfer in** fills it.

With a date, the monthly amount is spread from where the current month began, so what you add during the month
counts toward that month. A starting amount entered when you create a goal counts toward the goal, not toward this
month's pace.
</details>

<details>
<summary><b>Month start day (payday months)</b></summary>

In **Settings → Month** pick the day months start on (1–28). With 25, "December" runs 25 Nov – 24 Dec; with 5, it
runs 5 Dec – 4 Jan (a month is named after the calendar month holding most of its days). The dashboard, transaction
month view, budgets, goals, "this/last month" reports and `get_summary` with `group_by: "month"` all follow it.
</details>

<details>
<summary><b>Categories per account, and groups</b></summary>

Each account has its own category list (like Money Lover wallets). Adding a transaction shows only the chosen
account's categories; a new account can start with a copy of another account's list. Reports and the transaction
filter combine same-named categories across accounts, while budgets belong to one account's category. Tools take an
optional `account` when a category name exists in several accounts.

A category can sit inside a parent group one level deep, e.g. *Food & Beverage → Meal, Restaurants, Dessert,
Alcohol*. Reports and the dashboard roll children up into their group (tap ▸ to expand), filtering or budgeting a
group includes its children, and `get_summary` takes `group_by: "category_group"`. A group and its children must be
the same type. Imports put well-known Money Lover categories into their usual groups.
</details>

<details>
<summary><b>Account picker</b></summary>

The picker at the top of Home, Transactions, Reports and Budgets & Goals scopes every page to one account (balances,
charts, lists, category filter, budgets, goals, and the default account for new transactions). The choice is
remembered on each device; the first account is shown until you pick one. Clicking an account on Home also selects
it. A stock account's Home and Reports show its portfolio.
</details>

<details>
<summary><b>Logs</b></summary>

**Settings → Logs → Show logs** shows the PC server's recent log (each device's sync uploads, failed tool calls, app
errors reported by any device) and this device's own log, which also records sync failures that never reached the PC.
**Copy** puts both on the clipboard for a bug report. In desktop mode the full log is also in
`~/.local/share/pennylope/pennylope.log`.
</details>

## How sync works

- Every record (account, category, transaction, budget, goal, goal entry) has an id, a timestamp from a hybrid
  clock, the id of the device that wrote it, and a delete marker (deletes are kept as markers so they sync too).
- `POST /api/sync` sends this device's unsynced changes and gets back everything newer than its last sync position.
  Conflicts resolve **last write wins**.
- The PC hub numbers every change it accepts. Browsers also listen on `/api/events`, so a change made anywhere
  (another device, Claude, an import) shows up live.
- A device on an older app version keeps working: it ignores tables it doesn't know yet, and pulls them once it
  updates.

## Data & backup

Everything is in `~/.local/share/pennylope/`:

| File | Contents |
|---|---|
| `pennylope.db` (+ `-wal`, `-shm`) | your data (SQLite) |
| `token` | phone access token (delete it and restart to change it; phones then need re-pairing) |
| `ca.crt`, `ca.key` | local certificate authority for LAN HTTPS |
| `window-profile/` | the app window's browser profile |
| `pennylope.log` | desktop-mode log |

Back up with `sqlite3 ~/.local/share/pennylope/pennylope.db ".backup pennylope-backup.db"`, or
**Settings → Export CSV**.

## Development

```bash
make             # build the web app, then ./pennylope
make dev         # rebuild the web app on every save and serve it from disk: reload to see changes
make test        # web tests (node --test) and go test ./... (PENNYLOPE_CSV=<export.csv> also tests a real export)
make check       # TypeScript type check and go vet
```

`make dev` takes server flags with `ARGS`, e.g. `make dev ARGS="-http 127.0.0.1:8090 -https ''"` while the installed
app is running.

### Project layout

```
main.go                 commands (app, serve, import, mcp, install…)
internal/
  store/                SQLite schema, sync merge (last write wins), queries, goals, payday months
  tools/                operations shared by MCP and REST: transactions, transfers, goals, budgets…
  mcp/                  MCP server (stdio and HTTP)
  server/               HTTP/HTTPS, auth, sync, pairing, local CA, logs, CSV import/export
  importer/             Money Lover CSV import
  quotes/               latest stock prices, on demand (Yahoo Finance chart endpoint)
  desktop/              app window, tray, launcher, autostart
web/
  src/                  the TypeScript PWA (built into web/static/app.js by esbuild)
    main.ts             starts everything
    app/                router (pages register with defineView), data-action event registry, motion, logs
    views/              one file per page (goals.ts is a section of the Budgets & Goals page)
    editors/            the add/edit sheets: transaction, transfer, budget, goal, account, category
    penny/              Penny's avatar, page scenes, briefing and customizer
    components/         shared UI: charts, dropdowns, sheet, toast, calculator input
    data/               IndexedDB replica and sync (db.ts), derived lookups, totals, goal progress, portfolio
    state/              what's on screen: month, account scope, filters
    lib/                pure helpers (dates, payday months, money, calculator), tested in web/test
    sw/                 the offline service worker
  static/               index.html, styles, icons, manifest (embedded into the Go binary)
docs/screenshots/       README images (demo data)
```

`go build` embeds `web/static`, so build the web app first (`make` does). `web/src/version.ts` is the single source
of the app's version; the Go build reads it too.
