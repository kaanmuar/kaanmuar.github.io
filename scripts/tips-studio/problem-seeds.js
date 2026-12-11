/* Inverse-funnel problem seeds (#4581, #4683): wonder-first posts that name a real site pain, then invite a soft preview
   on qa-review.html — never a hard sell. Hooks align with scripts/hound-scouts/canon.json.
   Global seed idea lives in scripts/seed-slogan.js (clip end + invite).
     node scripts/tips-studio/build.js --source problem-seeds --batch problem-seeds-2026-12 --schedule-only --start 2026-12-05 --per-day 2 */

const { SITE, CATS, xPost } = require('./tips');
const { BRAND, tagLine } = require('../social-tags');
const lines = require('./caption-lines');
const { SLOGAN, uiEnd } = require('../seed-slogan');

const KIND = 'problem_seed';
const BATCH = 'problem-seeds-2026-12';
const CAMPAIGN = BATCH;
const GUIDE = SITE + '/qa-review.html';
const PROBLEM = { counter: 'Site problem', actionLabel: 'Worth a look' };
const UI = uiEnd();

const INVITE = SLOGAN.en.invite;
const OWN_LINE = { en: INVITE };

const SEEDS = [
	{
		id: 'seed-01-traffic-flat',
		seedId: 'seed_01',
		cat: 'Analytics',
		sku: 'full_report',
		title: ['Traffic is flat and', '*conversions slipped.*'],
		body:
			'After a redesign or a deploy, conversions often fall before rankings do. The usual suspects are a canonical that changed, tracking that fires twice, a hero that no longer states the offer, or a form that moved behind a slow script.',
		more:
			'Search Console can still show steady impressions while click-through drops — two different signals, both worth checking on the live page.',
		poll_options: ['Landing page UX', 'Search snippets & meta', 'Site speed', 'Tracking or redirects'],
		check: [
			['Canonical and redirects', 'One production URL per page', 'risk'],
			['Hero and CTA copy', 'Offer clear above the fold', 'risk'],
			['Analytics', 'One conversion event, one property', 'pass'],
		],
		tags: ['WebAnalytics', 'Conversion', 'SEO'],
	},
	{
		id: 'seed-03-geo-citations',
		seedId: 'seed_03',
		cat: 'GEO',
		sku: 'geo',
		title: ['AI answers cite rivals', '*but not you.*'],
		body:
			'ChatGPT, Perplexity and AI Overviews lean on pages they can quote: clear entity names, facts in plain HTML, consistent org schema, and llms.txt where you publish what may be summarized.',
		more: 'A page that only renders key facts after JavaScript may never enter the corpus models read on the first crawl.',
		check: [
			['View source', 'Facts visible without scripts', 'risk'],
			['About and product copy', 'Named entities, not slogans only', 'pass'],
			['llms.txt', 'Published if you invite AI use', 'risk'],
		],
		tags: ['GEO', 'AISearch', 'SEO'],
	},
	{
		id: 'seed-04-email-spam',
		seedId: 'seed_04',
		cat: 'Security',
		sku: 'email_dns',
		title: ['Outbound mail keeps', '*landing in spam.*'],
		body:
			'Cold outreach and even password resets fail when SPF, DKIM and DMARC disagree with the server that actually sends. Alignment matters more than adding a third tool.',
		more: 'A marketing subdomain that sends without DKIM while the root has strict DMARC is a common break after a domain migration.',
		check: [
			['SPF', 'Includes every sender', 'risk'],
			['DKIM', 'Signing matches From', 'risk'],
			['DMARC', 'Policy matches real mail', 'pass'],
		],
		tags: ['Email', 'DNS', 'Deliverability'],
	},
	{
		id: 'seed-05-mobile-bounce',
		seedId: 'seed_05',
		cat: 'Perf',
		sku: 'perf',
		title: ['Mobile users leave', '*before the hero loads.*'],
		body:
			'Bounce rate blamed on “bad traffic” is often LCP: a heavy hero image, render-blocking CSS, or third-party tags that run before the headline paints on a throttled phone.',
		more: 'Lab scores and field data diverge; CrUX is what most visitors actually feel over the last 28 days.',
		check: [
			['LCP element', 'Hero not blocked by fonts or tags', 'risk'],
			['Third-party weight', 'Chat and analytics deferred', 'risk'],
			['Field CrUX', '75th percentile on mobile', 'pass'],
		],
		tags: ['WebPerformance', 'CoreWebVitals', 'Mobile'],
	},
	{
		id: 'seed-06-a11y-buyers',
		seedId: 'seed_06',
		cat: 'A11y',
		sku: 'a11y',
		title: ['Buyers ask about WCAG', '*before you are ready.*'],
		body:
			'SaaS procurement questions land on keyboard traps, missing names on icons, contrast on secondary buttons, and forms without labels — not on overlay widgets.',
		more: 'Automated scans catch only part of WCAG; the rest shows up when someone tabs through checkout with a screen reader.',
		check: [
			['Keyboard', 'Tab order reaches every control', 'risk'],
			['Names', 'Icons and inputs labelled', 'pass'],
			['Contrast', 'Text on buttons and badges', 'risk'],
		],
		tags: ['Accessibility', 'WCAG', 'SaaS'],
	},
	{
		id: 'seed-08-security-headers',
		seedId: 'seed_08',
		cat: 'Security',
		sku: 'security_headers',
		title: ['Security questionnaires', '*want headers, not padlocks.*'],
		body:
			'HTTPS encrypts the wire; questionnaires ask for HSTS, a content-security-policy, X-Frame-Options or frame-ancestors, and Referrer-Policy — headers many teams never set on marketing sites.',
		more: 'Missing headers rarely break the site on day one; they show up when enterprise buyers run a probe.',
		check: [
			['Strict-Transport-Security', 'Present on HTTPS responses', 'risk'],
			['Content-Security-Policy', 'Or a staged report-only policy', 'risk'],
			['Clickjacking', 'frame-ancestors or X-Frame-Options', 'pass'],
		],
		tags: ['WebSecurity', 'HTTPS', 'DevOps'],
	},
	{
		id: 'seed-09-fix-five',
		seedId: 'seed_09',
		cat: 'QA',
		sku: 'fix_list_5',
		title: ['Thirty minutes,', '*five fixes max.*'],
		body:
			'When time is short, teams win by fixing what changes outcomes: broken canonicals, noindex left from staging, mixed content, a missing H1, and analytics firing before consent.',
		more: 'A ranked list beats another spreadsheet — if it comes from the same public pages buyers and crawlers see.',
		check: [
			['Indexation', 'No accidental noindex', 'risk'],
			['HTTPS', 'No mixed content on key templates', 'pass'],
			['Consent', 'Tags quiet until choice', 'risk'],
		],
		tags: ['QA', 'SEO', 'WebDev'],
	},
	{
		id: 'seed-11-compare-agencies',
		seedId: 'seed_11',
		cat: 'SEO',
		sku: 'compare_9',
		title: ['Choosing between stacks', '*without side-by-side facts.*'],
		body:
			'Agency pitches sound alike until you compare the same six areas on your URL and a rival’s: SEO, GEO, analytics, security, accessibility and speed on public pages — not slide decks.',
		more: 'One slow template on your domain can matter more than a competitor’s brand budget.',
		check: [
			['Same day', 'Both URLs reviewed with same rules', 'pass'],
			['Six areas', 'Scores comparable across sites', 'pass'],
			['Weakest area', 'Named before you sign', 'risk'],
		],
		tags: ['SEO', 'Competitive', 'WebDev'],
	},
	{
		id: 'seed-12-gsc-drops',
		seedId: 'seed_12',
		cat: 'SEO',
		sku: 'watch_gsc',
		title: ['Search Console drops', '*before rankings follow.*'],
		body:
			'Impressions can fall weeks before average position moves. Catching a deploy that broke structured data, a soft 404, or a redirect chain is cheaper when alerts fire on the crawl stats you already have.',
		more: 'Fixes that never get measured in GSC feel invisible even when the HTML is correct.',
		check: [
			['Index coverage', 'Spikes in excluded or error URLs', 'risk'],
			['Crawl stats', 'Sudden drop in requests', 'risk'],
			['After deploy', 'Compare week over week', 'pass'],
		],
		tags: ['SEO', 'SearchConsole', 'TechnicalSEO'],
	},
	{
		id: 'seed-13-agency-ci',
		seedId: 'seed_13',
		cat: 'QA',
		sku: 'agency_ci',
		title: ['Client launches need', '*QA that scales.*'],
		body:
			'Manual checklists do not survive ten client sites shipping on Fridays. A webhook that runs the same public-page checks before go-live catches staging robots, wrong canonicals and header gaps early.',
		more: 'CI that only runs unit tests never sees the noindex left on the production build artifact.',
		check: [
			['Pre-launch', 'Same script every client', 'pass'],
			['Staging vs prod', 'Canonical and robots differ on purpose', 'risk'],
			['Alerts', 'Slack or email on fail', 'pass'],
		],
		tags: ['QA', 'Agency', 'DevOps'],
	},
	{
		id: 'seed-16-demo-stall',
		seedId: 'seed_16',
		cat: 'Analytics',
		sku: 'full_report',
		title: ['Top-of-funnel is fine', '*but demos stalled.*'],
		body:
			'Plenty of visitors with flat demo bookings usually means on-page friction: slow first paint, vague hero copy, a form that errors on mobile, or trust signals buried below the fold.',
		more: 'Traffic quality and conversion design are different questions; both show up on the live URL.',
		poll_options: ['Slow load times', 'Unclear offer copy', 'Form & flow friction', 'Low trust signals'],
		check: [
			['Speed on mobile', 'Hero readable within a few seconds', 'risk'],
			['Offer clarity', 'Who it is for, in the H1', 'risk'],
			['Form', 'Completes on a real phone', 'pass'],
		],
		tags: ['Conversion', 'SaaS', 'WebPerformance'],
	},
	{
		id: 'seed-17-llms-skip',
		seedId: 'seed_17',
		cat: 'GEO',
		sku: 'geo',
		title: ['LLMs summarize rivals', '*and skip your facts.*'],
		body:
			'Category summaries reward structured entity facts: who you are, what you sell, where you operate, with the same wording in HTML, JSON-LD and your public llms guidance — not only in a PDF press kit.',
		more: 'Competitors with boring but explicit About pages often get quoted because models can cite a sentence.',
		check: [
			['Organization schema', 'Name and url match the page', 'pass'],
			['Plain sentences', 'Quotable facts, not keyword stacks', 'risk'],
			['Cross-links', 'Docs and pricing use the same names', 'risk'],
		],
		tags: ['GEO', 'AISearch', 'Content'],
	},
];

