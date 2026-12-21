# GymSync API · branch-scoped JSON actions

This is the web application's same-origin API, not a public integration or bank webhook API. The [HTTP router](../src/server/index.ts) handles transport and retries; [authentication](../src/server/auth.ts) resolves a session and QR destination; the [dispatcher and projections](../src/server/service.ts) authorize operations and shape returned data. Check the [role presets](../src/server/core.ts) and each handler for field-level validation.

## Transport and authentication

Default local origin: `http://127.0.0.1:4173`. Send cookies with requests. For every POST under `/api/`, send an exact matching `Origin` (the configured `APP_ORIGIN`, otherwise protocol and host) and `X-GymSync: 1`. The previous client header is also accepted for compatibility. Use `Content-Type: application/json` except for file uploads. The separate server-to-server billing endpoint uses a signature instead. Do not log secrets, QR tokens, payloads, contact or health information. API responses specify `Cache-Control: no-store` and `X-Request-Id`.

| Request | Contract |
| --- | --- |
| `GET /health` | Reads storage and checks schema version 1. Returns `{"status":"ok","storage":"sqlite-demo"}` or storage `mongodb`. Not a worker, SMTP or bank health check. |
| `POST /api/auth/:action` | Send the action's **fields directly**, not the business-action envelope. JSON limit 8 KiB. Authentication success sets the HTTP-only, SameSite=Lax `sl` cookie (Secure outside demo), with an eight-hour lifetime. |
| `GET /api/state?branch=<id>` | Current projection: `user`, `branches`, `b` (selected branch or null), branch-local `today` and `time`, QR destination, demo flag and role-dependent fields. Re-read after actions and account changes. Never treat a missing or filtered array as another branch's empty result. |
| `GET /api/records/:table?branch=<id>&page=1&limit=25&search=...` | Active branch and corresponding read permission required. Tables: `members`, `payments`, `visits`, `leads`, `plans`, `expenses`. Searches permitted fields (name, number, mobile, receipt, reference, category) after projection. Returns `{page,limit,total,rows}`. Pages start at 1; limit 1–100, default 25; search at most 100 characters. Filtering and paging currently occur in memory. |
| `POST /api/actions?branch=<id>` | One UUID-keyed action per JSON request, limit 12 MiB. Omit the branch when creating a first gym or accessing the platform console. |
| `POST /api/files?branch=<id>` | Expense editor only, active branch. Send raw bytes as `application/octet-stream`, up to 4 MiB. PDF, JPEG and PNG signatures are checked. Returns `{id}`; pass as `fileId` on an expense. |
| `GET /api/files/<id>?branch=<id>` | Expense access is checked against the session and active branch. Follow the redirect to a session-bound signed download, valid for 60 seconds. The signed URL is not a shareable public link. |

Use `?q=<opaque-token>` for a QR context, **including on member authentication and verification**. The server resolves the destination; it does not trust a role, organization, member identity or QR purpose supplied in a payload. A token is not a login. Do not combine a QR with an unrelated branch. Revoked codes return 410.

| Auth action | Body and next step |
| --- | --- |
| `signup` | `{name,email,password,phone,dial:"+91",accept:true,trial?}` → challenge. Terms acceptance is versioned and timestamped. |
| `login`, `recovery` | Login takes `{email,password}`, recovery `{email}`. Owners, managers, operators and temporary credentials require a code. Ordinary staff may receive the session directly. |
| `memberLogin`, `memberRecovery` | `{mobile,pin}` or `{mobile,birth:"DDMMYYYY"}` with a valid member entry QR → challenge, not private data. A setup PIN expires after 30 minutes. |
| `verify` | `{challenge,code}`, plus a new four-digit `pin` when `newPin` is true or `newPassword` for recovery/temporary staff credentials. Send codes and PINs as strings. Six-digit challenges expire in 10 minutes; five invalid attempts block verification. Reissue the initiating action after 30 seconds to resend. |
| `logout` | `{}` invalidates the current session and clears its cookie. |
| `demo` | Local demo only: `{"email":"owner@gymsync.test"}` signs into the seeded owner account. Use `empty@gymsync.test` for first-branch setup. Never enable demo login for real data. |

New account passwords need at least 15 characters and at most 72 UTF-8 bytes. The current phone normalizer accepts Indian mobiles, including a +91 prefix. UI date entry and historical imports support DD/MM/YYYY; operational API dates use `YYYY-MM-DD`, local time `HH:mm`, and pay periods `YYYY-MM`. Challenge and grant expiry use real elapsed time even when a demo day is fixed.

