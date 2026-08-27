# Ledger backend

Node/Express + MongoDB backend for the Ledger app: key-based login, 5-device
sessions, and per-account Google Sheet connection that syncs to every device.

## How the login works

- **Create account**: a user either lets the app generate a key (e.g.
  `LEDG-8F3K-QZ9X-2MRT`) or types their own custom key. That key *is* their
  password — there's no separate username or email.
- **Log in on another device**: entering the same key on any device logs into
  the same account. Up to **5 devices** can be logged in at once; the 6th
  login attempt is rejected until one device is logged out (from Settings on
  any already-logged-in device).
- **Settings screen**: shows the key, the list of active devices (with a
  logout button for each), and a "Log out of this device" button.

## Built-in test key

For quick testing, the key **`TEST-1234`** always works:
- The frontend has a **"Use test key (TEST-1234)"** button right on the login
  screen.
- The backend auto-creates that account the first time anyone logs in with
  it — no setup needed.
- Optionally run `npm run seed:test-user` to create it ahead of time and/or
  reset its device list (useful if you've logged it into 5 devices while
  testing and hit the cap).

Don't ship `TEST-1234` to real users — it's a shared, publicly-known key with
no real security. Remove the `testKeyBtn` button in `ledger.html` and the
`TEST_KEY` auto-provision block in `routes/auth.js` before a real launch.

## 1. Set up MongoDB

Easiest path: [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) free tier.
1. Create a cluster.
2. Create a database user (username + password).
3. Network Access → allow access from anywhere (`0.0.0.0/0`) or your host's IP.
4. Copy the connection string, e.g.
   `mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/ledger`

## 2. Configure environment variables

Copy `.env.example` to `.env` and fill in:

```
PORT=4000
MONGO_URI=mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/ledger
JWT_SECRET=<a long random string>
```

Generate a strong `JWT_SECRET` with:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 3. Run locally

```bash
npm install
npm start
```

Server runs on `http://localhost:4000`. Test it:
```bash
curl http://localhost:4000/api/health
```

## 4. Deploy (Render example)

1. Push this `ledger-backend` folder to a GitHub repo.
2. On [Render](https://render.com): New → Web Service → connect the repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Add environment variables `MONGO_URI` and `JWT_SECRET` in Render's dashboard.
5. Deploy. You'll get a URL like `https://ledger-backend-xxxx.onrender.com`.

Railway works the same way (New Project → Deploy from GitHub → add the same
env vars).

## 5. Point the frontend at your backend

In `ledger.html`, before the closing `</head>` (or anywhere before the main
script runs), set:

```html
<script>window.LEDGER_API_BASE = 'https://ledger-backend-xxxx.onrender.com/api';</script>
```

Or just edit the `API_BASE` constant near the top of the `<script>` block in
`ledger.html` directly.

## API summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/create` | — | Create account (auto or custom key) |
| POST | `/api/auth/login` | — | Log in with a key on this device |
| GET | `/api/auth/devices` | ✓ | List devices on this account |
| POST | `/api/auth/logout` | ✓ | Log out current device |
| POST | `/api/auth/logout-device` | ✓ | Log out a specific other device |
| GET | `/api/account` | ✓ | Get sheet connection + columns |
| PUT | `/api/account/sheet` | ✓ | Connect/update Google Sheet |
| DELETE | `/api/account/sheet` | ✓ | Disconnect Google Sheet |
| PUT | `/api/account/columns` | ✓ | Replace column definitions |
| GET | `/api/sheet/read` | ✓ | Proxy: read rows from the sheet |
| POST | `/api/sheet/write` | ✓ | Proxy: append/update/delete/setHeaders |

Authenticated requests need:
```
Authorization: Bearer <token>
X-Device-Id: <the device's persistent id>
```
The frontend handles both headers automatically.

## Notes on the 5-device limit

Enforcement lives in `routes/auth.js`. Logging in from a device already in
the list just refreshes its `lastSeen`; only a genuinely new `deviceId`
counts against the cap. Devices are identified by a random ID the frontend
generates once and stores in `localStorage` — clearing site data on a device
will make it look "new" on next login.
