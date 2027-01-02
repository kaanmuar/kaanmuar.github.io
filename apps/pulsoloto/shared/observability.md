# PulsoLoto — observability (W7 stubs, W15 client stub)

Production wiring is out of repo; this documents placeholders for Sentry and ntfy alert hooks.

## Sentry (client)

### Dev / CI stub (W15)

`web/js/sentry-stub.js` defines `PulsoSentry` and is loaded **after** `app.js` in `index.html`.

- With **no** `window.__PL_SENTRY_DSN__`: `captureMessage` / `captureException` are no-ops (no throw, no network).
- With DSN set at runtime: stub logs via `console.debug` only until the real SDK replaces it in production builds.

Journey tests: `npm run test:wave15` (port **8831**).

### Production SDK (replace stub)

1. Create a project **pulsoloto-web** (browser) and optional **pulsoloto-capacitor** (same DSN ok).
2. Set env at build time (never commit DSN secrets to git):

   ```
   SENTRY_DSN=https://<key>@o<org>.ingest.sentry.io/<project>
   SENTRY_ENV=production|staging|qa
   ```

   Inject as `window.__PL_SENTRY_DSN__` and `window.__PL_SENTRY_ENV__` in the hosted `index.html` (or build step).

3. Load the browser bundle **instead of** `sentry-stub.js` in production:

   ```html
   <script src="https://browser.sentry-cdn.com/8.x/bundle.tracing.min.js" crossorigin="anonymous"></script>
   <script>
   Sentry.init({
     dsn: window.__PL_SENTRY_DSN__,
     environment: window.__PL_SENTRY_ENV__ || 'production',
     tracesSampleRate: 0.1,
     beforeSend(event) {
       if (event.user) { delete event.user.email; delete event.user.ip_address; }
       return event;
     }
   });
   window.PulsoSentry = {
     captureMessage: (msg, ctx) => Sentry.captureMessage(msg, ctx),
     captureException: (err, ctx) => Sentry.captureException(err, ctx),
   };
   </script>
   ```

4. Tag releases with `co.pulsoloto.app@<semver>` matching `store/` metadata.

5. **Do not** send Ley 1581 PII (email, DOB) in breadcrumbs; scrub `localStorage` keys in `beforeSend`.

## ntfy alert hooks (server / CI)

Complements `shared/ops-ntfy.md` topic **`pulsoloto-ops`**.

| Hook | Trigger | Example |
|------|---------|---------|
| Deploy success | Pages deploy main | `curl -H "Title: PulsoLoto deploy" -d "prod @$(git rev-parse --short HEAD)" https://ntfy.sh/pulsoloto-ops` |
| Error budget | Sentry spike rule | Webhook → ntfy with issue count + link |
| Kill switch | Admin toggles (W6) | In-app audit + manual ntfy until backend exists |
| Rollback | Launch checklist drill | `curl -d "ROLLBACK drill OK" https://ntfy.sh/pulsoloto-ops` |

Journey tests (`npm run test:wave7`) **do not** call Sentry or ntfy.

## Correlation

- User-facing incidence: `PulsoIncidence` / `pl.kill.v1` + banner `#incidence-banner`.
- Ops: same incident id in ntfy title and Sentry fingerprint when backend is added.

## Capacitor

Forward native crashes via `@sentry/capacitor` in a future PR; until then, WebView JS errors use the browser SDK above.