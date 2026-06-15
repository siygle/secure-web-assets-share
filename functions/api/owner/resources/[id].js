import { getResource, putResource, deleteResource, makeToken } from "../../../../lib/token.js";
import { json, isOwner } from "../../../../lib/http.js";

// GET /api/owner/resources/:id  -> full detail incl. file list
export async function onRequestGet({ request, env, params }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const rec = await getResource(env, params.id);
  if (!rec) return json({ error: "not_found" }, 404);
  const token = await makeToken(env, params.id);
  const origin = new URL(request.url).origin;
  return json({ ...rec, token, url: `${origin}/r/${params.id}/?t=${token}` });
}

// PATCH /api/owner/resources/:id  body: { revoked, name, maxUses, ttlHoursFromNow, expiresAt }
export async function onRequestPatch({ request, env, params }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const rec = await getResource(env, params.id);
  if (!rec) return json({ error: "not_found" }, 404);

  const body = await request.json().catch(() => ({}));
  if (typeof body.revoked === "boolean") rec.revoked = body.revoked;
  if (typeof body.name === "string") rec.name = body.name.slice(0, 120);
  if (body.maxUses !== undefined) rec.maxUses = body.maxUses ? Number(body.maxUses) : null;
  if (body.ttlHoursFromNow !== undefined) {
    rec.expiresAt = Date.now() + Number(body.ttlHoursFromNow) * 3600 * 1000;
  } else if (body.expiresAt !== undefined) {
    rec.expiresAt = body.expiresAt ? Number(body.expiresAt) : null;
  }
  await putResource(env, rec);
  return json({ ...rec, token: await makeToken(env, params.id) });
}

// DELETE /api/owner/resources/:id  -> remove record + all R2 objects under res/:id/
export async function onRequestDelete({ request, env, params }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const id = params.id;
  let cursor;
  do {
    const page = await env.BUCKET.list({ prefix: `res/${id}/`, cursor });
    if (page.objects.length) {
      await env.BUCKET.delete(page.objects.map((o) => o.key));
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await deleteResource(env, id);
  return json({ deleted: true, id });
}
