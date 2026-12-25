/* Core: state, auth, cart, stock, shared UI */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const SKEY = "johnaxen.apparel.v1";
  const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

  const clone = (x) => JSON.parse(JSON.stringify(x));

  JA.uid = (p) => (p || "id") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

  JA.money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });

  JA.fmtDate = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };
  JA.fmtDateTime = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) + ", " +
      d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  };
  JA.today = () => new Date().toISOString();

  JA.escape = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  JA.initials = (name) => String(name || "?").trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();

  JA.nextId = (prefix) => {
    const s = JA.state;
    s.seq = (s.seq || 1000) + 1;
    return prefix + "-" + s.seq;
  };

  function freshState() {
    return {
      users: clone(JA.seedUsers),
      categories: JA.seedCategories ? JA.seedCategories() : [],
      catalogueV2: true,
      products: clone(JA.seedProducts),
      vendors: clone(JA.seedVendors),
      settings: clone(JA.defaultSettings),
      orders: [],
      designs: [],
      purchaseOrders: [],
      movements: [],
      productHistory: [],
      marketing: {
        enabled: false, approvalMode: true, morning: "08:00", evening: "20:00",
        timezone: "Asia/Kolkata", connected: {}, queue: [], history: [], excluded: []
      },
      assistant: { conversations: [], handovers: [] },
      cart: [],
      session: null,
      sessionAt: null,
      seq: 1000,
      filters: {}
    };
  }

  let loaded = null;
  let catalogueDirty = false;
  try { loaded = JSON.parse(localStorage.getItem(SKEY)); } catch (e) { loaded = null; }

  if (!loaded || !loaded.products || !loaded.products.length) {
    loaded = freshState();
  } else {
    const hadCategories = Array.isArray(loaded.categories) && loaded.categories.length > 0;
    const hadCatalogueV2 = !!loaded.catalogueV2;
    const base = freshState();
    Object.keys(base).forEach(k => { if (loaded[k] === undefined) loaded[k] = base[k]; });
    if (JA.ensureCatalogState) {
      if (JA.ensureCatalogState(loaded) || !hadCategories) catalogueDirty = true;
    }
    loaded.settings = Object.assign({}, base.settings, loaded.settings);
    loaded.settings.seller = Object.assign({}, base.settings.seller, loaded.settings.seller || {});
    loaded.settings.advance = Object.assign({}, base.settings.advance, loaded.settings.advance || {});
    loaded.settings.bank = Object.assign({}, base.settings.bank, loaded.settings.bank || {});
    loaded.marketing = Object.assign({}, base.marketing, loaded.marketing || {});
    loaded.marketing.connected = Object.assign({}, base.marketing.connected, loaded.marketing.connected || {});
    loaded.marketing.queue = loaded.marketing.queue || [];
    loaded.marketing.history = loaded.marketing.history || [];
    loaded.marketing.excluded = loaded.marketing.excluded || [];
    loaded.productHistory = loaded.productHistory || [];
    loaded.assistant = Object.assign({}, base.assistant, loaded.assistant || {});
    loaded.assistant.conversations = loaded.assistant.conversations || [];
    loaded.assistant.handovers = loaded.assistant.handovers || [];
    // Migration: older demo states predate the Big Deal Creations contact block.
    const OLD_SELLERS = ["John Axen Apparel Pvt Ltd", "John Axen Apparel"];
    if (!loaded.settings.seller.email || OLD_SELLERS.indexOf(loaded.settings.seller.legalName) !== -1) {
      loaded.settings.seller = clone(base.settings.seller);
    }
    (loaded.users || []).forEach(u => {
      if (u.company === "John Axen Apparel") u.company = JA.brand.company;
      if (u.gstin === "27AABCJ1234K1Z5") u.gstin = base.settings.seller.gstin;
      if (typeof u.billing === "string") u.billing = u.billing.replace(/John Axen Apparel/g, JA.brand.company);
      if (typeof u.delivery === "string") u.delivery = u.delivery.replace(/John Axen Apparel/g, JA.brand.company);
    });

    /* Catalogue migration — one-time legacy colour palette, segments and Windcheater range.
       After catalogueV2 is marked, admin colour/size edits are never reset on reload. */
    const seedById = {};
    (JA.seedProducts || []).forEach(sp => { seedById[sp.id] = sp; });
    const COLOUR_ALIAS = { "Navy": "Navy Blue", "Sky": "Sky Blue" };
    if (!hadCatalogueV2) {
      (loaded.products || []).forEach(p => {
        if (p.deletedAt) return;
        const want = JA.coloursFor[p.category];
        const segs = JA.segmentsFor[p.category];
        if (segs) p.segments = segs.slice();
        if (!want) return;
        const same = p.colors.length === want.length && p.colors.every((c, i) => c.name === want[i].name);
        if (same) return;
        const fresh = JA.seedStock(want, p.sizes, 70);
        const old = p.stock || {};
        const stock = {};
        want.forEach(c => { stock[c.name] = old[c.name] || fresh[c.name]; });
        p.colors = clone(want);
        p.stock = stock;
      });
      loaded.catalogueV2 = true;
      catalogueDirty = true;
    }
    Object.keys(seedById).forEach(id => {
      if (!(loaded.products || []).some(p => p.id === id)) {
        loaded.products.push(clone(seedById[id]));
        catalogueDirty = true;
      }
    });
    (loaded.cart || []).forEach(it => {
      if (it.colour && COLOUR_ALIAS[it.colour]) it.colour = COLOUR_ALIAS[it.colour];
      const p = (loaded.products || []).find(x => x.id === it.productId);
      if (p && !p.colors.some(c => c.name === it.colour)) it.colour = p.colors[0].name;
    });
  }

  if (loaded.session && !loaded.sessionAt) loaded.sessionAt = Date.now();
  JA.state = loaded;
  JA.save = () => {
    try { localStorage.setItem(SKEY, JSON.stringify(JA.state)); }
    catch (e) { if (typeof JA.toast === "function") JA.toast("Storage is full — remove an old design or order.", true); }
  };
  if (catalogueDirty) JA.save();
  JA.resetDemo = () => {
    JA.state = freshState();
    JA.save();
    location.hash = "#/store";
    location.reload();
  };

  /* ---------------- Auth ---------------- */
  JA.user = () => {
    const s = JA.state;
    if (s.session && s.sessionAt && Date.now() - Number(s.sessionAt) > SESSION_TTL_MS) {
      s.session = null;
      s.sessionAt = null;
      JA.save();
      return null;
    }
    return s.users.find(u => u.id === s.session) || null;
  };

  JA.isAdmin = () => {
    const u = JA.user();
    return !!u && ["platform_admin", "inventory", "sales"].includes(u.role);
  };
  JA.isFullAdmin = () => {
    const u = JA.user();
    return !!u && u.role === "platform_admin";
  };
  JA.can = (perm) => {
    const u = JA.user();
    if (!u) return false;
    const map = {
      platform_admin: ["admin", "catalog", "products", "inventory", "orders", "payments", "vendors", "settings"],
      inventory: ["admin", "products", "inventory", "vendors"],
      sales: ["admin", "orders", "vendors"],
      customer: [],
      vendor: ["vendor"]
    };
    return (map[u.role] || []).includes(perm);
  };

  JA.roleLabel = (r) => ({
    platform_admin: "Platform Admin",
    inventory: "Inventory Manager",
    sales: "Sales & Orders",
    customer: "Customer",
    vendor: "Vendor"
  }[r] || r);

  JA.login = (email, password) => {
    const u = JA.state.users.find(x => x.email.toLowerCase() === String(email).toLowerCase().trim());
    if (!u) return { ok: false, msg: "No account found with that email." };
    if (u.password !== password) return { ok: false, msg: "Incorrect password." };
    if (!u.verified) return { ok: false, msg: "Please verify your email first.", needsVerify: u.id };
    JA.state.session = u.id;
    JA.state.sessionAt = Date.now();
    JA.save();
    return { ok: true, user: u };
  };

  JA.logout = () => {
    JA.state.session = null;
    JA.state.sessionAt = null;
    JA.save();
    location.hash = "#/store";
    JA.render();
    JA.toast("Signed out.");
  };

  JA.register = (data) => {
    const users = JA.state.users;
    if (!data.name || !data.company || !data.email || !data.mobile || !data.password) {
      return { ok: false, msg: "Please complete every required field." };
    }
    if (data.password.length < 6) return { ok: false, msg: "Password must be at least 6 characters." };
    if (data.password !== data.confirm) return { ok: false, msg: "Passwords do not match." };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return { ok: false, msg: "Enter a valid email address." };
    const mobileDigits = String(data.mobile).replace(/\D/g, "");
    if (!/^\d{10,15}$/.test(mobileDigits)) return { ok: false, msg: "Enter a valid mobile number." };
    if (users.some(u => u.email.toLowerCase() === data.email.toLowerCase())) {
      return { ok: false, msg: "An account with this email already exists." };
    }
    const code = "123456";
    const u = {
      id: JA.uid("u"), name: data.name.trim(), company: data.company.trim(),
      email: data.email.trim(), mobile: data.mobile.trim(), password: data.password,
      role: "customer", verified: false, verifyCode: code,
      gstin: "", billing: data.company.trim(), delivery: data.company.trim()
    };
    users.push(u);
    JA.save();
    return { ok: true, user: u, code };
  };

  JA.verify = (userId, code) => {
    const u = JA.state.users.find(x => x.id === userId);
    if (!u) return { ok: false, msg: "Account not found." };
    if (code !== (u.verifyCode || "123456")) return { ok: false, msg: "Incorrect verification code." };
    u.verified = true;
    delete u.verifyCode;
    JA.save();
    return { ok: true };
  };

  JA.resetPassword = (email) => {
    const u = JA.state.users.find(x => x.email.toLowerCase() === String(email).toLowerCase().trim());
    if (!u) return { ok: false, msg: "No account found with that email." };
    return { ok: true, msg: "Password reset link sent (demo — no email is actually sent)." };
  };

  /* ---------------- Cart ---------------- */
  JA.cartCount = () => JA.cartLines().reduce((n, it) =>
    n + Object.values(it.sizes || {}).reduce((a, q) => a + (Number(q) || 0), 0), 0);

  JA.product = (id) => JA.state.products.find(p => p.id === id);
  JA.design = (id) => JA.state.designs.find(d => d.id === id);
  JA.vendor = (id) => JA.state.vendors.find(v => v.id === id);

  /* Catalogue safety: this runs before a product is published or queued. */
  JA.validateProduct = (p) => {
    const issues = [];
    if (!p || !String(p.name || "").trim()) issues.push("Product name is required.");
    if (!p || !String(p.code || "").trim()) issues.push("SKU / product code is required.");
    if (p && JA.state.products.some(x => x !== p && String(x.code).toLowerCase() === String(p.code).toLowerCase())) issues.push("SKU already exists.");
    if (!p || (JA.categoryExists ? !JA.categoryExists(p.category, p.categoryId) : !JA.categories.includes(p.category))) issues.push("Choose a valid category.");
    if (!p || (!p.quoteOnly && (!Number.isFinite(Number(p.price)) || Number(p.price) <= 0))) issues.push("Price must be greater than zero, or mark quote-only.");
    if (p && (!Array.isArray(p.colors) || !p.colors.length)) issues.push("At least one colour is required.");
    if (p && (!Array.isArray(p.sizes) || !p.sizes.length)) issues.push("At least one size is required.");
    if (p && (!p.stock || p.colors.some(c => !p.stock[c.name] || p.sizes.some(s => p.stock[c.name][s] == null)))) issues.push("Every colour and size needs a stock value.");
    if (p && p.status === "active" && !String(p.desc || "").trim()) issues.push("Active products need a description.");
    return { ok: !issues.length, issues };
  };

  JA.recordProductHistory = (p, action) => {
    if (!p) return;
    JA.state.productHistory.unshift({ id: JA.uid("ph"), productId: p.id, at: JA.today(), action,
      snapshot: clone(p), userId: JA.state.session || null });
    JA.state.productHistory = JA.state.productHistory.slice(0, 200);
  };

  JA.marketingEligible = (p) => {
    const v = JA.validateProduct(p);
    return !!(p && (!JA.productVisible || JA.productVisible(p)) && p.status === "active" && v.ok && !JA.state.marketing.excluded.includes(p.id) &&
      p.colors.some(c => JA.totalAvailable(p, c.name) > 0));
  };

  JA.createMarketingDraft = (slot) => {
    const candidates = JA.state.products.filter(JA.marketingEligible);
    const posted = new Set(JA.state.marketing.history.map(x => x.productId));
    const p = candidates.find(x => !posted.has(x.id)) || candidates[0];
    if (!p) return { ok: false, msg: "No validated, active, in-stock product is eligible." };
    const colour = p.colors.find(c => JA.totalAvailable(p, c.name) > 0) || p.colors[0];
    const draft = { id: JA.uid("post"), productId: p.id, slot: slot || "next",
      scheduledAt: JA.today(), status: "draft", platforms: ["Instagram", "Facebook", "LinkedIn", "WhatsApp Business"],
      caption: `${p.name} — made for teams that move with purpose. Explore ${p.category}, colours and sizes from JOHN AXEN.`,
      hashtags: `#JohnAxen #${String(p.category).replace(/\W/g, "")} #CorporateApparel`,
      productLink: `#/product/${p.id}`, colour: colour.name, createdAt: JA.today() };
    JA.state.marketing.queue.unshift(draft); JA.save(); return { ok: true, draft };
  };

  JA.assistantReply = (text) => {
    const q = String(text || "").toLowerCase();
    const products = JA.state.products.filter(JA.marketingEligible);
    const terms = q.split(/\W+/).filter(x => x.length > 2);
    let matches = products.filter(p => terms.some(t => (p.name + " " + p.category + " " + p.desc + " " + p.colors.map(c => c.name).join(" ")).toLowerCase().includes(t)));
    if (!matches.length) matches = products.slice(0, 3);
    const hindi = /हिंदी|चाहिए|कपड़े|आकार|रंग/.test(String(text || ""));
    const intro = hindi ? "Aapke liye current catalogue se yeh options mil rahe hain:" : "Based on the current catalogue, these options are available:";
    return { text: intro, products: matches.slice(0, 3), note: "Availability and prices are read from the current catalogue. Final custom pricing and delivery dates require team confirmation." };
  };

  JA.addToCart = (item) => {
    const cart = JA.state.cart;
    const sizes = {};
    Object.entries(item.sizes || {}).forEach(([k, v]) => { if (Number(v) > 0) sizes[k] = Number(v); });
    if (!Object.keys(sizes).length) return { ok: false, msg: "Choose at least one size quantity." };
    const existing = cart.find(c =>
      c.productId === item.productId && c.colour === item.colour &&
      (c.designId || "") === (item.designId || "") && c.mode === (item.mode || "order"));
    if (existing) {
      Object.entries(sizes).forEach(([k, v]) => { existing.sizes[k] = (existing.sizes[k] || 0) + v; });
    } else {
      cart.push({ id: JA.uid("c"), productId: item.productId, colour: item.colour, sizes, designId: item.designId || null, mode: item.mode || "order" });
    }
    JA.save();
    return { ok: true };
  };

  JA.removeCart = (id) => {
    JA.state.cart = JA.state.cart.filter(c => c.id !== id);
    JA.save();
  };

  JA.cartLines = () => JA.state.cart.map(it => {
    const p = JA.product(it.productId);
    if (!p || (JA.productVisible && !JA.productVisible(p))) return null;
    const qty = Object.values(it.sizes || {}).reduce((a, q) => a + (Number(q) || 0), 0);
    return { ...it, product: p, qty, lineTotal: (p.price || 0) * qty, img: JA.productImage(p, it.colour) };
  }).filter(Boolean);

  JA.cartSubtotal = () => JA.cartLines().reduce((n, l) => n + l.lineTotal, 0);

  /* ---------------- Stock ---------------- */
  JA.onHand = (p, colour, size) => {
    const s = p && p.stock && p.stock[colour];
    return s ? Number(s[size] || 0) : 0;
  };

  JA.reserved = (productId, colour, size) => {
    let n = 0;
    JA.state.orders.forEach(o => {
      if (o.stockDeducted || ["Cancelled", "Delivered"].includes(o.status)) return;
      (o.items || []).forEach(it => {
        if (it.productId === productId && it.colour === colour) {
          n += Number((it.sizes || {})[size] || 0);
        }
      });
    });
    return n;
  };

  JA.available = (p, colour, size) => {
    if (!p) return 0;
    return Math.max(0, JA.onHand(p, colour, size) - JA.reserved(p.id, colour, size));
  };

  JA.totalAvailable = (p, colour) => (p.sizes || []).reduce((n, s) => n + JA.available(p, colour, s), 0);

  JA.logMovement = (entry) => {
    const u = JA.user();
    JA.state.movements.unshift({
      id: JA.uid("mv"), at: JA.today(), user: u ? (u.name + " (" + JA.roleLabel(u.role) + ")") : "System",
      ...entry
    });
    JA.state.movements = JA.state.movements.slice(0, 500);
  };

  JA.deductOrderStock = (order) => {
    if (!order || order.stockDeducted) return false;
    (order.items || []).forEach(it => {
      const p = JA.product(it.productId);
      if (!p) return;
      Object.entries(it.sizes || {}).forEach(([size, q]) => {
        if (!p.stock[it.colour]) p.stock[it.colour] = {};
        const before = Number(p.stock[it.colour][size] || 0);
        p.stock[it.colour][size] = Math.max(0, before - Number(q));
        JA.logMovement({
          productId: p.id, colour: it.colour, size, delta: -Number(q),
          note: "Dispatched · order " + order.id, before, after: p.stock[it.colour][size]
        });
      });
    });
    order.stockDeducted = true;
    JA.save();
    return true;
  };

  JA.pinServiceable = (pin) => {
    const p = String(pin || "").trim();
    if (!/^\d{6}$/.test(p)) return false;
    return (JA.state.settings.pinPrefixes || []).includes(p.slice(0, 2));
  };

  JA.orderTotals = (subtotal) => {
    const st = JA.state.settings;
    const tax = Math.round((subtotal * (st.taxRate || 0)) / 100);
    const shipping = subtotal > 0 ? (st.shipping || 0) : 0;
    return { subtotal, tax, shipping, total: subtotal + tax + shipping };
  };

  /* ---------------- Toast / modal ---------------- */
  let toastTimer = null;
  JA.toast = (msg, isErr) => {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = "toast"; }, 3200);
  };

  let modalOnClose = null;
  JA.openModal = (title, bodyHtml, opts) => {
    opts = opts || {};
    if (modalOnClose) { const prev = modalOnClose; modalOnClose = null; try { prev(); } catch (e) {} }
    modalOnClose = typeof opts.onClose === "function" ? opts.onClose : null;
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" data-close="1">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${JA.escape(title)}">
          <div class="modal-head">
            <h3>${JA.escape(title)}</h3>
            <button class="modal-close" data-close="1" aria-label="Close">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
        </div>
      </div>`;
    root.querySelectorAll("[data-close]").forEach(el => {
      el.addEventListener("click", (e) => {
        // Only a direct click on the backdrop closes the modal. Checking the event target
        // (not the modal's current children) keeps buttons that re-render their own contents
        // while handling a click from bubbling into an accidental close.
        if (el.classList.contains("modal-backdrop") && e.target !== el) return;
        JA.closeModal();
      });
    });
    if (opts.onMount) opts.onMount(root.querySelector(".modal-body"));
    return root;
  };

  JA.closeModal = () => {
    const r = document.getElementById("modal-root");
    if (r) r.innerHTML = "";
    const fn = modalOnClose;
    modalOnClose = null;
    if (fn) { try { fn(); } catch (e) {} }
  };

  /* ---------------- Shell ---------------- */
  JA.logoSrc = "assets/john-axen-logo-light.svg";
  JA.logoDarkSrc = "assets/john-axen-logo-dark.svg";

  /* "6363 35 5252" -> tel:+916363355252 */
  JA.phoneHref = (p) => {
    const d = String(p || "").replace(/\D/g, "");
    if (d.length === 10) return "tel:+91" + d;
    if (d.length === 11 && d.charAt(0) === "0") return "tel:+91" + d.slice(1);
    if (d.length === 12 && d.indexOf("91") === 0) return "tel:+" + d;
    return "tel:" + d;
  };
  JA.mailHref = (e) => "mailto:" + String(e || "").trim();

  /* Brand lockup: logo + tagline, used in header, drawer, footer and auth pages.
     dark:true renders the ink logo for light surfaces. */
  JA.brandLockup = (opts) => {
    const o = Object.assign({ dark: false, size: "md", href: "#/store", className: "" }, opts || {});
    const src = o.dark ? JA.logoDarkSrc : JA.logoSrc;
    const cls = "brand-lockup" + (o.dark ? " on-light" : "") + (o.className ? " " + o.className : "");
    const tag = o.href
      ? `<a class="${cls}" href="${o.href}" aria-label="John Axen">`
      : `<div class="${cls}">`;
    const close = o.href ? "</a>" : "</div>";
    return `${tag}
      <img class="brand-logo" src="${src}" alt="John Axen" />
    ${close}`;
  };

  function navLink(href, label, match, cls) {
    const active = (location.hash || "#/store").startsWith(match) ? " active" : "";
    return `<a class="${(cls ? cls + " " : "") + active.trim()}" href="${href}">${label}</a>`;
  }

  JA.header = () => {
    const u = JA.user();
    const count = JA.cartCount();
    const admin = JA.isAdmin();
    const vendor = u && u.role === "vendor";
    return `
    <header class="site-head">
      <div class="head-left">
        <button class="icon-btn" data-action="toggle-nav" aria-label="Menu">☰</button>
      </div>
      ${JA.brandLockup({ href: "#/store", className: "brand" })}
      <div class="head-right" style="position:relative">
        <a class="icon-btn" href="#/cart" aria-label="Cart">Cart${count ? ` <span class="cart-dot">${count}</span>` : ""}</a>
        ${u ? `
          <button class="icon-btn profile-btn" data-action="toggle-profile" aria-haspopup="true">
            <span class="avatar">${JA.initials(u.name)}</span>
            <span class="label-hide">${JA.escape(u.name.split(" ")[0])}</span>
          </button>
          <div class="profile-menu" id="profile-menu">
            <div class="who"><strong>${JA.escape(u.name)}</strong><span>${JA.escape(u.company)}</span></div>
            <a href="#/account">Company &amp; account</a>
            <a href="#/orders">My orders</a>
            ${admin ? `<a href="#/admin">Admin dashboard</a>` : ""}
            ${vendor ? `<a href="#/vendor">Vendor portal</a>` : ""}
            <button class="danger" data-action="logout">Logout</button>
          </div>
        ` : `
          <a class="icon-btn" href="#/login">Login</a>
          <a class="btn btn-sm head-register" href="#/register">Create account</a>
        `}
      </div>
    </header>
    <nav class="site-nav" id="site-nav">
      ${navLink("#/store", "Shop", "#/store")}
      <div class="nav-drop" id="cat-drop">
        <button data-action="toggle-cats">Categories ▾</button>
        <div class="nav-drop-menu">
          <div class="nav-menu-label">All Styles</div>
          ${JA.segments.map(s => `<a href="#/store?segment=${s.id}">${s.name}</a>`).join("")}
          <div class="nav-menu-label">Categories</div>
          ${JA.categories.map(c => `<a href="#/store?cat=${encodeURIComponent(c)}">${c}</a>`).join("")}
        </div>
      </div>
      ${navLink("#/store?custom=1", "Customise", "#/store?custom", "nav-customise")}
      ${navLink("#/contact", "Contact", "#/contact")}
      ${navLink("#/assistant", "AI Assistant", "#/assistant")}
      ${u ? navLink("#/orders", "Orders", "#/orders") : ""}
      ${admin ? navLink("#/admin", "Admin", "#/admin") : ""}
      ${vendor ? navLink("#/vendor", "Vendor", "#/vendor") : ""}
      <a href="#/account" class="nav-account">${u ? "Account" : "Company"}</a>
    </nav>
    <div class="nav-backdrop" id="nav-backdrop" data-action="close-nav"></div>
    <aside class="nav-drawer" id="nav-drawer" aria-label="Mobile menu">
      <div class="drawer-head">
        ${JA.brandLockup({ size: "sm" })}
        <button class="drawer-close" data-action="close-nav" aria-label="Close menu">×</button>
      </div>
      ${u ? `<div class="drawer-user"><span class="avatar">${JA.initials(u.name)}</span><div><strong>${JA.escape(u.name)}</strong><span>${JA.escape(u.company)}</span></div></div>` : `<a class="btn btn-sm btn-block" href="#/login" style="margin-bottom:10px">Login</a>`}
      <div class="drawer-section">
        <span class="drawer-label">Shop</span>
        <a href="#/store">All styles</a>
        ${JA.segments.map(s => `<a href="#/store?segment=${s.id}">${s.name}</a>`).join("")}
        ${JA.categories.map(c => `<a href="#/store?cat=${encodeURIComponent(c)}">${c}</a>`).join("")}
      </div>
      <div class="drawer-section">
        <span class="drawer-label">Account</span>
        <a href="#/store?custom=1">Customise</a>
        ${u ? `<a href="#/orders">My orders</a><a href="#/account">Company &amp; account</a>` : `<a href="#/register">Create account</a>`}
        ${admin ? `<a href="#/admin">Admin dashboard</a>` : ""}
        ${vendor ? `<a href="#/vendor">Vendor portal</a>` : ""}
        <a href="#/cart">Cart${count ? ` (${count})` : ""}</a>
        <a href="#/contact">Contact us</a>
        ${u ? `<button class="danger" data-action="logout">Logout</button>` : ""}
      </div>
    </aside>`;
  };

  JA.footer = () => {
    const s = JA.state.settings.seller;
    return `
    <footer class="site-foot">
      <div class="container">
        <div class="foot-grid">
          <div class="foot-brand">
            ${JA.brandLockup({ size: "sm" })}
            <p class="small" style="color:#a9a294;max-width:300px;margin-top:10px">Premium corporate apparel, custom branding and managed inventory — made in India for teams that dress with intent.</p>
            <div class="foot-social" aria-label="John Axen social media">
              <span class="social-icon" role="img" aria-label="Instagram" title="Instagram">
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.4" cy="6.7" r="1.1" class="fill"/></svg>
              </span>
              <span class="social-icon" role="img" aria-label="Facebook" title="Facebook">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 21v-8h2.8l.4-3H14V8.1c0-.9.3-1.5 1.6-1.5h1.7V4a22 22 0 0 0-2.5-.1C12.3 3.9 10.5 5.4 10.5 8v2H8v3h2.5v8z"/></svg>
              </span>
              <span class="social-icon" role="img" aria-label="LinkedIn" title="LinkedIn">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A2.5 2.5 0 1 1 5 9.5 2.5 2.5 0 0 1 5 4.5zM3 11h4v10H3zM9 11h3.8v1.4h.1c.5-.9 1.8-1.9 3.8-1.9 4 0 4.8 2.5 4.8 5.8V21h-4v-4.2c0-1 0-2.8-1.8-2.8s-2.1 1.3-2.1 2.7V21H9z"/></svg>
              </span>
              <span class="social-icon" role="img" aria-label="WhatsApp" title="WhatsApp">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a8.7 8.7 0 0 0-7.5 13.1L3 21l5.1-1.5A8.7 8.7 0 1 0 12 3zm0 15.7a7 7 0 0 1-3.6-1l-.3-.2-3 .9.9-2.9-.2-.3A7 7 0 1 1 12 18.7zm3.8-5.2c-.2-.1-1.2-.6-1.4-.7-.2-.1-.3-.1-.5.1l-.6.8c-.1.2-.3.2-.5.1a5.7 5.7 0 0 1-1.7-1.1 6.4 6.4 0 0 1-1.2-1.5c-.1-.2 0-.3.1-.4l.4-.5c.1-.1.1-.2.2-.4 0-.1 0-.3-.1-.4l-.6-1.4c-.2-.4-.3-.4-.5-.4h-.4c-.2 0-.4.1-.6.3-.2.2-.8.7-.8 1.8s.8 2.1.9 2.3c.1.1 1.6 2.5 3.9 3.4.5.2.9.3 1.2.4.5.1 1 .1 1.4.1.4-.1 1.2-.5 1.4-.9.2-.4.2-.8.2-.9-.1-.2-.2-.3-.4-.4z"/></svg>
              </span>
              <span class="social-icon" role="img" aria-label="Twitter" title="Twitter">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 6.2c-.7.3-1.4.5-2.2.6.8-.5 1.4-1.2 1.7-2.1-.7.4-1.5.7-2.4.9A3.7 3.7 0 0 0 11.7 8c0 .3 0 .6.1.8a10.5 10.5 0 0 1-7.6-3.9 3.7 3.7 0 0 0 1.1 5 3.7 3.7 0 0 1-1.7-.5v.1c0 1.8 1.3 3.3 3 3.7-.3.1-.7.1-1 .1l-.7-.1a3.7 3.7 0 0 0 3.5 2.6A7.5 7.5 0 0 1 3.8 17c-.3 0-.6 0-.8-.1A10.5 10.5 0 0 0 8.7 18c6.6 0 10.2-5.5 10.2-10.2v-.5c.8-.5 1.5-1.1 2.1-1.8z"/></svg>
              </span>
              <span class="social-icon" role="img" aria-label="YouTube" title="YouTube">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.4 7.1a2.8 2.8 0 0 0-2-2C17.7 4.6 12 4.6 12 4.6s-5.7 0-7.4.5a2.8 2.8 0 0 0-2 2C2.1 8.8 2.1 12 2.1 12s0 3.2.5 4.9a2.8 2.8 0 0 0 2 2c1.7.5 7.4.5 7.4.5s5.7 0 7.4-.5a2.8 2.8 0 0 0 2-2c.5-1.7.5-4.9.5-4.9s0-3.2-.5-4.9zM10 15.4V8.6l5.8 3.4z"/></svg>
              </span>
            </div>
          </div>
          <div>
            <h4>Shop</h4>
            ${JA.categories.map(c => `<a href="#/store?cat=${encodeURIComponent(c)}">${c}</a>`).join("")}
          </div>
          <div>
            <h4>Account</h4>
            <a href="#/login">Login</a>
            <a href="#/register">Create account</a>
            <a href="#/orders">Orders</a>
            <a href="#/cart">Cart</a>
            <a href="#/contact">Contact us</a>
          </div>
          <div class="foot-contact">
            <h4>Contact us</h4>
            <span class="foot-company">${JA.escape(s.legalName)}</span>
            <span class="foot-gst">GSTIN ${JA.escape(s.gstin)}</span>
            <a class="foot-email" href="${JA.mailHref(s.email)}">${JA.escape(s.email)}</a>
            <a class="foot-phone" href="${JA.phoneHref(s.phone)}">${JA.escape(s.phone)}</a>
            <a class="foot-address" href="#/contact">${JA.escape(s.address)}</a>
          </div>
        </div>
        <div class="foot-bottom">
          <span>© ${new Date().getFullYear()} ${JA.escape(s.legalName)} · John Axen. All rights reserved.</span>
          <span>Demo build · data stored locally in this browser</span>
        </div>
      </div>
    </footer>`;
  };

  JA.bindShell = () => {
    document.querySelectorAll("[data-action='toggle-profile']").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const m = document.getElementById("profile-menu");
        if (m) m.classList.toggle("open");
      });
    });
    document.querySelectorAll("[data-action='toggle-cats']").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const d = document.getElementById("cat-drop");
        if (d) d.classList.toggle("open");
      });
    });
    document.querySelectorAll("[data-action='logout']").forEach(btn => btn.addEventListener("click", JA.logout));
    const navBtn = document.querySelector("[data-action='toggle-nav']");
    if (navBtn) navBtn.addEventListener("click", () => {
      const d = document.getElementById("nav-drawer");
      const b = document.getElementById("nav-backdrop");
      if (d) d.classList.add("open");
      if (b) b.classList.add("open");
      document.body.classList.add("nav-locked");
    });
    document.querySelectorAll("[data-action='close-nav']").forEach(el => el.addEventListener("click", () => {
      const d = document.getElementById("nav-drawer");
      const b = document.getElementById("nav-backdrop");
      if (d) d.classList.remove("open");
      if (b) b.classList.remove("open");
      document.body.classList.remove("nav-locked");
    }));
    const drawer = document.getElementById("nav-drawer");
    if (drawer) drawer.querySelectorAll("a").forEach(a => a.addEventListener("click", () => {
      drawer.classList.remove("open");
      const b = document.getElementById("nav-backdrop");
      if (b) b.classList.remove("open");
      document.body.classList.remove("nav-locked");
    }));
  };

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".head-right")) {
      const m = document.getElementById("profile-menu");
      if (m) m.classList.remove("open");
    }
    if (!e.target.closest(".nav-drop")) {
      const d = document.getElementById("cat-drop");
      if (d) d.classList.remove("open");
    }
  });
})();
