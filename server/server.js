/* JOHN AXEN Apparel — payment backend + static app server (zero npm dependencies).
   Requires Node.js 22.5+ (uses built-in node:sqlite) and Node 18+ global fetch. */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { loadEnvFile } = require("./lib/env");
const { openDb } = require("./lib/db");
const { RazorpayClient } = require("./lib/razorpay");
const { PaymentService, PaymentError } = require("./lib/payments");

const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "src");
const JSON_LIMIT = 256 * 1024;
const WEBHOOK_LIMIT = 1024 * 1024;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".pdf": "application/pdf",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

function buildConfig(env) {
  const paymentsMode = String(env.PAYMENTS_MODE || "razorpay").toLowerCase() === "mock" ? "mock" : "razorpay";
  const appEnv = String(env.APP_ENV || "development").toLowerCase();
  const keyId = String(env.RAZORPAY_KEY_ID || env.PAYMENT_KEY_ID || "").trim();
  const keySecret = String(env.RAZORPAY_KEY_SECRET || env.PAYMENT_KEY_SECRET || "").trim();
  let adminPassword = String(env.ADMIN_PASSWORD || env.ADMIN_API_KEY || "").trim();
  let adminPasswordGenerated = false;
  if (!adminPassword) {
    adminPassword = crypto.randomBytes(18).toString("hex");
    adminPasswordGenerated = true;
  }
  const sessionSecret = String(env.SESSION_SECRET || "").trim() || crypto.randomBytes(32).toString("hex");
  const dbPath = String(env.PAYMENT_DB_PATH || path.join(__dirname, "data", "payments.sqlite"));
  return {
    appEnv,
    port: Number(env.PORT || 8787),
    host: String(env.HOST || "127.0.0.1"),
    paymentsMode,
    keyId,
    keySecret,
    webhookSecret: String(env.RAZORPAY_WEBHOOK_SECRET || "").trim(),
    apiBase: String(env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1"),
    currency: String(env.PAYMENT_CURRENCY || "INR").toUpperCase(),
    dbPath: dbPath === ":memory:" ? dbPath : path.resolve(ROOT_DIR, dbPath),
    adminPassword,
    adminPasswordGenerated,
    adminPasswordFromEnv: !!String(env.ADMIN_PASSWORD || env.ADMIN_API_KEY || "").trim(),
    sessionSecret,
    sessionSecretFromEnv: !!String(env.SESSION_SECRET || "").trim(),
    allowedOrigins: String(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean),
    publicAppUrl: String(env.PUBLIC_APP_URL || "").trim(),
    trustProxy: String(env.TRUST_PROXY || "") === "1",
    serveStatic: String(env.SERVE_STATIC || "1") !== "0",
    publicDir: env.PUBLIC_DIR ? path.resolve(ROOT_DIR, env.PUBLIC_DIR) : PUBLIC_DIR
  };
}

function loadEnvFiles(env, logger) {
  const files = [path.join(ROOT_DIR, "server", ".env"), path.join(ROOT_DIR, ".env")];
  files.forEach(f => {
    try { if (loadEnvFile(f, env) && logger) logger.log(`Loaded environment file: ${path.relative(ROOT_DIR, f)}`); } catch (e) { /* ignore unreadable env file */ }
  });
}

/* ---------------- helpers ---------------- */
function b64url(buf) { return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function signToken(secret, ttlMs) {
  const payload = b64url(JSON.stringify({ sub: "payments-admin", iat: Date.now(), exp: Date.now() + ttlMs, n: crypto.randomBytes(6).toString("hex") }));
  const sig = b64url(crypto.createHmac("sha256", secret).update(payload).digest());
  return `${payload}.${sig}`;
}
function verifyToken(secret, token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = b64url(crypto.createHmac("sha256", secret).update(parts[0]).digest());
  const a = Buffer.from(parts[1]); const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (!payload || payload.sub !== "payments-admin" || !(payload.exp > Date.now())) return null;
    return payload;
  } catch (e) { return null; }
}
function safeEqualText(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
function sendJson(res, status, obj, extraHeaders) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(extraHeaders || {})
  });
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on("data", chunk => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        reject(new PaymentError("Request body is too large.", "PAYLOAD_TOO_LARGE", 413));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on("error", err => { if (!done) { done = true; reject(err); } });
  });
}
async function readJson(req, limit) {
  const buf = await readBody(req, limit || JSON_LIMIT);
  if (!buf.length) return {};
  try {
    const parsed = JSON.parse(buf.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not object");
    return parsed;
  } catch (e) {
    throw new PaymentError("Request body must be valid JSON.", "INVALID_JSON", 400);
  }
}

/* ---------------- app factory ---------------- */
function createApp(options) {
  options = options || {};
  const env = options.env || process.env;
  const logger = options.logger || console;
  loadEnvFiles(env, options.loadEnv === false ? null : logger);
  const config = buildConfig(env);

  if (config.paymentsMode === "mock" && config.appEnv === "production" && String(env.ALLOW_MOCK_PAYMENTS || "") !== "1") {
    throw new Error("Refusing to start: PAYMENTS_MODE=mock is not allowed when APP_ENV=production. Use Razorpay test/live keys or explicitly set ALLOW_MOCK_PAYMENTS=1 for a local demo.");
  }

  const db = openDb(config.dbPath);
  const client = new RazorpayClient({ keyId: config.keyId, keySecret: config.keySecret, apiBase: config.apiBase });
  const service = new PaymentService({ db, config, client, logger });
  const loginAttempts = new Map();

  function clientIp(req) {
    if (config.trustProxy) {
      const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (fwd) return fwd;
    }
    return (req.socket && req.socket.remoteAddress) || "unknown";
  }

  function corsHeaders(req) {
    const origin = req.headers.origin;
    if (!origin) return {};
    let sameHost = false;
    try { sameHost = new URL(origin).host === req.headers.host; } catch (e) { sameHost = false; }
    let publicOrigin = "";
    try { publicOrigin = config.publicAppUrl ? new URL(config.publicAppUrl).origin : ""; } catch (e) { publicOrigin = ""; }
    if (sameHost || origin === publicOrigin || config.allowedOrigins.includes(origin)) {
      return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin"
      };
    }
    return { "Vary": "Origin" };
  }

  function requireAdmin(req) {
    const auth = String(req.headers.authorization || "");
    const m = /^Bearer\s+(.+)$/i.exec(auth);
    const payload = m ? verifyToken(config.sessionSecret, m[1].trim()) : null;
    if (!payload) throw new PaymentError("Admin authentication required. Please connect the payment console with the admin password.", "ADMIN_AUTH_REQUIRED", 401);
    return payload;
  }

  async function handleApi(req, res, url) {
    const method = String(req.method || "GET").toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const cors = corsHeaders(req);
    const origin = req.headers.origin;
    if (method === "OPTIONS") {
      if (origin && !cors["Access-Control-Allow-Origin"]) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Origin not allowed"); return;
      }
      res.writeHead(204, cors); res.end(); return;
    }

    // ---- public: health/config ----
    if (pathname === "/api/health" && method === "GET") {
      return sendJson(res, 200, { ok: true, service: "john-axen-payments", time: new Date().toISOString(), payments: { mode: service.isMock() ? "mock" : "razorpay", environment: service.providerEnv(), configured: service.isConfigured() } }, cors);
    }
    if (pathname === "/api/payments/config" && method === "GET") {
      return sendJson(res, 200, service.getPublicConfig(), cors);
    }
    if (pathname === "/api/payments/orders" && method === "POST") {
      const body = await readJson(req);
      const out = await service.createOrder(body);
      return sendJson(res, 201, out, cors);
    }
    if (pathname === "/api/payments/verify" && method === "POST") {
      const body = await readJson(req);
      const out = await service.verifyPayment(body);
      return sendJson(res, 200, out, cors);
    }
    if (pathname === "/api/payments/failed" && method === "POST") {
      const body = await readJson(req);
      const out = await service.reportFailure(body);
      return sendJson(res, 200, out, cors);
    }
    if (pathname === "/api/payments/status" && method === "POST") {
      const body = await readJson(req);
      return sendJson(res, 200, service.getStatus(body), cors);
    }
    if (pathname === "/api/payments/cancel" && method === "POST") {
      const body = await readJson(req);
      return sendJson(res, 200, service.cancelOpenPayments(body), cors);
    }
    if (pathname === "/api/payments/mock/complete" && method === "POST") {
      const body = await readJson(req);
      return sendJson(res, 200, service.mockComplete(body), cors);
    }

    // ---- razorpay webhook (raw body signature) ----
    if (pathname === "/api/webhooks/razorpay" && method === "POST") {
      const raw = await readBody(req, WEBHOOK_LIMIT);
      const sig = req.headers["x-razorpay-signature"] || "";
      const eventId = req.headers["x-razorpay-event-id"] || "";
      try {
        const out = await service.handleWebhook(raw, sig, eventId);
        return sendJson(res, 200, out);
      } catch (err) {
        if (err instanceof PaymentError) return sendJson(res, err.httpStatus, { ok: false, error: { code: err.code, message: err.message } });
        throw err;
      }
    }
    if (pathname === "/api/webhooks/razorpay" && method === "GET") {
      return sendJson(res, 405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Use POST for Razorpay webhooks." } }, cors);
    }

    // ---- admin auth ----
    if (pathname === "/api/admin/login" && method === "POST") {
      const ip = clientIp(req);
      const rec = loginAttempts.get(ip);
      if (rec && rec.lockedUntil && rec.lockedUntil > Date.now()) {
        const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
        return sendJson(res, 429, { ok: false, error: { code: "TOO_MANY_ATTEMPTS", message: `Too many failed attempts. Try again in ${secs} seconds.` } }, cors);
      }
      const body = await readJson(req);
      const password = String(body.password || "");
      if (!password || !safeEqualText(password, config.adminPassword)) {
        const count = (rec ? rec.count : 0) + 1;
        loginAttempts.set(ip, { count, lockedUntil: count >= 8 ? Date.now() + 10 * 60 * 1000 : 0 });
        await new Promise(r => setTimeout(r, 250));
        return sendJson(res, 401, { ok: false, error: { code: "INVALID_CREDENTIALS", message: "Incorrect payment admin password." } }, cors);
      }
      loginAttempts.delete(ip);
      const token = signToken(config.sessionSecret, SESSION_TTL_MS);
      return sendJson(res, 200, { ok: true, token, expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(), environment: service.providerEnv(), mode: service.isMock() ? "mock" : "razorpay" }, cors);
    }
    if (pathname === "/api/admin/session" && method === "GET") {
      requireAdmin(req);
      return sendJson(res, 200, { ok: true, environment: service.providerEnv(), mode: service.isMock() ? "mock" : "razorpay", webhookConfigured: !!config.webhookSecret, stats: service.getAdminData({}).stats }, cors);
    }
    if (pathname === "/api/admin/payments" && method === "GET") {
      requireAdmin(req);
      const filters = service.getAdminDataFiltersFromQuery(url);
      return sendJson(res, 200, service.getAdminData(filters), cors);
    }
    if (pathname === "/api/admin/payments/export" && method === "GET") {
      requireAdmin(req);
      const filters = service.getAdminDataFiltersFromQuery(url);
      const buf = service.buildExport(filters);
      const stamp = new Date().toISOString().slice(0, 10);
      const name = `John-Axen-Payment-Report-${stamp}.xlsx`;
      res.writeHead(200, {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": buf.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...cors
      });
      res.end(buf);
      return;
    }
    if (pathname === "/api/admin/payments/reconcile" && method === "POST") {
      requireAdmin(req);
      const body = await readJson(req);
      return sendJson(res, 200, await service.reconcile(body), cors);
    }
    if (pathname === "/api/admin/payments/refund" && method === "POST") {
      requireAdmin(req);
      const body = await readJson(req);
      return sendJson(res, 200, await service.refund(body), cors);
    }

    return sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Unknown API endpoint." } }, cors);
  }

  function serveStatic(req, res, url) {
    if (!config.serveStatic) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Not found"); return; }
    const method = String(req.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") { res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" }); res.end("Method not allowed"); return; }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Bad request"); return; }
    if (rel === "/" || rel === "") rel = "/index.html";
    if (rel.split("/").some(seg => seg === ".." || seg.startsWith(".") && seg !== ".well-known")) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Forbidden"); return;
    }
    const base = config.publicDir;
    const filePath = path.resolve(base, "." + rel);
    if (filePath !== base && !filePath.startsWith(base + path.sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Forbidden"); return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Not found"); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const type = MIME[ext] || "application/octet-stream";
      const isAsset = /\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf|pdf)$/i.test(filePath);
      const headers = {
        "Content-Type": type,
        "Content-Length": stat.size,
        "Cache-Control": isAsset ? "public, max-age=3600" : "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin"
      };
      res.writeHead(200, headers);
      if (method === "HEAD") { res.end(); return; }
      const stream = fs.createReadStream(filePath);
      stream.on("error", () => { try { res.destroy(); } catch (e) {} });
      stream.pipe(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url || "/", "http://localhost"); } catch (e) {
      sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "Invalid URL." } }); return;
    }
    try {
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url);
      }
    } catch (err) {
      if (res.headersSent) { try { res.end(); } catch (e) {} return; }
      if (err instanceof PaymentError) {
        sendJson(res, err.httpStatus, { ok: false, error: { code: err.code, message: err.message, ...(err.extra || {}) } }, corsHeaders(req));
      } else {
        logger.error("[payments] Unhandled error:", err && err.stack ? err.stack : err);
        sendJson(res, 500, { ok: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong on the payment server. Please try again." } }, corsHeaders(req));
      }
    }
  });

  function close() {
    try { db.close(); } catch (e) { /* already closed */ }
  }

  return { server, service, db, config, close };
}

