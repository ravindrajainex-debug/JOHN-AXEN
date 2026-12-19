# JOHN AXEN Application QA and Security Test Report

**Date:** 2026-12-06
**Build:** Static JOHN AXEN app, served at `http://127.0.0.1:8787/`
**Test data:** Existing browser data was backed up and restored after destructive workflow checks. QA registrations used unique `@example.test` addresses. No real payment or external notification was sent.

## Executive result

**Status: NOT READY FOR PRODUCTION LAUNCH.**

The application is a client-only static demo using `localStorage`, not a production backend. Core UI workflows and role guards were tested, and several issues were fixed. Production security controls, real email verification/password reset, database policies, vendor onboarding, real payment webhooks, and refunds cannot be verified or are not implemented.

## Security testing

| Area | Result | Evidence / notes |
|---|---|---|
| Wrong-password rejection | **Passed** | `JA.login()` rejected incorrect password. |
| Email verification gate | **Passed** | Unverified QA account was rejected; code `123456` verified it. |
| Logout | **Passed** | Session cleared and shop returned. |
| Session expiry | **Passed** | Added 8-hour session TTL; an artificially expired session was cleared. |
| Self-assigned administrator role | **Passed** | Registration always creates `role: "customer"`; injected `role: "platform_admin"` was ignored. |
| Admin authorization | **Passed** | Logged-out and customer access to Admin denied. |
| Role tab authorization | **Passed after fix** | Sales no longer sees Products/Inventory; direct `#/admin?tab=inventory` falls back to Overview. |
| Vendor portal isolation | **Passed** | Vendor saw its own PO and not another vendor’s PO in an isolated test. |
| Customer/order isolation | **Passed at application-logic level** | Orders are filtered by `userId`; foreign order access is denied. |
| XSS escaping | **Passed** | Malicious registration name rendered as text; no injected image/script element appeared. |
| SQL injection | **Not applicable / Blocked** | No SQL engine or server API exists in this build. |
| CSRF | **Not applicable / Blocked** | No server-side state-changing HTTP endpoints exist. |
| Database security policies | **Blocked** | No database, server, RLS, API authorization layer, or audit service exists. |
| Credential exposure | **Failed for production use** | Demo passwords are intentionally present in `src/data.js` and localStorage stores plaintext state. Must not be deployed as a real service. |
| Password reset | **Blocked / demo only** | UI reports a demo reset message; no token, email, password change, or expiry is implemented. |

## Create Account testing

| Test | Result |
|---|---|
| Required fields | **Passed** |
| Email format validation | **Passed** |
| Mobile validation | **Passed after fix** — invalid mobile values are rejected. |
| Minimum password length | **Passed** — six characters required. |
| Password confirmation | **Passed** |
| Duplicate email | **Passed** |
| Verification code workflow | **Passed locally** |
| Verification email delivery | **Blocked** — no email integration. |
| Admin self-assignment | **Passed** |
| Admin approval workflow | **Blocked** — not implemented. |
| Login after verification | **Passed** |

## Vendor testing

| Test | Result |
|---|---|
| Existing vendor portal access | **Passed** |
| Vendor PO isolation | **Passed** |
| Vendor registration/creation | **Blocked** — no vendor creation form or route exists. |
| Duplicate vendor prevention | **Blocked** |
| Vendor edit/approval/rejection/status workflow | **Blocked** — not implemented. |
| Vendor information access control | **Passed for portal PO filtering; production security not verifiable** |

## Complete application testing

| Module / workflow | Result |
|---|---|
| Store, search, audience filters, category filters | **Passed** |
| Product pages and requested colour palettes | **Passed** |
| Windcheater products and imagery | **Passed** |
| Cart and stock validation | **Passed** |
| Checkout and bank-transfer details | **Passed** |
| Sandbox payment: UPI/card/net banking | **Passed** |
| Real payment gateway/webhook | **Blocked** |
| Order creation and cancellation | **Passed at UI/code level** |
| Refund processing | **Blocked** — no refund action or gateway integration. |
| Customiser, logo preview, PDF/CDR attachment preview | **Passed** |
| PNG/JPG/PDF downloads | **Passed** — files generated successfully. |
| Admin products/inventory/orders/vendor POs/settings | **Passed for authorized demo roles** |
| Vendor portal | **Passed for seeded vendor** |
| Contact form/toasts | **Passed locally**; no external notification sent. |
| Mobile layout | **Passed in Chromium mobile preview**; header overlap fixed. |
| Desktop layout | **Passed in Chromium** |
| Browser compatibility | **Blocked** — only Chromium was available for execution. |
| Performance | **Not fully benchmarked** — static load is small; production network/device profiling remains. |
| Accessibility | **Partial** — Lighthouse: Accessibility 0.89, Best Practices 1.00, SEO 1.00. Remaining findings: contrast, heading order, label/name mismatch, and select labels. |

## Fixes made during testing

1. Added validation for mobile numbers during registration.
2. Restricted Admin tabs by permission, including direct URL access.
3. Added automatic eight-hour session expiry and session timestamp clearing on logout.
4. Added a main accessibility landmark to the app shell.

## Remaining launch blockers

- Replace localStorage authentication with a server-side identity system using hashed passwords, secure cookies/tokens, authorization middleware, rate limiting, and audit logs.
- Implement real email verification and secure password reset tokens.
- Add a backend database with access policies and company-level tenant isolation.
- Implement vendor onboarding, approval/rejection, editing, and status workflows.
- Connect real payments only through a server-side gateway/webhook; implement refunds and reconciliation.
- Resolve remaining Lighthouse accessibility findings.
- Run cross-browser, real-device, load, dependency, and penetration testing in a staging environment.

**Conclusion:** The demo is functionally testable and the tested client-side issues were corrected, but it must not be treated as secure or launch-ready until the backend and production security blockers are addressed.
