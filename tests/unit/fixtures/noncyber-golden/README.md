# Non-cyber golden fixture harness (#4974 / epic #4904)

Regression cases live beside unit tests under `tests/unit/fixtures/`. Each lane gets JSON inputs plus expected `summary` / `findings` slices (keys, verdict, severity) so we can extend coverage without touching the URL Review pipeline.

## Shipped on main

| Lane | Module | Fixtures | Tests |
|------|--------|----------|-------|
| Privacy third-party origins | `functions/url-review-privacy-origins.js` | `privacy-origins/*.json` | `url-review-privacy-origins.test.js` |

## After merge (do not duplicate open PR logic)

| Ticket | PR | Module (branch) | Next fixture folder |
|--------|-----|-----------------|---------------------|
| #4934 hreflang | #4942 `fix/4934-hreflang-i18n` | `url-review-seo` (hreflang helpers) | `seo-hreflang/` |
| #4970 line faces | #4971 `fix/4970-line-kind-parity` | FE `LINE_KIND` / line-face assets | `line-faces/` (snapshot HTML or icon hashes) |
| #4972 geo entity | #4973 `fix/4904-geo-entity-extract` | `url-review-geo-entity` | `geo-entity/` |
| #4966 finding rank | #4967 `fix/4966-finding-rank` | `url-review-finding-rank` | `finding-rank/` (ordering only) |

Add a JSON case file and one table-driven test row per scenario; keep modules imported from `functions/` only after they exist on `main`.