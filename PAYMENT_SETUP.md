# Payment Gateway Setup — Razorpay Standard Checkout

JOHN AXEN Apparel collects online payments through **Razorpay Standard Checkout**
(UPI, Credit Cards, Debit Cards, Net Banking and other methods enabled on your
Razorpay account). This guide covers local testing, Razorpay Test Mode, webhooks,
hosting and go-live.

The website design, catalogue, admin tabs and customer accounts are unchanged.
The only additions are the secure checkout in the cart flow and an admin
**Payments** tab.

---

## 1. How it works

```
Customer browser                    Payment backend (server/server.js)              Razorpay
───────────────                    ─────────────────────────────────────           ────────
Pay Now  ───────────────────────►  POST /api/payments/orders
                                     • recomputes subtotal/tax/shipping from
                                       items + pricing (rejects a tampered total)
                                     • creates a Razorpay Order (amount in paise)
          ◄───────────────────────  { providerOrderId, amount, keyId, lookupKey }  ──────► POST /orders
Razorpay Checkout opens (checkout.js)
Customer pays ───────────────────────────────────────────────────────────────────►  payment (authorized / failed)
Checkout handler  ───────────────►  POST /api/payments/verify
                                     • verifies HMAC signature (order_id|payment_id)
                                     • fetches the payment from Razorpay
                                     • captures it if it is only authorized
                                     • stores transaction, marks order paid ONLY
                                       when captured amount >= order total
          ◄───────────────────────  { paymentStatus, paidPaise, paymentId, ... }
Order page shows Paid + payment ID; admin Orders allows dispatch.
```

Razorpay also sends **webhooks** (`payment.captured`, `payment.failed`, …) to
`POST /api/webhooks/razorpay`. They are signature-verified against the raw request
body, stored in `webhook_events` for idempotency and used to sync missed payments
(e.g. customer closes the window before the browser handler runs) and refund
statuses. The admin **Payments** tab can also re-check any order against Razorpay.

### Security rules implemented

| Rule | Where |
| --- | --- |
| Razorpay **key secret** and **webhook secret** never leave the server | `server/lib/payments.js` (`getPublicConfig` only returns the publishable `keyId`) |
| Payment orders are created through the backend | `POST /api/payments/orders` |
| Order total is computed on the server from items + pricing; client `expectedTotal` mismatch is rejected (`TOTAL_MISMATCH`) | `normalizeCreateInput` in `server/lib/payments.js` |
| Checkout signature verified server-side (`HMAC-SHA256(order_id|payment_id, key_secret)`) | `verifyPaymentSignature` in `server/lib/razorpay.js` |
| Payment fetched from Razorpay and **captured** before an order is marked paid | `verifyPayment`, `applyPaymentEntity` |
| Webhook signatures verified against raw body (`X-Razorpay-Signature`) | `handleWebhook` |
| Webhook + verify idempotent — one captured transaction per payment ID, duplicate deliveries ignored | `webhook_events`, `applyPaymentEntity` |
| Captured payments are never downgraded by late/failed events | `applyPaymentEntity` |
| A second captured payment on an already-paid order is flagged `Duplicate` and excluded from collected totals (refund it from the Payments tab — no auto-refund) | `statsFromData`, admin Payments table |
| Amount mismatch / unknown orders in webhooks are ignored for order state | `handleWebhook` |
| Refunds require admin login, cannot exceed the refundable balance, use an idempotency key | `POST /api/admin/payments/refund` |
| Admin console is protected by a separate password → HMAC-signed token (12 h, kept in `sessionStorage`); 8 wrong attempts per IP → 10-minute lockout | `server/server.js` |
| Dispatch/fulfilment is blocked for online orders until payment status is **Paid** | `paymentBlocksFulfilment` in `src/admin.js` |
| Manual payment-status changes need confirmation; marking paid manually is only for offline settlements (bank transfer / cash) | Orders tab in `src/admin.js` |
| `PAYMENTS_MODE=mock` is refused when `APP_ENV=production` unless `ALLOW_MOCK_PAYMENTS=1` | `createApp` in `server/server.js` |

