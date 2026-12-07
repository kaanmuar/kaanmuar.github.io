/* Inverse-funnel problem seeds, second batch (#4683): unused canon hooks from scripts/hound-scouts/canon.json
   (seed_02, 07, 10, 14, 15, 18, 19, 20) after problem-seeds-2026-12. Same wonder-first → soft preview shape.
     node scripts/tips-studio/build.js --source problem-seeds-b --batch problem-seeds-2026-12b --start 2026-12-11 --per-day 2 */

const { SITE, CATS, xPost } = require('./tips');
const { BRAND, tagLine } = require('../social-tags');
const lines = require('./caption-lines');
const { SLOGAN, uiEnd } = require('../seed-slogan');

const KIND = 'problem_seed';
const BATCH = 'problem-seeds-2026-12b';
// Pinned so the hand-filled i18n.json keeps each clip in the language it was translated for.
const LANG_OFFSET = 10;
const CAMPAIGN = BATCH;
const GUIDE = SITE + '/qa-review.html';
const PROBLEM = { counter: 'Site problem', actionLabel: 'Worth a look' };
const UI = uiEnd();
const INVITE = SLOGAN.en.invite;
const OWN_LINE = { en: INVITE };

const SEEDS = [
	{
		id: 'seed-02-gsc-clicks',
		seedId: 'seed_02',
		cat: 'SEO',
		sku: 'seo_meta',
		title: ['Impressions climb,', '*clicks stay near zero.*'],
		body:
			'Search Console can show a healthy impression line while the blue link loses the click. Titles that match the page in the browser often fail in the SERP: truncated titles, vague meta descriptions, or a brand name that eats the offer.',
		more: 'A title that looks fine in the tab can still lose to a rival who put the benefit in the first 40 characters.',
		check: [
			['Title length', 'Offer readable before truncation', 'risk'],
			['Meta description', 'One clear next step', 'risk'],
			['SERP preview', 'Matches what the page delivers', 'pass'],
		],
		tags: ['SEO', 'SearchConsole', 'CTR'],
	},
	{
		id: 'seed-07-tls-chains',
		seedId: 'seed_07',
		cat: 'Security',
		sku: 'tls_redirects',
		title: ['After the domain move,', '*HTTP and HTTPS still fight.*'],
		body:
			'Migrations leave mixed content, www/non-www hops, and chains that burn crawl budget. Buyers hit an insecure interstitial; crawlers follow three redirects before the canonical finally answers.',
		more: 'A single extra hop on every request is quiet SEO bleed — ranks slip without a content change.',
		check: [
			['HTTP to HTTPS', 'One hop, 301, to the canonical host', 'risk'],
			['www vs apex', 'One host wins everywhere', 'risk'],
			['Mixed content', 'No http:// assets on key templates', 'pass'],
		],
		tags: ['HTTPS', 'Redirects', 'TechnicalSEO'],
	},
	{
		id: 'seed-10-soft-preview',
		seedId: 'seed_10',
		cat: 'QA',
		sku: 'soft_preview',
		title: ['Before a full cleanup,', '*see the public page.*'],
		body:
			'Teams argue from screenshots and staging. A soft preview of the live URL shows what gauges and the top finding look like to anyone — no account, no commit to a cleanup plan yet.',
		more: 'The gap between “looks fine to us” and the public URL is usually visible in under a minute.',
		poll_options: ['Speed & core web', 'SEO & AI visibility', 'Email DNS & security', 'Full stack check'],
		check: [
			['Live URL', 'Same host buyers and crawlers hit', 'pass'],
			['Top finding', 'Named before a long audit', 'pass'],
			['Next step', 'Unlock only if the preview earns it', 'risk'],
		],
		tags: ['QA', 'URLReview', 'WebDev'],
	},
	{
		id: 'seed-14-mcp-auth',
		seedId: 'seed_14',
		cat: 'QA',
		sku: 'mcp',
		title: ['AI agents in the IDE', '*ship blind without a URL check.*'],
		body:
			'MCP wiring fails on auth scopes, schema drift, and tools that never see the deployed page. A preview_url step before merge catches what unit tests never load: the public HTML, headers and robots the agent just changed.',
		more: 'An agent that only reads the repo will green-light a noindex left on the production build.',
		check: [
			['preview_url', 'Runs against the public origin', 'pass'],
			['Auth scopes', 'Least privilege for each tool', 'risk'],
			['Schema', 'Tool inputs match what the server exposes', 'risk'],
		],
		tags: ['MCP', 'DevTools', 'QA'],
	},
	{
		id: 'seed-15-full-stack',
		seedId: 'seed_15',
		cat: 'QA',
		sku: 'full_stack',
		title: ['New product page,', '*one pre-launch pass.*'],
		body:
			'Launch day needs speed, SEO, headers and DNS checked together — not five tools and a spreadsheet. One public-page pass names what blocks ship versus what can wait a week.',
		more: 'Tool soup leaves the same gap: nobody owned the live URL the morning traffic arrived.',
		check: [
			['Speed and SEO', 'LCP and titles on the new template', 'risk'],
			['Headers and TLS', 'HTTPS and security headers set', 'risk'],
			['DNS and mail', 'SPF/DKIM if the page sends mail', 'pass'],
		],
		tags: ['Launch', 'QA', 'WebDev'],
	},
	{
		id: 'seed-18-txn-mail',
		seedId: 'seed_18',
		cat: 'Security',
		sku: 'email_dns',
		title: ['Password resets land', '*in Promotions or spam.*'],
		body:
			'Transactional mail fails when the From domain, DKIM selector and DMARC policy disagree — often after an ESP change or a new subdomain for receipts. Users never see the reset; support tickets rise instead.',
		more: 'Marketing can look fine while auth and invoice mail quietly fail alignment checks.',
		check: [
			['From domain', 'Matches the DKIM signing domain', 'risk'],
			['DMARC', 'Policy covers transactional hosts', 'risk'],
			['ESP change', 'SPF includes the new sender', 'pass'],
		],
		tags: ['Email', 'Deliverability', 'DNS'],
	},
	{
		id: 'seed-19-third-party',
		seedId: 'seed_19',
		cat: 'Perf',
		sku: 'perf',
		title: ['Chat and analytics', '*ate the page score.*'],
		body:
			'Third-party tags often run before the hero paints. Chat widgets, pixels and tag managers stack on mobile until LCP and INP fall — then bounce gets blamed on “bad traffic.”',
		more: 'Deferring or loading tags after consent recovers more field score than compressing another JPEG.',
		check: [
			['Tag order', 'First-party content before chat', 'risk'],
			['Consent', 'Marketing tags quiet until choice', 'risk'],
			['Field CrUX', 'Mobile 75th percentile after change', 'pass'],
		],
		tags: ['WebPerformance', 'ThirdParty', 'CoreWebVitals'],
	},
	{
		id: 'seed-20-a11y-quick',
		seedId: 'seed_20',
		cat: 'A11y',
		sku: 'a11y',
		title: ['Keyboard and contrast', '*keep failing audits.*'],
		body:
			'Most audit noise is predictable: icon buttons without names, low-contrast secondary CTAs, and forms that skip labels. Fixing those three closes a large share of WCAG fails before any overlay widget.',
		more: 'Tab once through checkout on a real keyboard — the traps show up faster than another automated scan.',
		check: [
			['Icon names', 'Accessible name on every control', 'risk'],
			['Contrast', 'Text on buttons and badges', 'risk'],
			['Labels', 'Every input has a visible label', 'pass'],
		],
		tags: ['Accessibility', 'WCAG', 'UX'],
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
	LANG_OFFSET,
	UI,
	OWN_LINE,
	TIPS,
	captions,
	link,
	plainTitle,
	xPost,
};
