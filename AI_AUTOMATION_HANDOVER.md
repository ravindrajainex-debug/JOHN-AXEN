# JOHN AXEN AI Marketing & Assistance Handover

## Implemented in the current app

- **Admin → AI Studio** with:
  - eligible active/in-stock product count
  - catalogue validation issue list
  - marketing queue and history counters
  - morning/evening IST schedule controls
  - approval-before-posting control
  - connected-account status placeholders
  - verified post-draft generation with product link, caption, hashtags and CTA
- **AI Assistant** route at `#/assistant`:
  - English, Hindi and Hinglish-friendly input
  - catalogue-backed recommendations by product/category/colour/terms
  - direct product links
  - explicit notice that custom pricing and delivery require confirmation
- **Product validation** before publication:
  - required name, SKU, category, description and variants
  - duplicate SKU detection
  - positive price or quote-only mode
  - colour/size stock completeness
  - product edit history snapshots
- Existing shop, cart, checkout, inventory, customiser and order features remain unchanged.

## Not live yet

This project is still a browser/localStorage demo. It cannot safely run unattended
publishing, real AI calls, secure customer/order lookups, server-side payment
verification, or cross-device catalogue synchronization. The controls above
prepare and demonstrate the workflows; they do not claim that a social account has
been connected or that a post was published.

## Required production services and permissions

| Need | Required access |
|---|---|
| Backend API and scheduler | Owner-controlled hosting/server, HTTPS, job runner |
| Database | Managed database with tenant/company access policies and migrations |
| File storage | Object storage/CDN for product images, approved artwork and videos |
| Social publishing | Meta Business portfolio plus Instagram Professional and Facebook Page permissions; WhatsApp Business Cloud API; LinkedIn Organization/Page permissions; Pinterest business app; YouTube/Google project and channel permissions |
| AI assistant | Owner-approved AI provider account, server-side API key, privacy/retention settings and usage budget |
| Email | Transactional email provider for verification, reset, order and failure alerts |
| Payments | Gateway merchant account, server-side keys, signed webhooks and refund permissions |
| Monitoring/backups | Error monitoring, uptime checks, encrypted backups and restore environment |

Permissions must be granted through provider invitations/OAuth or secret
managers. Do not send passwords, OTPs, API keys or customer exports in chat.

## Platform limitations

- Instagram publishing generally requires an eligible Professional account and
  Meta permissions; personal accounts cannot be treated as ready.
- WhatsApp is a business messaging API, not a generic public feed. Templates,
  opt-in and messaging policies apply.
- LinkedIn, Pinterest and YouTube require app review/scopes and account/channel
  ownership permissions.
- Platform API quotas, review requirements, content formats and policy changes
  can prevent immediate automatic publishing.
- A server scheduler is required for 08:00 and 20:00 Asia/Kolkata jobs; browser
  timers are not reliable when no one has the app open.

## Acceptance tests before enabling automation

1. Add a product with one model, two colours and two sizes; confirm all stock and
   price variants validate and display correctly.
2. Schedule 08:00 and 20:00 IST drafts in staging and confirm idempotency keys
   prevent duplicate posts after retry.
3. Confirm archived, incomplete and zero-stock products never enter the queue.
4. Connect a test account and publish one approved post per platform, recording
   returned platform IDs and links.
5. Test recommendation accuracy against an owner-approved catalogue fixture.
6. Test payment success, failure, cancellation, webhook signature validation and
   refund in gateway sandbox.
7. Test failure notifications, access roles, audit logs, backup restore and
   mobile/desktop layouts.