**Requirements:** Node.js **22.5 or newer** (uses built-in `node:sqlite`, global
`fetch`; tested on Node 26). No `npm install` is needed — there are no third-party
dependencies.

---

## 2. Run the app locally

From the repository root:

```powershell
node server/server.js
```

Open **http://127.0.0.1:8787/** — the server serves the storefront (`src/`) and the
API (`/api/*`) from the same origin, so no configuration is needed in the browser.

At startup the server prints the payment mode, store path and webhook status.
If `ADMIN_PASSWORD` is not set, it generates one and prints it in the console
(local testing only — always set `ADMIN_PASSWORD` on a real server).

### Local mock mode (no Razorpay account needed)

Mock mode records successful, failed and cancelled test payments in the same
database tables as real payments, so you can try the whole flow offline. The
customer payment window shows three test buttons instead of Razorpay Checkout.

```powershell
$env:PAYMENTS_MODE = "mock"
$env:ADMIN_PASSWORD = "choose-a-strong-password"
node server/server.js
```

> Mock mode moves no real money and is for local testing only. Never use it for
> real customers. It refuses to start with `APP_ENV=production`.

Switch back to real Razorpay mode by removing `PAYMENTS_MODE=mock`
(`PAYMENTS_MODE=razorpay` is the default).

---

## 3. Connect Razorpay (Test Mode first)

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) and make
   sure the dashboard is in **Test Mode** (toggle at the top).
2. **Account & Settings → API Keys → Generate Test Key.** Copy the **Key ID**
   (`rzp_test_…`) and **Key Secret** (shown only once).
3. **Account & Settings → Webhooks → Add New Webhook.**
   - **Webhook URL:** `https://<your-backend-host>/api/webhooks/razorpay`
     (for local testing use an HTTPS tunnel such as ngrok/Cloudflare Tunnel and
     use that URL).
   - **Secret:** generate a long random string and copy it.
   - **Events:** `payment.captured`, `payment.failed`, `payment.authorized`,
     `order.paid`, `refund.created`, `refund.processed`, `refund.failed`.
4. In the repository root copy `.env.example` to `.env` and fill in:

   ```dotenv
   APP_ENV=development
   PAYMENTS_MODE=razorpay
   RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxxx
   RAZORPAY_KEY_SECRET=your_test_key_secret
   RAZORPAY_WEBHOOK_SECRET=the_secret_you_entered_on_the_webhook
   ADMIN_PASSWORD=choose-a-strong-password
   SESSION_SECRET=a-long-random-string
   ```

   `.env` is git-ignored (`.env.*` too, except `.env.example`). Keep secrets in
   `server/.env`, the root `.env`, or your hosting provider's environment
   variables. **Never paste the key secret into a chat, ticket, frontend file or
   commit.** Real environment variables always win over `.env` values.

5. Start the server: `node server/server.js`. The console should show
   `Payments: Razorpay TEST mode` and `Webhook: configured`.

### Test-Mode checklist

Use the demo customer `buyer@demo.in` / `demo123` and admin `admin@johnaxen.app` /
`admin123`, then open **Admin → Payments** and connect with `ADMIN_PASSWORD`.

| Test | Steps | Expected |
| --- | --- | --- |
| Successful payment | Add a product to cart → checkout → **Pay Now** → pay in Razorpay Checkout with a Razorpay test method (test UPI success / test card) | Modal shows "Payment verified"; order page shows **Paid**, **Confirmed**, payment ID, method; Admin → Payments lists the order with a captured transaction and the collected total increases |
| Failed payment | In Razorpay Checkout use a test failure method (e.g. card `4000 0000 0000 0002` or a failing UPI test handle) | Order stays **Awaiting Payment / Pending**; a failed attempt with the reason appears in Admin → Payments and Orders is blocked from dispatch |
| Cancelled checkout | Close the Razorpay window without paying | Modal shows "Checkout closed"; no payment recorded; order stays Pending; **Retry payment** / **Pay now** opens checkout again |
| Retry after failure | From the modal or the order page | Same open provider order is reused within 30 minutes; no duplicate collected total |
| Status sync / webhook | Pay, then close the window before the browser handler finishes; on the order page tap such a case via the modal "Check payment status" | Server status lookup returns the captured payment and the order confirms automatically |
| Admin refund | Admin → Payments → Refund on a captured transaction | Refund recorded (Pending → Processed via webhook or Recheck); Refunded / Net collected KPIs update; order shows the refunded amount |
| Excel report | Admin → Payments → **Export Excel** | Downloads `John-Axen-Payment-Report-YYYY-MM-DD.xlsx` (Summary, Order-wise Payments, Transactions, Refunds, Customers) |

