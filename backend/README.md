# ParkFlow Backend

Node.js + Express + MongoDB backend for the ParkFlow parking management system. It is designed to match the existing React frontend contract in `../MUHIRE christian_Parkflow_Day 1/src/services/endpoints.js`.

## Stack
- Node.js (ESM), Express
- MongoDB + Mongoose
- JWT access token + httpOnly refresh cookie
- bcryptjs, Zod validation, Helmet, CORS, Morgan, express-rate-limit

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create env file:
   ```bash
   copy .env.example .env
   ```
   (or `cp .env.example .env` on macOS/Linux)
3. Make sure MongoDB is running. Default URI: `mongodb://127.0.0.1:27017/parkflow`.
   - For production-grade multi-document transactions, use a MongoDB replica set (local rs or Atlas).

## Environment variables
See `.env.example`. Key vars:
- `PORT` (default 5000)
- `MONGODB_URI`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (set real values)
- `CORS_ORIGIN` (frontend origin, default `http://localhost:5173`)
- `COOKIE_SECURE` / `COOKIE_SAME_SITE`

## Seed development data
```bash
npm run seed:reset
```
Creates demo organization, facilities, slots, pricing rules, settings, and dev users.

Dev accounts (password: `Parkflow@123`):
- `superadmin@parkflow.demo` (SUPER_ADMIN)
- `owner@parkflow.demo` (PARKING_OWNER)
- `manager@parkflow.demo` (MANAGER)
- `attendant@parkflow.demo` (ATTENDANT)
- `cashier@parkflow.demo` (CASHIER)

## Run
```bash
npm run dev
# or
npm start
```
Health check: `GET http://localhost:5000/api/v1/health`

## Test
```bash
npm test
```

## Frontend integration
In `../MUHIRE christian_Parkflow_Day 1/.env`:
```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_USE_MOCKS=false
```
Then run frontend:
```bash
cd "../MUHIRE christian_Parkflow_Day 1"
npm run dev
```

## API notes
- Base URL: `/api/v1`
- Auth: `POST /auth/login` returns `{accessToken, expiresIn, user}` and sets httpOnly refresh cookie; `POST /auth/refresh` returns new access token; `GET /me` returns current user.
- Main resources: lots/slots, parking-sessions, payments, receipts, pricing-rules, reports/dashboard, staff, audit-logs, settings, uploads.
- Error format: `{ "error": { "code", "message", "details", "requestId" } }`

## Simulated Mobile Money
Mobile Money (MTN/AIRTEL) is **simulated only**. No real money/provider APIs are called.
- Creating a mobile-money payment returns `PENDING`.
- Poll `GET /api/v1/payments/:id` after a short delay; it resolves to `SUCCESS` (or `FAILED` for demo numbers ending with `000`).
- Cash payments are confirmed immediately when valid.

## Known limitations
- Mongo transactions are not used in the current demo code path; atomic slot-claim guards and ordered operations are used. Use a replica set and add transaction sessions for stronger production guarantees.
- Some non-P0 endpoints are minimal compatibility implementations.
- Photo uploads are stored on local disk (`uploads/`).
- Add production secrets/CORS/cookie hardening before deployment.
