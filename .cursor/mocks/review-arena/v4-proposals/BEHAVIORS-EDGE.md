# In-detail motions + unhappy / unexpected paths (#4839)

Companion to `PROCESS-MAP.md`. Happy-path stamps are the minority. Arenas must choreograph **silence, bursts, partial success, soft preview, stop, retries, and multi-station risk** without inventing progress.

Honesty rule (all skins): ambient motion may loop; **state changes only on FACTS** (or on real wall-clock derived from last-fact timestamp for slow/timeout chrome).

---

## 1. Motion vocabulary (reusable beats)

| Beat | Duration feel | Trigger | What it is |
|---|---|---|---|
| **Arm** | ~120ms | stage → `wip` | Object wakes (rim, pin, facet, pane rise, crystal nucleate) |
| **Sustain** | loops while `wip` | no new fact | Breathing / scanline / spline shimmer / frost pulse — never advances % |
| **Tick** | ~80–150ms | sub-fact / numbered log | Micro confirm (pin, counter +1, face grow, etch glyph) |
| **Hitstop** | 40–60ms | `fail` or hard `risk` | Freeze + accent flash (≤3 flashes/s) |
| **Settle** | ~200–300ms | `done` | Stamp / node lock / facet clear / pane seat |
| **Bypass** | ~150ms | `skip` | Hollow / dashed / sealed-without-open |
| **Sever** | ~200ms | `fail` on a link | Thread/spline/facet isolation |
| **Hold** | until next fact | `slow` / waiting lines | “AWAITING” + elapsed since last fact |
| **Re-arm** | ~180ms | `retry` | Attempt N badge; rewind to sustain |
| **Freeze** | until leave | `stop` | Desaturate; freeze transforms; keep last labels readable |
| **Burst-combo** | ≤600ms total | many facts in &lt;300ms | Compress ticks into “×N”; show `LIVE +0.Xs` lag badge |
| **Enrage** | on enter | elapsed since stage-`wip` &gt; p90 (computed) | Stronger sustain pulse; still not a progress bar |
| **Frost rest** | soft preview | soft-preview fact | Unrun stages freeze under translucent frost overlay |

Detail sheet always available: last line, elapsed, attempt count, sub-checks, FIXES on fail.

---

## 2. Global unexpected situations (all six skins)

### Soft preview (`Soft preview: this run analyzes only the pasted URL…`)
- **Intake** runs normally through `open`.
- After first page: remaining Discover→Verdict objects enter **Frost rest** (visible but inert).
- Unlock later → frost lifts stage-by-stage only when full-crawl facts arrive (`Full crawl queued after soft unlock` if present).
- Situation Room: acrylic lid over trust/verdict trays. SIGINT: greyed right columns. Caseboard: cards face-down. Prism: facets stay frosted. Monolith: upper panes compressed. Lattice: empty sites iced.

### Competitor / passive (`This is a competitor run…`)
- Browser / cases chat actions **skip** interactive probes (no field typing, no chat).
- Show badge **PASSIVE** on browser + cases; axe/a11y may still run on HTML.
- Never animate “typing” or “chat bubbles.”

### Rescue mode (`This rescue reads/checks the site…`)
- Browser node shows **RESCUE** ribbon; sustain uses alternate calm pulse (not combat).
- Failures still sever/fracture normally.

### User stop (`Stop requested` / `Stopped before…` / `Stopped. The report keeps…`)
1. Immediate **Freeze** on every skin.  
2. Active `wip` objects get **STOP** stencil.  
3. Already `done` stay confirmed.  
4. Never-started stay idle (not skip).  
5. If `The stop was refused` → brief risk flash on chrome, resume sustain (stop anomaly pose).

### Time budget (`The time budget ended`)
- `pages` (and any still-`wip` discover) → fail+timeout choreography.  
- Background trust may still settle if facts arrive after — late ticks allowed with **LATE** badge (honest: fact arrived after budget line).

### Waiting / silence (no new lines)
- After 3s with a `wip` stage: **Hold** + elapsed.  
- After p90: **Enrage** sustain (stronger pulse / brighter rim) — still no fake fill.  
- Lines like `Waiting for the headless browser` / `Waiting for PageSpeed Insights` / `Waiting for the background checks` set `slow` on those stages.

### Retry (`retry` / `Re-queue` / `Attempt N`)
- **Re-arm**: attempt chip `ATTEMPT 2`; undo settle if we had prematurely risked; return to sustain.  
- Caseboard: second pin stacked. Lattice: crystal re-grows from stump. Prism: facet re-frosts then glows.

