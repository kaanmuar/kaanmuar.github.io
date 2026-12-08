/* Blow push #4862: when the report is ready, sign in / create account → full report free
   (view, download, export, share) once — product #4864. Soft preview may start with no account
   (#3478). Do not claim soft preview alone = full free report.
   Optional BLOW_PUSH_TRY=TRY-XXXXXX still appends ?trial= until #4864 ships.
     node scripts/tips-studio/build.js --source blow-push-free-first --batch blow-push-free-first-2026-12 --schedule-only --start 2026-12-09 --per-day 3
   Clip voice-over: media/social-posts/blow-push-free-first-2026-12/i18n.json; seed with
     python3 scripts/tips-studio/translate.py media/social-posts/blow-push-free-first-2026-12 --seed
   Render clips in Actions: gh workflow run studio-render.yml -f kind=tips -f name=blow-push-free-first -f ticket=4862
*/

const { SITE, CATS: BASE_CATS, xPost } = require('./tips');
const { BRAND, tagLine } = require('../social-tags');
const lines = require('./caption-lines');

const KIND = 'advice';
const BATCH = 'blow-push-free-first-2026-12';
const CAMPAIGN = BATCH;
const GUIDE = SITE + '/qa-review.html';
// Shared live TRY from outreach-mint (kind: live). Empty until Carlos approves mint.
const TRY_CODE = String(process.env.BLOW_PUSH_TRY || '').trim().toUpperCase();
const OFFER = { counter: 'Free first report', actionLabel: 'Try it free' };
// Series chip on Fusion cards (Gemini brand advice): not the area letter (QA/SEO).
const CATS = Object.assign({}, BASE_CATS, {
	Free: { label: 'Free first report', color: '#7ef6fb' },
});

const INVITE = {
	en: 'For once: when your report is ready, sign in or create an account — the full report opens free to view, download, export and share.',
	es: 'Por esta vez: cuando tu informe esté listo, inicia sesión o crea una cuenta — el informe completo se abre gratis para ver, descargar, exportar y compartir.',
	pt: 'Por esta vez: quando seu relatório estiver pronto, entre ou crie uma conta — o relatório completo abre grátis para ver, baixar, exportar e compartilhar.',
	de: 'Dieses eine Mal: Sobald Ihr Bericht fertig ist, melden Sie sich an oder erstellen Sie ein Konto — der vollständige Bericht öffnet sich kostenlos zum Ansehen, Download, Export und Teilen.',
	fr: 'Pour une fois : quand votre rapport est prêt, connectez-vous ou créez un compte — le rapport complet s’ouvre gratuitement pour voir, télécharger, exporter et partager.',
	it: 'Per una volta: quando il report è pronto, accedi o crea un account — il report completo si apre gratis per vedere, scaricare, esportare e condividere.',
};

const OWN_LINE = INVITE;

const UI = Object.fromEntries(
	Object.entries(INVITE).map(([lang, text]) => [
		lang,
		{
			end: lang === 'de' || lang === 'fr' ? text.split(':')[0] + '.' : text.split(':')[0] + '.',
			endNote: text,
		},
	])
);

