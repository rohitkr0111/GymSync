# <img src="./public/mark.svg" width="42" height="42" alt="" align="absmiddle"> GymSync · Gym management

GymSync is a web application for independent gyms and multi-branch operators. Owners track collections and dues, reception admits members and checks them in, trainers manage assigned clients, and members open a branded portal from a QR code. A separate operator console handles software subscriptions and owner-approved support.

**Stack:** React 19 and TypeScript in the browser, Vite for development and builds, Node.js 24 and Express 5 for the API, MongoDB for non-demo storage, and a separate Node.js worker. The local demo uses SQLite so you can try the complete payment workflow without provisioning a database.

**Status:** Local evaluation build. The sample Atlas Club in Bhopal uses fictional people and a fixed business day of Sunday, 27 December 2026. The demo does not move money or send email. See [acceptance results and open release checks](docs/ACCEPTANCE.md) before using real data.

[Quick start](#start-locally) · [Architecture](#how-the-frontend-and-backend-run-together) · [Technology choices](#technology-stack-and-why-it-was-chosen) · [Payment walkthrough](#how-a-payment-moves-through-the-stack) · [Code map](#where-the-code-lives) · [Demo accounts](#demo-identities) · [Five-minute demo](#five-minute-owner-demonstration) · [Verification](#verification)

## Start locally

Use **Node.js 24 LTS and npm**. The local setup was tested with Node.js 24.20.0 and npm 11.19.0. No account, MongoDB installation or credentials are required for the SQLite demo. Run these commands in the project root. In Windows PowerShell, use `npm.cmd` instead of `npm` if script execution is disabled.

```sh
npm ci
npm run migrate
npm run seed
npm run dev
```

Open [the dashboard](http://127.0.0.1:4173/) or [the sign-in page](http://127.0.0.1:4173/#login). A first visit to the root URL opens the seeded owner. Use the account menu → **Switch demo role** to try another role. A newly registered owner gets a separate organization, not access to the seeded Atlas Club.

- **Confirm storage:** [The health endpoint](http://127.0.0.1:4173/health) should return `{"status":"ok","storage":"sqlite-demo"}` for the default setup. Fresh demos persist in `.data/gymsync.sqlite`. Existing demos keep their original database file and receipt numbers. No reset is needed.
- **Run scheduled work:** Start `npm run worker` in a second terminal. The web server does not start this process. For a single pass, use `npm run worker -- --once`.
- **Change configuration:** The local defaults need no environment file. To override them, copy [.env.example](.env.example) to a local `.env` and restart the affected processes. For new demo branches, set `DEMO_DATE=2026-12-27` before creating the branch to reproduce the acceptance date.
- **Test multiple roles:** Use a separate browser profile or private session for each simultaneous identity. Sign out before following another account’s link in the same profile.

> **Demo reset is destructive.** `npm run reset -- --confirm` replaces the entire configured demo database, including new accounts. It does not delete private attachment bytes. Back up first and never point demo commands at production data.

## How the frontend and backend run together

The frontend and backend are **separate source folders in one npm package**. The [client](src/client/) runs in the browser. The [server](src/server/) runs in Node.js and owns authentication, business rules and database access. They communicate over HTTP, even when both are served on port 4173.

```text
Browser: React interface
    │  One origin: http://127.0.0.1:4173
    ▼
Node.js / Express
    ├── / and UI assets      → Vite middleware in development
    │                        → built static files with npm start
    ├── /api/*               → session and branch checks → business rules → database
    ├── /integrations/billing → signed software subscription callbacks
    └── /health              → storage and schema check

Separate Node.js worker → same database → scheduled jobs and email outbox
```

**Why does one command start both?** The [development script](package.json) starts [the Express entry point](src/server/index.ts). Express registers the API first, then mounts Vite as middleware. Vite transforms the React source for the browser and updates the UI during development. It does not run the backend or connect to the database. Restart the Node process after changing server code.

**Why one package instead of two?** The gym needs one web product with a shared release cycle. One lockfile and one web origin simplify installation, session cookies and deployment. The browser can call `/api/...` without a separate API URL or cross-origin configuration. The trade-off is that the UI and API are built and distributed together, not independently versioned or deployed. The worker stays separate so mail retries and scheduled tasks do not depend on a user keeping a page open.

| Command | What it runs |
|---|---|
| `npm run dev` | Express with Vite middleware for local development. No separate frontend command is needed. |
| `npm run typecheck` | TypeScript checks the application source without writing JavaScript. |
| `npm run build` | Runs the type check, then Vite bundles the browser app into `dist/`. It does not compile or bundle the API. |
| `npm start` | Express serves the previously built client and the API without Vite middleware. This command alone does **not** switch off demo mode. |
| `npm run worker` | Starts a separate process using the same database and environment as the API. |

## Technology stack and why it was chosen

The versions below refer to the project’s dependencies, not the latest available releases. [package.json](package.json) declares compatible version ranges and scripts. [package-lock.json](package-lock.json) pins the dependency tree used by `npm ci`.

### Browser interface

| Technology | What it does in GymSync | Why it fits |
|---|---|---|
| React 19 and React DOM | Render the dashboard, forms, drawers, receipts and member portal. Hooks manage local state; Context shares the current user, branch and actions. | The desk and phone portal show the same membership and payment information in different layouts. Reusable components keep those interactions consistent. |
| TypeScript 7 and TSX | Describe component inputs, server contexts and selected API data structures. The compiler checks both sides of the application. | A shared language makes changes to related screens and business rules easier to follow. [Strict mode is currently off](tsconfig.json), so runtime checks and tests remain important. |
| Vite 8 | Transforms TSX and CSS during development and builds the static client. The operations screen and spreadsheet libraries load on demand. | A receptionist opening check-in should not have to load the Excel export code first. Middleware mode also lets Express own the web port. |
| Plain CSS, Fontsource Inter and Lucide React | [Shared styles](src/client/styles.css) and [responsive layouts](src/client/shell.css) control navigation, tables, phone sheets and print views. Inter is bundled locally; Lucide supplies SVG icons. | The same application needs readable money columns on a desktop, touch controls on a phone and a clean printed receipt. CSS handles all three without a separate mobile app or a hosted font request. |
| Browser Fetch, URL fragments and the History API | [The application shell](src/client/main.tsx) uses routes such as `#members`, sends JSON requests and refreshes visible workspaces every 20 seconds when idle. | Simple navigation and polling are sufficient for the current workflows. A change made on another device can take a polling interval to appear; this is not a live WebSocket feed. |

### API, data and background work

| Technology | What it does in GymSync | Why it fits |
|---|---|---|
| Node.js 24 and npm | Run the API, worker, maintenance commands and tests. Node executes the server’s TypeScript modules directly by stripping erasable types. | One runtime supports the web process and scheduled work. No separate server compilation step is required. Type stripping does **not** check types, which is why the build also runs the compiler. |
| Express 5 | Routes authentication, branch data, business actions, private files and subscription callbacks. It also serves the web client. | A shared request layer applies origin checks, request limits, session handling and error responses before calling the relevant business module. |
| MongoDB with the official Node.js driver 7 | The non-demo [storage adapter](src/server/store.ts) stores branch records separately, creates indexes for phones, dates, receipts and jobs, and uses replica-set transactions. | An admission can change a member, term, bill and payment together. Transactions let these changes commit or roll back together. Unique indexes help prevent duplicate receipts and reminder jobs. |
| SQLite through Node’s built-in `node:sqlite` | Without a MongoDB URI, the local demo stores its state in one transactional SQLite row on disk. | A developer can test persistence, rollback and receipt recovery without installing a database server. This is a demo adapter, not a production fallback or a test of MongoDB behavior. |
| Node filesystem and private storage | Expense attachments live outside the public assets. The API checks the branch and permission before issuing a session-bound download link valid for 60 seconds. | A receipt attachment should not be reachable through an unrestricted static URL. Multiple API instances need shared private storage; the current adapter is a filesystem, not a managed object store. |
| Node worker and Nodemailer 7 | [The worker](src/server/worker.ts) checks approximately every 15 seconds for reminders, owner summaries, retention work and queued verification emails. Outside demo mode it uses SMTP, with up to four attempts per email before expiry. | Email delivery can fail after a database write. Processing the committed outbox separately lets the worker retry delivery without repeating the original business action. |

**Current storage limit:** the adapter reconstructs the application’s full state in memory before filtering the response by role and branch. MongoDB writes also coordinate through one shared revision. This simplifies cross-record rules but can become expensive as gyms and records grow. Measure contention and move reads and writes toward branch-level queries before scaling. The [runbook](docs/RUNBOOK.md) describes deployment and recovery requirements.

### Authentication, authorization and request safety

| Technology or control | Purpose and reason |
|---|---|
| bcryptjs 3 | Hashes passwords and member PINs so the server can verify a credential without storing its original value. Privileged logins and member access also use a verification code. |
| cookie-parser and server-side sessions | The middleware reads the session cookie; [authentication code](src/server/auth.ts) validates it and resolves current branch grants. HTTP-only cookies keep the session identifier out of browser JavaScript. Cookies use SameSite=Lax and are marked Secure outside demo mode. |
| Zod 4 and domain validation | Zod checks request structure, pagination, selected account fields and billing events. Domain handlers check business rules such as the remaining balance or class capacity. TypeScript alone cannot validate data received over HTTP. |
| Helmet 9, express-rate-limit 8 and origin checks | Helmet sets browser security headers. Rate limits restrict repeated requests, including login attempts. Browser API writes must come from the expected origin and include the application header. These checks complement, rather than replace, role authorization. |
| Node’s `crypto` module | Generates random IDs and verification codes, hashes session identifiers and signs private links. The [subscription adapter](src/server/subscriptions.ts) verifies signed callbacks and checks event IDs so a repeated delivery cannot activate the same order twice. |

### Gym-specific integrations

| Technology | Why GymSync uses it | Boundary |
|---|---|---|
| Papa Parse 5 and ExcelJS 4 | [The operations screen](src/client/Operations.tsx) reads CSV and XLSX history and creates Excel workbooks from authorized report data. Gyms can bring in existing spreadsheets and reconcile collections without retyping rows. | Parsing happens in the browser. The server rechecks the import before committing it and authorizes report exports. |
| QRCode 1 and browser printing | Generates branch posters and member cards. Browser print styles also support receipts and saving as PDF without a separate PDF service. | The library generates codes. A phone camera or scanner reads them; a QR link alone does not authenticate a member. |
| UPI links, WhatsApp links and browser notifications | Members can use familiar payment apps, and staff can preview outreach before opening a chat. | A UPI claim needs bank verification. Opening WhatsApp does not prove delivery. Device reminders require an open portal and permission. |

## How a payment moves through the stack

1. **React collects the details.** Reception selects a ₹2,700 quarterly plan with a ₹500 joining fee and enters ₹2,200 cash in the [admission form](src/client/Members.tsx).
2. **Express checks the request.** The browser posts an action with a unique retry key. The server resolves the session, branch and permissions. If the response is lost, an unchanged retry can reuse that key instead of recording a second payment.
3. **The ledger commits the sale.** The [ledger](src/server/ledger.ts) records the sold term, ₹3,200 bill and ₹2,200 receipt in a database transaction. Money is stored in integer paise so additions and subtractions do not accumulate floating-point rounding errors.
4. **Both screens read the same balance.** The [server](src/server/service.ts) returns the records each role may see. The owner dashboard and Asha’s member portal both show ₹1,000 due after reload.
5. **A claim is not a receipt.** Asha reports the remaining ₹1,000 by UPI. Rejection leaves the balance unchanged. After an authorized reviewer confirms the corrected claim, a second receipt brings the balance to ₹0. The daily report shows ₹3,200 collected, with no change to the plan dates.

Gym membership payments and GymSync software subscriptions use separate records. Paying for the software never increases a gym’s daily collections.

## Where the code lives

| Area | Browser | Server |
|---|---|---|
| Entry points and shared behavior | [Application shell](src/client/main.tsx), [shared controls](src/client/ui.tsx) | [HTTP routes](src/server/index.ts), [action dispatch and filtered responses](src/server/service.ts), [common rules](src/server/core.ts) |
| Accounts, branches and staff | [Sign-in and setup](src/client/Portal.tsx), [administration](src/client/Admin.tsx) | [Authentication and grants](src/server/auth.ts), [subscriptions](src/server/subscriptions.ts), [support](src/server/support.ts) |
| Members and money | [Dashboard](src/client/Dashboard.tsx), [members](src/client/Members.tsx), [payments](src/client/Payments.tsx) | [Terms, bills and receipts](src/server/ledger.ts) |
| Leads and reminders | [Growth screens](src/client/Growth.tsx) | [Growth rules](src/server/growth.ts), [worker](src/server/worker.ts), [retention](src/server/retention.ts) |
| Check-in, classes and coaching | [Training screens](src/client/Training.tsx), [member portal](src/client/MemberPortal.tsx) | [Training rules](src/server/training.ts) |
| Imports, payroll, shop and reports | [Operations screens](src/client/Operations.tsx) | [Operations rules](src/server/operations.ts) |
| Storage and maintenance | No direct database access | [Database adapters](src/server/store.ts), [maintenance commands](src/server/manage.ts), [demo data](src/server/seed.ts) |

**Branding:** The [GymSync component](src/client/Brand.tsx) pairs the [SVG icon](public/mark.svg) with the wordmark. Use the [full logo (PNG)](docs/gymsync-logo.png) for presentations. Each gym keeps its own name and logo on its member portal.

## Demo identities

All **seeded staff and operator accounts only** use the demo password `GymSync-demo-2026`. Demo MFA codes appear in a clearly labelled in-page inbox. The operator has no gym login. Do not use production personal or banking details here.

| Access | Demo sign-in |
|---|---|
| Owner / manager | `owner@gymsync.test` / `manager@gymsync.test` |
| Front desk | `reception@gymsync.test` |
| Coach / helper | `trainer@gymsync.test` / `helper@gymsync.test` |
| Platform support and subscriptions | `operator@gymsync.test` |
| Empty workspace | `empty@gymsync.test` or **Create owner account** |
| Asha Rao | Open the current Counter or Gate link from QR centre in a private browser. Mobile `9000000001`, PIN `2468`, then enter the demo email code. |

The member card and branch QR links are generated for each installation. A loopback URL is reachable only on the computer running the server. Test phone-width layouts locally or use a properly secured, reachable staging origin for another device; never expose the demo server to the Internet.

## Five-minute owner demonstration

1. **0:00–1:00 · Start empty.** From the account menu choose **Create owner account**. Enter synthetic details, accept the notices, enter the code, create Atlas Club in Bhopal, choose **Add plans → Quarterly → Save plan**. Use the optional demo date in the environment template before creating a branch to match the acceptance date.
2. **1:00–2:00 · Collect.** Choose **New member**, enter Asha Rao and a unique mobile, select Quarterly and Partial, receive ₹2,200 cash. The ₹2,700 fee and ₹500 admission charge leave ₹1,000. Open the receipt, then the profile. Reload or sign out and back in; paid and due stay the same.
3. **2:00–3:00 · Check in.** For the seeded, already staffed branch, switch to the demo owner. Copy **QR centre → Gate** into a private browser. Use Asha’s demo sign-in above. Tap **Check in at Atlas Club** twice; the second scan reports the existing visit, with no PT debit.
4. **3:00–4:00 · Renew and coach.** From Home request a Quarterly renewal at the desk. It waits for approval, without another joining fee. In an independent trainer session choose **My clients → Asha Rao → Complete → Confirm**. Reload to see one session used and eleven remaining. The seeded pack is independent from the new workspace.
5. **4:00–5:00 · Reconcile.** On the seeded owner dashboard review Asha’s pending ₹1,000 UPI claim. In this simulation only, acknowledge the bank check and confirm. Reopen the receipt. Collections rise from ₹18,450 to ₹19,450, dues fall from ₹14,200 to ₹13,200 and verification does not change visits. Select **Reports → Today → Apply dates → Export Excel**. The independent fresh-owner test instead ends at ₹3,200 total, ₹0 due.

## Verification

| Command | Test technology | What it proves |
|---|---|---|
| `npm test` | Node’s built-in test runner and strict assertions | Exercises [business rules and HTTP behavior](tests/), including concurrent approvals, cross-branch access, signed callbacks and isolated backup recovery. These checks do not require a browser. |
| `npm run test:browser` | Playwright with Chromium or installed Chrome | Builds the client and starts isolated temporary servers. The [owner and payment journey](tests/browser.mjs) checks the UI, print layout and Excel read-back. The [coaching journey](tests/coaching-browser.mjs) checks phone and tablet interactions, permission changes and lost-response retries. |
| `npm run test:mongo` | mongodb-memory-server-core and the MongoDB driver | Starts a temporary local replica set to check MongoDB-specific transactions, indexes and rollback. This separate test downloads a database executable and does not use a live gym database. |

If neither supported browser is installed, run `npx playwright install chromium`. Browser runs write [screenshots](docs/evidence/). On the original Windows test machine, Application Control blocked the MongoDB test executable. Run that check on an approved runner; do not disable host protections. A passing SQLite suite is not evidence that the MongoDB path passed.

## Configuration and deployment

- **Local demo:** `npm run migrate` initializes or checks schema version 1. `npm run seed` populates a fresh demo with synthetic data. The development server also initializes an empty demo on startup.
- **Non-demo deployment:** Set `NODE_ENV=production`, `DEMO=false`, an HTTPS `APP_ORIGIN` and a dedicated `MONGODB_URI` for a transaction-capable replica set. Configure private storage, application secrets and SMTP. Run `npm run build`, migrate the target database, then run `npm start` and `npm run worker` as separate processes. Never seed a live database.
- **Recovery:** `npm run backup` includes business records and private attachments. Backups are not encrypted by the application. Store them in an encrypted, restricted location. Restore only into a separate empty database and private data directory, following the [recovery instructions](docs/RUNBOOK.md).

### Render

Render is the simplest compatible host for the current architecture because it can run both the web process and the separate worker.

1. Create a MongoDB replica set in MongoDB Atlas or another provider with transaction support. Create least-privilege database credentials and allowlist the Render service network, or use a private network connection if available.
2. In Render, create a **Web Service** from this repository.
   - Runtime: **Node**
   - Node version: `24.20.0` or a compatible Node 24 release
   - Build command: `npm ci && npm run build`
   - Pre-deploy or release command: `npm run migrate`
   - Start command: `npm start`
   - Health check path: `/health`
3. Add these environment variables to the Render web service:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DEMO` | `false` |
   | `HOST` | `0.0.0.0` |
   | `APP_ORIGIN` | The exact public HTTPS origin, for example `https://gymsync.example.com` |
   | `MONGODB_URI` | MongoDB replica-set URI with an explicit database name |
   | `FILE_SIGNING_KEY` | A shared high-entropy secret |
   | `SMTP_URL` | TLS SMTP connection string |
   | `MAIL_FROM` | Verified sender address |

   Add `BILLING_WEBHOOK_SECRET` when using signed billing callbacks. Do not set `DATA_DIR` to a stateless filesystem location.
4. Create a separate Render **Background Worker** or **Worker Service** with the same repository, build command and production environment variables. Its start command is `npm run worker`. Render must keep this process running; do not use the web start command for scheduled work.
5. Add a persistent Render disk or replace the local `DATA_DIR` private-file implementation with managed object storage before accepting real uploads. Attach the web process and worker to the same private store when the disk-backed implementation is used. Keep the disk private and outside the public web root.
6. Deploy, open `https://<your-service>.onrender.com/health`, and verify that it reports `storage:"mongodb"`. Test sign-in, MFA, a private-file download, a receipt and worker email delivery before exposing real gym data.

Use an exact custom `APP_ORIGIN` with HTTPS. Render's generated origin and a custom domain are different origins; set the value to the origin users will actually use and keep browser links on that origin.

### Vercel

**The full GymSync application is not a direct, drop-in Vercel deployment yet.** The current Express entry point starts a long-running process with `app.listen()`, depends on a persistent private filesystem and runs scheduled work in a separate Node process. Serverless functions do not preserve those assumptions. Vercel may not preserve local SQLite or uploaded files between requests, and its serverless model does not replace the worker.

The browser build can still be hosted on Vercel as a static frontend, but it must use a separately deployed GymSync API and the application must first be adapted for cross-origin or proxy routing:

1. Keep the Express API and worker on Render or another Node host with a persistent MongoDB replica set and private storage.
2. Export the Express application without calling `app.listen()` and add a Vercel-compatible serverless entry point for the API.
3. Replace SQLite/demo assumptions and the local `DATA_DIR` file adapter with production MongoDB and managed object storage. Mounting or sharing a local disk across serverless functions is not supported.
4. Run migrations in CI or a deployment release command, not inside each serverless invocation.
5. Proxy `/api/*`, `/integrations/*`, `/health` and static asset routes to the Node API where a Vercel deployment is the public frontend. Configure `APP_ORIGIN` to the exact public HTTPS origin, review cookie and CORS behavior, and keep the API origin secret or protected. The existing same-origin write checks require the application header and matching Origin.
6. Run `npm run worker` on a persistent host or move scheduled work to a provider job runner that accesses the same database and object store.
7. In Vercel, set Framework Preset to `Vite`, Build Command to `npm run build`, and Output Directory to `dist`. Configure production environment variables that belong to the serverless adapter; never expose database or SMTP secrets to browser build variables.

Do not deploy the current monolith to Vercel and expect SQLite data, uploaded files or scheduled email to persist. Complete and test the adapter and storage changes in staging before a production cutover.

### Further reading

- [Architecture and data rules](CONTRACT.md) · [HTTP endpoints, permissions and callback format](docs/API.md)
- [Billing, imports, payroll and reports](docs/OPERATIONS.md) · [Coaching and mobile portal](docs/TRAINING.md)
- [Environment settings, worker, deployment and rollback](docs/RUNBOOK.md) · [S01–S22 acceptance results and evidence](docs/ACCEPTANCE.md)
