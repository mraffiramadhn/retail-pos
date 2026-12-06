# RamaSpace Retail POS

Tablet-first point-of-sale starter for a single-outlet general retail store.

## Stack

- React + TypeScript + Vite
- Tailwind CSS v4
- Supabase JS client (public/publishable key only)
- Cloudflare Pages deployment target

## Current status

The current screen is an interactive UI prototype with sample products and a local cart. **It does not yet save sales, change stock, authenticate users, or connect to the database.** Checkout is intentionally disabled until the database schema, row-level security, and atomic checkout function are implemented and tested.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` when the dedicated POS Supabase configuration is ready. Never put a service-role key in frontend environment variables.

## Product decisions

- Single outlet
- General retail products
- Manual product search; barcode scanning is not required
- Tablet-first interface
- No tax
- PCS / piece as the only unit
- Stock cannot go below zero
- Dedicated `pos_*` database objects to avoid collisions with other apps

## Planned implementation

1. Database foundation, product catalog, and inventory ledger
2. Authentication, store membership, and role-based access
3. Atomic checkout and payment recording
4. Purchase receiving, stock adjustments, refunds, and cash shifts
5. Reports, audit trail, and production hardening
6. Cloudflare Pages deployment and `pos.ramaspace.my.id` domain setup

All database writes that affect stock or money must be performed by validated database transactions/RPCs, not by client-side arithmetic.
