import { getResource, putResource, makeToken } from "../../../../../lib/token.js";
import { json, isOwner } from "../../../../../lib/http.js";

// POST /api/owner/resources/:id/commit
// body: { name?, files:[{path,size}], entry? }  -> finalize the resource record once.
export async function onRequestPost({ request, env, params }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const id = params.id;
  const rec = await getResource(env, id);
  if (!rec) return json({ error: "not_found" }, 404);

  const body = await request.json().catch(() => ({}));
  const files = Array.isArray(body.files) ? body.files : [];

  // Pick an entry document: explicit > root index.html > first .html > first file.
  const paths = files.map((f) => f.path);
  let entry = body.entry;
  if (!entry) {
    if (paths.includes("index.html")) entry = "index.html";
    else entry = paths.find((p) => p.toLowerCase().endsWith(".html")) || paths[0] || "index.html";
  }

  rec.name = (body.name || rec.name || "").toString().slice(0, 120);
  rec.files = files.map((f) => ({ path: f.path, size: Number(f.size) || 0 }));
  rec.totalSize = rec.files.reduce((s, f) => s + f.size, 0);
  rec.entry = entry;
  rec.committed = true;
  await putResource(env, rec);

  const token = await makeToken(env, id);
  const origin = new URL(request.url).origin;
  return json({ ...rec, token, url: `${origin}/r/${id}/?t=${token}` });
}
