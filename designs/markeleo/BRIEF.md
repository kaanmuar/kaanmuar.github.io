# Markeleo — brand lock (#5209)

**Name:** Markeleo  
**Product:** Commercial marketing operator (social, outreach, local/Maps, clips) with human approve gate.  
**ICP:** Local SMBs + small agencies (EN / ES / PT).  
**Positioning:** Managed-service commercial face first.

## CANON VISUALS — no adaptations

| Asset | Path |
|-------|------|
| Logo (checkbox stamp + teal bars on both *e*s) | `designs/markeleo/canon/logo-original.png` |
| Hero landing (dark cinematic + Approve queue phone) | `designs/markeleo/canon/hero-original.png` |

Also mirrored: `tmp/markeleo-brand/logo-original.png`, `hero-original.png`.

**Rule:** Build from these originals only. Do not redraw, recolor, restyle, or “improve.”

**Chrome mark (Carlos Dec 12):** **Checkbox wins** everywhere (hero layout kept; folded-M in hero PNG is layout reference only — site chrome/app/favicon use `logo-original.png`).

**Tokens (Designer):** Logo paper `#F4F2EE`, wordmark `#1F262B`, check teal `#3D7D7F`. Hero overlay `#0A1116`, accent `#5EB19F`, pill CTAs, confidence green `#10B981` / amber `#FBBF24`. Raster: logo lockup, hero photo, phone UI. Code: grid, type, pills, line icons only.

## Slogan (AI not the center) — locked pending Carlos OK

**H1 (Carlos lock):** Keep the keys. Run the market.  
**Long-form sub (no user-gate / waiting language):** Plug top-tier commercial marketing leadership and an elite outreach stack into your business to fill every growth gap—you keep ownership of brand, data, and market command while Markeleo executes the campaigns that capture revenue.  
**Evaluator alt (unused for hero):** One queue. Every channel. Your call.

**Bottom props (Creator — no AI lead):**  
- Brain: Commercial judgment on tap—positioning, offers, and playbooks shaped for your buyers.  
- Map: Full-funnel visibility across channels so every touch ties to pipeline you can defend.  
- Mail: Outreach that ships on schedule—approved, on-brand, and measured.

## Domains

**Not free.** Cloudflare check (Dec 12): `.com` ~$11.17, `.net` ~$11.86, `.org` ~$8.50, `.app`/`.dev` ~$8.20, `.io` ~$32 (renew ~$50). Pack of 10 ≈ **~$125 first year**.

**Attempted registration (blocked on billing):**
- **GCP Cloud Domains:** `FAILED_PRECONDITION: Billing Account must be in good standing` (Squarespace reseller). Existing: `carlosandmunoz.com` only.
- **Cloudflare Registrar** (same as `qalabreview.com` / `get` / `try`): contacts OK → **`billing_auth_failed`: Failed to charge your payment method**.

Cloud DNS zones already created in GCP project (empty, waiting on register): `markeleo-com`, `markeleo-net`, … `markeleohq-com`.

**Carlos fix:** update payment in [CF Domains](https://dash.cloudflare.com/87f5134bc5f1df712e4e3de0880e37c0/domains/registrations) and/or GCP billing, then say **retry register** — will buy:  
`markeleo.com` `.net` `.org` `.io` `.app` `.dev` + `get`/`try`/`go`/`hq` `.com`.

**Still registrable (CF check 2026-12-12):** all of the above. Sample first-year USD: `.com` 11.17 · `.net` 11.86 · `.org` 8.50 · `.io` 32 · `.app`/`.dev` 8.20.

## Gate status

- Mark: **checkbox wins** (resolved)  
- H1 + long-form: **locked** (resolved)  
- Domain: **registered on Cloudflare (2026-12-15)** — markeleo.com + get/try/go/hq + .net/.org/.app/.dev/.io  
- Face preview **in worktree:** EN / ES / PT landings, `markeleo-how.html`, `markeleo-pricing.html`, `markeleo-queue.html`, privacy/terms + OG, assets, checklists  
- Social crop kit: `assets/markeleo/social/*` + `SOCIAL-ASSETS.md`  
- Public mail **on face:** `hello@` / `sales@` / `legal@markeleo.com` only (never `@carlosandmunoz.com` on CTAs)  
- Holding forward (ops): ImprovMX on `carlosandmunoz.com` until MX — see `EMAIL-ALIASES.md` / `DNS-CUTOVER.md`  
- Domain pack **live on CF Registrar** (Visa charged)
- Apex **https://markeleo.com/** on CF Pages; MX Email Routing → Gmail  
- Handle tip: prefer `getmarkeleo` if `markeleo` taken on X/YT; Bluesky `markeleo` looks free  
- **Placement note:** `logo-on-dark.png` + blurred landscape bg + phone crop from canon (not a mark redesign)

## Waves

- **Wave 0 (face):** landings EN/ES/PT, desk stub, legal, social kit — largely done  
- **Wave 1:** how/pricing EN·ES·PT, DNS cutover runbook, desk magic-link fidelity — done in worktree  
- **Wave 2:** apex https://markeleo.com/ LIVE + Email Routing + sibling 301s + DMARC — executed 2026-12-15
- **Wave 3 (next):** outbound send-as @markeleo.com, social handle claims, PR to main / GH Pages mirror, Buffer ticket

## Commercial skeleton

Domicile: Calle 29 # 29-31, Medellín, Colombia (050016).

| Alias | Use |
|-------|-----|
| hello@markeleo.com | Public |
| carlos@markeleo.com | Founder |
| approvals@markeleo.com | Client digests |
| sales@markeleo.com | Outbound |
| legal@markeleo.com | Privacy/DPA |

## Ticket / worktree

- Issue: #5209  
- Branch: `fix/5209-markeleo-face`
