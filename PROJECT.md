# John Axen App

- **Topic:** JOHN AXEN APPAREL — premium e-commerce, customisation and inventory app
- **Created:** 06_12_2026
- **Status:** active — working front-end demo; production handover pending

## Folders

| Folder       | Holds                                  |
| ------------ | -------------------------------------- |
| `src/`       | Working app (HTML, CSS, JS)            |
| `sources/`   | Raw inputs and original material       |
| `references/`| Docs and links used for reference      |
| `assets/`    | Brand logo SVGs                        |
| `output/`    | Generated results and deliverables     |
| `notes/`     | Working notes                          |
| `scripts/`   | Local static server                    |

## Session log

| Date         | Summary                                            |
| ------------ | -------------------------------------------------- |
| 06_12_2026   | Project created; starter app built                 |
| 06_12_2026   | Full storefront, customiser, checkout, admin and vendor POs built and tested |
| 06_12_2026   | Mobile preview shell added; slide-in menu drawer, mobile card/inventory/canvas polish |
| 06_12_2026   | Brand lockup updated to “The Officer choice”; logo on login/register; Contact page; Big Deal Creations details in contact + footer |
| 06_12_2026   | QA/security pass completed; role authorization, mobile validation, session expiry, image guide, deployment checklist, and verified source backup added |
| 06_12_2026   | Added local AI Studio, catalogue validation/history, marketing draft queue, and catalogue-backed English/Hindi/Hinglish assistant; live integrations remain pending |
| 06_12_2026   | User approved seven apparel demo images; original files still need upload before image mapping and verification |
| 12_12_2026   | Added seven temporary demo product photos in `src/assets/products/demo/`, mapped to shirts, T-shirts, polo, puffer jacket and hoodie; checkerboard background removed; storefront, product page, customiser and mobile preview verified. Replace files with originals using the same names |
| 13_12_2026   | Restored the Apparel-only working copy to `C:\JohnAxen\Apparel_Backup`, saved and verified the 13_12_2026 backup, and removed the “The Officer Choice” tagline from every app surface: brand lockup (header, drawer, footer, login/register), page title/meta, invoice and purchase-order PDFs, design-approval mockups, marketing captions and the mobile-preview caption. JOHN AXEN logo left intact. |
| 13_12_2026   | Saved and verified the post-correction checkpoint `output/John_Axen_Apparel_Working_2026-12-13.zip` (SHA-256 `B479BADAC5F273521A1F8D3CCF39F727369E013EA679E0AC683CB26FCADE4C4A`) plus a secondary copy at `C:\JohnAxen\Backups\John_Axen_Apparel_Working_2026-12-13.zip`. Manifest: `output/CHECKPOINT_MANIFEST_2026-12-13.md`. |
| 19_12_2026   | Admin Product Management rebuilt as image-left cards; added per-product Add / Upload, Change / Replace and Remove Image (with preview and remove confirmation), IndexedDB blob storage (`src/images.js`), unique default image per product (code-labelled artwork where no demo photo exists), inventory thumbnail, and Admin/Owner-only image permissions. Verified upload, replace, remove, reload and logout/login persistence, other-product isolation, role restrictions, and mobile/desktop layout. |
| 19_12_2026   | Saved working checkpoint for continuing later: `output/John_Axen_Apparel_Working_2026-12-19.zip` (SHA-256 `1592EECB81519D63A9BDEA94CFF9A4814040E5345F986AF5F1465CE67BAA61D8`, 306,364 bytes) plus secondary copy at `C:\JohnAxen\Backups\John_Axen_Apparel_Working_2026-12-19.zip`; source package `output/John_Axen_Apparel_Source_2026-12-19.zip` (SHA-256 `D4A2B2A61AE21B63FAC580668F30FD9EE7902B32584D221875A5FEEEB62ED24A`). Manifest: `output/CHECKPOINT_MANIFEST_2026-12-19.md`. |
| 20_12_2026   | Committed the app to GitHub `ravindrajainex-debug/JOHN-AXEN` (commits `1c9bba9`, `2381dba`), enabled GitHub Pages at https://ravindrajainex-debug.github.io/JOHN-AXEN/, and created Supabase project `john-axen-apparel` (ref `vcgfdhwchagasbxopnva`, region eu-west-1, Healthy). Added local `edge-browser` MCP server (portable Node + Playwright MCP) so OpenCode can drive the real Edge profile. GoDaddy DNS/publish still pending sign-in and an option decision. Saved checkpoint `output/John_Axen_Apparel_Working_2026-12-20.zip` (SHA-256 `703521431E69B073A293D4F048088E20D0F03CFA7B3A1B493759982B7A0F9524`, 306,953 bytes) with secondary copy at `C:\JohnAxen\Backups\John_Axen_Apparel_Working_2026-12-20.zip`; manifest `output/CHECKPOINT_MANIFEST_2026-12-20.md`. |

