# PulsoLoto — security headers (static host)

Guidance for Cloudflare Pages, Workers, or nginx in front of `web/`. Adjust hostnames before production.

## Recommended response headers

| Header | Value (starter) | Notes |
|--------|-----------------|-------|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload` | HTTPS only |
| `X-Content-Type-Options` | `nosniff` | |
| `X-Frame-Options` | `DENY` | Or omit if using CSP `frame-ancestors` only |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | App uses TZ stub, not device geo API |
| `Content-Security-Policy` | see below | Tighten per integration |

## Content-Security-Policy (static shell)

Default static build has **no** inline scripts except the small date stamp and SW register block in `index.html`. Prefer nonces or moving inline snippets to `app.js` before enforcing strict CSP in prod.

```
default-src 'self';
base-uri 'self';
object-src 'none';
frame-ancestors 'none';
form-action 'self';
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self';
connect-src 'self' https://*.sentry.io https://ntfy.sh http://127.0.0.1:8825;
manifest-src 'self';
worker-src 'self';
```

- **`frame-ancestors 'none'`** — embed only via Capacitor WebView, not third-party iframes.
- **`connect-src`** — add production Wompi (`https://production.wompi.co`, `https://sandbox.wompi.co`) when live; local journey W9 uses **`http://127.0.0.1:8825`** (`cloud/wompi-stub-server.js`). Keep Sentry DSN host and `ntfy.sh` for ops hooks.
- **Capacitor** — `capacitor://` / `ionic://` schemes are handled by the native WebView; CSP applies to remote origin if you load from CDN — prefer bundled `webDir`.

## Admin (`admin/`)

Serve `admin/` on a separate path or subdomain with stricter CSP and auth at the edge. Journey W6 uses local static only.

## Review cadence

Re-run CSP against `web/index.html` script list after each wave; add hashes or remove inline scripts before store submission.