function printStartupBanner(config, logger, address) {
  const mode = config.paymentsMode === "mock" ? "MOCK (local tests only — no real Razorpay calls)" : (config.keyId && config.keySecret ? (/^rzp_live_/.test(config.keyId) ? "Razorpay LIVE" : "Razorpay TEST") : "Razorpay keys NOT configured");
  logger.log("JOHN AXEN Apparel payment server");
  logger.log(`  URL:       http://${config.host === "0.0.0.0" ? "127.0.0.1" : config.host}:${address.port}/`);
  logger.log(`  Payments:  ${mode}`);
  logger.log(`  Store:     ${config.dbPath === ":memory:" ? ":memory:" : path.relative(ROOT_DIR, config.dbPath)}`);
  logger.log(`  Webhook:   ${config.webhookSecret ? "secret configured — point Razorpay webhooks to /api/webhooks/razorpay" : "RAZORPAY_WEBHOOK_SECRET not set"}`);
  if (config.adminPasswordGenerated) {
    logger.log("  ── Payment admin password (generated for this run, ADMIN_PASSWORD not set): " + config.adminPassword);
  } else {
    logger.log("  Payment admin password: configured from environment");
  }
  if (!config.sessionSecretFromEnv) logger.log("  SESSION_SECRET not set — payment admin sessions will reset on restart.");
  if (config.paymentsMode === "mock") logger.warn("  WARNING: PAYMENTS_MODE=mock — never use this mode for real customers or in production.");
}

function startServer(options) {
  options = options || {};
  const app = createApp(options);
  const { server, config } = app;
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => {
      const address = server.address();
      if (options.logger !== false) printStartupBanner(config, (options && options.logger) || console, address);
      resolve({ ...app, address });
    });
  });
}

if (require.main === module) {
  startServer().then(app => {
    const shutdown = () => { try { app.server.close(); } catch (e) {} app.close(); process.exit(0); };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }).catch(err => {
    console.error("Failed to start payment server:", err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = { createApp, startServer, buildConfig, signToken, verifyToken };
