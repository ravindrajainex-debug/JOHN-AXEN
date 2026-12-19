/* JOHN AXEN APPAREL — seed data, product imagery, categories */
window.JA = window.JA || {};

(function () {
  "use strict";

  const APPAREL = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
  const CAP = ["One Size"];

  JA.sizesFor = {
    Shirts: APPAREL,
    "T-Shirts": APPAREL,
    Caps: CAP,
    Jackets: APPAREL,
    Hoodies: APPAREL,
    Sweatshirts: APPAREL,
    Tracksuits: APPAREL,
    Windcheater: APPAREL
  };

  JA.categories = ["Shirts", "T-Shirts", "Caps", "Jackets", "Hoodies", "Sweatshirts", "Tracksuits", "Windcheater"];

  /* Buyer segments shown under Shop / All Styles */
  JA.segments = [
    { id: "corporate", name: "Corporate", blurb: "Uniform programmes, formal shirting and branded layers for teams and offices." },
    { id: "retail", name: "Retail", blurb: "Fast-moving essentials and seasonal drops for stores and online shelves." },
    { id: "reseller", name: "Reseller", blurb: "Bulk quantities, low MOQs and trade pricing for distributors and agencies." },
    { id: "vendor", name: "Vendor", blurb: "Blank basics and supply lines for stitching units and finishing partners." }
  ];
  JA.segmentName = (id) => (JA.segments.find(s => s.id === id) || {}).name || "";
  JA.segmentsFor = {
    Shirts: ["corporate", "reseller", "vendor"],
    "T-Shirts": ["corporate", "retail", "reseller", "vendor"],
    Caps: ["corporate", "retail", "reseller"],
    Jackets: ["corporate", "retail", "reseller"],
    Hoodies: ["retail", "reseller", "vendor"],
    Sweatshirts: ["retail", "reseller", "vendor"],
    Tracksuits: ["retail", "reseller"],
    Windcheater: ["corporate", "retail", "reseller", "vendor"]
  };

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255;
    const p = Math.abs(amt);
    r = Math.round((t - r) * p + r);
    g = Math.round((t - g) * p + g);
    b = Math.round((t - b) * p + b);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function garment(category, hex, view, code) {
    const light = shade(hex, 0.28);
    const dark = shade(hex, -0.42);
    const line = shade(hex, -0.55);
    const back = view === "back";
    const gid = "g" + Math.random().toString(36).slice(2, 7);

    const monogram = (x, y, size) =>
      `<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="${size}" font-weight="bold" fill="#b08d57" opacity="0.92" text-anchor="middle">JA</text>`;

    let body = "";
    let shadowY = 640;

    if (category === "Shirts") {
      body = `
        <path d="M212 108 L150 138 L116 228 L174 250 L192 206 L192 598 Q300 616 408 598 L408 206 L426 250 L484 228 L450 138 L388 108 L300 150 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        ${back ? `<path d="M192 206 Q300 254 408 206" fill="none" stroke="${line}" stroke-width="2.5" opacity=".55"/>` : `
          <path d="M300 150 L252 112 L276 100 L300 122 Z" fill="${dark}" stroke="${line}" stroke-width="2"/>
          <path d="M300 150 L348 112 L324 100 L300 122 Z" fill="${dark}" stroke="${line}" stroke-width="2"/>
          <rect x="291" y="150" width="18" height="446" fill="${shade(hex, -0.16)}" stroke="${line}" stroke-width="1.5"/>
          ${[210, 270, 330, 390, 450, 510, 570].map(y => `<circle cx="300" cy="${y}" r="4" fill="${line}"/>`).join("")}
          <path d="M206 214 L206 592" stroke="${line}" stroke-width="1.5" opacity=".4"/>
        `}
        ${monogram(232, 268, 26)}
      `;
    } else if (category === "T-Shirts") {
      body = `
        <path d="M204 114 L128 160 L98 252 L158 274 L182 220 L182 588 Q300 610 418 588 L418 220 L442 274 L502 252 L472 160 L396 114 L300 168 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M262 126 Q300 190 338 126" fill="none" stroke="${line}" stroke-width="8" opacity=".85"/>
        <path d="M182 220 L182 588 M418 220 L418 588" stroke="${line}" stroke-width="1.5" opacity=".3"/>
        ${monogram(238, 280, 26)}
      `;
    } else if (category === "Hoodies") {
      shadowY = 650;
      body = `
        <path d="M198 150 L130 190 L104 280 L164 300 L184 250 L184 600 Q300 622 416 600 L416 250 L436 300 L496 280 L470 190 L402 150 L300 200 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M300 116 C222 116 200 198 218 246 C260 214 340 214 382 246 C400 198 378 116 300 116 Z" fill="${shade(hex, -0.22)}" stroke="${line}" stroke-width="3"/>
        <path d="M266 232 L258 330 M334 232 L342 330" stroke="${line}" stroke-width="4" stroke-linecap="round"/>
        <circle cx="258" cy="334" r="5" fill="${line}"/><circle cx="342" cy="334" r="5" fill="${line}"/>
        <path d="M228 432 L372 432 L372 520 Q300 548 228 520 Z" fill="${shade(hex, -0.12)}" stroke="${line}" stroke-width="2.5" opacity=".9"/>
        ${monogram(238, 292, 24)}
      `;
    } else if (category === "Jackets") {
      shadowY = 650;
      body = `
        <path d="M206 112 L146 146 L116 240 L172 260 L190 214 L190 598 Q300 618 410 598 L410 214 L428 260 L484 240 L454 146 L394 112 L300 158 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M300 158 L244 110 L206 168 L300 250 Z" fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="2.5"/>
        <path d="M300 158 L356 110 L394 168 L300 250 Z" fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="2.5"/>
        <line x1="300" y1="250" x2="300" y2="596" stroke="${line}" stroke-width="4"/>
        <path d="M300 250 L300 596" stroke="${shade(hex, -0.5)}" stroke-width="1.5" stroke-dasharray="4 4"/>
        <path d="M196 420 L196 520 M404 420 L404 520" stroke="${line}" stroke-width="2.5" opacity=".6"/>
        ${monogram(238, 300, 24)}
      `;
    } else if (category === "Sweatshirts") {
      body = `
        <path d="M206 116 L132 158 L102 248 L160 270 L182 218 L182 560 L418 560 L418 218 L440 270 L498 248 L468 158 L394 116 L300 166 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <rect x="182" y="548" width="236" height="42" rx="6" fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="2.5"/>
        <path d="M182 218 L182 548 M418 218 L418 548" stroke="${line}" stroke-width="1.5" opacity=".3"/>
        <path d="M262 126 Q300 178 338 126" fill="none" stroke="${line}" stroke-width="8" opacity=".85"/>
        ${monogram(238, 278, 26)}
      `;
      shadowY = 630;
    } else if (category === "Tracksuits") {
      shadowY = 660;
      body = `
        <path d="M214 62 L150 96 L126 178 L180 198 L196 156 L196 372 Q300 390 404 372 L404 156 L420 198 L474 178 L450 96 L386 62 L300 104 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <line x1="300" y1="104" x2="300" y2="372" stroke="${line}" stroke-width="3"/>
        <path d="M300 104 L258 70 L232 118 L300 172 Z" fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="2"/>
        <path d="M300 104 L342 70 L368 118 L300 172 Z" fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="2"/>
        <rect x="186" y="392" width="228" height="26" rx="8" fill="${shade(hex, -0.25)}" stroke="${line}" stroke-width="2.5"/>
        <path d="M196 418 L288 418 L280 664 L202 664 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M312 418 L404 418 L398 664 L320 664 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M202 648 L280 648 M320 648 L398 648" stroke="${shade(hex, -0.3)}" stroke-width="7" opacity=".7"/>
        ${monogram(240, 236, 22)}
      `;
    } else if (category === "Windcheater") {
      shadowY = 645;
      body = `
        <path d="M210 118 L142 156 L108 248 L166 274 L190 220 L190 594 Q300 616 410 594 L410 220 L434 274 L492 248 L458 156 L390 118 L300 160 Z"
          fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M246 112 Q300 72 354 112 L342 190 Q300 224 258 190 Z"
          fill="${shade(hex, -0.2)}" stroke="${line}" stroke-width="3"/>
        <path d="M258 190 L300 224 L342 190" fill="none" stroke="${line}" stroke-width="3"/>
        <line x1="300" y1="224" x2="300" y2="594" stroke="${shade(hex, -0.5)}" stroke-width="4"/>
        <line x1="306" y1="224" x2="306" y2="594" stroke="${shade(hex, -0.18)}" stroke-width="1.5"/>
        <path d="M208 392 L278 420 L278 492 L208 468 Z" fill="${shade(hex, -0.12)}" stroke="${line}" stroke-width="2.5"/>
        <path d="M392 392 L322 420 L322 492 L392 468 Z" fill="${shade(hex, -0.12)}" stroke="${line}" stroke-width="2.5"/>
        <path d="M208 392 L278 420 M392 392 L322 420" stroke="${shade(hex, -0.55)}" stroke-width="3"/>
        <path d="M190 574 Q300 604 410 574" fill="none" stroke="${line}" stroke-width="7"/>
        <path d="M116 248 L166 274 M434 274 L484 248" stroke="${shade(hex, -0.55)}" stroke-width="6" stroke-linecap="round"/>
        ${monogram(240, 318, 24)}
      `;
    } else if (category === "Caps") {
      shadowY = 470;
      body = `
        <path d="M162 392 C162 238 222 158 300 158 C378 158 438 238 438 392 Z" fill="url(#${gid})" stroke="${line}" stroke-width="3"/>
        <path d="M152 392 Q300 462 448 392 Q470 436 300 452 Q130 436 152 392 Z" fill="${shade(hex, -0.24)}" stroke="${line}" stroke-width="3"/>
        <path d="M300 160 L300 392" stroke="${line}" stroke-width="2" opacity=".4"/>
        <path d="M222 178 Q204 300 208 392" fill="none" stroke="${line}" stroke-width="2" opacity=".35"/>
        <path d="M378 178 Q396 300 392 392" fill="none" stroke="${line}" stroke-width="2" opacity=".35"/>
        <circle cx="300" cy="160" r="9" fill="${shade(hex, -0.3)}" stroke="${line}" stroke-width="2"/>
        ${monogram(300, 330, 42)}
      `;
    }

    return `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 700" width="600" height="700">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="${light}"/>
            <stop offset="0.45" stop-color="${hex}"/>
            <stop offset="1" stop-color="${dark}"/>
          </linearGradient>
          <radialGradient id="bg${gid}" cx="50%" cy="35%" r="75%">
            <stop offset="0" stop-color="#fbf8f1"/>
            <stop offset="1" stop-color="#efe8da"/>
          </radialGradient>
        </defs>
        <rect width="600" height="700" fill="url(#bg${gid})"/>
        <ellipse cx="300" cy="${shadowY}" rx="170" ry="20" fill="#3b3226" opacity="0.10"/>
        ${body}
        ${code ? `<text x="300" y="682" font-family="Georgia,'Times New Roman',serif" font-size="20" letter-spacing="4" fill="#8a8375" opacity="0.85" text-anchor="middle">${String(code).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>` : ""}
      </svg>`;
  }

  JA.garmentSvg = garment;

  /* Temporary demo photography. Replace files in assets/products/demo/ with the
     final originals using the same names — no code change needed. */
  const PHOTO_DIR = "assets/products/demo/";
  /* Every seeded product gets its own image: one demo photo per product where
     available, otherwise unique generated artwork carrying the product code. */
  JA.productPhotos = {
    "p1|White": "shirts-stack.png", "p1|Sky Blue": "shirts-stack.png",
    "p1|Navy Blue": "shirts-stack.png", "p1|Ivory": "shirts-stack.png",
    "p1|Light Pink": "shirts-stack.png", "p1|Grey": "shirts-stack.png",
    "p3|White": "t-shirt-white.png", "p3|Navy Blue": "t-shirt-blue.png",
    "p4|White": "polo-white.png", "p4|Navy Blue": "polo-green.png",
    "p8|Black": "jacket-yellow.png",
    "p9|Navy Blue": "hoodie-grey.png"
  };

  JA.productImage = function (product, colourName, view) {
    if (product && JA.imageStore) {
      const uploaded = JA.imageStore.getUrl(product.id);
      if (uploaded) return uploaded;
    }
    const list = product.colors || [];
    const c = list.find(x => x.name === colourName) || list[0] || { hex: "#c9c1b2" };
    const photo = JA.productPhotos[product.id + "|" + c.name];
    if (photo) return PHOTO_DIR + photo;
    const svg = garment(product.category, c.hex, view, product.code);
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  };

  JA.isProductPhoto = (src) => {
    const s = String(src || "");
    return s.indexOf(PHOTO_DIR) !== -1 || s.indexOf("blob:") === 0;
  };

  function stockFor(colours, sizes, base) {
    const out = {};
    colours.forEach((c, ci) => {
      out[c.name] = {};
      sizes.forEach((s, si) => {
        out[c.name][s] = base + ((ci * 17 + si * 23) % 9) * 15;
      });
    });
    return out;
  }

  const C = {
    white: { name: "White", hex: "#f7f4ee" },
    black: { name: "Black", hex: "#1b1b1d" },
    red: { name: "Red", hex: "#b02a2f" },
    grey: { name: "Grey", hex: "#6d6f73" },
    navy: { name: "Navy Blue", hex: "#1f3050" },
    ivory: { name: "Ivory", hex: "#efe7d8" },
    sky: { name: "Sky Blue", hex: "#a8c3d8" },
    pink: { name: "Light Pink", hex: "#e7c3c8" },
    gold: { name: "Gold", hex: "#b08d57" },
    olive: { name: "Olive", hex: "#5b6141" }
  };

  /* Exact colour offer per category — used by products, inventory and ordering. */
  JA.coloursFor = {
    Shirts: [C.white, C.sky, C.navy, C.ivory, C.pink, C.grey],
    "T-Shirts": [C.white, C.black, C.red, C.grey, C.navy],
    Caps: [C.white, C.black, C.red],
    Jackets: [C.black, C.navy],
    Hoodies: [C.navy, C.grey, C.black],
    Tracksuits: [C.navy, C.white, C.grey],
    Windcheater: [C.black, C.navy, C.red]
  };

  JA.seedStock = stockFor;

  const defs = [
    {
      id: "p1", code: "JA-SH-101", name: "Heritage Oxford Shirt", category: "Shirts",
      price: 1499, moq: 10, lead: "12–15 days", base: 90,
      colours: JA.coloursFor.Shirts,
      desc: "Long-staple cotton oxford with a soft collar and mother-of-pearl buttons. A refined staple for corporate and retail programmes."
    },
    {
      id: "p2", code: "JA-SH-102", name: "Meridian Formal Shirt", category: "Shirts",
      price: 1699, moq: 10, lead: "12–15 days", base: 70,
      colours: JA.coloursFor.Shirts,
      desc: "Crisp poplin formal shirt with a cutaway collar. Wrinkle-resistant finish for all-day wear."
    },
    {
      id: "p3", code: "JA-TS-201", name: "Signature Crew T-Shirt", category: "T-Shirts",
      price: 899, moq: 12, lead: "8–10 days", base: 120,
      colours: JA.coloursFor["T-Shirts"],
      desc: "240 GSM combed cotton crew neck with a clean retail fit. Ideal for branding and gifting."
    },
    {
      id: "p4", code: "JA-TS-202", name: "Everyday Polo T-Shirt", category: "T-Shirts",
      price: 999, moq: 12, lead: "8–10 days", base: 100,
      colours: JA.coloursFor["T-Shirts"],
      desc: "Pique cotton polo with a self-fabric collar and two-button placket."
    },
    {
      id: "p5", code: "JA-CP-301", name: "Executive Cap", category: "Caps",
      price: 499, moq: 25, lead: "6–8 days", base: 180,
      colours: JA.coloursFor.Caps,
      desc: "Six-panel structured cap with a curved brim and adjustable brass closure."
    },
    {
      id: "p6", code: "JA-CP-302", name: "Trail Cap", category: "Caps",
      price: 549, moq: 25, lead: "6–8 days", base: 140,
      colours: JA.coloursFor.Caps,
      desc: "Lightweight washed cotton cap with a soft crown and metal buckle."
    },
    {
      id: "p7", code: "JA-JK-401", name: "Regal Bomber Jacket", category: "Jackets",
      price: 3499, moq: 10, lead: "18–22 days", base: 45,
      colours: JA.coloursFor.Jackets,
      desc: "Satin-finish bomber with ribbed trims and a quilted lining. A premium corporate layer."
    },
    {
      id: "p8", code: "JA-JK-402", name: "Summit Puffer Jacket", category: "Jackets",
      price: 3999, moq: 10, lead: "20–25 days", base: 30,
      colours: JA.coloursFor.Jackets,
      desc: "Lightweight thermal puffer with a matte shell and concealed zip pockets."
    },
    {
      id: "p9", code: "JA-HD-501", name: "Luxe Hoodie", category: "Hoodies",
      price: 1899, moq: 12, lead: "12–15 days", base: 85,
      colours: JA.coloursFor.Hoodies,
      desc: "400 GSM brushed fleece hoodie with a double-layer hood and kangaroo pocket."
    },
    {
      id: "p10", code: "JA-HD-502", name: "Core Hoodie", category: "Hoodies",
      price: 1699, moq: 12, lead: "12–15 days", base: 75,
      colours: JA.coloursFor.Hoodies,
      desc: "Mid-weight fleece hoodie with a relaxed fit and ribbed cuffs."
    },
    {
      id: "p11", code: "JA-SW-601", name: "Premium Sweatshirt", category: "Sweatshirts",
      price: 1399, moq: 12, lead: "10–12 days", base: 95,
      colours: [C.ivory, C.black],
      desc: "Loopback cotton sweatshirt with a clean neckline and structured drape."
    },
    {
      id: "p12", code: "JA-SW-602", name: "Club Sweatshirt", category: "Sweatshirts",
      price: 1299, moq: 12, lead: "10–12 days", base: 80,
      colours: [C.grey, C.navy],
      desc: "Soft-touch fleece sweatshirt with a classic athletic cut."
    },
    {
      id: "p13", code: "JA-TR-701", name: "Elite Tracksuit", category: "Tracksuits",
      price: 2999, moq: 10, lead: "18–20 days", base: 55,
      colours: JA.coloursFor.Tracksuits,
      desc: "Coordinated jacket and jogger set in technical knit with a tailored finish."
    },
    {
      id: "p14", code: "JA-TR-702", name: "Active Tracksuit", category: "Tracksuits",
      price: 2799, moq: 10, lead: "18–20 days", base: 45,
      colours: JA.coloursFor.Tracksuits,
      desc: "Everyday training set with moisture-wicking fabric and zipped pockets."
    },
    {
      id: "p15", code: "JA-WC-801", name: "Storm Shield Windcheater", category: "Windcheater",
      price: 2499, moq: 10, lead: "14–18 days", base: 60,
      colours: JA.coloursFor.Windcheater,
      desc: "Water-resistant shell with a mesh lining, stand collar and packable hood. Built for field teams and outdoor duty."
    },
    {
      id: "p16", code: "JA-WC-802", name: "Metro Light Windcheater", category: "Windcheater",
      price: 2199, moq: 12, lead: "12–16 days", base: 70,
      colours: JA.coloursFor.Windcheater,
      desc: "Lightweight windproof layer with elastic cuffs and a concealed zip. Easy to brand, easy to carry."
    }
  ];

  JA.seedProducts = defs.map(d => {
    const sizes = JA.sizesFor[d.category];
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      category: d.category,
      price: d.price,
      quoteOnly: !!d.quoteOnly,
      moq: d.moq,
      lead: d.lead,
      desc: d.desc,
      status: "active",
      colors: d.colours,
      segments: (JA.segmentsFor[d.category] || ["reseller"]).slice(),
      sizes: sizes,
      stock: stockFor(d.colours, sizes, d.base),
      image: ""
    };
  });

  JA.seedVendors = [
    { id: "v1", name: "StitchCraft Mumbai", contact: "Imran Shaikh", email: "vendor@stitchcraft.in", phone: "+91 98200 11223", city: "Mumbai" },
    { id: "v2", name: "LoomWorks Tirupur", contact: "Anitha R", email: "orders@loomworks.in", phone: "+91 94430 55441", city: "Tirupur" },
    { id: "v3", name: "Global Trims Delhi", contact: "Rakesh Verma", email: "sales@globaltrims.in", phone: "+91 98110 77665", city: "Delhi" }
  ];

  JA.seedUsers = [
    {
      id: "u-admin", name: "Platform Admin", company: "Big Deal Creations",
      email: "admin@johnaxen.app", mobile: "9000000001", password: "admin123",
      role: "platform_admin", verified: true,
      gstin: "27AAMCA0621Q1ZE",
      billing: "Big Deal Creations, Unit 4, Linking Road, Bandra West, Mumbai 400050",
      delivery: "Big Deal Creations, Unit 4, Linking Road, Bandra West, Mumbai 400050"
    },
    {
      id: "u-buyer", name: "Riya Mehta", company: "Demo Traders Pvt Ltd",
      email: "buyer@demo.in", mobile: "9876543210", password: "demo123",
      role: "customer", verified: true,
      gstin: "27AABCD1234E1Z9",
      billing: "Demo Traders Pvt Ltd, 12 Linking Road, Bandra West, Mumbai 400050",
      delivery: "Demo Traders Pvt Ltd, 12 Linking Road, Bandra West, Mumbai 400050"
    },
    {
      id: "u-inv", name: "Inventory Manager", company: "Big Deal Creations",
      email: "inventory@johnaxen.app", mobile: "9000000002", password: "inventory123",
      role: "inventory", verified: true
    },
    {
      id: "u-sales", name: "Sales Manager", company: "Big Deal Creations",
      email: "sales@johnaxen.app", mobile: "9000000003", password: "sales123",
      role: "sales", verified: true
    },
    {
      id: "u-vendor", name: "Vendor Portal", company: "StitchCraft Mumbai",
      email: "vendor@stitchcraft.in", mobile: "9820011223", password: "vendor123",
      role: "vendor", verified: true, vendorId: "v1"
    }
  ];

  JA.brand = {
    name: "JOHN AXEN",
    tagline: "",
    company: "Big Deal Creations"
  };

  JA.defaultSettings = {
    seller: {
      legalName: "Big Deal Creations",
      gstin: "27AAMCA0621Q1ZE",
      address: "Unit 4, Linking Road, Bandra West, Mumbai 400050, India",
      email: "info@johnaxen.com",
      phone: "6363 35 5252",
      contact: "info@johnaxen.com · 6363 35 5252"
    },
    bank: {
      bankName: "Abhyudaya Cooperative Bank Limited, Kalwa",
      accountNumber: "098021100010361",
      ifsc: "ABHY0065062",
      holder: "Big Deal Creations"
    },
    lowStock: 25,
    advance: { enabled: false, percent: 30, threshold: 50000 },
    pinPrefixes: ["11", "12", "20", "22", "30", "36", "38", "39", "40", "41", "44", "45", "48", "49", "50", "56", "60", "64", "70", "78", "79", "80", "82", "83", "84", "85"],
    taxRate: 5,
    shipping: 0,
    designFee: 0
  };
})();
