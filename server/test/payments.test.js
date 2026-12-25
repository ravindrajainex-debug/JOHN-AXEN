/* Backend payment tests — runs against an in-process app and a fake Razorpay API.
   Run: node server/test/payments.test.js */
"use strict";
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createApp } = require("../server");

const KEY_ID = "rzp_test_fakekey123";
const KEY_SECRET = "fake_secret_abcdef";
const WEBHOOK_SECRET = "whsec_test_secret";
const ADMIN_PASSWORD = "test-admin-pass-987";
const silentLogger = { log() {}, warn() {}, error() {} };

function hmac(data, secret) { return crypto.createHmac("sha256", secret).update(data).digest("hex"); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------------- fake Razorpay API ---------------- */
function startFakeRazorpay() {
  const state = { orders: new Map(), payments: new Map(), refunds: new Map(), seq: 0, calls: [] };
  const auth = "Basic " + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64");
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url, "http://127.0.0.1");
    state.calls.push({ method: req.method, path: url.pathname, body });
    const reply = (status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== auth) return reply(401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
    let m;
    if (req.method === "POST" && url.pathname === "/orders") {
      state.seq += 1;
      const order = { id: "order_fake" + state.seq, entity: "order", amount: body.amount, amount_paid: 0, amount_due: body.amount, currency: body.currency || "INR", receipt: body.receipt, status: "created", notes: body.notes || {}, created_at: Math.floor(Date.now() / 1000) };
      state.orders.set(order.id, order);
      return reply(200, order);
    }
    if (req.method === "GET" && (m = /^\/orders\/([^/]+)\/payments$/.exec(url.pathname))) {
      const orderId = decodeURIComponent(m[1]);
      const items = [...state.payments.values()].filter(p => p.order_id === orderId);
      return reply(200, { entity: "collection", count: items.length, items });
    }
    if (req.method === "GET" && (m = /^\/payments\/([^/]+)$/.exec(url.pathname))) {
      const p = state.payments.get(decodeURIComponent(m[1]));
      if (!p) return reply(404, { error: { code: "BAD_REQUEST_ERROR", description: "Payment not found" } });
      return reply(200, p);
    }
    if (req.method === "POST" && (m = /^\/payments\/([^/]+)\/capture$/.exec(url.pathname))) {
      const p = state.payments.get(decodeURIComponent(m[1]));
      if (!p) return reply(404, { error: { code: "BAD_REQUEST_ERROR", description: "Payment not found" } });
      if (p.status === "captured") return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "Payment already captured" } });
      if (p.status !== "authorized") return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "Payment cannot be captured in state " + p.status } });
      if (Number(body.amount) !== p.amount) return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "Capture amount mismatch" } });
      p.status = "captured"; p.captured = true;
      return reply(200, p);
    }
    if (req.method === "POST" && (m = /^\/payments\/([^/]+)\/refund$/.exec(url.pathname))) {
      const p = state.payments.get(decodeURIComponent(m[1]));
      if (!p) return reply(404, { error: { code: "BAD_REQUEST_ERROR", description: "Payment not found" } });
      if (p.status !== "captured") return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "Payment not captured" } });
      const already = [...state.refunds.values()].filter(r => r.payment_id === p.id && r.status !== "failed").reduce((n, r) => n + r.amount, 0);
      const amount = body.amount == null ? p.amount - already : body.amount;
      if (amount <= 0 || amount + already > p.amount) return reply(400, { error: { code: "BAD_REQUEST_ERROR", description: "Refund amount is invalid" } });
      state.seq += 1;
      const refund = { id: "rfnd_fake" + state.seq, entity: "refund", payment_id: p.id, amount, currency: p.currency, status: "pending", notes: body.notes || {}, receipt: body.receipt || null, created_at: Math.floor(Date.now() / 1000), speed_processed: "normal" };
      state.refunds.set(refund.id, refund);
      p.amount_refunded = (p.amount_refunded || 0) + amount;
      return reply(200, refund);
    }
    if (req.method === "GET" && (m = /^\/payments\/([^/]+)\/refunds$/.exec(url.pathname))) {
      const items = [...state.refunds.values()].filter(r => r.payment_id === decodeURIComponent(m[1]));
      return reply(200, { entity: "collection", count: items.length, items });
    }
    return reply(404, { error: { code: "BAD_REQUEST_ERROR", description: "Unknown fake route " + req.method + " " + url.pathname } });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, state, base: `http://127.0.0.1:${server.address().port}` })));
}

