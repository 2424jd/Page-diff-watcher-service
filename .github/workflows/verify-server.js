// Copyright (c) 2026 James John Duncan. All rights reserved.
// Page Diff Watcher Pro — dual-provider license server
// Supports BOTH LemonSqueezy and Stripe, with the same endpoint
// the extension calls: POST /api/verify-license { licenseKey }
//
// How each provider works:
// - LemonSqueezy: it issues license keys natively. We verify a key
//   by calling LemonSqueezy's license API with your API key.
//   Docs: https://docs.lemonsqueezy.com/api/license-keys
// - Stripe: Stripe has no native license keys. When a customer
//   completes checkout, Stripe sends a webhook to this server
//   (POST /api/stripe-webhook). We generate a key, store it in
//   keys.json, and you email it to the customer (or Stripe's
//   confirmation email can include it — see README-PRO.md).
//   Verification then just checks keys.json.
//
// Run:  node verify-server.js
// Env:  PORT=3000
//       LEMONSQUEEZY_API_KEY=...        (from LemonSqueezy Settings > API)
//       LEMONSQUEEZY_STORE_ID=...       (optional, for extra checking)
//       STRIPE_WEBHOOK_SECRET=...       (optional — see note below)
//       RESEND_API_KEY=re_...           (Option B, chosen 2026-11-23: server
//                                        emails the license key to the buyer
//                                        via Resend after Stripe checkout)
//       RESEND_FROM_EMAIL=...           (e.g. 'Page Diff Watcher Pro <pro@yourdomain.com>';
//                                        defaults to Resend's test sender
//                                        'onboarding@resend.dev' until you
//                                        verify your own domain in Resend)
//       DEMO_LICENSE_KEY=PRO-DEMO-2026  (remove in production)
//
// SECURITY: never put these keys in the extension. They live only
// on this server. This file uses only Node built-ins — no npm install.
// Stripe webhook signatures ARE verified here (HMAC-SHA256, using
// Node's built-in crypto) whenever STRIPE_WEBHOOK_SECRET is set.
// If the secret is not set, the webhook still accepts events but
// logs a loud warning — set the secret before going live.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const KEYS_FILE = path.join(__dirname, 'keys.json');

function loadKeys() {
  try { return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8')); } catch { return {}; }
}
function saveKeys(keys) {
  fs.writeFileSync(KEYS_FILE, JSON.stringify(keys, null, 2));
}
function newLicenseKey(provider) {
  const prefix = provider === 'lemonsqueezy' ? 'LS' : 'ST';
  const part = () => crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${part()}-${part()}-${part()}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
    req.on('error', reject);
  });
}

// Raw body, as a string — Stripe's signature is computed over the
// exact bytes Stripe sent, so the webhook handler needs this, not
// the parsed JSON.
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

