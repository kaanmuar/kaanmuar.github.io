/* Every recurring job of QA-lab URL Review, in one table: when it runs, where, and how long a silence
   means it was missed. functions/index.js reads the Firebase crons from here, every Firebase job writes
   ops_runs/<job> when it ends, and opsWatchdog compares the two each morning.

   Firebase crons are Bogotá time. The night (00:00-06:00, the 05:45 tick ends by 05:59) belongs to the country sweep, so it never competes with people
   for the review browser (3 instances); failures are handled at dawn, reports go out before 08:00, and
   anything that emails a person waits for Monday-Saturday daytime (Ley 2300 de 2023). */

const TIME_ZONE = 'America/Bogota';
const H = 3600000;

const JOBS = [
	{
		job: 'sweepReviews',
		cron: '*/15 0-5 * * *',
		gap: 20,
		what: "Review the next country-sweep sites (up to 4 a tick, each tick done in 15 minutes, capped per day). The finished-report re-run (#3458) shares this day's cap: one new review per site, then one mail after the report",
	},
	{
		job: 'pastRerunReviews',
		cron: '*/15 6-23 * * *',
		gap: 20,
		what: "Finished-report re-run (#3458): one new review per past site (visitor, sweep, rival), sharing the sweep day's 96 cap; one follow-up mail with 50% (2 uses) only to addresses we already wrote to who did not opt out (PAST_RERUN_LIVE=1)",
	},
	{
		job: 'watchReviews',
		cron: '*/30 8-19 * * 1-6',
		gap: 50,
		what: 'Scheduled watches (#1135): re-review the sites signed-in owners watch (daily or weekly, up to 2 a tick, capped per day) and mail the owner only when the score drops or a finding newly fails; a dry run until WATCH_LIVE=1, mail also needs CONTINUOUS_WATCH_MAIL_SEND=on',
	},
	{
		job: 'outreachSweep',
		cron: '*/15 * * * *',
		gap: 20,
		what: 'Review the next outreach prospects and peer-group sites, all day (up to 4 a tick, capped per day, no owner notices)',
	},
	{
		job: 'placesProspects',
		cron: '30 23 * * *',
		gap: 26,
		what: "Find local-business prospects on Google Maps for tonight's outreach sweep (up to 20 Places searches, skipped while two nights are still queued)",
	},
	{
		job: 'wordfenceFeed',
		cron: '45 22 * * *',
		gap: 26,
		what: "Download the Wordfence Intelligence vulnerability feed once and store its plugin, theme and core index for the reviews' WordPress check (#3086; skipped without WORDFENCE_KEY or when the stored index is under 20 hours old)",
	},
	{
		job: 'threatFeeds',
		cron: '*/30 * * * *',
		gap: 2,
		what: 'Refresh commercial-safe threat feeds (CISA KEV, network DROP, Feodo Tracker, Tor exits, GDELT hourly news feed), Cloudflare Radar 24 h attack traffic for internal Jarvis use (#3935) and the monthly DB-IP Country Lite index in Cloud Storage (#3816)',
	},
	{
		job: 'rivalSweep',
		cron: '7-52/15 1-5 * * *',
		gap: 20,
		what: "Find a country-sweep site's 2-3 natural competitors, review them passively and store the comparison (one step per tick)",
	},
	{
		job: 'refreshSocialHubStats',
		cron: '40 5 * * *',
		gap: 26,
		what: "GA4 and site_events numbers for the Social hub pane, and the hub's Trending order (pulled by the 06:00 Live Reports run)",
	},
	{
		job: 'ensureLiveReportsBatch',
		cron: '0 6,12,18 * * *',
		gap: 8,
		what: 'Start Live Reports at 06:00 after the night sweep, then noon/18:00 Bogotá drains when since lag > 2h or social is pending (#5153; GitHub backup slots still fire late)',
	},
	{
		job: 'liveReportsScout',
		cron: '20 7,11,15,19 * * *',
		gap: 6,
		what: 'Live Reports scout (#4723): watch public index + state.since + auto-live-reports CI; dispatch cards_only / social_only / full when quiet or stuck; learn privately',
	},
	{
		job: 'urlRunScout',
		cron: '35 1,5,9,13,17,21 * * *',
		gap: 6,
		what: 'URL-run health scout (#5044): canary plain/Chrome probe + optional soft preview; alert on 403/bot-protection or a failure spike; learn privately',
	},
	{
		job: 'pagesWeightScout',
		cron: '50 6 * * *',
		gap: 26,
		what: "Pages weight scout (#4740): read assets/pages-weight.json and the newest Pages run; warn before GitHub's 1 GiB cap, name the heaviest group and its Release offload, open one issue when Pages needs work; learn privately",
	},
	{ job: 'diagnoseReviewFailures', cron: '0 6 * * *', gap: 26, what: "Probe why yesterday's failed reviews failed" },
	{ job: 'rerunReviewFailures', cron: '30 6 * * *', gap: 26, what: 'Re-run failed reviews a fix now covers' },
	{
		job: 'rescuePromisedReviews',
		cron: '*/15 * * * *',
		gap: 1,
		what: 'Re-run reviews whose asker was promised the report by email (#3079): about 30 minutes after the failure, then at 4, 12, 24 and 40 hours (2 a tick), sending each finished report; at 48 hours without one, the apology mail with their code',
	},
	{
		job: 'callReminders',
		cron: '*/15 * * * *',
		gap: 1,
		what: 'Reminder mail to people who booked a call (#3867): once about 24 hours ahead (only for a call booked more than 26 hours out) and once inside the last hour, in their language and the look of the call; a requested, transactional note, not outreach',
	},
	{
		job: 'fileReviewFailureBugs',
		cron: '5 7 * * *',
		gap: 26,
		what: 'Open a bug under #320 for each new failure cause',
	},
	{
		job: 'emailDailySiteReport',
		cron: '15 7 * * *',
		gap: 26,
		what: 'Daily CV site report (#5158), Real and Testing listed separately; no hourly visit mail',
	},
	{ job: 'emailDailyReviewReport', cron: '20 7 * * *', gap: 26, what: 'Daily URL review report' },
	{
		job: 'emailWeeklySiteReport',
		cron: '30 7 * * 1',
		gap: 7 * 24 + 2,
		what: 'Weekly site report (real vs testing; #4356 #5158)',
	},
	{ job: 'emailWeeklyReviewReport', cron: '35 7 * * 1', gap: 7 * 24 + 2, what: 'Weekly URL review report' },
	{
		job: 'jarvisIndexCheck',
		cron: '20 7 * * *',
		gap: 26,
		what: "Brave site: search against both sitemaps: how many pages Brave has indexed and which are missing, for Jarvis's panel and briefing (one Brave call; pages 2-5 weekly)",
	},
	{
		job: 'jarvisIndexPush',
		cron: '0 9 * * 1',
		gap: 7 * 24 + 2,
		what: "Send the sitemap pages missing from Brave's index to IndexNow (all of them) and to Brave's Submit URL form through the review browser (up to 24, main pages first, none again within 28 days)",
	},
	{
		job: 'jarvisDailyBriefing',
		cron: '40 7 * * *',
		gap: 26,
		what: 'Jarvis daily briefing: the last 24 hours, goals and alerts, pushed; by email only with its switch on (Admin > Statistics > Settings)',
	},
	{
		job: 'jarvisWeeklyStrategy',
		cron: '0 19 * * 0',
		gap: 7 * 24 + 2,
		what: "Jarvis weekly strategy to the owner: four weeks side by side, the proposals and Gemini's plan for next week (Admin > Statistics > Settings)",
	},
	{
		job: 'jarvisChangeLedger',
		cron: '35 8 * * *',
		gap: 26,
		what: 'Jarvis change ledger (#3784): each shipped change against the metric it was meant to move (14 days before, 7 and 28 after), to jarvis_ledger/latest; manual checks are listed as such',
	},
	{
		job: 'jarvisWatch',
		cron: '5 * * * *',
		gap: 2,
		what: 'Jarvis safe actions within daily caps, threshold alerts, notices, social, pagespeed, agents, map, live push (#5280: uptime log is jarvisUptime)',
	},
	{
		job: 'jarvisUptime',
		cron: '8 * * * *',
		gap: 2,
		what: 'Jarvis uptime log (#5280): probe pages and write jarvis_uptime; split from jarvisWatch to keep the hourly kitchen-sink under memory headroom',
	},
	{
		job: 'jarvisGithub',
		cron: '20 * * * *',
		gap: 2,
		what: "Jarvis GitHub (#2526): today's and yesterday's GitHub day docs, 10 more days of the 90-day backfill, Gemini diagnoses of new failed main and PR runs (12 a day), and on Sunday evening the weekly GitHub retro, mailed with the weekly switch on",
	},
	{
		job: 'jarvisLogPoll',
		cron: '* * * * *',
		gap: 1,
		what: "Jarvis Console (#2810): GitHub Actions runs started and finished, new issues and PRs, closes, merges and board moves in the four project repos, and the Cloud Functions log (every function's warnings and errors, the jarvis* functions' info lines), into jarvis_log for 7 days",
	},
	{
		job: 'jarvisCountdowns',
		cron: '*/10 * * * *',
		gap: 1,
		what: 'Jarvis countdown (#1977): the risky actions Jarvis queued 2 hours ago (third-party email, posts off schedule, merges and deploys, resuming outreach) run unless cancelled; email and posts that come due at night wait for 08:00-21:00 Bogotá',
	},
	{
		job: 'mailCanary',
		cron: '10 9 * * *',
		gap: 26,
		what: 'Mail round trip: SendGrid mails canary@carlosandmunoz.com, ImprovMX forwards it to the mailInbound webhook, and Jarvis alerts when it has not come back in 30 minutes (#1900)',
	},
	{
		job: 'tiktokBusinessWatch',
		cron: '25 * * * *',
		gap: 2,
		what: "Until TikTok answers the Business application (#1889): read the qa@ mail for TikTok's decision and tell Carlos once, by push, mail and a comment on #1888",
	},
	{
		job: 'mailboxGraduate',
		cron: '0 9 * * *',
		gap: 26,
		what: 'From 24 Nov (#2382): the warmed-up secondary-domain mailboxes (health 90%+) join every open Instantly campaign at 20 a day; Carlos is told by push, mail and a comment on #2379, and the job stops once all four are in or 14 days pass',
	},
	{
		job: 'jarvisEveningDigest',
		cron: '0 20 * * *',
		gap: 26,
		what: 'Jarvis evening digest: what Jarvis pushed in the last 24 hours, what still waits for a decision and what ran, in place of the emails that moved to pushes (skipped on an empty day)',
	},
	{
		job: 'engagementScout',
		cron: '*/30 * * * *',
		gap: 2,
		what: 'Meta engagement scout (#3613, #1988, #4579): cloud field read (Mastodon tag+search, Bluesky, YouTube, HN, DEV, Lobsters), report/profile/chain passes, Mac+Reddit+owner-tags+student status in one envelope; plan likes, reposts and follows within caps; push reply drafts; warn before expiry (1h ahead, or previous night for 1–8am America/Chicago) (Jarvis > Engagement)',
	},
	{
		job: 'engagementDailyReport',
		cron: '30 20 * * *',
		gap: 26,
		what: 'Social engagement daily report: posts read, actions planned, the reply funnel, topics and top posts, by mail and push',
	},
	{
		job: 'engagementWeeklyReport',
		cron: '40 20 * * 0',
		gap: 7 * 24 + 2,
		what: "Social engagement weekly report, against the week before, and the report replies' results ticket on the board (#2471)",
	},
	{
		job: 'engagementMonthlyReport',
		cron: '10 8 1 * *',
		gap: 31 * 24 + 2,
		what: 'Social engagement monthly report for the month before, against the one before it',
	},
	{
		job: 'ownerTags',
		cron: '15 10 * * *',
		gap: 26,
		what: "Owner tags (#2633): read reviewed sites' profile links and Gemini's suggestions of the accounts around them (pushed for approval), then tag report owners and approved accounts in comments under our report posts, and reply under owners' latest posts (Bluesky, Mastodon and YouTube here; X, Instagram, Threads, Facebook, LinkedIn and TikTok through the Mac's agent)",
	},
	{
		job: 'studentOutreach',
		cron: '45 10 * * *',
		gap: 26,
		what: "Student outreach (#3138): the curated student communities in engagement_communities, and each active one's weekly value post (the student trial offer only where its rules allow promotion) drafted; Carlos approves every student draft the first week after launch, then the Mac sends Reddit and LinkedIn ones as him within daily caps",
	},
	{
		job: 'emailMonthlySiteReport',
		cron: '45 7 1 * *',
		gap: 31 * 24 + 2,
		what: 'Monthly site report (real vs testing; #4356 #5158)',
	},
	{ job: 'emailMonthlyReviewReport', cron: '50 7 1 * *', gap: 31 * 24 + 2, what: 'Monthly URL review report' },
	{
		job: 'emailQuarterReviewReport',
		cron: '*/15 * * * *',
		gap: 1,
		what: 'Quarter-hour review report, only when a real person ran a review (#4234)',
	},
	{
		job: 'emailDailyCvLeadsReport',
		cron: '20 7 * * *',
		gap: 26,
		what: 'Daily real CV download/export/share leads (#4356)',
	},
	{
		job: 'emailWeeklyCvLeadsReport',
		cron: '25 7 * * 1',
		gap: 7 * 24 + 2,
		what: 'Weekly real CV download/export/share leads (#4356)',
	},
	{
		job: 'emailMonthlyCvLeadsReport',
		cron: '30 7 1 * *',
		gap: 31 * 24 + 2,
		what: 'Monthly real CV download/export/share leads (#4356)',
	},
	{ job: 'exportFirestoreWeekly', cron: '0 8 * * 0', gap: 7 * 24 + 2, what: 'Firestore backup' },
	{
		job: 'retentionSweep',
		cron: '30 9 * * 1',
		gap: 7 * 24 + 2,
		what: 'Retention (#3823 #4026): delete outreach rows 12 months after the last contact (declined or blocked people keep a stop-list stub), engagement posts 12 months, contact messages, ratings and bookings 24 months, unpaid fix requests 12 months, payment rows and coupon redemptions (and paid fix requests) on 1 January of the sixth year after the payment unless taxHold. A dry run until RETENTION_APPLY=on; counts only, in retention_runs',
	},
	{
		job: 'legalWatch',
		cron: '0 10 * * 1',
		gap: 7 * 24 + 2,
		what: "Legal watch (#4004): fetch each official page legal/clauses.json cites (up to 60, polite and slow), compare its text hash with last week's in legal_watch, and file ONE issue under #4004 listing what changed and the clauses that cite it. The first run only records baselines; a page that did not load is retried next week. It never edits the clauses, the sign-off or the legal page",
	},
	{
		job: 'placeDriftWatch',
		cron: '30 10 * * 1',
		gap: 7 * 24 + 2,
		what: 'Place ID drift (#5192): weekly Place Details for opted-in local sites vs owner-approved canonical NAP/hours in url_review_place_canonical; stores placeId, canonical and lastDiffKeys only; live Places calls only when PLACE_DRIFT_WATCH_LIVE=1',
	},
	{
		job: 'checkoutReconcile',
		cron: '15 9 * * *',
		gap: 26,
		what: 'Checkout reconcile (#3837): compare recent PayPal payment rows in url_reviews with PayPal captures; counts of matched / missing / amount / status diffs in checkout_reconcile_runs (no payer or event body). No-op when PayPal secrets are missing',
	},
	{
		job: 'opsWatchdog',
		cron: '10 8 * * *',
		gap: 26,
		what: 'Flag missed, failed or crashed jobs, and the system review (#2409): workflows failing on main with the cause from their logs and its fix, security alerts, stale PRs; Monday digest of budgets',
	},
	{
		job: 'opsCrashWatch',
		cron: '35 * * * *',
		gap: 2,
		what: 'Hourly crash watch (#5275): alert when a Firebase job wrote startedAt but never endedAt (OOM/timeout), including jarvisWatch itself, without waiting for the morning opsWatchdog',
	},
	{
		job: 'issueReportsScout',
		cron: '25 2,6,10,14,18,22 * * *',
		gap: 6,
		what: 'Issue-reports scout (#5248): poll open/autofix issue_reports, retry stalled @cursor launches, Learn into Jarvis',
	},
	{
		job: 'outreachQueueScout',
		cron: '15 11 * * *',
		gap: 26,
		what: 'Outreach queue scout (#5324): diagnose url_review_sweep/outreach waiting depth + ICP mix; alert when empty/low/company-skewed; Learn privately (GHA refill is outreach-queue-scout.yml)',
	},
	{
		job: 'remindOwnerReplies',
		cron: '0 9 * * 1-6',
		gap: 50,
		what: 'List owner replies still waiting for a decision, by email only with its switch on; the evening digest lists them too',
	},
	{ job: 'sendReviewNotes', cron: '0 10 * * 1-6', gap: 50, what: 'Follow-up notes to askers (REVIEW_NOTES_LIVE=1)' },
	{
		job: 'sendCsatReminders',
		cron: '15 10 * * 1-6',
		gap: 50,
		what: 'CSAT nudge 24–48h after a report mail when the asker has not rated yet (#3556)',
	},
	{
		job: 'sendCsatRecurrence',
		cron: '25 10 * * 2,4,6',
		gap: 50,
		what: 'Second CSAT nudge ~7d after report mail when remind did not land an answer (#3557)',
	},
	{
		job: 'outreachTrials',
		cron: '30 10 * * 1-6',
		gap: 50,
		what: 'Outreach trials (#3136): each ended 2-day trial gets its AFTER- code and its person moves on in outreach_people; the note to them goes out with REVIEW_NOTES_LIVE=1',
	},
	{
		job: 'sendOwnerNotices',
		cron: '0 11 * * 1-6',
		gap: 50,
		what: 'Owner notices for sites now on Live Reports (OWNER_NOTICES_LIVE=1)',
	},
	{
		job: 'dispatchFacebookQueue',
		cron: '7 11 * * *',
		gap: 26,
		what: 'Start the Facebook queue workflow (GitHub fires its own slot hours late)',
	},
	// GitHub Actions crons are UTC, as written in .github/workflows (06:41, 11:07, 08:23, 04:00, 05:00 and 01:00 Bogotá). GitHub
	// starts them hours late, so nothing that must happen at a set time hangs on them.
	{
		job: 'auto-live-reports.yml',
		host: 'github',
		cron: '41 11 * * *',
		gap: 8,
		what: 'Live Reports backup/drain slots (workflow also 13:17, 16:41, 20:17 UTC): cards + ≤12 social; same-day catch-up when since lags (#5153)',
	},
	{
		job: 'pagespeed-daily.yml',
		host: 'github',
		cron: '0 6 * * *',
		gap: 30,
		what: "PageSpeed on every sitemap page, mobile and desktop; safe fixes and Gemini's fixes for pages under 90 go to PRs (Jarvis merges the safe ones that score up on a 2 h countdown, the rest wait in Proposals) (#1978)",
	},
	{
		job: 'open-social.yml',
		host: 'github',
		cron: '13,43 * * * *',
		gap: 6,
		what: 'Post the slots that have come to Bluesky and Mastodon',
	},
	{
		job: 'reddit-live.yml',
		host: 'github',
		cron: '50 15 * * *',
		gap: 26,
		what: "Upload the Reddit app with the day's Live Reports (after each batch; this slot is the backup); the app posts and pins the batch in r/QALabLiveReports at 16:20 UTC",
	},
	{
		job: 'facebook-page.yml',
		host: 'github',
		cron: '7 16 * * *',
		gap: 24,
		what: 'Schedule the Facebook queue (started by dispatchFacebookQueue; this slot is the backup)',
	},
	{
		job: 'field-sweep.yml',
		host: 'github',
		cron: '23 13 * * *',
		gap: 50,
		what: 'Propose standout items from the field for the social hub (the owner approves them in admin)',
	},
	{
		job: 'scout-trending-drafts.yml',
		host: 'github',
		cron: '41 14 * * *',
		gap: 50,
		what: 'Trending-tag scout drafts (#3814): write assets/social/scout-drafts.json only (status draft, noPost); Jarvis Engagement review; never posts or auto-approves',
	},
	{
		job: 'tool-scout.yml',
		host: 'github',
		cron: '37 15 * * 3',
		gap: 8 * 24,
		what: 'Weekly tool scout (#3857): re-check every repo in .cursor/rules/tool-arsenal.mdc (gone, archived, license drift) and search GitHub per corner (B geo/agency, C secops, D design/social, A cyber) for new permissive repos; a draft PR with the report, nothing added to the arsenal or board without Carlos',
	},
	{
		job: 'repo-clone-scout.yml',
		host: 'github',
		cron: '17 14 * * 1',
		gap: 8 * 24,
		what: 'Weekly repo-clone scout (#4903 / #4988): Blindar fork and mimic radar; draft report and optional issues; learns on repo-clones',
	},
	{
		job: 'outreach-queue-scout.yml',
		host: 'github',
		cron: '20 11 * * *',
		gap: 26,
		what: 'Outreach queue scout refill (#5324 / #5293): daily diagnose + balanced refill from qa-lab-outreach when waiting is empty/low/company-skewed; Learn on outreach-queue',
	},
	{
		job: 'promoter-scout.yml',
		host: 'github',
		cron: '41 16 * * 4',
		gap: 8 * 24,
		what: 'Weekly promoter scout (#4151): discover worldwide directories, galleries, awards, launch boards, newsletters and communities that promote tools/sites/startups; enrich submit and contact paths; draft PR report — Carlos approves any outreach, nothing is sent automatically',
	},
	{
		job: 'branch-health.yml',
		host: 'github',
		cron: '23 */3 * * *',
		gap: 4,
		what: 'Branch-health monitor (#5094): classify open non-draft PRs (conflicts, red/queued required checks, stuck gates) + Pages deploy lag; sticky ops issue; optional refresh stale PRs (#2245) and Pages dispatch when apply=true — no auto-merge',
	},
	{
		job: 'agency-prospect-scout.yml',
		host: 'github',
		repo: 'kaanmuar/qa-lab-outreach',
		cron: '17 15 * * 1,3,5',
		gap: 60,
		what: 'Agency prospect scouts (#4638 / #4641): rotate underfilled metros, discover agencies, enrich pitches/emails, grow private master.csv (Sheets sync is local launchd). Nothing emailed — Carlos contacts from the live Sheet',
	},
	{
		job: 'hound-scouts.yml',
		host: 'github',
		cron: '17 */6 * * *',
		gap: 8,
		what: 'Inverse-funnel hound loop (#4599): intent hunts + queue (assets/social/hound-queue.json) and lead state machine (assets/social/hound-leads.json); human SLA triage via node scripts/hound-scouts/triage.js; soft preview links ?from=hound&lid= — never auto-send',
	},
	{
		job: 'buffer-media-scout.yml',
		host: 'github',
		cron: '47 */6 * * *',
		gap: 8,
		what: 'Buffer media scout (#4681): HEAD scheduled LinkedIn documents + ledger media failures; remedia stranded Pages /document/ PDFs via buffer-batch.yml; teaches Jarvis the Release/feed playbook (#4643 / #4679)',
	},
	{
		job: 'creative-intel.yml',
		host: 'github',
		cron: '15 14 * * 5',
		gap: 8 * 24,
		what: 'Friday creative-intel digest + held tip stubs as a draft PR for rewrite (#3558 / #3559); human gate, no Buffer auto-post',
	},
	{
		job: 'sweep-roundup.yml',
		host: 'github',
		cron: '29 14 * * 1',
		gap: 8 * 24,
		what: 'Draft the weekly neutral sweep round-up post (the owner approves it in Jarvis or admin)',
	},
	{
		job: 'sweep-seeds.yml',
		host: 'github',
		cron: '0 9 16 * *',
		gap: 32 * 24,
		what: 'Rebuild the country-sweep seeds from the CrUX top lists',
	},
	{
		job: 'domain-index.yml',
		host: 'github',
		cron: '0 10 16 * *',
		gap: 32 * 24,
		what: 'Rebuild the URL Review host suggestions from the CrUX and Tranco lists',
	},
];

