# RouteVan POS (mobile)

Offline-first van-sales POS for Philippine route salesmen. Expo SDK 58, expo-router, TypeScript, zustand.
The salesman sells from stock loaded into his van by his sub-admin (picklists); sales queue offline and sync later.

## Run

```bash
npm install
cp .env.example .env      # set EXPO_PUBLIC_API_URL
npx expo start
```

### API URL (`EXPO_PUBLIC_API_URL`, must end with `/api/v1`)

| Where the app runs | URL |
| --- | --- |
| Android emulator (default) | `http://10.0.2.2:4000/api/v1` |
| iOS simulator | `http://localhost:4000/api/v1` |
| Physical phone (Expo Go) | `http://<PC LAN IP>:4000/api/v1` (same Wi-Fi; allow port 4000 in the firewall) |

Start the backend first (`/home/claude/routevan-pos/backend`).

## Expo Go vs development build

* Everything except background GPS works in **Expo Go**: selling, offline outbox, printing/sharing invoices, foreground location tracking.
* **Background location** (`expo-task-manager` + Android foreground-service notification) needs a **development build**:
  `npx expo run:android` or `eas build --profile development --platform android`.
  In Expo Go the app silently falls back to foreground tracking (works while the app is open).

## Scripts

* `npm run typecheck` - `tsc --noEmit`
* `npm test` - `tsx --test` on the pure modules (tax, outbox, qty, money, dates, cart, ping queue)
* `npm run export` - `expo export --platform android` (bundle check)

## Layout

* `app/` routes: `(auth)` login/register/status, `(tabs)` Sell / Van Stock / Sales / Customers / More, `cart`, `pay`, `invoice/[id]`, `customer/[id]`, `outbox`, `subscription`, `change-password`
* `src/api` fetch client (auto-refresh of the 15-min access token, single-flight), endpoints, types
* `src/lib` pure logic: `tax` (copy of backend `computeTax`), `outbox`, `cart`, `qty`, `money` (integer centavos), `dates`, `invoice-html`
* `src/store` zustand stores (auth, bootstrap data, cart, outbox, settings, net)
* `src/services` sync worker, GPS tracking

## Behaviour notes

* Money is integer centavos everywhere; the server remains authoritative for totals and invoice numbers.
* Offline sales get a uuid `clientId`; the server replays safely (`replayed: true` counts as success). Permanent 400/409 failures move to "Needs attention" (Retry / Discard) under More > Sync status.
* Location sharing works like the DTMTS driver app: the salesman taps **Start sharing location** (Location sharing screen, reachable from the Sell banner, the header pill and More) at the start of his route and **Stop sharing** at the end. Each start/stop is logged on the server as a session with the phone model and IP; logging out also stops it. While sharing, a fix is sent about every 15 s (queued offline), and the screen shows last sent, GPS accuracy, speed and updates waiting. If location services are off, Android offers to turn them on in place. Start/Stop made offline are sent by the sync worker later; the server closes a session after 30 min without GPS and the app reopens it on its next upload while still sharing.


