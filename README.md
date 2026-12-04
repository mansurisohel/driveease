# DriveEase — MERN Car Rental Platform

React (Vite, Tailwind) + Express + MongoDB Atlas. Your original DriveEase frontend design is preserved; all data now lives in MongoDB behind a versioned REST API (`/api/v1`).

```
DriveEase/
├── client/   React + Vite + Tailwind + React Router + Axios (Context API)
├── server/   Express REST API, Mongoose models, Cloudinary, Nodemailer, tests, seed
├── render.yaml   Render blueprint for the API
└── client/vercel.json   Vercel config (SPA fallback + /api proxy to Render)
```

## 1. Quick start (local)

Prerequisites: Node 18+ and a MongoDB (Atlas free tier, or local `mongod`).

```bash
# API
cd server
cp .env.example .env          # fill MONGODB_URI and JWT_SECRET (see §2)
npm install
npm run seed                  # safe + idempotent: owner, 2 staff admins, 22 cars, 10 demo customers,
                              # 20 demo bookings (all statuses), matching payments, 8 demo messages
npm run seed:verify           # read-only check of relationships and status/payment consistency
npm run seed:reset            # DESTRUCTIVE: dev only. Needs SEED_ALLOW_RESET=true and a dev/test DB name
npm run dev                   # http://localhost:5000/health

# Frontend (new terminal)
cd client
cp .env.example .env          # VITE_API_URL=http://localhost:5000/api/v1
npm install
npm run dev                   # http://localhost:5173
```

Demo logins created by `npm run seed` in development (override with `SEED_OWNER_PASSWORD`, `SEED_ADMIN_PASSWORD`, `SEED_CUSTOMER_PASSWORD`; in production the seed refuses to run without the owner/admin variables, and demo customers are not created unless `SEED_DEMO_DATA=true`). Demo customers use `customer01@driveease.test` … `customer10@driveease.test` with the customer password:

| Role | Email | Password | Portal |
|---|---|---|---|
| Owner | owner@driveease.com | password123 | /owner-login |
| Admin (bookings + cars) | aarav@driveease.com | admin123 | /owner-login |
| Admin (reports + users + messages) | meera@driveease.com | admin123 | /owner-login |
| Customer | register at /register | — | /login |

> **Change or delete these demo accounts before going public.**

## 2. Credentials — where to get each one

