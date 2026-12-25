/* Product image store — IndexedDB-backed blob storage with an in-memory URL cache.
   This keeps large image files out of the product records and localStorage.
   Legacy single-image records stay in the "images" store; multiple product images
   are stored additively in the "gallery" store so existing uploads are untouched.
   Production note: replace the IndexedDB operations with server-side upload/storage
   endpoints and store only the returned file reference on the product. */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const DB_NAME = "johnaxen-apparel-images";
  const DB_VERSION = 2;
  const STORE = "images";
  const GALLERY = "gallery";
  const MAX_BYTES = 12 * 1024 * 1024;
  const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const ALLOWED_EXT = /\.(jpe?g|png|webp)$/i;

  const urls = new Map();
  const meta = new Map();
  const gallery = new Map();
  let dbPromise = null;
  let initPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("This browser does not support secure local image storage."));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "productId" });
        }
        if (!db.objectStoreNames.contains(GALLERY)) {
          const store = db.createObjectStore(GALLERY, { keyPath: "id" });
          store.createIndex("productId", "productId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Could not open the image store."));
    });
    return dbPromise;
  }

  function readAll() {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("Could not read stored images."));
    }));
  }

  function readAllGallery() {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(GALLERY, "readonly");
      const req = tx.objectStore(GALLERY).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error || new Error("Could not read stored gallery images."));
    }));
  }

  function putRecord(rec) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(rec);
      tx.oncomplete = () => resolve(rec);
      tx.onerror = () => reject(tx.error || new Error("Could not store the image."));
      tx.onabort = () => reject(tx.error || new Error("Image storage was aborted."));
    }));
  }

  function deleteRecord(productId) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(productId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Could not remove the image."));
      tx.onabort = () => reject(tx.error || new Error("Image removal was aborted."));
    }));
  }

  function putGalleryRecords(records) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(GALLERY, "readwrite");
      const store = tx.objectStore(GALLERY);
      records.forEach(rec => store.put(rec));
      tx.oncomplete = () => resolve(records);
      tx.onerror = () => reject(tx.error || new Error("Could not store the gallery images."));
      tx.onabort = () => reject(tx.error || new Error("Gallery image storage was aborted."));
    }));
  }

  function deleteGalleryRecord(imageId) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(GALLERY, "readwrite");
      tx.objectStore(GALLERY).delete(imageId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Could not remove the gallery image."));
      tx.onabort = () => reject(tx.error || new Error("Gallery image removal was aborted."));
    }));
  }

  function remember(productId, blob, rec) {
    const prev = urls.get(productId);
    if (prev) URL.revokeObjectURL(prev);
    const url = URL.createObjectURL(blob);
    urls.set(productId, url);
    meta.set(productId, {
      name: rec.name || "",
      type: rec.type || blob.type || "image/*",
      size: rec.size || blob.size || 0,
      updatedAt: rec.updatedAt || null
    });
  }

  function rememberGallery(rec) {
    const prev = gallery.get(rec.id);
    if (prev && prev.url) URL.revokeObjectURL(prev.url);
    gallery.set(rec.id, {
      id: rec.id,
      productId: rec.productId,
      url: URL.createObjectURL(rec.blob),
      name: rec.name || "",
      type: rec.type || rec.blob.type || "image/*",
      size: rec.size || rec.blob.size || 0,
      createdAt: rec.createdAt || rec.updatedAt || null,
      updatedAt: rec.updatedAt || null
    });
  }

  function validateFile(file) {
    if (!file) return "Please choose an image file.";
    const type = String(file.type || "").toLowerCase();
    const name = String(file.name || "");
    if (!ALLOWED_TYPES.includes(type) && !ALLOWED_EXT.test(name)) {
      return "Only JPG, JPEG, PNG and WEBP images are allowed.";
    }
    if (type && !ALLOWED_TYPES.includes(type)) {
      return "Only JPG, JPEG, PNG and WEBP images are allowed.";
    }
    if (!Number.isFinite(file.size) || file.size <= 0) return "That image file is empty or unreadable.";
    if (file.size > MAX_BYTES) return "Image is too large. Maximum size is 12 MB.";
    return "";
  }

  function init() {
    if (initPromise) return initPromise;
    initPromise = Promise.all([
      readAll(),
      readAllGallery().catch(err => {
        console.warn("Product gallery image store unavailable:", err);
        return [];
      })
    ]).then(([records, galleryRecords]) => {
      records.forEach(rec => {
        if (rec && rec.productId && rec.blob) remember(rec.productId, rec.blob, rec);
      });
      galleryRecords.forEach(rec => {
        if (rec && rec.id && rec.productId && rec.blob) rememberGallery(rec);
      });
      return true;
    }).catch(err => {
      console.warn("Product image store unavailable:", err);
      return false;
    });
    return initPromise;
  }

  function getUrl(productId) {
    return urls.get(productId) || "";
  }

  function has(productId) {
    return urls.has(productId);
  }

  function getMeta(productId) {
    return meta.get(productId) || null;
  }

  function getGallery(productId) {
    return [...gallery.values()]
      .filter(g => g.productId === productId)
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")) || String(a.id).localeCompare(String(b.id)));
  }

  function save(productId, file) {
    if (!JA.isFullAdmin || !JA.isFullAdmin()) {
      return Promise.reject(new Error("Only Admin/Owner accounts can manage product images."));
    }
    const err = validateFile(file);
    if (err) return Promise.reject(new Error(err));
    const rec = {
      productId: productId,
      blob: file,
      name: file.name || productId + "-image",
      type: file.type || "image/*",
      size: file.size,
      updatedAt: new Date().toISOString()
    };
    return putRecord(rec).then(() => {
      remember(productId, file, rec);
      return rec;
    });
  }

  function remove(productId) {
    if (!JA.isFullAdmin || !JA.isFullAdmin()) {
      return Promise.reject(new Error("Only Admin/Owner accounts can manage product images."));
    }
    return deleteRecord(productId).then(() => {
      const prev = urls.get(productId);
      if (prev) URL.revokeObjectURL(prev);
      urls.delete(productId);
      meta.delete(productId);
    });
  }

  function saveGallery(productId, files) {
    if (!JA.isFullAdmin || !JA.isFullAdmin()) {
      return Promise.reject(new Error("Only Admin/Owner accounts can manage product images."));
    }
    const list = Array.from(files || []);
    if (!list.length) return Promise.reject(new Error("Choose at least one image file."));
    for (const file of list) {
      const err = validateFile(file);
      if (err) return Promise.reject(new Error((file && file.name ? file.name + ": " : "") + err));
    }
    const now = Date.now();
    const records = list.map((file, idx) => {
      const stamp = new Date(now + idx).toISOString();
      return {
        id: JA.uid("gi"),
        productId: productId,
        blob: file,
        name: file.name || productId + "-gallery-image",
        type: file.type || "image/*",
        size: file.size,
        createdAt: stamp,
        updatedAt: stamp
      };
    });
    return putGalleryRecords(records).then(() => {
      records.forEach(rememberGallery);
      return records.map(rec => {
        const item = gallery.get(rec.id);
        return Object.assign({}, item);
      });
    });
  }

  function removeGallery(productId, imageId) {
    if (!JA.isFullAdmin || !JA.isFullAdmin()) {
      return Promise.reject(new Error("Only Admin/Owner accounts can manage product images."));
    }
    const rec = gallery.get(imageId);
    if (rec && rec.productId !== productId) return Promise.reject(new Error("Gallery image not found for this product."));
    return deleteGalleryRecord(imageId).then(() => {
      const prev = gallery.get(imageId);
      if (prev && prev.url) URL.revokeObjectURL(prev.url);
      gallery.delete(imageId);
    });
  }

  function clearAll() {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction([STORE, GALLERY], "readwrite");
      tx.objectStore(STORE).clear();
      tx.objectStore(GALLERY).clear();
      tx.oncomplete = () => {
        urls.forEach(url => URL.revokeObjectURL(url));
        urls.clear();
        meta.clear();
        gallery.forEach(item => { if (item.url) URL.revokeObjectURL(item.url); });
        gallery.clear();
        resolve();
      };
      tx.onerror = () => reject(tx.error || new Error("Could not clear stored images."));
    }));
  }

  JA.imageStore = {
    init,
    save,
    remove,
    saveGallery,
    removeGallery,
    getGallery,
    clearAll,
    getUrl,
    has,
    getMeta,
    validateFile,
    maxBytes: MAX_BYTES,
    allowedLabel: "JPG, JPEG, PNG, WEBP"
  };
})();
