# URL review ops flags (#4894)

Plain env vars on the **`reviewUrl`** function (`functions/.env`, listed in `functions/.env.example`). They are **not** Secret Manager secrets. Firebase loads `functions/.env` on deploy; remove any name in `functions/secrets.js` `ALL` from `.env` first, or deploy refuses the duplicate.

Rollback for either flag: delete the line, set `0`, or any non-truthy value (`enabled()` treats only `1` / `true` / `yes` / `on` as on), then redeploy `reviewUrl`.

---

## `URL_REVIEW_FIX_DIFF_ENQUEUE`

**Where read:** `url-review-fix-diff-wire.js` (`ENV_KEY`, `enabled`, `wireEligible`).

**Where wired:** After a review is saved, `functions/index.js` → `saveReviewThreats()` → `fixDiffWire.enqueueFromRecord()` (Firestore desk queue `url_review_fix_diff_packs`).

**Preconditions (all required):**

| Gate | Detail |
|------|--------|
| Opt-in | `URL_REVIEW_FIX_DIFF_ENQUEUE=1` or `hooks.fixDiffEnqueue.enabled` (env `0` wins over hooks) |
| Run type | Full crawl only — not `passive`, not `softPreview` |
| Staging | Staging reviews are skipped (`url-review-staging-gate`) |
| Status | `record.status === 'complete'` with a saved report |
| Findings | Open (`fail` / `risk`) keys in the default or hook list: `geo-llms`, `seo-title-missing`, `sec-hsts`, `sec-dmarc` |

**Safety:** Builds git/CMS **preview** packs for the operator desk only. Approve/Reject is manual; nothing is merged, published, or mailed automatically (`url-review-fix-diff-desk.js`).

**Observability:** Review log line from `fixDiffWire.logLine` (e.g. “Fix-diff desk: queued N pack(s)…” or “skipped (opt-in off)”).

---

## `URL_REVIEW_FIX_DIFF_VERIFY`

**Where read:** `url-review-fix-diff-verify-wire.js` (`ENV_KEY`, `wireEligible`).

**Where wired:**

- After enqueue: `url-review-fix-diff-wire.js` → `fixDiffVerify.afterEnqueue()` (pending packs).
- After approve: `url-review-fix-diff-desk.js` → `fixDiffVerify.afterApprove()` (approved packs).

**Preconditions (all required):**

| Gate | Detail |
|------|--------|
| Opt-in | `URL_REVIEW_FIX_DIFF_VERIFY=1` or `hooks.fixDiffVerify.enabled` (env `0` wins over hooks) |
| Run type | Full crawl enqueue path only — not `passive`, not `softPreview` |
| Pack | At least one enqueued row, or a pack just approved on the desk |

**Capture:** Re-fetches pack target URL(s) (same paths as desk IndexNow) into a minimal `capture_bundle` dom snapshot; writes `verifyLoop` on `url_review_fix_diff_packs`. Pending packs are capture-only.

**IndexNow (when eligible, in addition to capture):**

| Path | When | Also requires |
|------|------|----------------|
| Desk | Pack **approved** | `URL_REVIEW_INDEXNOW_DESK=1` + customer IndexNow key (approve body `key` / `indexNowKey`, hook `indexNowKey`, or `URL_REVIEW_INDEXNOW_VERIFY_KEY`) |
| Content-gap | Enqueue or approve | `URL_REVIEW_INDEXNOW_CONTENT_GAP=1` + verified key (`url-review-indexnow-customer`) |

**Safety:** Read-only fetch for capture; IndexNow reuses existing desk and content-gap guardrails (rate limit, dedupe, key file verify). Does not auto-approve packs or publish fixes.

