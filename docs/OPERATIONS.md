# Front desk and back office

This guide covers the implementation in [Payments](../src/client/Payments.tsx), [Operations](../src/client/Operations.tsx), [the operations handlers](../src/server/operations.ts), [the ledger](../src/server/ledger.ts) and [the request dispatcher](../src/server/service.ts). Routes below are hash routes within the selected branch. Amounts in the ledger are signed integer paise. Input fields labelled ₹ take rupees.

## Receipts and UPI review · S08–S11

1. Open **Payments** (`#payments`) as a billing user. Start with the current month, select **Today**, or choose the dates explicitly. Filter by name, mobile, member number, receipt, reference, category and method. Dates are inclusive. A dashboard bar opens that exact day. Refunds and reversals reduce the net and the subtotal for their original method.
2. Select a receipt or its printer icon. The drawer uses the stored bill, payment and identity snapshots. **Print / Save PDF** opens the system print dialog. Reprinting does not post a second payment. **Share sign-in link** uses the device share sheet or clipboard; the recipient signs in to see their history. It does not distribute an unauthenticated receipt URL or a PDF attachment.
3. In a member profile, **Payments** shows all-time history and outstanding bills even if nothing has been paid. **Collect** opens the checkout for that specific bill. A registration without a bill creates neither a payment nor a receipt.
4. For an authorized owner or manager, **Review UPI** (`#review`) separates unconfirmed claims and renewals from posted payments. Compare the receiving account, time, amount and reference against the actual bank transaction. The screenshot, application return and reference alone are not proof. Reject with a reason if not received. The member can submit a corrected claim. A verified claim posts one receipt; a desk renewal creates an unpaid bill. Online join claims go to **Join requests**.
5. A user with reversal access can open an original receipt, choose **Reverse error** or **Record refund**, enter a reason and confirm. Reversal corrects a mistaken payment. A refund records money already returned and can be partial. Both are separate negative ledger records. The original receipt stays available. These actions do **not** transfer money or automatically grant a credit/cancel a plan. Return retail purchases through **Shop**.

The payment list and receipt drawer use the role-filtered branch response. An old receipt reprints its original transaction balance, not the current balance. The original branch logo is not versioned with receipts. Imported payment times not in the source are labelled **Imported**. Bank matching and receipts rely on the operator's confirmation, not a bank feed. Paper output, device sharing and bank settlement are not proven by the domain tests below.

## Historical import · S07

Open **Import members** (`#imports`) with editable import permission. Download **Sample CSV**. It includes two installments on the same Half-yearly term. Add that plan first, or change the sample to an unambiguous catalogue name. Never upload actual customer records to a demo.

- Use CSV or a visible XLSX worksheet with headings, up to 5,000 data rows and 200 columns. The file and JSON request each have a 12 MB cap. A very wide file may need splitting. Convert XLS to XLSX and paste calculated values instead of formulas first.
- Require **Name** and **Mobile**. Mappings include original number, contact and demographic fields, joining date, plan, dates, prices, payments, UTR, prior receipt and notes. Use DD/MM/YYYY or ISO dates, not ambiguous two-digit years. A missing end date is calculated inclusively from the matched plan. The historical fee is the original billed fee before discount, not a reason to add the current joining fee or current tax.
- Reuse the same ID, mobile, plan and dates for installments. Different non-overlapping dates produce separate terms. Conflicting identities, ambiguous plans, overlapping terms, impossible totals, reused references or old receipts and undated payments block the batch. Shared household numbers need manual resolution. Imported members have no reusable PIN; staff can issue a setup PIN after confirming identity.
- Review the sample mappings and **Preview**. Correct individual rows and preview again, or download the rejected rows with reasons. Explicitly confirm only when rejected count is zero. The server reruns the checks inside the write transaction. A repeat of the same normalized rows is skipped. Each committed batch stores counts and a signature, not a copy of the workbook. Imported receipts do not increment current receipt numbering. Collections use actual payment date.
- **Roll back** removes just the batch-created rows and records who did it and why. The server compares related member/term/payment/activity fingerprints first. Changed records block rollback. Keep a tested backup before large imports.

The importer parses the workbook locally, then validates and commits synchronously. The progress indicator reports the active phase, not a resumable background job or a live row counter. An installment identical in every mapped field to another is treated as a replay; give legitimate identical installments distinct references. Online reminder consent is not inferred from imported history.

## Attendance, shifts and pay · S18

The helper preset includes attendance only. The owner can grant **Own salary statements** separately. Without that grant or payroll permission, the API omits pay statements and removes pay rates from personal shift records. Granting access to personal pay does not permit payroll administration.

| Route | Operator task |
| --- | --- |
| `#attendanceStaff` | Review the selected branch day. Select a state, give a reason and save. Select the same state to clear it. **Mark remaining present** skips marked and locked records. Original clock-in/out and correction history are retained. |
| Staff QR / `#punch` | A signed-in staff member clocks in and out. A static QR may be photographed. Payroll editors may require the branch QR plus the six-digit code from the attendance display, refreshed every minute. The code is time-limited, not a physical presence guarantee. |
| `#shifts` | Select the employee, effective and employment dates, hours, weekly offs, daily/monthly rate and divisor. A new effective date preserves earlier pay rules. A zero monthly divisor uses actual calendar days. Weekly offs are entered explicitly on the register; the text schedule is guidance, not automatic attendance. |
| `#salary` | Preview a month, inspect units and unresolved entries, enter adjustments, approved commission and rounding preference. Resolve missing/overnight punches and unmarked days before locking. Approved statements are visible to the employee and payroll-authorized users. |

