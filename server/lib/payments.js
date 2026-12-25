/* Payment service: Razorpay Standard Checkout orders, verification, webhooks, refunds, reports.
   All state is stored server-side in SQLite. No secret ever leaves this module. */
"use strict";
const crypto = require("node:crypto");
const { audit } = require("./db");
const { verifyPaymentSignature, verifyWebhookSignature } = require("./razorpay");
const { buildWorkbook } = require("./xlsx");

class PaymentError extends Error {
  constructor(message, code, httpStatus, extra) {
    super(message);
    this.name = "PaymentError";
    this.code = code || "PAYMENT_ERROR";
    this.httpStatus = httpStatus || 400;
    this.extra = extra || null;
  }
}

const CAPTURED_STATES = ["captured", "partially_refunded", "refunded"];
const MAX_ITEMS = 100;
const MAX_TEXT = 240;
const ORDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,60}$/;

function nowIso() { return new Date().toISOString(); }
function text(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || MAX_TEXT); }
function isInt(v) { return typeof v === "number" && Number.isFinite(v) && Math.floor(v) === v; }
function toPaise(rupees) { return Math.round(Number(rupees) * 100); }
function pad2(n) { return String(n).padStart(2, "0"); }
function istStamp(d) {
  const t = new Date((d ? d.getTime() : Date.now()) + 5.5 * 3600 * 1000);
  return `${t.getUTCFullYear()}${pad2(t.getUTCMonth() + 1)}${pad2(t.getUTCDate())}${pad2(t.getUTCHours())}${pad2(t.getUTCMinutes())}${pad2(t.getUTCSeconds())}`;
}
function istDateTime(iso) {
  if (!iso) return "";
  const t = new Date(new Date(iso).getTime() + 5.5 * 3600 * 1000);
  if (Number.isNaN(t.getTime())) return String(iso);
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())} ${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}:${pad2(t.getUTCSeconds())} IST`;
}
function parseJson(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }

function normalizeItems(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new PaymentError("Your cart has no items to pay for.", "EMPTY_CART", 400);
  if (raw.length > MAX_ITEMS) throw new PaymentError("Too many items in one order.", "TOO_MANY_ITEMS", 400);
  const items = raw.map(it => {
    if (!it || typeof it !== "object") throw new PaymentError("Invalid order item.", "INVALID_ITEM", 400);
    const unitPrice = Number(it.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new PaymentError("Invalid item price.", "INVALID_ITEM_PRICE", 400);
    const sizesIn = it.sizes && typeof it.sizes === "object" ? it.sizes : {};
    const sizes = {};
    let qty = 0;
    Object.keys(sizesIn).slice(0, 30).forEach(k => {
      const n = Number(sizesIn[k]);
      if (!isInt(n) || n < 0 || n > 100000) throw new PaymentError("Invalid size quantity.", "INVALID_QUANTITY", 400);
      if (n > 0) { sizes[text(k, 24)] = n; qty += n; }
    });
    if (!qty) throw new PaymentError("An item has zero quantity.", "INVALID_QUANTITY", 400);
    return {
      productId: text(it.productId, 60),
      name: text(it.name, 160),
      code: text(it.code, 60),
      colour: text(it.colour, 60),
      sizes,
      qty,
      unitPrice: Math.round(unitPrice * 100) / 100,
      lineTotal: Math.round(unitPrice * qty * 100) / 100,
      mode: text(it.mode || "order", 20)
    };
  });
  const subtotal = Math.round(items.reduce((n, it) => n + it.lineTotal, 0) * 100) / 100;
  return { items, subtotal, totalQty: items.reduce((n, it) => n + it.qty, 0) };
}

function normalizeCreateInput(body) {
  body = body || {};
  const appOrderId = text(body.appOrderId, 60);
  if (!ORDER_ID_RE.test(appOrderId)) throw new PaymentError("Invalid order reference.", "INVALID_ORDER_ID", 400);
  const { items, subtotal } = normalizeItems(body.items);
  const pricing = body.pricing && typeof body.pricing === "object" ? body.pricing : {};
  const taxRate = Number(pricing.taxRate == null ? 0 : pricing.taxRate);
  const shipping = Number(pricing.shipping == null ? 0 : pricing.shipping);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 50) throw new PaymentError("Invalid tax rate.", "INVALID_PRICING", 400);
  if (!Number.isFinite(shipping) || shipping < 0) throw new PaymentError("Invalid shipping amount.", "INVALID_PRICING", 400);
  const tax = Math.round((subtotal * taxRate) / 100);
  const shippingCharge = subtotal > 0 ? Math.round(shipping) : 0;
  const total = Math.round((subtotal + tax + shippingCharge) * 100) / 100;
  if (!(total > 0)) throw new PaymentError("Order total must be greater than zero.", "INVALID_TOTAL", 400);
  if (body.expectedTotal != null && Math.round(Number(body.expectedTotal) * 100) !== toPaise(total)) {
    throw new PaymentError("Your order total changed. Please refresh the checkout and try again.", "TOTAL_MISMATCH", 409);
  }
  const advIn = pricing.advance && typeof pricing.advance === "object" ? pricing.advance : {};
  const advance = {
    enabled: !!advIn.enabled,
    percent: Math.min(100, Math.max(0, Number(advIn.percent) || 0)),
    threshold: Math.max(0, Number(advIn.threshold) || 0)
  };
  const customerIn = body.customer && typeof body.customer === "object" ? body.customer : {};
  const customer = {
    name: text(customerIn.name, 120),
    email: text(customerIn.email, 160),
    mobile: text(customerIn.mobile, 30),
    company: text(customerIn.company, 160)
  };
  return { appOrderId, items, customer, subtotal, tax, shipping: shippingCharge, total, advance };
}

class PaymentService {
  constructor({ db, config, client, logger }) {
    this.db = db;
    this.config = config;
    this.client = client || null;
    this.logger = logger || console;
  }

  /* ---------------- config ---------------- */
  isMock() { return this.config.paymentsMode === "mock"; }
  isConfigured() { return this.isMock() || !!(this.config.keyId && this.config.keySecret); }
  providerEnv() {
    if (this.isMock()) return "mock";
    if (!this.isConfigured()) return "unconfigured";
    return /^rzp_live_/.test(this.config.keyId) ? "live" : "test";
  }
  getPublicConfig() {
    const configured = this.isConfigured();
    return {
      ok: true,
      provider: "razorpay",
      mode: this.isMock() ? "mock" : "razorpay",
      environment: this.providerEnv(),
      configured,
      mock: this.isMock(),
      keyId: !this.isMock() && configured ? this.config.keyId : null,
      currency: this.config.currency,
      checkoutJs: "https://checkout.razorpay.com/v1/checkout.js",
      webhookConfigured: !!this.config.webhookSecret,
      brand: { name: "JOHN AXEN", color: "#0b0b0d" },
      message: configured ? "" : "Online payments are not configured on the server yet."
    };
  }

  getPaymentOrderByProviderId(id) {
    return this.db.prepare("SELECT * FROM payment_orders WHERE provider_order_id = ?").get(String(id || ""));
  }
  getPaymentOrderById(id) {
    return this.db.prepare("SELECT * FROM payment_orders WHERE id = ?").get(Number(id) || 0);
  }
  getTx(paymentId) {
    return this.db.prepare("SELECT * FROM transactions WHERE payment_id = ?").get(String(paymentId || ""));
  }
  getRefund(refundId) {
    return this.db.prepare("SELECT * FROM refunds WHERE refund_id = ?").get(String(refundId || ""));
  }

  /* ---------------- money helpers ---------------- */
  paidSummary(appOrderId) {
    const rows = this.db.prepare(
      "SELECT payment_id, amount_paise, status FROM transactions WHERE app_order_id = ? AND duplicate_of_paid = 0 AND status IN ('captured','partially_refunded','refunded')"
    ).all(appOrderId);
    const captured = rows.reduce((n, r) => n + r.amount_paise, 0);
    let refunded = 0;
    let refundPending = 0;
    rows.forEach(r => {
      const s = this.refundSums(r.payment_id);
      refunded += s.processed;
      refundPending += s.pending;
    });
    return { capturedPaise: captured, refundedPaise: refunded, refundPendingPaise: refundPending, netPaidPaise: Math.max(0, captured - refunded), count: rows.length };
  }

  refundSums(paymentId) {
    const out = { processed: 0, pending: 0, failed: 0 };
    this.db.prepare("SELECT status, COALESCE(SUM(amount_paise),0) AS amt FROM refunds WHERE payment_id = ? GROUP BY status").all(paymentId).forEach(r => {
      if (r.status === "processed") out.processed += r.amt;
      else if (r.status === "pending" || r.status === "created") out.pending += r.amt;
      else out.failed += r.amt;
    });
    return out;
  }

  summaryForOrderRow(po) {
    const txs = this.db.prepare("SELECT * FROM transactions WHERE provider_order_id = ? ORDER BY id").all(po.provider_order_id);
    const capturedTxs = txs.filter(t => t.duplicate_of_paid === 0 && CAPTURED_STATES.includes(t.status));
    const captured = capturedTxs.reduce((n, t) => n + t.amount_paise, 0);
    let refunded = 0, refundPending = 0;
    capturedTxs.forEach(t => { const s = this.refundSums(t.payment_id); refunded += s.processed; refundPending += s.pending; });
    const latestFail = txs.filter(t => t.status === "failed").slice(-1)[0] || null;
    const netPaid = Math.max(0, captured - refunded);
    let state = "Pending";
    if (captured > 0) state = captured >= po.order_total_paise ? "Paid" : "Partially Paid";
    return {
      capturedPaise: captured,
      refundedPaise: refunded,
      refundPendingPaise: refundPending,
      netPaidPaise: netPaid,
      duePaise: Math.max(0, po.order_total_paise - captured),
      paymentStatus: state,
      latestFailure: latestFail ? { paymentId: latestFail.payment_id, code: latestFail.error_code, description: latestFail.error_description, at: latestFail.created_at } : null
    };
  }

  paymentStatusFor(appOrderId) {
    const rows = this.db.prepare("SELECT * FROM payment_orders WHERE app_order_id = ? ORDER BY id").all(appOrderId);
    const total = rows.length ? rows[rows.length - 1].order_total_paise : 0;
    const s = this.paidSummary(appOrderId);
    const paidIds = [];
    this.db.prepare("SELECT DISTINCT payment_id FROM transactions WHERE app_order_id = ? AND duplicate_of_paid = 0 AND status IN ('captured','partially_refunded','refunded') ORDER BY id").all(appOrderId).forEach(r => paidIds.push(r.payment_id));
    let paymentStatus = "Pending";
    if (s.capturedPaise > 0) paymentStatus = s.capturedPaise >= total && total > 0 ? "Paid" : "Partially Paid";
    // "Paid" / "Partially Paid" reflects captured money against the order total; refunds are tracked separately.
    const failedOnly = s.capturedPaise === 0 && rows.some(r => this.db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE provider_order_id = ? AND status = 'failed'").get(r.provider_order_id).n > 0);
    return {
      appOrderId,
      orderTotalPaise: total,
      paidPaise: s.capturedPaise,
      capturedPaise: s.capturedPaise,
      netPaidPaise: s.netPaidPaise,
      refundedPaise: s.refundedPaise,
      refundPendingPaise: s.refundPendingPaise,
      duePaise: Math.max(0, total - s.capturedPaise),
      paymentStatus,
      failed: failedOnly,
      paymentIds: paidIds
    };
  }

  /* ---------------- public: create payment order ---------------- */
  async createOrder(body) {
    if (!this.isConfigured()) {
      throw new PaymentError("Online payment is not configured on the server yet. Please use quote request or contact us.", "PAYMENT_NOT_CONFIGURED", 503);
    }
    const input = normalizeCreateInput(body);
    const totalPaise = toPaise(input.total);
    const existing = this.db.prepare("SELECT * FROM payment_orders WHERE app_order_id = ? ORDER BY id").all(input.appOrderId);
    const priorTotal = existing.length ? existing[existing.length - 1].order_total_paise : null;
    if (priorTotal != null && priorTotal !== totalPaise) {
      const s = this.paidSummary(input.appOrderId);
      if (s.capturedPaise > 0) throw new PaymentError("A payment is already recorded for this order with a different total. Please contact support.", "ORDER_AMOUNT_CHANGED", 409);
    }
    const s = this.paidSummary(input.appOrderId);
    if (s.capturedPaise >= totalPaise) throw new PaymentError("This order is already fully paid.", "ALREADY_PAID", 409, { paymentStatus: "Paid" });

    let duePaise, kind;
    if (s.capturedPaise > 0) {
      duePaise = totalPaise - s.capturedPaise;
      kind = "balance";
    } else if (input.advance.enabled && input.total >= input.advance.threshold && input.advance.percent > 0 && input.advance.percent < 100) {
      duePaise = Math.min(totalPaise, toPaise(Math.round(input.total * input.advance.percent / 100)));
      kind = "advance";
    } else {
      duePaise = totalPaise;
      kind = "full";
    }
    if (!(duePaise > 0)) throw new PaymentError("Nothing is due on this order.", "ALREADY_PAID", 409, { paymentStatus: "Paid" });

    const mode = this.isMock() ? "mock" : "razorpay";
    // Reuse an open provider order for the same app order + amount created in the last 30 minutes.
    const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const open = existing.filter(r => r.mode === mode && r.status === "created" && r.amount_paise === duePaise && r.created_at >= cutoff).slice(-1)[0];
    if (open && (mode === "mock" || open.provider_order_id)) {
      const lookupKey = open.lookup_key || this.newLookupKey();
      if (!open.lookup_key) this.db.prepare("UPDATE payment_orders SET lookup_key = ?, updated_at = ? WHERE id = ?").run(lookupKey, nowIso(), open.id);
      return this.publicOrderResponse(open, input, lookupKey);
    }

    const lookupKey = this.newLookupKey();
    const receipt = `${input.appOrderId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24)}-${istStamp()}${crypto.randomBytes(2).toString("hex")}`.slice(0, 40);
    let providerOrderId;
    if (mode === "mock") {
      providerOrderId = "mock_order_" + crypto.randomBytes(8).toString("hex");
    } else {
      const created = await this.client.createOrder({
        amount: duePaise,
        currency: this.config.currency,
        receipt,
        notes: {
          appOrderId: input.appOrderId,
          paymentKind: kind,
          customerEmail: input.customer.email,
          customerMobile: input.customer.mobile
        }
      });
      if (!created || !created.id) throw new PaymentError("Razorpay did not return an order id.", "RAZORPAY_BAD_RESPONSE", 502);
      providerOrderId = created.id;
    }
    const now = nowIso();
    this.db.prepare(
      `INSERT INTO payment_orders (app_order_id, provider_order_id, receipt, provider, mode, amount_paise, order_total_paise, payment_kind, currency, status,
        customer_name, customer_email, customer_mobile, customer_company, items_json, totals_json, notes_json, lookup_key, created_at, updated_at)
       VALUES (?, ?, ?, 'razorpay', ?, ?, ?, ?, ?, 'created', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.appOrderId, providerOrderId, receipt, mode, duePaise, totalPaise, kind, this.config.currency,
      input.customer.name, input.customer.email, input.customer.mobile, input.customer.company,
      JSON.stringify(input.items), JSON.stringify({ subtotal: toPaise(input.subtotal), tax: toPaise(input.tax), shipping: toPaise(input.shipping), total: totalPaise, advance: input.advance }),
      JSON.stringify({ appOrderId: input.appOrderId, paymentKind: kind }), lookupKey, now, now
    );
    const row = this.getPaymentOrderByProviderId(providerOrderId);
    audit(this.db, { actor: "customer", action: "payment.order_created", appOrderId: input.appOrderId, paymentId: null, detail: { providerOrderId, amountPaise: duePaise, kind, mode } });
    return this.publicOrderResponse(row, input, lookupKey);
  }

  publicOrderResponse(row, input, lookupKey) {
    return {
      ok: true,
      mode: row.mode,
      providerOrderId: row.provider_order_id,
      amount: row.amount_paise,
      orderTotalPaise: row.order_total_paise,
      currency: row.currency,
      appOrderId: row.app_order_id,
      paymentKind: row.payment_kind,
      receipt: row.receipt,
      lookupKey,
      keyId: this.isMock() ? null : this.config.keyId,
      customer: input ? input.customer : { name: row.customer_name, email: row.customer_email, mobile: row.customer_mobile, company: row.customer_company },
      description: `Order ${row.app_order_id}`
    };
  }

  newLookupKey() { return crypto.randomBytes(16).toString("hex"); }

  /* ---------------- public: verify checkout payment ---------------- */
  async verifyPayment(body) {
    body = body || {};
    const providerOrderId = text(body.razorpay_order_id || body.providerOrderId, 80);
    const paymentId = text(body.razorpay_payment_id || body.paymentId, 80);
    const signature = text(body.razorpay_signature || body.signature, 256);
    const appOrderId = text(body.appOrderId, 60);
    if (!providerOrderId || !paymentId || !signature) throw new PaymentError("Missing payment verification fields.", "INVALID_REQUEST", 400);
    if (this.isMock()) throw new PaymentError("Signature verification is not available in mock mode.", "MOCK_MODE", 400);
    if (!this.isConfigured()) throw new PaymentError("Online payment is not configured on the server yet.", "PAYMENT_NOT_CONFIGURED", 503);
    const po = this.getPaymentOrderByProviderId(providerOrderId);
    if (!po) throw new PaymentError("Unknown payment order.", "ORDER_NOT_FOUND", 404);
    if (appOrderId && po.app_order_id !== appOrderId) throw new PaymentError("Order reference does not match the payment.", "ORDER_MISMATCH", 400);
    if (po.mode !== "razorpay") throw new PaymentError("Payment order was not created for Razorpay.", "MODE_MISMATCH", 400);

    if (!verifyPaymentSignature({ orderId: providerOrderId, paymentId, signature, keySecret: this.config.keySecret })) {
      audit(this.db, { actor: "system", action: "payment.signature_invalid", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId } });
      throw new PaymentError("Payment signature verification failed.", "SIGNATURE_INVALID", 400);
    }

    let payment;
    try {
      payment = await this.client.fetchPayment(paymentId);
    } catch (err) {
      throw new PaymentError(err.description || err.message || "Could not fetch the payment from Razorpay.", err.code || "RAZORPAY_ERROR", 502);
    }
    if (!payment || !payment.id) throw new PaymentError("Razorpay did not return payment details.", "RAZORPAY_BAD_RESPONSE", 502);
    if (payment.order_id !== providerOrderId) throw new PaymentError("Payment belongs to a different order.", "ORDER_MISMATCH", 400);

    if (!this.isCapturedEntity(payment) && String(payment.status).toLowerCase() === "authorized") {
      try {
        const captured = await this.client.capturePayment(paymentId, { amount: po.amount_paise, currency: po.currency });
        if (captured && this.isCapturedEntity(captured)) payment = captured;
        else {
          const fresh = await this.client.fetchPayment(paymentId);
          if (fresh && this.isCapturedEntity(fresh)) payment = fresh;
        }
      } catch (err) {
        // Capture may fail if the payment was already captured in parallel; re-fetch to confirm state.
        try {
          const fresh = await this.client.fetchPayment(paymentId);
          if (fresh && this.isCapturedEntity(fresh)) payment = fresh;
          else throw err;
        } catch (err2) {
          throw new PaymentError("Payment is authorised but not captured yet. Please retry verification in a moment.", "PAYMENT_NOT_CAPTURED", 409, { paymentId, paymentStatus: payment.status });
        }
      }
    }
    if (!this.isCapturedEntity(payment)) {
      if (String(payment.status).toLowerCase() === "failed") {
        this.applyPaymentEntity(po, payment, { signatureVerified: true, source: "verify" });
        throw new PaymentError(payment.error_description || "The payment failed at Razorpay.", "PAYMENT_FAILED", 402, { paymentId });
      }
      throw new PaymentError("Payment is not captured yet. Please complete the payment or try again.", "PAYMENT_NOT_CAPTURED", 409, { paymentId, paymentStatus: payment.status });
    }

    this.applyPaymentEntity(po, payment, { signatureVerified: true, source: "verify" });
    const status = this.paymentStatusFor(po.app_order_id);
    audit(this.db, { actor: "system", action: "payment.verified", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId, amountPaise: payment.amount, method: payment.method } });
    return this.verifyResponse(po, status, paymentId);
  }

  isCapturedEntity(p) {
    return !!p && (String(p.status || "").toLowerCase() === "captured" || p.captured === true);
  }

  verifyResponse(po, status, paymentId) {
    const tx = paymentId ? this.getTx(paymentId) : null;
    return {
      ok: true,
      verified: true,
      appOrderId: po.app_order_id,
      providerOrderId: po.provider_order_id,
      paymentId: tx ? tx.payment_id : paymentId,
      method: tx ? tx.method : null,
      duplicate: !!(tx && tx.duplicate_of_paid),
      paidPaise: status.paidPaise,
      amountPaise: status.paidPaise,
      orderTotalPaise: status.orderTotalPaise,
      duePaise: status.duePaise,
      paymentStatus: status.paymentStatus,
      orderPaymentState: status,
      lookupKey: po.lookup_key
    };
  }

  /* ---------------- public: report failed attempt (from checkout) ---------------- */
  async reportFailure(body) {
    body = body || {};
    const providerOrderId = text(body.providerOrderId || body.razorpay_order_id, 80);
    const paymentId = text(body.paymentId || body.razorpay_payment_id, 80);
    const po = this.getPaymentOrderByProviderId(providerOrderId);
    if (!po) throw new PaymentError("Unknown payment order.", "ORDER_NOT_FOUND", 404);
    if (this.isMock()) return { ok: true };
    if (!this.isConfigured()) throw new PaymentError("Online payment is not configured on the server yet.", "PAYMENT_NOT_CONFIGURED", 503);
    if (!paymentId) return { ok: true };
    let entity;
    try { entity = await this.client.fetchPayment(paymentId); } catch (e) { entity = null; }
    if (entity && entity.order_id === po.provider_order_id) {
      this.applyPaymentEntity(po, entity, { source: "client-report" });
    } else if (!this.getTx(paymentId)) {
      // Fetch failed or unknown: record the reported failure so it is visible to the admin.
      this.upsertTransaction(po, {
        id: paymentId,
        status: "failed",
        amount: null,
        method: text(body.method, 40) || null,
        error_code: text(body.code, 60) || "PAYMENT_FAILED",
        error_description: text(body.description, 240) || "Payment failed at checkout",
        error_source: text(body.source, 60) || "checkout",
        error_step: text(body.step, 60) || null,
        error_reason: text(body.reason, 60) || null
      }, { signatureVerified: false });
      audit(this.db, { actor: "customer", action: "payment.failed_reported", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId } });
    }
    const status = this.paymentStatusFor(po.app_order_id);
    return { ok: true, paymentStatus: status.paymentStatus, duePaise: status.duePaise };
  }

  /* ---------------- public: status sync (lookup key protected) ---------------- */
  getStatus(body) {
    body = body || {};
    const appOrderId = text(body.appOrderId, 60);
    const lookupKey = text(body.lookupKey, 80);
    if (!appOrderId || !lookupKey) throw new PaymentError("Missing order reference.", "INVALID_REQUEST", 400);
    const rows = this.db.prepare("SELECT * FROM payment_orders WHERE app_order_id = ?").all(appOrderId);
    if (!rows.some(r => r.lookup_key && r.lookup_key === lookupKey)) throw new PaymentError("Order not found.", "ORDER_NOT_FOUND", 404);
    const s = this.paymentStatusFor(appOrderId);
    const txs = this.db.prepare(
      "SELECT t.payment_id, t.status, t.method, t.amount_paise, t.created_at, t.updated_at, t.duplicate_of_paid FROM transactions t WHERE t.app_order_id = ? ORDER BY t.id"
    ).all(appOrderId);
    return {
      ok: true,
      appOrderId,
      paymentStatus: s.paymentStatus,
      paidPaise: s.paidPaise,
      netPaidPaise: s.netPaidPaise,
      orderTotalPaise: s.orderTotalPaise,
      duePaise: s.duePaise,
      refundedPaise: s.refundedPaise,
      refundPendingPaise: s.refundPendingPaise,
      paymentIds: s.paymentIds,
      failed: s.failed,
      transactions: txs.map(t => ({
        paymentId: t.payment_id, status: t.status, method: t.method, amountPaise: t.amount_paise,
        duplicate: !!t.duplicate_of_paid, createdAt: t.created_at
      }))
    };
  }

  /* ---------------- public: cancel open local payment orders for a cancelled app order ---------------- */
  cancelOpenPayments(body) {
    body = body || {};
    const appOrderId = text(body.appOrderId, 60);
    if (!ORDER_ID_RE.test(appOrderId)) throw new PaymentError("Invalid order reference.", "INVALID_ORDER_ID", 400);
    const open = this.db.prepare("SELECT * FROM payment_orders WHERE app_order_id = ? AND status = 'created'").all(appOrderId);
    if (open.length) {
      this.db.prepare("UPDATE payment_orders SET status = 'cancelled', closed_at = ?, updated_at = ? WHERE app_order_id = ? AND status = 'created'").run(nowIso(), nowIso(), appOrderId);
      audit(this.db, { actor: "customer", action: "payment.orders_cancelled", appOrderId, detail: { count: open.length } });
    }
    return { ok: true, cancelled: open.length };
  }

  /* ---------------- mock mode (local/automated tests only) ---------------- */
  mockComplete(body) {
    if (!this.isMock()) throw new PaymentError("Mock payments are disabled.", "MOCK_DISABLED", 403);
    body = body || {};
    const providerOrderId = text(body.providerOrderId, 80);
    const outcome = text(body.outcome || "success", 20).toLowerCase();
    const po = this.getPaymentOrderByProviderId(providerOrderId);
    if (!po || po.mode !== "mock") throw new PaymentError("Unknown mock payment order.", "ORDER_NOT_FOUND", 404);
    if (outcome === "success") {
      const paymentId = "mock_pay_" + crypto.randomBytes(8).toString("hex");
      this.applyPaymentEntity(po, {
        id: paymentId, entity: "payment", amount: po.amount_paise, currency: po.currency, status: "captured",
        order_id: po.provider_order_id, method: "mock", captured: true, email: po.customer_email, contact: po.customer_mobile,
        created_at: Math.floor(Date.now() / 1000), mock: true
      }, { signatureVerified: true, source: "mock" });
      const status = this.paymentStatusFor(po.app_order_id);
      return this.verifyResponse(po, status, paymentId);
    }
    const paymentId = "mock_fail_" + crypto.randomBytes(8).toString("hex");
    const cancelled = outcome === "cancel";
    this.applyPaymentEntity(po, {
      id: paymentId, entity: "payment", amount: po.amount_paise, currency: po.currency, status: "failed",
      order_id: po.provider_order_id, method: "mock", captured: false,
      error_code: cancelled ? "PAYMENT_CANCELLED" : "PAYMENT_FAILED",
      error_description: cancelled ? "Checkout closed by customer (mock)" : "Payment declined (mock)",
      error_source: "customer", error_step: cancelled ? "checkout" : "payment_authorization",
      error_reason: cancelled ? "payment_cancelled" : "payment_failed", mock: true
    }, { signatureVerified: true, source: "mock" });
    const status = this.paymentStatusFor(po.app_order_id);
    if (cancelled) throw new PaymentError("Checkout was closed before payment. No money was deducted.", "PAYMENT_CANCELLED", 409, { paymentStatus: status.paymentStatus, duePaise: status.duePaise });
    throw new PaymentError("Payment failed (simulated). You can retry.", "PAYMENT_FAILED", 402, { paymentStatus: status.paymentStatus, duePaise: status.duePaise });
  }

  /* ---------------- core: apply provider payment entity ---------------- */
  isCaptured(payment) { return this.isCapturedEntity(payment); }

  applyPaymentEntity(po, payment, opts) {
    opts = opts || {};
    const paymentId = String(payment.id || "");
    if (!paymentId) return { ignored: true };
    const prev = this.getTx(paymentId);
    const incomingStatus = String(payment.status || "").toLowerCase();
    const captured = this.isCapturedEntity(payment);
    const failed = incomingStatus === "failed";

    // Never downgrade a captured/refunded transaction based on a late or out-of-order event.
    if (prev && CAPTURED_STATES.includes(prev.status) && !captured) return { kept: true };

    if (captured) {
      const amountMismatch = Number(payment.amount) !== po.amount_paise || (payment.currency && payment.currency !== po.currency);
      const alreadyPaidByOther = !!po.payment_id && po.payment_id !== paymentId && ["paid", "partially_refunded", "refunded"].includes(po.status);
      const duplicate = amountMismatch || alreadyPaidByOther;
      const now = nowIso();
      const txStatus = prev && (prev.status === "partially_refunded" || prev.status === "refunded") ? prev.status : "captured";
      this.db.prepare(
        `INSERT INTO transactions (payment_id, provider_order_id, app_order_id, amount_paise, currency, status, method, email, contact, signature_verified, duplicate_of_paid, error_code, error_description, error_source, error_step, error_reason, raw_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(payment_id) DO UPDATE SET
           status = excluded.status, method = excluded.method, amount_paise = excluded.amount_paise,
           signature_verified = MAX(transactions.signature_verified, excluded.signature_verified),
           duplicate_of_paid = excluded.duplicate_of_paid,
           error_code = excluded.error_code, error_description = excluded.error_description,
           raw_json = excluded.raw_json, updated_at = excluded.updated_at`
      ).run(
        paymentId, po.provider_order_id, po.app_order_id, Number(payment.amount) || 0, payment.currency || po.currency, txStatus,
        text(payment.method, 40) || null, text(payment.email, 160) || null, text(payment.contact, 40) || null,
        opts.signatureVerified ? 1 : 0, duplicate ? 1 : 0,
        amountMismatch ? "AMOUNT_MISMATCH" : null,
        amountMismatch ? `Expected ${po.amount_paise} ${po.currency}, received ${payment.amount} ${payment.currency || ""}`.trim() : null,
        null, null, null, JSON.stringify(payment), now, now
      );
      if (!duplicate) {
        this.db.prepare("UPDATE payment_orders SET status = 'paid', payment_id = ?, method = ?, paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE id = ?")
          .run(paymentId, text(payment.method, 40) || null, now, now, po.id);
        audit(this.db, { actor: opts.source === "webhook" ? "razorpay-webhook" : "system", action: "payment.captured", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId: po.provider_order_id, amountPaise: payment.amount, source: opts.source || "system" } });
      } else {
        audit(this.db, { actor: opts.source === "webhook" ? "razorpay-webhook" : "system", action: "payment.duplicate_or_mismatch", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId: po.provider_order_id, amountMismatch, alreadyPaidByOther, amountPaise: payment.amount } });
      }
      this.refreshOrderState(po.provider_order_id);
      return { duplicate, amountMismatch };
    }

    if (failed) {
      this.upsertTransaction(po, {
        id: paymentId,
        status: "failed",
        amount: Number(payment.amount) || 0,
        method: text(payment.method, 40) || null,
        email: text(payment.email, 160) || null,
        contact: text(payment.contact, 40) || null,
        error_code: text(payment.error_code, 60) || "PAYMENT_FAILED",
        error_description: text(payment.error_description, 240) || "Payment failed",
        error_source: text(payment.error_source, 60) || null,
        error_step: text(payment.error_step, 60) || null,
        error_reason: text(payment.error_reason, 60) || null
      }, { signatureVerified: !!opts.signatureVerified, raw: payment });
      audit(this.db, { actor: opts.source === "webhook" ? "razorpay-webhook" : "system", action: "payment.failed", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId: po.provider_order_id, code: payment.error_code, source: opts.source || "system" } });
      return { failed: true };
    }

    if (incomingStatus === "authorized") {
      this.upsertTransaction(po, {
        id: paymentId, status: "authorized", amount: Number(payment.amount) || 0, method: text(payment.method, 40) || null,
        email: text(payment.email, 160) || null, contact: text(payment.contact, 40) || null
      }, { signatureVerified: !!opts.signatureVerified, raw: payment });
      audit(this.db, { actor: opts.source === "webhook" ? "razorpay-webhook" : "system", action: "payment.authorized", appOrderId: po.app_order_id, paymentId, detail: { providerOrderId: po.provider_order_id } });
      return { authorized: true };
    }

    // created / pending / other non-final states: record without marking paid.
    this.upsertTransaction(po, {
      id: paymentId, status: "created", amount: Number(payment.amount) || 0, method: text(payment.method, 40) || null,
      email: text(payment.email, 160) || null, contact: text(payment.contact, 40) || null
    }, { signatureVerified: !!opts.signatureVerified, raw: payment });
    return { recorded: true };
  }

  upsertTransaction(po, p, opts) {
    opts = opts || {};
    const prev = this.getTx(p.id);
    if (prev && CAPTURED_STATES.includes(prev.status)) return;
    const now = nowIso();
    const raw = opts.raw || p;
    this.db.prepare(
      `INSERT INTO transactions (payment_id, provider_order_id, app_order_id, amount_paise, currency, status, method, email, contact, signature_verified, error_code, error_description, error_source, error_step, error_reason, raw_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(payment_id) DO UPDATE SET
         status = excluded.status, method = COALESCE(excluded.method, transactions.method), amount_paise = excluded.amount_paise,
         signature_verified = MAX(transactions.signature_verified, excluded.signature_verified),
         error_code = excluded.error_code, error_description = excluded.error_description,
         error_source = excluded.error_source, error_step = excluded.error_step, error_reason = excluded.error_reason,
         raw_json = excluded.raw_json, updated_at = excluded.updated_at`
    ).run(
      p.id, po.provider_order_id, po.app_order_id, Math.max(0, Number(p.amount) || 0), po.currency, p.status || "created",
      text(p.method, 40) || null, text(p.email, 160) || null, text(p.contact, 40) || null,
      opts.signatureVerified ? 1 : 0, text(p.error_code, 60) || null, text(p.error_description, 240) || null,
      text(p.error_source, 60) || null, text(p.error_step, 60) || null, text(p.error_reason, 60) || null,
      JSON.stringify(raw), now, now
    );
  }

  refreshOrderState(providerOrderId) {
    const po = this.getPaymentOrderByProviderId(providerOrderId);
    if (!po) return;
    const txs = this.db.prepare("SELECT * FROM transactions WHERE provider_order_id = ?").all(providerOrderId);
    // Refresh each captured transaction's refund-derived status.
    txs.forEach(t => {
      if (!CAPTURED_STATES.includes(t.status)) return;
      const s = this.refundSums(t.payment_id);
      let next = "captured";
      if (s.processed >= t.amount_paise && t.amount_paise > 0) next = "refunded";
      else if (s.processed + s.pending > 0) next = "partially_refunded";
      if (next !== t.status) this.db.prepare("UPDATE transactions SET status = ?, updated_at = ? WHERE payment_id = ?").run(next, nowIso(), t.payment_id);
    });
    if (["paid", "partially_refunded", "refunded"].includes(po.status) || po.payment_id) {
      const primary = txs.find(t => t.payment_id === po.payment_id && CAPTURED_STATES.includes(t.status));
      if (primary) {
        const s = this.refundSums(primary.payment_id);
        let next = "paid";
        if (s.processed >= primary.amount_paise && primary.amount_paise > 0) next = "refunded";
        else if (s.processed + s.pending > 0) next = "partially_refunded";
        if (next !== po.status) this.db.prepare("UPDATE payment_orders SET status = ?, updated_at = ? WHERE id = ?").run(next, nowIso(), po.id);
      }
    }
  }

  /* ---------------- core: apply provider refund entity ---------------- */
  applyRefundEntity(refund, opts) {
    opts = opts || {};
    const refundId = String((refund && refund.id) || "");
    if (!refundId) return { ignored: true };
    const paymentId = String(refund.payment_id || "");
    const tx = this.getTx(paymentId);
    if (!tx) return { ignored: true, unknownPayment: true };
    const po = this.getPaymentOrderByProviderId(tx.provider_order_id);
    if (!po) return { ignored: true };
    const now = nowIso();
    const status = String(refund.status || "pending").toLowerCase();
    const amount = Math.max(0, Number(refund.amount) || 0);
    const reason = text((refund.notes && refund.notes.reason) || refund.reason || "", 240);
    const notes = refund.notes ? JSON.stringify(refund.notes) : null;
    const existing = this.getRefund(refundId);
    if (existing) {
      // Refund status only moves forward: pending -> processed/failed. Never downgrade processed to pending.
      let nextStatus = status;
      if (existing.status === "processed") nextStatus = "processed";
      this.db.prepare("UPDATE refunds SET status = ?, amount_paise = ?, reason = COALESCE(?, reason), notes = COALESCE(?, notes), raw_json = ?, updated_at = ? WHERE refund_id = ?")
        .run(nextStatus, amount || existing.amount_paise, reason || null, notes, JSON.stringify(refund), now, refundId);
    } else {
      this.db.prepare(
        `INSERT INTO refunds (refund_id, payment_id, provider_order_id, app_order_id, amount_paise, status, reason, notes, idempotency_key, raw_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(refundId, paymentId, tx.provider_order_id, tx.app_order_id, amount, status, reason || null, notes, null, JSON.stringify(refund), now, now);
    }
    this.refreshOrderState(tx.provider_order_id);
    audit(this.db, { actor: opts.source || "system", action: "refund." + status, appOrderId: tx.app_order_id, paymentId, detail: { refundId, amountPaise: amount, source: opts.source || "system" } });
    return { ok: true, refundId, status };
  }

  /* ---------------- webhooks ---------------- */
  async handleWebhook(rawBody, signature, eventIdHeader) {
    if (!this.config.webhookSecret) {
      throw new PaymentError("Razorpay webhook secret is not configured on the server.", "WEBHOOK_NOT_CONFIGURED", 503);
    }
    const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
    const sig = String(signature || "");
    const valid = verifyWebhookSignature(raw, sig, this.config.webhookSecret);
    const hash = crypto.createHash("sha256").update(raw).digest("hex");
    let payload = null;
    try { payload = JSON.parse(raw.toString("utf8")); } catch (e) { payload = null; }
    const eventId = text(eventIdHeader || (payload && payload.id) || "sha256:" + hash, 160);
    const existing = this.db.prepare("SELECT * FROM webhook_events WHERE event_id = ?").get(eventId);
    if (!valid) {
      if (!existing) {
        this.db.prepare("INSERT OR IGNORE INTO webhook_events (event_id, event_type, payload_hash, signature_valid, processed, error, received_at) VALUES (?, ?, ?, 0, 0, ?, ?)")
          .run(eventId, payload && payload.event ? text(payload.event, 80) : null, hash, "Invalid signature", nowIso());
      }
      throw new PaymentError("Invalid webhook signature.", "WEBHOOK_SIGNATURE_INVALID", 401);
    }
    if (!payload || typeof payload !== "object") throw new PaymentError("Invalid webhook payload.", "WEBHOOK_BAD_PAYLOAD", 400);
    if (existing && existing.processed === 1) return { ok: true, status: "duplicate", eventId };
    const now = nowIso();
    if (!existing) {
      this.db.prepare("INSERT INTO webhook_events (event_id, event_type, payload_hash, signature_valid, processed, received_at) VALUES (?, ?, ?, 1, 0, ?)")
        .run(eventId, text(payload.event, 80) || null, hash, now);
    } else {
      this.db.prepare("UPDATE webhook_events SET signature_valid = 1, error = NULL WHERE event_id = ?").run(eventId);
    }
    try {
      const result = this.processWebhookPayload(payload);
      this.db.prepare("UPDATE webhook_events SET processed = 1, processed_at = ?, error = ? WHERE event_id = ?")
        .run(nowIso(), result && result.ignored ? "ignored: unknown entity" : null, eventId);
      return { ok: true, status: "processed", eventId, event: payload.event, result };
    } catch (err) {
      this.db.prepare("UPDATE webhook_events SET error = ? WHERE event_id = ?").run(String(err.message || err).slice(0, 300), eventId);
      throw err;
    }
  }

  processWebhookPayload(payload) {
    const event = String(payload.event || "");
    const p = payload.payload || {};
    const paymentEntity = p.payment && p.payment.entity ? p.payment.entity : null;
    const orderEntity = p.order && p.order.entity ? p.order.entity : null;
    const refundEntity = p.refund && p.refund.entity ? p.refund.entity : null;

    if (event.startsWith("payment.")) {
      if (!paymentEntity || !paymentEntity.id) return { ignored: true };
      const providerOrderId = paymentEntity.order_id || (orderEntity && orderEntity.id);
      const po = this.getPaymentOrderByProviderId(providerOrderId);
      if (!po) return { ignored: true, reason: "unknown_order" };
      const res = this.applyPaymentEntity(po, paymentEntity, { source: "webhook" });
      return { applied: true, ...res };
    }
    if (event === "order.paid") {
      const providerOrderId = (orderEntity && orderEntity.id) || (paymentEntity && paymentEntity.order_id);
      const po = this.getPaymentOrderByProviderId(providerOrderId);
      if (!po) return { ignored: true, reason: "unknown_order" };
      const entity = paymentEntity || { id: null, status: "captured", amount: po.amount_paise, currency: po.currency, order_id: po.provider_order_id };
      if (!entity.id) return { ignored: true };
      return { applied: true, ...this.applyPaymentEntity(po, entity, { source: "webhook" }) };
    }
    if (event.startsWith("refund.")) {
      if (!refundEntity || !refundEntity.id) return { ignored: true };
      const res = this.applyRefundEntity(refundEntity, { source: "webhook" });
      return { applied: !!res.ok, ...res };
    }
    return { ignored: true, reason: "unhandled_event" };
  }

  /* ---------------- reconcile with provider (admin) ---------------- */
  async reconcile(body) {
    body = body || {};
    let po = this.getPaymentOrderByProviderId(text(body.providerOrderId, 80));
    if (!po && body.appOrderId) {
      const rows = this.db.prepare("SELECT * FROM payment_orders WHERE app_order_id = ? ORDER BY id DESC").all(text(body.appOrderId, 60));
      po = rows[0] || null;
      if (!po) throw new PaymentError("No payment order found for this order.", "ORDER_NOT_FOUND", 404);
      const open = rows.find(r => r.status === "created");
      if (open) po = open;
    }
    if (!po) throw new PaymentError("Payment order not found.", "ORDER_NOT_FOUND", 404);
    if (this.isMock() || po.mode === "mock") {
      this.refreshOrderState(po.provider_order_id);
      return { ok: true, mode: "mock", ...this.orderAdminView(this.getPaymentOrderById(po.id)) };
    }
    if (!this.isConfigured()) throw new PaymentError("Razorpay keys are not configured on the server.", "PAYMENT_NOT_CONFIGURED", 503);
    let payments = [];
    try {
      const list = await this.client.fetchOrderPayments(po.provider_order_id);
      payments = Array.isArray(list && list.items) ? list.items : [];
    } catch (err) {
      throw new PaymentError(err.description || err.message || "Razorpay order lookup failed.", err.code || "RAZORPAY_ERROR", err.httpStatus || 502);
    }
    for (const pmt of payments) {
      this.applyPaymentEntity(this.getPaymentOrderById(po.id), pmt, { source: "reconcile" });
      if (this.isCapturedEntity(pmt)) {
        try {
          const refunds = await this.client.fetchPaymentRefunds(pmt.id);
          (Array.isArray(refunds && refunds.items) ? refunds.items : []).forEach(rf => this.applyRefundEntity(rf, { source: "reconcile" }));
        } catch (e) { /* refund lookup is best effort; webhook remains authoritative */ }
      }
    }
    if (!payments.length) {
      // Also check refunds recorded against any captured transactions we already know about.
      const known = this.db.prepare("SELECT payment_id FROM transactions WHERE provider_order_id = ? AND status IN ('captured','partially_refunded','refunded')").all(po.provider_order_id);
      for (const t of known) {
        try {
          const refunds = await this.client.fetchPaymentRefunds(t.payment_id);
          (Array.isArray(refunds && refunds.items) ? refunds.items : []).forEach(rf => this.applyRefundEntity(rf, { source: "reconcile" }));
        } catch (e) { /* best effort */ }
      }
    }
    audit(this.db, { actor: "admin", action: "payment.reconciled", appOrderId: po.app_order_id, detail: { providerOrderId: po.provider_order_id, providerPayments: payments.length } });
    this.refreshOrderState(po.provider_order_id);
    return { ok: true, providerPayments: payments.length, ...this.orderAdminView(this.getPaymentOrderById(po.id)) };
  }

  /* ---------------- refunds (admin) ---------------- */
  async refund(body) {
    body = body || {};
    const paymentId = text(body.paymentId, 80);
    if (!paymentId) throw new PaymentError("Payment id is required.", "INVALID_REQUEST", 400);
    const tx = this.getTx(paymentId);
    if (!tx) throw new PaymentError("Payment not found in payment records.", "PAYMENT_NOT_FOUND", 404);
    if (!CAPTURED_STATES.includes(tx.status)) throw new PaymentError("Only captured payments can be refunded.", "NOT_REFUNDABLE", 409);
    const po = this.getPaymentOrderByProviderId(tx.provider_order_id);
    if (!po) throw new PaymentError("Payment order not found.", "ORDER_NOT_FOUND", 404);
    const sums = this.refundSums(paymentId);
    const refundable = Math.max(0, tx.amount_paise - sums.processed - sums.pending);
    if (refundable <= 0) throw new PaymentError("No refundable balance remains for this payment.", "NOTHING_TO_REFUND", 409);
    let amountPaise = refundable;
    if (body.amountPaise != null) amountPaise = Math.round(Number(body.amountPaise));
    else if (body.amount != null) amountPaise = toPaise(body.amount);
    if (!isInt(amountPaise) || amountPaise <= 0) throw new PaymentError("Enter a valid refund amount.", "INVALID_AMOUNT", 400);
    if (amountPaise > refundable) throw new PaymentError(`Refund amount exceeds the refundable balance of ${refundable / 100}.`, "REFUND_EXCEEDS_BALANCE", 409, { refundablePaise: refundable });
    const reason = text(body.reason, 240);
    if (!reason) throw new PaymentError("A refund reason is required.", "REASON_REQUIRED", 400);
    if (!this.isMock() && po.mode === "razorpay" && !this.isConfigured()) throw new PaymentError("Razorpay keys are not configured on the server.", "PAYMENT_NOT_CONFIGURED", 503);

    const idem = text(body.idempotencyKey, 80) || ("rf-" + crypto.randomBytes(12).toString("hex"));
    const existingByKey = this.db.prepare("SELECT * FROM refunds WHERE idempotency_key = ?").get(idem);
    if (existingByKey) return { ok: true, idempotent: true, refund: existingByKey, ...this.orderAdminView(this.getPaymentOrderById(po.id)) };

    let refundEntity;
    if (this.isMock() || po.mode === "mock") {
      refundEntity = {
        id: "mock_rfnd_" + crypto.randomBytes(8).toString("hex"), entity: "refund", amount: amountPaise, currency: po.currency,
        payment_id: paymentId, status: "processed", notes: { reason, appOrderId: tx.app_order_id }, receipt: null,
        created_at: Math.floor(Date.now() / 1000), mock: true
      };
    } else {
      try {
        refundEntity = await this.client.createRefund(paymentId, {
          amount: amountPaise, notes: { reason, appOrderId: tx.app_order_id, paymentId }, receipt: idem, idempotencyKey: idem
        });
      } catch (err) {
        throw new PaymentError(err.description || err.message || "Razorpay refund failed.", err.code || "RAZORPAY_ERROR", 422);
      }
      if (!refundEntity || !refundEntity.id) throw new PaymentError("Razorpay did not return a refund id.", "RAZORPAY_BAD_RESPONSE", 502);
    }
    const status = String(refundEntity.status || "pending").toLowerCase();
    const now = nowIso();
    this.db.prepare(
      `INSERT INTO refunds (refund_id, payment_id, provider_order_id, app_order_id, amount_paise, status, reason, notes, idempotency_key, raw_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(refundEntity.id, paymentId, tx.provider_order_id, tx.app_order_id, amountPaise, status, reason, JSON.stringify(refundEntity.notes || { reason }), idem, JSON.stringify(refundEntity), now, now);
    this.refreshOrderState(tx.provider_order_id);
    audit(this.db, { actor: "admin", action: "refund.requested", appOrderId: tx.app_order_id, paymentId, detail: { refundId: refundEntity.id, amountPaise, reason } });
    const row = this.getRefund(refundEntity.id);
    return { ok: true, refund: row, refundId: refundEntity.id, refundStatus: status, ...this.orderAdminView(this.getPaymentOrderById(po.id)) };
  }

  /* ---------------- admin: listing / stats / reports ---------------- */
  orderAdminView(po) {
    const txs = this.db.prepare("SELECT * FROM transactions WHERE provider_order_id = ? ORDER BY id").all(po.provider_order_id).map(t => {
      const s = this.refundSums(t.payment_id);
      return { ...this.txView(t), refundedPaise: s.processed, refundPendingPaise: s.pending, refundablePaise: CAPTURED_STATES.includes(t.status) && t.duplicate_of_paid === 0 ? Math.max(0, t.amount_paise - s.processed - s.pending) : (CAPTURED_STATES.includes(t.status) ? Math.max(0, t.amount_paise - s.processed - s.pending) : 0) };
    });
    const refunds = this.db.prepare("SELECT * FROM refunds WHERE provider_order_id = ? ORDER BY id").all(po.provider_order_id).map(r => this.refundView(r));
    const fin = this.summaryForOrderRow(po);
    const items = parseJson(po.items_json) || [];
    return {
      id: po.id,
      appOrderId: po.app_order_id,
      providerOrderId: po.provider_order_id,
      receipt: po.receipt,
      provider: po.provider,
      mode: po.mode,
      environment: po.mode === "mock" ? "mock" : (/^rzp_live_/.test(this.config.keyId || "") ? "live" : "test"),
      status: po.status,
      paymentKind: po.payment_kind,
      amountPaise: po.amount_paise,
      orderTotalPaise: po.order_total_paise,
      currency: po.currency,
      paymentId: po.payment_id,
      method: po.method,
      customer: { name: po.customer_name || "", email: po.customer_email || "", mobile: po.customer_mobile || "", company: po.customer_company || "" },
      items: items.map(it => ({ name: it.name, code: it.code, colour: it.colour, qty: it.qty, unitPrice: it.unitPrice, lineTotal: it.lineTotal })),
      totals: parseJson(po.totals_json) || {},
      paidPaise: fin.capturedPaise - fin.refundedPaise,
      capturedPaise: fin.capturedPaise,
      refundedPaise: fin.refundedPaise,
      refundPendingPaise: fin.refundPendingPaise,
      duePaise: fin.duePaise,
      paymentStatus: fin.paymentStatus,
      latestFailure: fin.latestFailure,
      transactions: txs,
      refunds,
      createdAt: po.created_at,
      updatedAt: po.updated_at,
      paidAt: po.paid_at,
      closedAt: po.closed_at,
      lookupKeyIssued: !!po.lookup_key
    };
  }

  txView(t) {
    return {
      id: t.id, paymentId: t.payment_id, providerOrderId: t.provider_order_id, appOrderId: t.app_order_id,
      amountPaise: t.amount_paise, currency: t.currency, status: t.status, method: t.method, email: t.email, contact: t.contact,
      signatureVerified: !!t.signature_verified, duplicateOfPaid: !!t.duplicate_of_paid,
      errorCode: t.error_code, errorDescription: t.error_description, errorSource: t.error_source, errorStep: t.error_step, errorReason: t.error_reason,
      createdAt: t.created_at, updatedAt: t.updated_at
    };
  }

  refundView(r) {
    return {
      id: r.id, refundId: r.refund_id, paymentId: r.payment_id, providerOrderId: r.provider_order_id, appOrderId: r.app_order_id,
      amountPaise: r.amount_paise, status: r.status, reason: r.reason, notes: parseJson(r.notes), createdAt: r.created_at, updatedAt: r.updated_at
    };
  }

  statsFromData(orders, transactions, refunds) {
    const realTx = transactions.filter(t => !t.duplicateOfPaid);
    const successful = realTx.filter(t => CAPTURED_STATES.includes(t.status));
    const failed = transactions.filter(t => t.status === "failed");
    const pendingPayments = orders.filter(o => o.status === "created");
    const grossCollected = successful.reduce((n, t) => n + t.amountPaise, 0);
    const refunded = refunds.filter(r => r.status === "processed");
    const refundPending = refunds.filter(r => r.status === "pending" || r.status === "created");
    const refundFailed = refunds.filter(r => r.status === "failed");
    const refundedAmount = refunded.reduce((n, r) => n + r.amountPaise, 0);
    const refundPendingAmount = refundPending.reduce((n, r) => n + r.amountPaise, 0);
    const duplicates = transactions.filter(t => t.duplicateOfPaid && CAPTURED_STATES.includes(t.status));
    const duplicateAmount = duplicates.reduce((n, t) => n + t.amountPaise, 0);
    const advanceCollected = successful.filter(t => (orders.find(o => o.providerOrderId === t.providerOrderId) || {}).paymentKind === "advance").reduce((n, t) => n + t.amountPaise, 0);
    return {
      currency: this.config.currency,
      grossCollectedPaise: grossCollected,
      refundedPaise: refundedAmount,
      refundPendingPaise: refundPendingAmount,
      duplicatePaidPaise: duplicateAmount,
      netCollectedPaise: Math.max(0, grossCollected - refundedAmount),
      advanceCollectedPaise: advanceCollected,
      successfulCount: successful.length,
      failedCount: failed.length,
      pendingCount: pendingPayments.length,
      pendingAmountPaise: pendingPayments.reduce((n, o) => n + o.amountPaise, 0),
      refundCount: refunds.length,
      refundProcessedCount: refunded.length,
      refundPendingCount: refundPending.length,
      refundFailedCount: refundFailed.length,
      duplicateCount: duplicates.length,
      orderCount: orders.length,
      paidOrderCount: orders.filter(o => ["paid", "partially_refunded", "refunded"].includes(o.status)).length,
      environment: this.providerEnv(),
      mode: this.isMock() ? "mock" : "razorpay"
    };
  }

  getAdminData(filters) {
    filters = filters || {};
    const allOrders = this.db.prepare("SELECT * FROM payment_orders ORDER BY id DESC").all().map(po => this.orderAdminView(po));
    const allTx = this.db.prepare("SELECT * FROM transactions ORDER BY id DESC").all().map(t => this.txView(t));
    const allRefunds = this.db.prepare("SELECT * FROM refunds ORDER BY id DESC").all().map(r => this.refundView(r));
    const webhooks = this.db.prepare("SELECT event_id, event_type, signature_valid, processed, error, received_at, processed_at FROM webhook_events ORDER BY received_at DESC LIMIT 50").all()
      .map(w => ({ eventId: w.event_id, eventType: w.event_type, signatureValid: !!w.signature_valid, processed: !!w.processed, error: w.error, receivedAt: w.received_at, processedAt: w.processed_at }));
    const stats = this.statsFromData(allOrders, allTx, allRefunds);

    const q = text(filters.q, 120).toLowerCase();
    const status = text(filters.status, 40).toLowerCase();
    const from = filters.from ? new Date(filters.from) : null;
    const to = filters.to ? new Date(filters.to) : null;
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(filters.to))) to.setUTCHours(23, 59, 59, 999);
    const matchesDate = iso => {
      if (!iso) return true;
      const d = new Date(iso);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    };
    const matchesQ = o => {
      if (!q) return true;
      return [o.appOrderId, o.providerOrderId, o.paymentId, o.receipt, o.customer.name, o.customer.email, o.customer.company, o.customer.mobile]
        .concat(o.transactions.map(t => t.paymentId)).some(v => String(v || "").toLowerCase().includes(q));
    };
    const statusOk = o => {
      if (!status) return true;
      if (status === "pending") return ["created", "attempted", "cancelled"].includes(o.status);
      if (status === "paid") return o.status === "paid";
      if (status === "partially_refunded") return o.status === "partially_refunded";
      if (status === "refunded") return o.status === "refunded";
      if (status === "failed") return o.transactions.some(t => t.status === "failed") && o.capturedPaise === 0;
      if (status === "duplicate") return o.transactions.some(t => t.duplicateOfPaid);
      return true;
    };
    const orders = allOrders.filter(o => matchesQ(o) && statusOk(o) && matchesDate(o.createdAt));
    const appIds = new Set(orders.map(o => o.appOrderId));
    const providerIds = new Set(orders.map(o => o.providerOrderId));
    const transactions = allTx.filter(t => providerIds.has(t.providerOrderId));
    const refunds = allRefunds.filter(r => providerIds.has(r.providerOrderId));

    // Customer-wise history across all orders (unfiltered by date).
    const byCustomer = new Map();
    allOrders.forEach(o => {
      const key = (o.customer.email || o.customer.mobile || o.customer.name || "unknown").toLowerCase();
      if (!byCustomer.has(key)) byCustomer.set(key, {
        email: o.customer.email, name: o.customer.name, company: o.customer.company, mobile: o.customer.mobile,
        ordersCount: 0, paidOrders: 0, pendingOrders: 0, failedAttempts: 0, refundedPaise: 0, capturedPaise: 0, lastPaymentAt: null
      });
      const c = byCustomer.get(key);
      c.ordersCount += 1;
      c.capturedPaise += o.capturedPaise;
      c.refundedPaise += o.refundedPaise;
      c.failedAttempts += o.transactions.filter(t => t.status === "failed").length;
      if (o.capturedPaise > 0) c.paidOrders += 1; else c.pendingOrders += 1;
      const stamp = o.paidAt || o.createdAt;
      if (!c.lastPaymentAt || stamp > c.lastPaymentAt) c.lastPaymentAt = stamp;
    });
    const customers = Array.from(byCustomer.values()).map(c => ({ ...c, netPaise: Math.max(0, c.capturedPaise - c.refundedPaise) })).sort((a, b) => b.capturedPaise - a.capturedPaise);

    return { ok: true, stats, orders, transactions, refunds, customers, webhooks, webhookConfigured: !!this.config.webhookSecret, filters: { q, status, from: filters.from || "", to: filters.to || "" }, generatedAt: nowIso() };
  }

  buildExport(filters) {
    const data = this.getAdminData(filters);
    const rupees = paise => Math.round(Number(paise) || 0) / 100;
    const modeLabel = o => o.mode === "mock" ? "Mock (test only)" : (o.environment === "live" ? "Razorpay Live" : "Razorpay Test");

    const summaryRows = [
      ["Report generated", istDateTime(new Date().toISOString())],
      ["Payment environment", data.stats.environment === "mock" ? "Mock (local tests only)" : data.stats.environment === "live" ? "Razorpay Live" : data.stats.environment === "test" ? "Razorpay Test" : "Not configured"],
      ["Gross amount collected (INR)", rupees(data.stats.grossCollectedPaise)],
      ["Refunds processed (INR)", rupees(data.stats.refundedPaise)],
      ["Refunds pending (INR)", rupees(data.stats.refundPendingPaise)],
      ["Net amount collected (INR)", rupees(data.stats.netCollectedPaise)],
      ["Advance payments collected (INR)", rupees(data.stats.advanceCollectedPaise)],
      ["Duplicate / mismatched payments (INR)", rupees(data.stats.duplicatePaidPaise)],
      ["Successful transactions", data.stats.successfulCount],
      ["Failed transactions", data.stats.failedCount],
      ["Pending payment orders", data.stats.pendingCount],
      ["Pending payment amount (INR)", rupees(data.stats.pendingAmountPaise)],
      ["Total refunds", data.stats.refundCount],
      ["Refunds processed", data.stats.refundProcessedCount],
      ["Refunds pending", data.stats.refundPendingCount],
      ["Refunds failed", data.stats.refundFailedCount],
      ["Total payment orders", data.stats.orderCount],
      ["Paid payment orders", data.stats.paidOrderCount],
      ["Filter - search", data.filters.q || "(none)"],
      ["Filter - status", data.filters.status || "(all)"],
      ["Filter - from", data.filters.from || "(start)"],
      ["Filter - to", data.filters.to || "(end)"]
    ];

    const paymentRows = data.orders.map(o => [
      o.appOrderId, o.providerOrderId, o.receipt, o.paymentId || "", o.paymentStatus, o.status, o.paymentKind, modeLabel(o),
      o.customer.name, o.customer.company, o.customer.email, o.customer.mobile,
      rupees(o.orderTotalPaise), rupees(o.amountPaise), rupees(o.capturedPaise), rupees(o.refundedPaise), rupees(o.refundPendingPaise), rupees(o.paidPaise), rupees(o.duePaise),
      o.method || "", (o.transactions.map(t => t.paymentId + " (" + t.status + ")").join("; ")),
      (o.transactions.find(t => t.errorDescription) || {}).errorDescription || "",
      istDateTime(o.createdAt), istDateTime(o.paidAt)
    ]);

    const txnRows = data.transactions.map(t => [
      t.paymentId, t.providerOrderId, t.appOrderId, t.status, t.method || "", rupees(t.amountPaise), t.currency,
      t.email || "", t.contact || "", t.signatureVerified ? "Yes" : "No", t.duplicateOfPaid ? "Yes" : "No",
      t.errorCode || "", t.errorDescription || "", t.errorSource || "", t.errorStep || "", t.errorReason || "",
      istDateTime(t.createdAt), istDateTime(t.updatedAt)
    ]);

    const refundRows = data.refunds.map(r => [
      r.refundId, r.paymentId, r.appOrderId, r.status, rupees(r.amountPaise), r.reason || "",
      istDateTime(r.createdAt), istDateTime(r.updatedAt)
    ]);

    const customerRows = data.customers.map(c => [
      c.name, c.company, c.email, c.mobile, c.ordersCount, c.paidOrders, c.pendingOrders, c.failedAttempts,
      rupees(c.capturedPaise), rupees(c.refundedPaise), rupees(c.netPaise), istDateTime(c.lastPaymentAt)
    ]);

    return buildWorkbook([
      { name: "Summary", header: ["Metric", "Value"], rows: summaryRows, widths: [44, 34] },
      { name: "Payments", header: ["App Order ID", "Razorpay Order ID", "Receipt", "Payment Transaction ID", "Payment Status", "Gateway Status", "Payment Kind", "Mode", "Customer", "Company", "Email", "Mobile", "Order Total (INR)", "Amount Due Now (INR)", "Captured (INR)", "Refunded (INR)", "Refund Pending (INR)", "Net Paid (INR)", "Still Due (INR)", "Method", "All Transaction IDs", "Last Error", "Created At", "Paid At"], rows: paymentRows, widths: [16, 22, 22, 24, 15, 18, 12, 16, 20, 24, 26, 16, 14, 14, 14, 14, 14, 14, 14, 12, 34, 30, 22, 22] },
      { name: "Transactions", header: ["Payment Transaction ID", "Razorpay Order ID", "App Order ID", "Status", "Method", "Amount (INR)", "Currency", "Email", "Contact", "Signature Verified", "Duplicate / Mismatch", "Error Code", "Error Description", "Error Source", "Error Step", "Error Reason", "Created At", "Updated At"], rows: txnRows, widths: [24, 22, 16, 17, 12, 14, 9, 26, 16, 12, 12, 18, 34, 14, 16, 18, 22, 22] },
      { name: "Refunds", header: ["Refund ID", "Payment Transaction ID", "App Order ID", "Refund Status", "Amount (INR)", "Reason", "Created At", "Updated At"], rows: refundRows, widths: [24, 24, 16, 14, 14, 34, 22, 22] },
      { name: "Customer History", header: ["Customer", "Company", "Email", "Mobile", "Payment Orders", "Paid Orders", "Pending Orders", "Failed Attempts", "Captured (INR)", "Refunded (INR)", "Net Paid (INR)", "Last Activity"], rows: customerRows, widths: [20, 24, 26, 16, 14, 12, 14, 14, 14, 14, 14, 22] }
    ], { date: new Date() });
  }

  /* ---------------- admin auth helpers ---------------- */
  getAdminDataFiltersFromQuery(urlObj) {
    const get = k => urlObj.searchParams.get(k) || "";
    return { q: get("q"), status: get("status"), from: get("from"), to: get("to") };
  }
}

module.exports = { PaymentService, PaymentError, normalizeCreateInput, normalizeItems, toPaise, istDateTime, ORDER_ID_RE };