## Reproducible transaction

After signup and verification, make these requests as the new owner. Each row shows the **action** and its **payload**. The client wraps the payload in the envelope below. Replace placeholders with returned IDs. Use an empty demo branch to avoid conflicting with preloaded members.

| Action | Payload | Result |
| --- | --- | --- |
| `branch.add` | `{"name":"Atlas Club","city":"Bhopal"}` | `{switchTo}`; use that branch ID for subsequent calls. |
| `plan.save` | `{"name":"Quarterly","type":"Gym","days":90,"fee":270000,"joining":50000,"freeze":10,"sessions":0,"online":true,"renew":true,"status":"active"}` | `{id}` for the plan. |
| `admit` | `{"name":"Asha Rao","mobile":"9100000001","planId":"<plan-id>","amount":220000,"method":"Cash"}` | `{memberId,termId,billId,paymentId,pin}` for this paid admission. Deliver setup PIN privately. |
| `collect` | `{"billId":"<bill-id>","amount":100000,"method":"Cash"}` | `{paymentId}` for a second receipt. Use **either** this collection **or** the UPI flow below, not both. |

Ledger amounts, quotes and stored report totals are **integer paise**. ₹2,200 = `220000`. Allowed methods: `Cash`, `UPI`, `Card`, `Bank`. A payment of zero on admission or sale creates a bill without a receipt. Omitting the plan on admission creates only the member. The server calculates fee, eligible joining charge, discount and tax. Date and reference are optional for a desk payment; a confirmed UPI claim posts a payment, not another bill.

Example request for the final cash installment:

```json
{
  "key": "dc854431-e641-4d55-bc60-4d3cbb22ea4f",
  "action": "collect",
  "payload": { "billId": "<bill-id>", "amount": 100000, "method": "Cash" }
}
```

There is **no public receipt endpoint**. Refresh state and locate the returned `paymentId` in `b.payments`, then join `billId` to `b.bills`. Sample first and second receipts, abbreviated for a fresh branch:

```json
[
  {"id":"<payment-1>","billId":"<bill-id>","kind":"payment","receipt":"GS-00001","amount":220000,"prior":0,"remaining":100000,"method":"Cash"},
  {"id":"<payment-2>","billId":"<bill-id>","kind":"payment","receipt":"GS-00002","amount":100000,"prior":220000,"remaining":0,"method":"Cash"}
]
```

The [receipt drawer](../src/client/Payments.tsx) prints these snapshots or uses the browser's Save PDF option without another write. Current due for a non-void bill is `bill.total − sum(signed payments for bill)`. Refund and reversal records are negative. Historical receipt balances do not change as new installments arrive.

### Member-submitted payment instead of the cash installment

1. The owner configures `upi.save` with `{enabled:true,handle,name,password}` (reauthentication). The member signs in through the correct QR in a separate session.
2. As member, send `portal.claim` with `{"billId":"<bill-id>","amount":100000,"reference":"DEMO-2712-A"}`. Response `{id}` identifies the pending claim. Repeating a still-pending claim for the same bill returns its ID; due and cash totals remain unchanged.
3. As owner or a manager explicitly granted `confirm`, send `claim.review` with `{"id":"<claim-id>","confirm":false,"reason":"Credit not located"}` to reject it. The member can resubmit with a corrected reference and a new request key.
4. Only after checking the receiving account, send `claim.review` with `{"id":"<corrected-claim-id>","confirm":true,"checked":true}`. The returned `paymentId` identifies one new receipt. Refresh both sessions; a separate attempt to decide a closed claim conflicts. The claim, typed reference or return from a payment app is not bank verification.

## Retries and errors

Generate one `crypto.randomUUID()` per intentional business action. On an uncertain connection loss, resend the **same envelope**, including the same key and unchanged serialized payload, in the same actor, branch, QR destination and action context. A cached successful action returns its prior result without applying the mutation again. Reusing a cached key with changed data returns 409. Use a new key for a corrected submission or a separate installment. Do not auto-retry authentication or file uploads as business actions.

