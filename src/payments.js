/* Razorpay Standard Checkout integration + payment admin API helpers.
   The browser never sees the Razorpay key secret. Orders become "Paid" only after the
   backend verifies the HMAC signature, fetches the payment, and confirms it is captured. */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const esc = JA.escape;
  const TOKEN_KEY = "ja_pay_admin_token";
  const TOKEN_EXP_KEY = "ja_pay_admin_exp";
  const activeOrders = new Set();

  class PayError extends Error {
    constructor(code, message, status, data) {
      super(message || "Payment request failed.");
      this.name = "PayError";
      this.code = code || "PAYMENT_ERROR";
      this.status = status || 0;
      this.data = data || null;
    }
  }

  function apiBase() {
    const meta = typeof document !== "undefined" ? document.querySelector('meta[name="ja-payments-api"]') : null;
    const fromMeta = meta && meta.content ? meta.content.trim() : "";
    const fromGlobal = typeof window.JA_PAYMENTS_API_BASE === "string" ? window.JA_PAYMENTS_API_BASE.trim() : "";
    return (fromGlobal || fromMeta || "").replace(/\/+$/, "");
  }
  function apiUrl(path) { return apiBase() + path; }

  async function request(path, opts) {
    opts = opts || {};
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), opts.timeoutMs || 20000) : null;
    const headers = { Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.token) headers.Authorization = "Bearer " + opts.token;
    let res;
    try {
      res = await fetch(apiUrl(path), {
        method: opts.method || "GET",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller ? controller.signal : undefined,
        cache: "no-store"
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      throw new PayError("NETWORK", "The payment server is not reachable. Check your connection or try again in a moment.");
    }
    if (timer) clearTimeout(timer);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const e = (data && data.error) || {};
      throw new PayError(e.code || ("HTTP_" + res.status), e.message || ("Payment request failed (" + res.status + ")."), res.status, data);
    }
    return data;
  }

  function money(paise) { return JA.money(Math.round(Number(paise || 0)) / 100); }
  function methodLabel(m) {
    const k = String(m || "").toLowerCase();
    if (k === "card") return "Card";
    if (k === "upi") return "UPI";
    if (k === "netbanking") return "Net Banking";
    if (k === "wallet") return "Wallet";
    if (k === "emi") return "EMI";
    if (k === "paylater") return "Pay Later";
    if (k === "mock") return "Mock (test)";
    return m ? String(m) : "";
  }

  /* ---------------- Razorpay Checkout script loader ---------------- */
  let checkoutPromise = null;
  function loadCheckout(src) {
    if (typeof window.Razorpay === "function") return Promise.resolve(window.Razorpay);
    if (checkoutPromise) return checkoutPromise;
    checkoutPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src || "https://checkout.razorpay.com/v1/checkout.js";
      s.async = true;
      s.setAttribute("data-ja-razorpay", "1");
      s.onload = () => {
        if (typeof window.Razorpay === "function") resolve(window.Razorpay);
        else { checkoutPromise = null; reject(new PayError("CHECKOUT_SCRIPT", "Razorpay Checkout loaded but is unavailable. Please retry.")); }
      };
      s.onerror = () => { checkoutPromise = null; s.remove(); reject(new PayError("CHECKOUT_SCRIPT", "Could not load Razorpay Checkout. Check your internet connection and retry.")); };
      document.head.appendChild(s);
    });
    return checkoutPromise;
  }
  function unloadCheckout() {
    // Used by automated tests to exercise the real load path repeatedly.
    checkoutPromise = null;
    if (window.Razorpay && window.Razorpay.__jaTestStub) { try { delete window.Razorpay; } catch (e) { window.Razorpay = undefined; } }
    document.querySelectorAll('script[data-ja-razorpay="1"]').forEach(el => el.remove());
  }

  /* ---------------- order payload ---------------- */
  function buildOrderPayload(order) {
    const st = (JA.state && JA.state.settings) || {};
    const subtotal = Number(order.subtotal) || 0;
    const orderTax = Number(order.tax) || 0;
    const taxRate = subtotal > 0 ? Math.round((orderTax * 100 / subtotal) * 10000) / 10000 : 0;
    const total = Number(order.total) || 0;
    // Use the advance decision stored on the order so later settings changes do not alter what was agreed at checkout.
    const unpaidAdvance = !!order.advanceApplies && order.paymentStatus === "Pending" && total > 0 && Number(order.dueNow) > 0 && Number(order.dueNow) < total;
    const advance = unpaidAdvance
      ? { enabled: true, percent: Math.round((Number(order.dueNow) * 100 / total) * 10000) / 10000, threshold: 0 }
      : { enabled: false, percent: 0, threshold: 0 };
    return {
      appOrderId: order.id,
      customer: {
        name: order.contact || "", email: order.email || "", mobile: order.mobile || "", company: order.company || ""
      },
      items: (order.items || []).map(it => ({
        productId: it.productId, name: it.name, code: it.code, colour: it.colour,
        sizes: it.sizes || {}, unitPrice: Number(it.unitPrice) || 0, mode: it.mode || "order"
      })),
      pricing: {
        taxRate: Math.min(50, Math.max(0, taxRate)),
        shipping: Number(order.shipping) || 0,
        advance
      },
      expectedTotal: Number(order.total) || 0
    };
  }

  function applyServerPayment(order, res) {
    if (!order || !res) return;
    const totalPaise = Number(res.orderTotalPaise) || Math.round((Number(order.total) || 0) * 100);
    const paidPaise = Number(res.paidPaise != null ? res.paidPaise : res.capturedPaise) || 0;
    const refundedPaise = Number(res.refundedPaise) || 0;
    const duePaise = Number(res.duePaise != null ? res.duePaise : Math.max(0, totalPaise - paidPaise)) || 0;
    const hadPaid = Number(order.amountPaid) || 0;
    order.paymentStatus = res.paymentStatus;
    order.amountPaid = Math.round(paidPaise) / 100;
    order.amountRefunded = Math.round(refundedPaise) / 100;
    order.dueNow = Math.round(duePaise) / 100;
    const pid = res.paymentId || (Array.isArray(res.paymentIds) && res.paymentIds[res.paymentIds.length - 1]) || null;
    if (pid) order.paymentId = pid;
    if (res.method) order.paymentMethod = methodLabel(res.method);
    order.paymentVerifiedAt = order.paymentVerifiedAt || JA.today();
    order.paymentGateway = order.paymentEnvironment === "mock" || res.environment === "mock" ? "Mock (local test)" : "Razorpay";
    if (order.paymentStatus === "Paid") order.advanceApplies = false;
    else if (order.paymentStatus === "Partially Paid") order.advanceApplies = true;
    if (["Awaiting Payment", "Order Received"].includes(order.status)) order.status = "Confirmed";

    const key = [order.paymentStatus, pid || "", paidPaise, refundedPaise].join("|");
    if (order.lastPaymentTimelineKey !== key && (paidPaise > hadPaid * 100 || order.lastPaymentTimelineKey === undefined || refundedPaise > 0)) {
      const first = order.lastPaymentTimelineKey === undefined;
      order.lastPaymentTimelineKey = key;
      order.timeline = order.timeline || [];
      if (order.paymentStatus === "Partially Paid") {
        order.timeline.push({ at: JA.today(), text: "Advance payment verified · " + money(paidPaise) + " of " + money(totalPaise) + " · " + (order.paymentMethod || "Razorpay") + (pid ? " · " + pid : "") });
      } else if (order.paymentStatus === "Paid") {
        order.timeline.push({ at: JA.today(), text: (first && hadPaid > 0 ? "Balance payment verified" : "Payment verified") + " · " + money(paidPaise) + " · " + (order.paymentMethod || "Razorpay") + (pid ? " · " + pid : "") });
      }
      if (refundedPaise > 0) {
        order.timeline.push({ at: JA.today(), text: "Refund processed · " + money(refundedPaise) });
      }
    }
  }

  /* ---------------- customer checkout modal ---------------- */
  function startPayment(order, done) {
    if (!order) return;
    if (activeOrders.has(order.id)) { JA.toast("A payment is already in progress for this order."); return; }
    activeOrders.add(order.id);
    let finished = false;
    const finish = (rerender) => {
      if (finished) return;
      finished = true;
      activeOrders.delete(order.id);
      JA.closeModal();
      if (done) done();
      else if (rerender !== false) JA.render();
    };

    JA.openModal("Secure payment · Razorpay", `<div id="pay-stage"></div>`, {
      onClose() { activeOrders.delete(order.id); }
    });
    const stage = document.getElementById("pay-stage");
    if (!stage) { activeOrders.delete(order.id); return; }
    const alive = () => stage.isConnected && !finished;
    const duePaiseNow = () => Math.max(0, Math.round(((Number(order.total) || 0) - (Number(order.amountPaid) || 0)) * 100));
    let lastConfig = null;

    function shell(inner, extraClass) {
      if (!alive()) return;
      stage.innerHTML = `<div class="pay-stage ${extraClass || ""}">${inner}</div>`;
    }

    function renderMessage(title, message, opts) {
      opts = opts || {};
      if (!alive()) return;
      const amountLine = opts.amount ? `<div class="pay-amount"><span>Amount due now</span><strong>${money(opts.amount)}</strong></div>` : "";
      const spinner = opts.busy ? `<div class="pay-wait" aria-hidden="true"><span></span><span></span><span></span></div>` : "";
      const buttons = [];
      if (opts.retry) buttons.push(`<button type="button" class="btn btn-block" data-pay-retry>${esc(opts.retryLabel || "Retry payment")}</button>`);
      if (opts.check) buttons.push(`<button type="button" class="btn btn-ghost btn-block" data-pay-check>Check payment status</button>`);
      if (opts.close) buttons.push(`<button type="button" class="btn btn-ghost btn-block" data-pay-close>Close</button>`);
      shell(`
        <div class="pay-brandline"><span class="pay-dot ${opts.tone || ""}"></span><span>${esc(title)}</span></div>
        ${amountLine}
        ${spinner}
        <p class="small muted pay-msg">${esc(message)}</p>
        <div class="stack pay-actions">${buttons.join("")}</div>
        <div class="hint">Order ${esc(order.id)} · payments are verified on the server before your order is confirmed.</div>`);
      const retry = stage.querySelector("[data-pay-retry]"); if (retry) retry.addEventListener("click", () => begin());
      const check = stage.querySelector("[data-pay-check]"); if (check) check.addEventListener("click", () => syncAndShow());
      const close = stage.querySelector("[data-pay-close]"); if (close) close.addEventListener("click", () => finish(false));
    }

    async function syncAndShow() {
      renderMessage("Checking payment status", "Looking up the latest verified status for this order…", { busy: true, amount: duePaiseNow() });
      try {
        const res = await syncOrder(order);
        if (!alive()) return;
        if (res && res.ok && (res.paymentStatus === "Paid" || res.paymentStatus === "Partially Paid")) return complete(res);
        renderMessage("No completed payment found yet", "No captured payment is recorded for this order yet. If you completed payment, wait a moment and check again. Otherwise retry payment.", { retry: true, check: true, amount: duePaiseNow() });
      } catch (err) {
        if (!alive()) return;
        renderMessage("Could not check status", err.message || "Please try again.", { retry: true, check: true, amount: duePaiseNow() });
      }
    }

    function complete(res) {
      if (!alive()) return;
      applyServerPayment(order, res);
      try { JA.save(); } catch (e) { /* storage full is surfaced by JA.save toast */ }
      const partial = order.paymentStatus === "Partially Paid";
      stage.innerHTML = `
        <div class="pay-stage">
          <div class="pay-brandline"><span class="pay-dot ok"></span><span>${partial ? "Advance payment verified" : "Payment verified"}</span></div>
          <div class="pay-amount"><span>${partial ? "Advance received" : "Amount paid"}</span><strong>${money(Number(order.amountPaid) * 100)}</strong></div>
          <p class="small muted pay-msg">${partial ? `Balance of ${money(Number(order.dueNow) * 100)} is due before dispatch. You can pay it from this order later.` : "Your order is confirmed. A payment reference is stored with the order."}</p>
          ${order.paymentId ? `<div class="pay-ref"><span>Payment ID</span><code>${esc(order.paymentId)}</code></div>` : ""}
          <button type="button" class="btn btn-block" data-pay-done>View order</button>
        </div>`;
      const btn = stage.querySelector("[data-pay-done]");
      if (btn) btn.addEventListener("click", () => finish(true));
      JA.toast(partial ? "Advance received. Balance due before dispatch." : "Payment successful. Order confirmed.");
    }

    async function loadConfig() {
      try { return await request("/api/payments/config", { timeoutMs: 8000 }); }
      catch (err) {
        renderMessage("Payment server unavailable", "We could not reach the secure payment server, so no payment has been started. Your order is saved as Awaiting Payment. " + (err.message || ""), { retry: true, retryLabel: "Try again" });
        return null;
      }
    }

    async function begin() {
      renderMessage("Connecting to payment gateway", "Checking secure payment configuration…", { busy: true, amount: duePaiseNow() });
      const cfg = await loadConfig();
      if (!cfg || !alive()) return;
      lastConfig = cfg;
      if (!cfg.configured) {
        renderMessage("Online payment is not configured yet", "The payment server does not have Razorpay keys configured, so no payment can be collected right now. Your order is saved as Awaiting Payment. Please contact us or retry once online payment is enabled.", { retry: true, close: true, amount: duePaiseNow() });
        return;
      }
      if (cfg.mock) return renderMock(cfg);
      return startRazorpay(cfg);
    }

    async function createPaymentOrder() {
      const po = await request("/api/payments/orders", { method: "POST", body: buildOrderPayload(order) });
      if (po.lookupKey) {
        order.paymentLookupKey = po.lookupKey;
        order.paymentProviderOrderId = po.providerOrderId;
        order.paymentEnvironment = po.mode === "mock" ? "mock" : (lastConfig && lastConfig.environment) || "test";
        order.paymentGateway = po.mode === "mock" ? "Mock (local test)" : "Razorpay";
        try { JA.save(); } catch (e) { /* surfaced by JA.save */ }
      }
      return po;
    }

    async function startRazorpay(cfg) {
      renderMessage("Preparing secure checkout", "Loading Razorpay Secure Checkout…", { busy: true, amount: duePaiseNow() });
      try { await loadCheckout(cfg.checkoutJs); }
      catch (err) { renderMessage("Checkout could not load", err.message || "Razorpay Checkout failed to load. Check your internet connection and retry.", { retry: true, amount: duePaiseNow() }); return; }
      let po;
      try { po = await createPaymentOrder(); }
      catch (err) {
        if (err.code === "ALREADY_PAID") return syncAndShow();
        return renderMessage("Could not start payment", err.message || "Please try again.", { retry: true, amount: duePaiseNow() });
      }
      if (!alive()) return;
      const keyId = po.keyId || cfg.keyId;
      if (!keyId || typeof window.Razorpay !== "function") {
        renderMessage("Payment gateway unavailable", "Razorpay Checkout is not ready right now. No money has been collected — please retry.", { retry: true, amount: po.amount });
        return;
      }
      let handlerStarted = false;
      let rzp;
      try {
        rzp = new window.Razorpay({
          key: keyId,
          amount: po.amount,
          currency: po.currency || "INR",
          name: (cfg.brand && cfg.brand.name) || "JOHN AXEN",
          description: po.description || ("Order " + order.id),
          order_id: po.providerOrderId,
          prefill: {
            name: (po.customer && po.customer.name) || order.contact || "",
            email: (po.customer && po.customer.email) || order.email || "",
            contact: (po.customer && po.customer.mobile) || order.mobile || ""
          },
          notes: { appOrderId: order.id },
          theme: { color: (cfg.brand && cfg.brand.color) || "#0b0b0d" },
          handler: function (resp) {
            handlerStarted = true;
            verifyPayment(po, resp || {});
          },
          modal: {
            ondismiss: function () {
              if (handlerStarted || !alive()) return;
              renderMessage("Checkout closed", "The Razorpay window was closed before payment was completed. No money has been deducted. If your bank account shows a debit, tap “Check payment status” — otherwise retry payment.", { retry: true, check: true, close: true, amount: duePaiseNow() });
            }
          }
        });
      } catch (err) {
        renderMessage("Payment gateway error", (err && err.message) || "Razorpay Checkout could not be opened. Please retry.", { retry: true, amount: po.amount });
        return;
      }
      if (rzp && typeof rzp.on === "function") {
        rzp.on("payment.failed", function (resp) {
          const e = (resp && resp.error) || {};
          const paymentId = e.metadata && e.metadata.payment_id;
          // Best-effort server-side logging; the Razorpay webhook is the source of truth for failures.
          request("/api/payments/failed", { method: "POST", body: { providerOrderId: po.providerOrderId, paymentId, code: e.code, description: e.description, source: e.source, step: e.step, reason: e.reason } }).catch(() => {});
        });
      }
      renderMessage("Complete payment in Razorpay", "A secure Razorpay checkout window has opened. Choose UPI, Credit Card, Debit Card, Net Banking or another available method. Your order is confirmed automatically after the server verifies the captured payment.", { busy: true, amount: po.amount });
      try { rzp.open(); }
      catch (err) { renderMessage("Payment gateway error", (err && err.message) || "Razorpay Checkout could not be opened. Please retry.", { retry: true, amount: po.amount }); }
    }

    async function verifyPayment(po, resp) {
      renderMessage("Verifying payment", "Confirming the payment with our server. Please do not close this window…", { busy: true, amount: duePaiseNow() });
      const body = {
        appOrderId: order.id,
        razorpay_order_id: resp.razorpay_order_id || po.providerOrderId,
        razorpay_payment_id: resp.razorpay_payment_id,
        razorpay_signature: resp.razorpay_signature
      };
      if (!body.razorpay_payment_id || !body.razorpay_signature) {
        renderMessage("Payment not verified", "Razorpay did not return complete payment details. If money was deducted, use “Check payment status”; otherwise retry payment.", { retry: true, check: true, amount: duePaiseNow() });
        return;
      }
      try {
        const res = await request("/api/payments/verify", { method: "POST", body, timeoutMs: 30000 });
        if (!alive()) return;
        if (res && res.verified) return complete(res);
        renderMessage("Payment not verified", "The server could not verify this payment yet. If money was deducted, tap “Check payment status” in a few seconds.", { retry: true, check: true, amount: duePaiseNow() });
      } catch (err) {
        if (!alive()) return;
        if (err.code === "NETWORK" || err.code === "PAYMENT_NOT_CAPTURED") {
          renderMessage("Confirmation pending", "The payment server has not confirmed your payment yet. If money was deducted, wait a few seconds and tap “Check payment status” — the order will confirm automatically once the payment is captured.", { retry: true, check: true, amount: duePaiseNow() });
        } else if (err.code === "SIGNATURE_INVALID") {
          renderMessage("Payment could not be verified", "The payment signature did not match, so this order has NOT been marked paid. No confirmed payment was recorded. If money was deducted, contact us with your order ID before retrying.", { retry: true, check: true, close: true, amount: duePaiseNow() });
        } else if (err.code === "PAYMENT_FAILED") {
          renderMessage("Payment failed", (err.message || "The payment failed at Razorpay.") + " No money was captured. You can retry with another method.", { retry: true, amount: duePaiseNow() });
        } else {
          renderMessage("Payment not verified", (err.message || "The payment could not be verified.") + " If money was deducted, tap “Check payment status”.", { retry: true, check: true, amount: duePaiseNow() });
        }
      }
    }

    function renderMock(cfg) {
      const amount = duePaiseNow();
      shell(`
        <div class="pay-brandline"><span class="pay-dot warn"></span><span>Mock payment mode (local testing)</span></div>
        <div class="pay-amount"><span>Amount due now</span><strong>${money(amount)}</strong></div>
        <p class="small muted pay-msg">The server is running with <code>PAYMENTS_MODE=mock</code>. No real money moves. Use these controls to test successful, failed and cancelled payments end-to-end through the same payment records as live mode.</p>
        <div class="stack pay-actions">
          <button type="button" class="btn btn-block" data-mock="success">Simulate successful payment</button>
          <button type="button" class="btn btn-ghost btn-block" data-mock="fail">Simulate failed payment</button>
          <button type="button" class="btn btn-ghost btn-block" data-mock="cancel">Simulate cancelled checkout</button>
        </div>
        <div class="hint">Order ${esc(order.id)} · mock mode must never be used for real customers.</div>`);
      stage.querySelectorAll("[data-mock]").forEach(btn => btn.addEventListener("click", async () => {
        const outcome = btn.dataset.mock;
        stage.querySelectorAll("[data-mock]").forEach(b => { b.disabled = true; });
        renderMessage("Processing mock payment", "Recording the simulated " + outcome + " result on the server…", { busy: true, amount: duePaiseNow() });
        let po;
        try { po = await createPaymentOrder(); }
        catch (err) {
          if (err.code === "ALREADY_PAID") return syncAndShow();
          return renderMessage("Could not start payment", err.message || "Please try again.", { retry: true, amount: duePaiseNow() });
        }
        if (!alive()) return;
        try {
          const res = await request("/api/payments/mock/complete", { method: "POST", body: { providerOrderId: po.providerOrderId, outcome } });
          if (!alive()) return;
          complete(res);
        } catch (err) {
          if (!alive()) return;
          if (err.code === "PAYMENT_CANCELLED") {
            renderMessage("Checkout cancelled", "The checkout was closed before payment (simulated). No money was deducted. The failed/cancelled attempt is recorded for the admin report.", { retry: true, amount: duePaiseNow() });
          } else if (err.code === "PAYMENT_FAILED") {
            renderMessage("Payment failed", "The payment was declined (simulated). No money was captured. The failed attempt is recorded for the admin report.", { retry: true, amount: duePaiseNow() });
          } else {
            renderMessage("Mock payment error", err.message || "Please try again.", { retry: true, amount: duePaiseNow() });
          }
        }
      }));
    }

    begin();
  }

  /* ---------------- order status sync ---------------- */
  async function syncOrder(order) {
    if (!order || !order.paymentLookupKey) return { ok: false, skipped: true };
    const res = await request("/api/payments/status", { method: "POST", body: { appOrderId: order.id, lookupKey: order.paymentLookupKey }, timeoutMs: 10000 });
    if (!res || !res.ok) return res;
    const before = [order.paymentStatus, Number(order.amountPaid) || 0, Number(order.amountRefunded) || 0, order.paymentId || ""].join("|");
    if (res.paymentStatus === "Paid" || res.paymentStatus === "Partially Paid" || Number(res.refundedPaise) > 0) {
      const prevRefund = Number(order.amountRefunded) || 0;
      applyServerPayment(order, res);
      if (order.paymentStatus === "Paid" || order.paymentStatus === "Partially Paid") {
        const latest = (res.paymentIds && res.paymentIds[res.paymentIds.length - 1]) || order.paymentId;
        if (latest) order.paymentId = latest;
      }
      try { JA.save(); } catch (e) { /* surfaced by JA.save */ }
      const after = [order.paymentStatus, Number(order.amountPaid) || 0, Number(order.amountRefunded) || 0, order.paymentId || ""].join("|");
      return { ...res, changed: before !== after, refundChanged: (Number(order.amountRefunded) || 0) !== prevRefund };
    }
    return { ...res, changed: false };
  }

  async function cancelOrder(appOrderId) {
    try { await request("/api/payments/cancel", { method: "POST", body: { appOrderId }, timeoutMs: 6000 }); return { ok: true }; }
    catch (e) { return { ok: false }; }
  }

  /* ---------------- admin console API ---------------- */
  function adminToken() {
    try {
      const token = sessionStorage.getItem(TOKEN_KEY);
      const exp = Number(sessionStorage.getItem(TOKEN_EXP_KEY) || 0);
      if (!token) return null;
      if (exp && exp <= Date.now()) { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_EXP_KEY); return null; }
      return token;
    } catch (e) { return null; }
  }
  async function adminLogin(password) {
    const res = await request("/api/admin/login", { method: "POST", body: { password } });
    if (res && res.token) {
      try {
        sessionStorage.setItem(TOKEN_KEY, res.token);
        sessionStorage.setItem(TOKEN_EXP_KEY, String(res.expiresAt ? new Date(res.expiresAt).getTime() : Date.now() + 12 * 3600 * 1000));
      } catch (e) { /* storage unavailable: token stays in memory for this call only */ }
    }
    return res;
  }
  function adminLogout() {
    try { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_EXP_KEY); } catch (e) { /* ignore */ }
  }
  async function adminRequest(path, opts) {
    opts = opts || {};
    const token = adminToken();
    try {
      return await request(path, { ...opts, token });
    } catch (err) {
      if (err.status === 401 && err.code === "ADMIN_AUTH_REQUIRED") adminLogout();
      throw err;
    }
  }
  async function adminExport(query) {
    const token = adminToken();
    const res = await fetch(apiUrl("/api/admin/payments/export" + (query ? "?" + query : "")), { headers: { Authorization: "Bearer " + (token || "") }, cache: "no-store" });
    if (!res.ok) {
      let code = "EXPORT_FAILED", message = "Could not export the payment report.";
      try { const j = await res.json(); if (j && j.error) { code = j.error.code || code; message = j.error.message || message; } } catch (e) { /* ignore */ }
      if (res.status === 401) adminLogout();
      throw new PayError(code, message, res.status);
    }
    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition") || "";
    const m = /filename="?([^";]+)"?/i.exec(cd);
    return { blob, filename: m ? m[1] : "John-Axen-Payment-Report.xlsx" };
  }

  JA.payments = {
    apiBase, apiUrl, request, PayError, money, methodLabel, loadCheckout, unloadCheckout,
    buildOrderPayload, applyServerPayment, startPayment, syncOrder, cancelOrder,
    adminToken, adminLogin, adminLogout, adminRequest, adminExport,
    isConfigured: async () => (await request("/api/payments/config", { timeoutMs: 6000 }))
  };

  /* shop.js's retry buttons and checkout call JA.startPayment — route it to the secure flow. */
  JA.startPayment = function (order, done) { return startPayment(order, done); };
})();
