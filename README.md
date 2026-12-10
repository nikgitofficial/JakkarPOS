# RouteVan POS

Route-van sales POS for the Philippines (VAT / BIR-aware). Four parts:

| Folder | What | Port |
|---|---|---|
| `backend/` | NestJS 11 + PostgreSQL API (plain SQL, `pg`) — see backend/README.md | 4000 |
| `superadmin/` | Super Admin website (Next.js) — approves sub-admins and users, manages subscriptions, audit log | 3001 |
| `subadmin/` | Sub-Admin website (Next.js) — creates van users, items (box/pcs), price lists, picklists, reports, BIR settings, map tracking + DMR | 3002 |
| `mobile/` | Expo app for the van salesman — offline selling, invoices, van stock, utang, GPS | — |

## Flow
1. **Register** — as *Sub-Admin* (waits for Super Admin approval) or as *User* (mobile POS; waits for approval, optional sub-admin code).
2. **Sub-Admin** (once approved) creates mobile users with van no., plate, salesman, driver, helper, route, price list → they go to the **Super Admin for subscription approval**.
3. Sub-Admin creates a **picklist** (saved as a draft, can be **edited** and **printed**) → marks it **For delivery** → presses **Loaded to van**, which adds the stock to the user's van inventory automatically (RETURN picklists take it back). A loaded picklist can still be **revised**: only the difference is moved in or out of the van. The salesman sees For-delivery and loaded picklists in the app (More → My picklists) and taps **I received this**; the sub-admin sees the confirmation.
4. Salesman sells from the van (boxes or pcs, SC/PWD discount, cash/GCash/Maya/card/utang) → **Sales Invoice**.
5. Reports with a **date range**: sales, van beginning → loaded → sold → ending inventory, BIR/VAT summary, CSV export. Map tracking and the Daily Monitoring Report (DMR) are sub-admin only.

## Run it
Each part runs in **its own terminal / command prompt window** (no Docker needed). You need Node 20+ and a PostgreSQL database.

```bash
# Terminal 1 — backend (http://localhost:4000)
cd backend
cp .env.example .env                   # Windows: copy .env.example .env   (set DATABASE_URL, JWT_SECRET, CORS_ORIGINS)
npm install
npm run db:migrate
SUPERADMIN_EMAIL=you@example.com SUPERADMIN_PASSWORD='a-long-password' npm run seed:superadmin
npm run start:dev                      # production: npm run build && npm start

# Terminal 2 — Super Admin website (http://localhost:3001)
cd superadmin
cp .env.example .env.local             # Windows: copy .env.example .env.local
npm install
npm run dev

# Terminal 3 — Sub-Admin website (http://localhost:3002)
cd subadmin
cp .env.example .env.local
npm install
npm run dev

# Terminal 4 — mobile app, see mobile/README.md
cd mobile
cp .env.example .env                   # set EXPO_PUBLIC_API_URL (use your PC's LAN IP for a real phone)
npm install
npx expo start
```

Backend tests (`npm test` in `backend/`) need a throwaway Postgres: they TRUNCATE tables.

## BIR / VAT notes (checked Dec 2026 — confirm with your accountant)
- Prices are VAT-inclusive. VAT-registered sellers: 12% VAT split into VATable / VAT-exempt / zero-rated sales. Non-VAT sellers: 3% percentage tax on gross receipts (the reports compute the base and amount due).
- Senior/PWD: 20% discount on the VAT-exclusive price and the sale is VAT-exempt; ID number and name are required. The separate 5% weekly basic-necessities discount is **not** modelled (use the manual discount).
- Sales Invoice is the primary document (EOPT Act). The app stores TIN / ATP / PTU numbers and prints them, but the **BIR POS permit (PTU) and e-invoicing registration are separate BIR steps** this software does not do for you.
- 2026 update: e-invoicing must be in place by Dec 31, 2026 under RMC 98-2026, which also requires a PTI and EIS certification — the tax profile stores `ptiNo/ptiDate/eisCertNo/eisCertDate`. POS and e-sales-reporting timelines are separate and still depend on BIR rules. The ₱3,000,000 VAT threshold is monitored (warning at 75%) for non-VAT sellers. Transmission to the BIR e-invoice system is **not** implemented.

## Differences from the old Sari POS
- Two separate websites (super admin / sub admin) instead of one admin; the API refuses a login on the wrong site.
- Plain SQL via `pg` instead of Prisma. Single-device login from the old app was not carried over.
- DMR was interpreted as **Daily Monitoring Report** — tell me if you meant something else.
