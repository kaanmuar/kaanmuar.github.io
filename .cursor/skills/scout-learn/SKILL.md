---
name: scout-learn
description: >-
  Shared scout learning loop (#4237). Use when running or changing tool-scout,
  engagement/meta scout, field-sweep, trending drafts, hound, buffer-media,
  promoter, agency-prospect, or GitHub scoutPart; when Carlos answers a scout
  question; or when teaching Jarvis about scout knowledge.
---

# Scout learn

`functions/scout-learn.js` — private to Carlos and the scouts. Reflect after each run: lessons, odds, exceptions, in-scope knowledge, and (on a cadence) questions with decision options. Authoritative store is **Firestore**. Never public hub/PR copy. Nothing here edits `.cursor/rules/tool-arsenal.mdc`.

Jarvis **Learn** tab (web + Android) shows all scouts live and lets Carlos decide.

## Scouts

| Scout | Entrypoint | Persist |
|---|---|---|
| `tool` | `scripts/tool-scout.js` | Firestore (+ `tool-scout-data`) |
| `engagement` | `functions/meta-scout.js` | Firestore via `learnDb` |
| `field-sweep` | `scripts/field-sweep.js` | Firestore (+ `field-sweep-data`; live `proposals.json` seeds health) |
| `trending` | `scripts/scout-trending-drafts.js` | Firestore (+ `trending-scout-data`; live `scout-drafts.json` seeds health) |
| `hound` | `scripts/hound-scouts.js` | Firestore (+ `hound-scouts-data`) |
| `buffer-media` | `scripts/buffer-media-scout.js` | Firestore (+ `buffer-media-data`; live `buffer-media.json` seeds health) |
| `promoter` | `scripts/promoter-scout.js` | Firestore (+ `promoter-scout-data`); outreach stays human-gated |
| `agency-prospect` | `scripts/agency-scout-ingest.js` (stats from `qa-lab-outreach`) | Firestore; Instantly buy-click stays operational-only (`marketing_sync.agency`) |
| `live-reports` | `functions/live-reports-scout.js` (+ `scripts/live-reports-scout.js`) | Firestore `jarvis_settings/scout-learn-live-reports` |
| `pages-weight` | `functions/pages-weight-scout.js` (cloud `pagesWeightScout`; read-only `scripts/pages-weight-scout.js`) | Firestore `jarvis_settings/scout-learn-pages-weight` |
| `repo-clones` | `scripts/repo-clone-scout.js` | Firestore (+ `repo-clone-scout-data`) |
| `issue-reports` | `functions/issue-reports-scout.js` (cloud `issueReportsScout`; CLI `scripts/issue-reports-scout.js`) | Firestore `jarvis_settings/scout-learn-issue-reports` |
| `outreach-queue` | `functions/outreach-queue-scout.js` (cloud `outreachQueueScout`; GHA/CLI `scripts/outreach-queue-scout.js` + `--apply` refill) | Firestore (+ `outreach-queue-scout-data`) |

When CI lacks `FIREBASE_SERVICE_ACCOUNT`, workflows push learn JSON with `scripts/scout-learn-push.sh`; Jarvis `scoutPart` pullLearn syncs every `LEARN_BRANCHES` entry (#5090).

Cadence (`ASK_EVERY_MS`): tool 7d, engagement 2d, field-sweep/trending 3d, hound 2d, buffer-media 1d, promoter/agency-prospect 7d, live-reports 2d, pages-weight 7d, repo-clones 7d, issue-reports 2d, outreach-queue 2d.

**Ops health (#5275): jarvisWatch is a fat hourly job (needs 2GiB today); prefer Cloud Tasks fan-out after heap profiling; opsCrashWatch is outer crash detect; ops_runs leases shipped (#5277 runId+fencing+heartbeat); never auto-delete Learn/approvals on TTL (stale+digest). Kill switches and token caps per scout live in Firestore.

**Coverage contract (#4714):** every `SCOUTS` id must appear in Jarvis health rows, Learn labels/panels (web+Android), and (for CLI scouts) a post-run `learnFile`+`syncFile` path with Firestore creds in CI. Aliases: `agency`→`agency-prospect`, `field`→`field-sweep`, `buffer`→`buffer-media`, `clones`→`repo-clones`, `outreach`/`queue`→`outreach-queue`.


## After a run

```js
const Learn = require('../functions/scout-learn');
const learned = Learn.learnFile('tool', { drift, candidates, traps, flags, corners }, Date.now()); // CLI cache
await Learn.syncFile('tool'); // best-effort Firestore so Jarvis Learn stays live
// or: await Learn.learnDb(db, 'engagement', stats, now); // cloud path
await Learn.publishAiProposals(db, learned.slice, now); // optional Jarvis proposals
```

Use that scout’s local + foreign resources. Check the arsenal before adopting anything new.

## When Carlos answers

```js
await Learn.answer(db, { id: 'tool:ticket-candidates', status: 'answered', note: '…' }, 'carlos', Date.now());
```

## Teach Jarvis

Sync Ask `VOICE` (`functions/jarvis.js`), hub notes (`js/admin-jarvis.js` + Android), worker `PREAMBLE`. Jarvis reads `github-work.scout.learn` and engagement meta `learn`. See `qa-lab-growth.mdc`.