Verify in the database (`server/data/payments.sqlite` unless `PAYMENT_DB_PATH`
is set):

```sql
SELECT app_order_id, status, amount_paise, paid_paise, captured_paise, payment_id, environment FROM payment_orders;
SELECT payment_id, app_order_id, status, amount_paise, method, signature_verified, duplicate_of_paid, error_code FROM transactions;
SELECT refund_id, payment_id, amount_paise, status, reason FROM refunds;
SELECT event_id, event_type, signature_valid, processed FROM webhook_events;
```

> Tip: `node` does not ship a SQLite CLI. Use any SQLite viewer, or a small
> `node -e "const {DatabaseSync}=require('node:sqlite'); ..."` snippet.

### Real Razorpay Test-Mode confirmation

Automated tests (section 7) use a fake Razorpay API to prove the code paths.
A final manual pass with **your own Test-Mode keys** and a public webhook URL
(so Razorpay delivers real webhooks) is still required before going live.

---

## 4. Hosting the payment backend

GitHub Pages serves static files only — it cannot run `server/server.js`. The
storefront can stay on GitHub Pages, or you can host everything together.

### Option A — One Node host serves the site and the API (simplest)

Deploy the repository to any Node-capable host (Render, Railway, Fly.io, a VPS
with a reverse proxy, etc.):

- **Build command:** none
- **Start command:** `node server/server.js`
- **Environment variables:**

  ```dotenv
  APP_ENV=production
  HOST=0.0.0.0
  PAYMENTS_MODE=razorpay
  PUBLIC_APP_URL=https://your-domain.example
  RAZORPAY_KEY_ID=rzp_test_or_live_...
  RAZORPAY_KEY_SECRET=...
  RAZORPAY_WEBHOOK_SECRET=...
  ADMIN_PASSWORD=...
  SESSION_SECRET=...
  PAYMENT_DB_PATH=server/data/payments.sqlite
  ```

- **Persistent disk:** mount a disk for the SQLite file or point
  `PAYMENT_DB_PATH` at a persistent volume. Payment orders, transactions,
  refunds and webhook events live there. Back it up regularly.
- Put HTTPS in front (most platforms do this automatically). Razorpay Checkout
  and webhooks require a public HTTPS URL.
- Webhook URL: `https://<host>/api/webhooks/razorpay`.

### Option B — Keep GitHub Pages for the site, host only the API

- Set `SERVE_STATIC=0` on the API server.
- Set `ALLOWED_ORIGINS=https://ravindrajainex-debug.github.io` (add your custom
  domain origin too, e.g. `https://www.johnaxen.com`).
- In `src/index.html`, set the payment API base URL:

  ```html
  <meta name="ja-payments-api" content="https://payments.your-domain.example" />
  ```

  (or set `window.JA_PAYMENTS_API_BASE` before `payments.js` loads).
- Deploy the updated `src/` to GitHub Pages. If the API base is empty and the
  static site has no payment server, **Pay Now** shows "Payment server
  unavailable" and the order is saved as Awaiting Payment — it never marks an
  order paid locally.

> The GoDaddy domain (`johnaxen.com`) still needs the final DNS decision
> (apex + `www` vs `shop.johnaxen.com`) before a custom domain can be attached.

---

## 5. Go-Live checklist (after successful Test-Mode testing)

