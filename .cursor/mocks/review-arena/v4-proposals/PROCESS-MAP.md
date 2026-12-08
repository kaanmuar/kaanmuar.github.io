# How the 6 arenas land on URL Review processes (#4839)

Source of truth today: `js/qa-review-arena-facts.js` `STAGES` + real `note()` / `say()` lines from `functions/url-review-core.js`.  
Every skin is only a **renderer**. The same FACTS events drive all six. Nothing invents progress.

**Unhappy / unexpected paths (detail):** see `BEHAVIORS-EDGE.md` and the scenario picker in `process-map.html`.

## Shared event contract (all skins)

| Event | Meaning in the review | Universal behavior |
|---|---|---|
| `idle` | Stage not started | Dim / frosted / closed / unpinned |
| `wip` | Matching log line started this stage | Active focus, working motion, “LIVE” detail |
| `done` | Stage succeeded | Confirm mark, settle, advance focus |
| `risk` | Soft problem (flag, IndexNow fail, AI not cited, truncated) | Amber hold; run continues |
| `fail` | Hard problem | Crimson interrupt; detail opens with reason |
| `skip` | Intentionally not run | Hollow / bypass / sealed closed |
| `timeout` | No answer in time | “No signal” + elapsed since last line |
| `stop` | User/stop requested | Freeze frame; desaturate |
| `retry` | Trying again | Re-arm / second attempt tag |
| `slow` | Waiting long (or elapsed > p90) | Pulse “awaiting…”; never fake % |

**Detail / action point (every skin):** tap the active object → sheet shows stage label, last FACTS line, real elapsed, sub-checks, FIXES link on fail. Fight/ops never invents %, only “N of M confirmed”.

**Planned FACTS additions (already discussed):** `geo` (grounded AI citation — today rides `cases`); IndexNow micro-badge on `save`.

---

## Process pipeline (order customers experience)

Grouped the way the review actually runs (some stages parallel in background).

### Act 1 — Intake
| Stage id | Label | Typical real lines |
|---|---|---|
| `fields` | Fields | `Checking the fields` |
| `https` | HTTPS | `Checking that the address is public https` / `Plain http…` |
| `dns` | DNS/TLS | Cert chain, RDAP, `Headless Chrome could not verify the site's certificate` |
| `open` | Open | `Opening the first page` / `First page answered` |

### Act 2 — Discover
| Stage id | Label | Typical real lines |
|---|---|---|
| `robots` | robots.txt | `Checking robots.txt` / skip paths |
| `crawl` | Crawl | same-host links listed / sitemap |
| `pages` | Pages | `Opening /…` / `Analyzed N pages` |
| `psi-ask` | PSI ask | `Asking PageSpeed Insights…` (background) |

### Act 3 — Experience
| Stage id | Label | Typical real lines |
|---|---|---|
| `browser` | Browser | headless open / wait / finish |
| `axe` | axe | axe-core ran |
| `a11y` | A11Y | cookie reject / focus / link-text |
| `lighthouse` | Lighthouse | PSI answered / CrUX |

### Act 4 — Trust
| Stage id | Label | Typical real lines |
|---|---|---|
| `security` | Security | hacked-site, exposed paths, write-ups |
| `malware` | Threats | attack/exploit sources, URLhaus… |
| `webrisk` | WebRisk | Safe Browsing |
| `blocklist` | Blocklist | Spam blocklists |
| `lookalike` | Lookalike | Lookalike domains |
| `wordpress` | WordPress | WordPress N… |
| `mail` | SPF/DMARC | `DNS for … SPF/DMARC` |

### Act 5 — Verdict
| Stage id | Label | Typical real lines |
|---|---|---|
| `cases` | Cases | Proposed/Ranked cases (+ today’s AI citation lines) |
| `score` | Score | Scoring / Scored N checks |
| `sign` | Sign | signing the report |
| `save` | Save/Mail | Report saved / IndexNow… |

---

## Set A — how each process looks

### A1 · Situation Room (glass briefing table)

| Stage | Object on the table | `wip` motion | `done` | `risk` | `fail` | `skip` / `timeout` |
|---|---|---|---|---|---|---|
| fields | Intake form plaque | Scanline across fields | Stamp **INTAKE** | Amber corner tab | Crimson drawer: invalid URL | Plaque stays sealed |
| https | Lock dossier | Optical lock sweep | Stamp **PUBLIC HTTPS** | Soft http warning tab | Lock card red | — |
| dns | Cert dossier | Chain links assemble | Stamp **TLS** | — | Cert refusal: red diagnostic drawer + plain-status note | Timeout: “NO SIGNAL” timer |
| open | Start-page dossier | Center stage; load bar from real bytes/time only as text | Title + status etched | Truncated page amber | Open fail red | — |
| robots | Rules folio | Pages flip | Stamp **ROBOTS** | — | — | Disallow → skip stamp |
| crawl | Link map sheet | Pins appear per listed links | Stamp **CRAWL** | Few links amber | — | No sitemap skip |
| pages | Stack of page cards | Cards deal as paths open | Count etched | Soft skips amber | Page could-not red | Skip path cards hollow |
| browser | Browser plate | Screen glow; “awaiting browser” | Stamp **BROWSER** | — | Browser fail red | Timeout “NO SIGNAL” |
| axe / a11y | Access stamps | Stamp arms drop one-by-one | Green seals | Focus smell amber | — | — |
| lighthouse | Speed gauge plaque | Needle holds until PSI line | Scores etch in | CrUX skip | PSI no answer | Waiting text only |
| security…mail | Trust tray (cluster) | Sub-stamps light as lines arrive | Tray sealed | List flags amber | List fail red | Skipped sources sealed |
| cases | Case folio | Pages compile | Stamp **CASES** | AI not cited amber | — | geo skip |
| score | Score slate | Digits settle from fact | Final number | — | Score write fail | — |
| sign / save | Seal + outbox | Wax press / folder close | Report filed | IndexNow risk tab | Save fail | IndexNow skip |

