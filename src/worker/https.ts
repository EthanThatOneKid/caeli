// Fly forced HTTPS (force_https in fly.toml); on Cloudflare the Worker does.
// Without it, http://caeli.etok.me would serve the whole app in cleartext,
// sign-in codes and tokens included, and browsers ignore HSTS sent over HTTP.

/** A permanent redirect to the HTTPS address, or null if the request is fine as is. */
export function httpsRedirect(request: Request, production: boolean): Response | null {
  const url = new URL(request.url);
  if (!production || url.protocol !== "http:") return null;
  url.protocol = "https:";
  // 308 keeps the method and body, so a POST is repeated as a POST.
  return new Response(null, { status: 308, headers: { location: url.href } });
}