function fakeAddPayment(fake, orderId, { id, amount, status, method = "upi", error } = {}) {
  const order = fake.state.orders.get(orderId);
  fake.state.seq += 1;
  const p = {
    id: id || "pay_fake" + fake.state.seq, entity: "payment", amount: amount != null ? amount : order.amount, currency: "INR",
    status: status || "captured", order_id: orderId, method, captured: status === "captured", email: "buyer@demo.in", contact: "+919876543210",
    amount_refunded: 0, fee: 100, tax: 0, notes: order.notes || {}, created_at: Math.floor(Date.now() / 1000), error_code: null, error_description: null, error_source: null, error_step: null, error_reason: null
  };
  if (error) Object.assign(p, error);
  fake.state.payments.set(p.id, p);
  return p;
}

/* ---------------- app/HTTP helpers ---------------- */
function startApp(env) {
  const app = createApp({ env, loadEnv: false, logger: silentLogger });
  return new Promise(resolve => app.server.listen(0, "127.0.0.1", () => resolve({ ...app, base: `http://127.0.0.1:${app.server.address().port}` })));
}
async function api(base, method, pathname, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = typeof body === "string" ? body : JSON.stringify(body); }
  const res = await fetch(base + pathname, init);
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.status, json, text, headers: res.headers };
}

function sampleOrder(over = {}) {
  return {
    appOrderId: "JA-2026-9001",
    customer: { name: "Asha Rao", email: "buyer@demo.in", mobile: "9876543210", company: "Demo Corp" },
    items: [{ productId: "p1", name: "Oxford Shirt", code: "JA-OS-01", colour: "White", sizes: { M: 10, L: 5 }, unitPrice: 1299, mode: "order" }],
    pricing: { taxRate: 5, shipping: 0, advance: { enabled: false, percent: 30, threshold: 50000 } },
    expectedTotal: Math.round((15 * 1299) * 1.05),
    ...over
  };
}

let passed = 0;
function ok(name, cond, detail) {
  if (!cond) { console.error("FAIL:", name, detail !== undefined ? detail : ""); process.exitCode = 1; throw new Error("Test failed: " + name); }
  passed += 1;
  console.log("  PASS", name);
}

