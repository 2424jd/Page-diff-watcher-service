# Copilot instructions — Page Diff Watcher license server

Copyright (c) 2026 James John Duncan. All rights reserved.
Proprietary software — not open source. Do not add an open-source
license, do not publish this code, and do not suggest publishing it.

## What this repo is

A tiny Node license server for Page Diff Watcher Pro ($15/month).
One file does the work: `verify-server.js` — in the workspace at
`page-diff-watcher/server/verify-server.js`, and in the upload zip
at `server/verify-server.js`. It:

- Verifies license keys at `POST /api/verify-license { licenseKey }`
- Mints a Stripe key on `POST /api/stripe-webhook` when Stripe sends
  `checkout.session.completed`, stores it in `keys.json`, and emails
  it to the buyer via Resend (Option B, chosen 2026-11-23)
- Answers `GET /health`
- Has a manual `POST /api/create-key` for testing / support

## Hard rules — do not break these

- **Node built-ins only. No npm dependencies.** `verify-server.js`
  uses only `http`, `fs`, `path`, `crypto`, and built-in `fetch`.
  Do not add a framework (Express, etc.) or any `npm install` step.
  `package.json` has no dependencies on purpose; `start` is
  `node verify-server.js`, Node >= 18.
- **Never put secrets in code, in the extension, or in chat.**
  `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, and
  `LEMONSQUEEZY_API_KEY` live only in server env vars / `.env`
  (see `.env.example`). Never log a secret, never print `keys.json`.
- **Stripe is the checkout. LemonSqueezy is legacy only.**
  LemonSqueezy stopped accepting new sign-ups and shuts down
  2027-03-31. Do not recommend it for new sellers and do not add
  new LemonSqueezy features. Keep its existing verify path working
  unless asked to remove it.
- **Webhook signature must be verified in production.**
  `verifyStripeSignature` (HMAC-SHA256, 5-minute replay window)
  already exists. If `STRIPE_WEBHOOK_SECRET` is not set the server
  accepts webhooks with only a warning — that is local-testing
  behaviour only. Never weaken or remove that check, and never
  suggest shipping without the secret set.
- **Demo key is test-only.** `DEMO_LICENSE_KEY=PRO-DEMO-2026`
  must be removed in production, in the server env and in the
  extension's `pro.js`.
- **keys.json is the only record of Stripe buyers' keys.**
  Treat it as customer data. Never delete it, never commit it,
  and warn before any change that could lose it. On Render free
  tier the filesystem is ephemeral — keys are lost on redeploy /
  restart — so a real launch needs a persistent store / backup.
  Flag that risk whenever deploy changes are discussed.
- **Resend sender:** until John's own domain is verified in
  Resend, the default sender `onboarding@resend.dev` only emails
  his own address — real buyers would not receive keys. Do not
  claim key email works end-to-end until domain verification is done.

## How to work in this repo

- Keep changes small and in the existing style: plain functions,
  early returns, `console.log` warnings that say what to do next
  (e.g. "Email it manually from keys.json").
- Test locally before any deploy talk: `cp .env.example .env`,
  fill in test values, `node verify-server.js`, then
  `curl localhost:3000/health` and a `POST /api/verify-license`
  with a test key. Do not present a deploy as done until the
  live `/health` endpoint has been checked.
- The extension calls `POST /api/verify-license`; its
  `licenseVerifyUrl` in `pro.js` is still blank until the server
  has a live URL. Any deploy change must end with the exact
  `https://....onrender.com/api/verify-license` URL to paste there.
- If a request conflicts with these rules, say so plainly and
  stop — do not silently work around them.

## Context that saves tokens (BRK373 takeaway)

This file is the repo's always-on context, the way BRK373's PRD +
custom instructions were for the demo app. Task-specific,
multi-step workflows (deploy, test, key recovery) belong in
Agent Skills under `.github/skills/<name>/SKILL.md`, loaded only
when that task comes up — not in this file.