- [ ] Razorpay merchant account / KYC approved; Live Mode enabled.
- [ ] Complete every row of the Test-Mode checklist with real test keys and a
      public webhook URL; check the `webhook_events` table shows verified events.
- [ ] Regenerate keys in Live Mode: `RAZORPAY_KEY_ID=rzp_live_…`, new key secret.
- [ ] Update the webhook: live URL `https://<host>/api/webhooks/razorpay`, live
      events as listed above, new `RAZORPAY_WEBHOOK_SECRET`.
- [ ] Server env: `APP_ENV=production`, `PAYMENTS_MODE=razorpay`, strong
      `ADMIN_PASSWORD`, long `SESSION_SECRET`, `HOST=0.0.0.0`.
- [ ] Confirm `PAYMENTS_MODE=mock` is not used and `ALLOW_MOCK_PAYMENTS` is absent.
- [ ] Persistent storage + backup for `PAYMENT_DB_PATH`; HTTPS enabled.
- [ ] Do one small real live payment and verify it in Razorpay Dashboard →
      Payments, Admin → Payments, and the order confirmation; then refund it
      from Admin → Payments and confirm the status updates via webhook/Recheck.
- [ ] Keep the key secret and webhook secret only in the host's secret manager.

To switch to Live Mode, change only the server environment variables — the
frontend reads the public key and environment from `/api/payments/config`.

---

## 6. Admin Payment Management

**Admin Panel → Payments** (Platform Admin / Owner only, permission
`payments`). Enter the `ADMIN_PASSWORD` to connect. The console shows:

- **Connection & mode:** `TEST MODE`, `LIVE MODE`, `MOCK MODE (local tests)` or
  `NOT CONFIGURED`, plus warnings for a missing webhook secret or duplicate
  captured payments.
- **KPIs:** Net collected (gross – processed refunds), Successful payments,
  Failed payments, Pending payments (open payment orders), Refunded, Refund
  pending, Advance collected, Payment orders (paid / duplicates).
- **Order-wise payments:** app order, Razorpay order, receipt, customer, type
  (test/live/mock), order total vs amount due now, captured, refunded, payment
  status, payment ID, failure reason, created/paid timestamps, **Recheck**
  (re-fetch from Razorpay and re-apply missed webhooks/refunds).
- **Transactions:** every attempt (captured, authorized, failed, duplicate),
  payment transaction ID, amount, method, signature-verified flag, error
  code/description, **Refund** button (only when a refundable balance exists).
- **Refunds:** refund ID, payment, order, amount, status (pending / processed /
  failed), reason, updated time.
- **Customer payment history:** orders, paid/pending counts, failed attempts,
  captured, refunded, net paid, last activity (all dates, unaffected by filters).
- **Webhook events:** event ID, type, signature validity, processed flag, note.
- **Export Excel:** downloads the filtered report as `.xlsx`.
- **Filters:** search (order, Razorpay IDs, payment ID, receipt, customer name,
  email, company, mobile), payment status, date range. Customer history always
  covers all dates.
- **Order-wise payment status (this browser):** a fallback table built from the
  shop's local orders, visible even when the backend is not connected.

**Orders tab:** Dispatch and status changes to Shipped/Delivered are blocked
until an online order is **Paid**. Manual payment status changes require a
confirmation dialog; marking an order Paid without a gateway payment ID is for
offline settlements only and is labelled "Manual / offline".

---