// Verify a Stripe webhook signature (Stripe docs: "Verify signatures").
// Header looks like: t=1492774577,v1=<hmac-sha256 hex>,v0=...
// Signed payload is `${t}.${rawBody}`, HMAC-SHA256 with the webhook
// secret. Rejects stale timestamps (> 5 min) to block replayed events.
// Returns true when the signature checks out, false otherwise.
function verifyStripeSignature(rawBody, signatureHeader, secret) {
  if (!secret || !signatureHeader) return false;
  const parts = {};
  for (const pair of String(signatureHeader).split(',')) {
    const [k, v] = pair.split('=');
    if (k && v) parts[k.trim()] = v.trim();
  }
  const timestamp = Number(parts.t);
  if (!timestamp || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false; // > 5 min old
  const signedPayload = `${parts.t}.${rawBody}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(parts.v1, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
// --- Resend email (Option B, chosen 2026-11-23) ---
// Sends the buyer their license key right after Stripe checkout.
// Uses Node's built-in fetch — no npm install. Returns true on
// success, false otherwise. If RESEND_API_KEY is not set, or there
// is no buyer email, the caller logs a warning and falls back to
// manual email from keys.json / the server log.
async function sendLicenseEmail(email, licenseKey) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log('WARNING: RESEND_API_KEY is not set — license key was NOT emailed. Email it manually from keys.json.');
    return false;
  }
  if (!email) {
    console.log(`WARNING: no buyer email on this checkout — license key ${licenseKey} was NOT emailed. Email it manually from keys.json.`);
    return false;
  }
  const from = process.env.RESEND_FROM_EMAIL || 'Page Diff Watcher Pro <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Your Page Diff Watcher Pro license key',
        text: `Thanks for subscribing to Page Diff Watcher Pro!\n\nYour license key is:\n\n${licenseKey}\n\nTo activate Pro:\n1. Open the Page Diff Watcher extension popup in Chrome.\n2. Click Upgrade / Enter license key.\n3. Paste the key above and activate.\n\nKeep this key safe — it unlocks unlimited pages, 15-minute checks, email alerts, and CSV export.\n\n— James John Duncan`,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.log(`Resend email failed (${res.status}): ${errText.slice(0, 300)} — license key ${licenseKey} for ${email} was NOT emailed. Email it manually from keys.json.`);
      return false;
    }
    console.log(`License key emailed via Resend to ${email}.`);
    return true;
  } catch (e) {
    console.log(`Resend email error: ${String(e.message || e)} — license key ${licenseKey} for ${email} was NOT emailed. Email it manually from keys.json.`);
    return false;
  }
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

// --- LemonSqueezy verification ---
async function verifyLemonSqueezy(licenseKey) {
  const apiKey = process.env.LEMONSQUEEZY_API_KEY;
  if (!apiKey) return { checked: false };
  try {
    const res = await fetch('https://api.lemonsqueezy.com/v1/licenses/validate', {
      method: 'POST',
      headers: {
        'Accept': 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ license_key: licenseKey }),
    });
    const data = await res.json();
    if (data?.valid) {
      return { checked: true, valid: true, provider: 'lemonsqueezy', email: data?.meta?.customer_email || null };
    }
    return { checked: true, valid: false, provider: 'lemonsqueezy' };
  } catch (e) {
    return { checked: true, valid: false, provider: 'lemonsqueezy', error: String(e.message || e) };
  }
}

// --- Stripe keys (stored locally) ---
function verifyStripeKey(licenseKey) {
  const keys = loadKeys();
  const entry = keys[licenseKey];
  if (!entry) return { checked: false };
  if (entry.active === false) return { checked: true, valid: false, provider: 'stripe', reason: 'revoked' };
  return { checked: true, valid: true, provider: 'stripe', email: entry.email || null };
}

const server = http.createServer(async (req, res) => {
  // Health check
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, { ok: true, providers: {
      lemonsqueezy: !!process.env.LEMONSQUEEZY_API_KEY,
      stripe: true, // keys.json based, no API key needed to verify
      resend: !!process.env.RESEND_API_KEY, // Option B: emails keys to buyers
    }});
  }

  // The endpoint the extension calls
  if (req.method === 'POST' && req.url === '/api/verify-license') {
    const body = await readBody(req);
    const licenseKey = String(body.licenseKey || '').trim();
    if (!licenseKey) return send(res, 400, { valid: false, reason: 'missing-key' });

    // Demo key — remove DEMO_LICENSE_KEY in production
    if (process.env.DEMO_LICENSE_KEY && licenseKey === process.env.DEMO_LICENSE_KEY) {
      return send(res, 200, { valid: true, provider: 'demo' });
    }

    // 1) Try Stripe local keys (ST-...)
    const stripe = verifyStripeKey(licenseKey);
    if (stripe.checked) return send(res, 200, stripe);

    // 2) Try LemonSqueezy (LS-... or any key, if configured)
    const ls = await verifyLemonSqueezy(licenseKey);
    if (ls.checked) return send(res, 200, ls);

    return send(res, 200, { valid: false, reason: 'not-found' });
  }

  // Stripe checkout webhook — generate a key on successful payment.
  // The Stripe signature is verified (see verifyStripeSignature)
  // whenever STRIPE_WEBHOOK_SECRET is set. Without the secret the
  // event is still accepted for local testing, with a loud warning —
  // set the secret before going live, or anyone could fake a
  // checkout and mint keys.
  if (req.method === 'POST' && req.url === '/api/stripe-webhook') {
    const rawBody = await readRawBody(req);
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (secret) {
      if (!verifyStripeSignature(rawBody, req.headers['stripe-signature'], secret)) {
        console.log('Stripe webhook rejected: bad or missing signature.');
        return send(res, 400, { received: false, reason: 'bad-signature' });
      }
    } else {
      console.log('WARNING: STRIPE_WEBHOOK_SECRET is not set — accepting Stripe webhook without signature verification. Set it before going live.');
    }
    let body = {};
    try { body = rawBody ? JSON.parse(rawBody) : {}; } catch { body = {}; }
    const type = body.type;
    const email = body?.data?.object?.customer_details?.email
      || body?.data?.object?.customer_email
      || null;
    if (type === 'checkout.session.completed') {
      const key = newLicenseKey('stripe');
      const keys = loadKeys();
      keys[key] = { provider: 'stripe', email, active: true, createdAt: new Date().toISOString() };
      saveKeys(keys);
      console.log(`Stripe checkout completed for ${email || 'unknown'} — license key: ${key}`);
      // Option B (2026-11-23): email the key to the buyer via Resend.
      // If Resend is not configured, sendLicenseEmail logs a warning
      // and the key must be emailed manually from keys.json.
      const emailed = await sendLicenseEmail(email, key);
      return send(res, 200, { received: true, licenseKey: key, emailed });
    }
    return send(res, 200, { received: true, ignored: type });
  }

  // Manual key creation (for testing / support): POST /api/create-key { email, provider }
  if (req.method === 'POST' && req.url === '/api/create-key') {
    const body = await readBody(req);
    const key = newLicenseKey(body.provider === 'lemonsqueezy' ? 'lemonsqueezy' : 'stripe');
    const keys = loadKeys();
    keys[key] = { provider: body.provider || 'stripe', email: body.email || null, active: true, createdAt: new Date().toISOString() };
    saveKeys(keys);
    return send(res, 200, { licenseKey: key });
  }

  return send(res, 404, { error: 'not-found' });
});

server.listen(PORT, () => {
  console.log(`Page Diff Watcher license server listening on http://localhost:${PORT}`);
  console.log(`  LemonSqueezy configured: ${!!process.env.LEMONSQUEEZY_API_KEY}`);
  console.log(`  Stripe keys file: ${KEYS_FILE}`);
  console.log(`  POST /api/verify-license { licenseKey }`);
});
