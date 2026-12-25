/* Payment E2E test — mock mode (server A) and Razorpay path with fake provider + stubbed checkout.js (server B).
   Run: node server/test/e2e/payments-ui-test.js   (self-contained; starts its own servers on ephemeral ports)
   Requires Microsoft Edge and Playwright: either installed locally or set PLAYWRIGHT_PATH to the playwright module folder. */
"use strict";
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require(path.join(__dirname, "..", "..", "server.js"));
function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_PATH, "playwright"].filter(Boolean);
  for (const c of candidates) { try { return require(c); } catch (e) {} }
  throw new Error("Playwright not found. Install playwright or set PLAYWRIGHT_PATH to its module folder.");
}
const { chromium } = loadPlaywright();

const ADMIN_PASSWORD = "test-admin-pass-123";
const KEY_ID = "rzp_test_e2e_key";
const KEY_SECRET = "e2e_secret_abcdef";
const WEBHOOK_SECRET = "whsec_e2e_secret";
const silentLogger = { log() {}, warn() {}, error() {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hmac = (data, secret) => crypto.createHmac("sha256", secret).update(data).digest("hex");
const inr = n => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

const results = [];
function check(name, cond, extra) {
  const ok = !!cond;
  results.push({ name, ok });
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : " :: " + JSON.stringify(extra === undefined ? null : extra)));
}

/* ---------------- servers ---------------- */
function startApp(env) {
  const app = createApp({ env, loadEnv: false, logger: silentLogger });
  return new Promise(resolve => app.server.listen(0, "127.0.0.1", () => resolve({ ...app, base: `http://127.0.0.1:${app.server.address().port}` })));
}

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
      const order = { id: "order_e2e_" + state.seq, entity: "order", amount: body.amount, amount_paid: 0, amount_due: body.amount, currency: body.currency || "INR", receipt: body.receipt, status: "created", notes: body.notes || {}, created_at: Math.floor(Date.now() / 1000) };
      state.orders.set(order.id, order);
      return reply(200, order);
    }
    if (req.method === "GET" && (m = /^\/orders\/([^/]+)\/payments$/.exec(url.pathname))) {
      const items = [...state.payments.values()].filter(p => p.order_id === decodeURIComponent(m[1]));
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
    if (req.method === "GET" && (m = /^\/payments\/([^/]+)\/refunds$/.exec(url.pathname))) {
      const items = [...state.refunds.values()].filter(r => r.payment_id === decodeURIComponent(m[1]));
      return reply(200, { entity: "collection", count: items.length, items });
    }
    return reply(404, { error: { code: "BAD_REQUEST_ERROR", description: "Unknown fake route " + req.method + " " + url.pathname } });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, state, base: `http://127.0.0.1:${server.address().port}` })));
}
function fakeAddPayment(fake, orderId, { id, status = "authorized", amount, method = "upi", error } = {}) {
  const order = fake.state.orders.get(orderId);
  fake.state.seq += 1;
  const p = {
    id: id || "pay_e2e_" + fake.state.seq, entity: "payment", amount: amount != null ? amount : order.amount, currency: "INR",
    status, order_id: orderId, method, captured: status === "captured", email: "buyer@demo.in", contact: "9876543210",
    amount_refunded: 0, fee: 100, tax: 0, notes: order.notes || {}, created_at: Math.floor(Date.now() / 1000),
    error_code: null, error_description: null, error_source: null, error_step: null, error_reason: null
  };
  if (error) Object.assign(p, error);
  fake.state.payments.set(p.id, p);
  return p;
}
async function apiJson(base, method, pathname, body, headers = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  const res = await fetch(base + pathname, init);
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.status, json };
}

/* ---------------- browser helpers ---------------- */
async function login(page, base, email, pass) {
  await page.goto(base + "/index.html#/login");
  await page.waitForSelector("#login-form");
  await page.fill("#login-form [name=email]", email);
  await page.fill("#login-form [name=password]", pass);
  await page.click("#login-form button[type=submit]");
  await page.waitForTimeout(400);
}
async function addToCart(page, base, qty, opts = {}) {
  await page.goto(base + "/index.html#/product/p1");
  await page.waitForSelector("#add-cart");
  await page.waitForTimeout(100);
  const input = page.locator(".qty-input:not([disabled])").first();
  await input.fill(String(qty));
  if (opts.quote) await page.click("#quote-btn"); else await page.click("#add-cart");
  await page.waitForSelector(".cart-layout", { timeout: 6000 });
}
async function openCheckout(page) {
  await page.click('.cart-layout a[href="#/checkout"]');
  await page.waitForSelector("#checkout-form", { timeout: 6000 });
  const setIfEmpty = async (name, value) => {
    const loc = page.locator(`#checkout-form [name=${name}]`);
    const cur = await loc.inputValue();
    if (!String(cur || "").trim()) await loc.fill(value);
  };
  await setIfEmpty("company", "Demo Traders Pvt Ltd");
  await setIfEmpty("contact", "Asha Rao");
  await setIfEmpty("email", "buyer@demo.in");
  await setIfEmpty("mobile", "9876543210");
  await setIfEmpty("pin", "400050");
  await setIfEmpty("address", "Demo Traders Pvt Ltd, 12 Linking Road, Bandra West, Mumbai 400050");
}
const modalText = async (page, sel) => page.evaluate(s => { const el = document.querySelector(s); return el ? el.textContent : ""; }, sel);
async function waitModalIncludes(page, text) {
  await page.waitForFunction(t => {
    const m = document.querySelector(".modal");
    return !!m && m.textContent.includes(t);
  }, text, { timeout: 10000 });
}
function wireErrors(page, label, bucket) {
  page.on("pageerror", e => bucket.push(label + " pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") bucket.push(label + " console: " + m.text()); });
}

