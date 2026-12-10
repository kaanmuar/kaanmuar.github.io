# Non-cyber golden fixture harness (#4974 / epic #4904)

Regression cases live beside unit tests under `tests/unit/fixtures/`. Each lane gets JSON inputs plus expected `summary` / `findings` slices (keys, verdict, severity) so we can extend coverage without touching the URL Review pipeline.

## Shipped on main

| Lane | Module | Fixtures | Tests |
|------|--------|----------|-------|
| Privacy third-party origins | `functions/url-review-privacy-origins.js` | `privacy-origins/*.json` | `url-review-privacy-origins.test.js` |
| Finding impact rank (ordering only) | `functions/url-review-finding-rank.js` | `finding-rank/*.json` | `url-review-finding-rank.test.js` |
| SEO hreflang / i18n | `functions/url-review-seo.js` (`hreflangFindings`) | `seo-hreflang/*.json` | `url-review-seo.test.js` (golden rows) |
| GEO entity | `functions/url-review-geo-entity.js` | `geo-entity/*.json` | `url-review-geo-entity.test.js` (golden rows) |

## After merge (do not duplicate open PR logic)

| Ticket | PR | Module (branch) | Next fixture folder |
|--------|-----|-----------------|---------------------|
| #4970 line faces | merged #4971 | FE `LINE_KIND` / line-face assets | covered by `check-faces.test.js` |
| #4975 insights wire | #4978 `fix/4975-finding-rank-wire` | `url-review-insights` rank surfacing | do not add here — module wiring only |

Add a JSON case file and one table-driven test row per scenario; keep modules imported from `functions/` only after they exist on `main`.