# Agent: Entry Split-Horizon Auditor (#5092)

Role: visual/composition audit — proposed design vs delivery. No “close enough.”

## Source of truth
`tmp/demo-4601/entry-redesign/entry-06-split-horizon.jpg`

## Deliverables to audit
- `apps/url-review-native/ios/URLReview/Views/EntryView.swift`
- `apps/url-review-native/android/.../ui/entry/EntryScreen.kt`
- `tmp/demo-4601/entry-redesign/entry-implemented-mock.html` (+ latest REVIEW still)

## Verdict rules
- **MATCH** — every checklist row Pass; hero art matches proposed (pyramids + shield on horizon)
- **PARTIAL** — tray/copy OK but stage/header chrome wrong
- **MISMATCH** — wrong hero metaphor or missing major chrome

## Checklist (required)
| Element | Pass if |
|---------|---------|
| Brand | QA-lab serif hero + URL REVIEW cyan |
| Your reviews | Top-trailing link present |
| Bench ready | Mint outline pill |
| Arena standby | Label + Pyramids/Shield chips on stage |
| Caption | Drop a URL on the specimen tray |
| Perspective grid | Receding floor to horizon |
| Horizon atmosphere | Dark pyramids + shield glow — **not** cube-tray hero |
| Thumb-zone tray | Bottom dock with all controls |
| SPECIMEN URL | Field with https:// |
| Flaw chips | Four; Speed Trap selected |
| CTA | Run diagnostics gradient |
| Footnote | Soft preview · 1 page… |

## Output
`Verdict: …` · table · gap list · `MATCH_COMPLETE: yes|no`
