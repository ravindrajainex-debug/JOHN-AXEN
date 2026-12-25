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

  function parseColours(str, existing) {
    const existingByName = {};
    (existing || []).forEach(c => { if (c && c.name) existingByName[String(c.name).toLowerCase()] = c.hex; });
    return String(str || "").split(",").map(s => s.trim()).filter(Boolean).map(name => {
      if (name.includes(":")) {
        const parts = name.split(":");
        const n = parts[0].trim();
        const h = parts.slice(1).join(":").trim();
        return { name: n, hex: h || existingByName[n.toLowerCase()] || hexFor(n) };
      }
      return { name, hex: existingByName[name.toLowerCase()] || hexFor(name) };
    });
  }

  function parseSizes(str) {
    const seen = {};
    const out = [];
    String(str || "").split(",").forEach(part => {
      const s = part.trim();
      if (!s) return;
      const key = s.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push(s);
    });
    return out;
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
      ["overview", "Overview"], ["categories", "Manage Categories"], ["products", "Manage Products"], ["inventory", "Inventory"],
      ["orders", "Orders"], ["payments", "Payments"], ["vendors", "Vendor POs"], ["ai", "AI Studio"], ["settings", "Settings"]
    ];
    const tabPermission = {
      overview: "admin",
      categories: "catalog",
      products: "products",
      inventory: "inventory",
      orders: "orders",
      payments: "payments",
      vendors: "vendors",
      ai: "admin",
      settings: "settings"
    };
    const allowed = tabs.filter(([key]) => JA.can(tabPermission[key]));
    const requestedTab = q.get("tab") || "overview";
    const tab = allowed.some(([key]) => key === requestedTab) ? requestedTab : "overview";

    let body = "";
    if (tab === "categories") body = viewCategories();
    else if (tab === "products") body = viewProducts(q);
    else if (tab === "inventory") body = viewInventory(q);
    else if (tab === "orders") body = viewOrders();
    else if (tab === "payments") body = viewPayments();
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
        if (tab === "categories") mountCategories(root);
        if (tab === "products") mountProducts(q, root);
        if (tab === "inventory") mountInventory(root);
        if (tab === "orders") mountOrders(root);
        if (tab === "payments") mountPayments(root);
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

  /* ---------------- Manage Categories ---------------- */
  function viewCategories() {
    if (!JA.isFullAdmin()) {
      return `<div class="empty-state"><h3>Not authorised</h3><p>Only Admin/Owner accounts can manage categories.</p></div>`;
    }
    const rows = JA.categoryTreeWithDepth();
    return `
      <div class="between pm-toolbar" style="margin-bottom:12px">
        <div>
          <p class="small muted" style="margin:0">${rows.length} categor${rows.length === 1 ? "y" : "ies"} · manage names, images, display order, status and subcategories</p>
          <p class="tiny muted" style="margin:4px 0 0">Category images: JPG, JPEG, PNG, WEBP · max 12 MB · preview before saving · Admin/Owner only</p>
        </div>
        <button class="btn btn-sm" id="add-category">Add Category</button>
      </div>
      <input id="cm-image-input" class="pm-file-input" type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true" />
      ${rows.length ? `<div class="pm-list">
        ${rows.map(row => {
          const img = JA.categoryImage(row);
          const hasUploaded = !!(JA.categoryImageStore && JA.categoryImageStore.has(row.id));
          const meta = hasUploaded ? JA.categoryImageStore.getMeta(row.id) : null;
          const parent = row.parentId ? (JA.state.categories.find(c => c.id === row.parentId) || null) : null;
          const info = JA.categoryReferenceInfo(row.id);
          const effectivelyActive = JA.isCategoryActive(row);
          const initials = String(row.name || "?").trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
          return `
          <article class="pm-card cat-admin-card ${row.status === "inactive" ? "is-inactive" : ""}" data-category-id="${esc(row.id)}" ${row.depth ? `style="margin-left:${Math.min(row.depth, 4) * 20}px"` : ""}>
            <div class="pm-media">
              <div class="pm-thumb cat-thumb">
                ${img ? `<img src="${img}" alt="${esc(row.name)}" loading="lazy" />` : `<span class="cat-placeholder" aria-hidden="true">${esc(initials)}</span>`}
                <span class="pm-img-badge ${hasUploaded ? "uploaded" : ""}">${hasUploaded ? "Custom image" : "No image"}</span>
              </div>
              ${hasUploaded && meta ? `<div class="pm-file-meta" title="${esc(meta.name)}">${esc(meta.name)}</div>` : ""}
            </div>
            <div class="pm-info">
              <div class="pm-head">
                <div>
                  <div class="cat-depth-label">${row.depth ? `Subcategory · Level ${row.depth}` : "Top-level category"}</div>
                  <h3 class="pm-name">${esc(row.name)}</h3>
                  <div class="pm-sub">Display order ${row.order} · Parent: ${parent ? esc(parent.name) : "None"} · ${info.products.length} product${info.products.length === 1 ? "" : "s"} · ${info.children.length} subcategor${info.children.length === 1 ? "y" : "ies"}</div>
                </div>
                <span class="pm-status"><span class="badge ${row.status === "active" ? "ok" : "warn"}">${row.status === "active" ? "Active" : "Inactive"}</span></span>
              </div>
              <div class="pm-facts">
                <span>Default sizes: <strong>${esc((row.sizes || []).join(", "))}</strong></span>
                <span>${row.status !== "active" ? "Hidden from customers" : effectivelyActive ? "Visible on shop navigation" : "Hidden while a parent category is inactive"}</span>
              </div>
              <div class="pm-actions">
                <div class="pm-img-actions">
                  <button class="btn btn-ghost btn-sm" data-cat-edit="${esc(row.id)}">Edit Category</button>
                  <button class="btn btn-ghost btn-sm" data-cat-sub="${esc(row.id)}">Add Subcategory</button>
                  <button class="btn btn-ghost btn-sm pm-img-btn" data-cat-image="${esc(row.id)}">${hasUploaded ? "Change Category Image" : "Upload Category Image"}</button>
                  ${hasUploaded ? `<button class="btn btn-ghost btn-sm pm-img-btn danger" data-cat-image-remove="${esc(row.id)}">Remove Image</button>` : ""}
                </div>
                <div class="pm-edit-actions">
                  <button class="btn btn-ghost btn-sm" data-cat-toggle="${esc(row.id)}">${row.status === "active" ? "Deactivate" : "Activate"}</button>
                  <button class="btn btn-ghost btn-sm pm-danger-btn" data-cat-delete="${esc(row.id)}">Delete Category</button>
                </div>
              </div>
            </div>
          </article>`;
        }).join("")}
      </div>` : `<div class="empty-state"><h3>No categories yet</h3><p>Add a category to start building the catalogue.</p><button class="btn" id="add-category-empty">Add Category</button></div>`}`;
  }

  function mountCategories(root) {
    if (!JA.isFullAdmin()) return;
    const add = () => openCategoryModal(null, null);
    const addBtn = root.querySelector("#add-category");
    if (addBtn) addBtn.addEventListener("click", add);
    const addEmpty = root.querySelector("#add-category-empty");
    if (addEmpty) addEmpty.addEventListener("click", add);

    let pendingCategoryImage = null;
    const fileInput = root.querySelector("#cm-image-input");
    const pickCategoryImage = (categoryId) => {
      if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage category images.", true); return; }
      pendingCategoryImage = categoryId;
      fileInput.value = "";
      fileInput.click();
    };
    if (fileInput) {
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        const categoryId = pendingCategoryImage;
        pendingCategoryImage = null;
        if (!file || !categoryId) return;
        const err = JA.categoryImageStore.validateFile(file);
        if (err) { JA.toast(err, true); return; }
        openCategoryImagePreview(categoryId, file, JA.categoryImageStore.has(categoryId) ? "change" : "upload");
      });
    }

    root.querySelectorAll("[data-cat-edit]").forEach(b => b.addEventListener("click", () => openCategoryModal(b.dataset.catEdit, null)));
    root.querySelectorAll("[data-cat-sub]").forEach(b => b.addEventListener("click", () => openCategoryModal(null, b.dataset.catSub)));
    root.querySelectorAll("[data-cat-image]").forEach(b => b.addEventListener("click", () => pickCategoryImage(b.dataset.catImage)));
    root.querySelectorAll("[data-cat-image-remove]").forEach(b => b.addEventListener("click", () => openCategoryImageRemove(b.dataset.catImageRemove)));
    root.querySelectorAll("[data-cat-toggle]").forEach(b => b.addEventListener("click", () => {
      const cat = JA.categoryById(b.dataset.catToggle);
      if (!cat) { JA.toast("Category not found.", true); return; }
      const next = cat.status === "active" ? "inactive" : "active";
      const r = JA.setCategoryStatus(cat.id, next);
      if (!r.ok) { JA.toast(r.msg, true); return; }
      JA.render();
      if (next === "inactive") JA.toast("Category deactivated — hidden from customers, along with products assigned to it.");
      else JA.toast(JA.isCategoryActive(r.cat) ? "Category activated." : "Category activated, but it stays hidden until its parent category is active.");
    }));
    root.querySelectorAll("[data-cat-delete]").forEach(b => b.addEventListener("click", () => openCategoryDelete(b.dataset.catDelete)));
  }

  function openCategoryModal(id, parentPreset) {
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage categories.", true); return; }
    const c = id ? JA.categoryById(id) : null;
    if (id && !c) { JA.toast("Category not found.", true); return; }
    const isNew = !c;
    const parentDefault = c ? (c.parentId || "") : (parentPreset || "");
    const options = JA.categoryTreeWithDepth().filter(row => {
      if (!c) return true;
      if (row.id === c.id) return false;
      return !JA.isDescendant(row.id, c.id);
    });
    const defaultOrder = c ? c.order : JA.nextCategoryOrder(parentDefault || null);
    const body = `
      <form id="category-form" class="stack">
        <div class="form-grid">
          <div class="field"><label>Category name</label><input class="input" name="name" required maxlength="60" value="${c ? esc(c.name) : ""}" placeholder="Example: Blazers" /></div>
          <div class="field"><label>Display order</label><input class="input" name="order" type="number" min="0" step="1" required value="${defaultOrder}" /></div>
          <div class="field"><label>Parent category</label>
            <select class="select" name="parentId">
              <option value="">None (top-level category)</option>
              ${options.map(row => `<option value="${esc(row.id)}" ${parentDefault === row.id ? "selected" : ""}>${"— ".repeat(row.depth)}${esc(row.name)}${row.status !== "active" ? " (inactive)" : ""}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="notice small">Category names are unique. Renaming updates linked products automatically. Display order controls customer navigation and shop listing order. Choose a parent here or use Add Subcategory on any category card.</div>
        <button class="btn" type="submit">${isNew ? "Add Category" : "Save Category"}</button>
      </form>`;
    JA.openModal(isNew ? "Add Category" : "Edit Category", body, {
      onMount(form) {
        form.querySelector("#category-form").addEventListener("submit", (e) => {
          e.preventDefault();
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage categories.", true); return; }
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const res = JA.saveCategory({
            id: c ? c.id : null,
            name: fd.name,
            parentId: fd.parentId || null,
            order: fd.order
          });
          if (!res.ok) { JA.toast(res.msg, true); return; }
          JA.closeModal();
          JA.render();
          JA.toast(res.msg);
        });
      }
    });
  }

  function openCategoryImagePreview(categoryId, file, mode) {
    const c = JA.categoryById(categoryId);
    if (!c) return;
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage category images.", true); return; }
    const previewUrl = URL.createObjectURL(file);
    const title = mode === "change" ? "Change Category Image" : "Upload Category Image";
    const actionLabel = title;
    const sizeMb = Math.max(0.01, file.size / (1024 * 1024)).toFixed(2);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box"><img src="${previewUrl}" alt="Preview for ${esc(c.name)}" /></div>
        <div class="img-preview-meta">
          <div class="eyebrow">Category · Display order ${c.order}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(c.name)}</h3>
          <p class="small muted" style="margin:0 0 4px"><strong>${esc(file.name || "image")}</strong></p>
          <p class="small muted" style="margin:0 0 12px">${esc(file.type || "image")} · ${sizeMb} MB</p>
          <div class="notice small">This is a preview only. Click <strong>${actionLabel}</strong> to save it for this category. Other categories, products and images will not change. The image appears automatically on the customer shop for active categories.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn" id="cat-img-save-btn">${actionLabel}</button>
            <button class="btn btn-ghost" id="cat-img-cancel-btn">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal(title, body, {
      onClose() { URL.revokeObjectURL(previewUrl); },
      onMount(m) {
        const saveBtn = m.querySelector("#cat-img-save-btn");
        const cancelBtn = m.querySelector("#cat-img-cancel-btn");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        saveBtn.addEventListener("click", () => {
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage category images.", true); return; }
          saveBtn.disabled = true; saveBtn.textContent = "Saving…";
          JA.categoryImageStore.save(c.id, file).then(() => {
            c.image = file.name || "category-image";
            c.updatedAt = JA.today();
            JA.save();
            JA.closeModal();
            JA.render();
            JA.toast("Category image saved for " + c.name + ".");
          }).catch(err => {
            saveBtn.disabled = false; saveBtn.textContent = actionLabel;
            JA.toast(err && err.message ? err.message : "Could not save category image.", true);
          });
        });
      }
    });
  }

  function openCategoryImageRemove(categoryId) {
    const c = JA.categoryById(categoryId);
    if (!c) return;
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage category images.", true); return; }
    const img = JA.categoryImage(c);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box">${img ? `<img src="${img}" alt="${esc(c.name)}" />` : `<span class="small muted">No image</span>`}</div>
        <div class="img-preview-meta">
          <div class="eyebrow">Category · Display order ${c.order}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(c.name)}</h3>
          <div class="notice small">Remove the uploaded category image? The category, products and product images will stay unchanged. Customer category cards will stop showing this image. This cannot be undone.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn btn-danger" id="cat-img-remove-confirm">Remove Image</button>
            <button class="btn btn-ghost" id="cat-img-remove-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal("Remove Category Image", body, {
      onMount(m) {
        const removeBtn = m.querySelector("#cat-img-remove-confirm");
        const cancelBtn = m.querySelector("#cat-img-remove-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        removeBtn.addEventListener("click", () => {
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage category images.", true); return; }
          removeBtn.disabled = true; removeBtn.textContent = "Removing…";
          JA.categoryImageStore.remove(c.id).then(() => {
            c.image = "";
            c.updatedAt = JA.today();
            JA.save();
            JA.closeModal();
            JA.render();
            JA.toast("Category image removed for " + c.name + ".");
          }).catch(err => {
            removeBtn.disabled = false; removeBtn.textContent = "Remove Image";
            JA.toast(err && err.message ? err.message : "Could not remove category image.", true);
          });
        });
      }
    });
  }

  function openCategoryDelete(categoryId) {
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage categories.", true); return; }
    const c = JA.categoryById(categoryId);
    if (!c) { JA.toast("Category not found.", true); return; }
    const info = JA.categoryReferenceInfo(c.id);
    if (!info.ok) { JA.toast("Category not found.", true); return; }
    if (info.products.length || info.children.length) {
      const counts = [];
      if (info.products.length) counts.push(info.products.length + " product" + (info.products.length === 1 ? "" : "s"));
      if (info.children.length) counts.push(info.children.length + " subcategor" + (info.children.length === 1 ? "y" : "ies"));
      const body = `
        <div class="stack">
          <div class="notice small"><strong>${esc(c.name)}</strong> still has ${counts.join(" and ")}. To preserve catalogue, stock and product history, it cannot be permanently deleted while those links exist.</div>
          <p class="small muted" style="margin:0">Move or reassign the linked products and subcategories first, or deactivate the category to hide it and its products from the customer shop.</p>
          <div class="row wrap" style="gap:8px">
            ${c.status === "active" ? `<button class="btn btn-danger" id="cat-deact-instead">Deactivate Category</button>` : ""}
            <button class="btn btn-ghost" id="cat-delete-close">Close</button>
          </div>
        </div>`;
      JA.openModal("Delete Category", body, {
        onMount(m) {
          m.querySelector("#cat-delete-close").addEventListener("click", () => JA.closeModal());
          const deact = m.querySelector("#cat-deact-instead");
          if (deact) deact.addEventListener("click", () => {
            const r = JA.setCategoryStatus(c.id, "inactive");
            if (!r.ok) { JA.toast(r.msg, true); return; }
            JA.closeModal();
            JA.render();
            JA.toast("Category deactivated — hidden from customers, along with products assigned to it.");
          });
        }
      });
      return;
    }
    const img = JA.categoryImage(c);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box">${img ? `<img src="${img}" alt="${esc(c.name)}" />` : `<span class="cat-placeholder" aria-hidden="true">${esc(String(c.name).slice(0, 2).toUpperCase())}</span>`}</div>
        <div class="img-preview-meta">
          <div class="eyebrow">Category · Display order ${c.order}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(c.name)}</h3>
          <div class="notice small">This category has no products or subcategories. <strong>Delete Category</strong> will permanently remove the category record and its uploaded category image. Existing products, orders, stock records and product images will not be affected.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn btn-danger" id="cat-delete-confirm">Delete Category</button>
            <button class="btn btn-ghost" id="cat-delete-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal("Delete Category", body, {
      onMount(m) {
        const confirmBtn = m.querySelector("#cat-delete-confirm");
        const cancelBtn = m.querySelector("#cat-delete-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        confirmBtn.addEventListener("click", () => {
          const r = JA.deleteCategory(c.id);
          if (!r.ok) { JA.toast(r.msg, true); return; }
          JA.closeModal();
          JA.render();
          JA.toast(r.msg);
        });
      }
    });
  }

  /* ---------------- Products ---------------- */
  function productAvailableTotal(p) {
    return (p.colors || []).reduce((sum, c) =>
      sum + (p.sizes || []).reduce((n, s) => n + JA.available(p, c.name, s), 0), 0);
  }

  function viewProducts(q) {
    const fullAdmin = JA.isFullAdmin();
    const showRemoved = !!(q && q.get("show") === "removed");
    const liveProducts = JA.state.products.filter(p => !p.deletedAt);
    const removedCount = JA.state.products.length - liveProducts.length;
    const activeCount = liveProducts.filter(p => p.status === "active").length;
    const archivedCount = liveProducts.length - activeCount;
    const list = showRemoved ? JA.state.products : liveProducts;
    return `
      <div class="between pm-toolbar" style="margin-bottom:12px">
        <div>
          <p class="small muted" style="margin:0">${liveProducts.length} styles · ${activeCount} active · ${archivedCount} archived${removedCount ? ` · ${removedCount} removed` : ""} · manage product details and images</p>
          <p class="tiny muted" style="margin:4px 0 0">JPG, JPEG, PNG, WEBP · max 12 MB · preview before saving${fullAdmin ? "" : " · View only — Admin/Owner manages products and images"}</p>
        </div>
        <div class="row wrap">
          ${removedCount ? `<a class="btn btn-ghost btn-sm" href="#/admin?tab=products${showRemoved ? "" : "&show=removed"}">${showRemoved ? "Hide Removed" : `Show Removed (${removedCount})`}</a>` : ""}
          ${fullAdmin ? `<button class="btn btn-sm" id="add-product">Add Product</button>` : `<span class="pm-admin-note">View only — Admin/Owner manages products</span>`}
        </div>
      </div>
      ${fullAdmin ? `<input id="pm-image-input" class="pm-file-input" type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true" />
      <input id="pm-images-input" class="pm-file-input" type="file" multiple
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true" />` : ""}
      <div class="pm-list">
        ${list.map(p => {
          const deleted = !!p.deletedAt;
          const isActive = p.status === "active" && !deleted;
          const cat = JA.productCategory(p);
          const catName = cat ? cat.name : (p.category || "—");
          const catActive = cat ? JA.isCategoryActive(cat) : false;
          const c0 = p.colors[0] && p.colors[0].name;
          const img = JA.productImage(p, c0);
          const hasUploaded = !!(JA.imageStore && JA.imageStore.has(p.id));
          const meta = hasUploaded ? JA.imageStore.getMeta(p.id) : null;
          const gallery = JA.imageStore && typeof JA.imageStore.getGallery === "function" ? JA.imageStore.getGallery(p.id) : [];
          const available = productAvailableTotal(p);
          const colourDots = p.colors.map(c => `<span class="pm-colour"><span class="swatch" style="background:${c.hex}"></span>${esc(c.name)}</span>`).join("");
          const sizeList = (p.sizes || []).map(s => `<span class="pm-size">${esc(s)}</span>`).join("");
          const imageButtons = !fullAdmin
            ? `<span class="pm-admin-note">View only — image changes are Admin/Owner only</span>`
            : deleted
              ? `<span class="pm-admin-note">Removed product — image controls hidden; images preserved</span>`
              : `<button class="btn btn-ghost btn-sm pm-img-btn" data-img-upload="${p.id}" title="Upload a new image for this product">Add / Upload Image</button>
                 <button class="btn btn-ghost btn-sm pm-img-btn" data-img-replace="${p.id}" title="Replace this product's main image">Change / Replace Image</button>
                 <button class="btn btn-ghost btn-sm pm-img-btn danger" data-img-remove="${p.id}" ${hasUploaded ? "" : "disabled"} title="${hasUploaded ? "Remove the uploaded main image" : "No uploaded main image to remove"}">Remove Image</button>
                 <button class="btn btn-ghost btn-sm pm-img-btn" data-images-upload="${p.id}" title="Upload multiple product images">Upload Product Images</button>`;
          const manageButtons = fullAdmin
            ? (deleted
              ? `<button class="btn btn-ghost btn-sm" data-restore="${p.id}">Restore Product</button>`
              : `<button class="btn btn-ghost btn-sm" data-edit="${p.id}">Edit Product</button>
                 <button class="btn btn-ghost btn-sm" data-toggle-product="${p.id}">${isActive ? "Deactivate" : "Activate"}</button>
                 <button class="btn btn-ghost btn-sm pm-danger-btn" data-delete-product="${p.id}">Delete Product</button>`)
            : "";
          const statusBadge = deleted
            ? `<span class="badge bad">Removed</span>`
            : (p.status === "active" ? JA.badge("Published") : JA.badge("Archived"));
          const catNote = !deleted && isActive && !catActive ? ` <span class="badge warn">Category inactive</span>` : "";
          return `
          <article class="pm-card ${deleted ? "is-removed" : ""}" data-product-id="${esc(p.id)}">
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
                  <div class="pm-sub">${esc(p.code)} · ${esc(catName)} · ${p.quoteOnly ? "Quote only" : money(p.price)} · MOQ ${p.moq} pcs</div>
                </div>
                <span class="pm-status">${statusBadge}${catNote}</span>
              </div>
              <div class="pm-facts">
                <span><strong>${p.colors.length}</strong> colours</span>
                <span><strong>${(p.sizes || []).length}</strong> sizes</span>
                <span><strong>${available}</strong> available pcs</span>
                ${gallery.length ? `<span><strong>${gallery.length}</strong> extra image${gallery.length === 1 ? "" : "s"}</span>` : ""}
                <span>Lead time: <strong>${esc(p.lead || "—")}</strong></span>
              </div>
              <div class="pm-colours">${colourDots || `<span class="small muted">No colours</span>`}</div>
              <div class="pm-sizes" aria-label="Sizes">${sizeList || `<span class="small muted">No sizes</span>`}</div>
              ${gallery.length ? `<div class="pm-gallery">
                <div class="tiny muted">Additional gallery images (${gallery.length})</div>
                <div class="pm-gallery-row">
                  ${gallery.map(g => `<div class="pm-gallery-item" title="${esc(g.name)}">
                    <img src="${g.url}" alt="${esc(p.name)} — ${esc(g.name)}" loading="lazy" />
                    ${fullAdmin && !deleted ? `<button type="button" class="pm-gallery-remove" data-gallery-remove="${esc(g.id)}" data-gallery-product="${esc(p.id)}" aria-label="Remove ${esc(g.name)}" title="Remove this gallery image">×</button>` : ""}
                  </div>`).join("")}
                </div>
              </div>` : ""}
              <div class="pm-actions">
                <div class="pm-img-actions">${imageButtons}</div>
                <div class="pm-edit-actions">
                  ${manageButtons}
                  <button class="btn btn-ghost btn-sm" data-stock="${p.id}">Stock</button>
                </div>
              </div>
            </div>
          </article>`;
        }).join("")}
      </div>`;
  }

  function mountProducts(q, root) {
    const fullAdmin = JA.isFullAdmin();
    const open = (id) => productModal(id);
    const addBtn = root.querySelector("#add-product");
    if (addBtn) addBtn.addEventListener("click", () => open(null));
    root.querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", () => open(b.dataset.edit)));
    root.querySelectorAll("[data-stock]").forEach(b => b.addEventListener("click", () => { location.hash = "#/admin?tab=inventory&pid=" + b.dataset.stock; }));

    root.querySelectorAll("[data-toggle-product]").forEach(b => b.addEventListener("click", () => {
      const p = JA.product(b.dataset.toggleProduct);
      if (!p) { JA.toast("Product not found.", true); return; }
      const next = p.status === "active" ? "archived" : "active";
      const r = JA.setProductStatus(p.id, next);
      if (!r.ok) { JA.toast(r.msg, true); return; }
      JA.render();
      const cat = JA.productCategory(p);
      if (next === "archived") JA.toast("Product deactivated — hidden from customers; stock and history preserved.");
      else if (cat && JA.isCategoryActive(cat)) JA.toast("Product activated.");
      else JA.toast("Product activated, but it stays hidden until its category is active.");
    }));

    root.querySelectorAll("[data-delete-product]").forEach(b => b.addEventListener("click", () => openProductDelete(b.dataset.deleteProduct)));
    root.querySelectorAll("[data-restore]").forEach(b => b.addEventListener("click", () => {
      const r = JA.restoreProduct(b.dataset.restore);
      if (!r.ok) { JA.toast(r.msg, true); return; }
      JA.render();
      JA.toast(r.msg);
    }));

    if (!fullAdmin) return;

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

    let pendingImages = null;
    const multiInput = root.querySelector("#pm-images-input");
    const pickImages = (productId) => {
      if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
      pendingImages = productId;
      multiInput.value = "";
      multiInput.click();
    };
    if (multiInput) {
      multiInput.addEventListener("change", () => {
        const files = Array.from(multiInput.files || []);
        const productId = pendingImages;
        pendingImages = null;
        if (!files.length || !productId) return;
        for (const file of files) {
          const err = JA.imageStore.validateFile(file);
          if (err) { JA.toast((file.name ? file.name + ": " : "") + err, true); return; }
        }
        openProductImagesPreview(productId, files);
      });
    }
    root.querySelectorAll("[data-images-upload]").forEach(b => b.addEventListener("click", () => pickImages(b.dataset.imagesUpload)));
    root.querySelectorAll("[data-gallery-remove]").forEach(b => b.addEventListener("click", () => openGalleryImageRemove(b.dataset.galleryProduct, b.dataset.galleryRemove)));
  }

  function openProductImagesPreview(productId, files) {
    const p = JA.product(productId);
    if (!p) { JA.toast("Product not found.", true); return; }
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
    const hasPrimary = JA.imageStore.has(productId);
    const previewUrls = files.map(f => URL.createObjectURL(f));
    const title = "Upload Product Images";
    const body = `
      <div class="img-preview">
        <div class="multi-preview">
          ${files.map((f, i) => `<div class="multi-preview-item">
            <img src="${previewUrls[i]}" alt="Preview ${esc(f.name || ("image " + (i + 1)))}" />
            ${!hasPrimary && i === 0 ? `<span class="pm-img-badge uploaded">Main image</span>` : ""}
          </div>`).join("")}
        </div>
        <div class="img-preview-meta">
          <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(p.name)}</h3>
          <ul class="multi-file-list">
            ${files.map((f, i) => `<li>${esc(f.name || ("image " + (i + 1)))} · ${Math.max(0.01, f.size / (1024 * 1024)).toFixed(2)} MB${!hasPrimary && i === 0 ? " · main image" : " · gallery"}</li>`).join("")}
          </ul>
          <div class="notice small">
            ${hasPrimary
              ? `The existing main product image will stay unchanged. All ${files.length} selected image${files.length === 1 ? "" : "s"} will be added to this product's gallery.`
              : `${esc(files[0].name || "The first image")} will be saved as the main product image${files.length > 1 ? ` and the remaining ${files.length - 1} image${files.length - 1 === 1 ? "" : "s"} will be added to the gallery` : ""}.`}
            Click <strong>Upload Product Images</strong> to preview-save them for this product only. Existing products and images will not change.
          </div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn" id="pm-multi-save">Upload Product Images</button>
            <button class="btn btn-ghost" id="pm-multi-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal(title, body, {
      onClose() { previewUrls.forEach(url => URL.revokeObjectURL(url)); },
      onMount(m) {
        const saveBtn = m.querySelector("#pm-multi-save");
        const cancelBtn = m.querySelector("#pm-multi-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        saveBtn.addEventListener("click", () => {
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
          saveBtn.disabled = true; saveBtn.textContent = "Saving…";
          const extras = hasPrimary ? files : files.slice(1);
          const primaryStep = hasPrimary
            ? Promise.resolve()
            : JA.imageStore.save(productId, files[0]).then(() => {
                p.image = files[0].name || "uploaded-image";
                p.updatedAt = JA.today();
                JA.save();
              });
          primaryStep.then(() => extras.length ? JA.imageStore.saveGallery(productId, extras) : Promise.resolve([]))
            .then(savedExtras => {
              JA.closeModal();
              JA.render();
              const added = (hasPrimary ? 0 : 1) + (savedExtras ? savedExtras.length : 0);
              JA.toast(added + " product image" + (added === 1 ? "" : "s") + " saved for " + p.name + ".");
            }).catch(err => {
              saveBtn.disabled = false; saveBtn.textContent = title;
              JA.toast(err && err.message ? err.message : "Could not save product images.", true);
            });
        });
      }
    });
  }

  function openGalleryImageRemove(productId, imageId) {
    const p = JA.product(productId);
    const gallery = JA.imageStore && typeof JA.imageStore.getGallery === "function" ? JA.imageStore.getGallery(productId) : [];
    const item = gallery.find(g => g.id === imageId);
    if (!p || !item) { JA.toast("Gallery image not found.", true); return; }
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
    const sizeMb = Math.max(0.01, (item.size || 0) / (1024 * 1024)).toFixed(2);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box"><img src="${item.url}" alt="${esc(item.name || p.name)}" /></div>
        <div class="img-preview-meta">
          <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(p.name)}</h3>
          <p class="small muted" style="margin:0 0 4px"><strong>${esc(item.name || "gallery image")}</strong></p>
          <p class="small muted" style="margin:0 0 12px">${esc(item.type || "image")} · ${sizeMb} MB</p>
          <div class="notice small">Remove this additional gallery image? The main product image, product details and other images will not change. This cannot be undone.</div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn btn-danger" id="gallery-remove-confirm">Remove Image</button>
            <button class="btn btn-ghost" id="gallery-remove-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal("Remove Gallery Image", body, {
      onMount(m) {
        const removeBtn = m.querySelector("#gallery-remove-confirm");
        const cancelBtn = m.querySelector("#gallery-remove-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        removeBtn.addEventListener("click", () => {
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage product images.", true); return; }
          removeBtn.disabled = true; removeBtn.textContent = "Removing…";
          JA.imageStore.removeGallery(productId, imageId).then(() => {
            JA.closeModal();
            JA.render();
            JA.toast("Gallery image removed for " + p.name + ". Main image is unchanged.");
          }).catch(err => {
            removeBtn.disabled = false; removeBtn.textContent = "Remove Image";
            JA.toast(err && err.message ? err.message : "Could not remove gallery image.", true);
          });
        });
      }
    });
  }

  function openProductDelete(productId) {
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage products.", true); return; }
    const p = JA.product(productId);
    if (!p) { JA.toast("Product not found.", true); return; }
    if (p.deletedAt) { JA.toast("Product is already removed.", true); return; }
    const usage = JA.productUsage(p);
    const linked = [];
    if (usage.orders) linked.push(usage.orders + " order" + (usage.orders === 1 ? "" : "s"));
    if (usage.designs) linked.push(usage.designs + " saved design" + (usage.designs === 1 ? "" : "s"));
    if (usage.purchaseOrders) linked.push(usage.purchaseOrders + " vendor PO" + (usage.purchaseOrders === 1 ? "" : "s"));
    if (usage.stock) linked.push(usage.stock + " pcs on hand");
    if (usage.movements) linked.push(usage.movements + " stock movement" + (usage.movements === 1 ? "" : "s"));
    const img = JA.productImage(p, p.colors[0] && p.colors[0].name);
    const body = `
      <div class="img-preview">
        <div class="img-preview-box"><img src="${img}" alt="${esc(p.name)}" /></div>
        <div class="img-preview-meta">
          <div class="eyebrow">${esc(p.category)} · ${esc(p.code)}</div>
          <h3 style="font-family:var(--serif);font-size:1.35rem;margin:4px 0 10px">${esc(p.name)}</h3>
          <div class="notice small">
            <strong>${esc(p.name)}</strong> will be removed from the customer shop, search, filters and category views immediately.
            ${linked.length ? `It has linked records: ${esc(linked.join(" · "))}. ` : ""}
            For safety this uses soft deletion/archiving — the product record, uploaded images, orders, stock and product history are kept, never erased. It can be restored from <strong>Show Removed</strong>.
          </div>
          <div class="row wrap" style="margin-top:16px;gap:8px">
            <button class="btn btn-danger" id="product-delete-confirm">Delete Product</button>
            <button class="btn btn-ghost" id="product-delete-cancel">Cancel</button>
          </div>
        </div>
      </div>`;
    JA.openModal("Delete Product", body, {
      onMount(m) {
        const confirmBtn = m.querySelector("#product-delete-confirm");
        const cancelBtn = m.querySelector("#product-delete-cancel");
        cancelBtn.addEventListener("click", () => JA.closeModal());
        confirmBtn.addEventListener("click", () => {
          const r = JA.archiveProduct(p.id);
          if (!r.ok) { JA.toast(r.msg, true); return; }
          JA.closeModal();
          JA.render();
          JA.toast(r.msg);
        });
      }
    });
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
    if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage products.", true); return; }
    const p = id ? JA.product(id) : null;
    if (id && (!p || p.deletedAt)) { JA.toast("Product not found.", true); return; }
    const isNew = !p;
    const cats = JA.categoryTreeWithDepth();
    const pCat = p ? JA.productCategory(p) : null;
    const selectedCat = p ? (pCat ? pCat.name : p.category) : (cats[0] ? cats[0].name : "");
    const defaultSizes = JA.categorySizes(selectedCat);
    const body = `
      <form id="product-form" class="stack">
        <div class="form-grid">
          <div class="field"><label>Product name</label><input class="input" name="name" required value="${p ? esc(p.name) : ""}" /></div>
          <div class="field"><label>Product code</label><input class="input" name="code" required value="${p ? esc(p.code) : "JA-"}" /></div>
          <div class="field"><label>Category</label><select class="select" name="category" required>${cats.map(c => `<option value="${esc(c.name)}" ${selectedCat === c.name ? "selected" : ""}>${"— ".repeat(c.depth)}${esc(c.name)}${c.status !== "active" ? " (inactive)" : ""}</option>`).join("")}</select></div>
          <div class="field"><label>Status</label><select class="select" name="status"><option ${p && p.status === "active" ? "selected" : ""}>active</option><option ${p && p.status === "archived" ? "selected" : ""}>archived</option></select></div>
          <div class="field"><label>Price (₹)</label><input class="input" name="price" type="number" min="0" step="1" value="${p ? p.price : 999}" /></div>
          <div class="field"><label>MOQ</label><input class="input" name="moq" type="number" min="1" value="${p ? p.moq : 10}" /></div>
          <div class="field"><label>Lead time</label><input class="input" name="lead" value="${p ? esc(p.lead) : "10–12 days"}" /></div>
          <div class="field"><label>Quote only</label><label class="check" style="padding-top:8px"><input type="checkbox" name="quoteOnly" ${p && p.quoteOnly ? "checked" : ""}/> Hide price</label></div>
        </div>
        <div class="field"><label>Colours (comma separated, optional Name:#hex)</label><input class="input" name="colors" value="${p ? esc(p.colors.map(c => c.name).join(", ")) : "Black, Ivory, Gold"}" /></div>
        <div class="field"><label>Sizes (comma separated)</label><input class="input" name="sizes" required value="${p ? esc((p.sizes || []).join(", ")) : esc(defaultSizes.join(", "))}" /></div>
        <div class="field"><label>Description</label><textarea class="textarea" name="desc">${p ? esc(p.desc) : ""}</textarea></div>
        <div class="notice small">Sizes default from the selected category; edit the sizes field to customise them for this product. Existing stock values are preserved and new colour/size combinations start at 0. Stock is managed separately in Inventory.</div>
        <button class="btn" type="submit">${isNew ? "Create product" : "Save product"}</button>
      </form>`;

    JA.openModal(isNew ? "Add Product" : "Edit " + p.name, body, {
      onMount(form) {
        const formEl = form.querySelector("#product-form");
        const catSelect = formEl.querySelector('[name="category"]');
        const sizesInput = formEl.querySelector('[name="sizes"]');
        if (catSelect && sizesInput) catSelect.addEventListener("change", () => {
          sizesInput.value = JA.categorySizes(catSelect.value).join(", ");
        });
        formEl.addEventListener("submit", (e) => {
          e.preventDefault();
          if (!JA.isFullAdmin()) { JA.toast("Only Admin/Owner accounts can manage products.", true); return; }
          const fd = Object.fromEntries(new FormData(e.target).entries());
          const colours = parseColours(fd.colors, p ? p.colors : null);
          const sizes = parseSizes(fd.sizes);
          if (!colours.length) { JA.toast("Add at least one colour.", true); return; }
          if (!sizes.length) { JA.toast("Add at least one size.", true); return; }
          const cat = JA.categoryByName(fd.category);
          if (!cat) { JA.toast("Choose a valid category.", true); return; }
          const now = JA.today();
          if (isNew) {
            const np = {
              id: JA.uid("p"), code: fd.code.trim(), name: fd.name.trim(), category: cat.name, categoryId: cat.id,
              price: Number(fd.price) || 0, quoteOnly: !!fd.quoteOnly, moq: Number(fd.moq) || 1,
              lead: fd.lead.trim(), desc: fd.desc.trim(), status: fd.status,
              colors: colours, segments: JA.categorySegments(cat), sizes, stock: {}, image: "",
              deletedAt: null, createdAt: now, updatedAt: now
            };
            colours.forEach(c => { np.stock[c.name] = {}; sizes.forEach(s => np.stock[c.name][s] = 0); });
            JA.state.products.push(np);
            JA.recordProductHistory(np, "Created");
            JA.logMovement({ productId: np.id, colour: "-", size: "-", delta: 0, note: "Product created" });
            JA.toast("Product created. Add stock in Inventory.");
          } else {
            const oldCat = JA.productCategory(p);
            const categoryChanged = !oldCat || oldCat.id !== cat.id;
            JA.recordProductHistory(p, "Before edit");
            p.name = fd.name.trim(); p.code = fd.code.trim(); p.category = cat.name; p.categoryId = cat.id;
            p.price = Number(fd.price) || 0; p.quoteOnly = !!fd.quoteOnly; p.moq = Number(fd.moq) || 1;
            p.lead = fd.lead.trim(); p.desc = fd.desc.trim(); p.status = fd.status;
            if (categoryChanged || !Array.isArray(p.segments) || !p.segments.length) p.segments = JA.categorySegments(cat);
            p.colors = colours; p.sizes = sizes; p.updatedAt = now;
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
  /* Online orders can only be fulfilled after a full, server-verified payment is recorded.
     Quote orders and manually settled offline payments (marked Paid by an admin) are allowed. */
  function paymentBlocksFulfilment(o) {
    return !!o && o.mode !== "quote" && o.paymentStatus !== "Paid";
  }

  function viewOrders() {
    const orders = JA.state.orders;
    return `
      <p class="small muted" style="margin-bottom:10px">Dispatch is allowed only when payment status is <strong>Paid</strong>. Pending, failed or partially paid online orders are blocked until the balance is received. Gateway payments are marked paid automatically after server verification.</p>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Order</th><th>Company</th><th>Qty</th><th>Total</th><th>Payment</th><th>Fulfilment</th><th>Actions</th></tr></thead>
        <tbody>${orders.length ? orders.map(o => `<tr>
          <td><a class="link" href="#/order/${o.id}">${esc(o.id)}</a><br/><span class="tiny muted">${JA.fmtDate(o.createdAt)}</span></td>
          <td>${esc(o.company)}<br/><span class="tiny muted">${esc(o.contact)}</span></td>
          <td>${orderQty(o)}</td><td>${money(o.total)}${Number(o.amountPaid) > 0 && Number(o.amountPaid) < Number(o.total) ? `<br/><span class="tiny muted">Paid ${money(o.amountPaid)}</span>` : ""}</td>
          <td><select class="select-sm" data-pay="${o.id}">${JA.PAY_STATUSES.map(s => `<option ${o.paymentStatus === s ? "selected" : ""}>${s}</option>`).join("")}</select>${o.paymentId ? `<br/><span class="tiny muted" title="${esc(o.paymentId)}">${esc(o.paymentId)}</span>` : ""}${o.mode !== "quote" && o.paymentStatus !== "Paid" && !o.paymentId ? `<br/><span class="tiny" style="color:#a33a35">Payment pending</span>` : ""}</td>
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
      if (["Shipped", "Delivered"].includes(next) && paymentBlocksFulfilment(o)) {
        sel.value = o.status;
        JA.toast("Payment not captured yet — " + o.id + " cannot be fulfilled until it is fully paid" + (o.paymentStatus === "Partially Paid" ? " (balance pending)." : "."), true);
        return;
      }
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
      const next = sel.value, prev = o.paymentStatus;
      if (next === prev) return;
      if (["Paid", "Partially Paid"].includes(next) && !o.paymentId) {
        if (!confirm("Mark " + o.id + " as " + next + " manually?\n\nUse this only for offline payments (bank transfer / cash) confirmed outside Razorpay. Gateway payments are marked automatically only after server verification.")) { sel.value = prev; return; }
        if (next === "Paid") { o.amountPaid = Number(o.total) || 0; o.dueNow = 0; o.advanceApplies = false; }
        o.paymentMethod = "Manual / offline";
        o.paymentGateway = o.paymentGateway && o.paymentGateway !== "Razorpay" ? o.paymentGateway : "Manual";
        o.timeline.push({ at: JA.today(), text: "Payment marked " + next + " manually by " + JA.user().name + " (offline settlement)" });
      } else if (!["Paid", "Partially Paid"].includes(next) && ["Paid", "Partially Paid"].includes(prev)) {
        if (!confirm("Change payment status from " + prev + " to " + next + "?\n\nGateway transactions are not changed by this. Use Payment Management to process refunds for verified payments.")) { sel.value = prev; return; }
        o.timeline.push({ at: JA.today(), text: "Payment status set to " + next + " manually by " + JA.user().name });
      } else {
        o.timeline.push({ at: JA.today(), text: "Payment status set to " + next + " by " + JA.user().name });
      }
      o.paymentStatus = next;
      JA.save(); JA.render(); JA.toast("Payment status updated.");
    }));
    root.querySelectorAll("[data-dispatch]").forEach(b => b.addEventListener("click", () => {
      const o = JA.state.orders.find(x => x.id === b.dataset.dispatch);
      if (!o) return;
      if (paymentBlocksFulfilment(o)) {
        JA.toast("Payment not captured yet — dispatch is blocked for " + o.id + " until it is fully paid.", true);
        return;
      }
      if (!confirm("Dispatch " + o.id + " and deduct stock?")) return;
      JA.deductOrderStock(o);
      o.status = "Shipped";
      o.timeline.push({ at: JA.today(), text: "Dispatched · stock deducted" });
      JA.save(); JA.render(); JA.toast("Order dispatched.");
    }));
  }

  /* ---------------- Payment Management ---------------- */
  function payBadge(status) {
    const map = {
      paid: ["Paid", "ok"], created: ["Pending", "warn"], cancelled: ["Cancelled", "bad"],
      partially_refunded: ["Partially Refunded", "info"], refunded: ["Refunded", "info"],
      captured: ["Captured", "ok"], failed: ["Failed", "bad"], authorized: ["Authorized", "warn"],
      processed: ["Processed", "ok"], pending: ["Pending", "warn"], refund_pending: ["Refund pending", "warn"]
    };
    const key = String(status || "").toLowerCase();
    const m = map[key] || [status || "—", ""];
    return `<span class="badge ${m[1]}">${esc(m[0])}</span>`;
  }
  const paiseMoney = (p) => money(Math.round(Number(p || 0)) / 100);

  function localPaymentsOverview() {
    const orders = (JA.state.orders || []).slice();
    const payOrders = orders.filter(o => o.mode !== "quote");
    const verifiedPaid = payOrders.reduce((n, o) => n + (Number(o.amountPaid) || 0), 0);
    const verifiedRefunded = payOrders.reduce((n, o) => n + (Number(o.amountRefunded) || 0), 0);
    const pending = payOrders.filter(o => ["Pending", "Failed"].includes(o.paymentStatus));
    const failed = payOrders.filter(o => o.paymentStatus === "Failed");
    return `
      <div class="panel" style="margin-top:16px">
        <div class="panel-head"><h2>Order-wise payment status (this browser)</h2><span class="badge">${payOrders.length} online order${payOrders.length === 1 ? "" : "s"}</span></div>
        <p class="small muted" style="margin-bottom:10px">Orders saved in this browser. Rows paid through Razorpay show server-confirmed amounts, payment IDs and refunds.</p>
        <div class="kpis" style="margin-bottom:14px">
          <div class="kpi"><span>Verified paid</span><strong>${paiseMoney(verifiedPaid * 100)}</strong></div>
          <div class="kpi"><span>Refunded</span><strong>${paiseMoney(verifiedRefunded * 100)}</strong></div>
          <div class="kpi"><span>Payment pending</span><strong>${pending.length}</strong></div>
          <div class="kpi"><span>Last status failed</span><strong>${failed.length}</strong></div>
        </div>
        ${payOrders.length ? `<div class="table-wrap"><table class="data">
          <thead><tr><th>Order</th><th>Customer</th><th>Type</th><th>Order value</th><th>Paid</th><th>Refunded</th><th>Payment status</th><th>Transaction ID</th><th>Fulfilment</th><th></th></tr></thead>
          <tbody>${payOrders.map(o => {
            const paid = Number(o.amountPaid) || 0;
            const refunded = Number(o.amountRefunded) || 0;
            const type = o.paymentLookupKey ? "Razorpay" : (o.paymentStatus === "Paid" ? "Legacy / manual" : "Not started");
            return `<tr>
              <td><strong>${esc(o.id)}</strong><br/><span class="tiny muted">${JA.fmtDate(o.createdAt)}</span></td>
              <td>${esc(o.company)}<br/><span class="tiny muted">${esc(o.contact || "")}</span></td>
              <td>${type}<br/><span class="tiny muted">${esc(o.paymentMethod || "")}</span></td>
              <td>${money(o.total)}</td>
              <td>${paid > 0 ? paiseMoney(paid * 100) : "—"}</td>
              <td>${refunded > 0 ? paiseMoney(refunded * 100) : "—"}</td>
              <td>${JA.badge(o.paymentStatus)}</td>
              <td>${o.paymentId ? `<code class="tiny">${esc(o.paymentId)}</code>` : "—"}</td>
              <td>${JA.badge(o.status)}</td>
              <td><a class="btn btn-ghost btn-sm" href="#/order/${encodeURIComponent(o.id)}">View</a></td>
            </tr>`;
          }).join("")}</tbody></table></div>` : `<div class="empty-state" style="padding:22px"><p class="small muted">No online orders yet in this browser.</p></div>`}
      </div>`;
  }

  function viewPayments() {
    return `
      <div id="pay-admin-root">
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Payment Management</h2><span class="badge gold">Razorpay</span></div>
          <div id="pay-admin-connect"><div class="hint">Checking payment server…</div></div>
        </div>
        <div id="pay-admin-body"></div>
        ${localPaymentsOverview()}
      </div>`;
  }

  function openRefundModal(paymentId, refundablePaise, appOrderId, onDone) {
    const maxRupees = Math.round(Number(refundablePaise || 0)) / 100;
    if (!(maxRupees > 0)) { JA.toast("Nothing is refundable on this payment.", true); return; }
    JA.openModal("Issue refund · " + appOrderId, `
      <form id="refund-form" class="stack">
        <div class="notice">The refund goes back to the customer’s original payment method through Razorpay. Refunds cannot be cancelled once processed. Every refund is recorded with its refund ID and status.</div>
        <div class="between"><span class="small muted">Payment ID</span><code class="small">${esc(paymentId)}</code></div>
        <div class="between"><span class="small muted">Maximum refundable</span><strong>${JA.money(maxRupees)}</strong></div>
        <div class="field"><label>Refund amount (INR) *</label><input class="input" name="amount" type="number" min="1" max="${maxRupees}" step="0.01" value="${maxRupees}" required /></div>
        <div class="field"><label>Reason *</label><input class="input" name="reason" required maxlength="200" placeholder="e.g. Order cancelled before dispatch" /></div>
        <div id="refund-error" class="notice" style="display:none;border-color:#e3b9b4;background:#f7e4e2;color:#7c2d28"></div>
        <button class="btn btn-block" type="submit">Refund via Razorpay</button>
        <div class="hint">Full refund by default — reduce the amount for a partial refund. Refund status updates from Razorpay webhooks or the Recheck action.</div>
      </form>`, {
      onMount(body) {
        const form = body.querySelector("#refund-form");
        const errEl = body.querySelector("#refund-error");
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          errEl.style.display = "none";
          const amount = Number(form.amount.value);
          const reason = form.reason.value.trim();
          if (!(amount > 0)) { errEl.textContent = "Enter a refund amount greater than zero."; errEl.style.display = ""; return; }
          if (amount > maxRupees + 0.001) { errEl.textContent = "Refund amount cannot exceed " + JA.money(maxRupees) + "."; errEl.style.display = ""; return; }
          if (!reason) { errEl.textContent = "A refund reason is required."; errEl.style.display = ""; return; }
          const btn = form.querySelector("button[type=submit]");
          btn.disabled = true; btn.textContent = "Processing refund…";
          try {
            const res = await JA.payments.adminRequest("/api/admin/payments/refund", {
              method: "POST",
              body: { paymentId, amountPaise: Math.round(amount * 100), reason, idempotencyKey: "rf-" + appOrderId + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8) }
            });
            JA.closeModal();
            JA.toast(res.refundStatus === "processed" ? "Refund processed." : "Refund initiated — pending until Razorpay processes it.");
            if (onDone) onDone();
          } catch (err) {
            btn.disabled = false; btn.textContent = "Refund via Razorpay";
            if (err.code === "ADMIN_AUTH_REQUIRED") { JA.closeModal(); JA.toast("Admin session expired. Reconnect the payment console.", true); if (onDone) onDone(true); return; }
            errEl.textContent = err.message || "Refund failed. Please try again.";
            errEl.style.display = "";
          }
        });
      }
    });
  }

  function mountPayments(root) {
    const connectEl = root.querySelector("#pay-admin-connect");
    const bodyEl = root.querySelector("#pay-admin-body");
    if (!connectEl || !bodyEl) return;
    const api = JA.payments;
    if (!api) { connectEl.innerHTML = `<div class="notice">Payment module failed to load. Reload the page and try again.</div>`; return; }
    let filters = { q: "", status: "", from: "", to: "" };

    function queryString() {
      const p = new URLSearchParams();
      Object.keys(filters).forEach(k => { if (filters[k]) p.set(k, filters[k]); });
      const s = p.toString();
      return s ? "?" + s : "";
    }

    function renderDisconnected(message) {
      bodyEl.innerHTML = "";
      connectEl.innerHTML = `
        <form id="pay-connect-form" class="pay-connect">
          <div class="notice">The Payment Management console reads and refunds payments through the secure payment server. Enter the <strong>payment admin password</strong> configured on the server (<code>ADMIN_PASSWORD</code>). It is separate from shop logins and is never stored in the browser.</div>
          ${message ? `<div class="notice" style="border-color:#e3b9b4;background:#f7e4e2;color:#7c2d28">${esc(message)}</div>` : ""}
          <div class="between wrap" style="align-items:flex-end">
            <div class="field grow" style="min-width:220px"><label>Payment admin password</label><input class="input" type="password" name="password" required autocomplete="current-password" placeholder="Enter server admin password" /></div>
            <button class="btn" type="submit">Connect payment console</button>
          </div>
          <div class="hint">If <code>ADMIN_PASSWORD</code> is not set, the server generates a password at startup and prints it in its console log (intended for local testing only).</div>
        </form>`;
      const form = connectEl.querySelector("#pay-connect-form");
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true; btn.textContent = "Connecting…";
        try { await api.adminLogin(form.password.value); await loadData(); }
        catch (err) { btn.disabled = false; btn.textContent = "Connect payment console"; renderDisconnected(err.message || "Could not connect to the payment server."); }
      });
    }

    async function loadData() {
      if (!api.adminToken()) { renderDisconnected(""); return; }
      connectEl.innerHTML = `<div class="hint">Connecting to payment server…</div>`;
      bodyEl.innerHTML = `<div class="panel"><div class="hint">Loading payment records…</div></div>`;
      try {
        const data = await api.adminRequest("/api/admin/payments" + queryString());
        renderConnected(data);
      } catch (err) {
        if (err.code === "ADMIN_AUTH_REQUIRED") { renderDisconnected("Your payment console session expired. Enter the admin password again."); return; }
        connectEl.innerHTML = `
          <div class="notice" style="border-color:#e3b9b4;background:#f7e4e2;color:#7c2d28"><strong>Payment server not reachable.</strong> ${esc(err.message || "")} Local order records below are still available; live gateway data appears once the payment backend is running and this console is connected.</div>
          <div class="row" style="margin-top:10px"><button class="btn btn-sm" id="pay-retry-load">Retry connection</button><button class="btn btn-ghost btn-sm" id="pay-change-pw">Use a different password</button></div>`;
        bodyEl.innerHTML = "";
        connectEl.querySelector("#pay-retry-load").addEventListener("click", loadData);
        connectEl.querySelector("#pay-change-pw").addEventListener("click", () => { api.adminLogout(); renderDisconnected(""); });
      }
    }

    async function exportReport(btn) {
      const original = btn.textContent;
      btn.disabled = true; btn.textContent = "Preparing…";
      try {
        const q = queryString().replace(/^\?/, "");
        const out = await api.adminExport(q);
        const url = URL.createObjectURL(out.blob);
        const a = document.createElement("a");
        a.href = url; a.download = out.filename; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        JA.toast("Payment report exported: " + out.filename);
      } catch (err) {
        if (err.code === "ADMIN_AUTH_REQUIRED") { renderDisconnected("Your payment console session expired. Enter the admin password again."); return; }
        JA.toast(err.message || "Could not export the payment report.", true);
      }
      btn.disabled = false; btn.textContent = original;
    }

    function renderConnected(data) {
      const st = data.stats;
      const envLabel = st.environment === "live" ? "LIVE MODE" : st.environment === "test" ? "TEST MODE" : st.environment === "mock" ? "MOCK MODE (local tests)" : "NOT CONFIGURED";
      const envClass = st.environment === "live" ? "ok" : st.environment === "test" ? "warn" : "bad";
      connectEl.innerHTML = `
        <div class="between wrap">
          <div class="row wrap"><span class="badge ${envClass}">${envLabel}</span><span class="small muted">Connected as payments admin · refreshed ${esc(JA.fmtDateTime(data.generatedAt))}</span></div>
          <div class="row"><button class="btn btn-ghost btn-sm" id="pay-refresh">Refresh</button><button class="btn btn-ghost btn-sm" id="pay-disconnect">Disconnect</button></div>
        </div>`;
      connectEl.querySelector("#pay-refresh").addEventListener("click", loadData);
      connectEl.querySelector("#pay-disconnect").addEventListener("click", () => { api.adminLogout(); renderDisconnected("Disconnected from the payment console."); });

      const kpi = (label, value, sub) => `<div class="kpi"><span>${label}</span><strong>${value}</strong>${sub ? `<small class="kpi-sub">${sub}</small>` : ""}</div>`;
      const notices = [];
      if (st.environment === "mock") notices.push(`<div class="notice" style="margin-bottom:14px"><strong>Mock mode:</strong> the server is running with <code>PAYMENTS_MODE=mock</code>. No real money moves — use this only for local testing.</div>`);
      if (st.environment === "unconfigured") notices.push(`<div class="notice" style="margin-bottom:14px"><strong>Razorpay keys not configured:</strong> add <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code> to the server environment to start accepting payments.</div>`);
      if (!data.webhookConfigured) notices.push(`<div class="notice" style="margin-bottom:14px"><strong>Webhook secret not set:</strong> add <code>RAZORPAY_WEBHOOK_SECRET</code> and point Razorpay webhooks to <code>/api/webhooks/razorpay</code> (events: payment.captured, payment.failed, payment.authorized, order.paid, refund.created, refund.processed, refund.failed).</div>`);
      if (st.duplicateCount > 0) notices.push(`<div class="notice" style="margin-bottom:14px"><strong>${st.duplicateCount} duplicate / mismatched payment(s)</strong> (${paiseMoney(st.duplicatePaidPaise)}) were captured but are excluded from collected totals. Review the Transactions table and refund them if needed.</div>`);

      const statusOpts = [["", "All statuses"], ["paid", "Paid"], ["pending", "Pending / cancelled / abandoned"], ["failed", "Failed (no capture)"], ["partially_refunded", "Partially refunded"], ["refunded", "Refunded"], ["duplicate", "Duplicate payment flagged"]];
      const orderRows = data.orders.map(o => {
        const customer = o.customer || {};
        return `<tr>
          <td><strong>${esc(o.appOrderId)}</strong><br/><span class="tiny muted">${esc(o.providerOrderId)}</span><br/><span class="tiny muted">Receipt ${esc(o.receipt)}</span></td>
          <td>${esc(customer.name || "—")}<br/><span class="tiny muted">${esc(customer.company || "")}</span><br/><span class="tiny muted">${esc(customer.email || customer.mobile || "")}</span></td>
          <td>${o.mode === "mock" ? "Mock test" : (o.environment === "live" ? "Live" : "Test")}<br/><span class="tiny muted">${esc(o.paymentKind)} · ${o.items.length} item${o.items.length === 1 ? "" : "s"}</span></td>
          <td>${paiseMoney(o.orderTotalPaise)}<br/><span class="tiny muted">Due now ${paiseMoney(o.amountPaise)}</span></td>
          <td>${paiseMoney(o.capturedPaise)}${o.refundPendingPaise > 0 ? `<br/><span class="tiny muted">Pending refund ${paiseMoney(o.refundPendingPaise)}</span>` : ""}</td>
          <td>${paiseMoney(o.refundedPaise)}</td>
          <td>${payBadge(o.status)}${o.paymentId ? `<br/><span class="tiny muted">${esc(o.paymentId)}</span>` : ""}${o.latestFailure ? `<br/><span class="tiny" style="color:#a33a35">${esc(o.latestFailure.description || o.latestFailure.code || "Payment failed")}</span>` : ""}</td>
          <td class="small">${esc(JA.fmtDateTime(o.createdAt))}${o.paidAt ? `<br/><span class="tiny muted">Paid ${esc(JA.fmtDateTime(o.paidAt))}</span>` : ""}</td>
          <td><div class="table-actions"><button class="btn btn-ghost btn-sm" type="button" data-pay-reconcile="${esc(o.providerOrderId)}">${o.mode === "mock" ? "Refresh" : "Recheck"}</button></div></td>
        </tr>`;
      }).join("");

      const txRows = [];
      data.orders.forEach(o => (o.transactions || []).forEach(t => txRows.push({ t, o })));
      const txHtml = txRows.map(({ t, o }) => `<tr>
          <td><code class="tiny">${esc(t.paymentId)}</code></td>
          <td><a class="link" href="#/order/${encodeURIComponent(o.appOrderId)}">${esc(o.appOrderId)}</a><br/><span class="tiny muted">${esc(o.customer.name || "")}</span></td>
          <td>${paiseMoney(t.amountPaise)}</td>
          <td>${esc(t.method ? JA.payments.methodLabel(t.method) : "—")}</td>
          <td>${payBadge(t.status)}${t.duplicateOfPaid ? ` <span class="badge bad">Duplicate</span>` : ""}${t.signatureVerified ? `<br/><span class="tiny muted">Signature verified</span>` : ""}</td>
          <td>${t.errorDescription || t.errorCode ? `<span class="tiny" style="color:#a33a35">${esc(t.errorDescription || t.errorCode)}</span>${t.errorCode && t.errorDescription ? `<br/><span class="tiny muted">${esc(t.errorCode)}</span>` : ""}` : "—"}</td>
          <td class="small">${esc(JA.fmtDateTime(t.createdAt))}</td>
          <td>${t.refundablePaise > 0 ? `<button class="btn btn-ghost btn-sm" type="button" data-pay-refund="${esc(t.paymentId)}" data-refundable="${t.refundablePaise}" data-app-order="${esc(o.appOrderId)}">Refund</button>` : "—"}</td>
        </tr>`).join("");

      const refundHtml = data.refunds.map(r => `<tr>
          <td><code class="tiny">${esc(r.refundId)}</code></td>
          <td><code class="tiny">${esc(r.paymentId)}</code><br/><a class="link tiny" href="#/order/${encodeURIComponent(r.appOrderId)}">${esc(r.appOrderId)}</a></td>
          <td>${paiseMoney(r.amountPaise)}</td>
          <td>${payBadge(r.status)}</td>
          <td>${esc(r.reason || "—")}</td>
          <td class="small">${esc(JA.fmtDateTime(r.updatedAt || r.createdAt))}</td>
        </tr>`).join("");

      const customerHtml = data.customers.map(c => `<tr>
          <td><strong>${esc(c.name || "—")}</strong><br/><span class="tiny muted">${esc(c.company || "")}</span></td>
          <td>${esc(c.email || "—")}<br/><span class="tiny muted">${esc(c.mobile || "")}</span></td>
          <td>${c.ordersCount}</td>
          <td>${c.paidOrders} paid · ${c.pendingOrders} pending</td>
          <td>${c.failedAttempts}</td>
          <td>${paiseMoney(c.capturedPaise)}</td>
          <td>${paiseMoney(c.refundedPaise)}</td>
          <td><strong>${paiseMoney(c.netPaise)}</strong></td>
          <td class="small">${esc(JA.fmtDateTime(c.lastPaymentAt))}</td>
        </tr>`).join("");

      const webhookHtml = data.webhooks.map(w => `<tr>
          <td><code class="tiny">${esc(w.eventId)}</code></td>
          <td>${esc(w.eventType || "—")}</td>
          <td>${w.signatureValid ? `<span class="badge ok">Verified</span>` : `<span class="badge bad">Invalid</span>`}</td>
          <td>${w.processed ? `<span class="badge ok">Processed</span>` : `<span class="badge warn">Not processed</span>`}</td>
          <td class="small">${esc(JA.fmtDateTime(w.receivedAt))}</td>
          <td>${w.error ? `<span class="tiny" style="color:#a33a35">${esc(w.error)}</span>` : "—"}</td>
        </tr>`).join("");

      bodyEl.innerHTML = `
        <div class="kpis">
          ${kpi("Net collected", paiseMoney(st.netCollectedPaise), `Gross ${paiseMoney(st.grossCollectedPaise)}`)}
          ${kpi("Successful payments", String(st.successfulCount), "Captured transactions")}
          ${kpi("Failed payments", String(st.failedCount), "Declined / cancelled attempts")}
          ${kpi("Pending payments", String(st.pendingCount), `${paiseMoney(st.pendingAmountPaise)} awaiting`)}
          ${kpi("Refunded", paiseMoney(st.refundedPaise), `${st.refundProcessedCount} processed refund${st.refundProcessedCount === 1 ? "" : "s"}`)}
          ${kpi("Refund pending", paiseMoney(st.refundPendingPaise), `${st.refundPendingCount} pending · ${st.refundFailedCount} failed`)}
          ${kpi("Advance collected", paiseMoney(st.advanceCollectedPaise), "Part-payments on orders")}
          ${kpi("Payment orders", String(st.orderCount), `${st.paidOrderCount} paid · ${st.duplicateCount} duplicate flagged`)}
        </div>
        ${notices.join("")}
        <form id="pay-filters" class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Payment records</h2><span class="small muted">Showing ${data.orders.length} of ${st.orderCount} payment order${st.orderCount === 1 ? "" : "s"}</span></div>
          <div class="pay-filter-grid">
            <div class="field"><label>Search</label><input class="input" name="q" value="${esc(data.filters.q)}" placeholder="Order, payment ID, customer, email" /></div>
            <div class="field"><label>Payment status</label><select class="select" name="status">${statusOpts.map(([v, l]) => `<option value="${v}" ${data.filters.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
            <div class="field"><label>From</label><input class="input" type="date" name="from" value="${esc(data.filters.from)}" /></div>
            <div class="field"><label>To</label><input class="input" type="date" name="to" value="${esc(data.filters.to)}" /></div>
            <div class="field pay-filter-actions"><label>Actions</label><div class="row wrap"><button class="btn btn-sm" type="submit">Apply</button><button class="btn btn-ghost btn-sm" type="button" id="pay-reset">Reset</button><button class="btn btn-ghost btn-sm" type="button" id="pay-export">Export Excel</button></div></div>
          </div>
        </form>
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Order-wise payments</h2><span class="small muted">Amounts in INR</span></div>
          ${data.orders.length ? `<div class="table-wrap" style="border:0"><table class="data" style="min-width:980px">
            <thead><tr><th>App order / Razorpay order</th><th>Customer</th><th>Type</th><th>Order total</th><th>Captured</th><th>Refunded</th><th>Status</th><th>Created / paid</th><th></th></tr></thead>
            <tbody>${orderRows}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No payment orders match the current filters.</p></div>`}
        </div>
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Transactions</h2><span class="small muted">${txRows.length} shown · signature-verified, captured and failed attempts</span></div>
          ${txRows.length ? `<div class="table-wrap" style="border:0"><table class="data" style="min-width:900px">
            <thead><tr><th>Payment transaction ID</th><th>App order / customer</th><th>Amount</th><th>Method</th><th>Status</th><th>Error</th><th>Created</th><th>Refund</th></tr></thead>
            <tbody>${txHtml}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No transactions for the current filters.</p></div>`}
        </div>
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Refunds</h2><span class="small muted">${data.refunds.length} shown of ${st.refundCount}</span></div>
          ${data.refunds.length ? `<div class="table-wrap" style="border:0"><table class="data" style="min-width:780px">
            <thead><tr><th>Refund ID</th><th>Payment / app order</th><th>Amount</th><th>Refund status</th><th>Reason</th><th>Updated</th></tr></thead>
            <tbody>${refundHtml}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No refunds recorded.</p></div>`}
        </div>
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head"><h2>Customer payment history</h2><span class="small muted">${data.customers.length} customer${data.customers.length === 1 ? "" : "s"} · all dates</span></div>
          ${data.customers.length ? `<div class="table-wrap" style="border:0"><table class="data" style="min-width:900px">
            <thead><tr><th>Customer</th><th>Contact</th><th>Orders</th><th>Payment state</th><th>Failed</th><th>Captured</th><th>Refunded</th><th>Net paid</th><th>Last activity</th></tr></thead>
            <tbody>${customerHtml}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No customer payments yet.</p></div>`}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Webhook events</h2><span class="small muted">Endpoint: POST /api/webhooks/razorpay · latest ${data.webhooks.length}</span></div>
          ${data.webhooks.length ? `<div class="table-wrap" style="border:0"><table class="data" style="min-width:760px">
            <thead><tr><th>Event ID</th><th>Type</th><th>Signature</th><th>Result</th><th>Received</th><th>Note</th></tr></thead>
            <tbody>${webhookHtml}</tbody></table></div>` : `<div class="empty-state" style="padding:24px"><p class="small muted">No webhook events received yet. Configure the webhook URL in the Razorpay dashboard.</p></div>`}
        </div>`;

      const filterForm = bodyEl.querySelector("#pay-filters");
      filterForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(filterForm);
        filters = { q: String(fd.get("q") || "").trim(), status: String(fd.get("status") || ""), from: String(fd.get("from") || ""), to: String(fd.get("to") || "") };
        loadData();
      });
      filterForm.querySelector("#pay-reset").addEventListener("click", () => { filters = { q: "", status: "", from: "", to: "" }; loadData(); });
      filterForm.querySelector("#pay-export").addEventListener("click", (e) => exportReport(e.currentTarget));

      bodyEl.querySelectorAll("[data-pay-reconcile]").forEach(btn => btn.addEventListener("click", async () => {
        const original = btn.textContent;
        btn.disabled = true; btn.textContent = "Checking…";
        try {
          const res = await api.adminRequest("/api/admin/payments/reconcile", { method: "POST", body: { providerOrderId: btn.dataset.payReconcile } });
          JA.toast("Payment order refreshed — status: " + (res.paymentStatus || res.status || "updated") + ".");
          await loadData();
        } catch (err) {
          if (err.code === "ADMIN_AUTH_REQUIRED") { renderDisconnected("Your payment console session expired. Enter the admin password again."); return; }
          JA.toast(err.message || "Could not refresh this payment order.", true);
          btn.disabled = false; btn.textContent = original;
        }
      }));

      bodyEl.querySelectorAll("[data-pay-refund]").forEach(btn => btn.addEventListener("click", () => {
        openRefundModal(btn.dataset.payRefund, Number(btn.dataset.refundable || 0), btn.dataset.appOrder, (authExpired) => {
          if (authExpired) renderDisconnected("Your payment console session expired. Enter the admin password again.");
          else loadData();
        });
      }));
    }

    if (api.adminToken()) loadData(); else renderDisconnected("");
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