// The quotas the schedule is sized to. Change a number here and in the env, not in the job.
const BUDGETS = {
	sweepPerDay: {
		env: 'SWEEP_PER_DAY',
		value: 96,
		why: '24 night ticks x 4 reviews (#1099). Review browser: 4 vCPU x ~100 s a review, ~2,900 a month, well past the ~450 the free tier covers. The finished-report re-run (#3458) shares this cap, one new review per site',
	},
	outreachPerDay: {
		env: 'OUTREACH_PER_DAY',
		value: 384,
		why: '96 ticks x 4 reviews (#2363); the lane only spends what scripts/sweep-outreach.js and peer groups queue, ~$0.01 a review in the review browser',
	},
	sweepConcurrency: {
		env: 'SWEEP_CONCURRENCY',
		value: 4,
		why: "Country-sweep reviews a tick runs at once (#3166), 1 to 4; each holds a review browser instance (reviewBrowser maxInstances 12: both lanes' 8 and a person's 3-way comparison)",
	},
	outreachConcurrency: {
		env: 'OUTREACH_CONCURRENCY',
		value: 4,
		why: 'Outreach-lane reviews a tick runs at once (#3166), 1 to 4; the per-day caps, not this, set the review browser bill',
	},
	watchPerDay: {
		env: 'WATCH_PER_DAY',
		value: 24,
		why: 'Scheduled watches (#1135): one passive review each in the review browser, daytime only; ~$0.01 a review. Pricing is TBD, so the cap, not a charge, bounds the spend',
	},
	ownerNoticesPerDay: {
		env: 'OWNER_NOTICES_PER_DAY',
		value: 15,
		why: 'Cold mail to strangers: keep sender reputation while bounces are unknown. The finished-report re-run mail (#3458) is separate: one note after the new report, only to an address we already wrote to',
	},
	rivalsPerDay: {
		env: 'RIVALS_PER_DAY',
		value: 4,
		why: 'Up to 2 web searches and 3 passive reviews a site; 20 night ticks fit 4 sites',
	},
	webSearchPerMonth: {
		value: 2000,
		why: 'Brave ~1,000 + Tavily 1,000 a month; the country sweep spends none, the rival sweep up to 8 a night',
	},
	sweepSocialPerBatch: { value: 2, why: 'Buffer and Facebook queues stay led by requested reviews' },
};

