/* Product customiser — canvas editor, logo/text layers, approval downloads */
window.JA = window.JA || {};

(function () {
  "use strict";
  const JA = window.JA;
  const esc = JA.escape;

  JA.views.customize = function (q, id) {
    const p = JA.product(id);
    if (!p || (JA.productVisible && !JA.productVisible(p))) return { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Product unavailable</h3><p>This style is not currently available in the shop.</p><a class="btn" href="#/store">Back to shop</a></div></div></section>` };
    const u = JA.user();
    const colour = q.get("colour") || (p.colors[0] && p.colors[0].name);
    const size = q.get("size") || p.sizes[0];

    const html = `
      <section class="section">
        <div class="container">
          <div class="page-head">
            <div>
              <div class="eyebrow">Design studio · ${esc(p.category)}</div>
              <h1>Customise ${esc(p.name)}</h1>
              <div class="small muted">${esc(p.code)} · ${esc(colour)} · ${u ? esc(u.company) : "Sign in to save this design"}</div>
            </div>
            <a class="btn btn-ghost btn-sm" href="#/product/${p.id}?colour=${encodeURIComponent(colour)}">Back to product</a>
          </div>

          <div class="custom-layout">
            <div class="canvas-panel">
              <div class="canvas-stage">
                <canvas id="design-canvas" width="600" height="700" aria-label="Product design canvas"></canvas>
              </div>
              <div class="between" style="margin-top:10px">
                <div class="small muted" id="canvas-caption">Drag artwork to place it. Use the gold handles to resize and rotate.</div>
                <span class="badge gold" id="spec-badge">Print · 24 × 18 cm</span>
              </div>
              <div class="notice" style="margin-top:12px;font-size:11.5px">Visual preview only. Physical print / embroidery dimensions are recorded separately below and included in the approval file.</div>
            </div>

            <div class="custom-controls">
              <div class="control-card">
                <h3>Product</h3>
                <div class="label">Colour</div>
                <div class="colour-row" id="c-colours">
                  ${p.colors.map(c => `<a class="colour-chip ${c.name === colour ? "active" : ""}" href="#/customize/${p.id}?colour=${encodeURIComponent(c.name)}&size=${encodeURIComponent(size)}">
                    <span class="swatch" style="background:${c.hex}"></span>${esc(c.name)}</a>`).join("")}
                </div>
                <div class="form-grid" style="margin-top:12px">
                  <div class="field"><label>Size for mockup</label>
                    <select class="select" id="c-size">${p.sizes.map(s => `<option ${s === size ? "selected" : ""}>${s}</option>`).join("")}</select>
                  </div>
                  <div class="field"><label>Quantity</label><input class="input" id="c-qty" type="number" min="${p.moq}" value="${p.moq}" inputmode="numeric" /></div>
                </div>
                <div class="small muted" style="margin-top:4px">MOQ ${p.moq} · ${esc(p.lead)} lead time</div>
              </div>

              <div class="control-card">
                <h3>Artwork</h3>
                 <label class="upload-zone" for="logo-input">
                   <strong>Upload logo</strong><br/>
                   <span class="tiny">PNG, JPG, SVG or PDF · CDR accepted as an attachment for manual processing</span>
                 </label>
                 <input id="logo-input" type="file" accept="image/png,image/jpeg,image/svg+xml,application/pdf,.cdr" class="hidden" />
                 <button class="btn btn-ghost btn-sm btn-block" id="use-brand-logo" type="button" style="margin-top:8px">Use JOHN AXEN logo in preview</button>
                <div class="row" style="margin-top:10px">
                  <input class="input grow" id="text-input" placeholder="Add company name or text" />
                  <input id="text-colour" type="color" value="#b08d57" style="width:44px;height:40px;padding:2px;border:1px solid var(--line);border-radius:8px;background:#fff" />
                  <button class="btn btn-sm" id="add-text" type="button">Add</button>
                </div>
                <div class="layer-list" id="layer-list" style="margin-top:10px"></div>
                <div class="row" style="margin-top:8px">
                  <button class="btn btn-ghost btn-sm" id="remove-layer" type="button">Remove selected</button>
                  <button class="btn btn-ghost btn-sm" id="remove-bg" type="button">Remove white bg</button>
                </div>
              </div>

              <div class="control-card">
                <h3>Decoration</h3>
                <div class="segmented" id="method-seg">
                  <button type="button" class="active" data-method="Print">Print</button>
                  <button type="button" data-method="Embroidery">Embroidery</button>
                </div>
                <div class="form-grid" style="margin-top:12px">
                  <div class="field"><label>Placement</label>
                    <select class="select" id="placement">
                      ${["Left chest", "Right chest", "Back", "Sleeve", "Cap front"].map(x => `<option ${p.category === "Caps" && x === "Cap front" ? "selected" : ""}>${x}</option>`).join("")}
                    </select>
                  </div>
                  <div class="field"><label>View</label>
                    <select class="select" id="view-select"><option value="front">Front</option><option value="back">Back</option></select>
                  </div>
                </div>
                <div class="form-grid" style="margin-top:12px">
                  <div class="field"><label>Width</label><input class="input" id="dim-w" type="number" min="1" step="0.5" value="24" /></div>
                  <div class="field"><label>Height</label><input class="input" id="dim-h" type="number" min="1" step="0.5" value="18" /></div>
                  <div class="field"><label>Unit</label><select class="select" id="dim-unit"><option value="cm">cm</option><option value="in">inches</option></select></div>
                </div>
                <div class="hint" style="margin-top:8px">These measurements are the production specification and are not scaled to the mockup.</div>
              </div>

              <div class="control-card">
                <h3>Save &amp; approve</h3>
                <div class="stack">
                  <button class="btn btn-block" id="save-design">Save design</button>
                  <button class="btn btn-ghost btn-block" id="approve-design">Approve design</button>
                  <button class="btn btn-dark btn-block" id="cart-design">Add design to cart</button>
                  <hr/>
                  <div class="label">Download approval mockup</div>
                  <div class="row">
                    <button class="btn btn-ghost btn-sm grow" id="dl-png">PNG</button>
                    <button class="btn btn-ghost btn-sm grow" id="dl-jpg">JPG</button>
                    <button class="btn btn-ghost btn-sm grow" id="dl-pdf">PDF</button>
                  </div>
                  <div class="hint">Includes company name, product, colour, method, placement, logo dimensions and the visual mockup.</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>`;

    return {
      html,
      mount(root) {
        const canvas = root.querySelector("#design-canvas");
        const ctx = canvas.getContext("2d");
        const W = canvas.width, H = canvas.height;

        const ed = {
          product: p, colour, view: "front", method: "Print", placement: p.category === "Caps" ? "Cap front" : "Left chest",
          width: 24, height: 18, unit: "cm", size, layers: [], selected: null,
          images: {}, productImg: null, mode: null, start: null, layerStart: null, offset: { x: 0, y: 0 },
          designId: null, attachments: []
        };

        const layerList = root.querySelector("#layer-list");
        const caption = root.querySelector("#canvas-caption");
        const badge = root.querySelector("#spec-badge");

        function specText() {
          const dim = ed.width + " × " + ed.height + " " + ed.unit;
          return `${ed.method} · ${ed.placement} · ${dim}`;
        }
        function refreshSpec() {
          badge.textContent = specText();
          caption.textContent = ed.selected
            ? (ed.selected.type === "text" ? "Text layer selected — drag, resize or rotate." : "Logo layer selected — drag, resize or rotate.")
            : "Drag artwork to place it. Use the gold handles to resize and rotate.";
        }

        function loadProduct() {
          const im = new Image();
          im.onload = () => { ed.productImg = im; draw(); };
          im.src = JA.productImage(p, ed.colour, ed.view);
        }

        function getImage(src) {
          if (ed.images[src]) return ed.images[src];
          const im = new Image();
          im.onload = () => draw();
          im.src = src;
          ed.images[src] = im;
          return im;
        }

        function brandLogoSrc() {
          const c = (p.colors || []).find(x => x.name === ed.colour) || {};
          const hex = String(c.hex || "#777777").replace("#", "");
          const n = parseInt(hex, 16);
          const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
          const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          return luma < 0.58 ? JA.logoSrc : JA.logoDarkSrc;
        }

        function addImageLayer(src, name) {
          const im = new Image();
          im.onload = () => {
            const max = 190;
            const ratio = Math.min(max / im.width, max / im.height, 1);
            const layer = {
              id: JA.uid("ly"), type: "image", src, name,
              x: 300, y: 300,
              w: Math.max(40, im.width * ratio),
              h: Math.max(40, im.height * ratio),
              rot: 0
            };
            ed.layers.push(layer);
            ed.selected = layer;
            renderLayers(); draw(); refreshSpec();
            JA.toast("Logo added to the product preview. Drag to position it.");
          };
          im.onerror = () => JA.toast("Could not load the logo preview.", true);
          im.src = src;
        }

        function draw(showHandles) {
          ctx.clearRect(0, 0, W, H);
          if (ed.productImg) {
            const im = ed.productImg;
            if (JA.isProductPhoto(im.src)) {
              ctx.fillStyle = "#f7f2e8";
              ctx.fillRect(0, 0, W, H);
              const s = Math.min(W / im.width, H / im.height);
              const dw = im.width * s, dh = im.height * s;
              ctx.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh);
            } else {
              ctx.drawImage(im, 0, 0, W, H);
            }
          }
          ed.layers.forEach((l) => {
            ctx.save();
            ctx.translate(l.x, l.y);
            ctx.rotate(l.rot);
            if (l.type === "image") {
              const im = getImage(l.src);
              if (im.complete) ctx.drawImage(im, -l.w / 2, -l.h / 2, l.w, l.h);
            } else {
              ctx.font = `600 ${Math.max(10, l.h * 0.82)}px Georgia, serif`;
              ctx.fillStyle = l.color || "#b08d57";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(l.text, 0, 0);
            }
            ctx.restore();
          });

          if (showHandles !== false && ed.selected) {
            const l = ed.selected;
            ctx.save();
            ctx.translate(l.x, l.y);
            ctx.rotate(l.rot);
            ctx.strokeStyle = "#c6a15b";
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h);
            ctx.setLineDash([]);
            const hs = 9;
            [[-l.w / 2, -l.h / 2], [l.w / 2, -l.h / 2], [-l.w / 2, l.h / 2], [l.w / 2, l.h / 2]].forEach(([x, y]) => {
              ctx.fillStyle = "#c6a15b"; ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs);
              ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs);
            });
            ctx.beginPath();
            ctx.moveTo(0, -l.h / 2);
            ctx.lineTo(0, -l.h / 2 - 26);
            ctx.strokeStyle = "#c6a15b"; ctx.lineWidth = 1.5; ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, -l.h / 2 - 30, 6, 0, Math.PI * 2);
            ctx.fillStyle = "#0b0b0d"; ctx.fill();
            ctx.strokeStyle = "#c6a15b"; ctx.stroke();
            ctx.restore();
          }
        }

        function renderLayers() {
          layerList.innerHTML = ed.layers.length ? ed.layers.map((l, i) => `
            <div class="layer-item ${ed.selected === l ? "active" : ""}" data-layer="${l.id}">
              <span class="grow">${l.type === "text" ? "T · " + esc(l.text).slice(0, 22) : "Logo · " + esc(l.name || "upload")}</span>
              <span class="tiny muted">${Math.round(l.w)}×${Math.round(l.h)}</span>
            </div>`).join("") : `<div class="hint">No artwork yet — upload a logo or add text.</div>`;
          layerList.querySelectorAll("[data-layer]").forEach(el => {
            el.addEventListener("click", () => {
              ed.selected = ed.layers.find(l => l.id === el.dataset.layer);
              renderLayers(); draw(); refreshSpec();
            });
          });
        }

        /* pointer helpers */
        const pt = (e) => {
          const r = canvas.getBoundingClientRect();
          return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
        };
        const local = (l, x, y) => {
          const dx = x - l.x, dy = y - l.y, a = -l.rot;
          return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
        };
        const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
        const rotateHandle = (l) => ({ x: l.x - Math.sin(l.rot) * (-l.h / 2 - 30), y: l.y + Math.cos(l.rot) * (-l.h / 2 - 30) });
        const resizeHandle = (l) => ({ x: l.x + Math.cos(l.rot) * (l.w / 2) - Math.sin(l.rot) * (l.h / 2), y: l.y + Math.sin(l.rot) * (l.w / 2) + Math.cos(l.rot) * (l.h / 2) });

        canvas.addEventListener("pointerdown", (e) => {
          const pnt = pt(e);
          canvas.setPointerCapture(e.pointerId);
          if (ed.selected) {
            if (near(pnt, rotateHandle(ed.selected), 16)) {
              ed.mode = "rotate"; ed.start = pnt; ed.layerStart = { rot: ed.selected.rot }; return;
            }
            if (near(pnt, resizeHandle(ed.selected), 16)) {
              ed.mode = "resize";
              ed.start = pnt;
              ed.layerStart = { w: ed.selected.w, h: ed.selected.h, d: Math.max(8, Math.hypot(pnt.x - ed.selected.x, pnt.y - ed.selected.y)) };
              return;
            }
          }
          const hit = [...ed.layers].reverse().find(l => {
            const q = local(l, pnt.x, pnt.y);
            return Math.abs(q.x) <= l.w / 2 + 8 && Math.abs(q.y) <= l.h / 2 + 8;
          });
          if (hit) {
            ed.selected = hit;
            ed.mode = "drag";
            const q = local(hit, pnt.x, pnt.y);
            ed.offset = { x: q.x, y: q.y };
            ed.layerStart = { x: hit.x, y: hit.y };
          } else {
            ed.selected = null;
            ed.mode = null;
          }
          renderLayers(); draw(); refreshSpec();
        });

        canvas.addEventListener("pointermove", (e) => {
          if (!ed.mode || !ed.selected) return;
          e.preventDefault();
          const pnt = pt(e);
          const l = ed.selected;
          if (ed.mode === "drag") {
            l.x = pnt.x - ed.offset.x;
            l.y = pnt.y - ed.offset.y;
          } else if (ed.mode === "rotate") {
            l.rot = Math.atan2(pnt.y - l.y, pnt.x - l.x) + Math.PI / 2;
          } else if (ed.mode === "resize") {
            const d = Math.max(8, Math.hypot(pnt.x - l.x, pnt.y - l.y));
            const ratio = d / ed.layerStart.d;
            l.w = Math.max(24, Math.min(520, ed.layerStart.w * ratio));
            l.h = Math.max(24, Math.min(520, ed.layerStart.h * ratio));
          }
          draw(); refreshSpec();
        });

        const end = () => { ed.mode = null; };
        canvas.addEventListener("pointerup", end);
        canvas.addEventListener("pointercancel", end);

        /* add logo */
        root.querySelector("#use-brand-logo").addEventListener("click", () => {
          addImageLayer(brandLogoSrc(), "JOHN AXEN logo");
        });

        root.querySelector("#logo-input").addEventListener("change", (e) => {
          const file = e.target.files && e.target.files[0];
          e.target.value = "";
          if (!file) return;
          const name = file.name;
          const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(name);
          const isCdr = /\.cdr$/i.test(name);
          if (isPdf || isCdr) {
            ed.attachments.push(name);
            addImageLayer(brandLogoSrc(), name + " · live preview");
            JA.toast("PDF/CDR attached. The JOHN AXEN logo is shown live while the original file is retained for production.", false);
            return;
          }
          if (!/^image\/(png|jpeg|svg\+xml)$/.test(file.type) && !/\.(png|jpe?g|svg)$/i.test(name)) {
            JA.toast("Use PNG, JPG, SVG or PDF. CDR is accepted as an attachment only.", true);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            const src = reader.result;
            const im = new Image();
            im.onload = () => addImageLayer(src, name);
            im.onerror = () => JA.toast("Could not read that image.", true);
            im.src = src;
          };
          reader.readAsDataURL(file);
        });

        /* add text */
        root.querySelector("#add-text").addEventListener("click", () => {
          const input = root.querySelector("#text-input");
          const text = input.value.trim();
          if (!text) { JA.toast("Type the text to add.", true); return; }
          ctx.font = "600 40px Georgia, serif";
          const w = Math.max(60, ctx.measureText(text).width + 12), h = 46;
          const layer = { id: JA.uid("ly"), type: "text", text, color: root.querySelector("#text-colour").value, x: 300, y: 300, w, h, rot: 0 };
          ed.layers.push(layer);
          ed.selected = layer;
          input.value = "";
          renderLayers(); draw(); refreshSpec();
        });

        /* edit selected text */
        layerList.addEventListener("dblclick", (e) => {
          const el = e.target.closest("[data-layer]");
          if (!el) return;
          const l = ed.layers.find(x => x.id === el.dataset.layer);
          if (l && l.type === "text") {
            const t = prompt("Edit text", l.text);
            if (t != null && t.trim()) { l.text = t.trim(); renderLayers(); draw(); }
          }
        });

        root.querySelector("#remove-layer").addEventListener("click", () => {
          if (!ed.selected) { JA.toast("Select a layer first.", true); return; }
          ed.layers = ed.layers.filter(l => l !== ed.selected);
          ed.selected = null;
          renderLayers(); draw(); refreshSpec();
        });

        root.querySelector("#remove-bg").addEventListener("click", () => {
          const l = ed.selected;
          if (!l || l.type !== "image") { JA.toast("Select a logo layer first.", true); return; }
          const im = getImage(l.src);
          if (!im.complete) { JA.toast("Logo is still loading."); return; }
          const c = document.createElement("canvas");
          c.width = im.width; c.height = im.height;
          const x = c.getContext("2d");
          x.drawImage(im, 0, 0);
          const data = x.getImageData(0, 0, c.width, c.height);
          const px = data.data;
          for (let i = 0; i < px.length; i += 4) {
            if (px[i] > 232 && px[i + 1] > 232 && px[i + 2] > 232) px[i + 3] = 0;
          }
          x.putImageData(data, 0, 0);
          l.src = c.toDataURL("image/png");
          delete ed.images[l.src];
          draw(undefined);
          JA.toast("White background removed.");
        });

        /* method / placement / dimensions */
        root.querySelectorAll("[data-method]").forEach(b => b.addEventListener("click", () => {
          ed.method = b.dataset.method;
          root.querySelectorAll("[data-method]").forEach(x => x.classList.toggle("active", x === b));
          refreshSpec();
        }));
        root.querySelector("#placement").addEventListener("change", (e) => {
          ed.placement = e.target.value;
          const l = ed.selected || ed.layers[ed.layers.length - 1];
          if (l) {
            const pos = {
              "Left chest": [238, 268], "Right chest": [362, 268],
              "Back": [300, 285], "Sleeve": [176, 330], "Cap front": [300, 330]
            }[ed.placement] || [300, 280];
            l.x = pos[0]; l.y = pos[1];
            draw();
          }
          refreshSpec();
        });
        root.querySelector("#dim-w").addEventListener("input", (e) => { ed.width = Number(e.target.value) || 0; refreshSpec(); });
        root.querySelector("#dim-h").addEventListener("input", (e) => { ed.height = Number(e.target.value) || 0; refreshSpec(); });
        root.querySelector("#dim-unit").addEventListener("change", (e) => { ed.unit = e.target.value; refreshSpec(); });
        root.querySelector("#view-select").addEventListener("change", (e) => {
          ed.view = e.target.value; loadProduct(); refreshSpec();
        });
        root.querySelector("#c-size").addEventListener("change", (e) => { ed.size = e.target.value; });

        function designPayload() {
          const user = JA.user();
          return {
            id: ed.designId || JA.uid("dsg"),
            userId: user ? user.id : null,
            company: user ? user.company : "",
            productId: p.id, productName: p.name, code: p.code,
            colour: ed.colour, view: ed.view, method: ed.method, placement: ed.placement,
            width: ed.width, height: ed.height, unit: ed.unit,
            size: ed.size, layers: ed.layers.map(l => ({ ...l })),
            attachments: ed.attachments.slice(), approved: false, createdAt: JA.today()
          };
        }

        function saveDesign(approve) {
          const user = JA.user();
          if (!user) { JA.toast("Sign in to save designs to your company account.", true); location.hash = "#/login"; return null; }
          if (!ed.layers.length) { JA.toast("Add a logo or text before saving.", true); return null; }
          const d = designPayload();
          const existing = JA.state.designs.find(x => x.id === d.id);
          if (existing) Object.assign(existing, d, { approved: !!approve });
          else { d.approved = !!approve; JA.state.designs.unshift(d); }
          ed.designId = d.id;
          JA.save();
          JA.toast(approve ? "Design approved and saved." : "Design saved to your account.");
          return d;
        }

        root.querySelector("#save-design").addEventListener("click", () => saveDesign(false));
        root.querySelector("#approve-design").addEventListener("click", () => {
          const d = saveDesign(true);
          if (d) { const l = ed.selected; ed.selected = null; draw(); ed.selected = l; }
        });

        root.querySelector("#cart-design").addEventListener("click", () => {
          const user = JA.user();
          if (!user) { JA.toast("Sign in to order a customised product.", true); location.hash = "#/login"; return; }
          if (!ed.layers.length) { JA.toast("Add artwork before ordering.", true); return; }
          const qty = Math.max(1, Number(root.querySelector("#c-qty").value) || p.moq);
          if (qty < p.moq) { JA.toast(`Minimum order is ${p.moq} pieces.`, true); return; }
          const avail = JA.available(p, ed.colour, ed.size);
          if (qty > avail) { JA.toast(`Only ${avail} available in ${ed.colour} / ${ed.size}.`, true); return; }
          const d = designPayload();
          JA.state.designs.unshift(d);
          ed.designId = d.id;
          JA.save();
          JA.addToCart({ productId: p.id, colour: ed.colour, sizes: { [ed.size]: qty }, designId: d.id, mode: "order" });
          JA.toast("Custom design added to cart.");
          location.hash = "#/cart";
        });

        /* export */
        function exportCanvas(withFooter) {
          const c = document.createElement("canvas");
          c.width = W; c.height = H;
          const x = c.getContext("2d");
          if (ed.productImg) x.drawImage(ed.productImg, 0, 0, W, H);
          ed.layers.forEach(l => {
            x.save();
            x.translate(l.x, l.y); x.rotate(l.rot);
            if (l.type === "image") {
              const im = getImage(l.src);
              if (im.complete) x.drawImage(im, -l.w / 2, -l.h / 2, l.w, l.h);
            } else {
              x.font = `600 ${Math.max(10, l.h * 0.82)}px Georgia, serif`;
              x.fillStyle = l.color || "#b08d57";
              x.textAlign = "center"; x.textBaseline = "middle";
              x.fillText(l.text, 0, 0);
            }
            x.restore();
          });
          if (withFooter) {
            x.fillStyle = "rgba(11,11,13,0.88)";
            x.fillRect(0, H - 54, W, 54);
            x.fillStyle = "#e4c88e";
            x.font = "600 13px Helvetica, Arial, sans-serif";
            x.textAlign = "center";
            x.fillText("JOHN AXEN · VISUAL PREVIEW ONLY", W / 2, H - 32);
            x.fillStyle = "#cfc8ba";
            x.font = "11px Helvetica, Arial, sans-serif";
            x.fillText(`${p.name} · ${ed.colour} · ${ed.method} · ${ed.placement} · ${ed.width} × ${ed.height} ${ed.unit}`, W / 2, H - 15);
          }
          return c;
        }

        function filename(ext) {
          const clean = (s) => String(s).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
          return `John-Axen-${clean(p.code)}-${clean(ed.colour)}-${clean(ed.method)}.${ext}`;
        }

        root.querySelector("#dl-png").addEventListener("click", () => {
          exportCanvas(true).toBlob(b => JA.download(b, filename("png")), "image/png");
        });
        root.querySelector("#dl-jpg").addEventListener("click", () => {
          exportCanvas(true).toBlob(b => JA.download(b, filename("jpg")), "image/jpeg", 0.92);
        });
        root.querySelector("#dl-pdf").addEventListener("click", () => {
          const c = exportCanvas(true);
          const dataUrl = c.toDataURL("image/jpeg", 0.92);
          const user = JA.user();
          const lines = [
            `Company: ${user ? user.company : "Not signed in"}`,
            `Contact: ${user ? user.name : "-"}`,
            `Design ID: ${ed.designId || "Not saved"}`,
            `Date: ${JA.fmtDate(JA.today())}`,
            "",
            `## Product`,
            `${p.name} (${p.code})`,
            `Category: ${p.category} | Colour: ${ed.colour} | Mockup size: ${ed.size}`,
            `Decoration: ${ed.method} | Placement: ${ed.placement}`,
            `Artwork dimensions: ${ed.width} x ${ed.height} ${ed.unit}`,
            `View: ${ed.view}`,
            ed.attachments.length ? `Attachments: ${ed.attachments.join(", ")}` : "",
            "",
            `## Approval note`,
            "This mockup is a visual preview. Physical print or embroidery dimensions and",
            "placement must be confirmed separately and are recorded in the order specification.",
            "",
            `## Company`,
            JA.state.settings.seller.legalName
          ].filter(Boolean);
          JA.downloadPdf({
            title: "JOHN AXEN",
            subtitle: "Design approval mockup",
            jpeg: JA.dataUrlBytes(dataUrl),
            imgW: c.width, imgH: c.height,
            lines,
            footer: "John Axen | Visual preview only | Generated " + JA.fmtDate(JA.today())
          }, `John-Axen-Design-Approval-${p.code}.pdf`);
          JA.toast("Approval PDF downloaded.");
        });

        /* init */
        loadProduct();
        renderLayers();
        refreshSpec();
      }
    };
  };
})();
