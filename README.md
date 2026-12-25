# JOHN AXEN — working demo

A self-contained, mobile-first e-commerce and inventory app for John Axen —
premium storefront, size-wise stock, an on-canvas product customiser with
approval downloads, customer checkout, admin operations and vendor purchase
orders.

**Brand:** JOHN AXEN logo in the header, drawer, footer, login and
create-account pages.
**Company:** Big Deal Creations · GSTIN 27AAMCA0621Q1ZE ·
[info@johnaxen.com](mailto:info@johnaxen.com) · [6363 35 5252](tel:+916363355252)

## Run it

### Full app with payments (recommended)

Requires **Node.js 22.5+** (no `npm install` needed — the payment backend has no
dependencies).

```powershell
node server/server.js
```

Then open **http://127.0.0.1:8787/**. This serves the storefront (`src/`) and the
payment API (`/api/*`) from the same origin. Without Razorpay keys, **Pay Now**
reports that online payment is not configured and keeps the order as Awaiting
Payment; see [PAYMENT_SETUP.md](PAYMENT_SETUP.md) for Razorpay Test-Mode keys,
webhooks, local mock mode and hosting. For a quick offline demo of the full
payment flow:

```powershell
$env:PAYMENTS_MODE = "mock"; $env:ADMIN_PASSWORD = "choose-a-password"; node server/server.js
```

### Static preview only (no payments)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/serve.ps1 -Port 8787
```

Then open **http://127.0.0.1:8787/**

**Mobile preview:** open **http://127.0.0.1:8787/mobile-preview.html** for a
phone-frame view of the same app at 390 × 806 with tabs for Shop, Product,
Customiser, Cart, Checkout, Orders, Admin and Vendor.

Opening `src/index.html` directly works for a quick look, but reloads reset the demo.
The static GitHub Pages site (https://ravindrajainex-debug.github.io/JOHN-AXEN/)
cannot run the payment API; host `server/server.js` (or point
`<meta name="ja-payments-api">` at a hosted backend) to accept payments online.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Customer | `buyer@demo.in` | `demo123` |
| Platform admin | `admin@johnaxen.app` | `admin123` |
| Inventory manager | `inventory@johnaxen.app` | `inventory123` |
| Sales & orders | `sales@johnaxen.app` | `sales123` |
| Vendor | `vendor@stitchcraft.in` | `vendor123` |

New registrations require company name, contact person, email, mobile and password.
Email verification is simulated with code `123456`.

## What works

**Storefront**
- Dynamic categories and styles managed in Admin (8 categories / 16 styles seeded);
  active categories appear automatically in navigation, filters and footer, and
  uploaded category images appear as a Shop-by-category strip on the shop page
- Search and filters (audience, category, colour, size, price, stock); deactivated or
  removed products and categories stay hidden from customers
- Colour swatches with per-colour product imagery and live stock
- Product page with size-wise available stock and multi-size quantity entry
- MOQ and lead-time checks; add to cart, order now, request quote
- Cart with GST and totals; public demo data is clearly local
- **Contact page** with company name, GSTIN, clickable email and a bold
  tap-to-call number, plus an enquiry form

**Customiser** (`Customise` on any product)
- Product photo as the design canvas
- Upload PNG / JPG / SVG logo; PDF/CDR retained as an attachment with a live brand-logo preview
- Add text with colour, drag / resize / rotate with gold handles
- Print or embroidery, placement presets, front/back views
- Width × height in cm or inches shown beside the design
- Remove white background from raster logos
- Save design, approve design, attach design to cart
- Download approval mockup as **PNG / JPG / PDF**, including company name, product,
  colour, method, placement and recorded dimensions

**Accounts and checkout**
- Login and create-account pages carry the JOHN AXEN logo at the top, centred
  and sized for phone, tablet and desktop
- Registration, simulated email verification, login, forgot-password flow
- Company profile: company name (mandatory), billing and delivery addresses, GSTIN
- PIN serviceability check from configurable prefixes
- **Razorpay Standard Checkout** (UPI, Credit Cards, Debit Cards, Net Banking and
  other methods enabled on your Razorpay account): **Pay Now** creates the
  payment order on the backend, opens Razorpay's secure checkout, verifies the
  payment signature server-side and confirms the order automatically once the
  payment is captured. Failed and cancelled attempts keep the order as Awaiting
  Payment with retry available; quote requests skip payment
- Advance-payment configuration (percentage above a threshold) with balance
  payment from the order page
- Order confirmation, history, repeat order, cancel, invoice PDF, payment retry,
  order-page payment panel (verified paid, refunded, balance due, payment ID)

**Admin dashboard** (`/admin`)
- Overview KPIs, recent orders, low-stock alerts
- **Manage Categories** (Admin/Owner): add, edit name/display order/parent, add
  subcategories, activate/deactivate, delete (only when no products or
  subcategories remain - otherwise deactivate or move links first), and
  upload/change/remove a category image with preview. Renaming a category updates
  linked products and logs product history.
- **Manage Products** (Product Management): each product is shown as a card with its
  image on the left and style details, colours, sizes and stock facts on the right.
  Admin/Owner can add, edit, assign/change category, add colours/sizes, activate,
  deactivate and remove products (soft archive, restorable from **Show Removed**,
  preserving stock, orders, images and product history). Add / Upload Image,
  Change / Replace Image and Remove Image (JPG, JPEG, PNG, WEBP up to 12 MB) with
  preview and remove confirmation; **Upload Product Images** supports multiple
  files - if no uploaded main image exists the first file becomes the main image and
  the rest join the product gallery, otherwise all files join the gallery. Gallery
  images can be removed individually and appear as thumbnails on the product page.
  Images are stored as blobs in browser IndexedDB (`johnaxen-apparel-images`, plus a
  separate `johnaxen-apparel-category-images` database for category images) and
  appear across the storefront, product page, customiser, inventory and admin. Only
  `platform_admin` accounts can manage the catalogue or images; inventory managers
  see view-only product/category lists and keep stock management; customers cannot
  open the dashboard.
- Inventory: on-hand / reserved / available by product, colour and size; CSV
  export and import; movement history with user and timestamp
- Orders: payment and fulfilment status, dispatch with one-time stock deduction.
  Online orders can only be dispatched once payment status is **Paid**;
  manual payment-status changes ask for confirmation and manual "Paid" is for
  offline settlements only
- **Payments** (Platform Admin): connect with the payment admin password to see
  total collected, successful / failed / pending payments, refund status,
  payment transaction IDs, order-wise payment status, customer-wise payment
  history, webhook events, Recheck (re-sync from Razorpay), refunds with
  idempotency and Excel export. Includes a local order-wise payment panel when
  the backend is offline. See [PAYMENT_SETUP.md](PAYMENT_SETUP.md)
- Vendor POs: multi-line purchase orders, PDF download, receive full/partial
  quantities into stock, status tracking
- Settings: seller legal name, GSTIN, address, tax, shipping, advance rules,
  low-stock threshold and serviceable PIN prefixes
- Role-based access: platform admin, inventory, sales, customer, vendor.
  Vendors see only their own POs; customers only their own orders.

## Files

```
John_Axen_App_06_12_2026/
├── PROJECT.md
├── README.md
├── PAYMENT_SETUP.md          Razorpay setup, webhooks, hosting, go-live checklist
├── .env.example              server configuration template (copy to .env)
├── assets/                   logo SVGs (dark/light/mark)
├── scripts/serve.ps1         dependency-free static server (no payments)
├── server/
│   ├── server.js             payment API + static hosting (zero dependencies)
│   ├── lib/
│   │   ├── payments.js       order creation, verify/capture, webhooks, refunds, reports
│   │   ├── razorpay.js       Razorpay REST client + HMAC signature checks
│   │   ├── db.js             SQLite schema (payment_orders, transactions, refunds, webhook_events)
│   │   ├── xlsx.js           Excel report writer
│   │   └── env.js            .env loader
│   └── test/                 payments.test.js + e2e/ browser tests
└── src/
    ├── index.html
    ├── styles.css
    ├── data.js               seed catalogue + garment SVG artwork
    ├── images.js             per-product main image + gallery store (IndexedDB blobs)
    ├── catalog.js            dynamic categories, safe archive helpers, category image store
    ├── core.js               state, auth, cart, stock, header, modal/toast
    ├── pdf.js                dependency-free PDF writer
    ├── shop.js               store, product, cart, checkout, orders, account
    ├── payments.js           Razorpay Standard Checkout + payment admin API helpers
    ├── customizer.js         canvas design studio
    ├── admin.js              dashboard, orders guard, payment management, inventory, vendor POs, settings
    ├── app.js                hash router
    └── mobile-preview.html   phone-frame preview shell
