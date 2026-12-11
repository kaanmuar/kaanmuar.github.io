# Blindar C+ — armor without flipping private

**Audience:** Carlos · **Parent:** [#4903](https://github.com/kaanmuar/kaanmuar.github.io/issues/4903) · **Children:** [#4922](https://github.com/kaanmuar/kaanmuar.github.io/issues/4922) (runtime brain / Firestore), [#4923](https://github.com/kaanmuar/kaanmuar.github.io/issues/4923) (origin-bound APIs + Turnstile)

**Decision (locked):** **Option C** — `kaanmuar/kaanmuar.github.io` stays a **public monorepo**. **C+** is stacked defense: what ships on the wire, what runs server-side, what lawyers cite, what CI refuses, what radar watches GitHub — not “hope nobody notices.” We make the clone **increasingly hollow**; we do not pretend `git clone` is a vault.

## The honest ceiling

| Surface | What an attacker gets |
| --- | --- |
| **`git clone`** | Full tracked tree — markup, `js/`, tests, docs, history. **Always.** |
| **Pages HTTP** | Only `scripts/build-pages.js` allowlist → `_site/` — not `functions/`, `workers/`, `scripts/`, tests, MCP package. |
| **Firebase / Workers** | Nothing without creds + **origin bind**, **Turnstile**, auth. |
| **Cloudflare** | Training crawlers blocked per zone; rude bots can ignore `robots.txt`. |

C+ **raises knockoff cost**; it does **not** encrypt the repo. **Zero** algorithm source in git → Option A/B, different ticket.

## Why Pages already helps

The live site is **not** the repo. `build-pages.js` ships root HTML/manifests/sitemaps/`llms*.txt`, `assets/`, `css/`, minified `js/`, trimmed `media/`, `social/`, `presentation/`. Operator toolchain and Cloud Functions stay out (`tests/unit/build-pages.test.js`). Scrapers of `carlosandmunoz.com` miss engine dirs a clone has. C+ **widens that gap** by moving judgment off static JS.

## The ingenious moves (ranked)

### 1. Hollow core + runtime brain — [#4922](https://github.com/kaanmuar/kaanmuar.github.io/issues/4922)

**Shipped spike:** `functions/url-review-config.js` + live Proxies in `url-review-insights.js` / `url-review-cases.js`. Defaults stay in git for tests; prod can override via Firestore `review_engine/config` or `BLINDAR_BRAIN_JSON`. Next: move AI probes, rescue prompts, Jarvis `VOICE` off-git.

**Ops — seed prod brain (knobs only, not full `aiProbePrompts`):**

```bash
npm run blindar:seed-brain          # merge-write review_engine/config
node scripts/blindar-seed-brain.js --dry-run
```

Uses `firebase-admin` + ADC (`gcloud auth application-default login` or `GOOGLE_APPLICATION_CREDENTIALS`). Project defaults to `carlosm-interactive-cv`.

### 2. Tiny private brain vault (optional strangler)

One **small private** repo for the worst slice (MCP or scoring core); public consumes **semver artifacts** only. Extract when pain justifies — **not** a full private monorepo.

### 3. Canary fingerprints → clone scout

High-precision strings in product code mirrored in `repo-clone-scout.js` `FINGERPRINTS`. Copy-paste forks surface in code search — evidence without GPL trap vendors.

### 4. Origin-bound APIs + Turnstile — [#4923](https://github.com/kaanmuar/kaanmuar.github.io/issues/4923)

Allowed **origins** only; mutations and expensive reads require **Turnstile** + server siteverify. Stolen `js/` is a dead remote without your domain and a human token.

### 5. Legal surface on Pages

**Shipped:** `LICENSE`, `NOTICE`, `AI_TRAINING_POLICY.md` on Pages allowlist + `check-pages.js` must-list.

### 6. CI shield-check

**Shipped:** `scripts/blindar-shield-check.js` + `.github/workflows/blindar-shield-check.yml` — canary `BLINDAR-CANARY-qalab-σ4903-cplus` must stay in NOTICE + brain module.

### 7. Clone scout weekly + Jarvis Learn

`repo-clone-scout.yml` Mondays; ranked hits feed scout-learn (`tool`, `clones`). Human gates commercial mimics on #4903.

### 8. CF Disallow AI Training (ops)

[`blindar-cloudflare-ai-crawl.md`](blindar-cloudflare-ai-crawl.md): **Training → Disallow**, Search/Agent allow, Bot Preference Sync on both zones; keep `/llms.txt`. Orthogonal to git — not a substitute for 1–7.

## What NOT to do

- **Obfuscation as security** — browsers execute it; obscurity ≠ Blindar.
- **Overnight private flip** — nukes forks, Pages, contractors, open PRs.
- **Delete `/llms.txt`** to stop training — use CF **Training: Disallow**.
- **`robots.txt` for git** — HTTP only, not `git clone`.
- **Secrets in “hollow” loaders** — hollow = logic/weights, not keys.

## Checklists

**This week**

- [x] Frame **C+** on #4903; land legal trio; Pages allowlist ships LICENSE/NOTICE/AI_TRAINING_POLICY.
- [x] Clone scout `--dry-run` + weekly `--alert` ([#4957](https://github.com/kaanmuar/kaanmuar.github.io/issues/4957)); canary fingerprint live.
- [x] CF `ai_training=disallow` + robots Content-Signal (ops).
- [x] Spike #4922: brain config + probe prompts + rescue intro; #4923: origins + Turnstile client/server live.

**This month**

- [x] shield-check workflow on PRs; #4922 prompt packs on brain (Firestore override ready).
- [x] #4923 client mint ([#4928](https://github.com/kaanmuar/kaanmuar.github.io/issues/4928)) + `BLINDAR_REVIEW_TURNSTILE=1` deployed.
- [x] #4955 review-start IP rate limit (Functions-side, 10/min + 60/hr) — [#4965](https://github.com/kaanmuar/kaanmuar.github.io/pull/4965) deployed.
- [ ] First human-reviewed scout report; scout-learn reviewed in Jarvis.
- [x] Ops: `npm run blindar:seed-brain` → live `review_engine/config` (re-run after knob changes).
- [ ] Counsel wants no source in git → schedule Option B; don’t pretend C+ is B. (#4908 stays Design.)

## Success (C+)

Clone + curl static site **≠** runnable brain. CI screams if shield erodes. Scout + Learn ≥1 actionable signal/month. Legal + CF visible on live URLs. One public monorepo, no heroic migration.

## Arsenal note — TrapR (#4909)

MIT confirmed (Jayakrishna Ichapurapu 2026), stars≈0. Use as **EXTERNAL CLI/MCP only** outside the product tree — never bundle into Firebase/Pages. **CodeScuttle** remains GPL skip. Our **clean-room canary** (`blindar-shield-check`) + **repo-clone-scout** stay primary.

**Verdict:** Pilot (Carlos personal/ops), **not Adopted** for customer code.

*Thick hollow core later → revisit A/B. Until then, C+ is the clever fight.*