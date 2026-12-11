# Design: Blindar — private engine vs public shell (#4903)

| Field | Value |
| --- | --- |
| **Ticket** | [#4903](https://github.com/kaanmuar/kaanmuar.github.io/issues/4903) Blindar / code shield |
| **Status** | **Option C locked** (2026-12-08) — public monorepo; see `docs/blindar-option-c-plus.md` for C+ armor. A/B deferred until Carlos is ready for cutover. |
| **Date** | 2026-12-08 |
| **Live site** | https://carlosandmunoz.com (GitHub Pages from `kaanmuar/kaanmuar.github.io`) |

## Goal

**Stop treating product IP as cloneable via `git clone`.** Marketing and customer-facing pages stay public and fork-friendly; scoring pipelines, admin/Jarvis, MCP, Workers, Firebase functions, and operator scripts move behind a **private** repo (or private default branch) with deploy-only artifacts on Pages.

**Non-goal:** client-side minification/obfuscation as “security.” Browsers must execute logic; obscurity does not protect algorithms, prompts, or business rules. Real protection = **no readable source in the public repo** + **server-side execution** + **auth at APIs**.

## Recommended architecture

Two viable patterns (same end state: public site, private engine):

```mermaid
flowchart LR
  subgraph private["Private monorepo (engine)"]
    E[functions workers scripts android packages MCP js admin qa-review engine]
    CI[CI: test build sign]
  end
  subgraph public["Public Pages repo (shell)"]
    S[HTML CSS static assets built bundles no TS sources]
    P[GitHub Pages]
  end
  CI -->|OIDC deploy artifacts| public
  E --> CI
  S --> P
```

1. **Split repos:** `kaanmuar.github.io` → public **shell** only; new private **`carlosandmunoz-engine`** (name TBD) holds full engine. Shell submodules or npm packages consume **published build outputs** only.
2. **Single private monorepo + OIDC push to public (preferred for migration):** Keep one developer workflow; CI on private repo runs tests, builds minified/bundled customer assets, and uses **GitHub OIDC** to push a **deploy branch** or contents to the public Pages repo (no long-lived PAT in public repo).

Customer HTML may remain on Pages; **engine source** never lands in public git history again (one-time scrub optional follow-up ticket).

## Public vs private (categories)

| Category | Stay **public** (SHELL) | Move **private** (ENGINE) | Never in git (**SECRETS**) |
| --- | --- | --- | --- |
| **Scope** | Brand, marketing, legal, blog-style pages, public images/fonts, locale shells that are mostly markup | `functions/`, `workers/`, `scripts/` (ticket, deploy, review runners), `android/`, `packages/qa-lab-mcp/`, `js/qa-review*`, `js/admin-jarvis*`, Cypress/Appium harness tied to product, internal `docs/` runbooks | API keys, Firebase SA JSON, Stripe/WA secrets, Turnstile secrets, Sentry DSNs with write scope |
| **Examples** | `index.html`, `cyber-attacks.html`, `css/` (marketing), `assets/` (non-sensitive), `CNAME`, `_config.yml`, public README | Review scoring, checkout orchestration, admin Jarvis, MCP server, Cloudflare Worker routers | GitHub Actions / Firebase / CF via **Environments** + OIDC |

**Gray zone (default private until audited):** `data/` snapshots, `assets/live-reports/`, anything embedding scoring weights or crawler heuristics. **Built** customer JS/CSS bundles may ship public **without** source maps or `.ts` originals.

## Migration phases

### Week 1 — Decide, fence, stop the bleed

- Pick option **A/B/C** (below); document owners and repo names.
- Add **gitleaks / secret scanning** on both repos; rotate anything ever committed.
- Mark ENGINE paths **read-only** on public default branch (CODEOWNERS + branch protection); no new feature work in public engine dirs.
- Spike: OIDC workflow from private → public Pages (empty commit or `_site/` subtree).
- Update `scripts/ticket-worktree.sh` docs: engine worktrees point at **private** clone path.

### Month 1 — Cutover

- Create private monorepo; **mirror history** for engine dirs (filter-repo) or fresh import with tagged baseline.
- Port CI: test + Firebase deploy + Worker deploy from **private** only.
- Public repo: delete ENGINE source; add **release manifest** (version pin) + thin loader scripts that call hosted APIs.
- Freeze large open PRs touching engine; rebase onto private or close with handoff notes (#2969).
- Verify Pages, Firebase hosting (if any), and custom domain unchanged for end users.

### Later — Hardening

- Server-only scoring where feasible; rate limits and auth on all product APIs.
- Optional: separate **public** marketing org vs **private** product org on GitHub.
- Archive/scrub historical public commits (legal/effort tradeoff; not required for forward protection).

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **CI split** | Broken deploys, duplicate workflows | One canonical pipeline on private; public workflow = `pages-build-deployment` + artifact receive only |
| **Firebase deploy** | `firebase deploy` tied to public repo paths | Move `.firebaserc` + functions source private; deploy via OIDC service account |
| **GitHub Pages** | Pages source branch rules, Jekyll vs static | Keep `_config.yml` public; engine-built assets committed by bot with `[skip ci]` policy documented |
| **Worktrees** | `.worktrees/` scripts assume single public monorepo | `ticket-worktree.sh` + rules: shell vs engine roots; cross-repo PR linking in ticket body |
| **Open PRs** | Mass conflicts when deleting public engine | Announce cutover date; label PRs `blindar-blocked`; migrate or close in batch |

## Decision options (Carlos)

| | **A — Two repos now** | **B — Private monorepo + OIDC to public Pages** | **C — Defer split; hygiene only** |
| --- | --- | --- | --- |
| **Summary** | Hard split immediately; public shell repo from day one | One private codebase; bot publishes shell artifacts | Keep public monorepo; secrets + legal headers; accept IP in git |
| **IP protection** | Strong | Strong (after cutover) | Weak |
| **Migration cost** | High upfront | Medium (phased) | Low |
| **Dev ergonomics** | Two clones/worktrees | One clone; familiar | Unchanged |
| **Recommend** | If legal/commercial pressure is immediate | **Default recommendation** | Only as week-1 bridge, not end state |

## Success criteria

- `git clone` of public repo yields **no** review algorithm source, admin Jarvis, MCP, or functions.
- Production deploy green from **private** CI; Pages updates without manual copy-paste.
- Carlos can still ship marketing copy from public repo without private access for contractors (optional SHELL-only contributors).

## Follow-ups (separate tickets)

- Implement OIDC deploy workflow and bot account permissions.
- Rewire Cursor rules/preflight paths for dual-repo layout.
- Contractor onboarding doc: SHELL-only vs full engine access.