Present and paid week off count as 1, half day 0.5, absence and unpaid leave 0. Proration uses exact fractional units; only the final period total is rounded to the selected paise or rupee precision. An approved **unpaid** statement can be reopened with a reason. Recording payment links exactly one expense; that expense cannot be edited independently. An already paid statement stays locked: record later corrections as a separately documented adjustment in a subsequent period. No bank transfer, statutory payroll, automatic commission computation, or external payroll filing is performed.

## Retail, expenses and reporting · S19

- **Shop** (`#shop`): add a product with a branch-unique SKU, cost, selling price and low-stock level. Positive adjustments receive stock; negative adjustments reduce it. Give a reason. Add items to a cart, select a member or walk-in, enter the payment method and optional reference. Users with billing edit access may apply discounts. Check the branch tax, then confirm payment. Server-side stock and pricing checks precede posting the sale and receipt. **Sales & returns** records an entire order refund, optionally restocking its items. Partial line returns are not implemented.
- **Expenses** (`#expenses`): filter inclusive dates. Add a standard or custom category, method, amount and note. Optional JPEG, PNG or PDF proof is subject to the API's private file checks and size limit. Edits preserve previous versions. Removing a manual expense requires a reason and excludes it from reporting. Never enter linked payroll costs again.
- **Reports** (`#reports`): choose a period and apply. Owners may select any of their assigned branches or consolidate them; other report viewers remain within the active branch. Totals use confirmed payments less signed refunds/reversals, not invoices, software orders or pending claims. Cash-basis profit subtracts posted expenses. Shop collections are a subset of net collections, not an additional revenue line. Plan value uses sale dates. Aging is measured at the selected end date.
- Expand a breakdown and select a row for its underlying records. Each ratio states the population being counted. **Export Excel** requires export access in addition to reports. It reruns the selected query and builds Summary, Detail and Breakdowns sheets in the browser. The Detail sheet mixes event types: sum payment, reversal and refund rows only for net receipts; do not add sale values or outstanding balances. Text that could be interpreted as a spreadsheet formula is neutralized. Notes, personal contact details, medical records, credentials and file handles do not appear in the reporting projection.

Reports are generated on demand, not from a historic accounting close. Current roster, cohort state and corrections can change subsequently generated reports. Consolidation uses each branch's own stored local dates. The web app does not execute stock fulfillment or payment-provider operations outside the ledger.

## Verification evidence

From the project root run `node --test tests/billing.test.ts tests/operations.test.ts` and `npm run typecheck`. The [billing tests](../tests/billing.test.ts) use a disposable SQLite database and the [operations tests](../tests/operations.test.ts) use in-memory fictional records. Neither suite needs a bank, messaging service or running server.

| Requirement / source pages | Automated check | Observed |
| --- | --- | --- |
| S05–S06 · 06–21 | First and last day, early and lapsed renewal, freeze limit, early resume, future dates and reminders, original referral | 29 Nov 2026 + 90 inclusive days ends 26 Feb 2027; three frozen days move it to 1 Mar 2027 |
| S08–S11 · 12–24, 30–43 | Reload owner/member views, reject overpayment, post installments, reverse, refund, reject duplicate UPI reference, two renewal approvals after a price change | One approved quoted renewal, original dates preserved, outstanding balance reconciled down to one paise |
| S07 · 14–21 | One ₹5,000 term, ₹3,000 UPI in August and ₹1,000 cash in September; repeat import, rollback, invalid data, returning terms, 5,000 rows | ₹1,000 due; ₹0 November collections; old receipt numbering preserved |
| S18 · 51–54, 60, 66 | Clock rules, duplicate punches, overnight review, unmarked/locked periods, approval, reopening, adjustments, linked expense | One present + half + paid off + leave at ₹1,000/day = ₹2,500; duplicate posting refused |
| S19 · 21–24, 64–66 | Counter stock, tax, discount, insufficient stock, receipt and return; report, adjustments and exclusions | ₹39,194 collected − ₹29,491 expenses = ₹9,703; one-paisa edit reconciled |
| S20 · cross-cutting | Unknown/other branch, reports-only and read-only permissions, member denial, redacted report rows | Denied requests rejected; no private note in consolidated data |

The 16 tests above and the TypeScript check passed during implementation. A separate in-memory rendering check exercised the eight Operations views and the receipt, review, payment register and profile history components. A smoke test of the production exporter reopened the generated workbook with ExcelJS: Summary and Detail agreed at ₹2,200.01, Breakdowns was present, and a formula-like member number remained escaped text. These checks do not substitute for browser testing, opening a file in desktop Excel, MongoDB contention checks, phone camera scans, physical print QA or live provider certification. See the project-level acceptance checklist for any additional evidence.
