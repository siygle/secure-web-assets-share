import { getResource } from "../../../../../lib/token.js";
import { json, isOwner } from "../../../../../lib/http.js";

// PUT /api/owner/resources/:id/files?path=<urlencoded relative path>
// Body = raw file bytes. Stores the object in R2 under res/<id>/<path>.
export async function onRequestPut({ request, env, params }) {
  if (!isOwner(request, env)) return json({ error: "unauthorized" }, 401);
  const id = params.id;
  const rec = await getResource(env, id);
  if (!rec) return json({ error: "not_found" }, 404);

  const url = new URL(request.url);
  let path = url.searchParams.get("path") || "";
  path = path.replace(/^\/+/, "").replace(/\.\.(\/|$)/g, ""); // strip leading slash + path traversal
  if (!path) return json({ error: "missing path" }, 400);

  const ct = request.headers.get("Content-Type") || "application/octet-stream";
  await env.BUCKET.put(`res/${id}/${path}`, request.body, {
    httpMetadata: { contentType: ct },
  });
  return json({ ok: true, path });
}