const TIPS = SEEDS.map((seed) => {
	const { check, ...rest } = seed;
	return Object.assign(
		{
			kind: KIND,
			pin: true,
			action: INVITE,
			visual: { type: 'check', items: check },
			actionLabel: PROBLEM.actionLabel,
			counter: PROBLEM.counter,
		},
		rest
	);
});

function link(platform, tip) {
	const q = new URLSearchParams({
		utm_source: platform,
		utm_medium: 'social',
		utm_campaign: CAMPAIGN,
		utm_content: tip.id,
	});
	if (tip.sku) q.set('utm_term', tip.sku);
	return GUIDE + '?' + q.toString();
}

function plainTitle(tip) {
	return tip.title.join(' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

function altFor(tip) {
	const parts = [PROBLEM.counter + ' card.', plainTitle(tip), tip.body];
	return parts.reduce((out, part) => (out.length + part.length + 1 <= 300 ? (out ? out + ' ' : '') + part : out), '');
}
TIPS.forEach((tip) => {
	tip.alt = tip.alt || altFor(tip);
});

function shortAction(tip) {
	return lines.actionLead(tip, 'lesson') + INVITE;
}

function captions(tip) {
	const head = plainTitle(tip);
	const lead = shortAction(tip);
	const preview = 'Soft preview: ' + link('linkedin', tip);
	const tags = (network) => tagLine(tip, network);
	const xBody = head + '\n\n' + tip.body.split('. ')[0] + '.\n\n' + INVITE;
	return {
		linkedin: [head, '', tip.body, '', lead, '', preview, '', lines.fairClose(tip), '', tags('linkedin')].join('\n'),
		x: xPost(xBody, link('x', tip), tags('x')),
		threads: xPost(xBody, link('threads', tip), tags('threads')),
		mastodon: xPost(xBody, link('mastodon', tip), tags('mastodon')),
		bluesky: xPost(xBody, link('bluesky', tip), tags('bluesky')),
		telegram: [head, '', tip.body, '', INVITE, '', preview, '', tags('telegram')].join('\n'),
		instagram: [head, '', tip.body, '', lead, '', lines.guideBio(tip), '', tags('instagram')].join('\n'),
		facebook: [head, '', tip.body, '', lead, '', link('facebook', tip), '', tags('facebook')].join('\n'),
		tiktok: head + ' ' + (SLOGAN[tip.lang] || SLOGAN.en).invite + ' ' + tags('tiktok'),
		youtubeTitle: (head + ' #Shorts').slice(0, 100),
		youtube: [tip.body, '', lead, '']
			.concat(
				tip.more ? [lines.didYouKnow(tip) + tip.more, ''] : [],
				'Soft preview: ' + link('youtube', tip),
				'',
				PROBLEM.counter + ' · QA-lab URL Review',
				'',
				tags('youtube')
			)
			.join('\n'),
	};
}

module.exports = {
	SITE,
	GUIDE,
	BRAND,
	CATS,
	KIND,
	BATCH,
	UI,
	OWN_LINE,
	TIPS,
	captions,
	link,
	plainTitle,
	xPost,
};