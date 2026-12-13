// Secret Manager secrets (firebase functions:secrets:set NAME). A function sees one in process.env only when
// its runWith or v2 options list it, so each list covers every secret its call path reads, helper modules
// included; a missing name reads as undefined at runtime. Firebase refuses to deploy a name that is also in
// functions/.env.
const MAIL = ['SENDGRID_API_KEY'];
// functions/github-app.js mints app tokens from the private key.
const GITHUB = ['GITHUB_APP_PRIVATE_KEY'];
const BROWSER = ['BROWSER_KEY'];
// What a review run calls: the headless browser, PageSpeed, CrUX, Web Risk, Places (the Google Business Profile
// check), the web search, and the phishing and malware lists (functions/url-review-threat-lists.js).
// PHISHSTATS_KEY stays optional in .env.example (#3291) until Secret Manager holds a live key under #3274.
const SCAN = [
	'BROWSER_KEY',
	'PAGESPEED_KEY',
	'CRUX_KEY',
	'WEBRISK_KEY',
	'PLACES_KEY',
	'BRAVE_SEARCH_KEY',
	'CLOUDFLARE_URLSCAN_TOKEN',
];
const SITE_TOKEN = ['REVIEW_VERIFY_KEY'];
const PAY = [
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
	'STRIPE_TEST_WEBHOOK_SECRET',
	'PAYPAL_CLIENT_SECRET',
	'PAYPAL_SANDBOX_CLIENT_SECRET',
];
const GEMINI = ['GEMINI_API_KEY'];
// jarvisExternal and the jarvis-sources table: GitHub, speed, money, social, safety, search, outreach and mailbox.
const GRAPH = ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'];
const JARVIS_SOURCES = [
	...GITHUB,
	'PAGESPEED_KEY',
	'CRUX_KEY',
	'WEBRISK_KEY',
	'BRAVE_SEARCH_KEY',
	'YOUTUBE_KEY',
	'INSTANTLY_API_KEY',
	'IMPROVMX_API_KEY',
	...GRAPH,
	...PAY,
];
const CLOUDFLARE = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ANALYTICS_TOKEN'];

const list = (...groups) => [...new Set(groups.flat())];

