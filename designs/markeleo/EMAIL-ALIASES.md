# Markeleo email aliases (#5209)

**Public face uses `@markeleo.com` only** — never `@carlosandmunoz.com` on landings, legal, social sign-up, or CTAs.

## MX status (2026-12-15)

**Live:** Cloudflare **Email Routing** on `markeleo.com`. MX points to Cloudflare; rules forward inbound to **verified Gmail destination**.

Receiving paths below are active for inbound. Outbound send-as is **not** Email Routing — see `OUTBOUND-SENDAS.md` (Wave 3).

## Addresses

| Address | Role |
|---------|------|
| hello@markeleo.com | Public inbox / CTAs |
| sales@markeleo.com | Pilots / commercial |
| approvals@markeleo.com | Client digests |
| carlos@markeleo.com | Founder |
| legal@markeleo.com | Privacy / DPA |
| support@markeleo.com | Optional Wave 1 |

## Holding forward (ops only — not shown on site)

Historical: ImprovMX on `carlosandmunoz.com` (`markeleo@` / `markeleo-sales@` / `markeleo-legal@` → Gmail) while MX was pending. **Remove once inbound smoke on `@markeleo.com` is proven.** Site mailto always targets the table above.

## DNS (current)

1. Zone on Cloudflare Registrar / DNS ✓
2. MX via **Email Routing** ✓ · SPF/DKIM/DMARC for receive path ✓ (primary DMARC `p=none` until outbound aligned)
3. Destination verified in Email Routing ✓
4. Instantly / SendGrid sending domains = secondary hosts only (never burn primary)

## Landing CTAs

`mailto:hello@markeleo.com` · `mailto:sales@markeleo.com` · `mailto:legal@markeleo.com`