### Burst of parallel background facts
Trust cluster often completes in a flurry (webrisk + blocklist + lookalike + mail).  
→ **Burst-combo**: one camera nudge, stacked ticks, single hitstop if any fail in the burst.

### Partial report still useful
Examples: browser fail but HTML cases proceed; score write fail but cases OK.  
→ Dual state: failed object stays failed; downstream that gets `done` still settles. Banner: **PARTIAL**.

### Soft vs hard risk
- **Hard fail:** cert refusal on dns+browser, page could-not, PSI did not answer (stage fail).  
- **Soft risk (run continues):** Safe Browsing *flag*, plain http could-not, AI did not cite, IndexNow failed, stop refused.  
Skins: soft = amber inclusion/tab; hard = crimson sever/extract/fracture.

---

## 3. Per-stage unhappy catalog (what the UI must show)

### Intake
| Situation | Real signal | Motions |
|---|---|---|
| Invalid / blocked fields | fields fail-shaped lines | Arm then immediate fail drawer; no open |
| Not public https | https risk/fail | Lock refuses to close / spline won’t latch |
| Plain http probe fails | `Plain http could not` → https **risk** | Amber, not full stop |
| Cert invalid but plain 200 | Chrome cert line → dns+browser **fail** | Dual-station fail; note “plain 200” in detail |
| DNS records unreadable | `The DNS records could not…` | dns fail |
| First page stop mid-open | `Stopped before the first page finished` | open + stop freeze |
| Truncated start page | still arriving after N s | open **risk** + slow |
| Bot / slow open | bot protection / plain request refused / longer | browser/open slow Hold |

### Discover
| Situation | Signal | Motions |
|---|---|---|
| robots unreadable | robots risk | Folio cracks amber; crawl may still arm |
| Path disallowed | `Skipping /… robots.txt` | That page object **skip**; parent crawl stays wip/done |
| Staging skip | `Skipping /… staging mode` | skip + **STAGING** chip |
| No sitemap | crawl skip | Bypass facet/card |
| Few same-host links | crawl note | risk amber on crawl |
| Page could not be checked | pages fail | Sever that card; others continue |
| Redirect already analyzed | pages skip | Hollow card “SEEN” |
| Time budget on pages | pages fail+timeout | Timeout stencil; frost remaining page slots |

### Experience
| Situation | Signal | Motions |
|---|---|---|
| Browser wait | Waiting for headless browser | slow Hold on browser |
| Browser did not finish | browser fail; report uses HTML | fail + PARTIAL banner; cases may still arm |
| Competitor passive | competitor run | PASSIVE; no chat motion |
| Rescue | rescue line | RESCUE ribbon |
| axe/a11y findings | done with risk-ish copy later in report | stage can stay done; detail lists smells |
| PSI waiting | Waiting for PageSpeed… | lighthouse slow |
| PSI no answer | lighthouse fail | ruby / extract / flag |
| CrUX no answer | lighthouse skip | dashed bypass (not fail) |

### Trust
| Situation | Signal | Motions |
|---|---|---|
| Safe Browsing flags host | webrisk **risk** | Amber flag, run continues |
| URLhaus/etc could not | malware fail | That sub-node severs; siblings may done |
| Blocklists unreadable | blocklist fail | same |
| Lookalike timeout | lookalike fail/timeout | Hold then fail |
| Lookalike not checked | skip | Bypass |
| Hacked-site timeout | security timeout | NO SIGNAL on security |
| Attack sources timeout | malware timeout | same |
| Attack sources skipped / switched off | malware skip | Sealed “OFF” |
| security.txt / llms.txt could not | security risk/fail per facts | Small stamp refuse |
| Google Maps no answer | security timeout | Maps chip NO SIGNAL |
| UTM / 404 / ai-catalog / agent-md skipped (robots) | security skip | Cluster of sealed micro-stamps |

### Verdict
| Situation | Signal | Motions |
|---|---|---|
| Waiting for chat | cases slow | Hold |
| AI citation skipped | cases skip (or geo) | Sealed citation chip |
| AI did not finish | cases risk | Amber |
| AI did not cite brand | cases risk | Amber “NOT CITED” |
| AI cited brand | cases done tick | Extra confirm spark on citation |
| Score could not be written | score fail; cases unaffected | PARTIAL; cases stay done |
| IndexNow opt-out / no key / no pages | save skip | Skip badge on save |
| IndexNow key not verify / HTTP fail / ping did not finish | save **risk** | Amber — report already saved |
| IndexNow success | save done micro-tick | Extra seal wing |

---

## 4. Skin-specific choreography for nasty paths

