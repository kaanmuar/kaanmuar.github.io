# Native demo auth + pay stubs → production (#4496, #4501)

Implementation note for **sim/demo** builds only. Native Report Entry → Arena → Report already ships UI stubs (#4511–#4513); this doc defines how those stubs should behave until **StoreKit / Play Billing** (#4496) and **receipt + Firestore unlock** (#4501) land. **No IAP receipts in demo.**

| Ticket | Role |
|--------|------|
| [#4496](https://github.com/kaanmuar/kaanmuar.github.io/issues/4496) | Native sign-in + store purchase UI (FE) |
| [#4501](https://github.com/kaanmuar/kaanmuar.github.io/issues/4501) | `fulfillPayment`, Apple ASN v2 + Play Developer API, idempotent unlock rows |
| Web source of truth | `js/qa-review.js`, `js/qa-review-unlock-gate.js`, `POST …/review/open` |

Canonical types: [`contracts/ReviewSession.kt`](../contracts/ReviewSession.kt) (Android); mirror in Swift when wiring #4496.

---

## Session shape (parity with web `current` + `ReviewAuth.proof()`)

Persisted per install (Keychain / EncryptedSharedPreferences), refreshed after preview, standing, and open:

| Field | Web | Native demo | Production |
|-------|-----|-------------|------------|
| `deviceId` | `localStorage` hex | `ReviewApi` stable random hex | Same |
| `reportId` | After preview/run | From `preview()` / arena `finish` | Same |
| `host` | Report payload | From preview/open | Same |
| `email` | `sessionStorage` `qa-review-unlock-email` | Unlock sheet stub field | Optional; sent with checkout |
| `sessionToken` | `ReviewAuth.proof()` cookie/header | **Absent** in demo | Firebase session → `QA_LAB_SESSION` on API calls |
| `paid` | `current.paid` | Local stub after “Pay $5” | `openReport` + post-#4501 fulfill |
| `free` / `sample` | Quota / marketing | `standing().free` when online | Same |
| `locked` | Frosted preview | Default `true` until stub unlock | `openReport.locked` |
| `addons` | `fixlist`, `report`, `cases`, … | Demo: `[]` → stub `["fixlist"]` | Firestore + `addons` on report |
| `softLeft` / `softCap` | Entry “Run · N left” | From `preview` / `standing` when not mocked | Same |

`ReviewDraft` today only carries URL; extend navigation state with `reportId` + `ReviewSessionSnapshot` before live Report binding.

---

## Unlock $5 stub (fix list / “this report unlock”)

Web product: **$5 fix list** (`purpose=fixlist`) — scores, every finding, top ten fixes, PDF; **test cases stay frosted** until full report unlock (#4422 / guide copy).

**Demo behavior (M1 sim, store-safe):**

1. Unlock sheet primary CTA must **not** claim a real App Store transaction. Label may say “Pay $5 · Apple Pay” for **visual** parity only; implementer sets `DemoAuthPayMode.stub` vs `.storeKit` via build flag.
2. On success in **stub** mode: call `DemoAuthPayStub.simulateFixlistUnlock(session)` → set `paid=true`, `locked=false`, `addons=["fixlist"]`, persist locally; re-render Report (unfrost findings, keep **Cases** section locked per web).
3. **Do not** POST fake receipts. **Do not** call `fulfillPayment` until #4501 exists.

**Production path (#4496 + #4501):**

```text
User taps Pay → StoreKit 2 / Play Billing (SKU: fixlist per report)
  → purchase token
  → POST backend (validate + fulfillPayment, purpose fixlist, reportId)
  → Firestore unlock row + email session map
  → native refresh POST /review/open with session proof
  → UI matches web after PayPal/Stripe/Mercado Pago on web
```

Alternate M1 handoff (ADR 4506): **Custom Tab / SFSafariViewController** to `pay.html?purpose=fixlist&reportId=…&deviceId=…` when store billing is off — return via deep link; still no stub receipt.

---

## Frost rules (must match web spearhead)

1. **Always clear:** overall score hero, six area score chips, **prime suspect / top finding** (see Report copy: “scores are not invented”).
2. **Frosted when `locked && !paid`:** StatusCard bodies beyond the teaser lines, rival/compare blocks, deep security add-ons, full case steps (web: `rivals-locked`, locked insights).
3. **After fixlist ($5):** findings and fix-first lists readable; **Cases to run** remains locked until full `report` unlock (stub: `lockCount` on cases card unchanged; prod: `addons` lacks `cases`).
4. **Gated chrome** (mirror `qa-review-unlock-gate.js`): Print, Share, Export open unlock sheet when unpaid — already wired in native Report sticky bar.
5. **Expand/collapse** on frosted sections shows **blur/teaser only**, not fabricated detail text (native stub data is labeled mock in previews).

---

## What is already in the tree

| Piece | Location |
|-------|----------|
| HTTP preview / standing / open | `ios/…/ReviewApi.swift`, `android/…/ReviewApi.kt` |
| Report UI + unlock sheet | `ReportView.swift`, `ReportScreen.kt` (stub content) |
| Arena demo finish | `web/js/native-bridge.js` (`demoLines`) |
| Entry soft gate UI | `EntryView.swift`, `EntryScreen.kt` |

Glue: extend `ReviewDraft` / nav args with `reportId` + session snapshot; wire Report to `openReport` instead of static `StatusCardModel` arrays — **out of scope for this doc-only ticket**.

---

## Gaps blocking full sim demo vs web

| Gap | Web | Native today |
|-----|-----|----------------|
| Live report payload | `review/open` drives DOM | Static mock cards |
| Preview → Report id | `report.id` threaded | `ReviewDraft` has no `reportId` |
| `useMock` / offline | Prod Cloud Functions | iOS `ReviewApi.useMock = true`; arena demo lines |
| Auth / account | Firebase sign-in | None |
| Pay fulfillment | Stripe/PayPal/Mercado Pago + unlock rows | Sheet dismisses only |
| Store IAP | N/A on web | Not implemented (#4496) |
| Receipt API | N/A | Not implemented (#4501) |
| Soft quota UI | `softLeft` on Run button | Not shown on Entry |
| Turnstile / bot gate | Preview POST | Empty token only |
| Web checkout handoff | `pay.html` | No Custom Tab / Safari VC |
| Email unlock link | Working checkout | Decorative field |
| Real arena progress | NDJSON `review/run` | Packaged arena + synthetic bridge |
| Locale shells | `qa-review-*.html` | EN-only |
| Analytics | `SiteAnalytics` | None |

Shippable **sim demo**: stub unlock toggles frost state on **API-backed** report JSON with clear “demo” branding — still blocked on wiring `reportId` + `openReport` into Report views.

---

## Related

- [ADR 4506 — Compose + SwiftUI](../../../docs/adr/4506-url-review-native-compose-swiftui.md) (M1 pay deferral)
- Parent [#4505](https://github.com/kaanmuar/kaanmuar.github.io/issues/4505) native wave