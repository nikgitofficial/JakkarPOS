# RouteVan POS — API (NestJS)

NestJS 11 + PostgreSQL (plain SQL via `pg`). Drop-in replacement for the old Express backend: every `/api/v1/...` path and response shape used by the `superadmin`, `subadmin` and `mobile` apps is unchanged.

## Quick start
```bash
cp .env.example .env            # set DATABASE_URL, JWT_SECRET (48+ random chars), CORS_ORIGINS
npm install
npm run db:migrate
SUPERADMIN_EMAIL=you@example.com SUPERADMIN_PASSWORD='a-long-password' npm run seed:superadmin
npm run seed:demo               # optional, non-production only: demo.subadmin@routevan.test / demo.van@routevan.test, Demo12345!
npm run start:dev               # http://localhost:4000 · Swagger at /docs (disabled by default in production)
```

Scripts: `build`, `start`, `start:dev`, `typecheck`, `db:migrate`, `seed:superadmin`, `seed:demo`, `test`.

## Tests
`npm test` runs unit + e2e tests against a **real, throwaway** Postgres (defaults to `postgres://postgres@127.0.0.1:5433/routevan_test`, see `test/setup-env.ts`). The tests TRUNCATE tables — never point them at real data.

## Picklist workflow
`DRAFT → FOR_DELIVERY → ISSUED` (shown as "Loaded to van"); `CANCELLED` from draft/for-delivery. Stock moves only when loaded. `PATCH /subadmin/picklists/:id` revises note/lines in any non-cancelled state; on a loaded picklist only the per-item difference is applied (refused with `INSUFFICIENT_STOCK` if the van can no longer cover a reduction). Each change bumps `revision` and is audited. `POST /picklists/:id/for-delivery`, `POST /picklists/:id/load` (alias of `/issue`). Mobile: `GET /mobile/picklists` (own, for-delivery or loaded only), `GET /mobile/picklists/:id`, `POST /mobile/picklists/:id/receive` (salesman confirms; a later revision clears the confirmation). The detail response includes van plate, driver, helper and route for printing.

## Reconciliation (end-of-route count)
`POST /mobile/reconciliations` — the salesman counts what is left and submits it (`PENDING`, nothing moves). `POST /subadmin/reconciliations/:id/confirm` (optionally with corrected `lines`) approves it; `/reject` closes it with a reason; the salesman can `/cancel` while pending. `POST /subadmin/reconciliations` counts a van directly and completes at once. On completion each line is brought to the counted quantity (difference = `ADJUSTMENT`, i.e. shortage/overage), then lines marked `RETURN` are unloaded (`RETURN` stock movement); `KEEP` lines stay on the van. One pending count per van.

## Van tracking (Start / Stop sharing)
Same model as the DTMTS driver app. The salesman taps **Start sharing** at the start of his route: `POST /mobile/tracking/start` (`{ device, resume }`) opens a session in `tracking_sessions` with the phone (brand, model, OS, app version) and IP; any session left open is closed as `replaced` (`resume: true` keeps it instead, used on app restart / offline retry). **Stop sharing** is `POST /mobile/tracking/stop` (`reason: driver | logout`). `GET /mobile/tracking/status`. GPS still goes to `POST /mobile/location`, which now also upserts the van's latest fix in `van_locations` (only forward in time) and answers `sharing` so the app can reopen a session the sweeper closed. A sweeper closes sessions with no GPS for 30 min (`timeout`) every 5 minutes.
Sub-admin: `GET /subadmin/tracking/live` keeps its old fields and adds `sharing`, `state` (`moving` / `idle` / `stale` = no fix for 2 min / `offline`), `ageSec` and `session`. `GET /subadmin/tracking/history?userId=&hours=1..48` (trail, thinned to ~1500 points). `GET /subadmin/tracking/sessions?q=&status=all|live|ended&days=7&userId=&page=` session logs with duration, distance, max speed and GPS points; `&format=csv` downloads them.

