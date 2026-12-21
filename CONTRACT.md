# GymSync · application contract

This repository contains one product: a React browser client, a same-origin Node API and a scheduled worker. Start with the [local guide](README.md). For request examples see [API](docs/API.md); see [acceptance](docs/ACCEPTANCE.md) for coverage and [operations](docs/RUNBOOK.md) for deployment constraints.

## Request and permission boundaries

1. The [browser shell](src/client/main.tsx) selects a branch or opaque QR destination and submits business actions with a UUID. A lost reply keeps the retry key for an unchanged action and payload. Do not reuse a successful request to represent a second installment.
2. The [router](src/server/index.ts) checks the origin, headers, sizes and request envelope. [Authentication](src/server/auth.ts) resolves the session, current grant, organization, branch and QR purpose. None of those authorities comes from the business payload.
3. The [dispatcher](src/server/service.ts) calls a domain handler within the [storage transaction](src/server/store.ts). Handlers validate the operation, payload, ownership and scope of referenced records. Throwing aborts the write. Durable business rules such as a remaining balance or a final seat are rechecked here, not just in a form.
4. The dispatcher records mutations and refreshes the selected branch’s reminder schedule. External delivery belongs after commit, in the [worker](src/server/worker.ts). Never send mail or open a payment provider inside a retryable transaction.
5. Responses return action results or an authorized projection, never the raw database. The web client reloads state after writes and polls visible workspaces every 20 seconds. [Support](src/server/support.ts) uses its own approved, time-limited diagnostic projection and never impersonates gym staff.

## Records and invariants

| Area | Source of truth | Invariant |
|---|---|---|
| Workspace | [Branch factory and grants](src/server/core.ts), [accounts](src/server/auth.ts) | A branch belongs to one organization. Grants are per branch. Additional branches copy only independent plans, not staff, records, payment settings or QR tokens. |
| Admission | [Members, terms and ledger](src/server/ledger.ts) | A registration may have no term or bill. Sold prices and dates are separate from the catalogue. The end date is inclusive. Gym and PT terms can coexist. |
| Money | [Ledger](src/server/ledger.ts), [claims](src/server/service.ts) | Store integer paise. A payment allocates to one bill; signed reversals and refunds retain the original event. A pending claim is not a payment. Never increment a balance on receipt reopening. |
| Subscription | [Software orders](src/server/subscriptions.ts) | A gateway event is tied to an order, branch, currency and amount. Software revenue never enters gym collections. |
| Outreach | [Leads and jobs](src/server/growth.ts) | A trial is a lead, not a member. Conversion must not repeat an admission. Suppress obsolete renewal reminders. Opening a chat is not evidence of sending. |
| Training | [Visits, capacity, sessions and charts](src/server/training.ts) | Unique visitors are counted by member and branch-local day. Gate scans do not consume PT; completed appointments do. Only curated copies are public. |
| Operations | [Imports, payroll, shop and reports](src/server/operations.ts) | Count historical payments on their original dates. Stock and payment adjustments belong together. Link one payout to one expense. Reports use authorized branches only. |
| Privacy | [Projections](src/server/service.ts), [retention](src/server/retention.ts) | Validate grants before returning private records, including direct API reads. Helper defaults permit attendance, not pay. Automatic field removal is opt-in and does not erase financial history. |

Business dates use YYYY-MM-DD and local HH:mm internally, with UTC instants for audit and expiry. Branch-local display uses a human-readable date. Monetary inputs are converted to integer paise at the form or import boundary.

## Storage and tests

The demo uses a single transactional SQLite state row. MongoDB uses a revisioned metadata document and indexed branch records. Reads currently reconstruct the aggregate in memory, so database-side paging, high-volume contention and hosted recovery need separate validation. File bytes are kept in a private volume and are not part of the database transaction.

Use [the shared controls](src/client/ui.tsx) for forms and dialogs. Keep additions consistent with [the API](docs/API.md), [role tests](tests/access.test.ts), [browser journey](tests/browser.mjs) and [phone and tablet checks](tests/coaching-browser.mjs). Exercise failure and retry behavior in isolated data directories. Do not use a working gym database for tests.
