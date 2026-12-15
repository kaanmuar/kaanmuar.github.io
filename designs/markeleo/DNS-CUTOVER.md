# Markeleo DNS / MX cutover (#5209)

Run after CF/GCP billing is fixed and domains are registered. Domains still **registrable** as of 2026-12-12.

## Buy pack (CF Registrar)

`markeleo.com` · `.net` · `.org` · `.io` · `.app` · `.dev` · `getmarkeleo.com` · `trymarkeleo.com` · `gomarkeleo.com` · `hqmarkeleo.com` (or `markeleohq.com`).

Contacts: Medellín Calle 29 # 29-31, 050016, CO · registrar contact = ops Gmail (not published on face) · privacy redaction · auto-renew on.

```bash
# availability
cf registrar registrations check markeleo.com \
  --body '{"domains":["markeleo.com","getmarkeleo.com","trymarkeleo.com","markeleo.net","markeleo.org","markeleo.io","markeleo.app","markeleo.dev","gomarkeleo.com","hqmarkeleo.com"]}'

# then create each with --contacts-* (see BRIEF) once billing clears
```

GCP Cloud DNS zones already exist empty (`markeleo-com`, …) — either point CF nameservers or delete unused GCP zones after CF owns DNS.

## Apex site

Option A (fast): CF Pages / Workers route `markeleo.com` → same static face (`markeleo.html` as `/`).  
Option B: GitHub Pages custom domain on this repo with `CNAME` `markeleo.com`.

Redirects: `www` → apex; `get.` / `try.` / `go.` / `hq.` → apex or campaign UTMs.

## Mail

1. Create Workspace or CF Email Routing for:
   - `hello@` `sales@` `legal@` `approvals@` `carlos@` `support@`
2. Forward all to operator inbox (Gmail / Group) until team mailboxes exist
3. SPF/DKIM/DMARC aligned to sending path
4. Update Instantly/SendGrid only on secondary domains

## Cutover checklist

- [x] Domains registered + locked
- [x] NS live; SSL green on apex (Pages)
- [x] MX receiving for `@markeleo.com` (Email Routing)
- [x] Face pages: canonical/OG host → `https://markeleo.com/`
- [ ] Social bios website URL → `markeleo.com` + UTMs
- [ ] Remove any holding ImprovMX once MX proven
- [ ] Brand monitoring for typosquats
