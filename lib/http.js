export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

// Only the owner may reach the management API.
export function isOwner(request, env) {
  const key = request.headers.get("X-Owner-Key");
  return Boolean(key) && Boolean(env.OWNER_KEY) && key === env.OWNER_KEY;
}