## 7. API reference

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness + payment mode/environment |
| GET | `/api/payments/config` | Public config: mode, environment, publishable `keyId`, currency, checkout script URL, brand |
| POST | `/api/payments/orders` | Create (or reuse) a Razorpay/mock order for an app order |
| POST | `/api/payments/verify` | Verify `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`; fetch + capture; update order |
| POST | `/api/payments/failed` | Best-effort log of a checkout `payment.failed` event |
| POST | `/api/payments/status` | Customer status lookup using `appOrderId` + `lookupKey` (returned when the order was created) |
| POST | `/api/payments/cancel` | Cancels open local payment orders for an app order (e.g. customer cancels order) |
| POST | `/api/payments/mock/complete` | Mock mode only: `{ providerOrderId, outcome: success \| fail \| cancel }` |
| POST | `/api/webhooks/razorpay` | Razorpay webhook receiver (raw-body HMAC signature) |
| POST | `/api/admin/login` | Password (`ADMIN_PASSWORD`) → Bearer token (12 h) |
| GET | `/api/admin/session` | Token validity + environment |
| GET | `/api/admin/payments` | Admin dataset: stats, orders, transactions, refunds, customers, webhooks (`?q=&status=&from=&to=`) |
| GET | `/api/admin/payments/export` | Excel report (`.xlsx`) for the same filters |
| POST | `/api/admin/payments/reconcile` | Re-fetch a payment order (and its payments/refunds) from Razorpay |
| POST | `/api/admin/payments/refund` | Refund a captured payment (`paymentId`, `amountPaise`, `reason`, `idempotencyKey`) |

Admin endpoints require `Authorization: Bearer <token>`; repeated wrong admin
passwords from one IP trigger a 10-minute lockout. Request bodies are limited
to 256 KB (1 MB for webhooks) and customer-facing input is length-validated.

---

## 8. Tests

```powershell
# Backend: 63 checks against an in-process app + fake Razorpay API
node server/test/payments.test.js

# Browser E2E (64 checks): mock mode flow + Razorpay path with stubbed checkout.js
# Requires Playwright (set PLAYWRIGHT_PATH to its module folder if not resolvable) and Microsoft Edge
$env:PLAYWRIGHT_PATH = "<path to node_modules\playwright>"
node server/test/e2e/payments-ui-test.js

# Mobile 390×844 overflow check for the checkout modal and Payments tab
node server/test/e2e/pay-mobile-check.js
```

The backend test covers: unconfigured mode, mock-mode guard, signature
verification, authorized → capture, failed → captured upgrade, duplicate
payment flagging, amount-mismatch rejection, webhook signature + idempotency,
refund idempotency and limits, reconcile, advance/balance payments, CORS,
static serving, path traversal protection and the `.xlsx` report.

The browser E2E covers: Pay Now label, mock-mode failed/cancelled/success
flows, order page payment panel, reload persistence, quote flow, admin console
connect/login/error, KPIs, tables, filters, refund, Excel download, order
dispatch guards and manual mark-paid confirmation; then the Razorpay path
(checkout.js loaded dynamically, `order_id`/key/amount/prefill passed, dismiss,
retry reuse, `payment.failed`, handler → verify → capture, bad signature
rejection, webhook → status sync, admin view).

---

## 9. Current limitations / notes

- **Razorpay Test-Mode and Live-Mode verification with real keys, real webhook
  delivery and production hosting are still pending** — the code paths are
  verified only against the fake provider and mock mode until keys are added
  and the backend is hosted.
- Shop customer accounts, products and orders remain in browser storage
  (`localStorage` / IndexedDB) as in the demo; the payment database is the
  server-side record for money movement. Finance reconciliation should use
  Admin → Payments / the Excel report.
- SQLite is a single-file database suitable for one server instance. Run a
  single instance (or move to a server database) if you scale horizontally, and
  back up the file.
- Advance payments: when enabled in Settings and the order total reaches the
  threshold, Pay Now collects the advance; the balance can be paid later from
  the order page and the order is marked Paid once the full total is captured.
- A duplicate captured payment (customer paid twice) is never auto-refunded; it
  is flagged and excluded from collected totals so the admin can refund it from
  the Transactions table.
- Failed/cancelled attempts are visible to the admin but not to the customer as
  separate order states (the customer sees Pending / Paid / Partially Paid).
- Razorpay Orders cannot be "closed" through the API used here; an unpaid local
  payment order stops being reused after 30 minutes or when the customer
  cancels the order.
- The admin console password (`ADMIN_PASSWORD`) is separate from the shop admin
  login (`admin@johnaxen.app` / `admin123`); both are required to reach Payment
  Management.