```

Data lives in `localStorage` under `johnaxen.apparel.v1` (including the categories
list). Use **Sign out** or the browser console `JA.resetDemo()` to restore the seed
catalogue; image blobs live in IndexedDB (`johnaxen-apparel-images` and
`johnaxen-apparel-category-images`). Server-side payment records live in SQLite at
`server/data/payments.sqlite` (override with `PAYMENT_DB_PATH`); never commit
`.env` or the database file.

## Production backlog (not in this demo)

- Host the payment backend (Node host or split API + static site) and add
  Razorpay keys / webhook secret; verify Test Mode with real keys, then go Live
  after merchant approval — see [PAYMENT_SETUP.md](PAYMENT_SETUP.md)
- Real backend + database (Supabase), row-level security and private artwork storage
- Server-side stock validation and reservation transactions
- Product image storage on a real backend/storage bucket (admin upload currently works in-browser via IndexedDB for this static demo)
- Real transactional email (verification, reset, approvals, PO delivery)
- Vendor email/WhatsApp dispatch, PDF rendering server-side, GST e-invoice
- Product photography (current images are generated garment mockups)

See `PAYMENT_SETUP.md`, `IMAGE_UPLOAD_GUIDE.md`, `DEPLOYMENT_HANDOVER.md`, and
`QA_SECURITY_TEST_REPORT_2026-12-06.md` before production deployment.
The local AI marketing and customer-assistance scope is documented in
`AI_AUTOMATION_HANDOVER.md`. It is not a live social publisher or
server-hosted AI service until the required provider accounts and backend are
connected.

Payments are processed by Razorpay Standard Checkout and confirmed only by the
payment backend after server-side signature verification and capture. Without
configured Razorpay keys the site does not mark orders paid; `PAYMENTS_MODE=mock`
is a local-testing mode only and is refused in production.
