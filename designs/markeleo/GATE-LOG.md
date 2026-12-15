# Gate log (#5209)

## Wave 2 plan vote — 2026-12-15 — **PASSED (unanimous AGREE / AGREE_WITH_FIX)**

| Role | Vote | Fix folded in |
|------|------|---------------|
| Mentor (Gemini) | AGREE | CF Pages apex; all 6 aliases before MX traps |
| Strategist | AGREE_WITH_FIX | Document outbound send-as (Wave 3); SPF/DKIM/DMARC |
| Designer | AGREE_WITH_FIX | Deploy `markeleo-pages/`; visual smoke vs canon |
| Creator | AGREE_WITH_FIX | ES/PT nav → localized how/pricing; canonical after TLS |
| Evaluator | AGREE_WITH_FIX | Canonical flip only after HTTPS smoke |
| Auditor | AGREE_WITH_FIX | Primary DMARC `p=none`; alt TLDs SPF `-all` + DMARC reject; no MX on alts |
| Operator | AGREE_WITH_FIX | Destination verified first (done); Pages then sibling 301s |

**Execute order:** Email Routing enable + 6 rules → Pages deploy + custom domain → DMARC → sibling redirects → smoke → canonical flip → Wave 3 vote.

## Wave 2 DONE — 2026-12-15 — **PASSED (unanimous AGREE_WITH_FIX)**