**Observability:** Server log on failure; optional `note` lines from `fixDiffVerify.logFor` when a caller passes `note`. When IndexNow runs, `verifyLoop.telemetry` on the pack row holds counters (`submitted`, `throttled`, `rejected`, `skipped_unchanged`) plus per-path status/latency buckets; matching product events (`fix_diff_verify_indexnow_*`) are appended to `site_events` (server-only, no host in labels). Disable with `hooks.fixDiffVerify.telemetry: false`. Jarvis health (`url-review-fix-diff-verify-triage.js`, #5100) rolls up scrubbed `rejected` / `throttled` / `backoff_exhausted` counts from those `site_events` and surfaces a briefing line when they cross `verifyIndexNowAlert` (default 3). Desk `verifyLoopView` shows a scrubbed telemetry one-liner on the pack.

**Optional:** `URL_REVIEW_INDEXNOW_VERIFY_KEY=<hex>` — ops key for automated desk IndexNow after approve when the POST body omits a key.

---

## `URL_REVIEW_INDEXNOW_CONTENT_GAP`

**Where read:** `url-review-indexnow-content-gap.js`; wire in `url-review-indexnow-content-gap-wire.js`.

**Where wired:** End of a successful full crawl in `url-review-core.js` → `indexnowContentGapWire.attachAfterReview()` (after the main customer IndexNow wire). Result may appear on `report.extras.indexnowContentGap`.

**Preconditions (all required):**

| Gate | Detail |
|------|--------|
| Opt-in | `URL_REVIEW_INDEXNOW_CONTENT_GAP=1` or hook `indexNowContentGap` / `indexNow` with `enabled: true` |
| Owner proof | `report.ownerProof.kind` (or ctx proof) — **no ping without verified owner** |
| Customer key | IndexNow key on the review run (`controls.indexNowKey` / hooks); key file verified at the site root (`url-review-indexnow-customer.verifyIndexNowKey`) |
| Run type | Full crawl only — not `passive`, not `softPreview` |
| URLs | Actionable content-gap paths (not `keep` rows); cap `URL_REVIEW_INDEXNOW_CONTENT_GAP_MAX` (default **10**) per review |

**Rate / volume:** At most one IndexNow submit per completed review, bounded by the URL cap. Staging is excluded from IndexNow elsewhere (`url-review-staging-gate`). Site crawl pacing uses the separate egress cooldown (`url-review-egress-cooldown.js`), not this flag.

**Safety:** External notify only (IndexNow ping). Does not change the customer site.

**Observability:** Crawl notes from `gap.logFor` (e.g. “pinged N URLs” or “skipped (owner proof required)”).

**Optional:** `URL_REVIEW_INDEXNOW_CONTENT_GAP_MAX=<n>` — raise/lower the per-review URL cap (default 10).

---

## `URL_REVIEW_RULESTATS_DEMOTE`

**Where read:** `url-review-finding-feedback-prioritize.js` (`enabled`, `loadStatsMap`).

**Where wired:** `url-review-core.js` loads cached rollup stats before `insights.analyze()` when `controls.firestore` is set (customer `runReviewWith` in `index.js`). `url-review-insights.js` applies a soft priority multiplier to actionable findings only.

**Preconditions:**

| Gate | Detail |
|------|--------|
| Opt-in | `URL_REVIEW_RULESTATS_DEMOTE=1` |
| Data | Firestore `url_review_finding_feedback` (same rollup as desk #4900) |
| Threshold | ≥3 votes per rule and `fprStub` ≥ 0.55 before demotion applies |

**Safety:** Re-sorts actionable rows only; findings stay in the report. Priority floor is 35% of the computed score (`feedbackDemote` field when applied).

---

## Enable on production `reviewUrl`

1. In **`functions/.env`** (gitignored), set:
   ```bash
   URL_REVIEW_FIX_DIFF_ENQUEUE=1
   URL_REVIEW_INDEXNOW_CONTENT_GAP=1
   ```
2. Confirm `.env` has **no** lines whose names appear in `functions/secrets.js` `ALL` (move those to Secret Manager / `functions/.secret.local` for local runs).
3. From a deploy tree that includes the updated `.env`:
   ```bash
   firebase deploy --only functions:reviewUrl --project carlosm-interactive-cv
   ```

Recommended defaults in **`functions/.env.example`** are `1` for both when operator desk enqueue and owner-verified content-gap IndexNow should be on in prod.

---

## Capture bundle zip object storage (#5014 / #5022, ops #5038)

When an oversized `capture_bundle.zip` would exceed inline base64 budget (`CAPTURE_ZIP_BASE64_MAX` in `url-review-capture-bundle.js`), `reviewBrowser` uploads via `saveCaptureBundleZip` in `url-review-capture-bundle-storage.js` and stores `captureBundleZipRef` on the browser result.

| Item | Value |
|------|--------|
| Project | `carlosm-interactive-cv` |
| Bucket | `carlosm-interactive-cv.firebasestorage.app` |
| Prefix | `url-review-capture-bundles/{reportId}/{token}.zip` |
| Function | `reviewBrowser` (Gen2, `europe-west1`) |
| Service account | `review-browser@carlosm-interactive-cv.iam.gserviceaccount.com` |
| API | Firebase Admin SDK `bucket().file().save()` — **not** client `storage.rules` |

**Staging / pre-prod reviews** use the same `reviewBrowser` identity and prefix. Staging mode (`url-review-staging-gate.js`) does not change storage wiring; IndexNow and fix-diff flags stay off on staging per the flags above.

### IAM (grant once)

Before #5038, `review-browser@…` had **Secret Manager access on `BROWSER_KEY` only** — no bucket storage role, so oversized zip uploads returned `captureBundleZipSkipped.reason === 'upload_error'`. Apply the binding below once per bucket.

```bash
gcloud storage buckets add-iam-policy-binding gs://carlosm-interactive-cv.firebasestorage.app \
  --project=carlosm-interactive-cv \
  --member='serviceAccount:review-browser@carlosm-interactive-cv.iam.gserviceaccount.com' \
  --role='roles/storage.objectCreator'
```

Narrower prefix conditions are optional; `objectCreator` on the default Firebase bucket matches how `comparison-pdfs/` uploads work via the `reviewUrl` App Engine default account (`roles/editor`).

### Prove write access

1. **E2E (preferred):** On staging, run a soft-go or desk path whose capture bundle exceeds the inline budget; confirm the saved review's browser payload has `captureBundleZipRef.url` and the URL downloads a valid zip.
2. **IAM check:** `gcloud projects get-iam-policy carlosm-interactive-cv --flatten=bindings[].members --filter='bindings.members:review-browser@' --format='table(bindings.role)'` should list `roles/storage.objectCreator` on the bucket binding (bucket IAM may not appear in project policy).
3. **Impersonation dry-run** (needs `roles/iam.serviceAccountTokenCreator` on the operator account):

   ```bash
   printf probe | gcloud storage cp - \
     gs://carlosm-interactive-cv.firebasestorage.app/url-review-capture-bundles/_ops-dry-run/probe.txt \
     --impersonate-service-account=review-browser@carlosm-interactive-cv.iam.gserviceaccount.com
   gcloud storage rm gs://carlosm-interactive-cv.firebasestorage.app/url-review-capture-bundles/_ops-dry-run/probe.txt \
     --impersonate-service-account=review-browser@carlosm-interactive-cv.iam.gserviceaccount.com
   ```

### Lifecycle (optional backlog)

Bucket lifecycle today deletes `comparison-pdfs/` after 1 day. `url-review-capture-bundles/` has no lifecycle rule yet; add one when retention policy is decided (staging retains review rows 72h — align object TTL separately if needed).