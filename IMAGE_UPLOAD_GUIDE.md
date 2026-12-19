# JOHN AXEN Image Upload Guide

## Recommended specifications

| Asset | Recommended pixels | Aspect ratio | Formats | Maximum size |
|---|---:|---:|---|---:|
| Product front image | 1600 × 2000 | 4:5 | JPG, WebP, PNG | 2 MB |
| Product back image | 1600 × 2000 | 4:5 | JPG, WebP, PNG | 2 MB |
| Product detail/campaign image | 2000 × 2000 | 1:1 | JPG, WebP, PNG | 2 MB |
| Homepage/banner image | 2400 × 900 | 8:3 | JPG, WebP, PNG | 3 MB |
| Logo/print artwork | 2000 px longest side | Any | SVG preferred, PNG, JPG, PDF | 5 MB |

Product photos should use the same crop, background, lighting, and model position
for every colour of a model. Use a transparent background only for logos, print
artwork, cut-out product renders, and overlays. Transparent PNG/SVG is not
required for ordinary product photography or banners.

## Current application status

The current demo uses generated garment mockups in `src/data.js` plus demo photos in
`src/assets/products/demo/`, with one distinct default image per product. Admin can
manage product records, colours, prices, stock, and categories **and** manage one
product image per product from **Products (Product Management)**:

- **Add / Upload Image** — choose a JPG, JPEG, PNG or WEBP file (up to 12 MB).
- Preview the image in a modal before saving; confirm with **Save Image**.
- **Change / Replace Image** — pick a new file and confirm with **Replace Image**.
- **Remove Image** — shows a confirmation step; removing restores the default image.

Demo storage: image blobs are kept in browser IndexedDB (`johnaxen-apparel-images`),
one record per product id, so large files are not written into product records or
`localStorage`. They persist across reload, logout and login on the same browser.
The storefront, product page, customiser, cart and inventory read the same
`JA.productImage()` function, so a saved image updates everywhere for that product.
Only the `platform_admin` (Owner) role can add, replace or remove images; the
inventory and sales roles keep product/stock access but see image controls as
read-only, and customers cannot open the dashboard.

Production limitation: this static demo has no backend. IndexedDB storage and the
client-side role check are not a substitute for server-side authentication and
storage. Production still needs an authenticated upload API, a storage bucket /
CDN, server-side file validation and audit logging, and per-product (ideally
per-colour) image records in the database.

## Planned admin upload flow

1. Admin opens **Products**.
2. Selects a category, model, and colour.
3. Selects front, back, detail, or banner image.
4. Uploads an image and sees a preview.
5. Crops to the required ratio.
6. System compresses and creates a WebP derivative.
7. Admin saves, replaces, or removes the image.
8. The storefront and customiser use the saved image URL.

This requires a backend database and private/public file-storage configuration.

## Uploading from a phone

1. Open the production admin URL in Chrome or Safari.
2. Sign in with the admin account.
3. Open **Products → Images**.
4. Select the model and colour.
5. Tap **Upload**, then choose **Camera** or **Photo Library**.
6. Select the required front image; add back/detail images if available.
7. Review the crop and preview, then tap **Save**.
8. Confirm the product page on mobile.

## Uploading from a computer

1. Open the production admin URL.
2. Sign in and open **Products → Images**.
3. Select category, model, colour, and image type.
4. Drag a file into the upload box or choose **Browse**.
5. Crop, preview, compress, and save.
6. Check the storefront at desktop and phone widths.

**Required:** one front image for each active model/colour, model name, colour
name, price, sizes, MOQ, and stock.  
**Optional:** back image, detail image, lifestyle image, size chart, and campaign
banner.