Replay storage is bounded, not an indefinite deduplication guarantee. The router keeps small results (serialized length under 2,500 characters), excluding sensitive or calculated responses such as display codes, payroll previews and reports. Entries are pruned on writes (24-hour target, 8,000-entry cap). Cached replies strip setup PINs and staff credentials. If the original credential was lost, explicitly reset it rather than repeating the sale. Reconcile selected-branch state before retrying an uncertain request outside this window.

Errors are JSON with `error` and, for the common error handler, `requestId`. Record the response's `X-Request-Id` for troubleshooting without recording the request body. Typical statuses: 400 invalid fields, 401 invalid credentials or OTP, 403 denied access/origin/inactive branch, 404 unknown record or endpoint, 409 stale or duplicate action, 410 replaced QR, 413 oversized request, 429 rate limit and 503 unconfigured email. A 5xx or lost connection is **not** confirmation of a successful payment. Keep the input and reconcile before submitting again.

## Action and access map

Branch staff need an active grant in the same organization. The server resolves permissions anew for each request. A base grant such as `billing` allows the corresponding edit unless paired with `billing.read`. Confirmation, reversal and export are distinct grants. Owner-only actions remain restricted even with a broad manager preset. A member receives a filtered projection of their own financial, attendance and fitness records. Public join/counter actions and the separate operator console do not grant gym staff access.

| Handler | Actions and important checks |
| --- | --- |
| [Account and branch](../src/server/auth.ts) | `branch.add` accepts optional `copy` source ID for independent plans only; `branch.switch {id}`; `branch.save` includes seven `hours`, `tax`, optional identity and social fields. `qr.replace` / `qr.print` take a destination `key`. Owner handles `staff.save`, `staff.reset`, `staff.remove` and software `subscription.order` / `subscription.cancel`. Operator handles `operator.policy` and `operator.confirm`. These orders are not gym payments. |
| [Ledger](../src/server/ledger.ts) | `plan.save`, `plan.delete` (unused draft), `admit`, `sell`, `collect`, `term` with `termId,mode,date,reason` and mode-specific fields. `member.edit`, `member.leave`, `member.return`, `member.pin`, `member.card`, `member.anonymize`. Reversal access: `reverse {id,reason}` or `refund {id,amount,reason}` against the original **payment** ID. Shop returns use their own action. |
| [Portal](../src/server/service.ts) | `portal.claim`, `portal.renew {planId,total,method,reference?}` (Desk or UPI), `portal.reminders {enabled}`, `portal.feedback {rating,note}`. `claim.review` / `renew.review` require owner or authorized manager. Desk renewal approval creates an unpaid bill; UPI approval applies the original quote. |
| [Growth](../src/server/growth.ts) | `growth.apply` / `growth.trial` require join or counter context. Staff handle `growth.verify`, `growth.accept`, `growth.reject`, `growth.lead`, `growth.follow`, `growth.convert`. `growth.offer` / `growth.schedule` require settings edits. `growth.message` records `open`, `sent` or `undo`, not provider delivery. |
| [Training](../src/server/training.ts) | `training.checkin {query}` accepts a member number, mobile or card. Members self-check in via gate/counter; overrides and backfills require settings access. Other suffixes include `checkout`, `correctVisit`, `voidVisit`, `entryRules`, `scheduleClass`, `book`, `cancelBooking`, `attend`, `transfer`, `schedulePT`, `completePT`, `reversePT`, `saveChart`, `publishChart`, `assignChart`, `finishWorkout` and `measurement`. Trainer assignments restrict client access. See [training](TRAINING.md). |
| [Operations](../src/server/operations.ts) | Prefix `operations.`: `previewImport` → `import {rows,signature,filename}` → optional `rollback`; `product`, `stock`, `sale`, `return`; `expense`, `removeExpense`; `punch`, `code`, `punchMode`, `mark`, `reviewPunch`, `shift`, `previewPay`, `approve`, `reopen`, `pay`. Form amounts such as product price/cost, expense amount, shift rate, adjustments, sale discount and historical row amounts are **decimal rupees** converted server-side. Cart item prices, quoted totals and approved payroll totals are paise. |
| [Reporting](../src/server/operations.ts) | `operations.report {"from":"2026-12-27","to":"2026-12-27","branch":"all","export":true}`. Reports grant required; export additionally requires `export`. Only an owner can consolidate. Omit branch for the current branch. Returns summary, rows and chart groups, not an XLSX file; the [client](../src/client/Operations.tsx) writes Excel. See [operations](OPERATIONS.md). |