const SEEDS = [
	{
		id: 'free-01-once',
		cat: 'QA',
		sku: 'full_report',
		title: ['Paste the live URL.', '*Sign in once when ready.*'],
		body:
			'Paste a public URL and run the review. When the report is ready, sign in or create an account — for once the full report opens free: every finding shown, download, export and share.',
		more: 'Soft preview can start with no account. The full unlock waits for sign-in when the report is ready. Not forever-free — this push’s first unlocked report.',
		tags: ['QA', 'WebDev', 'FreeTrial'],
		angle: 'fomo',
	},
	{
		id: 'free-02-frost-off',
		cat: 'QA',
		sku: 'full_report',
		title: ['Tired of frosted', '*previews that hide the fix?*'],
		body:
			'Most free scanners stop at a teaser. Here, when the report is ready you sign in or create an account — for once the full lab report opens: six areas, ranked findings, export and share.',
		more: 'Soft preview can show gauges with no account. Full unlock is sign-in when the report is ready, not the soft preview alone.',
		tags: ['QA', 'SoftwareTesting', 'WebDev'],
		angle: 'rivalry',
	},
	{
		id: 'free-03-founder',
		cat: 'SEO',
		sku: 'full_report',
		title: ['Ship Friday.', '*Know Monday what broke.*'],
		body:
			'Founders guess which deploy hurt SEO, speed or forms. Drop the live URL once — free first full report — and see security, a11y, GEO and analytics on the same public pages buyers hit.',
		more: 'Print the PDF for the standup. Export the cases into the backlog before the next release train.',
		tags: ['SEO', 'Startup', 'WebPerformance'],
		angle: 'founder',
	},
	{
		id: 'free-04-agency',
		cat: 'QA',
		sku: 'agency_ci',
		title: ['Agency decks need', '*findings, not frost.*'],
		body:
			'Agencies need more than a screenshot. One free first full URL Review gives downloadable scores, findings and printable evidence you can put in the deck — then keep running on a pass.',
		more: 'Compare a rival URL the same day when you need side-by-side facts, not slide poetry.',
		tags: ['Agency', 'QA', 'SEO'],
		angle: 'agency',
	},
	{
		id: 'free-05-security',
		cat: 'Security',
		sku: 'security_headers',
		title: ['Padlock is not', '*a security report.*'],
		body:
			'HTTPS encrypts the wire. Buyers ask for headers, lookalikes and public-page risk. First full report free this push: security area open, exportable, printable — not a one-line green badge.',
		more: 'Soft preview names the top finding with no account. The free full run shows the rest.',
		tags: ['CyberSecurity', 'WebSecurity', 'DevOps'],
		angle: 'security',
	},
	{
		id: 'free-06-geo',
		cat: 'GEO',
		sku: 'geo',
		title: ['AI answers skip you.', '*See why on the live URL.*'],
		body:
			'If ChatGPT and AI Overviews quote rivals, the public HTML may be the reason. Free first full report: GEO with the other five areas, downloadable so you can share the gap with content.',
		more: 'llms.txt and plain-HTML facts show up in the same run as SEO and speed — one export, six languages of captions on the social side.',
		tags: ['GEO', 'AISearch', 'SEO'],
		angle: 'geo',
	},
	{
		id: 'free-07-local',
		cat: 'Analytics',
		sku: 'full_report',
		title: ['Your site looks fine', '*to you. Visitors disagree.*'],
		body:
			'Local businesses and indie shops rarely see what a phone on slow 4G sees. One free full report: speed, forms, a11y and tracking on the public URL — print it for the team that never opens DevTools.',
		more: 'Soft preview needs no account. Sign in when the report is ready for the free full unlock.',
		tags: ['WebAnalytics', 'Mobile', 'LocalBusiness'],
		angle: 'local',
	},
	{
		id: 'free-08-dev',
		cat: 'Perf',
		sku: 'perf',
		title: ['Green Lighthouse.', '*Still missing the fix list.*'],
		body:
			'Lab 100s hide what field users feel. Free first full URL Review pairs speed with SEO, security and a11y on real public pages — export the cases into GitHub before the next PR.',
		more: 'Download the report, attach the PDF to the issue, close the “looks fine locally” debate.',
		tags: ['WebPerformance', 'Lighthouse', 'DevTools'],
		angle: 'developer',
	},
	{
		id: 'free-09-student',
		cat: 'QA',
		sku: 'full_report',
		title: ['Portfolio site,', '*real review, zero fee once.*'],
		body:
			'Students and bootcamps: put a public project through the same six areas agencies buy. First full report free on this push — downloadable proof for your README, not a screenshot of PageSpeed.',
		more: 'Keep the export. When a hiring manager asks how you test, show the findings list.',
		tags: ['WebDev', 'Student', 'QA'],
		angle: 'student',
	},
	{
		id: 'free-10-print',
		cat: 'QA',
		sku: 'full_report',
		title: ['Download. Export.', '*Print. Then argue less.*'],
		body:
			'After you sign in when the report is ready, it is not a teaser link. Open every finding, export the cases, download or share — same unlock paying customers get, once on this push.',
		more: 'Soft preview stays free for gauges. Full unlock needs sign-in on the ready report (product #4864).',
		tags: ['QA', 'Productivity', 'WebDev'],
		angle: 'curiosity',
	},
	{
		id: 'free-11-fear',
		cat: 'Security',
		sku: 'full_report',
		title: ['What would a stranger', '*find wrong with your site?*'],
		body:
			'Public pages leak headers, mixed content, lookalike risk and broken trust signals. One free full pass shows it before a buyer’s scanner does — full text, not frost.',
		more: 'Share the printable report with whoever owns DNS and the CMS. Fix once; re-review later.',
		tags: ['CyberSecurity', 'InfoSec', 'WebSecurity'],
		angle: 'fear',
	},
	{
		id: 'free-12-click',
		cat: 'QA',
		sku: 'full_report',
		title: ['One URL.', '*One free full report.*'],
		body:
			'Click. Paste. When the report is ready, sign in or create an account — first full lab report free to view, download, export and share. This push only.',
		more: 'Six languages on the feed. Same offer. Same QA-lab URL Review.',
		tags: ['QA', 'FreeTrial', 'WebDev'],
		angle: 'one-free',
	},
];