**Gate Chair (#5209):** Wave 2 execute scope is closed for gate purposes. Evidence below satisfies apex host, inbound mail path, sibling hardening, and canonical on the deployed face. Named gaps are explicitly deferred to Wave 3 (not blockers for this vote).

### Evidence (execute complete)

| Check | Result |
|-------|--------|
| Apex HTTPS | `https://markeleo.com/` **HTTP 200**; H1 **Keep the keys** |
| Canonical | `https://markeleo.com/` on deployed face |
| Hosting | CF Pages project **`markeleo`**; preview **`markeleo.pages.dev`** |
| Email Routing | Enabled on `markeleo.com` |
| Aliases | `hello` / `sales` / `legal` / `approvals` / `carlos` / `support` → verified Gmail destination |
| MX | `route*.mx.cloudflare.net` |
| Auth (primary) | SPF + DKIM; DMARC **`p=none`** |
| Destination | Gmail **verified** |
| Siblings (`getmarkeleo.com`, etc.) | Proxied **AAAA `100::`**; SPF **`-all`**; DMARC **`p=reject`**; **301** → `https://markeleo.com/` |

### Deferred to Wave 3 (accepted)

- Outbound **send-as `@markeleo.com`** not configured (reply path / Instantly later).
- **`www` SSL** — cleared in Wave 3 prep (cert valid; 301→apex 200).
- **Social handle claims** not executed (see `SOCIAL-CHECKLIST.md`).
- **Face** not merged to **`main`** / **`carlosandmunoz.com`** mirror.
- **External mail smoke** (non-Gmail sender → alias → Gmail) not verified in this gate chat.

### Wave 2 DONE votes

| Role | Vote | Fix / deferral |
|------|------|----------------|
| Mentor (Gemini) | AGREE_WITH_FIX | Wave 3: resolve `www` TLS UI vs apex; send-as after inbound stable |
| Strategist | AGREE_WITH_FIX | Wave 3: document outbound send-as + campaign domains |
| Designer | AGREE_WITH_FIX | Wave 3: merge face to main; visual parity on live mirror |
| Creator | AGREE_WITH_FIX | Wave 3: ship merged face; ES/PT live under apex |
| Evaluator | AGREE_WITH_FIX | Wave 3: non-Gmail inbound smoke; `www` redirect/TLS check |
| Auditor | AGREE_WITH_FIX | Wave 3: send-as alignment; external receive proof; social claims audit |
| Operator | AGREE_WITH_FIX | Wave 3: PR/merge; social execution; optional SendGrid on alts only |

**Chair ruling:** Unanimous **AGREE_WITH_FIX** — Wave 2 gate **DONE**. Wave 3 vote may open on the seed below.

---

## Wave 3 plan vote — 2026-12-15 — **PASSED (unanimous AGREE_WITH_FIX)**

**Scope:** PR face to `main`, outbound send-as posture, inbound receive proof, social claims, live audit. Apex remains CF Pages.

### Execute order (fixes folded)

1. Commit face in `fix/5209-markeleo-face` + open PR to `main` — **no** `markeleo-pages/` / secrets; locked copy zero-diff; live visual audit = merge blocker rubric.
2. Document **`www`+TLS closed** — **DONE** (cert valid; 301→apex 200).
3. Inbound proof: non-Gmail → `hello@markeleo.com` with archived headers (**Wave 3 DONE blocker**).
4. Outbound: `OUTBOUND-SENDAS.md` + prefer one human Send-as when possible; no Instantly on primary; hold DMARC `p=none`. DONE does **not** require Workspace DKIM.
5. **Live audit** before social (Mentor): mobile/a11y/link/mailto + sibling 301s — **prep DONE**.
6. Social claims after audit green; single UTM convention; bios verbatim from checklist.
7. After merge: regenerate/upload `markeleo-pages/` if sources changed; re-smoke apex; Wave 3 DONE re-vote → Wave 4.

### Evidence (prep)

| Check | Result |
|-------|--------|
| www TLS | CN=`www.markeleo.com` valid through 2027-02-13 |
| www follow | 301 → apex **200** + HSTS |
| Sibling 301s | All 9 hosts → `https://markeleo.com/` |
| Playwright smoke | `/`, ES, how, pricing, queue — H1 OK, canon on markeleo.com, 0 broken imgs |
| `@carlosandmunoz` on face | 0 hits on sampled pages |

### Votes

| Role | Vote | Fix folded |
|------|------|------------|
| Mentor (Gemini) | AGREE_WITH_FIX | Audit before social; www→200 |
| Strategist | AGREE_WITH_FIX | Inbound before social; UTM canon locked; Send-as **or** interim reply policy for DONE |
| Designer | AGREE_WITH_FIX | Visual audit merge blocker; re-smoke apex after merge |
| Creator | AGREE_WITH_FIX | Locked copy zero-diff; re-upload Pages after merge |
| Evaluator | AGREE_WITH_FIX | SMOKE_MUST gate; apex TLS/HSTS; mailto obfuscation accepted |
| Auditor | AGREE_WITH_FIX | No bundle/secrets in PR; inbound header proof; stay `p=none` |
| Operator | AGREE_WITH_FIX | DONE on inbound smoke not Workspace; Pages re-upload after merge |

**Chair ruling:** Unanimous — **EXECUTE Wave 3**.

### Execute progress (Operator EXEC_ORDER)

| Step | Status |
|------|--------|
| 1–2 Commit + PR hygiene | **DONE** — PR [#5325](https://github.com/kaanmuar/kaanmuar.github.io/pull/5325); `markeleo-pages/` ignored; no secrets in diff |
| 3 Merge when green | pending Carlos + CI |
| 4 Post-merge Pages re-upload | pending merge (apex ≠ main alone) |
| 5 www TLS | **DONE** (301→apex, cert valid) |
| 6 Inbound non-Gmail smoke | **DONE blocker** — pending human (≥2 providers) |
| 7 Outbound docs / `p=none` | **DONE** docs; Workspace/Send-as optional |
| 8 Social claims | pending human (after audit) |
| 9 Live audit | prep DONE; post-merge re-smoke + a11y/320px open |
| 10 Optional GH mirror | after merge only |
| 11 Wave 3 DONE re-vote → Wave 4 | after inbound + merge |

---

## Wave 3 closure execute — 2026-12-15 — **PASSED (unanimous AGREE / AGREE_WITH_FIX)**

**Motion:** Merge [#5325](https://github.com/kaanmuar/kaanmuar.github.io/pull/5325) → lean `scripts/build-markeleo-pages.sh` redeploy → document inbound pending — **without** opening Wave 3 DONE.

| Role | Vote | Fix folded in |
|------|------|----------------|
| Mentor (Gemini) | AGREE_WITH_FIX | Do **not** label Wave 3 DONE; ≥2 non-Gmail inbound remains DONE-only blocker (`INTERIM-COMMS-POLICY.md`) |
| Strategist | AGREE_WITH_FIX | Merge `main` = execute scope; outbound send-as + paid social interim until DONE re-vote |
| Designer | AGREE_WITH_FIX | Lean upload only; post-deploy apex smoke incl. **320px** CSS |
| Creator | AGREE_WITH_FIX | Locked face sources; zero copy drift in lean bundle |
| Evaluator | AGREE_WITH_FIX | `url-review-unit` green pre-merge; post-deploy apex re-smoke before DONE vote |
| Auditor | AGREE_WITH_FIX | Replace ~9k-file Pages bloat via lean script; DMARC **`p=none`** unchanged |
| Operator | AGREE_WITH_FIX | `build-markeleo-pages.sh` → CF Pages prod **34 files ~3.5M**; inbound probes **pending** |

**Chair ruling:** **EXECUTE** closure (merge + lean redeploy). **Wave 3 DONE gate closed** until merge + ≥2 archived non-Gmail inbound + unanimous DONE re-vote.

### Prod evidence (Operator)

| Check | Result |
|-------|--------|
| Lean bundle | `scripts/build-markeleo-pages.sh` — 34 files, ~3.5M |
| Pages production deploy | `d6a5fe63` / `production.markeleo.pages.dev` |
| Apex CSS 320px | `mk-nav-actions .mk-btn { display: none }` @ max-width 480px live |
| Mentor Wave 3 DONE | **DISAGREE** — merge + inbound + re-vote required |
