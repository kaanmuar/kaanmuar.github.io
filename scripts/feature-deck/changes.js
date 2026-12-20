// What changed in QA-lab URL Review, day by day (#3931). This file is the "What is new" part of the deck.
//
// To add a change: put it at the top of CHANGES. A new day gets a new entry with its own date; an existing day gets
// one more item. Then run `npm run deck` in scripts/feature-deck. The slides are made from this list, newest day first,
// six items per slide.
//
//   date   the day it shipped, YYYY-MM-DD (the slides show it as "19 Nov 2026")
//   title  optional slide title for that day (default: "Shipped 19 Nov 2026")
//   eg     optional one-line note shown under the first slide of that day
//   notes  optional speaker notes
//   items  one entry per change:
//            face  a face from assets/faces/badge (or icon: an emoji instead)
//            t     short name of the change, in plain words
//            d     one or two plain sentences: what it does and for whom
//
// Only put a change here once it is live. Words: no internal ticket numbers, no code names.
// Each item must trace to a commit on main that shipped it. Do not add items from plans or drafts.
// #4142 (in flight): lenient HTTP parser retry for bad CSP header line feeds — no visitor-facing deck line until live.
const CHANGES = [
	{
		date: '2026-12-20',
		items: [
			{
				face: 'a11y',
				t: 'Spanish and Portuguese posts on X',
				d: 'The review pages, the guide and llms.txt link @qaurlreview on X, where Spanish and Portuguese posts go. English, German, French and Italian stay on @qalaburlreview.',
			},
		],
	},
	{
		date: '2026-12-14',
		items: [
			{
				face: 'preview',
				t: 'Free first review stays at 20×2',
				d: 'Without payment the first full review can use up to 20 pages and 2 links deep; wider or deeper choices stay off until you pay. A second full review on the same browser also needs payment, a plan, or a free account.',
			},
		],
	},
	{
		date: '2026-12-12',
		items: [
			{
				face: 'export',
				t: 'Print and PDF stay light and readable',
				d: 'Saving a paid report as PDF keeps clear margins, hides on-screen chrome, and prints dark sections as light paper so scores, findings and the fix kit stay readable.',
			},
			{
				face: 'live',
				t: 'Site icons on Live Reports',
				d: 'Each Live Reports card shows the site’s own favicon or logo; letter initials appear only when the image is missing.',
			},
			{
				face: 'compare',
				t: 'Comparison prices and math',
				d: 'The page that puts URL Review next to other checkers now labels each vendor’s price with a dollar sign, refreshes rival list prices, and shows a bar chart of a yearly entry-tool stack versus buying all six of our fix packages once.',
			},
		],
	},
	{
		date: '2026-12-12',
		items: [
			{
				face: 'pages',
				t: 'What a review is, topic by topic',
				d: 'The facts card opens into short dropdowns for each topic, with Expand all and Collapse all, so you can skim the titles and open only what you need.',
			},
			{
				face: 'preview',
				t: 'First view free, reopen frosted',
				d: 'On a campaign run the finished report opens in full once, with one free print, export or share. Opening it again from Your Reviews stays frosted until that report is paid. Free and test accounts keep full access.',
			},
			{
				face: 'geo',
				t: 'Maps & local named on the product',
				d: 'URL Review now names Maps & local on the landing page, facts, and llms.txt: Google Business Profile parity with the site, Nearby rivals, and a Local fix pack from site facts—not a monthly local-SEO suite. Still six area scores.',
			},
			{
				face: 'cases',
				t: 'All twenty-one case layers on the ribbon',
				d: 'The scrolling strip on the review page now names every layer a review can propose, including media, analytics, commerce, forms, visual, platform and API.',
			},
		],
	},
	{
		date: '2026-12-12',
		items: [
			{
				face: 'geo',
				t: 'Find your business on Maps',
				d: 'On the homepage hero you can pick your listing from Google Maps; we read its public website link and run the same one-page soft preview, with Turnstile still on the run.',
			},
			{
				face: 'compare',
				t: 'Nearby rivals on local previews',
				d: 'When a soft preview or paid run ties to a Maps place ID, up to three nearby competitors with their own websites appear in natural competitors—hosts only, never copied listing text.',
			},
			{
				face: 'preview',
				t: 'Local unlock offers',
				d: 'Unpaid local reports show a 9 USD Local fix pack add-on, full-report copy that says the pack is included, and a compare line that names Maps Nearby rivals—not only BrightLocal.',
			},
			{
				face: 'fixkit',
				t: 'Local fix pack for Maps',
				d: 'On a paid review of a local business, copy LocalBusiness JSON-LD, an llms.txt stub, and a Maps-tagged website URL built from your site—not from Google Places.',
			},
			{
				face: 'preview',
				t: 'Maps category on soft preview',
				d: 'The free one-page preview can compare your Google Business Profile category with LocalBusiness schema on the site when Places is enabled — without saving profile text.',
			},
		],
	},
	{
		date: '2026-12-11',
		items: [
			{
				face: 'live',
				t: 'Home on qalabreview.com',
				d: 'QA-lab URL Review now lives at its own product site. Old review links on the personal site send you there, so the tool reads as a product—not a page on a CV.',
			},
			{
				face: 'preview',
				t: 'Product chrome, not a suite menu',
				d: 'The review header keeps Your reviews, Social, and the tour. Suite, CV, and lab shortcuts, plus the 3D explorer and cyber map hero links, are out of the way. The comparison page now ends with legal, accessibility, and copyright.',
			},
		],
	},
	{
		date: '2026-12-10',
		items: [
			{
				face: 'live',
				t: 'Live review page controls',
				d: 'The run-in-progress view has clearer form controls, a steadier hero column, and a score that counts up as findings land so the layout does not jump while you watch.',
			},
			{
				face: 'export',
				t: 'Agency outcome brief',
				d: 'Team and Pro accounts can open a print-ready brief with Search Console and index context, passive cyber signals, and owner-proof scope — plus tidier PDF layout and a one-click client summary.',
			},
			{
				face: 'fixkit',
				t: 'Re-check fixes from captured evidence',
				d: 'The desk re-verifies fixes with saved browser evidence and index pings, plus packs for common non-cyber findings; loop status shows in the UI.',
			},
			{
				face: 'sec',
				t: 'Owner-proof scope on the report',
				d: 'After you prove you own a site, chips show which deeper probes your proof unlocked and when verification was recorded, so handoffs make the extra scope obvious.',
			},
			{
				face: 'summary',
				t: 'Findings that matter rise to the top',
				d: 'Rules that tend to fire on almost every site are demoted in the list so rarer or site-specific problems stay easier to spot first.',
			},
		],
	},
	{
		date: '2026-12-09',
		items: [
			{
				face: 'login',
				t: 'Loading state on your reviews',
				d: 'When you open your account page, a spinner shows while saved reviews load, so accounts with a long history are not left staring at a blank panel.',
			},
			{
				face: 'login',
				t: 'Steady review cards',
				d: 'Saved-review cards on your account page no longer tilt when you move the mouse over them.',
			},
			{
				face: 'browser',
				t: 'Browser evidence on watch lanes',
				d: 'SEO, geography, privacy, forms, and media watches can attach saved browser evidence, including large stored downloads, with safer links and size limits.',
			},
			{
				face: 'hack',
				t: 'Face chips on cyber watch lines',
				d: 'Passive cyber watch rows show a badge face per kind so you can see which external checks are active.',
			},
			{
				face: 'compare',
				t: 'Staging run against production',
				d: 'Optional live baseline on a staging URL compares scores and findings against the production address you name.',
			},
		],
	},
	{
		date: '2026-12-08',
		items: [
			{
				face: 'browser',
				t: 'Eight looks for the live review',
				d: 'Each URL review run picks one Live Arena look at random: Lab, Console, Situation Room, SIGINT Wall, Caseboard, Prism Bench, Monolith Stack, or Crystal Lattice — all driven by the real review log.',
			},
			{
				face: 'export',
				t: 'Executive or technical evidence PDF',
				d: 'When you download attack-source evidence, choose a short executive summary for leadership or the full technical pack auditors expect. The control-framework view stays the same.',
			},
			{
				face: 'bulk',
				t: 'Bigger bulk queue for agency accounts',
				d: 'Watch-pilot and Team or Pro accounts can paste up to fifteen https addresses per bulk review, with a clearer done count on each row. When the batch finishes, Team and Pro accounts can download a multi-site CSV from the same finished reports.',
			},
		],
	},
	{
		date: '2026-12-07',
		eg: 'Owner-proven sites get deeper security probes; everyone gets TLS, leaked-key, subdomain and control-map checks.',
		items: [
			{
				face: 'export',
				t: 'Fix verification on re-scan',
				d: 'When you run another review of the same site, the report shows which problems are resolved, still open, regressed, or new — and you can copy a plain-language summary for your client.',
			},
			{
				face: 'export',
				t: 'One summary sheet for all your client sites',
				d: 'Team and Pro accounts can download a single CSV or PDF that lists every site they watch, or their recent paid reports, with score, date and the number of serious findings. The PDF carries your company name and logo when you have set them.',
			},
			{
				face: 'tls',
				t: 'OCSP stapling and IPv6 in the TLS check',
				d: 'A review now says whether the certificate came with an OCSP staple when the server advertises a responder, and whether an IPv6 address for the host answers with the same TLS version as IPv4 when the runner can reach it.',
			},
			{
				face: 'login',
				t: 'Pay first, then sign in for the full report',
				d: 'On a soft preview, Unlock full report for US$29 opens Starter checkout before terms or Google sign-in. After payment, the same run continues into the full crawl so agencies can buy before they log in.',
			},
			{
				face: 'sec',
				t: 'Watch pilot expiry reminders',
				d: 'If you are on a complimentary watch pilot, you get a short reminder before it ends so you can keep watching or step back to the free three-site cap. Pricing is still open.',
			},
			{
				face: 'sec',
				t: 'Watch alert rules by category',
				d: 'On each watched site you can pick which changes mail you—secrets, takeover, TLS, payment scripts or score drops—and whether risk findings count or only fails. Quieter digests; history still records everything.',
			},
			{
				face: 'export',
				t: 'Share a read-only report link',
				d: 'On a finished report you can mint a read-only link that expires in 7 or 30 days, copy it for a client or developer, and revoke it later. Shared views strip operator notes; they never unlock edits or payments.',
			},
			{
				face: 'sec',
				t: 'Watch pilot for people on the waitlist',
				d: 'When you hit the free three-site watch cap, joining the waitlist can invite a complimentary pilot with a higher site limit. Pricing stays open; the pilot is for feedback, not a paid plan.',
			},
			{
				face: 'export',
				t: 'OWASP Top 10:2025 evidence view',
				d: 'The paid evidence download has an OWASP Top 10:2025 view that points the checks we already run at the themes they touch and marks the rest as not visible from outside; it is a pointer list, never a rating or certification.',
			},
			{
				face: 'export',
				t: 'ARTEX / FBI FLASH evidence view',
				d: 'The paid evidence download can focus on themes from the FBI’s ARTEX advisory: peripheral hosts, public credentials, CORS and redirects, chatbots, TLS and scripts. It maps checks we already run, says what we cannot see inside your network, and never claims you are certified or safe from agentic attacks.',
			},
			{
				face: 'ai',
				t: 'Chatbot safety checks when you prove ownership',
				d: 'When you prove you own the site, a review runs a fixed set of chatbot probes—human handoff, repeat answers, policy refusals and prompt-injection resistance—and reports which ones the bot failed, without changing the live chat.',
			},
			{
				face: 'sec',
				t: 'CORS and open-redirect checks when you prove ownership',
				d: 'After you prove you own the site, a review looks for open CORS that lets other sites read private responses and for redirects that send visitors to a chosen address. Findings stay off shared and unpaid views.',
			},
			{
				face: 'sec',
				t: 'Payment-page scripts for PCI evidence',
				d: 'A review now lists the scripts that load on payment and checkout pages, notes which lack an integrity check, and maps them to PCI DSS 6.4.3 and 11.6.1 so owners and auditors can see what runs where money moves.',
			},
			{
				face: 'export',
				t: 'Evidence PDF for one framework',
				d: "The evidence download on a paid report now has a picker: NIS2, GDPR, PCI DSS, cyber insurance or all of them. The PDF and its JSON pack then list only that framework's controls. It still says it is not an audit or a statement of compliance.",
			},
			{
				face: 'tls',
				t: 'TLS versions, ciphers and DNSSEC in the security check',
				d: 'A review now says which TLS version and cipher the site picks, whether it still accepts TLS 1.0 or 1.1, whether its key exchange is post-quantum, whether HSTS is ready for preload and whether DNSSEC is on or broken, with server lines to fix it.',
			},
			{
				face: 'exposed',
				t: 'Leaked keys in pages and scripts',
				d: 'The review now spots secret keys and tokens left in public pages and in the scripts they load, such as payment, AI, cloud, chat, email and code-hosting keys. The report names the key type and where it was seen, never the key. Keys meant to be public are listed as a note, not a leak.',
			},
			{
				face: 'sec',
				t: 'Subdomains someone could take over',
				d: 'A review now reads your subdomains from public certificate logs and checks their DNS. It flags any that still point at a deleted or unclaimed service, such as an old GitHub Pages site, Heroku app or S3 bucket, and says to remove the record or reclaim the service.',
			},
			{
				face: 'export',
				t: 'Control map for auditors and insurers',
				d: 'The paid evidence PDF and JSON pack now add a page that points NIS2, GDPR, PCI DSS and common cyber-insurance questions at the checks we ran: what each check shows, what it cannot show, and the sources and dates used. It never claims compliance, and MFA is always marked as not checkable.',
			},
		],
	},
	{
		date: '2026-12-05',
		items: [
			{
				face: 'summary',
				t: 'Wider and deeper reviews, in menus',
				d: 'Pages, depth and language are dropdowns now. You can ask for up to 200 pages and 10 links deep, and some review reasons open a short extra field or note.',
			},
			{
				face: 'a11y',
				t: 'Accessibility gaps grouped by selector',
				d: 'When automated WCAG checks find many similar issues, the report now rolls them up by CSS selector (or by role and name when there is no selector). Each group shows how many elements match and a few examples, so remediation teams can ticket one fix at a time.',
			},
			{
				face: 'summary',
				t: 'Mute or defer a finding',
				d: 'Signed-in owners can mark a finding as won’t fix or mute it for this site. Muted findings drop off your report lists on later reviews; scores stay the same.',
			},
			{
				face: 'export',
				t: 'Attack evidence as SARIF for pipelines',
				d: 'On a paid report with attack-source findings, downloading the evidence PDF also saves a SARIF file next to the JSON pack, with the same rows and site link, for security tools and auditors.',
			},
			{
				face: 'history',
				t: 'Watch a site from your account',
				d: 'Signed-in owners can schedule a daily or weekly re-review of up to three sites and get one email only when the new run is worse than the last.',
			},
			{
				face: 'privacy',
				t: 'Consent proof on analytics findings',
				d: 'On a paid report, analytics and consent findings can show a before-and-after table from the browser pass: which trackers sent requests and which cookies appeared before any choice, and what still fired after Reject.',
			},
		],
	},
	{
		date: '2026-12-04',
		items: [
			{
				face: 'verdicts',
				t: 'Each finding says how sure it is',
				d: 'Every open finding now carries a small label next to its severity: confirmed, likely or heuristic. Confirmed means a threat list or a direct check proves it. Heuristic means an inference that may be wrong. Scores do not change.',
			},
			{
				face: 'summary',
				t: 'Tell us when a finding is wrong',
				d: 'Signed-in owners can mark a finding as not accurate or helpful right on the report. Only the finding type and a scrambled site code are kept, never your email, so the checks can be tuned.',
			},
			{
				face: 'fixfirst',
				t: 'Fix first on the report',
				d: 'A paid report opens with a short Fix first list: the top open findings in plain words, with effort and a path to ask or buy a fix.',
			},
			{
				face: 'history',
				t: 'Since your last review',
				d: 'A paid re-review of the same site shows overall and per-area score changes, plus how many findings were fixed or newly opened since the previous run.',
			},
			{
				face: 'export',
				t: 'Attack evidence as a JSON pack',
				d: 'On a paid report with attack-source findings, downloading the evidence PDF also saves a structured JSON pack with the same rows, sources, and integrity hashes for auditors and security buyers.',
			},
		],
	},
	{
		date: '2026-12-01',
		items: [
			{
				face: 'seo',
				t: 'Scout invites open a free site check',
				d: 'A tracked invite from the growth scout can open URL Review and run the free soft preview once, so you see the same first-look gauges a visitor would without making an account.',
			},
		],
	},
	{
		date: '2026-11-26',
		items: [
			{
				face: 'login',
				t: 'Search Console on your account',
				d: 'On the reviews account page, signed-in owners can connect Google Search Console read-only, pick a property, and see which site is bound—when the service is enabled on that deployment.',
			},
			{
				face: 'seo',
				t: 'Connect Search Console from the report',
				d: 'When a review has no Search Console data yet, the GEO section explains how to connect it in your account so decay and cannibalization checks can use your real query rows.',
			},
			{
				face: 'mail',
				t: 'Watch and delta emails explained on the report',
				d: 'Primary reports now note that continuous watch in your account can email score and outcome deltas on later reruns—without claiming watch is already on.',
			},
		],
	},
	{
		date: '2026-11-24',
		eg: 'Outcome packs turn a finding into a sales, marketing, engagement or security next step on the report.',
		items: [
			{
				face: 'fixkit',
				t: 'Rival prices on three fix packages',
				d: 'While launch prices last, accessibility, SEO meta, and performance packages on a paid report name what similar tools charge, in all six languages.',
			},
			{
				face: 'ai',
				t: 'Landing hero leads with AI and local',
				d: 'The URL Review start page headline in all six languages now asks whether AI search can read and cite your site and whether your local profile matches it. The security checkup stays in the paragraph below the headline.',
			},
			{
				face: 'login',
				t: 'One clear buy on an unpaid report',
				d: 'On a stored report you have not paid for yet, the 5 USD fix list is now the only big button. The full report sits in one line underneath, and local-business reports also name the 9 USD competitor compare.',
			},
			{
				face: 'tools',
				t: 'Freelancer pass vs audit subscriptions',
				d: 'On the account pass card and the Freelancer pay page, one line names SE Ranking Core and Ahrefs Lite monthly prices next to the 29 USD pass. Team and Pro are unchanged.',
			},
			{
				face: 'health',
				t: 'Outcome packs on the health strip',
				d: 'When a review finds open issues, the unpaid report’s health area shows short commerce, marketing, engagement and security packs with a clear next step—so owners see the business cost of leaving a failure open.',
			},
			{
				face: 'a11y',
				t: 'Live keyboard Tab walk',
				d: 'On the lab and review pages, an optional Tab walk follows real focus moves and reports when a modal or dialog lets Tab escape the trap.',
			},
			{
				face: 'a11y',
				t: 'Accessibility checklist IDs on findings',
				d: 'Accessibility findings can carry ACT, RGAA, eMAG and related checklist IDs so auditors can map a result to the standard they already use.',
			},
			{
				face: 'tls',
				t: 'Clearer “site did not answer” wording',
				d: 'When TLS opens but the site stays silent, or a handshake aborts on the site’s side, the report says so in plain words instead of sounding like our scanner failed.',
			},
			{
				face: 'a11y',
				t: 'Accessibility statement links under Help',
				d: 'Links to accessibility statements stay on help-style paths so they are easy to find and are not mixed into marketing pages.',
			},
			{
				face: 'preview',
				t: 'Report sheet stays solid when open',
				d: 'Opening a report no longer leaves a see-through sheet under the golden look—the content stays readable.',
			},
		],
	},
	{
		date: '2026-11-21',
		eg: 'The deck stays current by itself: a PR that changes URL Review must update this list, or say why not.',
		items: [
			{
				face: 'a11y',
				t: 'Keyboard-order checks on the start page',
				d: 'The accessibility section now reads the start page’s HTML for keyboard traps and odd tab order: positive tabindex, controls cut out of Tab, click-only elements, modals with nothing to focus or close, inert misuse, hidden-but-focusable controls and unnamed links or buttons. It says what the HTML shows and asks a person to confirm.',
			},
			{
				face: 'targeted',
				t: 'Incident-response playbooks',
				d: 'Paid “Was it targeted?” reports show step-by-step playbooks on the page and in the PDF—identify, contain, fix, recover and learn—in English, Spanish and French (German, Italian and Portuguese show English for now), adapted from CERT Société Générale with credit.',
			},
			{
				face: 'export',
				t: 'Trust grade on the report card',
				d: 'The picture card that goes with a public report on social networks now shows the trust grade letter and points when the report has them.',
			},
			{
				face: 'tools',
				t: 'Deck stays current automatically',
				d: 'Every URL Review change must update this list in the same PR, or say deck: skip. A daily check opens an issue when main moves and the deck does not.',
			},
			{
				face: 'legal',
				t: 'Retention cleanup spelled out',
				d: 'The legal and privacy pages now say how long each kind of record is kept, and that the weekly delete job is still in a dry run—it only counts what would be removed until automatic deletion is turned on.',
			},
		],
	},
	{
		date: '2026-11-20',
		items: [
			{
				face: 'bulk',
				t: 'Bulk list checks addresses',
				d: 'The list box guesses the right page for each address and checks for address typos, the same way the one-URL box does.',
			},
		],
	},
	{
		date: '2026-11-19',
		eg: 'Attack findings are private. They never appear on Live Reports or in shared links.',
		notes: 'The attack items are live. The owner notice and evidence PDF are on paid reports only.',
		items: [
			{
				face: 'targeted',
				t: '“Was it targeted?”',
				d: 'A new paid section: hosting country, attack and bug sources, severity, and which sources were read or skipped.',
			},
			{
				face: 'exploit',
				t: 'Deep attack-source check',
				d: 'A one-off US$19 add-on on a paid report. It reads certificate logs and attack news for the domain, then adds them to the report and PDF.',
			},
			{
				face: 'live',
				t: 'Threat check in the progress bar',
				d: 'A new stage shows when the public attack lists are read.',
			},
			{
				face: 'login',
				t: 'Attack switch and consent line',
				d: 'Turn the attack and exploit checks off on the form. The line names what leaves the service.',
			},
			{ face: 'export', t: 'Evidence PDF', d: 'Paid reports: a downloadable proof file for each attack finding.' },
			{
				face: 'mail',
				t: 'Owner notice offer',
				d: 'Paid reports: send a critical attack finding to the site owner, in one click.',
			},
			{
				face: 'ai',
				t: 'Passive AI-readiness checks',
				d: 'llms.txt, the AI catalog file, a WebMCP check and a plain-text probe. We only look; we change nothing.',
			},
			{
				face: 'health',
				t: 'A badge for every section',
				d: 'Fifty faces: each report heading and finding area has its own.',
			},
			{ face: 'history', t: 'Follow-up box visible', d: 'On the review pages, unticked, naming the launch offer.' },
			{
				face: 'legal',
				t: 'Stop link in every follow-up note',
				d: 'In six languages, the only way to stop is the stop link.',
			},
			{
				face: 'privacy',
				t: 'Legal page checked',
				d: 'The privacy and disclaimers page was checked against the official texts, and it lists the attack sources.',
			},
			{ face: 'log', t: 'Unpaid fix requests', d: 'Kept 12 months after the last change. Paid ones are kept.' },
			{
				face: 'bulk',
				t: 'Bulk review is easier to start',
				d: 'Free-run accounts can start a batch. The form is checked before Start, and progress shows from the moment Start is pressed.',
			},
			{
				face: 'sec',
				t: 'Security contact file and trust grade',
				d: 'Checks the site’s security.txt file and gives a trust grade, with a ready-to-paste header fix.',
			},
			{
				face: 'sec',
				t: 'Script safety checks',
				d: 'Passive checks: a weak Content Security Policy, scripts that match known-bad code, and third-party scripts with no integrity check.',
			},
			{
				face: 'perf',
				t: 'Carbon, head order and request waterfall',
				d: 'Estimates the page’s carbon footprint, checks the order of tags in the page head, and draws the request waterfall.',
			},
			{
				face: 'seo',
				t: 'Page links and near-copy pages',
				d: 'Across the pages a review opened (at least five), finds pages with few links in and pages with near-identical text.',
			},
		],
	},
	{
		date: '2026-11-18',
		items: [
			{
				face: 'mail',
				t: 'DMARC advice reads reports first',
				d: 'The fix now says to check your aggregate reports before raising the enforcement percentage.',
			},
			{
				face: 'sec',
				t: 'Content Security Policy in meta tags',
				d: 'The policy check now also reads a policy set in a meta tag.',
			},
		],
	},
	{
		date: '2026-11-17',
		items: [
			{
				face: 'bulk',
				t: 'Bulk URL reviews: paste or file',
				d: 'Signed in, paste a list or upload a file. The sites are reviewed one after another as one batch.',
			},
			{
				face: 'history',
				t: 'Batches on your account page',
				d: 'Your account page lists your bulk batches and reopens any of them.',
			},
		],
	},
	{
		date: '2026-11-16',
		items: [
			{
				face: 'compare',
				t: 'Before and after on re-reviews',
				d: 'A re-review shows a before-and-after badge against the run before.',
			},
			{
				face: 'cases',
				t: 'Verified-passing sample test',
				d: 'A generated Playwright sample that passes gets a verified badge.',
			},
			{
				face: 'cases',
				t: 'Runnable test scripts',
				d: 'Some security, function and accessibility test cases now come with a runnable script instead of a stub.',
			},
			{
				face: 'summary',
				t: 'Rate your report',
				d: 'After a review, rate it with stars, a recommend score and an optional quote. A reminder follows.',
			},
			{ face: 'tools', t: 'Full Stack bundles', d: 'Starter at US$29 and Complete at US$99, per review run.' },
			{
				face: 'tools',
				t: 'AI assistant connector',
				d: 'AI assistants can preview a site and read a report through the QA-lab connector.',
			},
		],
	},
	{
		date: '2026-11-15',
		items: [
			{
				face: 'preview',
				t: 'Free one-page preview',
				d: 'Paste a site for a one-page preview with scores. Sign in to unlock the full crawl. Quotas apply.',
			},
			{ face: 'linked', t: 'Shared reports show scores', d: 'Shared and anonymous reports now show the scores.' },
			{
				face: 'response',
				t: 'Harder sites get a real-browser retry',
				d: 'Sites that reset the connection, hang up, loop redirects or set cookies now get a review through a real browser.',
			},
		],
	},
];

module.exports = { CHANGES };