const TIPS = SEEDS.map((seed) => {
	const { angle, cat: _areaCat, ...rest } = seed;
	return Object.assign(
		{
			kind: KIND,
			pin: true,
			action: INVITE.en,
			visual: {
				type: 'check',
				items: [
					['01 Run the URL', 'Report builds — soft preview free', 'pass'],
					['02 Sign in · create account', 'When the report is ready', 'pass'],
					['03 View · download · export · share', 'Full report unlocked once free', 'pass'],
				],
			},
			actionLabel: OFFER.actionLabel,
			counter: OFFER.counter,
			angle,
		},
		rest,
		{ cat: 'Free' }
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
	if (TRY_CODE) q.set('trial', TRY_CODE);
	return GUIDE + '?' + q.toString();
}

function plainTitle(tip) {
	return tip.title.join(' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

function altFor(tip) {
	const parts = [OFFER.counter + ' card.', plainTitle(tip), tip.body];
	return parts.reduce((out, part) => (out.length + part.length + 1 <= 300 ? (out ? out + ' ' : '') + part : out), '');
}
TIPS.forEach((tip) => {
	tip.alt = tip.alt || altFor(tip);
});

function inviteOf(tip) {
	const lang = (tip && tip.lang) || 'en';
	return INVITE[lang] || INVITE.en;
}

function shortAction(tip) {
	return lines.actionLead(tip, 'try') + ' ' + inviteOf(tip);
}

function captions(tip) {
	const head = plainTitle(tip);
	const invite = inviteOf(tip);
	const lead = shortAction(tip);
	const tags = (network) => tagLine(tip, network);
	const xBody = head + '\n\n' + tip.body.split('. ')[0] + '.\n\n' + invite;
	const counter = tip.counter || OFFER.counter;
	return {
		linkedin: [head, '', tip.body, '', lead, '', link('linkedin', tip), '', lines.fairClose(tip), '', tags('linkedin')].join(
			'\n'
		),
		x: xPost(xBody, link('x', tip), tags('x')),
		threads: xPost(xBody, link('threads', tip), tags('threads')),
		mastodon: xPost(xBody, link('mastodon', tip), tags('mastodon')),
		bluesky: xPost(xBody, link('bluesky', tip), tags('bluesky')),
		telegram: [head, '', tip.body, '', invite, '', link('telegram', tip), '', tags('telegram')].join('\n'),
		instagram: [head, '', tip.body, '', lead, '', lines.guideBio(tip), '', tags('instagram')].join('\n'),
		facebook: [head, '', tip.body, '', lead, '', link('facebook', tip), '', tags('facebook')].join('\n'),
		tiktok: head + ' ' + invite + ' ' + tags('tiktok'),
		youtubeTitle: (head + ' #Shorts').slice(0, 100),
		youtube: [tip.body, '', lead, '']
			.concat(
				tip.more ? [lines.didYouKnow(tip) + tip.more, ''] : [],
				link('youtube', tip),
				'',
				counter + ' · QA-lab URL Review',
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
	INVITE,
	TIPS,
	captions,
	link,
	plainTitle,
	xPost,
};