| 25_12_2026   | Implemented dynamic **Manage Categories** and separate **Manage Products** in `C:\JohnAxen\Apparel_Backup` without changing the existing site design or features. Added `src/catalog.js` (seed categories, subcategories, display order, rename with linked-product update, activation, safe deletion, separate IndexedDB category image store), Owner-only category/product mutations, product soft archive/restore with stock/order/history preservation, multi-image product gallery (separate IndexedDB `gallery` store; existing single-image API/blobs untouched), shop category image strip, product-page gallery thumbnails, and hidden-product guards in shop/cart/customiser. Updated `src/core.js`, `src/admin.js`, `src/images.js`, `src/shop.js`, `src/customizer.js`, `src/app.js`, `src/index.html`, `src/styles.css`, `README.md`, `IMAGE_UPLOAD_GUIDE.md`. Verified with 96/96 Edge/Playwright checks plus mobile 390x844 overflow check; committed `d1f4c55` and pushed to `origin/main`. Saved post-implementation checkpoint `output/John_Axen_Apparel_Working_2026-12-25.zip` (SHA-256 `E94BAC6497846AE19BBB9282DA140D545BEEF65CBDFBA6BCFC8F75F8B77BA808`, 320,405 bytes) with secondary copy at `C:\JohnAxen\Backups\John_Axen_Apparel_Working_2026-12-25.zip`; manifest `output/CHECKPOINT_MANIFEST_2026-12-25.md`. Supabase connection and GoDaddy DNS/publishing remain pending. |

## Current state

- Run with `powershell -ExecutionPolicy Bypass -File scripts/serve.ps1 -Port 8787`
  and open http://127.0.0.1:8787/
- Phone view: http://127.0.0.1:8787/mobile-preview.html
- Demo accounts and feature map are in `README.md`.
- Admin → **Manage Categories** and **Manage Products** (Admin/Owner only) manage the
  live demo catalogue: categories/subcategories, display order, category images,
  product details/colours/sizes, multi-image galleries, activation and safe archive.
  Inventory Manager keeps stock management with view-only product/category lists.
- Data is stored locally in the browser (demo): `localStorage` key
  `johnaxen.apparel.v1` plus IndexedDB `johnaxen-apparel-images` (main + gallery)
  and `johnaxen-apparel-category-images`. Payments and email are sandboxed.
- Logo vector extracted from the supplied PDF reference as SVG (dark, light and mark-only).
- Current catalogue remains corporate apparel; luggage, bags, wallets/belts, and travel accessories from johnaxen.com are planned for a future product expansion.

## Next

- Connect Supabase (auth, products, stock, orders, private design storage).
- Wire Razorpay/Cashfree sandbox with server-side webhook verification.
- Replace generated garment artwork with real product photography.
- Production handover documents are in `output/`; GitHub, hosting, database, storage, email, payment, and backup-provider access are still required.
