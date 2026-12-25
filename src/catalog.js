/* Dynamic category catalogue + category image storage.
   Additive layer: existing seed products, legacy image records and customer pages stay intact.
   Categories live in localStorage state.categories; uploaded category images live in their own IndexedDB. */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;

  const SEED_NAMES = Array.isArray(JA.categories) ? JA.categories.slice() : [];
  const FALLBACK_SIZES = (JA.sizesFor && JA.sizesFor.Shirts ? JA.sizesFor.Shirts : ["XS", "S", "M", "L", "XL", "XXL", "3XL"]).slice();
  const DEFAULT_SEGMENTS = (JA.segments || []).map(s => s.id);
  const SEEDED_AT = new Date().toISOString();

  function nowIso() { return new Date().toISOString(); }
  function clean(s) { return String(s == null ? "" : s).trim(); }
  function slug(s) { return clean(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function cloneSizes(a) { return Array.isArray(a) && a.length ? a.slice() : FALLBACK_SIZES.slice(); }

  function seedId(name) {
    return "cat-" + (slug(name) || "category");
  }

  function seedCategories() {
    const used = new Set();
    return SEED_NAMES.map((name, i) => {
      let id = seedId(name);
      let n = 2;
      while (used.has(id)) { id = seedId(name) + "-" + n; n += 1; }
      used.add(id);
      const sizes = (JA.sizesFor && JA.sizesFor[name]) || FALLBACK_SIZES;
      const segments = (JA.segmentsFor && JA.segmentsFor[name]) || ["reseller"];
      return {
        id, name, parentId: null, order: i + 1, status: "active",
        image: "", sizes: sizes.slice(), segments: segments.slice(),
        createdAt: SEEDED_AT, updatedAt: SEEDED_AT, deletedAt: null
      };
    });
  }

  function allCats() {
    return JA.state && Array.isArray(JA.state.categories) ? JA.state.categories : [];
  }
  function liveCats(state) {
    const cats = state && Array.isArray(state.categories) ? state.categories : allCats();
    return cats.filter(c => c && !c.deletedAt);
  }
  function sortCats(a, b) {
    const ao = Number(a.order) || 0, bo = Number(b.order) || 0;
    if (ao !== bo) return ao - bo;
    const at = String(a.createdAt || ""), bt = String(b.createdAt || "");
    if (at !== bt) return at.localeCompare(bt);
    return String(a.name || "").localeCompare(String(b.name || ""));
  }

  function treeRows(cats) {
    const out = [];
    const ids = new Set(cats.map(c => c.id));
    const childrenOf = (pid) => cats.filter(c => (pid ? c.parentId === pid : (!c.parentId || !ids.has(c.parentId)))).sort(sortCats);
    const seen = new Set();
    function walk(parentId, depth) {
      childrenOf(parentId).forEach(c => {
        if (seen.has(c.id)) return;
        seen.add(c.id);
        out.push(Object.assign({}, c, { depth }));
        walk(c.id, depth + 1);
      });
    }
    walk(null, 0);
    // Orphans (if any legacy data had a broken parent) remain visible in admin.
    cats.slice().sort(sortCats).forEach(c => {
      if (!seen.has(c.id)) { seen.add(c.id); out.push(Object.assign({}, c, { depth: 0 })); }
    });
    return out;
  }

  function writeGuard() {
    if (!JA.isFullAdmin || !JA.isFullAdmin()) {
      return "Only Admin/Owner accounts can manage categories and products.";
    }
    return "";
  }

  /* ---------- Seed + safe legacy migration ---------- */
  JA.seedCategories = seedCategories;

  JA.ensureCatalogState = function (state) {
    let changed = false;
    if (!state.categories || !Array.isArray(state.categories) || !state.categories.length) {
      state.categories = seedCategories();
      changed = true;
    } else {
      const usedIds = new Set();
      state.categories.forEach((raw, index) => {
        if (!raw || !clean(raw.name)) { changed = true; return; }
        let id = clean(raw.id);
        if (!id || usedIds.has(id)) { id = JA.uid("cat"); changed = true; }
        usedIds.add(id);
        const before = JSON.stringify(raw);
        raw.id = id;
        raw.name = clean(raw.name);
        raw.parentId = raw.parentId ? clean(raw.parentId) : null;
        const order = Number(raw.order);
        if (!Number.isFinite(order)) { raw.order = index + 1; changed = true; }
        if (!["active", "inactive"].includes(raw.status)) { raw.status = "active"; changed = true; }
        raw.image = raw.image || "";
        if (!Array.isArray(raw.sizes) || !raw.sizes.length) {
          raw.sizes = ((JA.sizesFor && JA.sizesFor[raw.name]) || FALLBACK_SIZES).slice();
          changed = true;
        }
        if (!Array.isArray(raw.segments) || !raw.segments.length) {
          raw.segments = ((JA.segmentsFor && JA.segmentsFor[raw.name]) || (raw.name ? ["reseller"] : DEFAULT_SEGMENTS)).slice();
          changed = true;
        }
        raw.createdAt = raw.createdAt || SEEDED_AT;
        raw.updatedAt = raw.updatedAt || raw.createdAt;
        raw.deletedAt = raw.deletedAt || null;
        if (before !== JSON.stringify(raw)) changed = true;
      });
      state.categories = state.categories.filter(c => c && clean(c.name));
      const ids = new Set(state.categories.map(c => c.id));
      state.categories.forEach(c => {
        if (c.parentId && (!ids.has(c.parentId) || c.parentId === c.id)) { c.parentId = null; changed = true; }
      });
    }
    return changed;
  };

  /* ---------- Dynamic catalogue readers ---------- */
  // Existing code reads JA.categories for navigation, filters, footer and validation.
  // Turn it into an active-only, ordered, dynamic list so additions appear everywhere.
  Object.defineProperty(JA, "categories", {
    configurable: true,
    enumerable: true,
    get() {
      return JA.state ? JA.activeCategoryNames() : SEED_NAMES.slice();
    }
  });

  JA.categoryById = (id) => liveCats().find(c => c.id === id) || null;
  JA.categoryByName = (name) => {
    const n = clean(name).toLowerCase();
    return liveCats().find(c => c.name.toLowerCase() === n) || null;
  };
  JA.productCategory = (p) => {
    if (!p) return null;
    if (p.categoryId) {
      const byId = allCats().find(c => c.id === p.categoryId && !c.deletedAt);
      if (byId) return byId;
    }
    return JA.categoryByName(p.category);
  };
  JA.categoryExists = (name, id) => {
    if (id) {
      const c = allCats().find(x => x.id === id && !x.deletedAt);
      if (c) return true;
    }
    return !!JA.categoryByName(name);
  };

  JA.categoryTreeWithDepth = () => treeRows(liveCats());

  JA.isCategoryActive = function (catOrId) {
    let c = typeof catOrId === "string" ? JA.categoryById(catOrId) : catOrId;
    if (!c || c.deletedAt) return false;
    const seen = new Set();
    while (c) {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      if (c.status !== "active" || c.deletedAt) return false;
      if (!c.parentId) return true;
      c = JA.categoryById(c.parentId);
      if (!c) return false;
    }
    return true;
  };

  JA.activeCategories = () => JA.categoryTreeWithDepth().filter(row => JA.isCategoryActive(row));
  JA.activeCategoryNames = () => JA.activeCategories().map(row => row.name);

  JA.isDescendant = function (candidateId, ancestorId) {
    let c = allCats().find(x => x.id === candidateId && !x.deletedAt);
    const seen = new Set();
    while (c && c.parentId) {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      if (c.parentId === ancestorId) return true;
      c = allCats().find(x => x.id === c.parentId && !x.deletedAt);
    }
    return false;
  };

  JA.categorySizes = function (catOrName) {
    const c = typeof catOrName === "object" && catOrName ? catOrName : JA.categoryByName(catOrName);
    return cloneSizes(c && c.sizes ? c.sizes : ((JA.sizesFor && JA.sizesFor[catOrName]) || FALLBACK_SIZES));
  };
  JA.categorySegments = function (catOrName) {
    const c = typeof catOrName === "object" && catOrName ? catOrName : JA.categoryByName(catOrName);
    if (c && Array.isArray(c.segments) && c.segments.length) return c.segments.slice();
    const legacy = JA.segmentsFor && JA.segmentsFor[typeof catOrName === "string" ? catOrName : (c && c.name)];
    return (legacy || DEFAULT_SEGMENTS).slice();
  };
  JA.nextCategoryOrder = function (parentId) {
    const pid = parentId || null;
    const siblings = liveCats().filter(c => (c.parentId || null) === pid);
    return siblings.reduce((max, c) => Math.max(max, Number(c.order) || 0), 0) + 1;
  };
  JA.categoryImage = function (catOrId) {
    const c = typeof catOrId === "object" && catOrId ? catOrId : (typeof catOrId === "string" ? JA.categoryById(catOrId) : null);
    if (!c || !JA.categoryImageStore) return "";
    return JA.categoryImageStore.getUrl(c.id) || "";
  };

  JA.productVisible = (p) => {
    if (!p || p.deletedAt || p.status !== "active") return false;
    const c = JA.productCategory(p);
    return !!(c && JA.isCategoryActive(c));
  };

  JA.productUsage = function (p) {
    const s = JA.state;
    const id = p && p.id;
    const orders = (s.orders || []).filter(o => (o.items || []).some(it => it.productId === id)).length;
    const designs = (s.designs || []).filter(d => d.productId === id).length;
    const purchaseOrders = (s.purchaseOrders || []).filter(po => (po.items || []).some(it => it.productId === id)).length;
    const movements = (s.movements || []).filter(m => m.productId === id).length;
    const history = (s.productHistory || []).filter(h => h.productId === id).length;
    const stock = Object.values((p && p.stock) || {}).reduce((sum, bySize) =>
      sum + Object.values(bySize || {}).reduce((a, q) => a + (Number(q) || 0), 0), 0);
    return { orders, designs, purchaseOrders, movements, stock, history };
  };

  /* ---------- Category writes (Admin/Owner only) ---------- */
  JA.saveCategory = function (input) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const state = JA.state;
    const list = allCats();
    const name = clean(input && input.name);
    if (!name) return { ok: false, msg: "Category name is required." };
    if (name.length > 60) return { ok: false, msg: "Category name must be 60 characters or fewer." };
    const editingId = input && input.id ? input.id : null;
    const current = editingId ? list.find(c => c.id === editingId && !c.deletedAt) : null;
    if (editingId && !current) return { ok: false, msg: "Category not found." };
    if (list.some(c => c !== current && !c.deletedAt && c.name.toLowerCase() === name.toLowerCase())) {
      return { ok: false, msg: "A category with that name already exists." };
    }
    let parentId = input && input.parentId ? input.parentId : null;
    let parent = null;
    if (parentId) {
      parent = list.find(c => c.id === parentId && !c.deletedAt);
      if (!parent) return { ok: false, msg: "Choose a valid parent category." };
      if (current && (parent.id === current.id || JA.isDescendant(parent.id, current.id))) {
        return { ok: false, msg: "A category cannot be placed under itself or its own subcategory." };
      }
    } else {
      parentId = null;
    }
    let order = Number(input && input.order);
    if (!Number.isFinite(order) || order < 0) return { ok: false, msg: "Display order must be zero or a positive number." };
    order = Math.floor(order);
    const now = nowIso();

    if (!current) {
      const cat = {
        id: JA.uid("cat"), name, parentId, order, status: "active", image: "",
        sizes: parent ? cloneSizes(parent.sizes) : FALLBACK_SIZES.slice(),
        segments: parent ? JA.categorySegments(parent) : DEFAULT_SEGMENTS.slice(),
        createdAt: now, updatedAt: now, deletedAt: null
      };
      list.push(cat);
      JA.save();
      return { ok: true, cat, msg: "Category added." };
    }

    const oldName = current.name;
    const rename = oldName !== name;
    const linked = state.products.filter(p => p.categoryId === current.id || (!p.categoryId && p.category === oldName));
    if (rename) linked.forEach(p => JA.recordProductHistory(p, "Before category rename"));
    current.name = name;
    current.parentId = parentId;
    current.order = order;
    current.updatedAt = now;
    if (rename) {
      linked.forEach(p => {
        p.category = name;
        p.categoryId = current.id;
        p.updatedAt = now;
      });
    }
    JA.save();
    return { ok: true, cat: current, msg: rename ? "Category updated and linked products renamed." : "Category updated." };
  };

  JA.setCategoryStatus = function (id, status) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const cat = JA.categoryById(id);
    if (!cat) return { ok: false, msg: "Category not found." };
    if (!["active", "inactive"].includes(status)) return { ok: false, msg: "Invalid category status." };
    cat.status = status;
    cat.updatedAt = nowIso();
    JA.save();
    return { ok: true, cat, msg: status === "active" ? "Category activated." : "Category deactivated — hidden from customers." };
  };

  JA.categoryReferenceInfo = function (id) {
    const cat = JA.categoryById(id);
    if (!cat) return { ok: false, products: [], children: [] };
    const products = (JA.state.products || []).filter(p => p.categoryId === cat.id || p.category === cat.name);
    const children = liveCats().filter(c => c.parentId === cat.id);
    return { ok: true, cat, products, children };
  };

  JA.deleteCategory = function (id) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const cat = JA.categoryById(id);
    if (!cat) return { ok: false, msg: "Category not found." };
    const info = JA.categoryReferenceInfo(id);
    if (info.products.length || info.children.length) {
      const bits = [];
      if (info.products.length) bits.push(info.products.length + " product" + (info.products.length === 1 ? "" : "s"));
      if (info.children.length) bits.push(info.children.length + " subcategor" + (info.children.length === 1 ? "y" : "ies"));
      return { ok: false, msg: "Cannot delete this category while it still has " + bits.join(" and ") + ". Move/remove those links first or deactivate it." };
    }
    JA.state.categories = allCats().filter(c => c.id !== id);
    JA.save();
    if (JA.categoryImageStore) {
      try { JA.categoryImageStore.remove(id).catch(() => {}); } catch (e) {}
    }
    return { ok: true, msg: "Category deleted." };
  };

  /* ---------- Product lifecycle helpers (Admin/Owner only, safe archive) ---------- */
  JA.setProductStatus = function (id, status) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const p = JA.product(id);
    if (!p || p.deletedAt) return { ok: false, msg: "Product not found." };
    if (!["active", "archived"].includes(status)) return { ok: false, msg: "Invalid product status." };
    if (status === "active") {
      const checked = JA.validateProduct(p);
      if (!checked.ok) return { ok: false, msg: "Cannot activate product: " + checked.issues[0] };
    }
    p.status = status;
    p.updatedAt = nowIso();
    JA.recordProductHistory(p, status === "active" ? "Activated" : "Deactivated");
    JA.save();
    const cat = JA.productCategory(p);
    return {
      ok: true, product: p,
      msg: status === "active"
        ? (cat && JA.isCategoryActive(cat) ? "Product activated." : "Product activated, but it stays hidden until its category is active.")
        : "Product deactivated — hidden from customers; stock and history preserved."
    };
  };

  JA.archiveProduct = function (id) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const p = JA.product(id);
    if (!p) return { ok: false, msg: "Product not found." };
    if (p.deletedAt) return { ok: true, product: p, msg: "Product is already removed." };
    p.deletedAt = nowIso();
    p.status = "archived";
    p.updatedAt = p.deletedAt;
    JA.recordProductHistory(p, "Removed from shop (safe archive)");
    JA.save();
    return { ok: true, product: p, msg: "Product removed from shop; records, images and history were kept safely archived." };
  };

  JA.restoreProduct = function (id) {
    const err = writeGuard();
    if (err) return { ok: false, msg: err };
    const p = JA.product(id);
    if (!p || !p.deletedAt) return { ok: false, msg: "Removed product not found." };
    p.deletedAt = null;
    p.status = "archived";
    p.updatedAt = nowIso();
    JA.recordProductHistory(p, "Restored as archived");
    JA.save();
    return { ok: true, product: p, msg: "Product restored as archived. Use Activate to publish it again." };
  };

  /* ---------- Category image store (separate IndexedDB, additive) ---------- */
  JA.categoryImageStore = (function () {
    const DB_NAME = "johnaxen-apparel-category-images";
    const DB_VERSION = 1;
    const STORE = "images";
    const urls = new Map();
    const meta = new Map();
    let dbPromise = null;
    let initPromise = null;

    function validate(file) {
      if (JA.imageStore && typeof JA.imageStore.validateFile === "function") return JA.imageStore.validateFile(file);
      if (!file) return "Please choose an image file.";
      return "";
    }
    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) { reject(new Error("This browser does not support secure local image storage.")); return; }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "categoryId" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("Could not open the category image store."));
      });
      return dbPromise;
    }
    function readAll() {
      return openDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error || new Error("Could not read category images."));
      }));
    }
    function putRecord(rec) {
      return openDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(rec);
        tx.oncomplete = () => resolve(rec);
        tx.onerror = () => reject(tx.error || new Error("Could not store the category image."));
        tx.onabort = () => reject(tx.error || new Error("Category image storage was aborted."));
      }));
    }
    function deleteRecord(categoryId) {
      return openDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(categoryId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("Could not remove the category image."));
        tx.onabort = () => reject(tx.error || new Error("Category image removal was aborted."));
      }));
    }
    function remember(categoryId, blob, rec) {
      const prev = urls.get(categoryId);
      if (prev) URL.revokeObjectURL(prev);
      urls.set(categoryId, URL.createObjectURL(blob));
      meta.set(categoryId, {
        name: rec.name || "", type: rec.type || blob.type || "image/*",
        size: rec.size || blob.size || 0, updatedAt: rec.updatedAt || null
      });
    }
    function init() {
      if (initPromise) return initPromise;
      initPromise = readAll().then(records => {
        records.forEach(rec => {
          if (rec && rec.categoryId && rec.blob) remember(rec.categoryId, rec.blob, rec);
        });
        return true;
      }).catch(err => {
        console.warn("Category image store unavailable:", err);
        return false;
      });
      return initPromise;
    }
    function save(categoryId, file) {
      if (!JA.isFullAdmin || !JA.isFullAdmin()) return Promise.reject(new Error("Only Admin/Owner accounts can manage category images."));
      const err = validate(file);
      if (err) return Promise.reject(new Error(err));
      const rec = {
        categoryId, blob: file, name: file.name || categoryId + "-category-image",
        type: file.type || "image/*", size: file.size, updatedAt: nowIso()
      };
      return putRecord(rec).then(() => { remember(categoryId, file, rec); return rec; });
    }
    function remove(categoryId) {
      if (!JA.isFullAdmin || !JA.isFullAdmin()) return Promise.reject(new Error("Only Admin/Owner accounts can manage category images."));
      return deleteRecord(categoryId).then(() => {
        const prev = urls.get(categoryId);
        if (prev) URL.revokeObjectURL(prev);
        urls.delete(categoryId);
        meta.delete(categoryId);
      });
    }
    return {
      init, save, remove, validateFile: validate,
      getUrl: (categoryId) => urls.get(categoryId) || "",
      has: (categoryId) => urls.has(categoryId),
      getMeta: (categoryId) => meta.get(categoryId) || null
    };
  })();
})();