async function main() {
  const tmpDb = path.join(os.tmpdir(), "ja-e2e-mock-" + Date.now() + ".sqlite");
  const appA = await startApp({ APP_ENV: "test", PAYMENTS_MODE: "mock", PAYMENT_DB_PATH: tmpDb, ADMIN_PASSWORD, SESSION_SECRET: "e2e-mock-secret" });
  const fake = await startFakeRazorpay();
  const appB = await startApp({
    APP_ENV: "test", PAYMENTS_MODE: "razorpay", PAYMENT_DB_PATH: ":memory:", ADMIN_PASSWORD, SESSION_SECRET: "e2e-rzp-secret",
    RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET, RAZORPAY_API_BASE: fake.base
  });
  const browser = await chromium.launch({ channel: "msedge", headless: true });

  try {
    /* ==================== PART A: Mock mode end-to-end ==================== */
    console.log("\nA. Mock-mode storefront + admin Payment Management");
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    wireErrors(page, "A", errors);
    const baseA = appA.base;
    let lastDialog = null;

    await login(page, baseA, "buyer@demo.in", "demo123");
    await addToCart(page, baseA, 30);
    await openCheckout(page);
    const payBtnText = (await page.textContent("#checkout-submit")).trim();
    check("checkout: submit button reads 'Pay Now · ₹total'", /^Pay Now · ₹[\d,]+$/.test(payBtnText), payBtnText);
    const payPanel = await modalText(page, "#checkout-form .panel:nth-of-type(2), #checkout-form");
    check("checkout: payment panel shows Razorpay Secure badge + bank transfer + secure hint", payPanel.includes("Razorpay Secure") && payPanel.includes("Bank transfer details") && payPanel.includes("Razorpay Standard Checkout"), payPanel.slice(0, 200));
    const modeLabels = await page.evaluate(() => [...document.querySelectorAll("#checkout-form [name=paymode]")].map(r => r.closest("label").textContent.trim()));
    check("checkout: methods listed (UPI, Credit Card, Debit Card, Net Banking)", /UPI/.test(modeLabels[0]) && /Credit Card/.test(modeLabels[0]) && /Debit Card/.test(modeLabels[0]) && /Net Banking/.test(modeLabels[0]) && /Request quote/.test(modeLabels[1]), modeLabels);

    /* ---- order 1: fail -> cancel -> success ---- */
    const totalBefore = await page.evaluate(() => JA.orderTotals(JA.cartSubtotal()).total);
    await page.click("#checkout-submit");
    await page.waitForSelector('[data-mock="success"]', { timeout: 10000 });
    const mockText = await modalText(page, ".modal");
    check("mock checkout: modal branded 'Secure payment · Razorpay', amount shown, mock controls only in mock mode", (await page.textContent(".modal-head h3")).includes("Secure payment") && mockText.includes("Mock payment mode") && mockText.includes(inr(totalBefore)) && mockText.includes("No real money moves") && mockText.includes("Payments") === false, mockText.slice(0, 160));
    const ord1 = await page.evaluate(() => ({ id: JA.state.orders[0].id, total: JA.state.orders[0].total, status: JA.state.orders[0].status, ps: JA.state.orders[0].paymentStatus }));
    check("order created as Awaiting Payment / Pending before payment completes", ord1.ps === "Pending" && ord1.status === "Awaiting Payment", ord1);

    // failed attempt
    await page.click('[data-mock="fail"]');
    await waitModalIncludes(page, "Payment failed");
    await page.waitForSelector("[data-pay-retry]");
    let o1 = await page.evaluate(() => JA.state.orders[0]);
    check("failed payment: order stays Pending / Awaiting Payment (never marked paid client-side)", o1.paymentStatus === "Pending" && o1.status === "Awaiting Payment" && !o1.paymentId && o1.amountPaid === 0, { ps: o1.paymentStatus, status: o1.status, pid: o1.paymentId });
    check("failed payment: failure message explains no money captured", (await modalText(page, ".modal")).includes("No money was captured"), await modalText(page, ".modal"));

    // cancelled attempt
    await page.click("[data-pay-retry]");
    await page.waitForSelector('[data-mock="cancel"]', { timeout: 6000 });
    await page.click('[data-mock="cancel"]');
    await waitModalIncludes(page, "Checkout cancelled");
    o1 = await page.evaluate(() => JA.state.orders[0]);
    check("cancelled checkout: order stays Pending, no payment recorded", o1.paymentStatus === "Pending" && !o1.paymentId && o1.status === "Awaiting Payment", { ps: o1.paymentStatus, pid: o1.paymentId });

    // success
    await page.click("[data-pay-retry]");
    await page.waitForSelector('[data-mock="success"]', { timeout: 6000 });
    await page.click('[data-mock="success"]');
    await page.waitForSelector("[data-pay-done]", { timeout: 10000 });
    const successText = await modalText(page, ".modal");
    check("success: verified screen shows amount + payment reference", successText.includes("Payment verified") && successText.includes(inr(ord1.total)) && /mock_pay_[a-f0-9]+/.test(successText), successText.slice(0, 200));
    o1 = await page.evaluate(() => JA.state.orders[0]);
    check("success: order marked Paid + Confirmed with amountPaid, paymentId, timeline entry", o1.paymentStatus === "Paid" && o1.status === "Confirmed" && o1.amountPaid === ord1.total && o1.dueNow === 0 && /^mock_pay_[a-f0-9]+$/.test(o1.paymentId || "") && o1.timeline.some(t => /Payment verified/.test(t.text) && t.text.includes(o1.paymentId)), { ps: o1.paymentStatus, st: o1.status, paid: o1.amountPaid, pid: o1.paymentId, tl: o1.timeline });
    await page.click("[data-pay-done]");
    await page.waitForFunction(id => location.hash === "#/order/" + id, ord1.id, { timeout: 6000 });
    await page.waitForSelector(".pay-ref code");
    const orderPage = await modalText(page, "main, body");
    check("order page: shows Paid badge, payment panel, payment ID, verified note, method", orderPage.includes("Payment captured and verified by the payment server") && (await page.textContent(".pay-ref code")) === o1.paymentId && orderPage.includes("Mock (local test)") && (await page.evaluate(() => JA.badge("Paid"))).includes("Paid"), orderPage.length);
    await page.reload();
    await page.waitForSelector(".pay-ref code", { timeout: 8000 });
    const afterReload = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, st: o.status, paid: o.amountPaid, pid: o.paymentId }; }, ord1.id);
    check("reload: paid state persisted locally and stays in sync", afterReload.ps === "Paid" && afterReload.st === "Confirmed" && afterReload.paid === ord1.total && afterReload.pid === o1.paymentId, afterReload);
    const retryBtnGone = await page.$("#retry-pay");
    check("order page: no Retry button once fully paid", !retryBtnGone);

    /* ---- order 2: opened checkout then closed modal without paying ---- */
    await addToCart(page, baseA, 30);
    await openCheckout(page);
    await page.click("#checkout-submit");
    await page.waitForSelector('[data-mock="success"]', { timeout: 10000 });
    await page.click(".modal-close");
    await page.waitForSelector(".modal", { state: "detached", timeout: 5000 });
    const ord2 = await page.evaluate(() => { const o = JA.state.orders[0]; return { id: o.id, total: o.total, status: o.status, ps: o.paymentStatus }; });
    check("modal closed without paying: order 2 stays Awaiting Payment / Pending", ord2.ps === "Pending" && ord2.status === "Awaiting Payment", ord2);
    // order page retry from local order
    await page.goto(baseA + "/index.html#/order/" + ord2.id);
    await page.waitForSelector("#retry-pay", { timeout: 6000 });
    const retryLabel = (await page.textContent("#retry-pay")).trim();
    check("unpaid order page: offers 'Pay now' retry button", retryLabel === "Pay now", retryLabel);
    await page.click("#retry-pay");
    await page.waitForSelector('[data-mock="success"]', { timeout: 10000 });
    check("order page retry: opens secure payment modal", (await page.textContent(".modal-head h3")).includes("Secure payment"));
    await page.click(".modal-close");
    await page.waitForSelector(".modal", { state: "detached", timeout: 5000 });

    /* ---- order 3: quote request path ---- */
    await addToCart(page, baseA, 30, { quote: true });
    await openCheckout(page);
    await page.check('#checkout-form [name=paymode][value="quote"]');
    const quoteBtn = (await page.textContent("#checkout-submit")).trim();
    check("quote mode: submit label switches to 'Request quote'", quoteBtn === "Request quote", quoteBtn);
    await page.click("#checkout-submit");
    await page.waitForFunction(() => /^#\/order\//.test(location.hash), null, { timeout: 6000 });
    await page.waitForTimeout(250);
    const ord3 = await page.evaluate(() => { const o = JA.state.orders[0]; return { id: o.id, mode: o.mode, ps: o.paymentStatus, status: o.status }; });
    check("quote request: no payment modal, order 'Order Received' / Pending, no retry button", ord3.mode === "quote" && ord3.status === "Order Received" && ord3.ps === "Pending" && !(await page.$("#retry-pay")) && !(await page.$(".modal")), ord3);

    /* ---- server-side records (via Node API using admin token) ---- */
    const tokA = (await apiJson(baseA, "POST", "/api/admin/login", { password: ADMIN_PASSWORD })).json.token;
    const srvA = await apiJson(baseA, "GET", "/api/admin/payments", undefined, { Authorization: "Bearer " + tokA });
    const po1 = srvA.json.orders.find(o => o.appOrderId === ord1.id);
    const po2 = srvA.json.orders.find(o => o.appOrderId === ord2.id);
    check("server: order 1 paid with 1 captured + 2 failed attempts (declined + cancelled), no payment order for abandoned order 2", po1 && po1.status === "paid" && po1.capturedPaise === ord1.total * 100 && po1.transactions.filter(t => t.status === "captured").length === 1 && po1.transactions.filter(t => t.status === "failed").length === 2 && po1.transactions.some(t => t.errorCode === "PAYMENT_CANCELLED") && po1.transactions.every(t => t.signatureVerified) && !po2, { po1: po1 && { status: po1.status, cap: po1.capturedPaise, txs: po1.transactions.map(t => t.status + ":" + t.errorCode) }, po2: !!po2 });
    check("server stats: 1 successful, 2 failed, net = order 1 total", srvA.json.stats.successfulCount === 1 && srvA.json.stats.failedCount === 2 && srvA.json.stats.netCollectedPaise === ord1.total * 100, srvA.json.stats);

    /* ==================== Admin: Payment Management ==================== */
    await page.evaluate(() => JA.logout());
    await page.waitForTimeout(150);
    await login(page, baseA, "admin@johnaxen.app", "admin123");
    await page.waitForSelector(".admin-tabs", { timeout: 6000 });
    const tabs = await page.evaluate(() => [...document.querySelectorAll(".admin-tabs [data-tab]")].map(b => ({ key: b.dataset.tab, label: b.textContent })));
    check("admin: Payments tab added for Platform Admin", tabs.some(t => t.key === "payments" && t.label === "Payments") && tabs.some(t => t.key === "orders"), tabs);
    await page.click('.admin-tabs [data-tab="payments"]');
    await page.waitForSelector("#pay-connect-form", { timeout: 6000 });
    check("payments tab (not connected): connect form asks for payment admin password, no data table yet", (await page.textContent("#pay-connect-form")).includes("payment admin password") && !(await page.$("#pay-filters")));

    // wrong password
    await page.fill("#pay-connect-form [name=password]", "wrong-password");
    await page.click("#pay-connect-form button[type=submit]");
    await page.waitForFunction(() => (document.querySelector("#pay-admin-connect") || {}).textContent.includes("Incorrect payment admin password"), null, { timeout: 8000 });
    check("payments tab: wrong password rejected with clear error, still disconnected", !(await page.$("#pay-filters")), await modalText(page, "#pay-admin-connect"));

    // correct password
    await page.fill("#pay-connect-form [name=password]", ADMIN_PASSWORD);
    await page.click("#pay-connect-form button[type=submit]");
    await page.waitForSelector("#pay-filters", { timeout: 10000 });
    const adminView = await page.evaluate(() => ({
      connect: document.querySelector("#pay-admin-connect").textContent,
      kpis: [...document.querySelectorAll("#pay-admin-body .kpis .kpi")].map(k => ({ label: k.querySelector("span").textContent, value: k.querySelector("strong").textContent, sub: (k.querySelector(".kpi-sub") || {}).textContent || "" })),
      body: document.querySelector("#pay-admin-body").textContent,
      orderRows: ([...document.querySelectorAll("#pay-admin-body .panel")].find(p => p.querySelector("h2") && p.querySelector("h2").textContent === "Order-wise payments") || { querySelectorAll: () => [] }).querySelectorAll("tbody tr").length,
      txRows: [...document.querySelectorAll("#pay-admin-body .panel")].filter(p => p.querySelector("h2") && p.querySelector("h2").textContent === "Transactions").flatMap(p => [...p.querySelectorAll("tbody tr")].map(tr => tr.textContent)),
      refundRows: document.querySelectorAll("#pay-admin-body [data-pay-refund]").length,
      localText: document.querySelector("#pay-admin-root").textContent
    }));
    const kpi = l => (adminView.kpis.find(k => k.label === l) || {}).value;
    check("payments tab: connected shows MOCK MODE badge", /MOCK MODE \(local tests\)/.test(adminView.connect), adminView.connect);
    check("payments tab: KPIs — successful=1, failed=2, pending=0, net collected = order 1 total", kpi("Successful payments") === "1" && kpi("Failed payments") === "2" && kpi("Pending payments") === "0" && kpi("Net collected") === inr(ord1.total) && kpi("Payment orders") === "1", adminView.kpis);
    check("payments tab: order-wise table lists order 1 with transaction ID and Paid state", adminView.body.includes(ord1.id) && adminView.body.includes(o1.paymentId) && adminView.body.includes("mock_order_") && adminView.orderRows === 1, { rows: adminView.orderRows });
    check("payments tab: transactions table shows captured + declined + cancelled attempts with reasons and signature-verified", adminView.txRows.length === 3 && adminView.txRows.some(t => t.includes("Payment declined (mock)")) && adminView.txRows.some(t => t.includes("Checkout closed by customer (mock)")) && adminView.txRows.every(t => t.includes("Signature verified")) && adminView.txRows.some(t => t.includes("Captured")), adminView.txRows);
    check("payments tab: customer-wise payment history includes buyer totals", /Demo Traders|Asha|buyer@demo\.in/.test(adminView.body) && adminView.body.includes("Customer payment history") && adminView.localText.includes("Order-wise payment status (this browser)"), adminView.body.length);
    check("payments tab: only captured transaction is refundable", adminView.refundRows === 1, adminView.refundRows);
    check("payments tab: mock-mode noise not shown as failure; order 2 (abandoned) absent from backend orders", !adminView.body.includes(ord2.id), ord2.id);

    // filter by search + reset
    await page.fill("#pay-filters [name=q]", ord1.id);
    await page.click("#pay-filters button[type=submit]");
    await page.waitForSelector("#pay-filters", { timeout: 8000 });
    await page.waitForFunction(() => { const q = document.querySelector("#pay-filters [name=q]"); return !!q && q.value !== ""; }, null, { timeout: 10000 });
    await page.waitForTimeout(300);
    const filtered = await page.evaluate(() => [...document.querySelectorAll("#pay-admin-body .panel")].filter(p => p.querySelector("h2") && p.querySelector("h2").textContent === "Order-wise payments").map(p => p.textContent)[0] || "");
    check("payments tab: search filter returns matching order", filtered.includes(ord1.id), filtered.slice(0, 150));
    await page.fill("#pay-filters [name=q]", "no-such-order-zzz");
    await page.click("#pay-filters button[type=submit]");
    await page.waitForFunction(() => (document.querySelector("#pay-admin-body") || {}).textContent.includes("No payment orders match the current filters"), null, { timeout: 8000 });
    check("payments tab: non-matching search shows empty state", true);
    await page.click("#pay-reset");
    await page.waitForFunction(() => { const q = document.querySelector("#pay-filters [name=q]"); return !!q && q.value === "" && !!document.querySelector("[data-pay-refund]"); }, null, { timeout: 10000 });

    // refund
    await page.click("[data-pay-refund]");
    await page.waitForSelector("#refund-form", { timeout: 6000 });
    const refundModalText = await modalText(page, ".modal");
    check("refund modal: shows payment ID, max refundable = paid amount, warning", refundModalText.includes(o1.paymentId) && refundModalText.includes(inr(ord1.total)) && /cannot be cancelled/i.test(refundModalText), refundModalText.slice(0, 200));
    // validation: empty reason stays open with error
    await page.click("#refund-form button[type=submit]");
    await page.waitForTimeout(100);
    check("refund modal: reason required (HTML validation blocks submit)", !!(await page.$("#refund-form")), "");
    await page.fill("#refund-form [name=reason]", "E2E full refund test");
    await page.click("#refund-form button[type=submit]");
    await page.waitForSelector("#refund-form", { state: "detached", timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll("#pay-admin-body .kpis .kpi").length > 0 && [...document.querySelectorAll("#pay-admin-body .kpis .kpi")].some(k => k.querySelector("span").textContent === "Refunded" && k.querySelector("strong").textContent !== "₹0"), null, { timeout: 10000 });
    const afterRefund = await page.evaluate(() => ({
      kpis: [...document.querySelectorAll("#pay-admin-body .kpis .kpi")].map(k => ({ label: k.querySelector("span").textContent, value: k.querySelector("strong").textContent, sub: (k.querySelector(".kpi-sub") || {}).textContent || "" })),
      body: document.querySelector("#pay-admin-body").textContent,
      refundTable: [...document.querySelectorAll("#pay-admin-body .panel")].filter(p => p.querySelector("h2") && p.querySelector("h2").textContent === "Refunds").map(p => p.textContent)[0] || "",
      orderTable: [...document.querySelectorAll("#pay-admin-body .panel")].filter(p => p.querySelector("h2") && p.querySelector("h2").textContent === "Order-wise payments").map(p => p.textContent)[0] || "",
      orderStatus: (() => { const p = [...document.querySelectorAll("#pay-admin-body .panel")].find(x => x.querySelector("h2") && x.querySelector("h2").textContent === "Order-wise payments"); const row = p && p.querySelector("tbody tr"); return row ? row.querySelector("td:nth-child(7)").textContent.trim() : ""; })(),
      toast: document.querySelector("#toast").textContent
    }));
    const kpi2 = l => (afterRefund.kpis.find(k => k.label === l) || {}).value;
    check("refund: KPIs update — Refunded = total, Net collected = ₹0, 1 processed refund", kpi2("Refunded") === inr(ord1.total) && kpi2("Net collected") === "₹0" && /1 processed refund/.test((afterRefund.kpis.find(k => k.label === "Refunded") || {}).sub || ""), afterRefund.kpis);
    check("refund: refund table lists processed refund with reason; order-wise status becomes Refunded", afterRefund.refundTable.includes("E2E full refund test") && /Processed/.test(afterRefund.refundTable) && afterRefund.orderStatus.startsWith("Refunded") && !afterRefund.orderStatus.startsWith("Paid"), { refundTable: afterRefund.refundTable.slice(0, 260), orderStatus: afterRefund.orderStatus, orderTable: afterRefund.orderTable });
    const srvAfter = (await apiJson(baseA, "GET", "/api/admin/payments", undefined, { Authorization: "Bearer " + tokA })).json;
    check("server after refund: refund recorded processed, tx partially_refunded→refunded, stats net 0", srvAfter.refunds.length === 1 && srvAfter.refunds[0].status === "processed" && srvAfter.refunds[0].reason === "E2E full refund test" && srvAfter.stats.refundedPaise === ord1.total * 100 && srvAfter.stats.netCollectedPaise === 0 && srvAfter.orders[0].status === "refunded", { refunds: srvAfter.refunds, stats: srvAfter.stats });

    // Excel export
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.click("#pay-export")]);
    const dlPath = await download.path();
    const dlBuf = fs.readFileSync(dlPath);
    const dlText = dlBuf.toString("utf8");
    const savedXlsx = path.join(os.tmpdir(), "ja-e2e-export.xlsx");
    fs.copyFileSync(dlPath, savedXlsx);
    check("export: downloads .xlsx named John-Axen-Payment-Report-<date>.xlsx", /^John-Axen-Payment-Report-\d{4}-\d{2}-\d{2}\.xlsx$/.test(download.suggestedFilename()), download.suggestedFilename());
    check("export: file is a real zip workbook with summary/payments/transactions/refunds/customers sheets and order + payment ID content", dlBuf[0] === 0x50 && dlBuf[1] === 0x4b && dlBuf.length > 3000 && dlText.includes("xl/worksheets/sheet1.xml") && dlText.includes("xl/worksheets/sheet5.xml") && dlText.includes(ord1.id) && dlText.includes(o1.paymentId) && dlText.includes("E2E full refund test"), { len: dlBuf.length });

    /* ==================== Admin: Orders fulfilment guard ==================== */
    await page.click('.admin-tabs [data-tab="orders"]');
    await page.waitForSelector(`[data-dispatch="${ord2.id}"]`, { timeout: 6000 });
    lastDialog = null;
    await page.click(`[data-dispatch="${ord2.id}"]`);
    await page.waitForTimeout(300);
    const guarded = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { status: o.status, toast: document.querySelector("#toast").textContent, dialog: null }; }, ord2.id);
    check("orders guard: Dispatch blocked for unpaid online order (toast, no confirm, status unchanged)", guarded.status === "Awaiting Payment" && /dispatch is blocked/i.test(guarded.toast) && lastDialog === null, { guarded, lastDialog });
    // status dropdown guard
    await page.selectOption(`[data-status="${ord2.id}"]`, "Shipped");
    await page.waitForTimeout(300);
    const guarded2 = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { status: o.status, toast: document.querySelector("#toast").textContent }; }, ord2.id);
    check("orders guard: status change to Shipped blocked while payment Pending", guarded2.status === "Awaiting Payment" && /cannot be fulfilled until it is fully paid/i.test(guarded2.toast) && lastDialog === null, { guarded2, lastDialog });
    // manual mark paid requires confirmation: dismiss first
    page.once("dialog", async d => { lastDialog = d.message(); await d.dismiss(); });
    await page.selectOption(`[data-pay="${ord2.id}"]`, "Paid");
    await page.waitForTimeout(350);
    let manual = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, paid: o.amountPaid }; }, ord2.id);
    check("orders: manual mark-paid asks for confirmation; dismissing keeps Pending", /Manually|manually/.test(lastDialog || "") && manual.ps === "Pending" && manual.paid === 0, { lastDialog, manual });
    // accept confirmation
    page.once("dialog", async d => { lastDialog = d.message(); await d.accept(); });
    await page.selectOption(`[data-pay="${ord2.id}"]`, "Paid");
    await page.waitForTimeout(400);
    manual = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, paid: o.amountPaid, method: o.paymentMethod, gateway: o.paymentGateway, tl: o.timeline.map(t => t.text) }; }, ord2.id);
    check("orders: confirmed manual offline payment marked Paid with amount, 'Manual / offline', timeline note", manual.ps === "Paid" && manual.paid === ord2.total && manual.method === "Manual / offline" && manual.tl.some(t => /manually/.test(t)), manual);
    // paid order dispatch (order 1 was fully refunded but remains a captured/Paid payment; dispatch guard reads paymentStatus)
    await page.waitForSelector(`[data-dispatch="${ord1.id}"]`, { timeout: 6000 });
    lastDialog = null;
    page.once("dialog", async d => { lastDialog = d.message(); await d.accept(); });
    await page.click(`[data-dispatch="${ord1.id}"]`);
    await page.waitForTimeout(500);
    const dispatched = await page.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { status: o.status, stockDeducted: !!o.stockDeducted, toast: document.querySelector("#toast").textContent }; }, ord1.id);
    check("orders: paid order can be dispatched (confirm accepted, stock deducted, status Shipped)", /Dispatch/.test(lastDialog || "") && dispatched.status === "Shipped" && dispatched.stockDeducted && /Order dispatched/.test(dispatched.toast), { dispatched, lastDialog });

    check("mock flow: no uncaught page errors or unexpected console errors (expected 4xx responses ignored)", realErrors(errors).length === 0, errors);

    /* ==================== PART B: Razorpay path (fake provider + stubbed checkout.js) ==================== */
    console.log("\nB. Razorpay Standard Checkout path (stubbed checkout.js, fake Razorpay API)");
    const ctxB = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const pageB = await ctxB.newPage();
    const errorsB = [];
    wireErrors(pageB, "B", errorsB);
    const STUB = `
      window.Razorpay = function (opts) {
        this.opts = opts;
        this.handlers = {};
        window.__rzpLast = opts;
        window.__rzpOpened = (window.__rzpOpened || 0) + 1;
        this.on = function (ev, cb) { this.handlers[ev] = cb; window.__rzpHandlers = this.handlers; };
        this.open = function () { window.__rzpOpenCalled = (window.__rzpOpenCalled || 0) + 1; };
      };`;
    await ctxB.route("https://checkout.razorpay.com/v1/checkout.js", route => route.fulfill({ status: 200, contentType: "application/javascript", body: STUB }));
    const baseB = appB.base;
    await login(pageB, baseB, "buyer@demo.in", "demo123");
    await addToCart(pageB, baseB, 30);
    await openCheckout(pageB);
    const totalB = await pageB.evaluate(() => JA.orderTotals(JA.cartSubtotal()).total);
    await pageB.click("#checkout-submit");
    await pageB.waitForFunction(() => window.__rzpOpened === 1, null, { timeout: 10000 });
    await waitModalIncludes(pageB, "Complete payment in Razorpay");
    const rzp1 = await pageB.evaluate(() => {
      const o = window.__rzpLast;
      return {
        key: o.key, amount: o.amount, currency: o.currency, name: o.name, orderId: o.order_id, prefill: o.prefill, notes: o.notes, color: o.theme && o.theme.color,
        hasHandler: typeof o.handler === "function", hasDismiss: typeof (o.modal && o.modal.ondismiss) === "function", openCalled: window.__rzpOpenCalled,
        scriptLoaded: !!document.querySelector('script[data-ja-razorpay="1"]'), localOrder: (() => { const x = JA.state.orders[0]; return { id: x.id, total: x.total, gateway: x.paymentGateway, env: x.paymentEnvironment, key: x.paymentLookupKey, po: x.paymentProviderOrderId }; })()
      };
    });
    const srvOrder = fake.state.orders.get(rzp1.orderId);
    check("razorpay: checkout.js loaded dynamically and Razorpay opened with order_id + public key only", rzp1.scriptLoaded && rzp1.openCalled === 1 && rzp1.key === KEY_ID && rzp1.orderId.startsWith("order_e2e_") && rzp1.amount === totalB * 100 && rzp1.currency === "INR" && rzp1.name === "JOHN AXEN" && rzp1.notes.appOrderId === rzp1.localOrder.id && rzp1.hasHandler && rzp1.hasDismiss, rzp1);
    check("razorpay: prefill uses customer contact (name/email/mobile) and theme uses brand colour", rzp1.prefill.email === "buyer@demo.in" && rzp1.prefill.contact === "9876543210" && !!rzp1.prefill.name && rzp1.color === "#0b0b0d", rzp1.prefill);
    check("razorpay: provider order created via backend with receipt + notes, key secret absent from page config", srvOrder && srvOrder.amount === totalB * 100 && srvOrder.receipt && srvOrder.notes.appOrderId === rzp1.localOrder.id && !JSON.stringify(rzp1).includes(KEY_SECRET) && !(await pageB.content()).includes(KEY_SECRET), { srv: srvOrder && { amount: srvOrder.amount, receipt: srvOrder.receipt }, secretInCfg: (await pageB.evaluate(() => fetch("/api/payments/config").then(r => r.text()))).includes(KEY_SECRET) });
    check("razorpay: local order stores lookup key + provider order + TEST environment, still Awaiting Payment until verified", /^[a-f0-9]{16,}$/.test(rzp1.localOrder.key || "") && rzp1.localOrder.po === rzp1.orderId && rzp1.localOrder.env === "test" && (await pageB.evaluate(() => JA.state.orders[0].status)) === "Awaiting Payment", rzp1.localOrder);

    // dismiss
    await pageB.evaluate(() => window.__rzpLast.modal.ondismiss());
    await waitModalIncludes(pageB, "Checkout closed");
    const dismissBtns = await pageB.evaluate(() => ({ retry: !!document.querySelector("[data-pay-retry]"), check: !!document.querySelector("[data-pay-check]"), close: !!document.querySelector("[data-pay-close]") }));
    check("razorpay dismiss: shows 'Checkout closed' with Retry / Check payment status / Close, order stays Pending", dismissBtns.retry && dismissBtns.check && dismissBtns.close && (await pageB.evaluate(() => JA.state.orders[0].paymentStatus)) === "Pending", dismissBtns);

    // retry reuses open provider order
    await pageB.click("[data-pay-retry]");
    await pageB.waitForFunction(() => window.__rzpOpened === 2, null, { timeout: 10000 });
    await waitModalIncludes(pageB, "Complete payment in Razorpay");
    const rzp2 = await pageB.evaluate(() => ({ orderId: window.__rzpLast.order_id, amount: window.__rzpLast.amount }));
    check("razorpay retry: reuses same open provider order for identical amount (no duplicate provider orders)", rzp2.orderId === rzp1.orderId && fake.state.orders.size === 1 && rzp2.amount === totalB * 100, { rzp2, orders: [...fake.state.orders.keys()] });

    // payment.failed event then complete
    const ordB1 = rzp1.localOrder.id;
    fakeAddPayment(fake, rzp1.orderId, { id: "pay_e2e_fail_1", status: "failed", error: { error_code: "BAD_REQUEST_ERROR", error_description: "Incorrect UPI PIN", error_source: "customer", error_step: "payment_authorization", error_reason: "payment_failed" } });
    const failEvt = await pageB.evaluate(() => { window.__rzpHandlers["payment.failed"]({ error: { code: "BAD_REQUEST_ERROR", description: "Incorrect UPI PIN", source: "customer", step: "payment_authorization", reason: "payment_failed", metadata: { payment_id: "pay_e2e_fail_1" } } }); return true; });
    await sleep(700);
    const tokB = (await apiJson(baseB, "POST", "/api/admin/login", { password: ADMIN_PASSWORD })).json.token;
    const srvB1 = (await apiJson(baseB, "GET", "/api/admin/payments", undefined, { Authorization: "Bearer " + tokB })).json;
    const poB1 = srvB1.orders.find(o => o.appOrderId === ordB1);
    check("razorpay payment.failed: recorded as failed transaction with reason, order NOT marked paid, UI stays in checkout", !!failEvt && poB1 && poB1.status !== "paid" && poB1.transactions.some(t => t.paymentId === "pay_e2e_fail_1" && t.status === "failed" && t.errorDescription === "Incorrect UPI PIN") && (await pageB.evaluate(() => JA.state.orders[0].paymentStatus)) === "Pending" && (await modalText(pageB, ".modal")).includes("Complete payment in Razorpay") === true, poB1 && { status: poB1.status, txs: poB1.transactions.map(t => t.paymentId + ":" + t.status) });

    // success via handler → signature verified → capture fetched → paid
    fakeAddPayment(fake, rzp1.orderId, { id: "pay_e2e_ok_1", status: "authorized" });
    const sigOk = hmac(`${rzp1.orderId}|pay_e2e_ok_1`, KEY_SECRET);
    await pageB.evaluate(sig => window.__rzpLast.handler({ razorpay_order_id: window.__rzpLast.order_id, razorpay_payment_id: "pay_e2e_ok_1", razorpay_signature: sig }), sigOk);
    await pageB.waitForSelector("[data-pay-done]", { timeout: 12000 });
    const okText = await modalText(pageB, ".modal");
    check("razorpay handler: server verifies signature + captures authorized payment; success screen shows verified amount + payment ID", okText.includes("Payment verified") && okText.includes(inr(totalB)) && okText.includes("pay_e2e_ok_1"), okText.slice(0, 200));
    check("razorpay provider payment moved authorized → captured by backend", fake.state.payments.get("pay_e2e_ok_1").status === "captured" && fake.state.payments.get("pay_e2e_ok_1").captured === true);
    const oB1 = await pageB.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, st: o.status, paid: o.amountPaid, pid: o.paymentId, method: o.paymentMethod, gw: o.paymentGateway, tl: o.timeline.map(t => t.text) }; }, ordB1);
    check("razorpay: order auto-confirmed — Paid, Confirmed, amountPaid, real payment ID, 'UPI', Razorpay, verified timeline", oB1.ps === "Paid" && oB1.st === "Confirmed" && oB1.paid === totalB && oB1.pid === "pay_e2e_ok_1" && oB1.method === "UPI" && oB1.gw === "Razorpay" && oB1.tl.some(t => /Payment verified/.test(t) && t.includes("pay_e2e_ok_1")), oB1);
    await pageB.click("[data-pay-done]");
    await pageB.waitForFunction(id => location.hash === "#/order/" + id, ordB1, { timeout: 6000 });
    await pageB.waitForSelector(".pay-ref code", { timeout: 6000 });
    const orderTextB = await modalText(pageB, "main, body");
    check("razorpay order page: Paid + captured/verified text, payment ID, UPI method, Razorpay gateway, no retry button", orderTextB.includes("Payment captured and verified by the payment server") && (await pageB.textContent(".pay-ref code")) === "pay_e2e_ok_1" && orderTextB.includes("UPI") && orderTextB.includes("Razorpay") && !(await pageB.$("#retry-pay")), orderTextB.length);

    // bad signature path
    await addToCart(pageB, baseB, 30);
    await openCheckout(pageB);
    await pageB.click("#checkout-submit");
    await pageB.waitForFunction(() => window.__rzpOpened === 3, null, { timeout: 10000 });
    await waitModalIncludes(pageB, "Complete payment in Razorpay");
    const rzp3 = await pageB.evaluate(() => ({ orderId: window.__rzpLast.order_id, amount: window.__rzpLast.amount, appOrderId: window.__rzpLast.notes.appOrderId }));
    check("second razorpay order: new provider order created for the new app order", rzp3.orderId !== rzp1.orderId && rzp3.amount === totalB * 100 && fake.state.orders.size === 2, rzp3);
    fakeAddPayment(fake, rzp3.orderId, { id: "pay_e2e_forged", status: "authorized" });
    await pageB.evaluate(() => window.__rzpLast.handler({ razorpay_order_id: window.__rzpLast.order_id, razorpay_payment_id: "pay_e2e_forged", razorpay_signature: "deadbeef" }));
    await waitModalIncludes(pageB, "Payment could not be verified");
    await pageB.waitForSelector("[data-pay-retry]", { timeout: 6000 });
    await sleep(200);
    const forgedState = await pageB.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, st: o.status, pid: o.paymentId || null, paid: o.amountPaid }; }, rzp3.appOrderId);
    const forgedServer = (await apiJson(baseB, "GET", "/api/admin/payments", undefined, { Authorization: "Bearer " + tokB })).json;
    const poB2 = forgedServer.orders.find(o => o.appOrderId === rzp3.appOrderId);
    check("bad signature: order NOT marked paid locally or on server; forged payment not captured at provider", forgedState.ps === "Pending" && forgedState.st === "Awaiting Payment" && !forgedState.pid && forgedState.paid === 0 && fakestate_payment_notCaptured(fake, "pay_e2e_forged") && poB2 && poB2.status !== "paid" && poB2.capturedPaise === 0, { forgedState, po: poB2 && { status: poB2.status, cap: poB2.capturedPaise }, prov: fake.state.payments.get("pay_e2e_forged") });
    await pageB.click("[data-pay-close]");
    await pageB.waitForSelector(".modal", { state: "detached", timeout: 5000 });
    // order page retry opens checkout again with the same open provider order
    await pageB.evaluate(id => { location.hash = "#/order/" + id; }, rzp3.appOrderId);
    await pageB.waitForSelector("#retry-pay", { timeout: 6000 });
    await pageB.click("#retry-pay");
    await pageB.waitForFunction(() => window.__rzpOpened === 4, null, { timeout: 10000 });
    await waitModalIncludes(pageB, "Complete payment in Razorpay");
    const rzp4 = await pageB.evaluate(() => ({ orderId: window.__rzpLast.order_id }));
    check("order page retry (razorpay): reopens checkout for the same open provider order", rzp4.orderId === rzp3.orderId && fake.state.orders.size === 2, rzp4);
    // UPI retry semantics: same payment succeeds later (captured) — simulate the provider capturing the previously authorized payment and webhook delivery
    const payForged = fake.state.payments.get("pay_e2e_forged"); payForged.status = "captured"; payForged.captured = true;
    const whRaw = JSON.stringify({ id: "evt_e2e_capture_1", entity: "event", event: "payment.captured", payload: { payment: { entity: payForged } } });
    const whRes = await fetch(baseB + "/api/webhooks/razorpay", { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": hmac(whRaw, WEBHOOK_SECRET), "X-Razorpay-Event-Id": "evt_e2e_capture_1" }, body: whRaw });
    check("webhook: signed payment.captured delivered for the order (200 OK)", whRes.status === 200, whRes.status);
    // Customer closes the Razorpay modal (payment was captured at provider later) → taps "Check payment status" → server status sync confirms without the browser handler
    await pageB.evaluate(() => window.__rzpLast.modal.ondismiss());
    await waitModalIncludes(pageB, "Checkout closed");
    await pageB.click("[data-pay-check]");
    await pageB.waitForSelector("[data-pay-done]", { timeout: 10000 });
    const synced = await pageB.evaluate(id => { const o = JA.state.orders.find(x => x.id === id); return { ps: o.paymentStatus, st: o.status, pid: o.paymentId, paid: o.amountPaid, tl: o.timeline.map(t => t.text) }; }, rzp3.appOrderId);
    check("status sync: 'Check payment status' picks up webhook-confirmed capture → Paid + Confirmed", synced.ps === "Paid" && synced.st === "Confirmed" && synced.pid === "pay_e2e_forged" && synced.paid === totalB && synced.tl.some(t => /Payment verified/.test(t)), synced);
    await pageB.click("[data-pay-done]");
    await pageB.waitForFunction(id => location.hash === "#/order/" + id, rzp3.appOrderId, { timeout: 6000 });

    // admin view on server B via UI
    await pageB.evaluate(() => JA.logout());
    await sleep(150);
    await login(pageB, baseB, "admin@johnaxen.app", "admin123");
    await pageB.waitForSelector(".admin-tabs", { timeout: 6000 });
    await pageB.click('.admin-tabs [data-tab="payments"]');
    await pageB.waitForSelector("#pay-connect-form", { timeout: 6000 });
    await pageB.fill("#pay-connect-form [name=password]", ADMIN_PASSWORD);
    await pageB.click("#pay-connect-form button[type=submit]");
    await pageB.waitForSelector("#pay-filters", { timeout: 10000 });
    const admB = await pageB.evaluate(() => ({
      connect: document.querySelector("#pay-admin-connect").textContent,
      kpis: [...document.querySelectorAll("#pay-admin-body .kpis .kpi")].map(k => ({ label: k.querySelector("span").textContent, value: k.querySelector("strong").textContent, sub: (k.querySelector(".kpi-sub") || {}).textContent || "" })),
      body: document.querySelector("#pay-admin-body").textContent
    }));
    const kpiB = l => (admB.kpis.find(k => k.label === l) || {}).value;
    const adminErrors = realErrors(errorsB).filter(e => !/status of 400/.test(e));
    check("razorpay admin view: TEST MODE badge, 2 successful payments, 1 failed attempt, net = 2 × total", /TEST MODE/.test(admB.connect) && kpiB("Successful payments") === "2" && kpiB("Failed payments") === "1" && kpiB("Pending payments") === "0" && kpiB("Net collected") === inr(totalB * 2), admB.kpis);
    check("razorpay admin view: lists both orders, payment IDs, failed attempt reason 'Incorrect UPI PIN'", admB.body.includes(ordB1) && admB.body.includes(rzp3.appOrderId) && admB.body.includes("pay_e2e_ok_1") && admB.body.includes("pay_e2e_forged") && admB.body.includes("Incorrect UPI PIN"), admB.body.length);
    const pageErrorsB = errorsB.filter(e => /pageerror/.test(e));
    check("razorpay flow: no uncaught page errors or unexpected console errors (expected 400/401/402 responses ignored)", adminErrors.length === 0 && pageErrorsB.length === 0, errorsB);

    await ctxB.close();
    await ctx.close();
  } finally {
    await browser.close();
    try { appA.close(); } catch (e) {}
    try { appB.close(); } catch (e) {}
    fake.server.close();
    try { fs.unlinkSync(tmpDb); } catch (e) {}
    for (const ext of ["-wal", "-shm"]) { try { fs.unlinkSync(tmpDb + ext); } catch (e) {} }
  }

  const passed = results.filter(r => r.ok).length;
  console.log(`\n=== PAYMENT E2E SUMMARY: ${passed}/${results.length} passed ===`);
  process.exit(passed === results.length ? 0 : 1);
}

/* Negative-path API checks (402 declined, 409 cancelled, 401 wrong admin password, 400 bad signature) make the
   browser log "Failed to load resource" console entries; those are expected HTTP responses, not app errors. */
function realErrors(list) {
  return list.filter(e => !/Failed to load resource: the server responded with a status of (400|401|402|409|429)\b/.test(e));
}

function fakestate_payment_notCaptured(fake, id) {
  const p = fake.state.payments.get(id);
  return !!p && p.status === "authorized" && p.captured === false;
}

main().catch(err => { console.error(err && err.stack ? err.stack : err); process.exit(1); });
