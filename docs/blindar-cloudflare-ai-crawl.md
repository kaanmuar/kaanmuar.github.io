# Ops checklist: Cloudflare AI crawl (#4903)

**Owner:** Carlos · **Ticket:** [#4903](https://github.com/kaanmuar/kaanmuar.github.io/issues/4903) · **Zones:** `carlosandmunoz.com`, `qalabreview.com`

**Intent:** Block AI **training** at the edge and in managed `robots.txt`. Keep **Search** and **Agents** allowed. Do **not** remove or neuter `/llms.txt` (public GEO/docs index by design). CF does **not** replace Blindar (private engine repo).

---

## Per zone (repeat twice)

Open [Cloudflare dashboard](https://dash.cloudflare.com/) → pick zone → **Security** → **Settings**.

- [x] Filter **Bot traffic** → open **AI Crawler and Agent access policies**.
- [x] **Training** → **Disallow** (no-training preference + edge block for training crawlers; mixed-use accountable crawlers stay searchable).
- [x] **Search** → **Allow (do not block)** — keep SEO / index discovery.
- [x] **Agent** → **Allow (do not block)** — keep chat-fetch / personal-agent bots you accept.
- [x] Turn on **Enable Bot Preference Sync** → **Save** (managed directives prepended to your existing `robots.txt`; updates in seconds).

### Verify (same zone)

- [x] `curl -sS https://<zone>/robots.txt` — top of file shows Cloudflare **Content Signals** / managed AI-training disallow lines; your own `Disallow` rules still present below.
- [x] `curl -sS https://<zone>/llms.txt` — still `200`, plain text, unchanged on purpose (signals for answer engines; not a training opt-in).
- [x] Spot-check one marketing URL and one product path (`/qa-review.html` or localized pitch) still `200` for normal browser UA.

| Zone | Training | Search | Agent | Bot Pref Sync | Verified |
| --- | --- | --- | --- | --- | --- |
| carlosandmunoz.com | Disallow | Allow | Allow | On | 2026-12-08 (robots Content-Signal rechecked 2026-12-09) |
| qalabreview.com | Disallow | Allow | Allow | On | 2026-12-08 |

---

## What Cloudflare does **not** protect (GitHub source)

- [x] Acknowledge: **public** `kaanmuar/kaanmuar.github.io` remains `git clone`-able; CF only governs HTTP through the zone.
- [x] Engine IP stays out of public git per [`blindar-private-split.md`](blindar-private-split.md) (private repo / OIDC deploy) — this checklist is a **crawl policy** layer, not a code shield.
- [x] `robots.txt` is voluntary; rude crawlers may ignore it — Disallow + sync adds **edge** enforcement for cooperating training bots only.

---

## Out of scope here

- Do not set **Search** or **Agent** to **Block** unless product explicitly wants less AI discovery.
- Do not delete `/llms.txt` or strip llms.txt sections from sitemap/tests to “harden” training — training control is CF **Training: Disallow**, not removing GEO files.
- Repo split, secret rotation, and gitleaks: see Blindar design doc, not this runbook.

---

## Impact on our processes

- **Disallow AI Training** does **not** break Firebase Functions outbound calls, URL Review crawls of customer sites, Jarvis/scouts fetching third parties, or Google/Bing search indexing — those flows are not training-crawler edge blocks.
- **Search** and **Agent** stayed **Allow** (`ai_search` / `ai_user` = disabled in CF terms means “do not block,” not a deny).
- **`llms.txt` citation by answer bots** remains OK while Agents/Search are allowed; Training Disallow targets training crawlers, not GEO/answer discovery.
- **Bot Preference Sync** prepends training preferences to `robots.txt`; **`is_robots_txt_managed` stayed false** so our path-specific `Disallow` rules remain authoritative below the managed preamble.
- **Applied 2026-12-08** on `carlosandmunoz.com` and `qalabreview.com` per the verify table above.