const BY_FUNCTION = {
	mail: list(MAIL),
	turnstile: list(['TURNSTILE_SECRET_KEY']),
	// submitGuardedForm kind=issue (#4877): Turnstile plus the app token that opens the board issue.
	turnstileWithGithub: list(['TURNSTILE_SECRET_KEY'], GITHUB),
	booking: list(MAIL, ['TURNSTILE_SECRET_KEY', 'GOOGLE_CALENDAR_CLIENT_SECRET']),
	mailWithGithub: list(MAIL, GITHUB),
	diagnoseReviewFailures: list(BROWSER),
	rerunReviewFailures: list(MAIL, SCAN, GEMINI),
	fileReviewFailureBugs: list(GITHUB),
	// urlRunScout (#5044): canary probe + soft preview; GitHub for the alert issue.
	urlRunScout: list(GITHUB, SCAN),
	// issueReportsScout (#4714 / #5248): GitHub app token for @cursor relaunch on stalled autofix.
	issueReportsScout: list(GITHUB),
	// legalWatch (#4004): the app token that files the issue under #4004 when a cited law page changed.
	legalWatch: list(GITHUB),
	// checkoutReconcile (#3837): PayPal capture compare against recent payment rows.
	checkoutReconcile: list(PAY),
	// threatFeeds (#3935): Cloudflare Radar attack traffic for the internal Jarvis cyber map (personal use only).
	threatFeeds: list(['CLOUDFLARE_API_TOKEN']),
	sweep: list(SCAN),
	// pastRerunReviews (#3458): same review browser as the sweep, plus SendGrid for the follow-up note.
	pastRerunReviews: list(SCAN, MAIL),
	// watchReviews (#1135): the review browser and its keys, plus SendGrid for the change alert.
	watchReviews: list(SCAN, MAIL),
	// placesProspects (#2120): Places Text Search for local-business prospects.
	prospects: list(['PLACES_KEY']),
	// placeDriftWatch (#5192): weekly Place Details for owner-canonical drift checks.
	placeDriftWatch: list(['PLACES_KEY']),
	// wordfenceFeed (#3086): the free Wordfence Intelligence key (wordfence.com, Account > Integrations).
	wordfenceFeed: list(['WORDFENCE_KEY']),
	// Gemini drafts answers for interested / other owner replies on the decide page (#3670).
	ownerReplies: list(MAIL, GEMINI, ['OWNER_REPLY_KEY']),
	// CERTSPOTTER_KEY (#3946): the paid Deep check reads certificate-transparency logs (scripts/set-certspotter-key.sh stores it).
	// FIREBASE_WEB_KEY (#3971): Identity Toolkit-only server key for desk/auth lookups (not the browser key).
	// Plain env (functions/.env), not secrets: URL_REVIEW_FIX_DIFF_ENQUEUE, URL_REVIEW_FIX_DIFF_VERIFY, URL_REVIEW_INDEXNOW_VERIFY_KEY, URL_REVIEW_INDEXNOW_CONTENT_GAP — see url-review-ops-flags.md (#4894, #5028).
	reviewUrl: list(MAIL, SCAN, SITE_TOKEN, PAY, GEMINI, [
		'PUBLISH_KEY',
		'QA_TEST_KEY',
		'TURNSTILE_SECRET_KEY',
		'QA_LAB_MCP_KEY',
		'CERTSPOTTER_KEY',
		'FIREBASE_WEB_KEY',
		'REVIEW_GSC_OAUTH_CLIENT_SECRET',
		'REVIEW_GSC_TOKEN_ENCRYPTION_KEY',
		'REVIEW_EVIDENCE_SECRET',
		// REVIEW_SHARE_SECRET is optional (#4830); url-review-share.js falls back to REVIEW_EVIDENCE_SECRET.
	]),
	reviewRun: list(MAIL, SCAN, SITE_TOKEN, ['QA_TEST_KEY', 'TURNSTILE_SECRET_KEY', 'QA_LAB_MCP_KEY']),
	reviewBrowser: list(BROWSER),
	jarvisReviewRun: list(SCAN, SITE_TOKEN),
	// fixRereview (#3102): the free re-review after a fix, then the before/after mail.
	fixRereview: list(MAIL, SCAN, SITE_TOKEN),
	// The daily briefing builds the geo source and its history, which read the short-link clicks (#3281).
	jarvisMail: list(MAIL, JARVIS_SOURCES, GEMINI, CLOUDFLARE),
	// Both load the whole snapshot for the live push (#2509), so they hold every secret its sources read, like jarvis;
	// a missing one would be cached as a failed source for every client.
	jarvisWatch: list(MAIL, JARVIS_SOURCES, BROWSER, GEMINI, CLOUDFLARE, [
		'GOOGLE_CALENDAR_CLIENT_SECRET',
		'CURSOR_API_KEY',
		'FIREBASE_WEB_KEY',
	]),
	jarvisCountdowns: list(MAIL, JARVIS_SOURCES, BROWSER, GEMINI, CLOUDFLARE, [
		'GOOGLE_CALENDAR_CLIENT_SECRET',
		'CURSOR_API_KEY',
		'FIREBASE_WEB_KEY',
	]),
	// jarvisGithub (#2526): the app token for the day docs and the run logs, Gemini for the diagnoses and the retro.
	// GITHUB_BUDGET_TOKEN (#3759): kaanmuar's own read-only token, for the budget copy when the Mac sleeps.
	jarvisGithub: list(MAIL, GITHUB, GEMINI, ['GITHUB_BUDGET_TOKEN']),
	// jarvisGithubHook (#2548): the secret GitHub signs the repo's workflow_run webhook with.
	jarvisGithubHook: list(['GITHUB_WEBHOOK_SECRET']),
	// jarvisLogPoll (#2810): the app token for the runs, issues and board moves it puts in Jarvis > Console.
	jarvisLogPoll: list(GITHUB),
	// jarvisIndexCheck and jarvisIndexPush (#2480): Brave's site: search, and Brave's form through the review browser.
	jarvisIndex: list(['BRAVE_SEARCH_KEY'], BROWSER),
	// A Gmail app password for the inbox qa@carlosandmunoz.com forwards to (functions/tiktok-business-watch.js).
	tiktokBusinessWatch: list(MAIL, GITHUB, ['QA_MAIL_APP_PASSWORD']),
	// functions/mailbox-graduate.js (#2382): Instantly accounts and campaigns, then a mail and a comment on #2379.
	mailboxGraduate: list(MAIL, GITHUB, ['INSTANTLY_API_KEY']),
	// The key in the webhook URL each ImprovMX alias posts to (functions/mail-inbound.js); an owner reply to qa@
	// mails the operator like ownerReplies does (#1899). Gemini drafts when that path files an interested reply (#3670).
	mailInbound: list(MAIL, GEMINI, ['MAIL_WEBHOOK_KEY']),
	// SendGrid Event Webhook ECDSA verification key (Mail Settings → Event Webhook → Signed Event Webhook) (#4666).
	sendgridEvents: list(['SENDGRID_WEBHOOK_PUBLIC_KEY']),
	// The daily canary mails canary@ through SendGrid (functions/mail-health.js, #1900).
	mailCanary: list(MAIL),
	// The engagement scout (#1988): Gemini reads the posts and drafts replies, YouTube search finds the videos, and
	// the reports go by mail. The poster (#1990) refreshes the YouTube channel's token through the calendar's OAuth
	// client; the Bluesky and Mastodon accounts are connected in Jarvis and kept in Firestore (engagement_private).
	engagement: list(MAIL, GEMINI, ['YOUTUBE_KEY', 'GOOGLE_CALENDAR_CLIENT_SECRET']),
	// The weekly report also opens the report replies' results ticket on the board (#2471).
	engagementWeekly: list(MAIL, GEMINI, GITHUB, ['YOUTUBE_KEY', 'GOOGLE_CALENDAR_CLIENT_SECRET']),
	// An approved YouTube comment goes out from the jarvis function at once, so it refreshes the same token.
	// CURSOR_API_KEY: the hourly watch polls Cursor cloud agents Jarvis started via the API (#2526); Hand to Cursor asks @cursor on GitHub for weekly usage (#3536).
	// FIREBASE_WEB_KEY: jarvis verifies the operator the same way reviewUrl/desk does (#3971).
	jarvis: list(MAIL, JARVIS_SOURCES, BROWSER, GEMINI, CLOUDFLARE, [
		'GOOGLE_CALENDAR_CLIENT_SECRET',
		'CURSOR_API_KEY',
		'FIREBASE_WEB_KEY',
	]),
};

const ALL = list(...Object.values(BY_FUNCTION));

module.exports = Object.assign({ ALL }, BY_FUNCTION);
