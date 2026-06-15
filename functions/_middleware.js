// Minimal middleware: send the bare root to the owner console.
// Resource access (/r/:id/*) is gated inside that route's function;
// the owner API (/api/owner/*) is gated by the X-Owner-Key check in each handler.
export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.pathname === "/") {
    return Response.redirect(url.origin + "/admin/", 302);
  }
  return next();
}
