// HMAC-signed share tokens backed by KV resource records.
// Token format:  <id>.<sig>   sig = base64url(HMAC-SHA256(SECRET, id))
// The signed token is never stored; KV holds only resource metadata keyed by id,
// so a leaked KV dump still can't yield a usable token without SECRET.

const encoder = new TextEncoder();

export function b64url(buffer) {
  const bytes = new Uint8Array(buffer);
  let str = "";
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return b64url(bytes.buffer);
}

export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return b64url(sig);
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

export async function makeToken(env, id) {
  return `${id}.${await hmac(env.SECRET, id)}`;
}

const KEY = (id) => `res:${id}`;

export async function getResource(env, id) {
  const raw = await env.RESOURCES.get(KEY(id));
  return raw ? JSON.parse(raw) : null;
}
export async function putResource(env, rec) {
  await env.RESOURCES.put(KEY(rec.id), JSON.stringify(rec));
}
export async function deleteResource(env, id) {
  await env.RESOURCES.delete(KEY(id));
}
export async function listResources(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.RESOURCES.list({ prefix: "res:", cursor });
    for (const k of page.keys) {
      const raw = await env.RESOURCES.get(k.name);
      if (raw) out.push(JSON.parse(raw));
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

// Verify signature + record state. activation:true also enforces maxUses.
export async function verifyToken(token, env, { activation = false } = {}) {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return { ok: false, reason: "missing" };
  }
  const idx = token.lastIndexOf(".");
  const id = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  if (!safeEqual(sig, await hmac(env.SECRET, id))) {
    return { ok: false, reason: "bad_signature" };
  }
  const rec = await getResource(env, id);
  if (!rec) return { ok: false, reason: "not_found" };
  if (rec.revoked) return { ok: false, reason: "revoked" };
  if (rec.expiresAt && Date.now() > rec.expiresAt) return { ok: false, reason: "expired" };
  if (activation && rec.maxUses && rec.uses >= rec.maxUses) {
    return { ok: false, reason: "max_uses" };
  }
  return { ok: true, id, record: rec };
}

// Record one activation (best-effort; KV is eventually consistent).
export async function recordActivation(env, id, request) {
  const rec = await getResource(env, id);
  if (!rec) return;
  rec.uses = (rec.uses || 0) + 1;
  rec.lastUsedAt = Date.now();
  rec.lastIp = request.headers.get("CF-Connecting-IP") || null;
  const entry = {
    at: rec.lastUsedAt,
    ip: rec.lastIp,
    country: request.headers.get("CF-IPCountry") || null,
    ua: (request.headers.get("User-Agent") || "").slice(0, 160),
  };
  rec.log = [...(rec.log || []), entry].slice(-20);
  await putResource(env, rec);
}