| Variable (server/.env) | How to get it |
|---|---|
| `MONGODB_URI` | [MongoDB Atlas](https://cloud.mongodb.com) → create free M0 cluster → *Database Access*: add a user → *Network Access*: allow your IP (or `0.0.0.0/0` for Render) → *Connect → Drivers* → copy the `mongodb+srv://…` string and put your DB name (`/driveease`) before `?`. |
| `JWT_SECRET` | Any random 32+ chars: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `OWNER_REGISTRATION_CODE` | You choose it. Owner self-registration (/owner-register) is **disabled when empty**; share the code only with people you trust. |
| `CLOUDINARY_*` | [cloudinary.com](https://cloudinary.com) free account → Dashboard shows *Cloud name*, *API Key*, *API Secret*. Needed for car/avatar uploads. |
| `SMTP_*`, `MAIL_FROM` | Gmail: enable 2-Step Verification → create an *App Password* → `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=<you@gmail.com>`, `SMTP_PASS=<app password>`. Any SMTP provider (Brevo, Mailgun, SES) also works. If unset, emails are skipped and logged — nothing breaks. |
| `DEMO_PAYMENT_FAILURE_RATE` | 0–1 chance a demo payment fails (default 0.1). `0` = always succeed. |
| `CLIENT_URL` | The frontend origin (`http://localhost:5173` locally; your Vercel URL in production). |

Client: only `VITE_API_URL`. Never put secrets in the client.

## 3. Deploy

1. **MongoDB Atlas** — as above.
2. **Render (API)** — New → *Blueprint* → pick this repo (uses `render.yaml`), or create a Web Service with root `server`, build `npm install`, start `npm start`. Fill every `sync: false` variable. Set `CLIENT_URL` to your Vercel URL. Note the service URL (`https://xxxx.onrender.com`). Then run the safe seed once from your machine against Atlas (`MONGODB_URI=<atlas uri> SEED_OWNER_PASSWORD=<strong> SEED_ADMIN_PASSWORD=<strong> NODE_ENV=production npm run seed`). Never run `seed:reset` against production: it is blocked there.
3. **Vercel (client)** — Import repo, *Root Directory* `client`, framework Vite. Set `VITE_API_URL=/api/v1`. **Edit `client/vercel.json`** and replace `YOUR-RENDER-SERVICE` with your Render hostname. The rewrite proxies `/api/v1/*` to Render so the login cookie is first-party (this avoids third-party-cookie blocking in Safari/Chrome).
4. Open the Vercel URL → sign in at `/owner-login`.

Free Render instances sleep after inactivity, so the first request can take ~30–60 s.

## 4. What was converted

| Before (localStorage) | Now |
|---|---|
| Accounts, sessions | `users` collection, bcrypt hashes, HttpOnly JWT cookie (separate customer / owner sessions) |
| Cars (seed in assets.js) | `cars` collection (22 seeded), images via Cloudinary for new cars |
| Bookings | `bookings` — server computes dates, price, GST, coupons; overlap prevention; 15-min unpaid hold |
| Payment UI (simulated) | `payments` — demo only: unique transaction ref, status, refunds on cancel, duplicate-payment guard, idempotency key. Card number / CVV / UPI PIN are **never sent or stored** |
| Contact messages | `contactmessages` |
| Admin list with permissions | staff `users` (role `admin`) with permissions enforced by the API |
| Dashboard / Analytics | live data (dashboard demo constants removed) |

Pricing mirrors your original rules: daily = days × price/day; hourly = hours × price/hour (min 2 h); GST 18 %; ₹49 convenience fee; coupons `FIRSTDRIVE` (15 %, new customers' first booking) and `SAVE5` (5 %).

Staff permissions: `manage_bookings`, `manage_cars`, `manage_users`, `view_reports`, `manage_contacts`. Admins with no permission can sign in but see no staff data. The owner has all; `/owner/manage-admins` is owner-only. Menus and routes follow permissions, and **the API enforces them independently**.

## 5. API overview (`/api/v1`)

`POST /auth/register|login|logout|forgot-password|reset-password`, `GET /auth/me`, `POST /auth/owner/register` (invite code) ·
`PATCH /users/me`, `POST|DELETE /users/me/avatar`, `POST /users/me/password` ·
`GET /cars`, `/cars/meta`, `/cars/:id` ·
`POST /bookings/quote`, `POST /bookings`, `GET /bookings/me`, `PATCH /bookings/me/:id/cancel|pickup|return-request` ·
`POST /payments`, `GET /payments/me` ·
`POST /contacts` ·
`/admin/*` (staff): dashboard, bookings (approve/reject/handover/complete/cancel/status/bulk), payments, cars CRUD + availability, contacts, users, staff.

All responses: `{ success, message?, data?, errors? }`. Security: Helmet, CORS allow-list, rate limits, zod validation, NoSQL-injection sanitising, CSRF header check (`X-Requested-With: DriveEase`) on state-changing requests, centralized error handler.

## 6. Tests

```bash
cd server
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/driveease_test npm test    # 33 integration tests, real MongoDB
cd ../client && npm run build
```

## 7. Known limitations (be aware)

- **Google / Facebook sign-in is not enabled.** The old buttons used a hard-coded fake user; they now show a clear "not available" message. Real OAuth needs your Google/Facebook app credentials.
- **Cloudinary uploads and email sending were not exercised against live services** (no credentials in the build environment). The code paths, validation and error handling are implemented and the upload guards are tested; please run one upload and one email with your keys.
- AI assistant: not implemented (as requested). The API is cleanly separated so a `/api/v1/assistant` route can be added later.
- Booking times are treated as India wall-clock (IST) values.
- `src/assets/assets.js` still contains the old demo data constants; they are no longer imported by any page and can be deleted.
