# Markeleo 7-agent gate (#5209)

**Rule:** every wave needs unanimous **AGREE** (or AGREE-with-named-fix) before the next wave starts. Disagreements → patch → re-vote. Learn after each wave and fold lessons into BRIEF.

## Roles

| # | Role | Job |
|---|------|-----|
| 1 | **Mentor** | Sequencing, risk order, what NOT to do yet (Gemini + human) |
| 2 | **Strategist** | Commercial / brand positioning; ICP fit |
| 3 | **Designer** | Visual fidelity to locked canon (checkbox, tokens, no AI chrome) |
| 4 | **Creator** | Copy + page structure EN/ES/PT |
| 5 | **Evaluator** | Smoke, a11y, mobile, links, mailto |
| 6 | **Auditor** | DNS, MX, TLS, SPF/DMARC, secrets, typosquat |
| 7 | **Operator** | CF register/DNS/Email Routing/Pages deploy execution |

## Wave status

| Wave | Scope | Gate |
|------|-------|------|
| 0 | Face landings, legal, social kit | PASSED (prior) |
| 1 | How/pricing EN·ES·PT, desk magic-link | PASSED (prior) |
| 2 | Apex + MX + Email Routing + host face at `/` | **PASSED (DONE)** |
| 3 | PR + outbound posture + social + live audit | **IN VOTE → EXECUTE** |
| 4 | Deploy to main / production live audit | pending |

## Wave 2 proposed plan (Mentor seed)

1. Verify Email Routing destination (Gmail)  
2. Enable Email Routing on `markeleo.com`; rules for hello/sales/legal/approvals/carlos/support → Gmail  
3. Publish Markeleo static face to **Cloudflare Pages** project `markeleo` with custom domain `markeleo.com` (+ www redirect)  
4. Park siblings: 301 → `https://markeleo.com/` (get/try/go/hq + alt TLDs)  
5. Flip face canonical/OG to `https://markeleo.com/` in worktree  
6. External smoke: HTTPS 200 + mail from non-Gmail sender  
7. Re-vote Gate for Wave 3

**Votes:** recorded in `designs/markeleo/GATE-LOG.md`.