### Attendance and pay scope

`own` controls personal attendance and time punches. `ownSalary` allows the employee’s own pay statements, not payroll administration. Helpers receive attendance only by default. A shift shown to someone without salary or payroll permission excludes rate, pay basis and divisor. On branch expiry, the state response omits operating records; permitted reports remain available through the report action, and the owner can renew or switch branches.

### Private data retention

The owner can submit `retention.save` with `{"days":90,"confirmed":true}`. Choose 30–3,650 whole days, or 0 for manual review. A nonzero policy requires explicit confirmation. The [worker](../src/server/worker.ts) performs the limited removal described in the [runbook](RUNBOOK.md); saving the policy does not erase data immediately. See the [retention test](../tests/retention.test.ts).

### Support is not impersonation

The [support module](../src/server/support.ts) defines one owner-approved diagnostic session per branch. `support.grant` takes `{operatorId,topic,minutes,approved:true}` on the active branch. Topics are `Access`, `Scheduling`, `Reminders` or `Setup`, and durations 15, 30 or 60 minutes. The owner can send `support.revoke {id}`. Only the designated authenticated platform operator may use `support.inspect {branch,id}`. A live grant returns limited counts and configuration flags, not personal records, payments, QR secrets, staff sessions or free-form notes. Each grant, inspection and revocation is audited. Do not send real member information in a support request.

The [support tests](../tests/support.test.ts) exercise the grant rules and the [HTTP test](../tests/http.test.ts) verifies the owner/operator boundary and revocation. Each inspection revalidates the grant, including retries with the same key.

## Adapters and limits

- Demo uses seeded fictional accounts, exposes `demoCode` on challenges and supports simulated software checkout failure and `subscription.demo` confirmation. The [worker](../src/server/worker.ts) uses SMTP outside demo mode; it polls every 15 seconds and attempts at most four code deliveries before expiry. Configure `SMTP_URL` and `MAIL_FROM` outside source control.
- There is no automated gym bank-settlement feed, outbound WhatsApp delivery confirmation or payment-provider refund transfer. A human confirms gym receipts; software orders can also use the private billing gateway below. Use test references only in demo.
- [Storage](../src/server/store.ts) uses SQLite for local demos without a MongoDB URI. Non-demo requires MongoDB transactions, a built client and HTTPS origin. File bytes live in a private local directory; the database and filesystem do not form one distributed transaction. Signature checks do not replace a full upload scanner.
- The action envelope is validated, but payloads use handler-specific validation rather than a complete generated OpenAPI schema. The state endpoint is a role-filtered snapshot, not a paginated external API. The client refreshes after writes and periodically; it is not a real-time bank feed. Verify scaling, provider hardening and production access policy before launch.

For executable examples, see [admissions and adjustments](../tests/billing.test.ts), [role/branch isolation and UPI approvals](../tests/access.test.ts), [leads and reminder state](../tests/growth.test.ts), [training](../tests/training.test.ts) and [operations](../tests/operations.test.ts).

### Private gateway for software subscriptions

`POST /integrations/billing` accepts up to 8 KiB of raw JSON with `Content-Type: application/json`. This is a **custom callback**, not a configured payment provider. The gateway must authenticate and reconcile the upstream order first. It does not use browser cookies, Origin or X-GymSync. Without a configured `BILLING_WEBHOOK_SECRET` of at least 32 bytes the endpoint responds with 503.

- Send `X-Timestamp` as ten decimal Unix seconds, within 300 seconds of server time. Set `X-Signature` to the lowercase hex HMAC-SHA256 of the timestamp, a literal period, then the exact raw body bytes, keyed by the shared secret. Reformatting JSON changes the signature.
- Exact body fields: `eventId` (1–128 characters), `branchId` and `orderId` (UUIDs), `type` (`order.paid` or `order.failed`), `amount` (positive integer paise equal to the order fee), `currency` (`INR`) and `reference` (1–120 characters). No additional fields.
- A matching pending order returns `{"duplicate":false}`. Re-deliver the same event ID, reference and outcome with a fresh signature for `{"duplicate":true}`. A conflicting event or amount returns 409; malformed messages return 400 and invalid time or signature returns 401. A paid order activates the quoted branch; a failure leaves it unactivated. Neither posts a gym receipt. See [implementation](../src/server/subscriptions.ts) and [callback tests](../tests/subscriptions.test.ts).
