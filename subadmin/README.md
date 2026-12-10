# RouteVan POS — Sub-admin (distributor) web app

Next.js 14 (App Router) + TypeScript + Tailwind. Talks to the RouteVan backend (`/api/v1/subadmin/*`).

## Run
```bash
cp .env.example .env     # API_URL=http://localhost:4000/api/v1  (server-side only)
npm install
npm run dev              # http://localhost:3002
# production: npm run build && npm start
```
Backend must be running; a super admin has to approve a newly registered distributor before it can sign in (`/register`).

## How auth works
- `POST /api/auth/login` calls the backend with `app: 'subadmin'` and stores the JWT in an httpOnly, sameSite=lax cookie (8 h, `secure` in production). The browser never sees the token.
- `/api/proxy/[...path]` forwards any method, query and JSON body to `${API_URL}/subadmin/<path>` with the bearer token; JSON and non-JSON (CSV downloads) responses pass through.
- `/api/me` calls `/auth/me/subadmin` (invite code, business name). `/api/auth/register` registers a SUB_ADMIN.
- `src/middleware.ts` redirects unauthenticated users to `/login`; a 401 from the API sends the browser back to `/login`.

## Screens
Dashboard, Mobile users/vans (+ detail, add user), Items (+ CSV bulk paste), Price lists (+ override editor), Picklists (list / new / printable detail), Stock on hand (physical count per van, count history, printable count sheet), Customers (+ ledger), Sales (drawer, void, CSV), Reports (sales, van inventory, BIR/VAT), BIR / Tax settings (+ invite code), Map tracking (live + route history, Leaflet/OpenStreetMap), DMR (print + client-side CSV).

Money is integer centavos formatted as ₱; dates are shown in Asia/Manila; date filters send `YYYY-MM-DD`.

## Layout
`src/app/api/*` route handlers · `src/app/(app)/*` authenticated pages · `src/components/*` (ui, DateRange, MoneyInput, BarChart, LeafMap, Shell) · `src/lib/*` (api client, formatters, server env).

The BIR report is a preparation aid only, not tax advice.
