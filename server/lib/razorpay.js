/* Razorpay REST client + signature helpers (no external dependencies). */
"use strict";
const crypto = require("node:crypto");

class RazorpayError extends Error {
  constructor(message, { status = 0, code = "RAZORPAY_ERROR", description, field, reason } = {}) {
    super(message || description || "Razorpay request failed");
    this.name = "RazorpayError";
    this.status = status;
    this.code = code;
    this.description = description || message;
    this.field = field || null;
    this.reason = reason || null;
  }
}

function hmacSha256Hex(data, secret) {
  return crypto.createHmac("sha256", String(secret)).update(String(data)).digest("hex");
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ""), "utf8");
  const y = Buffer.from(String(b || ""), "utf8");
  if (!x.length || x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (e) { return false; }
}

/* Standard Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
function verifyPaymentSignature({ orderId, paymentId, signature, keySecret }) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  return safeEqualHex(hmacSha256Hex(`${orderId}|${paymentId}`, keySecret), signature);
}

/* Webhook signature: HMAC_SHA256(raw request body, webhook secret). */
function verifyWebhookSignature(rawBody, signature, webhookSecret) {
  if (!rawBody || !signature || !webhookSecret) return false;
  return safeEqualHex(hmacSha256Hex(rawBody, webhookSecret), signature);
}

class RazorpayClient {
  constructor({ keyId, keySecret, apiBase = "https://api.razorpay.com/v1", timeoutMs = 15000 }) {
    this.keyId = keyId;
    this.keySecret = keySecret;
    this.apiBase = String(apiBase).replace(/\/+$/, "");
    this.timeoutMs = timeoutMs;
  }

  async request(method, apiPath, body, extraHeaders = {}) {
    if (!this.keyId || !this.keySecret) {
      throw new RazorpayError("Razorpay API keys are not configured on the server.", { code: "PAYMENT_NOT_CONFIGURED" });
    }
    const url = this.apiBase + apiPath;
    const headers = {
      Authorization: "Basic " + Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64"),
      Accept: "application/json",
      ...extraHeaders
    };
    const init = { method, headers, signal: AbortSignal.timeout(this.timeoutMs) };
    if (body !== undefined && body !== null) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, init);
    } catch (err) {
      throw new RazorpayError("Could not reach Razorpay. Please try again.", {
        code: err && err.name === "TimeoutError" ? "RAZORPAY_TIMEOUT" : "RAZORPAY_UNREACHABLE"
      });
    }
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new RazorpayError(e.description || `Razorpay request failed (${res.status})`, {
        status: res.status,
        code: e.code || `RAZORPAY_HTTP_${res.status}`,
        description: e.description,
        field: e.field,
        reason: e.reason
      });
    }
    return data;
  }

  createOrder({ amount, currency = "INR", receipt, notes }) {
    return this.request("POST", "/orders", { amount, currency, receipt, notes });
  }

  fetchPayment(paymentId) {
    return this.request("GET", `/payments/${encodeURIComponent(paymentId)}`);
  }

  capturePayment(paymentId, { amount, currency = "INR" }) {
    return this.request("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency });
  }

  fetchOrderPayments(providerOrderId) {
    return this.request("GET", `/orders/${encodeURIComponent(providerOrderId)}/payments`);
  }

  fetchPaymentRefunds(paymentId) {
    return this.request("GET", `/payments/${encodeURIComponent(paymentId)}/refunds`);
  }

  fetchRefund(paymentId, refundId) {
    return this.request("GET", `/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(refundId)}`);
  }

  createRefund(paymentId, { amount, notes, receipt, idempotencyKey }) {
    const body = { speed: "normal" };
    if (amount != null) body.amount = amount;
    if (notes && Object.keys(notes).length) body.notes = notes;
    if (receipt) body.receipt = receipt;
    const headers = {};
    if (idempotencyKey && /^[A-Za-z0-9_-]{10,}$/.test(idempotencyKey)) {
      headers["X-Refund-Idempotency"] = idempotencyKey;
    }
    return this.request("POST", `/payments/${encodeURIComponent(paymentId)}/refund`, body, headers);
  }
}

module.exports = {
  RazorpayClient,
  RazorpayError,
  hmacSha256Hex,
  safeEqualHex,
  verifyPaymentSignature,
  verifyWebhookSignature
};
