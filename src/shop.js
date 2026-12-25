/* Storefront, product detail, cart, checkout, orders, account, auth */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const esc = JA.escape, money = JA.money;
  const ORDER_STATUSES = ["Order Received", "Awaiting Payment", "Awaiting Design Approval", "Confirmed", "In Production", "Ready to Dispatch", "Shipped", "Delivered", "Cancelled"];
  const PAY_STATUSES = ["Pending", "Paid", "Partially Paid", "Failed", "Refunded"];
  JA.ORDER_STATUSES = ORDER_STATUSES;
  JA.PAY_STATUSES = PAY_STATUSES;

  const badgeClass = (s) => {
    if (["Delivered", "Paid", "Confirmed", "Completed"].includes(s)) return "ok";
    if (["Cancelled", "Failed"].includes(s)) return "bad";
    if (["Awaiting Payment", "Partially Paid", "Awaiting Design Approval", "Pending"].includes(s)) return "warn";
    if (["Shipped", "In Production", "Ready to Dispatch", "Sent", "Accepted"].includes(s)) return "info";
    return "";
  };
  JA.badge = (s) => `<span class="badge ${badgeClass(s)}">${esc(s)}</span>`;

  function priceHtml(p) {
    if (p.quoteOnly) return `<span class="price">Request quote</span>`;
    return `<span class="price">${money(p.price)} <small>/ piece</small></span>`;
  }

  function swatches(p, active) {
    return `<div class="pc-colours">${p.colors.map(c =>
      `<span class="pc-colour" title="${esc(c.name)}"><span class="swatch" aria-hidden="true" style="background:${c.hex}${active === c.name ? ";box-shadow:0 0 0 2px #c6a15b" : ""}"></span><span>${esc(c.name)}</span></span>`
    ).join("")}</div>`;
  }

  function productCard(p) {
    const c0 = p.colors[0] && p.colors[0].name;
    const stock = JA.totalAvailable(p, c0);
    return `
      <article class="product-card">
        <a class="pc-media" href="#/product/${p.id}">
          <img class="${JA.isProductPhoto(JA.productImage(p, c0)) ? "is-photo" : ""}" src="${JA.productImage(p, c0)}" alt="${esc(p.name)}" loading="lazy" />
          <span class="pc-tag">${esc(p.category)}</span>
        </a>
        <div class="pc-body">
          <div class="pc-code">${esc(p.code)} · MOQ ${p.moq}</div>
          <a class="pc-name" href="#/product/${p.id}">${esc(p.name)}</a>
          ${swatches(p)}
          <div class="pc-meta">
            ${priceHtml(p)}
            <span class="small ${stock > 0 ? "muted" : ""}" style="${stock === 0 ? "color:#a33a35" : ""}">${stock > 0 ? stock + " in stock" : "Out of stock"}</span>
          </div>
          <div class="pc-actions">
            <a class="btn btn-ghost btn-sm" href="#/product/${p.id}">View details</a>
            <a class="btn btn-sm" href="#/customize/${p.id}?colour=${encodeURIComponent(c0)}">Customise</a>
          </div>
          <a class="btn btn-dark btn-sm btn-block" href="#/product/${p.id}?order=1">Order now</a>
        </div>
      </article>`;
  }

  function categoryStripHtml() {
    const rows = JA.categoryTreeWithDepth().filter(row => JA.isCategoryActive(row) && JA.categoryImage(row));
    if (!rows.length) return "";
    return `<div class="cat-strip" aria-label="Shop by category">
      ${rows.map(row => `<a class="cat-card" href="#/store?cat=${encodeURIComponent(row.name)}">
        <span class="cat-card-media"><img src="${JA.categoryImage(row)}" alt="${esc(row.name)}" loading="lazy" /></span>
        <span class="cat-card-body">${esc(row.name)}</span>
      </a>`).join("")}
    </div>`;
  }

  /* ---------------- Store ---------------- */
  JA.views = JA.views || {};

  JA.views.store = function (q) {
    const cat = q.get("cat") || "";
    const segment = q.get("segment") || "";
    const search = (q.get("q") || "").toLowerCase().trim();
    const colour = q.get("colour") || "";
    const size = q.get("size") || "";
    const max = Number(q.get("max") || 0);
    const inStock = q.get("stock") === "1";

    const visibleProducts = JA.state.products.filter(p => JA.productVisible ? JA.productVisible(p) : p.status === "active");
    let list = visibleProducts.slice();
    if (cat) list = list.filter(p => p.category === cat);
    if (segment) list = list.filter(p => (p.segments || []).includes(segment));
    if (search) list = list.filter(p => (p.name + " " + p.code + " " + p.category).toLowerCase().includes(search));
    if (colour) list = list.filter(p => p.colors.some(c => c.name === colour));
    if (size) list = list.filter(p => p.sizes.includes(size));
    if (max) list = list.filter(p => p.price <= max);
    if (inStock) list = list.filter(p => p.colors.some(c => JA.totalAvailable(p, c.name) > 0));

    const allColours = [...new Set(visibleProducts.flatMap(p => p.colors.map(c => c.name)))];
    const allSizes = [...new Set(visibleProducts.flatMap(p => p.sizes))];

    const html = `
      <section class="section">
        <div class="container">
          ${categoryStripHtml()}
          <div class="page-head">
            <div>
              <div class="eyebrow">${segment ? esc(JA.segmentName(segment)) : cat ? esc(cat) : "The collection"}</div>
              <h1>${segment ? esc(JA.segmentName(segment)) : cat ? esc(cat) : "Shop John Axen"}</h1>
              <p class="muted small">${list.length} style${list.length === 1 ? "" : "s"} · live stock shown per colour and size</p>
            </div>
            ${(cat || segment) ? `<div class="row wrap">
              ${JA.segments.map(s => `<a class="badge ${segment === s.id ? "dark" : ""}" href="#/store?segment=${s.id}">${s.name}</a>`).join("")}
              ${JA.categories.map(c => `<a class="badge ${cat === c ? "dark" : ""}" href="#/store?cat=${encodeURIComponent(c)}">${c}</a>`).join("")}
            </div>` : ""}
          </div>

          ${q.get("custom") === "1" ? `<div class="notice" style="margin-bottom:18px">Pick any style below, then tap <strong>Customise</strong> to open the design studio.</div>` : ""}

          <form class="filter-bar" id="store-filters">
            <div class="field"><label>Search</label><input class="input" name="q" value="${esc(search)}" placeholder="Product or code" /></div>
            <div class="field"><label>Audience</label>
              <select class="select" name="segment">
                <option value="">All audiences</option>
                ${JA.segments.map(s => `<option value="${s.id}" ${segment === s.id ? "selected" : ""}>${s.name}</option>`).join("")}
              </select>
            </div>
            <div class="field"><label>Category</label>
              <select class="select" name="cat">
                <option value="">All categories</option>
                ${JA.categories.map(c => `<option ${cat === c ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </div>
            <div class="field"><label>Colour</label>
              <select class="select" name="colour"><option value="">Any colour</option>${allColours.map(c => `<option ${colour === c ? "selected" : ""}>${c}</option>`).join("")}</select>
            </div>
            <div class="field"><label>Size</label>
              <select class="select" name="size"><option value="">Any size</option>${allSizes.map(s => `<option ${size === s ? "selected" : ""}>${s}</option>`).join("")}</select>
            </div>
            <div class="field"><label>Max price</label><input class="input" name="max" type="number" min="0" step="100" value="${max || ""}" placeholder="Any" /></div>
            <div class="field" style="align-self:end">
              <label>&nbsp;</label>
              <label class="check"><input type="checkbox" name="stock" ${inStock ? "checked" : ""}/> In stock only</label>
            </div>
            <div class="field" style="align-self:end"><button class="btn btn-block" type="submit">Apply</button></div>
          </form>

          ${list.length ? `<div class="product-grid">${list.map(productCard).join("")}</div>` : `
            <div class="empty-state"><div class="empty-icon">◇</div><h3>No styles match those filters</h3><p>Try clearing a filter or browse another category.</p><a class="btn btn-sm" href="#/store">Reset filters</a></div>`}
        </div>
      </section>`;

    return {
      html,
      mount() {
        const f = document.getElementById("store-filters");
        if (f) f.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(f);
          const p = new URLSearchParams();
           ["q", "cat", "segment", "colour", "size", "max"].forEach(k => { const v = (fd.get(k) || "").toString().trim(); if (v) p.set(k, v); });
          if (fd.get("stock")) p.set("stock", "1");
          location.hash = "#/store" + (p.toString() ? "?" + p.toString() : "");
        });
      }
    };
  };

  /* ---------------- Product ---------------- */
  JA.views.product = function (q, id) {
    const p = JA.product(id);
    if (!p) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Product not found</h3><a class="btn" href="#/store">Back to shop</a></div></div></section>` };
    if (JA.productVisible && !JA.productVisible(p)) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Product unavailable</h3><p>This style is not currently available in the shop.</p><a class="btn" href="#/store">Back to shop</a></div></div></section>` };
    const colour = q.get("colour") || (p.colors[0] && p.colors[0].name);
    const sizes = p.sizes;
    const isCap = p.category === "Caps";
    const mainImg = JA.productImage(p, colour);
    const gallery = JA.imageStore && typeof JA.imageStore.getGallery === "function" ? JA.imageStore.getGallery(p.id) : [];
    const galleryHtml = gallery.length ? `<div class="pd-gallery" aria-label="Product images">
      <button type="button" class="pd-thumb active" data-gallery-src="${esc(mainImg)}" data-gallery-photo="${JA.isProductPhoto(mainImg) ? "1" : "0"}" title="Main product image">
        <img src="${mainImg}" alt="${esc(p.name)}" />
      </button>
      ${gallery.map((g, i) => `<button type="button" class="pd-thumb" data-gallery-src="${esc(g.url)}" data-gallery-photo="1" title="${esc(g.name || ("Product image " + (i + 2)))}">
        <img src="${g.url}" alt="${esc(p.name)} image ${i + 2}" loading="lazy" />
      </button>`).join("")}
    </div>` : "";

    const html = `
      <section class="section">
        <div class="container">
          <div class="small muted" style="margin-bottom:14px"><a href="#/store">Shop</a> / <a href="#/store?cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a> / ${esc(p.name)}</div>
          <div class="product-layout">
            <div class="pd-media">
              <img id="pd-image" class="${JA.isProductPhoto(mainImg) ? "is-photo" : ""}" src="${mainImg}" alt="${esc(p.name)}" />
              ${galleryHtml}
              <div class="panel" style="border:0;border-top:1px solid var(--line);border-radius:0;padding:14px 16px">
                <div class="small muted">Approval-ready mockups, size-wise stock and private artwork storage — all in one order.</div>
              </div>
            </div>
            <div>
              <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
              <h1 class="pd-title">${esc(p.name)}</h1>
              <p class="muted" style="margin-top:8px">${esc(p.desc)}</p>
              <div class="pd-price">${priceHtml(p)} <span class="badge gold">MOQ ${p.moq} pcs</span></div>
              <p class="small muted">Lead time: <strong>${esc(p.lead)}</strong> · Colour-wise stock updates live</p>

              <div class="panel" style="margin-top:18px">
                <div class="label">Colour · <span id="pd-colour-name">${esc(colour)}</span></div>
                <div class="colour-row" id="pd-colours">
                  ${p.colors.map(c => `
                    <a class="colour-chip ${c.name === colour ? "active" : ""}" href="#/product/${p.id}?colour=${encodeURIComponent(c.name)}">
                      <span class="swatch" style="background:${c.hex}"></span>${esc(c.name)}
                    </a>`).join("")}
                </div>

                <div style="margin-top:18px" class="between">
                  <div class="label">${isCap ? "Availability" : "Size-wise inventory"}</div>
                  <div class="small muted">Available after reservations</div>
                </div>

                <table class="size-table" id="size-table">
                  <thead><tr><th>Size</th><th>Available</th><th>Order qty</th></tr></thead>
                  <tbody>
                    ${sizes.map(s => {
                      const av = JA.available(p, colour, s);
                      return `<tr>
                        <td><strong>${esc(s)}</strong></td>
                        <td><span class="${av === 0 ? "stock-out" : av < 25 ? "stock-low" : "stock-ok"}">${av} pcs</span></td>
                        <td><input class="qty-input" data-size="${esc(s)}" type="number" min="0" max="${av}" value="0" inputmode="numeric" ${av === 0 ? "disabled" : ""} /></td>
                      </tr>`;
                    }).join("")}
                    <tr class="total"><td>Total</td><td id="stock-total">${JA.totalAvailable(p, colour)} pcs</td><td id="qty-total">0</td></tr>
                  </tbody>
                </table>
                <div class="between" style="margin-top:12px">
                  <span class="small muted">Order total</span>
                  <strong id="line-total" style="font-family:var(--serif);font-size:1.2rem">${money(0)}</strong>
                </div>
                <p class="hint" id="moq-hint" style="margin-top:6px">Minimum order: ${p.moq} pieces for this style.</p>

                <div class="stack" style="margin-top:14px">
                  <button class="btn btn-block" id="add-cart">Add to cart</button>
                  <div class="row">
                    <a class="btn btn-ghost grow" href="#/customize/${p.id}?colour=${encodeURIComponent(colour)}">Customise</a>
                    <button class="btn btn-ghost grow" id="quote-btn">Request quote</button>
                  </div>
                  ${p.quoteOnly ? `<div class="notice">Bulk pricing for this style is quoted after artwork and quantity review.</div>` : ""}
                </div>
              </div>

              <div class="panel" style="margin-top:14px">
                <div class="small"><strong>Private by design.</strong> Your company sees only its own orders, artwork and account details.</div>
              </div>
            </div>
          </div>
        </div>
      </section>`;

    return {
      html,
      mount(root) {
        const inputs = [...root.querySelectorAll(".qty-input")];
        const totalEl = root.querySelector("#qty-total");
        const lineEl = root.querySelector("#line-total");
        const hint = root.querySelector("#moq-hint");

        const current = () => {
          const out = {};
          inputs.forEach(i => { const v = Math.max(0, Math.min(Number(i.value) || 0, Number(i.max) || 0)); out[i.dataset.size] = v; });
          return out;
        };
        const totalQty = (sizesObj) => Object.values(sizesObj).reduce((a, b) => a + b, 0);

        const refresh = () => {
          const s = current();
          const qty = totalQty(s);
          totalEl.textContent = qty;
          lineEl.textContent = money(qty * (p.price || 0));
          if (qty > 0 && qty < p.moq) {
            hint.textContent = `Add ${p.moq - qty} more to reach the ${p.moq}-piece minimum.`;
            hint.style.color = "#93651c";
          } else {
            hint.textContent = `Minimum order: ${p.moq} pieces for this style.`;
            hint.style.color = "";
          }
        };

        inputs.forEach(i => i.addEventListener("input", () => {
          const max = Number(i.max) || 0;
          if (Number(i.value) > max) i.value = max;
          if (Number(i.value) < 0) i.value = 0;
          refresh();
        }));

        const add = (mode) => {
          const s = current();
          const qty = totalQty(s);
          if (!qty) { JA.toast("Enter at least one size quantity.", true); return; }
          if (qty < p.moq) { JA.toast(`Minimum order is ${p.moq} pieces.`, true); return; }
          for (const [size, n] of Object.entries(s)) {
            if (n > JA.available(p, colour, size)) { JA.toast(`Only ${JA.available(p, colour, size)} available in ${size}.`, true); return; }
          }
          const r = JA.addToCart({ productId: p.id, colour, sizes: s, mode });
          if (!r.ok) { JA.toast(r.msg, true); return; }
          JA.toast(mode === "quote" ? "Quote request added to cart." : "Added to cart.");
          location.hash = "#/cart";
        };

        const addBtn = root.querySelector("#add-cart");
        if (addBtn) addBtn.addEventListener("click", () => add("order"));
        const quoteBtn = root.querySelector("#quote-btn");
        if (quoteBtn) quoteBtn.addEventListener("click", () => add("quote"));

        const orderNow = q.get("order") === "1";
        if (orderNow && addBtn) addBtn.scrollIntoView({ behavior: "smooth", block: "center" });

        root.querySelectorAll("[data-gallery-src]").forEach(btn => btn.addEventListener("click", () => {
          const main = root.querySelector("#pd-image");
          if (!main) return;
          main.src = btn.dataset.gallerySrc;
          main.classList.toggle("is-photo", btn.dataset.galleryPhoto === "1");
          root.querySelectorAll("[data-gallery-src]").forEach(x => x.classList.toggle("active", x === btn));
        }));
        refresh();
      }
    };
  };

  /* ---------------- Cart ---------------- */
  JA.views.cart = function () {
    const lines = JA.cartLines();
    const totals = JA.orderTotals(JA.cartSubtotal());
    const hasQuote = lines.some(l => l.mode === "quote");

    const html = `
      <section class="section">
        <div class="container">
          <div class="page-head"><div><div class="eyebrow">Your selection</div><h1>Shopping cart</h1></div>
            <a class="btn btn-ghost btn-sm" href="#/store">Continue shopping</a></div>
          ${lines.length ? `
          <div class="cart-layout">
            <div class="panel">
              ${lines.map(l => `
                <div class="cart-line">
                  <div class="cart-thumb"><img class="${JA.isProductPhoto(l.img) ? "is-photo" : ""}" src="${l.img}" alt="${esc(l.product.name)}" /></div>
                  <div class="cart-info">
                    <h4>${esc(l.product.name)}</h4>
                    <div class="small muted">${esc(l.product.code)} · ${esc(l.colour)} · ${esc(l.product.category)} ${l.mode === "quote" ? "· quote request" : ""}</div>
                    <div class="cart-size-row">${Object.entries(l.sizes).map(([s, n]) => `<span class="size-pill">${esc(s)} × ${n}</span>`).join("")}</div>
                    ${l.designId ? `<div class="small" style="margin-top:6px;color:#9c7c3f">Custom design attached</div>` : ""}
                    <div class="row" style="margin-top:8px">
                      <button class="btn btn-ghost btn-sm" data-remove="${l.id}">Remove</button>
                    </div>
                  </div>
                  <div class="right"><strong>${money(l.lineTotal)}</strong><div class="small muted">${l.qty} pcs</div></div>
                </div>`).join("")}
            </div>
            <aside class="panel">
              <div class="panel-head"><h2>Order summary</h2><span class="badge gold">${JA.cartCount()} pcs</span></div>
              <div class="summary-row"><span>Subtotal</span><span>${money(totals.subtotal)}</span></div>
              <div class="summary-row"><span>GST (${JA.state.settings.taxRate}%)</span><span>${money(totals.tax)}</span></div>
              <div class="summary-row"><span>Shipping</span><span>${totals.shipping ? money(totals.shipping) : "Included"}</span></div>
              <div class="summary-row total"><span>Total</span><span>${money(totals.total)}</span></div>
              ${hasQuote ? `<div class="notice" style="margin:12px 0">Some items are quote requests. Final pricing is confirmed by our team before payment.</div>` : ""}
              <a class="btn btn-block" href="#/checkout" style="margin-top:12px">${hasQuote ? "Request quote / checkout" : "Proceed to checkout"}</a>
              <div class="hint" style="margin-top:10px">Stock is reserved when your order is confirmed. Taxes and shipping are calculated from live settings.</div>
            </aside>
          </div>` : `
          <div class="empty-state">
            <div class="empty-icon">◇</div><h3>Your cart is empty</h3>
            <p>Browse the collection and add your first style.</p>
            <a class="btn" href="#/store">Explore the collection</a>
          </div>`}
        </div>
      </section>`;

    return {
      html,
      mount(root) {
        root.querySelectorAll("[data-remove]").forEach(b => b.addEventListener("click", () => {
          JA.removeCart(b.dataset.remove);
          JA.render();
          JA.toast("Item removed.");
        }));
      }
    };
  };

  /* ---------------- Checkout ---------------- */
  JA.views.checkout = function () {
    const u = JA.user();
    if (!u) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Please sign in to checkout</h3><a class="btn" href="#/login">Login</a></div></div></section>` };
    const lines = JA.cartLines();
    if (!lines.length) location.hash = "#/cart";
    const totals = JA.orderTotals(JA.cartSubtotal());
    const st = JA.state.settings;
    const advanceApplies = st.advance.enabled && totals.total >= st.advance.threshold;
    const advanceDue = advanceApplies ? Math.round(totals.total * st.advance.percent / 100) : totals.total;
    const payLabel = "Pay Now · " + money(advanceDue);

    const html = `
      <section class="section">
        <div class="container">
          <div class="page-head"><div><div class="eyebrow">Secure checkout</div><h1>Review &amp; confirm</h1></div>
            <div class="small muted">${esc(u.company)}</div></div>
          <div class="steps">
            <span class="step done"><b>1</b> Select</span><span class="step done"><b>2</b> Customise</span>
            <span class="step active"><b>3</b> Review</span><span class="step"><b>4</b> Confirm</span>
          </div>
          <form id="checkout-form" class="cart-layout">
            <div class="stack">
              <div class="panel">
                <div class="panel-head"><h2>Company &amp; delivery</h2><span class="badge gold">Required</span></div>
                <div class="form-grid">
                  <div class="field"><label>Company name *</label><input class="input" name="company" required value="${esc(u.company)}" /></div>
                  <div class="field"><label>Contact person *</label><input class="input" name="contact" required value="${esc(u.name)}" /></div>
                  <div class="field"><label>Email *</label><input class="input" type="email" name="email" required value="${esc(u.email)}" /></div>
                  <div class="field"><label>Mobile *</label><input class="input" name="mobile" required value="${esc(u.mobile || "")}" /></div>
                  <div class="field"><label>GSTIN (optional)</label><input class="input" name="gstin" value="${esc(u.gstin || "")}" placeholder="27AABCD1234E1Z9" /></div>
                  <div class="field"><label>PIN code *</label><input class="input" name="pin" required maxlength="6" inputmode="numeric" value="${(u.delivery || "").match(/\b(\d{6})\b\s*$/)?.[1] || ""}" /></div>
                </div>
                <div class="field" style="margin-top:12px"><label>Delivery address *</label><textarea class="textarea" name="address" required>${esc(u.delivery || "")}</textarea></div>
                <div class="row" style="margin-top:10px">
                  <button type="button" class="btn btn-ghost btn-sm" id="check-pin">Check serviceability</button>
                  <span class="small" id="pin-status"></span>
                </div>
              </div>

              <div class="panel">
                <div class="panel-head"><h2>Payment</h2><span class="badge gold">Razorpay Secure</span></div>
                <div class="stack">
                  <label class="check"><input type="radio" name="paymode" value="pay" checked /> Pay now — UPI, Credit Card, Debit Card or Net Banking</label>
                  <label class="check"><input type="radio" name="paymode" value="quote" /> Request quote (bulk / customised order)</label>
                </div>
                ${advanceApplies ? `<div class="notice" style="margin-top:10px">Advance payment: ${st.advance.percent}% (${money(advanceDue)}) on orders above ${money(st.advance.threshold)}. Balance due before dispatch.</div>` : ""}
                <div class="bank-transfer" style="margin-top:14px">
                  <div class="label">Bank transfer details</div>
                  <div class="bank-grid">
                    <span>Bank Name</span><strong>${esc(st.bank.bankName)}</strong>
                    <span>Account Number</span><strong>${esc(st.bank.accountNumber)}</strong>
                    <span>IFSC Code</span><strong>${esc(st.bank.ifsc)}</strong>
                    <span>Account Holder’s Name</span><strong>${esc(st.bank.holder)}</strong>
                  </div>
                </div>
                <div class="hint" style="margin-top:10px">Payments are processed by Razorpay Standard Checkout. Card and UPI details are entered on Razorpay’s secure checkout and are never stored on this website. Your order is confirmed automatically after the server verifies the captured payment.</div>
              </div>

              <div class="panel">
                <div class="panel-head"><h2>Items</h2><span class="small muted">${JA.cartCount()} pcs</span></div>
                ${lines.map(l => `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)">
                  <div class="small"><strong>${esc(l.product.name)}</strong> · ${esc(l.colour)}<br/><span class="muted">${Object.entries(l.sizes).map(([s, n]) => s + "×" + n).join(", ")}</span></div>
                  <div class="small right">${money(l.lineTotal)}</div>
                </div>`).join("")}
              </div>
            </div>

            <aside class="panel">
              <div class="panel-head"><h2>Summary</h2><span class="badge gold">${esc(u.company)}</span></div>
              <div class="summary-row"><span>Subtotal</span><span>${money(totals.subtotal)}</span></div>
              <div class="summary-row"><span>GST (${st.taxRate}%)</span><span>${money(totals.tax)}</span></div>
              <div class="summary-row"><span>Shipping</span><span>${totals.shipping ? money(totals.shipping) : "Included"}</span></div>
              <div class="summary-row total"><span>Total</span><span>${money(totals.total)}</span></div>
              <button class="btn btn-block" type="submit" id="checkout-submit" style="margin-top:14px">${payLabel}</button>
              <div class="hint" style="margin-top:10px">Company name is mandatory on quotations, invoices and design approval files.</div>
            </aside>
          </form>
        </div>
      </section>`;

    return {
      html,
      mount(root) {
        const form = root.querySelector("#checkout-form");
        const pin = form.querySelector("[name=pin]");
        const status = root.querySelector("#pin-status");
        const submitBtn = root.querySelector("#checkout-submit");
        const updateSubmit = () => {
          const pm = form.querySelector("[name=paymode]:checked");
          if (submitBtn) submitBtn.textContent = pm && pm.value === "quote" ? "Request quote" : payLabel;
        };
        form.querySelectorAll("[name=paymode]").forEach(r => r.addEventListener("change", updateSubmit));
        updateSubmit();
        root.querySelector("#check-pin").addEventListener("click", () => {
          if (JA.pinServiceable(pin.value)) { status.textContent = "✓ Serviceable — delivery available."; status.style.color = "#2f6b45"; }
          else { status.textContent = "✕ Not serviceable yet — try another PIN."; status.style.color = "#a33a35"; }
        });

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const data = Object.fromEntries(fd.entries());
          if (!data.company.trim()) { JA.toast("Company name is required.", true); return; }
          if (!JA.pinServiceable(data.pin)) { JA.toast("Enter a serviceable 6-digit PIN code.", true); return; }
          if (!JA.cartLines().length) { JA.toast("Your cart is empty.", true); return; }

          for (const l of JA.cartLines()) {
            for (const [size, n] of Object.entries(l.sizes)) {
              if (n > JA.available(l.product, l.colour, size)) {
                JA.toast(`Stock changed: only ${JA.available(l.product, l.colour, size)} left in ${l.product.name} / ${size}.`, true);
                return;
              }
            }
          }

          const mode = data.paymode;
          const subtotal = JA.cartSubtotal();
          const t = JA.orderTotals(subtotal);
          const advanceApplies = st.advance.enabled && t.total >= st.advance.threshold;
          const dueNow = advanceApplies ? Math.round(t.total * st.advance.percent / 100) : t.total;

          const order = {
            id: JA.nextId("JA-" + new Date().getFullYear()),
            userId: u.id, company: data.company.trim(), contact: data.contact.trim(),
            email: data.email.trim(), mobile: data.mobile.trim(), gstin: data.gstin.trim(),
            address: data.address.trim(), pin: data.pin.trim(),
            items: JA.cartLines().map(l => ({
              productId: l.productId, name: l.product.name, code: l.product.code,
              colour: l.colour, sizes: { ...l.sizes }, unitPrice: l.product.price,
              designId: l.designId || null, mode: l.mode
            })),
            subtotal: t.subtotal, tax: t.tax, shipping: t.shipping, total: t.total,
            mode, paymentStatus: "Pending", status: mode === "quote" ? "Order Received" : "Awaiting Payment",
            paymentMethod: mode === "pay" ? "Razorpay Secure Checkout" : "Quote",
            paymentGateway: mode === "pay" ? "Razorpay" : "Quote",
            paymentId: null, amountPaid: 0, amountRefunded: 0, paymentLookupKey: null, paymentProviderOrderId: null,
            dueNow, advanceApplies,
            createdAt: JA.today(), stockDeducted: false,
            timeline: [{ at: JA.today(), text: "Order created" }]
          };

          if (mode === "quote") {
            order.status = "Order Received";
            JA.state.orders.unshift(order);
            JA.state.cart = [];
            JA.save();
            location.hash = "#/order/" + order.id;
            setTimeout(() => JA.toast("Quote request submitted."), 200);
            return;
          }

          JA.state.orders.unshift(order);
          JA.state.cart = [];
          JA.save();
          JA.startPayment(order, () => { location.hash = "#/order/" + order.id; });
        });
      }
    };
  };

  /* ---------------- Secure gateway ---------------- */
  /* Razorpay Standard Checkout lives in payments.js. This wrapper keeps existing call sites working.
     The browser never marks an order paid — only a server-verified, captured payment does. */
  JA.startPayment = function (order, done) {
    if (JA.payments && typeof JA.payments.startPayment === "function") return JA.payments.startPayment(order, done);
    JA.toast("Online payments are unavailable right now. Your order is saved as Awaiting Payment.", true);
  };

  /* ---------------- Orders ---------------- */
  JA.views.orders = function () {
    const u = JA.user();
    if (!u) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Sign in to view orders</h3><a class="btn" href="#/login">Login</a></div></div></section>` };
    const list = JA.state.orders.filter(o => o.userId === u.id);
    return {
      html: `
        <section class="section"><div class="container">
          <div class="page-head"><div><div class="eyebrow">Account</div><h1>My orders</h1></div><a class="btn btn-ghost btn-sm" href="#/store">Shop again</a></div>
          ${list.length ? `<div class="stack">${list.map(o => `
            <div class="panel">
              <div class="between wrap">
                <div><strong>${esc(o.id)}</strong> <span class="small muted">· ${JA.fmtDate(o.createdAt)}</span><br/>
                  <span class="small muted">${esc(o.company)} · ${o.items.reduce((n, i) => n + Object.values(i.sizes).reduce((a, b) => a + b, 0), 0)} pcs · ${money(o.total)}</span></div>
                <div class="row wrap">${JA.badge(o.status)} ${JA.badge(o.paymentStatus)}<a class="btn btn-sm btn-ghost" href="#/order/${o.id}">View</a></div>
              </div>
            </div>`).join("")}</div>` : `<div class="empty-state"><div class="empty-icon">◇</div><h3>No orders yet</h3><p>Your confirmed orders will appear here.</p><a class="btn" href="#/store">Start an order</a></div>`}
        </div></section>`
    };
  };

  JA.views.order = function (q, id) {
    const u = JA.user();
    const o = JA.state.orders.find(x => x.id === id);
    if (!o) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Order not found</h3><a class="btn" href="#/orders">My orders</a></div></div></section>` };
    if (!u || (o.userId !== u.id && !JA.isAdmin())) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Not authorised</h3><p>This order belongs to another company account.</p></div></div></section>` };

    const lines = o.items.map(it => {
      const design = it.designId ? JA.design(it.designId) : null;
      return `
        <tr>
          <td><strong>${esc(it.name)}</strong><br/><span class="small muted">${esc(it.code)} · ${esc(it.colour)}${design ? " · custom design" : ""}</span></td>
          <td>${Object.entries(it.sizes).map(([s, n]) => `${esc(s)}×${n}`).join("<br/>")}</td>
          <td>${money(it.unitPrice)}</td>
          <td class="right">${money(it.unitPrice * Object.values(it.sizes).reduce((a, b) => a + b, 0))}</td>
        </tr>`;
    }).join("");

    const isPayOrder = o.mode !== "quote";
    const paidAmount = Number(o.amountPaid) || 0;
    const refundedAmount = Number(o.amountRefunded) || 0;
    const balanceDue = Math.max(0, (Number(o.total) || 0) - paidAmount);
    const canPay = isPayOrder && ["Pending", "Partially Paid", "Failed"].includes(o.paymentStatus) && !["Cancelled", "Shipped", "Delivered"].includes(o.status);
    const payBtnLabel = o.paymentStatus === "Partially Paid"
      ? "Pay balance" + (balanceDue > 0 ? " · " + money(balanceDue) : "")
      : (o.paymentStatus === "Pending" ? "Pay now" : "Retry payment");
    const advanceDueNow = o.advanceApplies && o.paymentStatus === "Pending" && Number(o.dueNow) > 0 && Number(o.dueNow) < Number(o.total);

    return {
      html: `
        <section class="section"><div class="container">
          <div class="page-head"><div><div class="eyebrow">Order ${esc(o.id)}</div><h1>${esc(o.status)}</h1>
            <div class="row">${JA.badge(o.paymentStatus)}<span class="small muted">Placed ${JA.fmtDateTime(o.createdAt)}</span></div></div>
            <div class="row"><button class="btn btn-ghost btn-sm" id="invoice-btn">Invoice PDF</button><a class="btn btn-ghost btn-sm" href="#/orders">All orders</a></div></div>
          <div class="cart-layout">
            <div class="stack">
              <div class="panel">
                <div class="panel-head"><h2>Items</h2><span class="badge gold">${esc(o.company)}</span></div>
                <div class="table-wrap" style="border:0"><table class="data" style="min-width:480px">
                  <thead><tr><th>Product</th><th>Size / qty</th><th>Price</th><th class="right">Total</th></tr></thead>
                  <tbody>${lines}</tbody>
                </table></div>
              </div>
              <div class="panel"><div class="panel-head"><h2>Delivery &amp; billing</h2></div>
                <div class="small"><strong>${esc(o.company)}</strong><br/>${esc(o.contact)} · ${esc(o.email)} · ${esc(o.mobile)}<br/>${esc(o.address)}${o.address && o.address.includes(o.pin) ? "" : " — " + esc(o.pin)}${o.gstin ? `<br/>GSTIN ${esc(o.gstin)}` : ""}</div>
              </div>
              <div class="panel"><div class="panel-head"><h2>Timeline</h2></div>
                <div class="stack" style="gap:8px">${o.timeline.map(t => `<div class="through small"><span class="muted">${JA.fmtDateTime(t.at)}</span> — ${esc(t.text)}</div>`).join("")}</div>
              </div>
            </div>
            <aside class="stack">
              <div class="panel">
                <div class="panel-head"><h2>Summary</h2></div>
                <div class="summary-row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
                <div class="summary-row"><span>GST</span><span>${money(o.tax)}</span></div>
                <div class="summary-row"><span>Shipping</span><span>${o.shipping ? money(o.shipping) : "Included"}</span></div>
                <div class="summary-row total"><span>Total</span><span>${money(o.total)}</span></div>
                ${advanceDueNow ? `<div class="summary-row small muted"><span>Advance due now</span><span>${money(o.dueNow)}</span></div>` : ""}
                ${paidAmount > 0 ? `<div class="summary-row small"><span>Verified paid</span><span>${money(paidAmount)}</span></div>` : ""}
                ${refundedAmount > 0 ? `<div class="summary-row small muted"><span>Refunded</span><span>${money(refundedAmount)}</span></div>` : ""}
                ${o.paymentStatus === "Partially Paid" && balanceDue > 0 ? `<div class="summary-row total"><span>Balance due</span><span>${money(balanceDue)}</span></div>` : ""}
              </div>
              ${isPayOrder ? `<div class="panel">
                <div class="panel-head"><h2>Payment</h2>${JA.badge(o.paymentStatus)}</div>
                <div class="summary-row"><span>Order total</span><span>${money(o.total)}</span></div>
                ${paidAmount > 0 ? `<div class="summary-row"><span>Verified paid</span><span>${money(paidAmount)}</span></div>` : ""}
                ${refundedAmount > 0 ? `<div class="summary-row"><span>Refunded</span><span>${money(refundedAmount)}</span></div>` : ""}
                ${balanceDue > 0 && paidAmount > 0 ? `<div class="summary-row total"><span>Balance due</span><span>${money(balanceDue)}</span></div>` : ""}
                ${o.paymentId ? `<div class="pay-ref"><span>Payment ID</span><code>${esc(o.paymentId)}</code></div>` : ""}
                ${o.paymentMethod ? `<div class="small muted" style="margin-top:6px">Method: ${esc(o.paymentMethod)}${o.paymentGateway ? " · " + esc(o.paymentGateway) : ""}</div>` : ""}
                ${o.paymentStatus === "Pending" ? `<div class="hint" style="margin-top:8px">No verified payment yet. Complete payment to confirm this order.</div>` : ""}
                ${o.paymentStatus === "Partially Paid" ? `<div class="hint" style="margin-top:8px">Advance received. Pay the balance before dispatch.</div>` : ""}
                ${o.paymentStatus === "Paid" ? `<div class="hint" style="margin-top:8px">Payment captured and verified by the payment server.</div>` : ""}
              </div>` : ""}
              <div class="panel">
                <button class="btn btn-block" id="repeat-btn">Repeat order</button>
                ${canPay ? `<button class="btn btn-ghost btn-block" id="retry-pay" style="margin-top:8px">${payBtnLabel}</button>` : ""}
                ${!o.stockDeducted && !["Shipped", "Delivered", "Cancelled"].includes(o.status) ? `<button class="btn btn-ghost btn-block" id="cancel-btn" style="margin-top:8px">Cancel order</button>` : ""}
              </div>
            </aside>
          </div>
        </div></section>`,
      mount(root) {
        /* Reconcile with the payment server (webhooks may have confirmed or refunded after the last local save). */
        if (isPayOrder && o.paymentLookupKey && JA.payments && typeof JA.payments.syncOrder === "function") {
          JA.payments.syncOrder(o).then(r => {
            if (r && r.changed) {
              JA.toast(r.refundChanged ? "Refund updated from the payment server." : "Payment status updated from the payment server.");
              JA.render();
            }
          }).catch(() => { /* offline or backend not available — local verified state remains */ });
        }
        const inv = () => {
          const s = JA.state.settings.seller;
          const rows = o.items.flatMap(it => Object.entries(it.sizes).map(([size, n]) =>
            `${it.name} | ${it.colour} | ${size} x ${n} | ${money(it.unitPrice * n)}`));
          const lines = [
            `Invoice: ${o.id}`,
            `Date: ${JA.fmtDate(o.createdAt)}`,
            `## Bill to`,
            `${o.company}`,
            `${o.contact} | ${o.email} | ${o.mobile}`,
            `${o.address} - ${o.pin}`,
            `${o.gstin ? "GSTIN: " + o.gstin : "GSTIN: not provided"}`,
            `## Items`,
            ...rows,
            `## Totals`,
            `Subtotal: ${money(o.subtotal)}`,
            `GST: ${money(o.tax)}`,
            `Shipping: ${o.shipping ? money(o.shipping) : "Included"}`,
            `Total: ${money(o.total)}`,
            `Payment status: ${o.paymentStatus}`,
            o.paymentId ? `Payment ID: ${o.paymentId}` : "",
            `## Seller`,
            `${s.legalName}`,
            `GSTIN ${s.gstin}`,
            `${s.address}`,
            s.email ? `Email: ${s.email}` : "",
            s.phone ? `Phone: ${s.phone}` : ""
          ].filter(Boolean);
          JA.downloadPdf({ title: "JOHN AXEN", subtitle: "Tax invoice (demo)", lines, footer: "This is a demo invoice generated from local app data." }, `Invoice-${o.id}.pdf`);
        };
        const ib = root.querySelector("#invoice-btn"); if (ib) ib.addEventListener("click", inv);
        const rb = root.querySelector("#repeat-btn");
        if (rb) rb.addEventListener("click", () => {
          o.items.forEach(it => JA.addToCart({ productId: it.productId, colour: it.colour, sizes: it.sizes, designId: it.designId, mode: it.mode }));
          JA.toast("Items added to cart.");
          location.hash = "#/cart";
        });
        const pb = root.querySelector("#retry-pay");
        if (pb) pb.addEventListener("click", () => JA.startPayment(o, () => JA.render()));
        const cb = root.querySelector("#cancel-btn");
        if (cb) cb.addEventListener("click", () => {
          const hasVerifiedPayment = paidAmount > 0 || ["Paid", "Partially Paid"].includes(o.paymentStatus);
          const msg = hasVerifiedPayment
            ? "This order has a verified payment. Cancelling only stops fulfilment — any refund must be processed by the admin from Payment Management. Cancel this order?"
            : "Cancel this order? Reserved stock will be released.";
          if (!confirm(msg)) return;
          o.status = "Cancelled";
          o.timeline.push({ at: JA.today(), text: "Cancelled by " + (JA.user() ? JA.user().name : "user") });
          JA.save();
          if (JA.payments && typeof JA.payments.cancelOrder === "function") JA.payments.cancelOrder(o.id);
          JA.toast(hasVerifiedPayment ? "Order cancelled. Contact the admin if a refund is due." : "Order cancelled.");
          JA.render();
        });
      }
    };
  };

  /* ---------------- Account ---------------- */
  JA.views.account = function () {
    const u = JA.user();
    if (!u) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Sign in to manage your company</h3><a class="btn" href="#/login">Login</a></div></div></section>` };
    return {
      html: `
        <section class="section"><div class="container" style="max-width:900px">
          <div class="page-head"><div><div class="eyebrow">${JA.roleLabel(u.role)}</div><h1>Company &amp; account</h1></div><a class="btn btn-ghost btn-sm" href="#/orders">My orders</a></div>
          <form class="panel" id="account-form">
            <div class="form-grid">
              <div class="field"><label>Contact person</label><input class="input" name="name" value="${esc(u.name)}" required /></div>
              <div class="field"><label>Company name (mandatory)</label><input class="input" name="company" value="${esc(u.company)}" required /></div>
              <div class="field"><label>Email</label><input class="input" name="email" value="${esc(u.email)}" readonly /></div>
              <div class="field"><label>Mobile</label><input class="input" name="mobile" value="${esc(u.mobile || "")}" /></div>
              <div class="field"><label>GSTIN (optional)</label><input class="input" name="gstin" value="${esc(u.gstin || "")}" /></div>
              <div class="field"><label>Account role</label><input class="input" value="${JA.roleLabel(u.role)}" readonly /></div>
            </div>
            <div class="field" style="margin-top:12px"><label>Billing address</label><textarea class="textarea" name="billing">${esc(u.billing || "")}</textarea></div>
            <div class="field" style="margin-top:12px"><label>Delivery address</label><textarea class="textarea" name="delivery">${esc(u.delivery || "")}</textarea></div>
            <div class="row" style="margin-top:14px"><button class="btn" type="submit">Save details</button><span class="small muted">Shown on quotations, invoices and approval PDFs.</span></div>
          </form>
        </div></section>`,
      mount(root) {
        root.querySelector("#account-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target).entries());
          if (!fd.company.trim()) { JA.toast("Company name is required.", true); return; }
          Object.assign(u, { name: fd.name.trim(), company: fd.company.trim(), mobile: fd.mobile.trim(), gstin: fd.gstin.trim(), billing: fd.billing.trim(), delivery: fd.delivery.trim() });
          JA.save();
          JA.toast("Company details saved.");
          JA.render();
        });
      }
    };
  };

  /* ---------------- Contact ---------------- */
  JA.views.contact = function () {
    const s = JA.state.settings.seller;
    const tel = JA.phoneHref(s.phone);
    const mail = JA.mailHref(s.email);

    return {
      html: `
        <section class="section">
          <div class="container">
            <div class="contact-head">
              <div class="eyebrow">Contact us</div>
              <h1>Speak to the John Axen team</h1>
              <p class="muted">Corporate orders, bulk pricing, artwork approvals and vendor enquiries — we reply within one working day.</p>
            </div>

            <div class="contact-layout">
              <div class="contact-cards">
                <div class="contact-card">
                  <span class="contact-label">Company</span>
                  <strong class="contact-company">${esc(s.legalName)}</strong>
                  <span class="contact-sub">GSTIN ${esc(s.gstin)}</span>
                </div>

                <a class="contact-card contact-link" href="${tel}" aria-label="Call ${esc(s.phone)}">
                  <span class="contact-label">Call us</span>
                  <strong class="contact-phone">${esc(s.phone)}</strong>
                  <span class="contact-sub">Tap to call · Mon–Sat, 10am–7pm IST</span>
                </a>

                <a class="contact-card contact-link" href="${mail}" aria-label="Email ${esc(s.email)}">
                  <span class="contact-label">Email</span>
                  <strong class="contact-email">${esc(s.email)}</strong>
                  <span class="contact-sub">Quotes, artwork and invoices</span>
                </a>

                <div class="contact-card">
                  <span class="contact-label">Registered office</span>
                  <strong class="contact-address">${esc(s.address)}</strong>
                </div>
              </div>

              <form class="panel contact-form" id="contact-form">
                <div class="panel-head"><h2>Send an enquiry</h2><span class="badge gold">24h reply</span></div>
                <div class="form-grid">
                  <div class="field"><label>Your name *</label><input class="input" name="name" required autocomplete="name" /></div>
                  <div class="field"><label>Company *</label><input class="input" name="company" required autocomplete="organization" /></div>
                  <div class="field"><label>Email *</label><input class="input" name="email" type="email" required autocomplete="email" /></div>
                  <div class="field"><label>Mobile</label><input class="input" name="mobile" inputmode="tel" autocomplete="tel" /></div>
                </div>
                <div class="field" style="margin-top:12px"><label>What do you need?</label><textarea class="textarea" name="message" rows="4" placeholder="Styles, quantities, branding method and delivery city"></textarea></div>
                <button class="btn btn-block" type="submit" style="margin-top:12px">Send enquiry</button>
                <p class="hint" style="margin-top:10px">Prefer to talk? Call <a class="link" href="${tel}">${esc(s.phone)}</a> or email <a class="link" href="${mail}">${esc(s.email)}</a>.</p>
              </form>
            </div>
          </div>
        </section>`,
      mount(root) {
        const form = root.querySelector("#contact-form");
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(form).entries());
          if (!fd.name.trim() || !fd.company.trim() || !fd.email.trim()) {
            JA.toast("Name, company and email are required.", true);
            return;
          }
          JA.toast("Thank you — your enquiry is noted. Our team will call you shortly.");
          form.reset();
        });
      }
    };
  };

  /* ---------------- Auth views ---------------- */
  JA.views.login = function () {
    const html = `
      <section class="auth-wrap">
        <div class="auth-visual">
          <div class="auth-visual-brand">${JA.brandLockup({ size: "lg" })}</div>
          <div><div class="eyebrow" style="color:#e4c88e">Private company accounts</div><h2>Private accounts for companies that order with confidence.</h2></div>
          <p class="small" style="color:#b9b2a4">Your orders, artwork and pricing stay inside your company account.</p>
        </div>
        <div class="auth-form">
          <div class="auth-card">
            <div class="auth-brand">${JA.brandLockup({ dark: true, size: "lg", href: null })}</div>
            <div class="eyebrow">Welcome back</div><h1 style="font-size:2rem;margin-bottom:16px">Login</h1>
            <form id="login-form">
              <div class="field"><label>Email</label><input class="input" name="email" type="email" required autocomplete="email" /></div>
              <div class="field"><label>Password</label><input class="input" name="password" type="password" required autocomplete="current-password" /></div>
              <button class="btn btn-block" type="submit">Login</button>
              <div class="between"><button type="button" class="btn-link" id="forgot">Forgot password?</button><a class="small link" href="#/register">Create account</a></div>
            </form>
            <div class="demo-box">
              <strong>Demo accounts</strong><br/>
              Customer: <code>buyer@demo.in</code> / <code>demo123</code><br/>
              Admin: <code>admin@johnaxen.app</code> / <code>admin123</code><br/>
              Inventory: <code>inventory@johnaxen.app</code> / <code>inventory123</code><br/>
              Sales: <code>sales@johnaxen.app</code> / <code>sales123</code><br/>
              Vendor: <code>vendor@stitchcraft.in</code> / <code>vendor123</code>
            </div>
          </div>
        </div>
      </section>`;

    return {
      html,
      mount(root) {
        root.querySelector("#login-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const r = JA.login(fd.email, fd.password);
          if (!r.ok) {
            JA.toast(r.msg, true);
            if (r.needsVerify) JA.verifyModal(r.needsVerify, () => { location.hash = "#/login"; JA.render(); });
            return;
          }
          JA.toast("Welcome back, " + r.user.name.split(" ")[0] + ".");
          if (["platform_admin", "inventory", "sales"].includes(r.user.role)) location.hash = "#/admin";
          else if (r.user.role === "vendor") location.hash = "#/vendor";
          else location.hash = "#/store";
          JA.render();
        });
        root.querySelector("#forgot").addEventListener("click", () => {
          JA.openModal("Reset password", `
            <form id="forgot-form" class="stack">
              <div class="field"><label>Account email</label><input class="input" name="email" type="email" required /></div>
              <button class="btn" type="submit">Send reset link</button>
            </form>`, {
            onMount(body) {
              body.querySelector("#forgot-form").addEventListener("submit", (e) => {
                e.preventDefault();
                const r = JA.resetPassword(e.target.email.value);
                JA.closeModal();
                JA.toast(r.msg, !r.ok);
              });
            }
          });
        });
      }
    };
  };

  JA.verifyModal = function (userId, done) {
    JA.openModal("Verify your email", `
      <div class="stack">
        <p class="small muted">We sent a 6-digit code to your email. In this demo the code is <code>123456</code> (no real email is sent).</p>
        <form id="verify-form" class="stack">
          <div class="field"><label>Verification code</label><input class="input" name="code" inputmode="numeric" maxlength="6" required /></div>
          <button class="btn" type="submit">Verify account</button>
        </form>
      </div>`, {
      onMount(body) {
        body.querySelector("#verify-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const r = JA.verify(userId, e.target.code.value.trim());
          if (!r.ok) { JA.toast(r.msg, true); return; }
          JA.closeModal();
          JA.toast("Email verified. You can log in now.");
          if (done) done();
        });
      }
    });
  };

  JA.views.register = function () {
    return {
      html: `
        <section class="auth-wrap">
          <div class="auth-visual">
            <div class="auth-visual-brand">${JA.brandLockup({ size: "lg" })}</div>
            <div><div class="eyebrow" style="color:#e4c88e">Company accounts</div><h2>One private account. Every order, design and invoice in one place.</h2></div>
            <p class="small" style="color:#b9b2a4">Required: company name, contact person, email, mobile and a secure password.</p>
          </div>
          <div class="auth-form">
            <div class="auth-card">
              <div class="auth-brand">${JA.brandLockup({ dark: true, size: "lg", href: null })}</div>
              <div class="eyebrow">Get started</div><h1 style="font-size:2rem;margin-bottom:16px">Create account</h1>
              <form id="register-form">
                <div class="form-grid">
                  <div class="field"><label>Contact person *</label><input class="input" name="name" required /></div>
                  <div class="field"><label>Company name *</label><input class="input" name="company" required /></div>
                </div>
                <div class="field"><label>Email address *</label><input class="input" name="email" type="email" required /></div>
                <div class="field"><label>Mobile number *</label><input class="input" name="mobile" inputmode="tel" required /></div>
                <div class="form-grid">
                  <div class="field"><label>Password *</label><input class="input" name="password" type="password" minlength="6" required /></div>
                  <div class="field"><label>Confirm password *</label><input class="input" name="confirm" type="password" minlength="6" required /></div>
                </div>
                <button class="btn btn-block" type="submit">Create account</button>
                <div class="center small muted">Already registered? <a class="link" href="#/login">Login</a></div>
              </form>
            </div>
          </div>
        </section>`,
      mount(root) {
        root.querySelector("#register-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const r = JA.register(fd);
          if (!r.ok) { JA.toast(r.msg, true); return; }
          JA.toast("Account created. Verify your email to log in.");
          JA.verifyModal(r.user.id, () => { location.hash = "#/login"; JA.render(); });
        });
      }
    };
  };
})();
