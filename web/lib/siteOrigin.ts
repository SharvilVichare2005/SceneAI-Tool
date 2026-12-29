// Behind a reverse proxy, request.url can contain the internal bind address.
// Only trust the configured origin, never a client-supplied forwarded host.
export function siteOrigin(request: Request) {
  const configured = process.env.SCENE_PUBLIC_ORIGIN;
  const domain = process.env.RAILWAY_PUBLIC_DOMAIN;
  return new URL(configured || (domain ? `https://${domain}` : request.url))
    .origin;
}
