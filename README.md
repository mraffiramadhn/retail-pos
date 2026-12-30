# RamaSpace Retail POS

Tablet-first point-of-sale starter for a single-outlet general retail store.

## Stack

- React + TypeScript + Vite
- Tailwind CSS v4
- Supabase JS client (public/publishable key only)
- Cloudflare Pages deployment target

## Current status

The current screen is an interactive UI prototype with sample products and a local cart. Email registration and login pages are available at `/register` and `/login`. The POS workspace is still a prototype: it does not yet save sales, change stock, or enforce authenticated route protection. Checkout remains disabled until the application is connected to the database and fully tested.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` and in the Cloudflare Pages environment variables. Use only the public publishable/anon key in the browser; never put a service-role or secret key in frontend environment variables.

## Authentication routes

- `/login` — sign in with email and password
- `/register` — create an account; email verification may be required by Supabase Auth

The Supabase Auth URL configuration must allow the deployed site's origin and the `/login` callback. The owner email is assigned the admin role by the database-side owner allowlist after registration; other new accounts receive the cashier role.

## Product decisions

- Single outlet
- General retail products
- Manual product search; barcode scanning is not required
- Tablet-first interface
- No tax
- PCS / piece as the only unit
- Stock cannot go below zero
- Dedicated POS database objects to avoid collisions with other apps

## Planned implementation

1. Database foundation, product catalog, and inventory ledger
2. Authentication, store membership, and role-based access
3. Atomic checkout and payment recording
4. Purchase receiving, stock adjustments, refunds, and cash shifts
5. Reports, audit trail, and production hardening
6. Cloudflare Pages deployment and `pos.ramaspace.my.id` domain setup

All database writes that affect stock or money must be performed by validated database transactions/RPCs, not by client-side arithmetic.

## Dynamic QRIS

Set `VITE_QRIS_STATIC_PAYLOAD` in the local `.env.local` file and in the Cloudflare Pages build environment. Use the merchant's static QRIS EMVCo payload, including its original four-character CRC. Vite `VITE_*` variables are bundled into the browser, so this value is public payment data and must not be used for API credentials.

The POS converts the configured static payload into an amount-specific QRIS payload and renders the resulting QR code. QRIS checkout stays pending until the cashier checks the merchant/acquirer app and explicitly confirms settlement in the POS. This is **manual merchant-side confirmation**, not automatic bank/acquirer webhook verification; do not confirm based only on the customer's success screen. Stock is deducted only after the confirmation RPC succeeds.

The database stores `qris_payload`, `payment_status` (`pending`, `paid`, `failed`), and `paid_at` on `public.sales`. `payment_method` is constrained to `cash` or `qris`; legacy NULL values were backfilled to `cash` before the constraint was applied.
For Android builds triggered by GitHub Actions, also add the same value as the repository Actions secret `VITE_QRIS_STATIC_PAYLOAD`; both Android workflows pass it into the Vite build.
