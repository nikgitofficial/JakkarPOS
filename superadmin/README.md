# RouteVan POS – Super Admin

Next.js 14 (App Router) + TypeScript + Tailwind web app for the platform owner: approvals, accounts, subscriptions, audit log.

## Run

```bash
cp .env.example .env.local     # API_URL=http://localhost:4000/api/v1
npm install
npm run dev                    # http://localhost:3001
# production: npm run build && npm start
```

Create the super admin from the backend: `SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=<12+ chars> npm run seed:superadmin`.

## How auth works

The browser never sees the JWT.
- `POST /api/auth/login` calls the backend with `app: 'superadmin'` and stores the access token in an httpOnly, SameSite=Lax cookie (8 h, `Secure` in production).
- `/api/proxy/[...path]` forwards GET/POST/PUT/PATCH/DELETE (query + JSON body) to `${API_URL}/superadmin/<path>` with the bearer token. A 401 clears the cookie and the client redirects to `/login`.
- `middleware.ts` redirects unauthenticated (or expired-token) visits to `/login`.
- `API_URL` is server-side only. In production serve over HTTPS (Safari does not store `Secure` cookies on plain-http localhost).

## Screens

`/dashboard`, `/approvals` (sub-admins / users tabs), `/accounts`, `/accounts/[id]`, `/audit`. Money is integer centavos shown as ₱; dates are shown in Asia/Manila.

Layout: `src/lib` (api client, formatting, types), `src/components` (`ui.tsx` primitives, `dialogs.tsx` action modals, badges), `src/app` (routes).
