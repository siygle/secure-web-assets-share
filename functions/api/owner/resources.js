import { newId, makeToken, listResources, putResource } from "../../../lib/token.js";
import { json, isOwner } from "../../../lib/http.js";

// GET /api/owner/resources  -> directory of all resources (count, size, files, usage)
export async function onRequestGet({ request, env }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const origin = new URL(request.url).origin;
  const recs = await listResources(env);
  recs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const resources = await Promise.all(
    recs.map(async (r) => {
      const token = await makeToken(env, r.id);
      return { ...r, token, url: `${origin}/r/${r.id}/?t=${token}` };
    })
  );
  return json({ count: resources.length, resources });
}

// POST /api/owner/resources  body: { name?, ttlHours?, maxUses? }
// Creates a draft record; files are uploaded next, then committed.
export async function onRequestPost({ request, env }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const body = await request.json().catch(() => ({}));
  const now = Date.now();
  let expiresAt = null;
  if (body.expiresAt) expiresAt = Number(body.expiresAt);
  else if (body.ttlHours) expiresAt = now + Number(body.ttlHours) * 3600 * 1000;

  const rec = {
    id: newId(),
    name: (body.name || "").toString().slice(0, 120),
    createdAt: now,
    expiresAt,
    maxUses: body.maxUses ? Number(body.maxUses) : null,
    uses: 0,
    revoked: false,
    committed: false,
    entry: "index.html",
    files: [],
    totalSize: 0,
    log: [],
  };
  await putResource(env, rec);
  return json({ id: rec.id }, 201);
}