**Room behavior:** camera eases to the dossier that just got a FACT; kill-feed = last 3 lines; stop = freeze + grey wash.

### A2 · SIGINT Wall (signal matrix)

| Stage | Node | `wip` | Confirm | Anomaly |
|---|---|---|---|---|
| fields→open | Left column “ACQUIRE” | Spline draws from edge; packet counters tick only on lines | Node solid cyan | Fail severs spline crimson dashed |
| robots→pages | “MAP” cluster | Child nodes spawn on crawl/page lines | Cluster locked | Skip = hollow node |
| browser→lighthouse | “RENDER” | Telemetry stream into browser node | Node badge VERIFIED | Timeout = interrupted trace stamp |
| security→mail | “THREAT” ring | Parallel traces | Each subnode locks | Risk = amber flag on node |
| cases→save | “SYNTH” | Synthesis card docks | FINAL badge | IndexNow risk = side channel amber |

**Wall behavior:** density rises with concurrent `wip`; never invents bytes — counters only when the log carries numbers.

### A3 · Caseboard (evidence board)

| Stage | Card | `wip` | Done | Fail/risk |
|---|---|---|---|---|
| https/dns/open | Root URL pin + thread | Thread tautens as open proceeds | Photo/thumb if available | Cert fail → yellow “Evidence Flag” under TLS card |
| robots/crawl/pages | Child cards rightward | New cards pin when paths open | Tabs PASS | Skip path = hollow card |
| browser/axe/a11y/lh | Experience column | Tabs attach per tool | Green index tabs | Fail tab red |
| Trust cluster | Stacked trust cards | Parallel pins | Tabs | Lookalike/webrisk risk flags |
| cases/score/sign/save | Synthesis card at end | Threads converge | Filed stamp | Risk threads stay amber into save |

**Board behavior:** dependency threads = real redirects/links when known; otherwise stage-order columns (honest schematic).

---

## Set B — how each process looks

### B1 · Prism Bench

| Act | Facets | Behavior |
|---|---|---|
| Intake | 4 facets (fields, https, dns, open) | Frosted → lit rim on `wip` → clear on `done` |
| Discover | robots, crawl, pages | Beam splits into sub-facets as pages open |
| Experience | browser, axe, a11y, lighthouse | Spectrum bands (perf/a11y) |
| Trust | security…mail as ring of mini-facets | Parallel illuminate |
| Verdict | cases, score, sign, save | Unify into bright crystal |

- **risk:** smoked amber facet, still in circuit  
- **fail:** ruby opaque facet; neighbors stay clear  
- **skip:** facet never unfrosts; dashed rim  
- **timeout:** facet pulses frost; etched “NO SIGNAL Ns”

### B2 · Monolith Stack (angled glass panes)

| Pane (bottom→top) | Stages folded |
|---|---|
| Network | fields, https, dns, open |
| Structure | robots, crawl, pages |
| Experience | browser, axe, a11y, lighthouse |
| Trust | security, malware, webrisk, blocklist, lookalike, wordpress, mail |
| Verdict | cases, score, sign, save |

- **`wip`:** that pane elevates on Z and etches live line  
- **`done`:** pane settles into stack alignment  
- **`risk`:** pane tints amber, stays slightly offset  
- **`fail`:** pane pulls out of stack, crimson frost, detail drawer  
- **`skip`:** pane stays compressed/ghost  
- **Mobile:** stack becomes vertical accordion (same states)

### B3 · Crystal Lattice

| Behavior | Mapping |
|---|---|
| New crystal nucleates | Stage enters `wip` |
| Crystal grows faces | Sub-facts / done |
| Clear refractive body | `done` |
| Amber inclusion | `risk` |
| Fracture / opaque shard | `fail` |
| Empty lattice site | `skip` |
| Stunted crystal + timer glyph | `timeout` |
| Full lattice “seal” bloom | `sign`+`save` done |

Prefer live lattice only if GPU OK; otherwise play the same mapping as a **recorded crystal grow** driven by the real log (canvas-record / offline).

---

## Cross-skin reaction matrix (quick)

| FACTS status | Situation Room | SIGINT | Caseboard | Prism | Monolith | Lattice |
|---|---|---|---|---|---|---|
| wip | dossier center + scan | spline draw + stream | card pinning | rim glow | pane rises | crystal nucleates |
| done | stamp | node lock | green tab | facet clear | pane seats | crystal clear |
| risk | amber tab | amber flag | yellow flag | smoked amber | tinted offset | inclusion |
| fail | red drawer | severed spline | evidence flag | ruby facet | pane extracted | fracture |
| skip | sealed | hollow node | hollow card | frosted dashed | ghost pane | empty site |
| timeout | NO SIGNAL | Trace Interrupted | “awaiting” pin | frost pulse | pane holds high | stunted + clock |
| stop | freeze grey | freeze matrix | freeze pins | freeze light | freeze stack | freeze grow |

---

## Link to today’s Lab / Console

| Today | Role after these skins |
|---|---|
| Lab Tries | Keep; optional upgrade later — still FACTS-driven |
| Review Console | Keep as ops table skin; Situation Room is the customer-intel cousin |
| New six | Alternate skins in the same `ReviewArena` registry, same `matchFact` feed |

Skin switcher (when built): remembered preference; random among approved set only after registry exists (#3746 Jarvis decision still open).