## Customer origin
`customers.created_by` records who added a customer. Sub-admin `GET /subadmin/customers` (and `/:id/ledger`) return `addedBy` and `suki` (vans that have sold to the customer); `?addedBy=<userId>` filters. Customers created before migration 005 show as unknown.

## Layout
`src/` modules: `auth`, `accounts`, `superadmin`, `fleet` (users, picklists), `catalog` (items, price lists), `inventory`, `customers`, `sales`, `reports`, `tax`, `tracking` (live map, route, DMR, ping ingest), `mobile`, `audit`, `health`, `database`, `config`, `common`. Migrations live in `sql/migrations` (versioned, applied under an advisory lock).

## Security
- Global guards, fail-closed: a route must be `@Public()` or `@Roles()`; rate-limited first, then JWT.
- JWT HS256 pinned, issuer and per-app audience checked; account re-checked on each request (5 s cache) so disabling a user or their parent sub-admin takes effect immediately; sessions die on password change/reset/disable.
- Refresh tokens rotate atomically with reuse detection; account lockout after repeated failures (429 `ACCOUNT_LOCKED`); bcrypt with 72-byte cap and constant-time dummy compare.
- helmet, CORS allowlist (`*` refused in production), strict env validation at boot, `Cache-Control: no-store`, request IDs, error envelope that never leaks internals, zod validation on every input, LIKE-escaping, CSV formula-injection neutralisation.
- DB TLS verifies certificates by default.

## Performance
Money in integer centavos, stock in integer pcs with an immutable movement ledger. New indexes (sales, covering index on stock movements, trigram search), batched multi-row inserts, DMR computed set-based in SQL (a handful of queries for all vans instead of N+1), concurrent count+page queries, compression, nightly cleanup of expired tokens and old GPS pings.

## BIR / VAT 2026
- ₱3,000,000 VAT threshold monitor for non-VAT sellers (warning at 75%, exceeded above 100%) in sub-admin dashboard and BIR report.
- Tax profile stores PTI and EIS certification numbers/dates (RMC 98-2026) in addition to TIN/ATP/PTU.
- 12% VAT split (VATable / exempt / zero-rated) or 3% percentage tax; SC/PWD 20% discount. The 5% weekly senior basic-necessities discount is not modelled.
- Not implemented: BIR e-invoice transmission schema. Confirm everything with your accountant/BIR.

## Behaviour changes vs the Express backend
- Old access tokens (no issuer) are invalid after deploy; users sign in once more.
- DB SSL verifies certificates; set `DATABASE_SSL_REJECT_UNAUTHORIZED=false` to opt out.
- Passwords max 72 bytes; web sessions end immediately on password change.
- Mobile adjust and PATCH-customer routes are not exposed to mobile (404).

## Scaling note
Rate-limit counters and the account cache are in-memory: fine for one instance. For several instances, use a Redis throttler store.



## Warehouses (migration 009)
Each sub-admin has warehouses (one default). Stock lives in `warehouse_inventory`; every change is a row in `warehouse_movements` (`RECEIVE`, `LOAD_TO_VAN`, `UNLOAD_FROM_VAN`, `TRANSFER_OUT/IN`, `ADJUSTMENT`) that also records the van and the document (PL-/RT-/RC-/RR-/TR-/WC-). Picklists and reconciliations carry a `warehouse_id`: loading a van takes stock out of that warehouse (`WAREHOUSE_STOCK` 409 when it lacks it), returns / reconciliation `RETURN` lines put it back. `stock_movements.warehouse_id` shows on the van stock card where each load came from.
API (sub-admin): `GET/POST /warehouses`, `GET/PATCH /warehouses/:id`, `GET /warehouses/overview`, `GET /warehouses/:id/stock`, `/stock-card`, `POST /warehouses/:id/receive` (creates RR-), `POST /warehouses/:id/count`, `POST /warehouse-transfers`, `GET /warehouse-movements`, `GET /stock-receipts[/:id]`. `warehouseId` is optional on `POST /picklists`, `PATCH /picklists/:id` (before loading), `POST /reconciliations` and `/:id/confirm`; omitted = default warehouse.
