# Outbound @markeleo.com (Wave 3)

Inbound is live via Cloudflare Email Routing → verified Gmail destination.

Outbound is **not** Email Routing (receive-only; no SMTP). Choose one path below before tightening primary DMARC past `p=none`.

## Recommended path (fast ops)

### A. Gmail “Send mail as” (interim)

1. Gmail → Settings → Accounts → **Add another email address**.
2. Name: `Markeleo` · Address: `hello@markeleo.com` (repeat for `sales` / `legal` if needed).
3. SMTP: consumer Gmail SMTP will show **via gmail.com** and will **not** pass strict DMARC alignment — OK only while primary DMARC stays **`p=none`**.
4. Prefer verification via confirmation code to `hello@markeleo.com` (lands in Gmail via Routing).

**Limit:** fine for 1:1 founder replies. Not for cold outreach or volume.

### B. Google Workspace on `markeleo.com` (production)

1. Create Workspace / users `hello`, `sales`, `legal` (and optionally `approvals`, `support`, `carlos`).
2. Keep CF DNS; add Workspace MX **only when cutting over** (or dual carefully — do not break Email Routing mid-flight without a plan).
3. Enable Workspace DKIM for `markeleo.com`; wait for DNS propagate.
4. Then raise DMARC: `p=none` → `p=quarantine` → `p=reject` with monitoring on `rua=mailto:legal@markeleo.com`.

## Do not

- Point Instantly / SendGrid / Mailgun at **primary** `markeleo.com` until DKIM + warm-up exist and DMARC is intentional.
- Use secondary hosts (`getmarkeleo.com`, `trymarkeleo.com`) for cold outreach if needed — they already have SPF `-all` / DMARC reject and must get **sending** SPF/DKIM of their own before volume.

## Inbound smoke (required Wave 3 DONE — Evaluator)

Send from **≥2 non-Gmail** providers (e.g. Microsoft 365 + Yahoo/Proton/iCloud) to `hello@markeleo.com` and confirm:

- [ ] Message arrives in the verified Gmail destination **inbox** (not spam-only)
- [ ] Subject/body intact
- [ ] Archive headers (SPF/DKIM notes); forwarded SPF can look odd — expected with Routing

## Interim reply policy (Wave 3 DONE if Send-as not yet live)

Until Gmail Send-as or Workspace is verified for `hello@markeleo.com` / `sales@markeleo.com`:

1. Prospects mail **`@markeleo.com`** (face CTAs). Inbound Routing delivers to the verified destination.
2. Replies may go from the destination mailbox **for ops only** — do **not** put a personal Gmail address on the public face, contracts, or social bios.
3. Signature on interim replies: **Markeleo** · `https://markeleo.com/` · prefer “Reply to this thread” (keeps `@markeleo.com` in the To: line for the prospect).
4. Wave 3 DONE accepts either: **(A)** one verified Send-as for `hello@` or `sales@`, **or (B)** this interim policy logged in `GATE-LOG.md`. Operator rule still stands: DONE does **not** require Workspace DKIM.

## Status

| Item | State |
|------|--------|
| Inbound Routing | Live |
| Outbound send-as | **Not configured** — human Gmail/Workspace step |
| Interim reply policy | Documented (use until Send-as verified) |
| Primary DMARC | `p=none` (hold until outbound aligned) |
