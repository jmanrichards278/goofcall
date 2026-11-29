// GoofCall "doorbell": a free Cloudflare Worker that wakes up phones with push notifications
// (incoming calls and messages) and holds messages for friends who are offline.
//
// Setup: create a Worker, paste this file in as its code, and bind a KV namespace
// to it with the variable name GOOF. Nothing else is needed: the push keys are
// created automatically the first time it runs.
//
// It stores, per username: a secret token (the device that first registered the name),
// the phone's push address, and a small mailbox of waiting calls/messages.

const BOX_TTL = 3 * 24 * 3600;   // waiting messages are kept for 3 days
const BOX_MAX = 50;
const NAME_RE = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors() });
    try {
      const url = new URL(request.url);
      const route = `${request.method} ${url.pathname}`;
      if (route === 'GET /') return json({ ok: true, service: 'goofcall-push' });
      if (route === 'GET /key') return json({ key: (await vapidKeys(env)).publicKey });
      if (route === 'POST /hello') return await hello(env, await body(request));
      if (route === 'POST /subscribe') return await subscribe(env, await body(request));
      if (route === 'POST /notify') return await notify(env, await body(request));
      if (route === 'POST /peek') return await peek(env, await body(request));
      if (route === 'POST /take') return await take(env, await body(request));
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return json({ error: err.message || 'error' }, err.status || 500);
    }
  },
};

// ---------- routes ----------

// Claim a username for this device (first come, first served). Returns whether this token owns it.
async function hello(env, { name, token }) {
  const key = cleanName(name); checkToken(token);
  const rec = await env.GOOF.get(`user:${key}`, 'json');
  if (!rec) {
    await env.GOOF.put(`user:${key}`, JSON.stringify({ token, sub: null }));
    return json({ ok: true, owner: true });
  }
  return json({ ok: true, owner: rec.token === token });
}

async function subscribe(env, { name, token, subscription }) {
  const key = cleanName(name); checkToken(token);
  const rec = await env.GOOF.get(`user:${key}`, 'json');
  if (rec && rec.token !== token) throw httpError(409, 'This username is registered on another device.');
  if (subscription && (typeof subscription.endpoint !== 'string' || !subscription.endpoint.startsWith('https://'))) {
    throw httpError(400, 'bad subscription');
  }
  await env.GOOF.put(`user:${key}`, JSON.stringify({ token, sub: subscription ? { endpoint: subscription.endpoint } : null }));
  return json({ ok: true });
}

// Ring someone: save the call/message in their mailbox and wake their phone.
async function notify(env, { to, from, token, kind, text, room }) {
  const toKey = cleanName(to), fromName = String(from || '').trim(), fromKey = cleanName(fromName);
  checkToken(token);
  const sender = await env.GOOF.get(`user:${fromKey}`, 'json');
  if (!sender || sender.token !== token) throw httpError(403, 'Sender is not registered on this device.');
  if (kind !== 'call' && kind !== 'msg') throw httpError(400, 'bad kind');

  const item = { kind, from: fromName.slice(0, 20), ts: Date.now() };
  if (kind === 'msg') item.text = String(text || '').slice(0, 500);
  if (kind === 'call') item.room = String(room || '').slice(0, 64);

  const boxKey = `box:${toKey}`;
  const box = (await env.GOOF.get(boxKey, 'json')) || [];
  box.push(item);
  if (box.length > BOX_MAX) box.splice(0, box.length - BOX_MAX);
  await env.GOOF.put(boxKey, JSON.stringify(box), { expirationTtl: BOX_TTL });

  const rec = await env.GOOF.get(`user:${toKey}`, 'json');
  if (!rec?.sub) return json({ ok: true, pushed: false });
  const status = await sendPush(env, rec.sub.endpoint, kind === 'call' ? 60 : 86400);
  if (status === 404 || status === 410) {   // that phone unsubscribed
    await env.GOOF.put(`user:${toKey}`, JSON.stringify({ token: rec.token, sub: null }));
    return json({ ok: true, pushed: false });
  }
  return json({ ok: true, pushed: status >= 200 && status < 300 });
}

// The phone's notification handler asks what woke it up (doesn't clear the mailbox).
async function peek(env, { name, token }) {
  const key = await owned(env, name, token);
  const box = (await env.GOOF.get(`box:${key}`, 'json')) || [];
  return json({ items: box.slice(-5) });
}

// The app collects everything waiting for it (and clears the mailbox).
async function take(env, { name, token }) {
  const key = await owned(env, name, token);
  const box = (await env.GOOF.get(`box:${key}`, 'json')) || [];
  if (box.length) await env.GOOF.delete(`box:${key}`);
  return json({ items: box });
}

// ---------- web push (VAPID, no payload: the phone fetches details with /peek) ----------

async function vapidKeys(env) {
  let keys = await env.GOOF.get('vapid', 'json');
  if (!keys) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
    await env.GOOF.put('vapid', JSON.stringify({ privateJwk, publicKey }));
    keys = (await env.GOOF.get('vapid', 'json')) || { privateJwk, publicKey };
  }
  return keys;
}

async function sendPush(env, endpoint, ttl) {
  const { privateJwk, publicKey } = await vapidKeys(env);
  const aud = new URL(endpoint).origin;
  const enc = s => b64url(new TextEncoder().encode(JSON.stringify(s)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://github.com/jmanrichards278/goofcall',
  })}`;
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned)));
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${unsigned}.${b64url(sig)}, k=${publicKey}`,
      TTL: String(ttl),
      Urgency: 'high',
      'Content-Length': '0',
    },
  });
  return res.status;
}

// ---------- helpers ----------

async function owned(env, name, token) {
  const key = cleanName(name); checkToken(token);
  const rec = await env.GOOF.get(`user:${key}`, 'json');
  if (!rec || rec.token !== token) throw httpError(403, 'not your username');
  return key;
}

function cleanName(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!NAME_RE.test(key) || key.length > 20) throw httpError(400, 'bad username');
  return key;
}

function checkToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{32,64}$/.test(token)) throw httpError(400, 'bad token');
}

async function body(request) {
  try { return await request.json(); } catch { throw httpError(400, 'bad json'); }
}

function httpError(status, message) { return Object.assign(new Error(message), { status }); }

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...cors() } });
}