function job(name) {
	const row = JOBS.find((item) => item.job === name);
	if (!row) throw new Error('No ops schedule for ' + name);
	return row;
}

function cron(name) {
	return job(name).cron;
}

function budget(name, env) {
	const row = BUDGETS[name];
	const set = row.env && env ? Number(env[row.env]) : NaN;
	return set > 0 ? set : row.value;
}

// Longer than any job's timeout (rerunReviewFailures, 1800 s), so a start this old with no end is a run that crashed.
const CRASH_AFTER = 45 * 60000;
// A run that finished with a warning for this long counts as a problem (#3811).
const WARN_AFTER = 24 * H;

// What a job returned: a note string, or { note, warn: true } for a run that finished but could not do its work (#3811).
function outcome(result) {
	if (result && typeof result === 'object')
		return { note: typeof result.note === 'string' ? result.note : '', warn: !!result.warn };
	return { note: typeof result === 'string' ? result : '', warn: false };
}

// runs: { job: { startedAt, endedAt, ok, error } }. since: when the ledger started, so a new job is not "missed".
function overdue(runs, now, since) {
	const out = [];
	JOBS.filter((row) => row.host !== 'github').forEach((row) => {
		const run = (runs || {})[row.job];
		const limit = row.gap * H;
		if (
			run &&
			run.startedAt &&
			(!run.endedAt || run.startedAt > run.endedAt) &&
			now - Date.parse(run.startedAt) > CRASH_AFTER
		) {
			out.push({
				job: row.job,
				why:
					'started ' +
					run.startedAt +
					' and never finished: it crashed (out of memory or past its timeout) before it could record',
			});
			return;
		}
		if (!run || !run.endedAt) {
			if (now - Date.parse(since || new Date(now).toISOString()) > limit)
				out.push({ job: row.job, why: 'no run recorded' });
			return;
		}
		if (run.ok === false) out.push({ job: row.job, why: 'failed: ' + String(run.error || '').slice(0, 160) });
		else if (now - Date.parse(run.endedAt) > limit) out.push({ job: row.job, why: 'last ended ' + run.endedAt });
		// A job that ran but could not do its work (a rate-limited key) is a warning; after a day of it, a problem (#3811).
		else if (run.warn && run.warnSince && now - Date.parse(run.warnSince) > WARN_AFTER)
			out.push({ job: row.job, why: 'warning since ' + run.warnSince + ': ' + String(run.note || '').slice(0, 160) });
	});
	return out;
}

module.exports = { TIME_ZONE, JOBS, BUDGETS, CRASH_AFTER, WARN_AFTER, outcome, job, cron, budget, overdue };
