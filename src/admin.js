/* Admin dashboard, inventory, orders, vendor POs, settings, vendor portal */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const esc = JA.escape, money = JA.money;

  const HEX = {
    Ivory: "#efe7d8", Black: "#1b1b1d", Gold: "#b08d57", Navy: "#1f3050", White: "#f7f4ee",
    Olive: "#5b6141", Grey: "#6d6f73", Sky: "#a8c3d8", Beige: "#d9cbb3", Maroon: "#5c2229",
    Green: "#2f5d46", Red: "#8f2f2f", Blue: "#2b4f81", Charcoal: "#33343a", Sand: "#cbb894"
  };
  const hexFor = (n) => HEX[n] || "#9a9488";

  function parseColours(str) {
    return String(str || "").split(",").map(s => s.trim()).filter(Boolean).map(name => {
      if (name.includes(":")) { const [n, h] = name.split(":"); return { name: n.trim(), hex: (h || "").trim() || hexFor(n.trim()) }; }
      return { name, hex: hexFor(name) };
    });
  }

  function guard() {
    return JA.isAdmin();
  }

  function lowStockCount() {
    const limit = JA.state.settings.lowStock || 25;
    let n = 0;
    JA.state.products.forEach(p => p.colors.forEach(c => p.sizes.forEach(s => {
      if (JA.available(p, c.name, s) < limit) n++;
    })));
    return n;
  }

  function orderQty(o) {
    return o.items.reduce((n, it) => n + Object.values(it.sizes).reduce((a, b) => a + b, 0), 0);
  }

  /* ---------------- Admin shell ---------------- */
  JA.views.admin = function (q) {
    const u = JA.user();
    if (!u) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Sign in to open the dashboard</h3><a class="btn" href="#/login">Login</a></div></div></section>` };
    if (!guard()) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Not authorised</h3><p>This dashboard is limited to authorised staff.</p><a class="btn" href="#/store">Back to shop</a></div></div></section>` };

    const tabs = [
      ["overview", "Overview"], ["products", "Products"], ["inventory", "Inventory"],
      ["orders", "Orders"], ["vendors", "Vendor POs"], ["ai", "AI Studio"], ["settings", "Settings"]
    ];
    const tabPermission = {
      overview: "admin",
      products: "products",
      inventory: "inventory",
      orders: "orders",
      vendors: "vendors",
      ai: "admin",
      settings: "settings"
    };
    const allowed = tabs.filter(([key]) => JA.can(tabPermission[key]));
    const requestedTab = q.get("tab") || "overview";
    const tab = allowed.some(([key]) => key === requestedTab) ? requestedTab : "overview";

    let body = "";
    if (tab === "products") body = viewProducts();
    else if (tab === "inventory") body = viewInventory(q);
    else if (tab === "orders") body = viewOrders();
    else if (tab === "vendors") body = viewVendors();
    else if (tab === "ai") body = viewAIStudio();
    else if (tab === "settings") body = viewSettings();
    else body = viewOverview();

    const html = `
      <section class="section"><div class="container">
        <div class="page-head">
          <div><div class="eyebrow">${JA.roleLabel(u.role)} · ${esc(u.company)}</div><h1>Operations dashboard</h1>
            <p class="small muted">Products, size-wise stock, customer orders and vendor purchase orders.</p></div>
          <div class="row"><a class="btn btn-ghost btn-sm" href="#/store">View shop</a><button class="btn btn-sm" id="quick-po">Order from vendor</button></div>
        </div>
        <div class="admin-tabs">
          ${allowed.map(([k, label]) => `<button class="${tab === k ? "active" : ""}" data-tab="${k}">${label}</button>`).join("")}
        </div>
        ${body}
      </div></section>`;

    return {
      html,
      mount(root) {
        root.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { location.hash = "#/admin?tab=" + b.dataset.tab; }));
        const qp = root.querySelector("#quick-po");
        if (qp) qp.addEventListener("click", () => poModal(root));
        if (tab === "products") mountProducts(root);
        if (tab === "inventory") mountInventory(root);
        if (tab === "orders") mountOrders(root);
        if (tab === "vendors") mountVendors(root);
        if (tab === "ai") mountAIStudio(root);
        if (tab === "settings") mountSettings(root);
        if (tab === "overview") mountOverview(root);
      }
    };
  };

  /* ---------------- Overview ---------------- */
  function viewOverview() {
    const s = JA.state;
    const open = s.orders.filter(o => !["Delivered", "Cancelled"].includes(o.status));
    const value = s.orders.filter(o => o.status !== "Cancelled").reduce((n, o) => n + o.total, 0);
    const paid = s.orders.filter(o => ["Paid", "Partially Paid"].includes(o.paymentStatus)).reduce((n, o) => n + (o.paymentStatus === "Partially Paid" ? o.dueNow : o.total), 0);
    const recent = s.orders.slice(0, 5);

    return `
      <div class="kpis">
        <div class="kpi"><span>Active styles</span><strong>${s.products.filter(p => p.status === "active").length}</strong></div>
        <div class="kpi"><span>Low-stock SKUs</span><strong>${lowStockCount()}</strong></div>
        <div class="kpi"><span>Open orders</span><strong>${open.length}</strong></div>
        <div class="kpi"><span>Paid / advance</span><strong>${money(paid)}</strong></div>
      </div>
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>Recent customer orders</h2><a class="btn btn-ghost btn-sm" href="#/admin?tab=orders">All orders</a></div>
        ${recent.length ? `<div class="table-wrap" style="border:0"><table class="data">
          <thead><tr><th>Order</th><th>Company</th><th>Qty</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead>
          <tbody>${recent.map(o => `<tr>
            <td><a class="link" href="#/order/${o.id}">${esc(o.id)}</a></td>
            <td>${esc(o.company)}</td><td>${orderQty(o)}</td><td>${money(o.total)}</td>
            <td>${JA.badge(o.paymentStatus)}</td><td>${JA.badge(o.status)}</td>
          </tr>`).join("")}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No orders yet.</p></div>`}
      </div>
      <div class="panel">
        <div class="panel-head"><h2>Low-stock alerts</h2><span class="badge warn">Below ${s.settings.lowStock} pcs</span></div>
        ${lowStockRows(8)}
      </div>`;
  }
  function mountOverview() {}

  function lowStockRows(limit) {
    const rows = [];
    JA.state.products.forEach(p => p.colors.forEach(c => p.sizes.forEach(size => {
      const av = JA.available(p, c.name, size);
      if (av !== null && av < (JA.state.settings.lowStock || 25)) rows.push({ p, c: c.name, size, av });
    })));
    if (!rows.length) return `<div class="empty-state" style="padding:22px"><p class="small muted">All SKUs are above the low-stock threshold.</p></div>`;
    return `<div class="table-wrap" style="border:0"><table class="data">
      <thead><tr><th>Product</th><th>Colour</th><th>Size</th><th>Available</th></tr></thead>
      <tbody>${rows.slice(0, limit).map(r => `<tr>
        <td>${esc(r.p.name)}<br/><span class="tiny muted">${esc(r.p.code)}</span></td>
        <td>${esc(r.c)}</td><td>${esc(r.size)}</td><td>${JA.badge(r.av + " pcs")}</td></tr>`).join("")}</tbody>
    </table></div>`;
  }

  /* ---------------- Products ---------------- */
  function productAvailableTotal(p) {
    return (p.colors || []).reduce((sum, c) =>
      sum + (p.sizes || []).reduce((n, s) => n + JA.available(p, c.name, s), 0), 0);
  }

  function viewProducts() {
    const fullAdmin = JA.isFullAdmin();
    return `
      <div class="between pm-toolbar" style="margin-bottom:12px">
        <div>
          <p class="small muted" style="margin:0">${JA.state.products.length} styles · manage product details and images</p>
          <p class="tiny muted" style="margin:4px 0 0">JPG, JPEG, PNG, WEBP · max 12 MB · preview before saving${fullAdmin ? "" : " · image changes are Admin/Owner only"}</p>
        </div>
        <button class="btn btn-sm" id="add-product">Add product</button>
      </div>
      <input id="pm-image-input" class="pm-file-input" type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true" />
      <div class="pm-list">
        ${JA.state.products.map(p => {
          const c0 = p.colors[0] && p.colors[0].name;
          const img = JA.productImage(p, c0);
          const hasUploaded = !!(JA.imageStore && JA.imageStore.has(p.id));
          const meta = hasUploaded ? JA.imageStore.getMeta(p.id) : null;
          const available = productAvailableTotal(p);
          const colourDots = p.colors.map(c => `<span class="pm-colour"><span class="swatch" style="background:${c.hex}"></span>${esc(c.name)}</span>`).join("");
          const sizeList = (p.sizes || []).map(s => `<span class="pm-size">${esc(s)}</span>`).join("");
          const imageButtons = fullAdmin
            ? `<button class="btn btn-ghost btn-sm pm-img-btn" data-img-upload="${p.id}" title="Upload a new image for this product">Add / Upload Image</button>
               <button class="btn btn-ghost btn-sm pm-img-btn" data-img-replace="${p.id}" title="Replace this product's image">Change / Replace Image</button>
               <button class="btn btn-ghost btn-sm pm-img-btn danger" data-img-remove="${p.id}" ${hasUploaded ? "" : "disabled"} title="${hasUploaded ? "Remove the uploaded image" : "No uploaded image to remove"}">Remove Image</button>`
            : `<span class="pm-admin-note">Image changes: Admin/Owner only</span>`;
          return `
          <article class="pm-card" data-product-id="${esc(p.id)}">
            <div class="pm-media">
              <div class="pm-thumb">
                <img src="${img}" alt="${esc(p.name)}" loading="lazy" />
                <span class="pm-img-badge ${hasUploaded ? "uploaded" : ""}">${hasUploaded ? "Custom image" : "Default image"}</span>
              </div>
              ${hasUploaded && meta ? `<div class="pm-file-meta" title="${esc(meta.name)}">${esc(meta.name)}</div>` : ""}
            </div>
            <div class="pm-info">
              <div class="pm-head">
                <div>
                  <h3 class="pm-name">${esc(p.name)}</h3>
                  <div class="pm-sub">${esc(p.code)} · ${esc(p.category)} · ${p.quoteOnly ? "Quote only" : money(p.price)} · MOQ ${p.moq} pcs</div>
                </div>
                <span class="pm-status">${p.status === "active" ? JA.badge("Published") : JA.badge("Archived")}</span>
              </div>
              <div class="pm-facts">
                <span><strong>${p.colors.length}</strong> colours</span>
                <span><strong>${(p.sizes || []).length}</strong> sizes</span>
                <span><strong>${available}</strong> available pcs</span>
                <span>Lead time: <strong>${esc(p.lead || "—")}</strong></span>
              </div>
              <div class="pm-colours">${colourDots || `<span class="small muted">No colours</span>`}</div>
              <div class="pm-sizes" aria-label="Sizes">${sizeList || `<span class="small muted">No sizes</span>`}</div>
              <div class="pm-actions">
                <div class="pm-img-actions">${imageButtons}</div>
                <div class="pm-edit-actions">
                  <button class="btn btn-ghost btn-sm" data-edit="${p.id}">Edit</button>
                  <button class="btn btn-ghost btn-sm" data-stock="${p.id}">Stock</button>
                </div>
              </div>
            </div>
          </article>`;
        }).join("")}
      </div>`;
  }

  function mountProducts(root) {
    const open = (id) => productModal(id, root);
    root.querySelector("#add-product").addEventListener("click", () => open(null));
    root.querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", () => open(b.dataset.edit)));
    root.querySelectorAll("[data-stock]").forEach(b => b.addEventListener("click", () => { location.hash = "#/admin?tab=inventory&pid=" + b.dataset.stock; }));

    let pendingImage = null;
    const fileInput = root.querySelector("#pm-image-input");
    const pickImage = (productId, mode) => {
      if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
      pendingImage = { productId, mode };
      fileInput.value = "";
      fileInput.click();
    };
    if (fileInput) {
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        const pending = pendingImage;
        pendingImage = null;
        if (!file || !pending) return;
        const err = JA.imageStore.validateFile(file);
        if (err) { JA.toast(err, true); return; }
        openImagePreview(pending.productId, file, pending.mode);
      });
    }
    root.querySelectorAll("[data-img-upload]").forEach(b => b.addEventListener("click", () => pickImage(b.dataset.imgUpload, "upload")));
    root.querySelectorAll("[data-img-replace]").forEach(b => b.addEventListener("click", () => pickImage(b.dataset.imgReplace, "replace")));
    root.querySelectorAll("[data-img-remove]").forEach(b => b.addEventListener("click", () => { if (!b.disabled) openImageRemove(b.dataset.imgRemove); }));
  }

  function openImagePreview(productId, file, mode) {
    const p = JA.product(productId);
    if (!p) return;
    const previewUrl = URL.createObjectURL(file);
    const title = mode === "replace" ? "Replace product image" : "Upload product image";
    const actionLabel = mode === "replace" ? "Replace Image" : "Save Image";
    const sizeMb = Math.max(0.01, file.size / (1024 * 1024)).toFixed(2);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box"><img src="${previewUrl}" alt="Preview for ${esc(p.name)}" /></div>
        <div class="img-preview-meta">
          <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(p.name)}</h3>
          <p class="small muted" style="margin:0 0 4px"><strong>${esc(file.name || "image")}</strong></p>
          <p class="small muted" style="margin:0 0 12px">${esc(file.type || "image")} · ${sizeMb} MB</p>
          <div class="notice small">This is a preview only. Click <strong>${actionLabel}</strong> to save it for this product. Other products will not change.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn" id="img-save-btn">${actionLabel}</button>
            <button class="btn btn-ghost" id="img-cancel-btn">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal(title, body, {
      onClose() { URL.revokeObjectURL(previewUrl); },
      onMount(m) {
        const saveBtn = m.querySelector("#img-save-btn");
        const cancelBtn = m.querySelector("#img-cancel-btn");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        saveBtn.addEventListener("click", () => {
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
          saveBtn.disabled = true; saveBtn.textContent = "Saving…";
          JA.imageStore.save(productId, file).then(() => {
            p.image = file.name || "uploaded-image";
            JA.save();
            JA.closeModal();
            JA.render();
            JA.toast("Image saved for " + p.name + ".");
          }).catch(err => {
            saveBtn.disabled = false; saveBtn.textContent = actionLabel;
            JA.toast(err && err.message ? err.message : "Could not save image.", true);
          });
        });
      }
    });
  }

  function openImageRemove(productId) {
    const p = JA.product(productId);
    if (!p) return;
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
    const img = JA.productImage(p, p.colors[0] && p.colors[0].name);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box"><img src="${img}" alt="${esc(p.name)}" /></div>
        <div class="img-preview-meta">
          <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(p.name)}</h3>
          <div class="notice small">Remove the uploaded image for this product? The default product image will be shown again. This cannot be undone.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn btn-danger" id="img-remove-confirm">Remove Image</button>
            <button class="btn btn-ghost" id="img-remove-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal("Remove product image", body, {
      onMount(m) {
        const removeBtn = m.querySelector("#img-remove-confirm");
        const cancelBtn = m.querySelector("#img-remove-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        removeBtn.addEventListener("click", () => {
          removeBtn.disabled = true; removeBtn.textContent = "Removing…";
          JA.imageStore.remove(productId).then(() => {
            p.image = "";
            JA.save();
            JA.closeModal();
            JA.render();
            JA.toast("Image removed for " + p.name + ".");
          }).catch(err => {
            removeBtn.disabled = false; removeBtn.textContent = "Remove Image";
            JA.toast(err && err.message ? err.message : "Could not remove image.", true);
          });
        });
      }
    });
  }

  function productModal(id) {
    const p = id ? JA.product(id) : null;
    const isNew = !p;
    const cats = JA.categories;
    const body = `
      <form id="product-form" class="stack">
        <div class="form-grid">
          <div class="field"><label>Product name</label><input class="input" name="name" required value="${p ? esc(p.name) : ""}" /></div>
          <div class="field"><label>Product code</label><input class="input" name="code" required value="${p ? esc(p.code) : "JA-"}" /></div>
          <div class="field"><label>Category</label><select class="select" name="category">${cats.map(c => `<option ${p && p.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="field"><label>Status</label><select class="select" name="status"><option ${p && p.status === "active" ? "selected" : ""}>active</option><option ${p && p.status === "archived" ? "selected" : ""}>archived</option></select></div>
          <div class="field"><label>Price (₹)</label><input class="input" name="price" type="number" min="0" step="1" value="${p ? p.price : 999}" /></div>
          <div class="field"><label>MOQ</label><input class="input" name="moq" type="number" min="1" value="${p ? p.moq : 10}" /></div>
          <div class="field"><label>Lead time</label><input class="input" name="lead" value="${p ? esc(p.lead) : "10–12 days"}" /></div>
          <div class="field"><label>Quote only</label><label class="check" style="padding-top:8px"><input type="checkbox" name="quoteOnly" ${p && p.quoteOnly ? "checked" : ""}/> Hide price</label></div>
        </div>
        <div class="field"><label>Colours (comma separated, optional Name:#hex)</label><input class="input" name="colors" value="${p ? esc(p.colors.map(c => c.name).join(", ")) : "Black, Ivory, Gold"}" /></div>
        <div class="field"><label>Description</label><textarea class="textarea" name="desc">${p ? esc(p.desc) : ""}</textarea></div>
        <div class="notice small">Size sets come from the category. Stock is managed separately in Inventory.</div>
        <button class="btn" type="submit">${isNew ? "Create product" : "Save product"}</button>
      </form>`;

    JA.openModal(isNew ? "Add product" : "Edit " + p.name, body, {
      onMount(form) {
        form.querySelector("#product-form").addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const colours = parseColours(fd.colors);
          if (!colours.length) { JA.toast("Add at least one colour.", true); return; }
          const sizes = JA.sizesFor[fd.category];
           if (isNew) {
            const np = {
              id: JA.uid("p"), code: fd.code.trim(), name: fd.name.trim(), category: fd.category,
              price: Number(fd.price) || 0, quoteOnly: !!fd.quoteOnly, moq: Number(fd.moq) || 1,
              lead: fd.lead.trim(), desc: fd.desc.trim(), status: fd.status,
              colors: colours, sizes, stock: {}, image: ""
            };
            colours.forEach(c => { np.stock[c.name] = {}; sizes.forEach(s => np.stock[c.name][s] = 0); });
             JA.state.products.push(np);
             JA.recordProductHistory(np, "Created");
            JA.logMovement({ productId: np.id, colour: "-", size: "-", delta: 0, note: "Product created" });
            JA.toast("Product created. Add stock in Inventory.");
           } else {
             JA.recordProductHistory(p, "Before edit");
            p.name = fd.name.trim(); p.code = fd.code.trim(); p.category = fd.category;
            p.price = Number(fd.price) || 0; p.quoteOnly = !!fd.quoteOnly; p.moq = Number(fd.moq) || 1;
            p.lead = fd.lead.trim(); p.desc = fd.desc.trim(); p.status = fd.status;
            p.colors = colours; p.sizes = sizes;
            colours.forEach(c => {
              if (!p.stock[c.name]) { p.stock[c.name] = {}; sizes.forEach(s => p.stock[c.name][s] = 0); }
              sizes.forEach(s => { if (p.stock[c.name][s] == null) p.stock[c.name][s] = 0; });
            });
            JA.logMovement({ productId: p.id, colour: "-", size: "-", delta: 0, note: "Product details updated" });
            JA.toast("Product updated.");
           }
           const checked = JA.validateProduct(isNew ? JA.state.products[JA.state.products.length - 1] : p);
           if (!checked.ok) {
             JA.toast("Saved as draft: " + checked.issues[0], true);
             (isNew ? JA.state.products[JA.state.products.length - 1] : p).status = "archived";
           }
           JA.save(); JA.closeModal(); JA.render();
        });
      }
    });
  }

  /* ---------------- Inventory ---------------- */
  function viewInventory(q) {
    const pid = q.get("pid") || (JA.state.products[0] && JA.state.products[0].id);
    const p = JA.product(pid) || JA.state.products[0];
    const colour = q.get("colour") || (p.colors[0] && p.colors[0].name);
    if (!p) return `<div class="empty-state">No products yet.</div>`;

    return `
      <div class="panel" style="margin-bottom:16px">
        <div class="inv-head">
          <div class="inv-thumb"><img src="${JA.productImage(p, colour)}" alt="${esc(p.name)}" /></div>
          <div>
            <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
            <h2 style="font-size:1.25rem;margin:2px 0 4px">${esc(p.name)}</h2>
            <p class="small muted" style="margin:0">Available: <strong>${productAvailableTotal(p)} pcs</strong> · ${p.colors.length} colours · ${(p.sizes || []).length} sizes</p>
          </div>
        </div>
        <div class="form-grid">
          <div class="field"><label>Product</label><select class="select" id="inv-product">${JA.state.products.map(x => `<option value="${x.id}" ${x.id === p.id ? "selected" : ""}>${esc(x.name)} (${esc(x.code)})</option>`).join("")}</select></div>
          <div class="field"><label>Colour</label><select class="select" id="inv-colour">${p.colors.map(c => `<option value="${esc(c.name)}" ${c.name === colour ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
        </div>
        <div class="row wrap" style="margin-top:12px">
          <button class="btn btn-sm" id="save-stock">Save stock</button>
          <button class="btn btn-ghost btn-sm" id="export-csv">Export CSV</button>
          <label class="btn btn-ghost btn-sm" for="import-csv">Import CSV</label>
          <input id="import-csv" type="file" accept=".csv,text/csv" class="hidden" />
        </div>
      </div>

      <div class="table-wrap" style="margin-bottom:18px"><table class="data">
        <thead><tr><th>Size</th><th>On hand</th><th>Reserved</th><th>Available</th><th>New on hand</th></tr></thead>
        <tbody>${p.sizes.map(s => {
          const on = JA.onHand(p, colour, s), res = JA.reserved(p.id, colour, s), av = JA.available(p, colour, s);
          return `<tr><td><strong>${esc(s)}</strong></td><td>${on}</td><td>${res}</td><td>${av}</td>
            <td><input class="qty-input" data-inv="${esc(s)}" type="number" min="0" value="${on}" /></td></tr>`;
        }).join("")}</tbody>
      </table></div>

      <div class="panel">
        <div class="panel-head"><h2>Inventory movement history</h2><span class="small muted">Latest 40</span></div>
        ${JA.state.movements.length ? `<div class="table-wrap" style="border:0"><table class="data">
          <thead><tr><th>When</th><th>Product</th><th>Colour / size</th><th>Change</th><th>Note</th><th>User</th></tr></thead>
          <tbody>${JA.state.movements.slice(0, 40).map(m => {
            const pr = JA.product(m.productId);
            return `<tr><td class="small">${JA.fmtDateTime(m.at)}</td><td class="small">${pr ? esc(pr.code) : "—"}</td>
              <td class="small">${esc(m.colour)} / ${esc(m.size)}</td>
              <td>${m.delta > 0 ? "+" : ""}${m.delta}</td><td class="small">${esc(m.note)}</td><td class="small">${esc(m.user)}</td></tr>`;
          }).join("")}</tbody></table></div>` : `<div class="empty-state" style="padding:22px"><p class="small muted">No movements recorded yet.</p></div>`}
      </div>`;
  }

  function mountInventory(root) {
    const pid = new URLSearchParams(location.hash.split("?")[1] || "").get("pid") || (JA.state.products[0] && JA.state.products[0].id);
    const p = JA.product(pid) || JA.state.products[0];
    const colour = new URLSearchParams(location.hash.split("?")[1] || "").get("colour") || (p.colors[0] && p.colors[0].name);

    root.querySelector("#inv-product").addEventListener("change", (e) => { location.hash = "#/admin?tab=inventory&pid=" + e.target.value; });
    root.querySelector("#inv-colour").addEventListener("change", (e) => { location.hash = "#/admin?tab=inventory&pid=" + p.id + "&colour=" + encodeURIComponent(e.target.value); });

    root.querySelector("#save-stock").addEventListener("click", () => {
      root.querySelectorAll("[data-inv]").forEach(inp => {
        const size = inp.dataset.inv;
        const val = Math.max(0, Number(inp.value) || 0);
        if (!p.stock[colour]) p.stock[colour] = {};
        const before = Number(p.stock[colour][size] || 0);
        if (val !== before) {
          p.stock[colour][size] = val;
          JA.logMovement({ productId: p.id, colour, size, delta: val - before, note: "Stock adjustment", before, after: val });
        }
      });
      JA.save(); JA.render(); JA.toast("Stock saved.");
    });

    root.querySelector("#export-csv").addEventListener("click", () => {
      const rows = ["code,product,colour,size,on_hand,reserved,available"];
      JA.state.products.forEach(pr => pr.colors.forEach(c => pr.sizes.forEach(s => {
        rows.push([pr.code, pr.name, c.name, s, JA.onHand(pr, c.name, s), JA.reserved(pr.id, c.name, s), JA.available(pr, c.name, s)].join(","));
      })));
      JA.download(new Blob([rows.join("\n")], { type: "text/csv" }), "john-axen-inventory.csv");
      JA.toast("Inventory CSV exported.");
    });

    root.querySelector("#import-csv").addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const text = String(r.result || "");
        let n = 0;
        text.split(/\r?\n/).slice(1).forEach(line => {
          const [code, colourName, size, qty] = line.split(",");
          const pr = JA.state.products.find(x => x.code === (code || "").trim());
          if (!pr || !pr.stock[colourName]) return;
          const v = Math.max(0, Number((qty || "").trim()) || 0);
          const before = Number(pr.stock[colourName][size] || 0);
          if (!pr.sizes.includes(size)) return;
          pr.stock[colourName][size] = v;
          JA.logMovement({ productId: pr.id, colour: colourName, size, delta: v - before, note: "CSV import", before, after: v });
          n++;
        });
        JA.save(); JA.render(); JA.toast(n + " stock rows imported.");
      };
      r.readAsText(f);
    });
  }

  /* ---------------- Orders ---------------- */
  function viewOrders() {
    const orders = JA.state.orders;
    return `
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Order</th><th>Company</th><th>Qty</th><th>Total</th><th>Payment</th><th>Fulfilment</th><th>Actions</th></tr></thead>
        <tbody>${orders.length ? orders.map(o => `<tr>
          <td><a class="link" href="#/order/${o.id}">${esc(o.id)}</a><br/><span class="tiny muted">${JA.fmtDate(o.createdAt)}</span></td>
          <td>${esc(o.company)}<br/><span class="tiny muted">${esc(o.contact)}</span></td>
          <td>${orderQty(o)}</td><td>${money(o.total)}</td>
          <td><select class="select-sm" data-pay="${o.id}">${JA.PAY_STATUSES.map(s => `<option ${o.paymentStatus === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>
          <td><select class="select-sm" data-status="${o.id}">${JA.ORDER_STATUSES.map(s => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>
          <td><div class="table-actions">
            ${!o.stockDeducted && !["Shipped", "Delivered", "Cancelled"].includes(o.status) ? `<button class="btn btn-sm" data-dispatch="${o.id}">Dispatch</button>` : ""}
            <a class="btn btn-ghost btn-sm" href="#/order/${o.id}">View</a>
          </div></td>
        </tr>`).join("") : `<tr><td colspan="7"><div class="empty-state" style="padding:24px"><p class="small muted">No customer orders yet.</p></div></td></tr>`}</tbody>
      </table></div>`;
  }

  function mountOrders(root) {
    root.querySelectorAll("[data-status]").forEach(sel => sel.addEventListener("change", () => {
      const o = JA.state.orders.find(x => x.id === sel.dataset.status);
      if (!o) return;
      const next = sel.value;
      if (["Shipped", "Delivered"].includes(next) && !o.stockDeducted) {
        if (!confirm("Dispatch stock now? Physical stock will be deducted once for " + o.id + ".")) { sel.value = o.status; return; }
        JA.deductOrderStock(o);
      }
      o.status = next;
      o.timeline.push({ at: JA.today(), text: "Status set to " + next + " by " + JA.user().name });
      JA.save(); JA.render(); JA.toast("Order " + o.id + " → " + next);
    }));
    root.querySelectorAll("[data-pay]").forEach(sel => sel.addEventListener("change", () => {
      const o = JA.state.orders.find(x => x.id === sel.dataset.pay);
      if (!o) return;
      o.paymentStatus = sel.value;
      o.timeline.push({ at: JA.today(), text: "Payment status set to " + sel.value });
      JA.save(); JA.render(); JA.toast("Payment status updated.");
    }));
    root.querySelectorAll("[data-dispatch]").forEach(b => b.addEventListener("click", () => {
      const o = JA.state.orders.find(x => x.id === b.dataset.dispatch);
      if (!o) return;
      if (!confirm("Dispatch " + o.id + " and deduct stock?")) return;
      JA.deductOrderStock(o);
      o.status = "Shipped";
      o.timeline.push({ at: JA.today(), text: "Dispatched · stock deducted" });
      JA.save(); JA.render(); JA.toast("Order dispatched.");
    }));
  }

  /* ---------------- Vendors / POs ---------------- */
  function poList() { return JA.state.purchaseOrders; }

  function viewVendors() {
    const pos = poList();
    return `
      <div class="between" style="margin-bottom:12px">
        <p class="small muted">${JA.state.vendors.length} vendors · immediate purchase orders</p>
        <button class="btn btn-sm" id="new-po">Create purchase order</button>
      </div>
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>Vendors</h2></div>
        <div class="table-wrap" style="border:0"><table class="data">
          <thead><tr><th>Vendor</th><th>Contact</th><th>Email</th><th>City</th></tr></thead>
          <tbody>${JA.state.vendors.map(v => `<tr><td><strong>${esc(v.name)}</strong></td><td>${esc(v.contact)}</td><td>${esc(v.email)}</td><td>${esc(v.city)}</td></tr>`).join("")}</tbody>
        </table></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h2>Purchase orders</h2><span class="badge gold">${pos.length}</span></div>
        ${pos.length ? `<div class="table-wrap" style="border:0"><table class="data">
          <thead><tr><th>PO</th><th>Vendor</th><th>Items</th><th>Total</th><th>Expected</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${pos.map(po => `<tr>
            <td>${esc(po.id)}<br/><span class="tiny muted">${JA.fmtDate(po.createdAt)}</span></td>
            <td>${esc((JA.vendor(po.vendorId) || {}).name || "—")}</td>
            <td>${po.items.reduce((n, i) => n + i.qty, 0)} pcs</td>
            <td>${money(po.total)}</td><td>${esc(po.expected || "—")}</td>
            <td>${JA.badge(po.status)}</td>
            <td><div class="table-actions">
              <button class="btn btn-ghost btn-sm" data-po-pdf="${po.id}">PDF</button>
              ${po.status !== "Completed" ? `<button class="btn btn-sm" data-po-receive="${po.id}">Receive</button>` : ""}
            </div></td>
          </tr>`).join("")}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No purchase orders yet.</p></div>`}
      </div>`;
  }

  function mountVendors(root) {
    root.querySelector("#new-po").addEventListener("click", () => poModal(root));
    root.querySelectorAll("[data-po-pdf]").forEach(b => b.addEventListener("click", () => {
      const po = poList().find(x => x.id === b.dataset.poPdf);
      if (po) downloadPo(po);
    }));
    root.querySelectorAll("[data-po-receive]").forEach(b => b.addEventListener("click", () => {
      const po = poList().find(x => x.id === b.dataset.poReceive);
      if (po) receiveModal(po);
    }));
  }

  function poModal() {
    const vendors = JA.state.vendors;
    const body = `
      <form id="po-form" class="stack">
        <div class="form-grid">
          <div class="field"><label>Vendor</label><select class="select" name="vendor">${vendors.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Expected delivery</label><input class="input" name="expected" type="date" required /></div>
        </div>
        <div id="po-lines" class="stack"></div>
        <button type="button" class="btn btn-ghost btn-sm" id="add-line">+ Add item</button>
        <div class="between"><span class="small muted">Purchase order total</span><strong id="po-total">${money(0)}</strong></div>
        <button class="btn" type="submit">Generate purchase order</button>
      </form>`;

    JA.openModal("Order from vendor", body, {
      onMount(form) {
        const linesRoot = form.querySelector("#po-lines");
        const totalEl = form.querySelector("#po-total");
        let lines = [];

        const productOptions = (sel) => JA.state.products.map(p => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.name)} (${esc(p.code)})</option>`).join("");

        function addLine() {
          lines.push({ key: JA.uid("pl"), productId: JA.state.products[0].id, colour: JA.state.products[0].colors[0].name, size: JA.state.products[0].sizes[0], qty: 25, price: 500 });
          render();
        }

        function render() {
          linesRoot.innerHTML = lines.map((l, idx) => {
            const p = JA.product(l.productId);
            return `<div class="panel" style="padding:12px" data-line="${l.key}">
              <div class="form-grid">
                <div class="field"><label>Product</label><select class="select" data-f="product">${productOptions(l.productId)}</select></div>
                <div class="field"><label>Colour</label><select class="select" data-f="colour">${p.colors.map(c => `<option ${l.colour === c.name ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
                <div class="field"><label>Size</label><select class="select" data-f="size">${p.sizes.map(s => `<option ${l.size === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
                <div class="field"><label>Qty</label><input class="input" data-f="qty" type="number" min="1" value="${l.qty}" /></div>
                <div class="field"><label>Unit price (₹)</label><input class="input" data-f="price" type="number" min="0" value="${l.price}" /></div>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-remove-line="${l.key}" style="margin-top:8px">Remove</button>
            </div>`;
          }).join("");
          updateTotal();
          linesRoot.querySelectorAll("[data-line]").forEach(el => {
            const l = lines.find(x => x.key === el.dataset.line);
            el.querySelectorAll("[data-f]").forEach(inp => inp.addEventListener("change", () => {
              const f = inp.dataset.f;
              if (f === "product") {
                const np = JA.product(inp.value);
                l.productId = np.id; l.colour = np.colors[0].name; l.size = np.sizes[0];
                render(); return;
              }
              if (f === "colour") l.colour = inp.value;
              else if (f === "size") l.size = inp.value;
              else if (f === "qty") l.qty = Math.max(1, Number(inp.value) || 1);
              else if (f === "price") l.price = Math.max(0, Number(inp.value) || 0);
              updateTotal();
            }));
            el.querySelector("[data-remove-line]").addEventListener("click", () => {
              lines = lines.filter(x => x.key !== l.key); render();
            });
          });
        }

        function updateTotal() {
          totalEl.textContent = money(lines.reduce((n, l) => n + l.qty * l.price, 0));
        }

        form.querySelector("#add-line").addEventListener("click", addLine);
        addLine();

        form.querySelector("#po-form").addEventListener("submit", (e) => {
          e.preventDefault();
          if (!lines.length) { JA.toast("Add at least one item.", true); return; }
          const fd = new FormData(e.target);
          const po = {
            id: JA.nextId("PO-" + new Date().getFullYear()),
            vendorId: fd.get("vendor"), expected: fd.get("expected"),
            items: lines.map(l => ({ ...l })), total: lines.reduce((n, l) => n + l.qty * l.price, 0),
            status: "Sent", createdAt: JA.today(),
            createdBy: JA.user().name
          };
          po.items.forEach(l => { l.received = 0; delete l.key; });
          JA.state.purchaseOrders.unshift(po);
          JA.save();
          JA.closeModal();
          JA.toast("Purchase order " + po.id + " created.");
          downloadPo(po);
          JA.render();
        });
      }
    });
  }

  function downloadPo(po) {
    const v = JA.vendor(po.vendorId) || { name: "Vendor" };
    const rows = po.items.map(i => {
      const p = JA.product(i.productId);
      return `${p ? p.name : i.productId} | ${i.colour} | ${i.size} | ${i.qty} pcs | ${money(i.price)} | ${money(i.qty * i.price)}`;
    });
    const s = JA.state.settings.seller;
    JA.downloadPdf({
      title: "JOHN AXEN",
      subtitle: "Purchase order " + po.id,
      lines: [
        `Vendor: ${v.name}`,
        `Contact: ${v.contact || "-"} | ${v.email || "-"} | ${v.phone || ""}`,
        `Expected delivery: ${po.expected || "-"}`,
        `Created: ${JA.fmtDate(po.createdAt)} by ${po.createdBy || "staff"}`,
        "",
        "## Items",
        ...rows,
        "",
        `Total: ${money(po.total)}`,
        `Status: ${po.status}`
      ],
      footer: `${s.legalName} | GSTIN ${s.gstin} | ${s.phone || s.contact}`
    }, "PO-" + po.id + ".pdf");
  }

  function receiveModal(po) {
    const body = `
      <form id="receive-form" class="stack">
        <p class="small muted">Enter the quantity actually received. Stock updates against these quantities.</p>
        ${po.items.map((it, i) => {
          const p = JA.product(it.productId);
          const remaining = it.qty - (it.received || 0);
          return `<div class="between" style="border-bottom:1px solid var(--line);padding:8px 0">
            <div class="small"><strong>${p ? esc(p.name) : it.productId}</strong><br/><span class="muted">${esc(it.colour)} / ${esc(it.size)} · ordered ${it.qty} · received ${it.received || 0}</span></div>
            <input class="qty-input" name="q${i}" type="number" min="0" max="${remaining}" value="${remaining}" />
          </div>`;
        }).join("")}
        <button class="btn" type="submit">Update stock</button>
      </form>`;

    JA.openModal("Receive " + po.id, body, {
      onMount(form) {
        form.querySelector("#receive-form").addEventListener("submit", (e) => {
          e.preventDefault();
          let changed = 0;
          po.items.forEach((it, i) => {
            const p = JA.product(it.productId);
            if (!p) return;
            const remaining = it.qty - (it.received || 0);
            const add = Math.max(0, Math.min(remaining, Number(e.target["q" + i].value) || 0));
            if (!add) return;
            if (!p.stock[it.colour]) p.stock[it.colour] = {};
            const before = Number(p.stock[it.colour][it.size] || 0);
            p.stock[it.colour][it.size] = before + add;
            it.received = (it.received || 0) + add;
            JA.logMovement({ productId: p.id, colour: it.colour, size: it.size, delta: add, note: "Vendor receipt · " + po.id, before, after: p.stock[it.colour][it.size] });
            changed += add;
          });
          const done = po.items.every(it => (it.received || 0) >= it.qty);
          po.status = done ? "Completed" : "Partially Received";
          JA.save(); JA.closeModal(); JA.render();
          JA.toast(changed + " pcs received. PO " + po.status.toLowerCase() + ".");
        });
      }
    });
  }

  /* ---------------- AI marketing, catalogue checks and assistant ---------------- */
  function viewAIStudio() {
    const m = JA.state.marketing;
    const eligible = JA.state.products.filter(JA.marketingEligible);
    const issues = JA.state.products.map(p => ({ p, v: JA.validateProduct(p) })).filter(x => !x.v.ok);
    const upcoming = m.queue.filter(x => x.status === "draft").slice(0, 6);
    return `
      <div class="kpis">
        <div class="kpi"><span>Eligible products</span><strong>${eligible.length}</strong></div>
        <div class="kpi"><span>Catalogue issues</span><strong>${issues.length}</strong></div>
        <div class="kpi"><span>Queued posts</span><strong>${m.queue.filter(x => x.status === "draft").length}</strong></div>
        <div class="kpi"><span>Published posts</span><strong>${m.history.length}</strong></div>
      </div>
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>Marketing automation</h2><span class="badge ${m.enabled ? "ok" : "warn"}">${m.enabled ? "Enabled" : "Paused"}</span></div>
        <p class="small muted">Server-side scheduling and platform publishing are not connected in this demo. These controls prepare and review verified catalogue posts only.</p>
        <div class="form-grid">
          <label class="check"><input id="marketing-enabled" type="checkbox" ${m.enabled ? "checked" : ""}/> Enable queue</label>
          <label class="check"><input id="marketing-approval" type="checkbox" ${m.approvalMode ? "checked" : ""}/> Approval before posting</label>
          <div class="field"><label>Morning (IST)</label><input id="marketing-morning" class="input" type="time" value="${esc(m.morning)}"/></div>
          <div class="field"><label>Evening (IST)</label><input id="marketing-evening" class="input" type="time" value="${esc(m.evening)}"/></div>
        </div>
        <div class="row wrap" style="margin-top:12px"><button class="btn btn-sm" id="save-marketing">Save controls</button><button class="btn btn-ghost btn-sm" id="draft-post">Create next verified post draft</button></div>
      </div>
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>Connected accounts</h2><span class="badge warn">Awaiting provider access</span></div>
        <div class="table-wrap" style="border:0"><table class="data"><thead><tr><th>Platform</th><th>Status</th><th>Supported route</th></tr></thead><tbody>
        ${["Instagram","Facebook","WhatsApp Business","LinkedIn","Pinterest","YouTube Shorts"].map(x => `<tr><td>${x}</td><td>${JA.badge(m.connected[x] ? "Connected" : "Not connected")}</td><td class="small muted">${m.connected[x] ? "Ready for server verification" : "Owner must connect account and approve permissions"}</td></tr>`).join("")}
        </tbody></table></div>
      </div>
      <div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Validation issues</h2><span class="small muted">Products stay out of marketing until corrected</span></div>
        ${issues.length ? `<ul class="issue-list">${issues.slice(0, 8).map(x => `<li><strong>${esc(x.p.name)}</strong><br/><span class="small">${x.v.issues.map(esc).join(" · ")}</span></li>`).join("")}</ul>` : `<p class="small muted">No catalogue validation issues.</p>`}
      </div>
      <div class="panel"><div class="panel-head"><h2>Content calendar</h2><span class="small muted">IST · 08:00 and 20:00</span></div>
        ${upcoming.length ? upcoming.map(x => `<div class="calendar-row"><strong>${esc((JA.product(x.productId) || {}).name || "Product removed")}</strong><span>${esc(x.slot)} · ${esc(x.status)}</span><span class="small muted">${esc(x.caption)}</span></div>`).join("") : `<p class="small muted">No drafts yet. Create one after validating a product.</p>`}
      </div>`;
  }

  function mountAIStudio(root) {
    root.querySelector("#save-marketing").addEventListener("click", () => {
      const m = JA.state.marketing;
      m.enabled = root.querySelector("#marketing-enabled").checked;
      m.approvalMode = root.querySelector("#marketing-approval").checked;
      m.morning = root.querySelector("#marketing-morning").value || "08:00";
      m.evening = root.querySelector("#marketing-evening").value || "20:00";
      JA.save(); JA.toast("Marketing controls saved. Live publishing still needs provider integrations.");
      JA.render();
    });
    root.querySelector("#draft-post").addEventListener("click", () => {
      const r = JA.createMarketingDraft("next");
      JA.toast(r.ok ? "Verified post draft created." : r.msg, !r.ok);
      if (r.ok) JA.render();
    });
  }

  /* ---------------- Settings ---------------- */
  function viewSettings() {
    const s = JA.state.settings;
    return `
      <form id="settings-form" class="stack">
        <div class="panel">
          <div class="panel-head"><h2>Seller details</h2><span class="badge gold">Printed on documents</span></div>
          <div class="form-grid">
            <div class="field"><label>Legal company name</label><input class="input" name="legalName" value="${esc(s.seller.legalName)}" /></div>
            <div class="field"><label>GSTIN</label><input class="input" name="gstin" value="${esc(s.seller.gstin)}" /></div>
          </div>
          <div class="field" style="margin-top:10px"><label>Registered address</label><textarea class="textarea" name="address">${esc(s.seller.address)}</textarea></div>
          <div class="form-grid" style="margin-top:10px">
            <div class="field"><label>Contact email</label><input class="input" type="email" name="email" value="${esc(s.seller.email || "")}" /></div>
            <div class="field"><label>Contact number</label><input class="input" name="phone" inputmode="tel" value="${esc(s.seller.phone || "")}" /></div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Order &amp; stock rules</h2></div>
          <div class="form-grid">
            <div class="field"><label>Low-stock threshold</label><input class="input" name="lowStock" type="number" min="0" value="${s.lowStock}" /></div>
            <div class="field"><label>GST rate (%)</label><input class="input" name="taxRate" type="number" min="0" step="0.5" value="${s.taxRate}" /></div>
            <div class="field"><label>Shipping fee (₹)</label><input class="input" name="shipping" type="number" min="0" value="${s.shipping}" /></div>
            <div class="field"><label>Advance payments</label><label class="check" style="padding-top:8px"><input type="checkbox" name="advEnabled" ${s.advance.enabled ? "checked" : ""}/> Enable advance</label></div>
            <div class="field"><label>Advance %</label><input class="input" name="advPercent" type="number" min="0" max="100" value="${s.advance.percent}" /></div>
            <div class="field"><label>Advance above (₹)</label><input class="input" name="advThreshold" type="number" min="0" value="${s.advance.threshold}" /></div>
          </div>
          <div class="field" style="margin-top:10px"><label>Serviceable PIN prefixes (comma separated)</label><input class="input" name="pins" value="${esc((s.pinPrefixes || []).join(", "))}" /></div>
        </div>
        <button class="btn" type="submit">Save settings</button>
      </form>`;
  }

  function mountSettings(root) {
    root.querySelector("#settings-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      const s = JA.state.settings;
      const email = (fd.email || "").trim();
      const phone = (fd.phone || "").trim();
      s.seller = {
        legalName: fd.legalName.trim(), gstin: fd.gstin.trim(), address: fd.address.trim(),
        email, phone, contact: [email, phone].filter(Boolean).join(" · ")
      };
      s.lowStock = Number(fd.lowStock) || 0;
      s.taxRate = Number(fd.taxRate) || 0;
      s.shipping = Number(fd.shipping) || 0;
      s.advance = { enabled: !!fd.advEnabled, percent: Number(fd.advPercent) || 0, threshold: Number(fd.advThreshold) || 0 };
      s.pinPrefixes = String(fd.pins || "").split(",").map(x => x.trim()).filter(Boolean);
      JA.save(); JA.toast("Settings saved."); JA.render();
    });
  }

  /* ---------------- Vendor portal ---------------- */
  JA.views.vendor = function () {
    const u = JA.user();
    if (!u) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Sign in for the vendor portal</h3><a class="btn" href="#/login">Login</a></div></div></section>` };
    if (u.role !== "vendor" && !JA.isAdmin()) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Not authorised</h3></div></div></section>` };

    const pos = JA.state.purchaseOrders.filter(po => JA.isAdmin() || po.vendorId === u.vendorId);
    return {
      html: `
        <section class="section"><div class="container">
          <div class="page-head"><div><div class="eyebrow">Vendor portal</div><h1>${esc(u.company)}</h1>
            <p class="small muted">Purchase orders assigned to your vendor account only.</p></div>
            <span class="badge gold">${pos.length} PO${pos.length === 1 ? "" : "s"}</span></div>
          ${pos.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>PO</th><th>Items</th><th>Total</th><th>Expected</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>${pos.map(po => `<tr>
              <td><strong>${esc(po.id)}</strong><br/><span class="tiny muted">${JA.fmtDate(po.createdAt)}</span></td>
              <td>${po.items.reduce((n, i) => n + i.qty, 0)} pcs</td>
              <td>${money(po.total)}</td><td>${esc(po.expected || "—")}</td><td>${JA.badge(po.status)}</td>
              <td><div class="table-actions">
                <button class="btn btn-ghost btn-sm" data-vpo-pdf="${po.id}">PDF</button>
                ${po.status === "Sent" ? `<button class="btn btn-sm" data-accept="${po.id}">Accept</button>` : ""}
              </div></td>
            </tr>`).join("")}</tbody>
          </table></div>` : `<div class="empty-state"><div class="empty-icon">◇</div><h3>No purchase orders assigned</h3><p>Orders sent by John Axen will appear here.</p></div>`}
        </div></section>`,
      mount(root) {
        root.querySelectorAll("[data-vpo-pdf]").forEach(b => b.addEventListener("click", () => {
          const po = pos.find(x => x.id === b.dataset.vpoPdf);
          if (po) downloadPo(po);
        }));
        root.querySelectorAll("[data-accept]").forEach(b => b.addEventListener("click", () => {
          const po = pos.find(x => x.id === b.dataset.accept);
          if (!po) return;
          po.status = "Accepted";
          JA.save(); JA.render(); JA.toast("Purchase order accepted.");
        }));
      }
    };
  };
})();