### A1 Situation Room
- **Multi-fail:** stack crimson drawers; top drawer = newest; pin up to 2.  
- **Soft preview:** frosted acrylic lid with lock icon; lift per unlock fact.  
- **Stop:** overhead lights dim; dossiers freeze mid-scanline.  
- **Cert + plain 200:** TLS drawer shows split stamp `CERT✗ · HTTP 200`.  
- **Background wait:** trust tray pulses “BG”; individual stamps still inert until their line.  
- **IndexNow risk after save:** outbox shows green FILED + amber INDEXNOW tab (never un-files the report).

### A2 SIGINT Wall
- **Severed mesh:** failed node keeps last good telemetry ghosted.  
- **Burst:** traces complete with staggered dash-offset ≤600ms.  
- **Timeout:** “TRACE INTERRUPTED” stencil + elapsed.  
- **Passive competitor:** RENDER lane tagged PASSIVE; chat channel dark.  
- **Late fact after budget:** node blinks LATE then locks if done.

### A3 Caseboard
- **Evidence flags** stack under cards; red = fail, yellow = risk.  
- **Redirect loops / already analyzed:** thread loops once then hollow “SEEN”.  
- **Stop:** pins freeze; unfinished cards stay blank (not skip).  
- **Partial browser:** Browser card flagged; synthesis card still pins when cases proposed.  
- **Soft preview:** face-down deck for unrun columns; edge labeled FROSTED.

### B1 Prism Bench
- **Ruby facet** blocks light into later facets **only visually** if pipeline actually stopped; if run continues, later facets still clear (honest parallelism).  
- **Smoked amber** for risk keeps internal caustic.  
- **Frost rest** = white noise texture on unrun facets.  
- **Enrage:** rim strobes slowly (respect flash cap).  
- **Retry:** facet re-frosts 1 beat then re-arms glow.

### B2 Monolith Stack
- **Extracted pane** floats aside with reason etch; stack gap remains (missing layer).  
- **Multiple extracts** fan out; z-order = time.  
- **Soft preview:** upper panes stay compressed with ice material.  
- **Mobile accordion:** failed section stays expanded until dismissed.  
- **Stop:** perspective freeze; no further expand.

### B3 Crystal Lattice
- **Fracture** sheds shards that stay in scene as scars (don’t despawn — history).  
- **Stunted + clock** for timeout; if late done arrives, crystal heals with LATE seam.  
- **Empty iced sites** for soft-preview / skip.  
- **Inclusion** (amber bubble) for risk; still counts as occupied site.  
- **GPU fallback:** switch to Comic stills of same states (opacity cuts, no grow tween).

---

## 5. Concurrent / ordering edge cases

| Case | Behavior |
|---|---|
| PSI ask early, PSI answer late | `psi-ask` may done/skip while `lighthouse` still slow → two objects |
| Trust finishes before browser | Trust settles; browser still Hold — camera prefers newest anomaly else newest wip |
| Save done then IndexNow risk | save stays done; child badge risk (parent not reopened as fail) |
| dns fail and browser fail same line | One fact, two stages (`stages: ['dns','browser']`) — dual Arm fail, one hitstop |
| Generic “could not” vs specific | Specific FACTS rules win (already first-match); skins must not remap |
| Unmapped failure-shaped copy | Arena generic fail on **active** station (#4108) — pulse active object |

---

## 6. Accessibility / reduced-motion under stress

Comic mode still shows every edge case as **hard cuts + lettering**: STOP, NO SIGNAL, LATE, PASSIVE, FROSTED, PARTIAL, ATTEMPT N, NOT CITED, INDEXNOW.  
No shake, no enrage strobe, no shard physics — color + label only. Flash ≤3/s in Full mode.

---

## 7. QA checklist for implementers (unhappy path)

- [ ] Soft preview frosts unrun work; unlock unfreezes only on facts  
- [ ] Stop freezes mid-wip; done stays done; idle ≠ skip  
- [ ] Cert line fails dns+browser together  
- [ ] Safe Browsing flag = risk not hard-stop  
- [ ] IndexNow fail = save risk after report saved  
- [ ] AI not cited = cases/geo risk  
- [ ] Browser fail + cases done = PARTIAL  
- [ ] Waiting lines = slow Hold + elapsed, never % bar  
- [ ] Burst of 5 trust facts ≤600ms combo, no dropped ticks  
- [ ] Retry shows ATTEMPT N and re-arms  
- [ ] Time budget fails pages; late background done allowed with LATE  
- [ ] Competitor = PASSIVE, no chat/typing motion  
- [ ] Reduced-motion still distinguishes fail/risk/skip/stop  
