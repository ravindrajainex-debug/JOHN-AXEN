# JOHN AXEN Deployment Handover

**Current state:** working static front-end demo; not deployed to production.

## Completed locally

- Storefront, products, colours, inventory, cart, checkout, sandbox payment,
  orders, customiser, PDFs, admin dashboard, vendor PO portal, contact page,
  mobile preview, responsive header, and current branding.
- Security QA report:
  `output/QA_SECURITY_TEST_REPORT_2026-12-06.md`
- Image specifications and upload instructions:
  `output/IMAGE_UPLOAD_GUIDE.md`
- Dated source backup:
  `output/John_Axen_Backup_2026-12-06.zip`

## Required from the owner

| Item | Why | Required? | Secure submission |
|---|---|---|---|
| GitHub username and preferred repository name | Create a private repository owned by you | Mandatory for GitHub handover | Invite the developer account; do not send a password |
| Hosting account | Deploy the web application | Mandatory | Add a collaborator/team member in the provider dashboard |
| Domain registrar/DNS access | Connect the domain and HTTPS | Mandatory for custom domain | Use delegated DNS access or provider invitation |
| Database account | Store users, products, stock, orders, and audit data | Mandatory for production | Provider invitation or project membership |
| File-storage account/bucket | Store product images and private artwork | Mandatory for image uploads | Provider invitation; use least privilege |
| Business email provider | Verification, reset, order, PO, and approval emails | Mandatory for those workflows | Provider invitation/API key in secret manager |
| Payment gateway account | Live payment, webhook, refund, reconciliation | Mandatory only if live payments are enabled | Provider team access; never send keys in chat |
| Final logo and product photography | Replace generated mockups | Mandatory for final catalogue | Upload through private storage or repository assets |
| Product master data | Names, colours, sizes, prices, MOQ, lead time, opening stock | Mandatory | Secure spreadsheet upload |
| Business verification documents | GST/PAN/bank/payment provider verification | Provider-dependent | Upload directly to the provider dashboard |
| Shipping/return/refund/cancellation policies | Checkout and legal pages | Mandatory before launch | Send approved policy text/document |
| Privacy policy and terms | User data and legal compliance | Mandatory before launch | Send approved policy text/document |

Never send passwords, OTPs, payment secrets, database passwords, or private
customer exports in chat.

## Accounts and cost planning

Costs depend on the chosen providers. Obtain current quotes before approval:

- Domain: annual registrar fee.
- Hosting: static hosting plus backend/server runtime if selected.
- Database: managed database tier and backups.
- Storage/CDN: image and artwork storage plus bandwidth.
- Email: transactional email provider usage.
- Payments: gateway transaction fee and applicable taxes.
- Monitoring/backups: optional paid retention and alerting tiers.

No provider account or cost has been configured in this workspace.

## Production work still required

1. Create a private GitHub repository and push the source through an owner-owned
   account.
2. Replace localStorage auth/state with server authentication, database
   authorization, tenant isolation, audit logging, and private artwork storage.
3. Add production image management with cropping, compression, model/colour
   associations, and backups.
4. Add real email verification and password reset.
5. Add vendor creation, approval, rejection, editing, and status workflows.
6. Add server-side payment verification, cancellation/refund handling, and
   webhook reconciliation.
7. Configure domain, HTTPS, monitoring, scheduled backups, and restore drills.
8. Run staging acceptance tests with owner-supplied accounts and policies.

## Deployment acceptance

Do not enable live traffic or live payments until registration, login, reset,
permissions, vendor workflows, inventory, customization, ordering, payment
failure/success/cancellation, refunds, email delivery, backup restoration, and
mobile/desktop checks are signed off in staging.
