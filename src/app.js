/* Router and bootstrap */
(function () {
  "use strict";
  const JA = window.JA;
  const app = document.getElementById("app");

  function parseHash() {
    const raw = (location.hash || "#/store").replace(/^#\/?/, "") || "store";
    const qi = raw.indexOf("?");
    const path = qi === -1 ? raw : raw.slice(0, qi);
    const qs = qi === -1 ? "" : raw.slice(qi + 1);
    return { parts: path.split("/").filter(Boolean), q: new URLSearchParams(qs) };
  }

  JA.render = function () {
    const { parts, q } = parseHash();
    const route = parts[0] || "store";
    const routes = {
      store: () => JA.views.store(q),
      product: () => JA.views.product(q, parts[1]),
      customize: () => JA.views.customize(q, parts[1]),
      cart: () => JA.views.cart(q),
      checkout: () => JA.views.checkout(q),
      orders: () => JA.views.orders(q),
      order: () => JA.views.order(q, parts[1]),
      account: () => JA.views.account(q),
      contact: () => JA.views.contact(q),
      assistant: () => JA.views.assistant(q),
      login: () => JA.views.login(q),
      register: () => JA.views.register(q),
      admin: () => JA.views.admin(q),
      vendor: () => JA.views.vendor(q)
    };

    const fn = routes[route] || routes.store;
    let res;
    try {
      res = fn();
    } catch (err) {
      console.error(err);
      res = { html: `<section class="section"><div class="container"><div class="empty-state"><h3>Something went wrong</h3><p>${JA.escape(err.message)}</p><a class="btn" href="#/store">Back to shop</a></div></div></section>` };
    }
    if (!res) return;

    app.innerHTML = JA.header() + res.html + JA.footer();
    JA.bindShell();
    if (res.mount) {
      try { res.mount(app); } catch (err) { console.error(err); }
    }
    window.scrollTo({ top: 0, behavior: "instant" in document.documentElement.style ? "instant" : "auto" });
  };

  JA.views.assistant = function () {
    return {
      html: `<section class="section"><div class="container"><div class="page-head"><div><div class="eyebrow">JOHN AXEN customer assistance</div><h1>Find your teamwear</h1><p class="small muted">Ask in English, Hindi or Hinglish. Recommendations use only verified catalogue data.</p></div></div>
        <div class="assistant-grid"><div class="panel"><form id="assistant-form" class="stack"><label class="field"><span>What do you need?</span><textarea class="textarea" name="question" rows="4" required placeholder="Example: black T-shirts for 25 people under ₹1,500 / black T-shirt chahiye"></textarea></label><button class="btn" type="submit">Get recommendations</button></form><div id="assistant-result" class="assistant-result" aria-live="polite"></div></div>
        <div class="panel"><h2>Before you order</h2><p class="small muted">Stock and prices are checked from the current catalogue. Custom artwork, print charges and delivery commitments require confirmation from the team.</p><a class="btn btn-ghost btn-block" href="#/contact">Talk to the team</a></div></div></div></section>`,
      mount(root) {
        root.querySelector("#assistant-form").addEventListener("submit", e => {
          e.preventDefault();
          const r = JA.assistantReply(new FormData(e.target).get("question"));
          root.querySelector("#assistant-result").innerHTML = `<h3>${JA.escape(r.text)}</h3>${r.products.length ? `<div class="assistant-products">${r.products.map(p => `<a class="assistant-product" href="#/product/${p.id}"><strong>${JA.escape(p.name)}</strong><span>${JA.escape(p.category)} · ${p.quoteOnly ? "Quote" : JA.money(p.price)} · ${p.colors.map(c => JA.escape(c.name)).join(", ")}</span></a>`).join("")}</div>` : "<p>No verified matches are currently available.</p>"}<p class="tiny muted">${JA.escape(r.note)}</p>`;
        });
      }
    };
  };

  window.addEventListener("hashchange", JA.render);

  function boot() {
    if (!location.hash) location.hash = "#/store";
    const start = () => {
      JA.render();
      if (!localStorage.getItem("johnaxen.apparel.v1")) JA.toast("Demo data loaded — orders and stock stay in this browser.");
    };
    const starts = [];
    if (JA.imageStore && typeof JA.imageStore.init === "function") {
      starts.push(JA.imageStore.init().catch(start));
    }
    if (JA.categoryImageStore && typeof JA.categoryImageStore.init === "function") {
      starts.push(JA.categoryImageStore.init().catch(start));
    }
    if (!starts.length) start();
    else Promise.all(starts).then(start).catch(start);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