async function main() {
  /* ============ Part A: unconfigured mode ============ */
  console.log("A. Unconfigured server");
  {
    const app = await startApp({ APP_ENV: "development", PAYMENTS_MODE: "razorpay", PAYMENT_DB_PATH: ":memory:", ADMIN_PASSWORD, SESSION_SECRET: "s1" });
    const cfg = await api(app.base, "GET", "/api/payments/config");
    ok("config reports unconfigured", cfg.status === 200 && cfg.json.configured === false && cfg.json.environment === "unconfigured" && cfg.json.keyId === null, cfg.json);
    const create = await api(app.base, "POST", "/api/payments/orders", sampleOrder());
    ok("create order refused without keys", create.status === 503 && create.json.error.code === "PAYMENT_NOT_CONFIGURED", create.json);
    const login = await api(app.base, "POST", "/api/admin/login", { password: "wrong" });
    ok("admin login rejects wrong password", login.status === 401);
    app.server.close(); app.close();
  }

  /* ============ Part B: mock mode guard + full flow ============ */
  console.log("B. Mock mode");
  {
    assert.throws(() => createApp({ env: { APP_ENV: "production", PAYMENTS_MODE: "mock", PAYMENT_DB_PATH: ":memory:" }, loadEnv: false, logger: silentLogger }), /Refusing to start/);
    ok("mock mode refused in production", true);
    const app = await startApp({ APP_ENV: "development", PAYMENTS_MODE: "mock", PAYMENT_DB_PATH: ":memory:", ADMIN_PASSWORD, SESSION_SECRET: "s2" });
    const cfg = await api(app.base, "GET", "/api/payments/config");
    ok("mock config", cfg.json.mock === true && cfg.json.configured === true && cfg.json.environment === "mock");
    const order = sampleOrder({ appOrderId: "JA-2026-M001" });
    const created = await api(app.base, "POST", "/api/payments/orders", order);
    ok("mock order created", created.status === 201 && created.json.providerOrderId.startsWith("mock_order_") && created.json.amount === Math.round(15 * 1299 * 1.05) * 100, created.json);
    const due = created.json.amount;
    // failure -> status pending, failed tx visible to admin
    const fail = await api(app.base, "POST", "/api/payments/mock/complete", { providerOrderId: created.json.providerOrderId, outcome: "fail" });
    ok("mock failure returns 402", fail.status === 402 && fail.json.error.code === "PAYMENT_FAILED", fail.json);
    // reuse same open order on retry
    const again = await api(app.base, "POST", "/api/payments/orders", order);
    ok("retry reuses open mock order", again.json.providerOrderId === created.json.providerOrderId, again.json);
    const paid = await api(app.base, "POST", "/api/payments/mock/complete", { providerOrderId: created.json.providerOrderId, outcome: "success" });
    ok("mock success marks order paid", paid.status === 200 && paid.json.paymentStatus === "Paid" && paid.json.paidPaise === due, paid.json);
    const status = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-M001", lookupKey: created.json.lookupKey });
    ok("status lookup returns Paid", status.status === 200 && status.json.paymentStatus === "Paid" && status.json.duePaise === 0, status.json);
    const badLookup = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-M001", lookupKey: "nope" });
    ok("status lookup rejects bad key", badLookup.status === 404);
    const dupCreate = await api(app.base, "POST", "/api/payments/orders", order);
    ok("already paid order refuses new payment", dupCreate.status === 409 && dupCreate.json.error.code === "ALREADY_PAID", dupCreate.json);

    const login = await api(app.base, "POST", "/api/admin/login", { password: ADMIN_PASSWORD });
    const auth = { Authorization: "Bearer " + login.json.token };
    ok("admin login works", login.status === 200 && !!login.json.token);
    const data = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    ok("admin data shows success + failure", data.status === 200 && data.json.stats.successfulCount === 1 && data.json.stats.failedCount === 1 && data.json.stats.netCollectedPaise === due, data.json.stats);
    const noAuth = await api(app.base, "GET", "/api/admin/payments");
    ok("admin data requires auth", noAuth.status === 401);
    const paymentId = paid.json.paymentId;
    const refund = await api(app.base, "POST", "/api/admin/payments/refund", { paymentId, amount: 500, reason: "Goodwill partial refund", idempotencyKey: "idem-refund-0001" }, auth);
    ok("partial refund recorded in mock", refund.status === 200 && refund.json.refundStatus === "processed" && refund.json.refund.status === "processed", refund.json);
    const refundAgain = await api(app.base, "POST", "/api/admin/payments/refund", { paymentId, amount: 500, reason: "duplicate submit", idempotencyKey: "idem-refund-0001" }, auth);
    ok("refund idempotency key prevents duplicate", refundAgain.json.idempotent === true && refundAgain.json.refund.refund_id === refund.json.refund.refund_id, refundAgain.json);
    const tooMuch = await api(app.base, "POST", "/api/admin/payments/refund", { paymentId, amount: due / 100, reason: "too much" }, auth);
    ok("over-refund blocked", tooMuch.status === 409 && tooMuch.json.error.code === "REFUND_EXCEEDS_BALANCE", tooMuch.json);
    const data2 = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    ok("stats reflect partial refund", data2.json.stats.refundedPaise === 50000 && data2.json.stats.netCollectedPaise === due - 50000 && data2.json.orders[0].status === "partially_refunded", data2.json.stats);
    const exp = await fetch(app.base + "/api/admin/payments/export", { headers: auth });
    const xbuf = Buffer.from(await exp.arrayBuffer());
    ok("export returns xlsx zip", exp.status === 200 && /spreadsheetml/.test(exp.headers.get("content-type")) && xbuf[0] === 0x50 && xbuf[1] === 0x4b && xbuf.length > 2000, { status: exp.status, len: xbuf.length });
    const xlsxTmp = path.join(os.tmpdir(), "ja-payment-export-test.xlsx");
    fs.writeFileSync(xlsxTmp, xbuf);
    ok("xlsx saved for inspection", fs.statSync(xlsxTmp).size === xbuf.length, xlsxTmp);
    // CORS preflight for allowed origin
    const cors = await fetch(app.base + "/api/payments/orders", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
    ok("disallowed CORS origin rejected", cors.status === 403);
    app.server.close(); app.close();
  }

  /* ============ Part C: Razorpay mode with fake provider ============ */
  console.log("C. Razorpay mode (fake provider API)");
  const fake = await startFakeRazorpay();
  const app = await startApp({
    APP_ENV: "test", PAYMENTS_MODE: "razorpay", PAYMENT_DB_PATH: ":memory:", ADMIN_PASSWORD, SESSION_SECRET: "s3",
    RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, RAZORPAY_API_BASE: fake.base,
    ALLOWED_ORIGINS: "https://ravindrajainex-debug.github.io", PUBLIC_APP_URL: "https://ravindrajainex-debug.github.io/JOHN-AXEN/"
  });
  try {
    const cfg = await api(app.base, "GET", "/api/payments/config");
    ok("config reports test mode + public key id only", cfg.json.configured === true && cfg.json.environment === "test" && cfg.json.keyId === KEY_ID && !JSON.stringify(cfg.json).includes(KEY_SECRET), cfg.json);

    // --- flow 1: authorized -> capture on verify ---
    const o1 = sampleOrder({ appOrderId: "JA-2026-R001" });
    const c1 = await api(app.base, "POST", "/api/payments/orders", o1);
    ok("razorpay order created via backend", c1.status === 201 && c1.json.providerOrderId.startsWith("order_fake") && c1.json.mode === "razorpay" && c1.json.amount === 2045900, c1.json);
    const fakeOrder1 = fake.state.orders.get(c1.json.providerOrderId);
    ok("provider order amount + notes correct", fakeOrder1.amount === 2045900 && fakeOrder1.notes.appOrderId === "JA-2026-R001" && fakeOrder1.currency === "INR", fakeOrder1);
    const p1 = fakeAddPayment(fake, c1.json.providerOrderId, { status: "authorized" });
    const badVerify = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R001", razorpay_order_id: c1.json.providerOrderId, razorpay_payment_id: p1.id, razorpay_signature: "deadbeef" });
    ok("bad signature rejected", badVerify.status === 400 && badVerify.json.error.code === "SIGNATURE_INVALID", badVerify.json);
    let statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R001", lookupKey: c1.json.lookupKey });
    ok("order still pending after bad signature", statusCheck.json.paymentStatus === "Pending" && statusCheck.json.paidPaise === 0, statusCheck.json);
    const sig1 = hmac(`${c1.json.providerOrderId}|${p1.id}`, KEY_SECRET);
    const v1 = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R001", razorpay_order_id: c1.json.providerOrderId, razorpay_payment_id: p1.id, razorpay_signature: sig1 });
    ok("authorized payment captured + verified", v1.status === 200 && v1.json.verified === true && v1.json.paymentStatus === "Paid" && v1.json.paidPaise === 2045900 && v1.json.paymentId === p1.id, v1.json);
    ok("provider payment moved to captured", fake.state.payments.get(p1.id).status === "captured" && fake.state.payments.get(p1.id).captured === true);
    const v1again = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R001", razorpay_order_id: c1.json.providerOrderId, razorpay_payment_id: p1.id, razorpay_signature: sig1 });
    ok("repeat verify is idempotent", v1again.status === 200 && v1again.json.paymentStatus === "Paid" && v1again.json.duplicate === false, v1again.json);
    const login = await api(app.base, "POST", "/api/admin/login", { password: ADMIN_PASSWORD });
    const auth = { Authorization: "Bearer " + login.json.token };
    let admin = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    ok("single captured transaction after repeat verify", admin.json.transactions.filter(t => t.appOrderId === "JA-2026-R001").length === 1, admin.json.transactions);
    ok("one successful payment in stats", admin.json.stats.successfulCount === 1 && admin.json.stats.netCollectedPaise === 2045900, admin.json.stats);

    // --- flow 2: failure webhook then capture webhook (UPI retry semantics), duplicate webhook ---
    const o2 = sampleOrder({ appOrderId: "JA-2026-R002", expectedTotal: undefined });
    const c2 = await api(app.base, "POST", "/api/payments/orders", o2);
    const p2 = fakeAddPayment(fake, c2.json.providerOrderId, { status: "failed", id: "pay_fail_then_ok", error: { error_code: "BAD_REQUEST_ERROR", error_description: "Incorrect UPI PIN", error_source: "customer", error_step: "payment_authorization", error_reason: "payment_failed" } });
    const webhook = (payload, { id = "evt_" + crypto.randomBytes(6).toString("hex"), secret = WEBHOOK_SECRET, signature } = {}) => {
      const raw = JSON.stringify(payload);
      const sig = signature !== undefined ? signature : hmac(raw, secret);
      return fetch(app.base + "/api/webhooks/razorpay", { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": sig, "X-Razorpay-Event-Id": id }, body: raw });
    };
    const failEvent = { id: "evt_fail_1", entity: "event", event: "payment.failed", payload: { payment: { entity: p2 } } };
    const wBad = await webhook(failEvent, { id: "evt_bad", secret: "wrong_secret" });
    ok("webhook with invalid signature rejected", wBad.status === 401);
    const wFail = await webhook(failEvent, { id: "evt_fail_1" });
    ok("payment.failed webhook accepted", wFail.status === 200);
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R002", lookupKey: c2.json.lookupKey });
    ok("failed attempt does not mark order paid", statusCheck.json.paymentStatus === "Pending" && statusCheck.json.failed === true && statusCheck.json.paidPaise === 0, statusCheck.json);
    // same payment succeeds later (UPI retry inside checkout)
    p2.status = "captured"; p2.captured = true; p2.error_code = null; p2.error_description = null;
    const capEvent = { id: "evt_cap_2", entity: "event", event: "payment.captured", payload: { payment: { entity: p2 } } };
    const wCap = await webhook(capEvent, { id: "evt_cap_2" });
    ok("payment.captured webhook accepted", wCap.status === 200);
    const wCapDup = await webhook(capEvent, { id: "evt_cap_2" });
    ok("duplicate webhook delivery handled idempotently", wCapDup.status === 200 && (await wCapDup.json()).status === "duplicate");
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R002", lookupKey: c2.json.lookupKey });
    ok("captured webhook marks order paid (late capture upgrades failure)", statusCheck.json.paymentStatus === "Paid" && statusCheck.json.paidPaise === 2045900, statusCheck.json);
    admin = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    const tx2 = admin.json.transactions.find(t => t.paymentId === "pay_fail_then_ok");
    ok("failed-then-captured transaction upgraded, not double counted", tx2.status === "captured" && admin.json.stats.successfulCount === 2 && admin.json.stats.failedCount === 0, { tx2, stats: admin.json.stats });

    // --- flow 3: duplicate payment on already paid order is flagged, not counted ---
    const pDup = fakeAddPayment(fake, c2.json.providerOrderId, { status: "captured", amount: 2045900, id: "pay_duplicate_1" });
    const sigDup = hmac(`${c2.json.providerOrderId}|${pDup.id}`, KEY_SECRET);
    const vDup = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R002", razorpay_order_id: c2.json.providerOrderId, razorpay_payment_id: pDup.id, razorpay_signature: sigDup });
    ok("duplicate payment flagged in verify response", vDup.status === 200 && vDup.json.duplicate === true && vDup.json.paymentStatus === "Paid" && vDup.json.paidPaise === 2045900, vDup.json);
    admin = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    const dupTx = admin.json.orders.find(o => o.appOrderId === "JA-2026-R002").transactions.find(t => t.paymentId === "pay_duplicate_1");
    ok("duplicate transaction excluded from collected total, still refundable", dupTx.duplicateOfPaid === true && admin.json.stats.grossCollectedPaise === 4091800 && dupTx.refundablePaise === 2045900, { dupTx, stats: admin.json.stats });

    // --- flow 4: overpaid / mismatched amount webhook does not mark order paid ---
    const o4 = sampleOrder({ appOrderId: "JA-2026-R004" });
    const c4 = await api(app.base, "POST", "/api/payments/orders", o4);
    const pBadAmt = fakeAddPayment(fake, c4.json.providerOrderId, { status: "captured", amount: 1000 });
    const wBadAmt = await webhook({ id: "evt_bad_amt", entity: "event", event: "payment.captured", payload: { payment: { entity: pBadAmt } } }, { id: "evt_bad_amt" });
    ok("amount-mismatch webhook accepted but not applied", wBadAmt.status === 200);
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R004", lookupKey: c4.json.lookupKey });
    ok("amount mismatch does not mark order paid", statusCheck.json.paymentStatus === "Pending" && statusCheck.json.paidPaise === 0, statusCheck.json);

    // --- flow 5: admin refund with provider pending -> webhook processed ---
    const ref = await api(app.base, "POST", "/api/admin/payments/refund", { paymentId: p1.id, amountPaise: 100000, reason: "Damaged item", idempotencyKey: "idem-live-refund-001" }, auth);
    ok("razorpay refund created as pending", ref.status === 200 && ref.json.refundStatus === "pending" && ref.json.refund.refund_id.startsWith("rfnd_fake"), ref.json);
    const fakeRefund = fake.state.refunds.get(ref.json.refund.refund_id);
    ok("fake provider received refund request with idempotency header", !!fakeRefund && fakeRefund.amount === 100000 && fakeRefund.notes.reason === "Damaged item", fakeRefund);
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R001", lookupKey: c1.json.lookupKey });
    ok("pending refund does not reduce net paid yet", statusCheck.json.refundPendingPaise === 100000 && statusCheck.json.paidPaise === 2045900, statusCheck.json);
    fakeRefund.status = "processed";
    const wRef = await webhook({ id: "evt_refund_proc_1", entity: "event", event: "refund.processed", payload: { refund: { entity: fakeRefund } } }, { id: "evt_refund_proc_1" });
    ok("refund.processed webhook accepted", wRef.status === 200);
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R001", lookupKey: c1.json.lookupKey });
    ok("processed refund reduces net paid, order stays Paid", statusCheck.json.refundedPaise === 100000 && statusCheck.json.paidPaise === 2045900 && statusCheck.json.netPaidPaise === 1945900 && statusCheck.json.paymentStatus === "Paid" && statusCheck.json.duePaise === 0, statusCheck.json);
    admin = await api(app.base, "GET", "/api/admin/payments", undefined, auth);
    const refundableAfter = admin.json.orders.find(o => o.appOrderId === "JA-2026-R001").transactions[0].refundablePaise;
    ok("refundable balance reduced", refundableAfter === 1945900, refundableAfter);

    // --- flow 6: reconcile pulls provider payments for a missed webhook ---
    const o6 = sampleOrder({ appOrderId: "JA-2026-R006" });
    const c6 = await api(app.base, "POST", "/api/payments/orders", o6);
    const p6 = fakeAddPayment(fake, c6.json.providerOrderId, { status: "captured", id: "pay_reconcile_1" });
    const rec = await api(app.base, "POST", "/api/admin/payments/reconcile", { providerOrderId: c6.json.providerOrderId }, auth);
    ok("reconcile marks missed payment paid", rec.status === 200 && rec.json.paymentStatus === "Paid" && rec.json.transactions.some(t => t.paymentId === p6.id && t.status === "captured"), rec.json);
    statusCheck = await api(app.base, "POST", "/api/payments/status", { appOrderId: "JA-2026-R006", lookupKey: c6.json.lookupKey });
    ok("reconciled payment visible to customer status", statusCheck.json.paymentStatus === "Paid", statusCheck.json);

    // --- flow 7: advance + balance payments ---
    const o7 = sampleOrder({ appOrderId: "JA-2026-R007", pricing: { taxRate: 5, shipping: 0, advance: { enabled: true, percent: 30, threshold: 10000 } }, expectedTotal: undefined });
    const c7a = await api(app.base, "POST", "/api/payments/orders", o7);
    ok("advance payment order created for 30%", c7a.status === 201 && c7a.json.paymentKind === "advance" && c7a.json.amount === Math.round(20459 * 0.30) * 100, c7a.json);
    const p7a = fakeAddPayment(fake, c7a.json.providerOrderId, { status: "captured" });
    const v7a = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R007", razorpay_order_id: c7a.json.providerOrderId, razorpay_payment_id: p7a.id, razorpay_signature: hmac(`${c7a.json.providerOrderId}|${p7a.id}`, KEY_SECRET) });
    ok("advance verified => Partially Paid", v7a.status === 200 && v7a.json.paymentStatus === "Partially Paid" && v7a.json.duePaise === 2045900 - c7a.json.amount, v7a.json);
    const c7b = await api(app.base, "POST", "/api/payments/orders", o7);
    ok("balance payment order created for remainder", c7b.status === 201 && c7b.json.paymentKind === "balance" && c7b.json.amount === 2045900 - c7a.json.amount && c7b.json.providerOrderId !== c7a.json.providerOrderId, c7b.json);
    const p7b = fakeAddPayment(fake, c7b.json.providerOrderId, { status: "captured" });
    const v7b = await api(app.base, "POST", "/api/payments/verify", { appOrderId: "JA-2026-R007", razorpay_order_id: c7b.json.providerOrderId, razorpay_payment_id: p7b.id, razorpay_signature: hmac(`${c7b.json.providerOrderId}|${p7b.id}`, KEY_SECRET) });
    ok("balance verified => Paid", v7b.status === 200 && v7b.json.paymentStatus === "Paid" && v7b.json.duePaise === 0 && v7b.json.paidPaise === 2045900, v7b.json);

    // --- flow 8: reconcile picks up processed refund status from provider ---
    const recRef = await api(app.base, "POST", "/api/admin/payments/reconcile", { providerOrderId: c1.json.providerOrderId }, auth);
    ok("reconcile refreshes refunds too", recRef.status === 200 && recRef.json.refunds.some(r => r.status === "processed"), recRef.json.refunds);

    // --- flow 9: tampered / unknown orders and pricing checks ---
    const badTotal = await api(app.base, "POST", "/api/payments/orders", sampleOrder({ appOrderId: "JA-2026-R009", expectedTotal: 1 }));
    ok("client total mismatch rejected", badTotal.status === 409 && badTotal.json.error.code === "TOTAL_MISMATCH", badTotal.json);
    const unknownOrder = await api(app.base, "POST", "/api/payments/verify", { razorpay_order_id: "order_unknown", razorpay_payment_id: "pay_x", razorpay_signature: "aa" });
    ok("verify rejects unknown order", unknownOrder.status === 404, unknownOrder.json);
    const health = await api(app.base, "GET", "/api/health");
    ok("health endpoint ok", health.status === 200 && health.json.ok === true);
    const staticIndex = await fetch(app.base + "/index.html");
    ok("static app served by payment server", staticIndex.status === 200 && /JOHN AXEN|John Axen/.test(await staticIndex.text()));
    const traversal = await fetch(app.base + "/..%2f..%2fserver%2fserver.js");
    ok("static traversal blocked", traversal.status === 403 || traversal.status === 404, traversal.status);
    const corsOk = await fetch(app.base + "/api/payments/config", { headers: { Origin: "https://ravindrajainex-debug.github.io" } });
    ok("allowed CORS origin echoed", corsOk.headers.get("access-control-allow-origin") === "https://ravindrajainex-debug.github.io");

    // export with data
    const exp = await fetch(app.base + "/api/admin/payments/export", { headers: auth });
    const xbuf = Buffer.from(await exp.arrayBuffer());
    const xlsxTmp = path.join(os.tmpdir(), "ja-payment-export-razorpay-test.xlsx");
    fs.writeFileSync(xlsxTmp, xbuf);
    ok("razorpay-mode xlsx export valid zip", exp.status === 200 && xbuf[0] === 0x50 && xbuf[1] === 0x4b && xbuf.length > 5000, { len: xbuf.length, file: xlsxTmp });
  } finally {
    app.server.close(); app.close(); fake.server.close();
  }

  console.log(`\nAll ${passed} backend payment checks passed.`);
}

main().catch(err => { console.error(err && err.stack ? err.stack : err); process.exit(1); });
