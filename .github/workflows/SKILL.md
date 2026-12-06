---
name: render-deploy
description: Deploy the Page Diff Watcher license server to Render from this repo, test the live endpoints, and hand back the exact verify URL for the extension. Use when the user asks to deploy, connect Render, check the deploy, or get the onrender.com URL.
---

# Render deploy — Page Diff Watcher license server

## What "done" means

Not "Render says deploying". Done is all three of these:

1. Render shows the service **Live**
2. `GET https://<service>.onrender.com/health` returns
   `{ "ok": true, ... }`
3. The user has the exact URL to paste into the extension:
   `https://<service>.onrender.com/api/verify-license`

If any step fails, report the exact failing step and the error
line from the Render deploy logs. Do not guess the URL.

## Repo layout this skill assumes

The five server files: `verify-server.js` (the server, Node
built-ins only), `package.json` (`start: node verify-server.js`,
Node >= 18), `render.yaml` (Render Blueprint, free plan),
`.env.example` (every env var, no real values), and `README.md`.
In the upload zip they sit under `server/`; uploaded flat to the
repo root they sit at the root. Either way, `render.yaml` and
`verify-server.js` must end up in the same folder for the
Blueprint's start command to resolve. If the repo is empty, stop
immediately: Render cannot import an empty repo, and the fix is
uploading those five files first — not retrying the import.

## Steps

### 1. Confirm the repo is not empty
Check the repo has the five server files above. If it is empty,
say so and stop — do not attempt a Render import.

### 2. Create the Render service
This repo's `render.yaml` is a **Render Blueprint** (free plan):
Render → New → Blueprint → connect this repo. The blueprint
declares the service `page-diff-watcher-license-server`,
`buildCommand: npm install` (a no-op — there are no dependencies),
`startCommand: node verify-server.js`, and the three env vars
below with `sync: false`, so Render prompts for their values.
The start command runs from the folder containing
`verify-server.js` — make sure the uploaded files land so that
path resolves (see the layout note in step 1); if Render reports
it cannot find the file, the files are in the wrong folder, not
the wrong repo.

### 3. Set env vars on Render — never in code or chat
Set these in the Render dashboard (Environment), not in any file:

- `STRIPE_WEBHOOK_SECRET` — from Stripe: Developers → Webhooks →
  the endpoint for this service → Reveal secret (`whsec_...`).
  **Required before going live.** Without it the server accepts
  webhooks with only a warning (local-testing behaviour).
- `RESEND_API_KEY` — from resend.com → API Keys (`re_...`).
  Without it, keys are minted but never emailed; the buyer must
  be emailed manually from `keys.json`.
- `RESEND_FROM_EMAIL` — e.g. `Page Diff Watcher Pro <pro@yourdomain.com>`.
  Leave blank until the domain is verified in Resend; the default
  `onboarding@resend.dev` only emails John's own address.
- `PORT` — Render sets this itself; do not hard-code 3000.
- Remove `DEMO_LICENSE_KEY` (or leave it unset) in production.
- Do **not** set `LEMONSQUEEZY_API_KEY` for a new deployment.

### 4. Point Stripe at the live webhook
In Stripe: Developers → Webhooks → Add endpoint →
`https://<service>.onrender.com/api/stripe-webhook`, listening
for `checkout.session.completed`. Copy the signing secret back
into step 3. Until this is done, a real $15 payment mints no key.

### 5. Test live — do not skip this
Render free tier spins down after 15 min idle and takes about
a minute to wake, so allow for a slow first response, then:

```bash
curl https://<service>.onrender.com/health
curl -X POST https://<service>.onrender.com/api/verify-license \
  -H 'Content-Type: application/json' \
  -d '{"licenseKey": "ST-XXXX-XXXX-XXXX"}'
```

Expect `{"ok": true, ...}` and `{"valid": false, "reason": "not-found"}`
for a made-up key. A real key test must use a key from `keys.json`.

### 6. Hand back the URL
Give the user exactly this, nothing guessed:

```
https://<service>.onrender.com/api/verify-license
```

That is the value for `licenseVerifyUrl` in the extension's
`pro.js`, after which the extension zip must be repackaged and
republished to the Chrome Web Store.

## Warnings to surface every time

- **Render free tier has an ephemeral filesystem.** `keys.json`
  — the only record of Stripe buyers' keys — is lost on redeploy
  or restart. For real sales this needs a paid always-on instance
  and a persistent store / backup. Say this before calling any
  free-tier deploy "launch-ready".
- **Free tier sleeps.** First request after idle can take ~1 min.
  A slow first `/health` is not necessarily a failed deploy.
- **Test vs live:** the Stripe Payment Link in the extension is
  the live one (`buy.stripe.com/9B6bJ21y3eVkcZ2gjM3ks00`,
  $15/month, no `test_`). Do not swap in a test link or test
  webhook secret.
