# License server — Page Diff Watcher Pro

Copyright (c) 2026 James John Duncan. All rights reserved.

A tiny Node server (built-ins only, no npm install) that verifies
Pro license keys for BOTH LemonSqueezy and Stripe.

## Run it
```bash
cp .env.example .env
# fill in your keys in .env
node verify-server.js
# -> listening on http://localhost:3000
```

## Endpoints
- `GET /health` — `{ ok: true, providers: { lemonsqueezy, stripe } }`
- `POST /api/verify-license { "licenseKey": "LS-..." }` — the endpoint the extension calls. Returns `{ valid: true, provider, email }` or `{ valid: false }`.
- `POST /api/stripe-webhook` — Stripe sends `checkout.session.completed` here. The server generates a `ST-...` license key, stores it in `keys.json`, and emails it to the buyer via Resend (Option B, chosen 2026-11-23). If `RESEND_API_KEY` is not set, the key is only logged and must be emailed manually from `keys.json`.
- `POST /api/create-key { "email": "...", "provider": "stripe" }` — manual key creation for testing / support.

## Deploy it
Anywhere Node runs: a $5 VPS, Railway, Render, Fly.io, etc.
Set the env vars there, then set `PRO.licenseVerifyUrl` in
`../pro.js` to `https://your-server.com/api/verify-license`.

## Security notes
- Never put `LEMONSQUEEZY_API_KEY` or `STRIPE_WEBHOOK_SECRET` in the extension — they live only here.
- The Stripe webhook handler verifies Stripe's signature (HMAC-SHA256, Node built-ins only) whenever `STRIPE_WEBHOOK_SECRET` is set — set it in production, from Stripe Developers > Webhooks after creating the endpoint. Without it the server still accepts events for local testing, with a warning logged.
- Remove `DEMO_LICENSE_KEY` in production, and remove the demo key in `../pro.js` too.
- `keys.json` is created on first use. Back it up — it is your list of Stripe customers' keys.
