// Serves a resource's static files from R2 at /r/:id/*  (token-gated).
// Share link looks like:  https://<domain>/r/<id>/?t=<token>
import { verifyToken, recordActivation } from "../../../lib/token.js";
import { contentType } from "../../../lib/mime.js";

const DEFAULT_COOKIE_SECONDS = 60 * 60 * 24 * 7;

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const m = header.match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
  return m ? decodeURIComponent(m[1]) : null;
}

function denyPage(reason) {
  const messages = {
    missing: "需要有效的分享連結才能瀏覽。",
    bad_signature: "連結無效。",
    not_found: "這個資源不存在或已被刪除。",
    revoked: "這條連結已被撤銷。",
    expired: "這條連結已過期。",
    max_uses: "這條連結已達開啟次數上限。",
  };
  const msg = messages[reason] || "無法存取。";
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>無法存取</title>
<style>body{font-family:system-ui,"Noto Sans TC",sans-serif;background:#0f1115;color:#e6e6e6;
display:grid;place-items:center;min-height:100vh;margin:0}.card{max-width:340px;text-align:center;
padding:2rem;border:1px solid #262a33;border-radius:14px;background:#161922}
h1{font-size:1.1rem;margin:0 0 .5rem}p{color:#9aa3b2;margin:0;line-height:1.6}</style>
</head><body><div class="card"><h1>🔒 無法存取</h1><p>${msg}</p></div></body></html>`;
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const id = params.id;
  const rest = Array.isArray(params.path) ? params.path.join("/") : (params.path || "");

  const cookieName = "res_" + id;
  const queryToken = url.searchParams.get("t");
  const token = queryToken || getCookie(request, cookieName);
  const result = await verifyToken(token, env, { activation: Boolean(queryToken) });

  if (!result.ok || result.id !== id) {
    const reason = result.ok ? "not_found" : result.reason;
    return new Response(denyPage(reason), {
      status: 403,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // First open via ?t= : count it, set a path-scoped cookie, redirect to a clean URL.
  if (queryToken) {
    context.waitUntil(recordActivation(env, id, request));
    let maxAge = DEFAULT_COOKIE_SECONDS;
    if (result.record.expiresAt) {
      maxAge = Math.max(0, Math.min(maxAge, Math.floor((result.record.expiresAt - Date.now()) / 1000)));
    }
    url.searchParams.delete("t");
    let clean = url.pathname;
    if (!rest && !clean.endsWith("/")) clean += "/"; // ensure trailing slash for relative assets
    const secure = url.protocol === "https:" ? " Secure;" : "";
    const headers = new Headers();
    headers.set("Location", clean + url.search + url.hash);
    headers.append(
      "Set-Cookie",
      `${cookieName}=${encodeURIComponent(token)}; Path=/r/${id}/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`
    );
    return new Response(null, { status: 302, headers });
  }

  // No trailing slash on the resource root -> redirect so relative paths resolve.
  if (!rest && !url.pathname.endsWith("/")) {
    return Response.redirect(url.origin + url.pathname + "/" + url.search, 302);
  }

  const rec = result.record;
  let filePath = rest || rec.entry || "index.html";
  if (filePath.endsWith("/")) filePath += rec.entry || "index.html";

  let obj = await env.BUCKET.get(`res/${id}/${filePath}`);

  // SPA fallback: unknown path with no file extension -> serve the entry document.
  if (!obj && !filePath.split("/").pop().includes(".")) {
    obj = await env.BUCKET.get(`res/${id}/${rec.entry || "index.html"}`);
    filePath = rec.entry || "index.html";
  }
  if (!obj) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  // Prefer extension-based type (reliable for html/css/js); fall back to stored type.
  const byExt = contentType(filePath);
  if (byExt !== "application/octet-stream" || !headers.get("Content-Type")) {
    headers.set("Content-Type", byExt);
  }
  headers.set("Cache-Control", "no-cache");
  if (obj.httpEtag) headers.set("ETag", obj.httpEtag);
  return new Response(obj.body, { headers });
}
