# Print page buttons dead in production

`apps/web/vercel.json` set a strict `Content-Security-Policy` (`script-src 'self'`, `frame-ancestors 'none'`,
`X-Frame-Options: DENY`) on `/(.*)`, which includes `/api/*`. Vercel proxies `/api` to Render, and its header replaced
the API's own: the print pages' nonce-based inline script was blocked, so הדפס, חזרה and הורד / שתף PDF did nothing in
production (checked: `curl -I https://logistics-gdud.vercel.app/api/...` returns Vercel's policy). Locally the API
answers directly, which is why it worked on a dev server.

- The web-app headers now match everything except `/api/` (`/((?!api/).*)`); the API sets its own through helmet.
- helmet's `frameguard` and `frame-ancestors` go from none/DENY to same-origin, so the in-app PDF viewer (an iframe of
  `/api/...` inside the web origin) can load. The print pages already allowed `'self'`.
