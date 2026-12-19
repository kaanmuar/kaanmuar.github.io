/**
 * Read-only review of a public https URL.
 * Fetches HTML, records what the response showed, and proposes test cases.
 * It does not click, submit, sign in, probe, or generate load.
 */
const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const zlib = require('zlib');
const crypto = require('crypto');
const { URL } = require('url');
const insights = require('./url-review-insights');
const { replaceBlocks } = require('./tag-blocks');
const headOrder = require('./url-review-head-order');
const linkText = require('./url-review-link-text');
const focusOrder = require('./url-review-focus-order');
const formsUx = require('./url-review-forms-ux');
const mediaLane = require('./url-review-media');
const pageGraph = require('./url-review-page-graph');
const cyberPassive = require('./url-review-cyber-passive');
const secretScan = require('./url-review-secrets');
const linkedRisk = require('./url-review-linked-risk');
const resilience = require('./http-resilience');
const { legalLinks, germanSpeaking } = require('./url-review-legal');
const fixOffers = require('./url-review-fix-offers');
const { fromUrl: libraryFromUrl } = require('./url-review-libraries');
const threatLists = require('./url-review-threat-lists');
const wordpress = require('./url-review-wordpress');
const caseRank = require('./url-review-cases');
const chatTalk = require('./url-review-chat-talk');
const ownerProofs = require('./url-review-owner-proof');
const exposedFiles = require('./url-review-exposed');
const corsRedirect = require('./url-review-cors-redirect');
const localProfile = require('./url-review-local');
const localFixPack = require('./url-review-fix-pack');
const mailAuth = require('./url-review-mail-auth');
const tlsGrade = require('./url-review-tls-grade');
const blocklists = require('./url-review-blocklists');
const { registrable, registryDomain } = require('./url-review-suffix');
const lookalikes = require('./url-review-lookalikes');
const subdomains = require('./url-review-subdomains');
const geoCitation = require('./url-review-geo-citation');
const { ipBlocked } = require('./url-review-ip');
const hackSigns = require('./url-review-hack-signs');
const paymentScripts = require('./url-review-payment-scripts');
const stagingGate = require('./url-review-staging-gate');
const watchCases = require('./url-review-watch');
const feedbackPrioritize = require('./url-review-finding-feedback-prioritize');
const askWire = require('./url-review-ask');
const captureBundle = require('./url-review-capture-bundle');
const fixVerify = require('./url-review-fix-verify');
const indexnowWire = require('./url-review-indexnow-wire');
const indexnowContentGapWire = require('./url-review-indexnow-content-gap-wire');
const targeted = require('./url-review-targeted');
const staging = require('./url-review-staging');
const stagingAuth = require('./url-review-staging-auth');
const stagingParity = require('./url-review-staging-parity');
/* Lazy: Live reports and other light importers only need iconData (#3713). verified-spec
   pulls htmlparser2/css-select, which those jobs do not install. */
const verifiedSpec = () => require('./url-review-verified-spec');
const { siteLabel } = caseRank;

const TERMS_VERSION = '2026-11-19a';
// A page loaded before a terms change still sends the version before it.
const PREVIOUS_TERMS_VERSION = '2026-11-04';
const PRICE_PER_FRAMEWORK = 19;
const PRICE_USD = PRICE_PER_FRAMEWORK;
const EXTRA_FRAMEWORK_USD = 5;
const FIXLIST_CENTS = 500;
// Local fix pack (#5188 / #5201): JSON-LD, llms.txt stub, and Maps UTM URL on one report.
const LOCAL_FIXPACK_CENTS = 900;
// The Deep attack-source check is a flat one-off add-on on one paid report (#3946); never a credit or a discount.
const DEEP_CENTS = 1900;
const CREDENTIALS_CENTS = 3900;
// A comparison is a flat 9 USD for each competitor run, with no return discount; the report holds five competitors.
const COMPARE_CENTS = 900;
const MAX_COMPETITORS = 5;
// One payment for 30 days, never renewed by itself; url-review-offers.js holds each plan's runs and limits.
const PASS_CENTS = { freelancer: 2900, team: 7900, pro: 18900 };
// Full Stack one-run / report unlocks (#3482): flat under à-la-carte (Starter list $34, Complete $149).
const FULL_STACK_CENTS = { starter: 2900, complete: 9900 };

// The full report: 19 USD for the first framework or tool, 5 USD for each one after it.
function itemCents(index) {
	return index <= 1 ? PRICE_PER_FRAMEWORK * 100 : EXTRA_FRAMEWORK_USD * 100;
}

function unitCents(count) {
	const n = Math.max(0, Math.round(Number(count) || 0));
	return n ? PRICE_PER_FRAMEWORK * 100 + EXTRA_FRAMEWORK_USD * 100 * (n - 1) : 0;
}

// No discount takes a price below half its list price.
function floorCents(list) {
	return Math.ceil(Math.max(0, Math.round(Number(list) || 0)) / 2);
}

// A fix list bought on a report counts toward that report's full unlock.
function creditFor(run) {
	return run && Array.isArray(run.addons) && run.addons.indexOf('fixlist') !== -1 ? FIXLIST_CENTS : 0;
}

// Case exports and signals bought one by one, before the flat report, keep their ladder.
function discountForIndex(index) {
	if (index <= 1) return 0;
	if (index <= 3) return 10;
	if (index <= 5) return 15;
	if (index <= 7) return 20;
	if (index <= 9) return 25;
	if (index <= 11) return 30;
	if (index <= 13) return 35;
	return 40;
}

function centsForIndex(index) {
	return Math.round((PRICE_PER_FRAMEWORK * 100 * (100 - discountForIndex(index))) / 100);
}

function scheduleCents(count) {
	let total = 0;
	for (let index = 1; index <= count; index += 1) total += centsForIndex(index);
	return total;
}

const PAGE_CHOICES = [20, 40, 60, 80, 100, 150, 200];
const DEPTH_CHOICES = [2, 3, 4, 5, 6, 7, 8, 9, 10];
const PAGE_CENTS = { 20: 0, 40: 500, 60: 900, 80: 1200, 100: 1500, 150: 2000, 200: 2500 };
const DEPTH_CENTS = { 2: 0, 3: 400, 4: 700, 5: 1000, 6: 1300, 7: 1600, 8: 1900, 9: 2200, 10: 2500 };
const INCLUDED_PAGES = 20;
const INCLUDED_DEPTH = 2;
// Soft-gate free preview: exact pasted URL only (#3478 / #12B), shorter wall clock (#35A).
const SOFT_PREVIEW_PAGES = 1;
const SOFT_PREVIEW_DEPTH = INCLUDED_DEPTH;
const SOFT_PREVIEW_MS = 90000;
const SOFT_PREVIEW_RETAIN_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
const PAGE_LANG_LABEL = { en: 'English', es: 'Spanish', pt: 'Portuguese', de: 'German', fr: 'French', it: 'Italian' };

function normalizePageLang(value) {
	const code = String(value || '')
		.trim()
		.toLowerCase();
	return PAGE_LANGS.indexOf(code) === -1 ? '' : code;
}

function sectionPrefix(url) {
	try {
		const path = new URL(url).pathname || '/';
		if (path === '/') return '';
		return path.replace(/(?<!\/)\/+$/, '');
	} catch (error) {
		return '';
	}
}

function underSection(url, prefix) {
	if (!prefix) return true;
	try {
		const path = new URL(url).pathname.replace(/(?<!\/)\/+$/, '') || '/';
		return path === prefix || path.startsWith(prefix + '/');
	} catch (error) {
		return false;
	}
}

function priceMatches(usd) {
	const cents = Math.round(Number(usd) * 100);
	if (!Number.isFinite(cents) || cents <= 0) return false;
	const scopes = [];
	PAGE_CHOICES.forEach((pages) => {
		DEPTH_CHOICES.forEach((depth) => scopes.push(PAGE_CENTS[pages] + DEPTH_CENTS[depth]));
	});
	if (scopes.indexOf(cents) !== -1 || cents === FIXLIST_CENTS || cents === DEEP_CENTS) return true;
	if (fixOffers.chargeableUsd().some((usd) => usd * 100 === cents)) return true;
	if (cents % COMPARE_CENTS === 0 && cents / COMPARE_CENTS <= MAX_COMPETITORS) return true;
	if (Object.keys(PASS_CENTS).some((id) => PASS_CENTS[id] === cents)) return true;
	if (Object.keys(FULL_STACK_CENTS).some((id) => FULL_STACK_CENTS[id] === cents)) return true;
	const extraCents = EXTRA_FRAMEWORK_USD * 100;
	for (let count = 0; count <= FRAMEWORKS.length + SPECIALIST_TOOLS.length; count += 1) {
		if (scopes.indexOf(cents - count * extraCents) !== -1) return true;
	}
	const lists = [CREDENTIALS_CENTS].concat(Object.keys(PASS_CENTS).map((id) => PASS_CENTS[id]));
	for (let count = 1; count <= FRAMEWORKS.length + SPECIALIST_TOOLS.length; count += 1) {
		const base = unitCents(count);
		lists.push(base, base - FIXLIST_CENTS);
		if (count <= FRAMEWORKS.length) scopes.forEach((extra) => lists.push(base + extra));
	}
	for (let count = 1; count <= Math.max(LAYERS.length, 8); count += 1) lists.push(scheduleCents(count));
	return lists.some((list) => cents >= floorCents(list) && cents <= list);
}
const REASONS = [
	{ id: 'own', label: 'I own this site and want a test plan' },
	{ id: 'client', label: 'A client asked me to propose coverage before a release' },
	{ id: 'redesign', label: 'I am comparing this page with a redesign' },
	{ id: 'release', label: 'I need a case list before a release' },
	{ id: 'tech', label: 'I want the public technologies named' },
	{ id: 'a11y', label: 'I am preparing an accessibility review' },
	{ id: 'security', label: 'I am preparing a review of the public security headers' },
	{ id: 'performance', label: 'I need a performance and load case list' },
	{ id: 'teaching', label: 'I am teaching or learning how a page could be tested' },
	{ id: 'allowed', label: 'I am checking a page I am allowed to review' },
	{ id: 'verify', label: 'I want QA-lab to run a verification' },
	{ id: 'credentials', label: 'I have a username and password for this site' },
	{ id: 'compare', label: 'I am comparing my site with a competitor' },
	{ id: 'other', label: 'Other' },
];
const BROWSER_FW = [
	'Playwright',
	'Cypress',
	'Robot',
	'Selenium',
	'WebdriverIO',
	'CodeceptJS',
	'Selenide',
	'TestNG',
	'Watir',
	'Cucumber',
	'Behave',
	'Reqnroll',
	'Jest',
	'Vitest',
	'Mocha',
];
const MOBILE_FW = ['Appium', 'Maestro'];
const LOAD_FW = ['JMeter', 'Gatling', 'k6'];
const FRAMEWORKS = BROWSER_FW.concat(MOBILE_FW, LOAD_FW);
const SPECIALIST_TOOLS = ['axe-core', 'Lighthouse', 'BrowserStack', 'Applitools', 'Percy', 'Provar', 'Copado'];
// Starter = Playwright + k6 + axe + Lighthouse; Complete = every framework + specialist tool (#3482 / Q29–31).
const FULL_STACK_BUNDLES = {
	starter: {
		id: 'starter',
		name: 'Starter Full Stack',
		frameworks: ['Playwright', 'k6'],
		tools: ['axe-core', 'Lighthouse'],
		cents: FULL_STACK_CENTS.starter,
	},
	complete: {
		id: 'complete',
		name: 'Complete Full Stack',
		frameworks: FRAMEWORKS.slice(),
		tools: SPECIALIST_TOOLS.slice(),
		cents: FULL_STACK_CENTS.complete,
	},
};
const LAYERS = [
	'Functional',
	'Content',
	'Links',
	'Accessibility',
	'Security',
	'Privacy',
	'SEO',
	'GEO',
	'Performance',
	'Load',
	'Mobile',
	'Internationalization',
	'Resilience',
	'Compatibility',
	'Media',
	'Analytics',
	'Commerce',
	'Forms',
	'Visual',
	'Platform',
	'API',
];
const USER_AGENT = 'CarlosMunozReview/1.0 (+https://qalabreview.com/qa-review.html)';
// A rescue of a failed review (#3080) reads as a person's Chrome, as the browser already does for a host that cuts the tag off (#1182).
// Every plain request inside reviewTarget(url, { readAs: "chrome" }) and probeRead(url, { readAs: "chrome" }) carries these headers.
const READ_AS = new (require('async_hooks').AsyncLocalStorage)();
const CHROME_HEADERS = {
	'user-agent':
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
	accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
	'accept-language': 'en-US,en;q=0.9,es;q=0.8',
	'sec-ch-ua': '"Chromium";v="142", "Google Chrome";v="142", "Not_A Brand";v="99"',
	'sec-ch-ua-mobile': '?0',
	'sec-ch-ua-platform': '"macOS"',
	'sec-fetch-dest': 'document',
	'sec-fetch-mode': 'navigate',
	'sec-fetch-site': 'none',
	'sec-fetch-user': '?1',
	'upgrade-insecure-requests': '1',
};
const readHeaders = () =>
	READ_AS.getStore() === 'chrome'
		? Object.assign({}, CHROME_HEADERS)
		: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' };
const MAX_PAGES = 200;
const MAX_DEPTH = 10;
const MAX_BYTES = 2000000;
const PAGE_TIMEOUT_MS = 8000;
// Still "took too long", so the start page is tried in headless Chrome before the review gives up.
const UNREACHABLE = 'The page took too long: the site accepted no connection in ' + PAGE_TIMEOUT_MS / 1000 + ' s.';

// The plain read lost the connection before any page arrived (a reset, hang-up, or caller abort).
function plainReadDropped(error) {
	const message = String((error && error.message) || '');
	const code = String((error && error.code) || '');
	return /^(ECONNRESET|ECONNABORTED|ETIMEDOUT)$/.test(code) || /socket hang up|\baborted\b/i.test(message);
}
// The plain read failed before any page arrived because the host refused or rejected the route.
function plainConnectionFailed(error) {
	const message = String((error && error.message) || '');
	const code = String((error && error.code) || '');
	return (
		/^(ECONNREFUSED|EHOSTUNREACH|ENETUNREACH)$/.test(code) ||
		/^connect ECONNREFUSED|^connect EHOSTUNREACH|^connect ENETUNREACH/i.test(message)
	);
}
// Chrome net errors and plain TLS strings on the refused-read path: name a certificate failure, not HTTP status.
const BROWSER_CERT =
	/net::ERR_CERT|ERR_CERT_|CERT_COMMON_NAME_INVALID|ERR_TLS_CERT_ALTNAME_INVALID|Hostname\/IP does not match|SELF_SIGNED_CERT|CERT_HAS_EXPIRED|certificate has expired|self[- ]signed|altnames/i;

function browserCertDetail(browsed, view) {
	const err = clean((browsed && browsed.error) || '', 200);
	if (BROWSER_CERT.test(err)) return err;
	const raw = view && view.finalUrl ? String(view.finalUrl) : '';
	if (/^chrome-error:\/\/chromewebdata/i.test(raw)) return 'net::ERR_CERT_INVALID';
	return '';
}

function refusedBrowserCertMessage(detail, plainStatus, notePlainOk) {
	const body = "Headless Chrome could not verify the site's certificate (" + (detail || 'certificate error') + ').';
	return notePlainOk && plainStatus >= 200 && plainStatus < 300
		? body + ' The plain request returned status ' + plainStatus + '.'
		: body;
}
// Node's own limit is 16 KB, which large storefronts pass with their cookies and security headers.
const MAX_HEADER_BYTES = 65536;
const HEADERS_TOO_LARGE =
	"The site's response headers are past the " + MAX_HEADER_BYTES / 1024 + ' KB the plain request reads';
// Chrome follows up to 20 redirects. Sign-in portals chain six (sharepoint.com → office.com → … → microsoft.com).
// planupstudio.com (#4578) is 13 hops of 301s before a 200; a limit of 10 stopped a chain Chrome finishes.
const MAX_REDIRECTS = 20;
// A server that sends its certificate without the next issuer opens in browsers, which follow each AIA
// address until a trusted root. Node does not. OpenSSL 3 reports that gap as "unable to verify the first
// certificate", "unable to get local issuer certificate" or "unable to get issuer certificate".
// The review fetches those issuers once per host and verifies again.
const INTERMEDIATES = new Map();
const CHAIN_GAP = new Set([
	'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
	'UNABLE_TO_GET_ISSUER_CERT',
	'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
]);
const CHAIN_HOPS = 3;
const ISSUER_MAX_BYTES = 20000;
const ISSUER_TIMEOUT_MS = 5000;
const TOTAL_MS = 170000;
// A start page whose HTML lists fewer same-host links than this is crawled from its rendered links.
const SHELL_LINKS = 3;
const SHELL_WAIT_MS = 45000;
// Lighthouse mobile runs often outlast a short crawl's budget; reviewUrl's 180 s timeout leaves room.
const SPEED_WAIT_MS = 80000;
const RETAIN_MS = 365 * 24 * 60 * 60 * 1000;
// Colombian tax support (Ley 962 de 2005, art. 46): five years from January 1 after the payment.
const PAYMENT_YEARS = 5;

function paymentExpireAt(at) {
	const paid = new Date(at || Date.now());
	const year = isNaN(paid.getTime()) ? new Date().getUTCFullYear() : paid.getUTCFullYear();
	return new Date(Date.UTC(year + 1 + PAYMENT_YEARS, 0, 1));
}

const TECH = [
	['WordPress', 'CMS', /wp-content|wp-includes|generator" content="wordpress/i],
	['Drupal', 'CMS', /drupal-settings-json|sites\/default\/files/i],
	['Joomla', 'CMS', /\/media\/jui\/|joomla/i],
	['Shopify', 'Commerce', /cdn\.shopify\.com|shopify\.theme/i],
	['Magento', 'Commerce', /\/static\/version\d|Magento_|mage\/cookies|x-magento-|magento-init|requirejs-config\.js/i],
	['WooCommerce', 'Commerce', /woocommerce/i],
	[
		'Salesforce',
		'Platform',
		/salesforce\.com|force\.com|lightning\.force|visualforce|sfdcstatic|siteforce|experience\.cloud|my\.site\.com|\/sfsites\//i,
	],
	['SAP', 'Platform', /sapui5|sap-ui-core|hana\.ondemand/i],
	['ServiceNow', 'Platform', /servicenow\.com|service-now\.com/i],
	['Wix', 'Site builder', /wix\.com|x-wix/i],
	[
		'Squarespace',
		'Site builder',
		/static1\.squarespace\.com|images\.squarespace-cdn\.com|Static\.SQUARESPACE_CONTEXT/i,
	],
	['Webflow', 'Site builder', /webflow/i],
	['Next.js', 'Framework', /\/_next\/|__NEXT_DATA__/i],
	['Nuxt', 'Framework', /\/_nuxt\/|__NUXT__/i],
	['Gatsby', 'Framework', /\/page-data\/|___gatsby/i],
	['React', 'Library', /react-dom|data-reactroot|reactroot/i],
	['Vue', 'Library', /vue(?:\.runtime)?(?:\.min)?\.js|data-v-[a-f0-9]/i],
	['Angular', 'Framework', /ng-version|angular(?:\.min)?\.js/i],
	['Svelte', 'Framework', /svelte/i],
	['jQuery', 'Library', /jquery(?:-\d|\.min)?\.js/i],
	['Bootstrap', 'CSS', /bootstrap(?:\.min)?\.(?:css|js)/i],
	['Tailwind', 'CSS', /tailwind/i],
	['Google Tag Manager', 'Analytics', /googletagmanager\.com/i],
	['Google Analytics', 'Analytics', /google-analytics\.com|gtag\/js/i],
	['Google Fonts', 'Fonts', /fonts\.googleapis\.com|fonts\.gstatic\.com/i],
	['Stripe', 'Payments', /js\.stripe\.com/i],
	['reCAPTCHA', 'Bot check', /google\.com\/recaptcha|grecaptcha/i],
	['hCaptcha', 'Bot check', /hcaptcha\.com/i],
	['HubSpot', 'Marketing', /hs-scripts\.com|hubspot/i],
	['Intercom', 'Support', /widget\.intercom\.io/i],
	['Hotjar', 'Analytics', /static\.hotjar\.com/i],
	['Segment', 'Analytics', /cdn\.segment\.com/i],
	['Sentry', 'Monitoring', /browser\.sentry-cdn\.com|sentry\.io/i],
	['Cloudflare', 'Edge', /cdnjs\.cloudflare\.com|challenges\.cloudflare\.com/i],
	['jsDelivr', 'CDN', /cdn\.jsdelivr\.net/i],
	['unpkg', 'CDN', /unpkg\.com/i],
];

function hostBlocked(hostname) {
	const host = String(hostname || '')
		.replace(/\.$/, '')
		.toLowerCase();
	if (!host || host === 'localhost' || host.endsWith('.localhost')) return true;
	if (host.endsWith('.local') || host.endsWith('.internal')) return true;
	if (host === 'metadata.google.internal') return true;
	return false;
}

function clean(value, max) {
	return String(value == null ? '' : value)
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
		.trim()
		.slice(0, max);
}

const EMAIL_RE = /^[a-z0-9._%+\-]+@[a-z0-9](?:[a-z0-9.\-]*[a-z0-9])?\.[a-z]{2,}$/;

function emailSyntax(email) {
	const value = String(email || '');
	if (!EMAIL_RE.test(value) || value.includes('..')) return false;
	return value.split('@')[1].split('.').every(Boolean);
}

function mailOf(value) {
	const address = String(value || '')
		.replace(/^\s*mailto:/i, '')
		.split('?')[0]
		.split(',')[0];
	let decoded = address;
	try {
		decoded = decodeURIComponent(address);
	} catch (error) {
		decoded = address;
	}
	const email = decoded.trim().toLowerCase();
	return emailSyntax(email) ? email : '';
}

// Cloudflare email obfuscation hex: the first byte is the XOR key for the rest.
function cfEmail(hex) {
	if (!/^(?:[0-9a-f]{2}){2,}$/i.test(hex || '')) return '';
	const key = parseInt(hex.slice(0, 2), 16);
	let out = '';
	for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
	return out;
}

// Addresses written out in text, including "name [at] site [dot] com" spellings.
function emailsInText(text, max) {
	const out = [];
	const plain = String(text || '')
		.replace(
			/(?<!\s)\s+(?:\[at\]|\(at\)|\{at\}|\[arroba\]|\(arroba\))\s*|(?:\[at\]|\(at\)|\{at\}|\[arroba\]|\(arroba\))\s*/gi,
			'@'
		)
		.replace(
			/(?<!\s)\s+(?:\[dot\]|\(dot\)|\{dot\}|\[punto\]|\(punto\))\s*|(?:\[dot\]|\(dot\)|\{dot\}|\[punto\]|\(punto\))\s*/gi,
			'.'
		);
	[...plain.matchAll(/([a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})|[a-z0-9._%+-]+/gi)]
		.map((m) => m[1])
		.filter(Boolean)
		.forEach((raw) => {
			const email = mailOf(raw.replace(/^[._%+-]+/, ''));
			if (email && !/\.(png|jpe?g|gif|webp|svg)$/.test(email) && out.indexOf(email) === -1 && out.length < (max || 5))
				out.push(email);
		});
	return out;
}

function mailboxMatchesHost(email, hostname) {
	const domain = String(email || '').split('@')[1] || '';
	const site = registrable(hostname);
	return !!domain && !!site && registrable(domain) === site;
}

// Why the asker may talk to the host finally reviewed (the chat conversation, form testing, exposed files), or "":
// "own" for "I own this site" from a mailbox on the host's domain; "credentials" or "site" from the
// unexpired url_review_owner_proofs rows the caller loaded for the signed-in email (url-review-owner-proof.js).
// The "credentials" reason on its own proves nothing: it is a choice in a list.
function ownerProof(asker, hostname, now) {
	const src = asker || {};
	if (src.reasonCode === 'own' && mailboxMatchesHost(src.email, hostname)) return 'own';
	return ownerProofs.validFor(src.proofs, src.email, hostname, now);
}

// The homepage as visitors get it, through the same public-address checks as the review; "" when it lands on another host.
async function fetchHomepage(host) {
	const page = await fetchPublic('https://' + host + '/', null, null, true);
	const landed = String(new URL(page.url).hostname).replace(/^www\./, '');
	return landed === String(host).replace(/^www\./, '') && page.status >= 200 && page.status < 300
		? String(page.body || '')
		: '';
}

// ownerProof, then a live site-verification check when the caller gave a token for this account (asker.siteToken).
async function proveOwner(asker, hostname, deps) {
	const src = asker || {};
	const atNow = (deps && deps.now) || Date.now();
	const kind = ownerProof(asker, hostname, atNow);
	if (kind === 'own') return { kind, how: '', checked: false, at: '' };
	if (kind) {
		const row = ownerProofs.rowFor(src.proofs, src.email, hostname, kind, atNow);
		return { kind, how: (row && row.how) || '', checked: false, at: (row && row.at) || '' };
	}
	const token = asker && typeof asker.siteToken === 'function' ? asker.siteToken(hostname) : '';
	if (!token) return { kind: '', how: '', checked: false, at: '' };
	const found = await ownerProofs.checkSite(
		token,
		hostname,
		Object.assign({ resolveTxt: (name) => dns.resolveTxt(name), fetchHome: fetchHomepage, registrable }, deps)
	);
	const at = new Date(atNow).toISOString();
	return found.ok ? { kind: 'site', how: found.how, checked: true, at } : { kind: '', how: '', checked: false, at: '' };
}

// Active probes (exposed files #4787, CORS and open redirect #4779) need the site proof for this exact host: the DNS TXT
// or homepage token checked in this run, or an unexpired site row rememberSiteProof stored. The "own" mailbox reason and
// operator "credentials" rows never open them, even when proveOwner accepted the asker for them.
function siteProven(asker, hostname, proof, now) {
	if (proof && proof.kind === 'site') return true;
	const src = asker || {};
	const rows = [].concat(src.proofs || []).filter((row) => row && row.kind === 'site');
	return ownerProofs.validFor(rows, src.email, hostname, now) === 'site';
}

const PROOF_NOTE = {
	own: (host) => "The asker's mailbox is on " + registrable(host) + ', so',
	credentials: (host) => 'QA-lab recorded a verified signed-in run of ' + host + ' for this account, so',
	site: (host, how, checked) =>
		(checked
			? host + " carries this account's qa-lab-verify token in its " + (how === 'meta' ? 'homepage' : 'DNS')
			: host + ' was verified for this account in the last 30 days') + ', so',
};

// RFC 7505: a single MX of "." (Node reports an empty exchange) means the domain accepts no mail.
function isNullMx(mx) {
	return !!mx && mx.length === 1 && /^\.?$/.test(String(mx[0].exchange || ''));
}

async function emailCanReceive(email) {
	const domain =
		String(email || '')
			.toLowerCase()
			.split('@')[1] || '';
	if (!domain || hostBlocked(domain) || net.isIP(domain)) return false;
	try {
		const mx = await dns.resolveMx(domain);
		if (isNullMx(mx)) return false;
		if (mx && mx.length) return true;
	} catch (error) {
		if (!error || (error.code !== 'ENODATA' && error.code !== 'ENOTFOUND')) return false;
	}
	try {
		const records = await dns.lookup(domain, { all: true });
		return records.length > 0;
	} catch (error) {
		return false;
	}
}

function humanCheck(body, headers) {
	const src = body || {};
	if (clean(src.company, 200)) return { ok: false, message: 'This review is for a person using a browser.' };
	const ua = String((headers && (headers['user-agent'] || headers['User-Agent'])) || '');
	if (
		ua.length < 12 ||
		/curl\/|wget\/|python-requests|scrapy|go-http-client|libwww|httpclient|phantomjs|headlesschrome|puppeteer/i.test(ua)
	) {
		return { ok: false, message: 'This review is for a person using a browser.' };
	}
	const opened = Number(src.openedAt);
	const age = Date.now() - opened;
	if (!Number.isFinite(opened) || age < 1200 || age > 12 * 60 * 60 * 1000) {
		return { ok: false, message: 'Wait a moment on the form, then start the review.' };
	}
	return { ok: true };
}

function fieldError(errors, field, message) {
	errors.push({ field, message });
}

function preformatUrl(input) {
	let raw = clean(input, 2000);
	if (!raw) throw new Error('Enter a URL.');
	raw = raw.replace(/^https?:\/\//i, '').replace(/^\/+/, '');
	return normalizeUrl('https://' + raw);
}

const LANDING_TAGS = [
	'utm_source',
	'utm_medium',
	'utm_campaign',
	'utm_content',
	'utm_term',
	'gclid',
	'wbraid',
	'gbraid',
	'msclkid',
	'fbclid',
	'ttclid',
	'li_fat_id',
	// Buy-click experiment + agency outreach attribution (#4652 / #4650)
	'arm',
	'agency',
	'agencyName',
];

// Where the asker landed this visit, in the shape openSource() reads: utm_* tags first, paid ad click IDs, and a bare host.
function landingSource(landing) {
	const src = landing && typeof landing === 'object' ? landing : {};
	let params;
	try {
		params = new URLSearchParams(String(src.query || '').slice(0, 600));
	} catch (error) {
		params = new URLSearchParams();
	}
	const kept = new URLSearchParams();
	LANDING_TAGS.forEach((name) => {
		const cap = name.startsWith('utm_') ? 40 : 120;
		const value = String(params.get(name) || '')
			.replace(/[^A-Za-z0-9._~-]/g, '')
			.slice(0, cap);
		if (value) kept.set(name, value);
	});
	const tags = kept.toString();
	const host = String(src.referrerHost || '').toLowerCase();
	return {
		query: tags && tags.length <= 320 ? '?' + tags : '',
		referrerHost: /^[a-z0-9.-]+(:\d{1,5})?$/.test(host) ? host.slice(0, 80) : '',
	};
}

function validateIntake(body) {
	const src = body || {};
	const errors = [];
	if (src.termsAccepted !== true || (src.termsVersion !== TERMS_VERSION && src.termsVersion !== PREVIOUS_TERMS_VERSION))
		fieldError(errors, 'terms', 'Accept the terms first.');
	const name = clean(src.name, 120);
	const email = clean(src.email, 120).toLowerCase();
	const reasonCode = clean(src.reasonCode, 40);
	const reasonText = clean(src.reason, 500);
	const known = REASONS.find((item) => item.id === reasonCode);
	if (name.length < 2 || !/\p{L}/u.test(name)) fieldError(errors, 'name', 'Enter your name.');
	if (!emailSyntax(email)) fieldError(errors, 'email', 'Enter a valid email.');
	if (!known) fieldError(errors, 'reason', 'Choose a reason.');
	if (known && known.id === 'other' && reasonText.length < 8)
		fieldError(errors, 'reason', 'Write the reason in a sentence.');
	let clientName = '';
	let clientEmail = '';
	let clientUrl = '';
	if (known && known.id === 'client') {
		clientName = clean(src.clientName, 120);
		clientEmail = clean(src.clientEmail, 120).toLowerCase();
		if (clientName.length < 2 || !/\p{L}/u.test(clientName))
			fieldError(errors, 'clientName', "Enter the client's name.");
		if (!emailSyntax(clientEmail)) fieldError(errors, 'clientEmail', "Enter the client's email.");
		try {
			clientUrl = preformatUrl(src.clientUrl).toString();
		} catch (error) {
			fieldError(errors, 'clientUrl', error.message || "Enter the client's website.");
		}
	}
	const picked = Array.isArray(src.frameworks) ? src.frameworks.filter((fw) => FRAMEWORKS.includes(fw)) : [];
	if (!picked.length) fieldError(errors, 'frameworks', 'Choose at least one framework for the proposed cases.');
	const scope = normalizeScope(
		src.pages == null ? INCLUDED_PAGES : src.pages,
		src.depth == null ? INCLUDED_DEPTH : src.depth
	);
	if (!scope) fieldError(errors, 'scope', 'Choose 20, 40, 60, 80, 100, 150, or 200 pages, and 2 to 10 links deep.');
	const stagingAsk = staging.readIntake(src);
	stagingAsk.errors.forEach((row) => fieldError(errors, row.field, row.message));
	let baselineUrl = '';
	if (stagingAsk.staging) {
		const resolved = stagingParity.resolveBaselineUrl(src.baselineUrl, preformatUrl);
		if (!resolved.ok) fieldError(errors, 'baselineUrl', resolved.message);
		else baselineUrl = resolved.url;
	}
	const kept = scope && stagingAsk.staging ? staging.capScope(scope.pages, scope.depth) : scope;
	let target = null;
	try {
		target = preformatUrl(src.url);
	} catch (error) {
		fieldError(errors, 'url', error.message);
	}
	if (known && known.id === 'own' && target && emailSyntax(email) && !mailboxMatchesHost(email, target.hostname)) {
		fieldError(
			errors,
			'email',
			'Use an email at the same domain as the site. That shows the mailbox is on that host. It does not prove legal ownership.'
		);
	}
	let redesignUrl = '';
	if (known && known.id === 'redesign' && String(src.redesignUrl || '').trim()) {
		try {
			redesignUrl = preformatUrl(src.redesignUrl).toString();
		} catch (error) {
			fieldError(errors, 'redesignUrl', error.message || 'Enter the redesign URL to compare.');
		}
	}
	const releaseLabel = known && known.id === 'release' ? clean(src.releaseLabel, 120) : '';
	const compareWith =
		known && known.id === 'compare'
			? String(src.compareWith || '')
					.replace(/[^a-f0-9]/g, '')
					.slice(0, 32)
			: '';
	if (known && known.id === 'compare' && !compareWith)
		fieldError(errors, 'reason', 'Start a comparison from one of your reports.');
	const reason =
		known && known.id === 'other'
			? reasonText
			: known && known.id === 'redesign' && redesignUrl
				? known.label + ' · ' + redesignUrl
				: known && known.id === 'release' && releaseLabel
					? known.label + ' · ' + releaseLabel
					: known
						? known.label
						: '';
	const landing = landingSource(src.landing);
	return {
		errors,
		value:
			!errors.length && target
				? {
						name,
						email,
						reason,
						reasonCode,
						frameworks: picked,
						tools: normalizeTools(src.tools),
						pages: kept ? kept.pages : INCLUDED_PAGES,
						depth: kept ? kept.depth : INCLUDED_DEPTH,
						url: target.toString(),
						...(stagingAsk.staging ? { staging: true, stagingAttestVersion: staging.ATTEST_VERSION } : {}),
						...(baselineUrl ? { baselineUrl } : {}),
						termsVersion: src.termsVersion,
						deviceId: clean(src.deviceId, 80),
						clientName,
						clientEmail,
						clientUrl,
						redesignUrl,
						releaseLabel,
						ownership: known && known.id === 'own' ? 'mailbox-domain' : '',
						lang:
							['en', 'es', 'pt', 'de', 'fr', 'it'].indexOf(
								String(src.lang || '')
									.slice(0, 2)
									.toLowerCase()
							) === -1
								? ''
								: String(src.lang).slice(0, 2).toLowerCase(),
						pageLang: normalizePageLang(src.pageLang),
						section: src.section === true,
						targeted: src.targeted !== false,
						followUp: src.followUp === true,
						unlisted: src.unlisted === true,
						compareWith,
						query: landing.query,
						referrerHost: landing.referrerHost,
						// A staging host is never pinged to indexers (#4713).
						indexNowKey: stagingAsk.staging ? '' : clean(String(src.indexNowKey || '').replace(/[^a-f0-9]/gi, ''), 64),
					}
				: null,
	};
}

async function screenIntake(body, headers, options) {
	const intake = validateIntake(body);
	if (intake.errors.length) {
		return { ok: false, status: 400, error: intake.errors[0].message, fields: intake.errors };
	}
	const human = options && options.trusted ? { ok: true } : humanCheck(body, headers);
	if (!human.ok) return { ok: false, status: 403, error: human.message, fields: [] };
	if (!(await emailCanReceive(intake.value.email))) {
		return {
			ok: false,
			status: 400,
			error: 'That email domain does not accept mail.',
			fields: [{ field: 'email', message: 'That email domain does not accept mail.' }],
		};
	}
	if (intake.value.reasonCode === 'client' && !(await emailCanReceive(intake.value.clientEmail))) {
		return {
			ok: false,
			status: 400,
			error: 'The client email domain does not accept mail.',
			fields: [{ field: 'clientEmail', message: 'The client email domain does not accept mail.' }],
		};
	}
	return { ok: true, value: intake.value };
}

// Soft-gate free preview (#3478): URL only, no OAuth/terms/name. Private hosts already fail in preformatUrl.
function validateSoftPreview(body) {
	const src = body || {};
	const errors = [];
	if (src.compareWith) fieldError(errors, 'url', 'Compare stays gated. Paste one public URL for a free preview.');
	let target = null;
	try {
		target = preformatUrl(src.url);
	} catch (error) {
		fieldError(errors, 'url', error.message || 'Enter a public https URL.');
	}
	const landing = landingSource(src.landing);
	return {
		errors,
		value:
			!errors.length && target
				? {
						name: '',
						email: '',
						reason: 'Soft preview',
						reasonCode: 'soft-preview',
						frameworks: ['Playwright'],
						tools: [],
						pages: SOFT_PREVIEW_PAGES,
						depth: SOFT_PREVIEW_DEPTH,
						url: target.toString(),
						softPreview: true,
						termsVersion: '',
						deviceId: clean(src.deviceId, 80),
						lang:
							['en', 'es', 'pt', 'de', 'fr', 'it'].indexOf(
								String(src.lang || '')
									.slice(0, 2)
									.toLowerCase()
							) === -1
								? ''
								: String(src.lang).slice(0, 2).toLowerCase(),
						pageLang: normalizePageLang(src.pageLang),
						section: false,
						followUp: false,
						unlisted: true,
						compareWith: '',
						query: landing.query,
						referrerHost: landing.referrerHost,
						experimentArm: experimentArmFromQuery(landing.query),
						agencyHost: agencyHostFromQuery(landing.query),
						mapsPlaceId: clean(
							String(src.mapsPlaceId || src.placeId || '')
								.trim()
								.replace(/^places\//, ''),
							200
						),
					}
				: null,
	};
}

function experimentArmFromQuery(query) {
	try {
		const params = new URLSearchParams(String(query || '').replace(/^\?/, ''));
		const arm = String(params.get('arm') || params.get('utm_campaign') || '')
			.replace(/[^A-Za-z0-9._~-]/g, '')
			.slice(0, 40);
		return arm;
	} catch (error) {
		return '';
	}
}

function agencyHostFromQuery(query) {
	try {
		const params = new URLSearchParams(String(query || '').replace(/^\?/, ''));
		const host = String(params.get('agency') || '')
			.toLowerCase()
			.replace(/^https?:\/\//, '')
			.replace(/^www\./, '')
			.split('/')[0]
			.replace(/[^a-z0-9.-]/g, '')
			.slice(0, 80);
		return host && host.includes('.') ? host : '';
	} catch (error) {
		return '';
	}
}

async function screenSoftPreview(body, headers) {
	const intake = validateSoftPreview(body);
	if (intake.errors.length) {
		return { ok: false, status: 400, error: intake.errors[0].message, fields: intake.errors };
	}
	const human = humanCheck(body, headers);
	if (!human.ok) return { ok: false, status: 403, error: human.message, fields: [] };
	try {
		await assertPublic(new URL(intake.value.url).hostname);
	} catch (error) {
		return {
			ok: false,
			status: 400,
			error: error.message || 'That address is not a public website.',
			fields: [{ field: 'url', message: error.message || 'That address is not a public website.' }],
		};
	}
	return { ok: true, value: intake.value };
}

function normalizeFrameworks(list) {
	const source = Array.isArray(list) ? list : String(list || '').split(',');
	const seen = new Set();
	const picked = [];
	source.forEach((item) => {
		const name = FRAMEWORKS.find(
			(fw) =>
				fw.toLowerCase() ===
				String(item || '')
					.trim()
					.toLowerCase()
		);
		if (name && !seen.has(name)) {
			seen.add(name);
			picked.push(name);
		}
	});
	return picked;
}

function normalizeTools(list) {
	const source = Array.isArray(list) ? list : String(list || '').split(',');
	const seen = new Set();
	const picked = [];
	source.forEach((item) => {
		const name = SPECIALIST_TOOLS.find(
			(tool) =>
				tool.toLowerCase() ===
				String(item || '')
					.trim()
					.toLowerCase()
		);
		if (name && !seen.has(name)) {
			seen.add(name);
			picked.push(name);
		}
	});
	return picked;
}

function priceFor(list, tools) {
	const frameworks = normalizeFrameworks(
		list && list.frameworks != null && !Array.isArray(list) ? list.frameworks : list
	);
	const named = normalizeTools(list && list.tools != null && !Array.isArray(list) ? list.tools : tools);
	if (!frameworks.length) {
		const error = new Error('Choose at least one framework.');
		error.status = 400;
		throw error;
	}
	const items = frameworks.concat(named);
	const count = items.length;
	const cents = unitCents(count);
	return {
		frameworks,
		tools: named,
		count,
		cents,
		usd: cents / 100,
		each: Math.round(cents / count) / 100,
		discount: items.map((name, index) => ({
			name,
			framework: name,
			n: index + 1,
			percent: 0,
			usd: itemCents(index + 1) / 100,
		})),
	};
}

function normalizeBundle(id) {
	const key = String(id || '')
		.trim()
		.toLowerCase();
	return FULL_STACK_BUNDLES[key] || null;
}

function sameNameSet(left, right) {
	const a = (left || []).slice().sort();
	const b = (right || []).slice().sort();
	return a.length === b.length && a.every((name, index) => name === b[index]);
}

// Flat Full Stack SKU (#3482). Contents must match the locked Starter / Complete sets.
function priceForBundle(id) {
	const bundle = normalizeBundle(id);
	if (!bundle) {
		const error = new Error('That Full Stack bundle is not offered. No charge was made.');
		error.status = 400;
		throw error;
	}
	const frameworks = normalizeFrameworks(bundle.frameworks);
	const tools = normalizeTools(bundle.tools);
	const items = frameworks.concat(tools);
	const listCents = unitCents(items.length);
	return {
		bundle: bundle.id,
		bundleName: bundle.name,
		frameworks,
		tools,
		count: items.length,
		cents: bundle.cents,
		usd: bundle.cents / 100,
		listUsd: listCents / 100,
		each: Math.round(bundle.cents / items.length) / 100,
		discount: items.map((name, index) => ({
			name,
			framework: name,
			n: index + 1,
			percent: 0,
			usd: itemCents(index + 1) / 100,
		})),
	};
}

function bundleOf(frameworks, tools) {
	const fw = normalizeFrameworks(frameworks);
	const named = normalizeTools(tools);
	return (
		Object.keys(FULL_STACK_BUNDLES)
			.map((id) => FULL_STACK_BUNDLES[id])
			.find((row) => sameNameSet(row.frameworks, fw) && sameNameSet(row.tools, named)) || null
	);
}

// The full unlock of one report, less a fix list already bought on it (creditCents comes from the run, never the asker).
function priceForReport(list, tools, creditCents, options) {
	const bundleId = options && options.bundle;
	if (bundleId) {
		const priced = priceForBundle(bundleId);
		const credit = Math.round(Number(creditCents) || 0);
		if (!credit) return priced;
		if (credit !== FIXLIST_CENTS) {
			const error = new Error('The credit on this charge is not a QA-lab credit. No charge was made.');
			error.status = 400;
			throw error;
		}
		const cents = priced.cents - credit;
		return Object.assign({}, priced, { cents, usd: cents / 100, creditUsd: credit / 100 });
	}
	const priced = priceFor(list, tools);
	const credit = Math.round(Number(creditCents) || 0);
	if (!credit) return priced;
	if (credit !== FIXLIST_CENTS) {
		const error = new Error('The credit on this charge is not a QA-lab credit. No charge was made.');
		error.status = 400;
		throw error;
	}
	const cents = priced.cents - credit;
	return Object.assign({}, priced, { cents, usd: cents / 100, creditUsd: credit / 100 });
}

function priceForFixList() {
	return { usd: FIXLIST_CENTS / 100, cents: FIXLIST_CENTS, count: 1, frameworks: [], layers: [] };
}

function priceForLocalFixPack() {
	return { usd: LOCAL_FIXPACK_CENTS / 100, cents: LOCAL_FIXPACK_CENTS, count: 1, frameworks: [], layers: [] };
}

function priceForDeep() {
	return { usd: DEEP_CENTS / 100, cents: DEEP_CENTS, count: 1, frameworks: [], layers: [] };
}

function priceForFix(packageId, host) {
	const pkg = fixOffers.packageById(packageId);
	if (!pkg) {
		const error = new Error('That fix package is not offered. No charge was made.');
		error.status = 400;
		throw error;
	}
	const usd = fixOffers.usdOf(pkg, Date.now());
	return {
		usd,
		cents: usd * 100,
		count: 1,
		frameworks: [],
		layers: [],
		package: pkg.id,
		host: String(host || '').slice(0, 120),
	};
}

function normalizeLayers(list) {
	const source = Array.isArray(list) ? list : String(list || '').split(',');
	const seen = new Set();
	const picked = [];
	source.forEach((item) => {
		const name = LAYERS.find(
			(layer) =>
				layer.toLowerCase() ===
				String(item || '')
					.trim()
					.toLowerCase()
		);
		if (name && !seen.has(name)) {
			seen.add(name);
			picked.push(name);
		}
	});
	return picked;
}

function priceForLayers(list) {
	const layers = normalizeLayers(list);
	if (!layers.length) {
		const error = new Error('Choose at least one kind of test case.');
		error.status = 400;
		throw error;
	}
	const count = layers.length;
	const cents = scheduleCents(count);
	return {
		layers,
		count,
		cents,
		usd: cents / 100,
		each: Math.round(cents / count) / 100,
	};
}

function normalizeScope(pages, depth) {
	const pageCount = PAGE_CHOICES.find((item) => item === Number(pages));
	const depthCount = DEPTH_CHOICES.find((item) => item === Number(depth));
	if (!pageCount || !depthCount) return null;
	return { pages: pageCount, depth: depthCount };
}

function priceForScope(pages, depth) {
	const scope = normalizeScope(pages, depth);
	if (!scope) {
		const error = new Error('Choose 20, 40, 60, 80, 100, 150, or 200 pages, and 2 to 10 links deep.');
		error.status = 400;
		throw error;
	}
	const pageCents = PAGE_CENTS[scope.pages];
	const depthCents = DEPTH_CENTS[scope.depth];
	const cents = pageCents + depthCents;
	return {
		pages: scope.pages,
		depth: scope.depth,
		pageCents,
		depthCents,
		cents,
		usd: cents / 100,
		pageUsd: pageCents / 100,
		depthUsd: depthCents / 100,
	};
}

function budgetMs(pages) {
	return Math.min(TOTAL_MS, 15000 + Number(pages) * 1500);
}

// The frameworks, tools and scope are kept so the credit it buys matches the comparison runs; none of them adds to the price.
function priceForCompare(options) {
	const src = options || {};
	const scope = priceForScope(src.pages, src.depth);
	const frameworks = normalizeFrameworks(src.frameworks);
	const tools = normalizeTools(src.tools);
	if (!frameworks.length) {
		const error = new Error('Choose at least one framework.');
		error.status = 400;
		throw error;
	}
	const competitors = src.competitors == null || src.competitors === '' ? 1 : Number(src.competitors);
	if (!Number.isInteger(competitors) || competitors < 1 || competitors > MAX_COMPETITORS) {
		const error = new Error('Compare with one to ' + MAX_COMPETITORS + ' competitors.');
		error.status = 400;
		throw error;
	}
	const cents = COMPARE_CENTS * competitors;
	return {
		billing: 'compare',
		frameworks,
		tools,
		pages: scope.pages,
		depth: scope.depth,
		count: competitors,
		competitors,
		eachUsd: COMPARE_CENTS / 100,
		frameworkUsd: 0,
		discount: [],
		scopeUsd: 0,
		pageUsd: 0,
		depthUsd: 0,
		cents,
		usd: cents / 100,
	};
}

// A run with compareWith is a comparison, whatever billing the asker sends.
function priceForRun(options) {
	const src = options || {};
	if (src.compareWith) return priceForCompare(src);
	const scope = priceForScope(src.pages, src.depth);
	const billing = src.billing === 'scope' ? 'scope' : 'run';
	if (src.bundle && billing !== 'scope') {
		const priced = priceForBundle(src.bundle);
		const cents = priced.cents + scope.cents;
		return Object.assign({}, priced, {
			billing,
			pages: scope.pages,
			depth: scope.depth,
			frameworkUsd: priced.usd,
			scopeUsd: scope.usd,
			pageUsd: scope.pageUsd,
			depthUsd: scope.depthUsd,
			cents,
			usd: cents / 100,
		});
	}
	const frameworks = normalizeFrameworks(src.frameworks);
	const tools = normalizeTools(src.tools);
	if (!frameworks.length) {
		const error = new Error('Choose at least one framework.');
		error.status = 400;
		throw error;
	}
	const items = frameworks.concat(billing === 'scope' ? [] : tools);
	const frameworkCents = billing === 'scope' ? 0 : unitCents(items.length);
	const cents = frameworkCents + scope.cents;
	if (!cents) {
		const error = new Error('This review is included. No charge was made.');
		error.status = 400;
		throw error;
	}
	return {
		billing,
		frameworks,
		tools: billing === 'scope' ? [] : tools,
		pages: scope.pages,
		depth: scope.depth,
		count: items.length,
		frameworkUsd: frameworkCents / 100,
		discount: items.map((name, index) => ({ name, n: index + 1, percent: 0, usd: itemCents(index + 1) / 100 })),
		scopeUsd: scope.usd,
		pageUsd: scope.pageUsd,
		depthUsd: scope.depthUsd,
		cents,
		usd: cents / 100,
	};
}

function signReport(report) {
	const lines = (report.cases || []).map((item) => [item.id, item.layer, item.title].join('|'));
	const body = ['QA-lab URL Review', 'https://carlosandmunoz.com', report.id, report.fetchedAt, report.host]
		.concat(lines)
		.join('\n');
	const sha256 = crypto.createHash('sha256').update(body).digest('hex');
	const mark =
		'⟨QA⟩ ' +
		sha256
			.slice(0, 16)
			.replace(/(.{4})/g, '$1·')
			.replace(/·$/, '');
	return { alg: 'SHA-256', sha256, mark, issuer: 'QA-lab URL Review', origin: 'https://qalabreview.com' };
}

function sameFrameworks(left, right) {
	const a = normalizeFrameworks(left).slice().sort().join('|');
	const b = normalizeFrameworks(right).slice().sort().join('|');
	return a.length > 0 && a === b;
}

function sameTools(left, right) {
	return normalizeTools(left).slice().sort().join('|') === normalizeTools(right).slice().sort().join('|');
}

function toolsForCharge(applicable, asked) {
	const allowed = normalizeTools((applicable || []).map((item) => (item && item.name ? item.name : item)));
	if (asked == null) return allowed;
	const wanted = new Set(normalizeTools(asked));
	return allowed.filter((name) => wanted.has(name));
}

function priceForCredentials() {
	return { usd: CREDENTIALS_CENTS / 100, cents: CREDENTIALS_CENTS, count: 1, frameworks: [], layers: [] };
}

// A pass is its plan's price, flat: no return step and no code.
function priceForPass(id) {
	const cents = PASS_CENTS[String(id || '')];
	if (!cents) {
		const error = new Error('Choose the Freelancer, Team, or Pro pass. No charge was made.');
		error.status = 400;
		throw error;
	}
	return { usd: cents / 100, cents, count: 1, plan: String(id), frameworks: [], layers: [] };
}

// What a run on a pass asks for beyond the plan: 5 USD for each framework or tool past the plan's allowance, in
// page order, and the difference between the page and depth steps chosen and the plan's. A plan with tools counts
// frameworks only. `plan` carries { id, frameworks, tools, pages, depth }; nothing here is discounted.
function priceForPassExtras(plan, request) {
	const src = request || {};
	const frameworks = normalizeFrameworks(src.frameworks);
	const tools = normalizeTools(src.tools);
	if (!frameworks.length) {
		const error = new Error('Choose at least one framework.');
		error.status = 400;
		throw error;
	}
	const scope = priceForScope(
		src.pages == null ? INCLUDED_PAGES : src.pages,
		src.depth == null ? INCLUDED_DEPTH : src.depth
	);
	const items = frameworks.concat(tools);
	const counted = plan.tools ? frameworks : items;
	const over = new Set(counted.slice(Math.max(0, Number(plan.frameworks) || 0)));
	const frameworkCents = over.size * EXTRA_FRAMEWORK_USD * 100;
	const pageCents = Math.max(0, PAGE_CENTS[scope.pages] - (PAGE_CENTS[plan.pages] || 0));
	const depthCents = Math.max(0, DEPTH_CENTS[scope.depth] - (DEPTH_CENTS[plan.depth] || 0));
	const cents = frameworkCents + pageCents + depthCents;
	return {
		billing: 'pass',
		plan: plan.id,
		frameworks,
		tools,
		pages: scope.pages,
		depth: scope.depth,
		count: items.length,
		extra: Array.from(over),
		frameworkUsd: frameworkCents / 100,
		discount: items.map((name, index) => ({
			name,
			n: index + 1,
			percent: 0,
			usd: over.has(name) ? EXTRA_FRAMEWORK_USD : 0,
		})),
		scopeUsd: (pageCents + depthCents) / 100,
		pageUsd: pageCents / 100,
		depthUsd: depthCents / 100,
		cents,
		usd: cents / 100,
	};
}

function priceForAlerts(count) {
	const n = Math.round(Number(count));
	if (!Number.isInteger(n) || n < 1 || n > 8) {
		const error = new Error('Choose the signals this payment opens.');
		error.status = 400;
		throw error;
	}
	const cents = scheduleCents(n);
	return { usd: cents / 100, cents, count: n, alertCount: n, frameworks: [], layers: [] };
}

function chargedUsd(options) {
	const purpose = options && options.purpose;
	const priced =
		purpose === 'pass'
			? priceForPass(options.plan)
			: purpose === 'new-run' && options.passPlan
				? priceForPassExtras(options.passPlan, options)
				: purpose === 'fixlist'
					? priceForFixList()
					: purpose === 'local-fixpack'
						? priceForLocalFixPack()
					: purpose === 'deep'
						? priceForDeep()
						: purpose === 'fix'
							? priceForFix(options.fixPackage, options.fixHost)
							: purpose === 'cases'
								? priceForLayers(options.layers)
								: purpose === 'credentials'
									? priceForCredentials()
									: purpose === 'alerts'
										? priceForAlerts(options.alertCount)
										: purpose === 'new-run'
											? priceForRun(options)
											: priceForReport(
													options && options.frameworks,
													options && options.tools,
													options && options.creditCents,
													options
												);
	const usd = Number(options && options.priceUsd);
	const list = options && options.listUsd != null ? Number(options.listUsd) : usd;
	if (Math.round(list * 100) !== priced.cents) {
		const error = new Error(
			purpose === 'cases'
				? 'The charge does not match the selected kinds of test cases.'
				: purpose === 'new-run'
					? 'The charge does not match this review.'
					: 'The charge does not match the selected frameworks.'
		);
		error.status = 400;
		throw error;
	}
	const cents = Math.round(usd * 100);
	if (cents === priced.cents) return priced;
	const floor =
		purpose === 'fixlist' ||
		purpose === 'local-fixpack' ||
		purpose === 'deep' ||
		purpose === 'fix' ||
		priced.billing === 'compare' ||
		priced.billing === 'pass'
			? priced.cents
			: floorCents(priced.cents);
	if (!(cents < priced.cents && cents >= floor)) {
		const error = new Error('The discount on this charge is out of range. No charge was made.');
		error.status = 400;
		throw error;
	}
	return Object.assign({}, priced, { cents, usd: cents / 100 });
}

function sameScope(row, scope) {
	const pages = PAGE_CHOICES.indexOf(Number(row && row.pages)) === -1 ? INCLUDED_PAGES : Number(row.pages);
	const depth = DEPTH_CHOICES.indexOf(Number(row && row.depth)) === -1 ? INCLUDED_DEPTH : Number(row.depth);
	return pages === scope.pages && depth === scope.depth;
}

function rowsOf(rows, identity) {
	const deviceId = identity && identity.deviceId;
	const ip = identity && identity.ip;
	return (rows || []).filter((row) => row && (row.deviceId === deviceId || (ip && row.ip === ip)));
}

// How the next plain run of this browser or network is billed: before any finished run only a wider or
// deeper read is paid ("scope"); after one, frameworks, tools and scope are ("run").
function standingFor(rows, identity) {
	const completed = rowsOf(rows, identity).some((row) => row.status === 'complete');
	return { billing: completed ? 'run' : 'scope' };
}

// Unpaid UI/server locks (#5301): first free round only 20 pages × 2 links deep; after that every
// unpaid full run is locked until payment, a pass, or a free account.
function unpaidGates({ billing, free, passOpen } = {}) {
	const paid = !!free || !!passOpen;
	const round = billing === 'run' ? 'run' : 'scope';
	return {
		includedPages: INCLUDED_PAGES,
		includedDepth: INCLUDED_DEPTH,
		lockAboveIncluded: !paid && round === 'scope',
		lockAllScope: !paid && round === 'run',
	};
}

function judgeAttempts(rows, identity, request) {
	const now = Date.now();
	const day = 24 * 60 * 60 * 1000;
	const frameworks = Array.isArray(request) ? request : request && request.frameworks;
	const tools = !Array.isArray(request) && request ? request.tools : [];
	const askedPages = !Array.isArray(request) && request && request.pages != null ? request.pages : INCLUDED_PAGES;
	const askedDepth = !Array.isArray(request) && request && request.depth != null ? request.depth : INCLUDED_DEPTH;
	const mine = rowsOf(rows, identity);
	const stops = mine.filter((row) => row.status === 'stopped' && now - Date.parse(row.createdAt || 0) < day);
	if (stops.length >= 3) {
		return { ok: false, code: 'stopped', message: 'This browser or network stopped three reviews in the last day.' };
	}
	let scope = null;
	let frameworksPriced = null;
	try {
		scope = priceForScope(askedPages, askedDepth);
		frameworksPriced = priceFor(frameworks, tools);
	} catch (error) {
		return { ok: false, code: 'invalid', message: error.message || 'Choose the size of the review.' };
	}
	const used = new Set(mine.filter((row) => row.status === 'run-credit-used').map((row) => row.creditId));
	const compareWith = !Array.isArray(request) && request ? String(request.compareWith || '') : '';
	const billing = standingFor(mine, identity).billing;
	const testRun = !Array.isArray(request) && !!(request && request.test);
	// A sandbox credit pays only for a test run, and a live credit only for a live one.
	// A credit bought for a comparison pays for that comparison only, and a plain credit never pays for one.
	// A first run's credit pays for its scope only, so it carries no tools; the extras over a pass are spent by the pass.
	const credit = mine.find(
		(row) =>
			row.status === 'run-credit' &&
			row.passExtra !== true &&
			!used.has(row.id) &&
			(row.test === true) === testRun &&
			sameFrameworks(row.frameworks, frameworksPriced.frameworks) &&
			sameTools(row.tools, billing === 'scope' && !compareWith ? [] : frameworksPriced.tools) &&
			sameScope(row, scope) &&
			String(row.compareWith || '') === compareWith
	);
	// A comparison is 9 USD for each competitor, whichever device ran the first review.
	const compare = !!compareWith;
	if (!compare && billing === 'scope' && scope.cents === 0) return { ok: true };
	if (credit) return { ok: true, consumeId: credit.id };
	const priced = compare
		? priceForCompare({ frameworks, tools, pages: scope.pages, depth: scope.depth })
		: priceForRun({ frameworks, tools, pages: scope.pages, depth: scope.depth, billing });
	return {
		ok: false,
		code: 'payment',
		message: compare
			? 'A comparison is 9 USD for each competitor and asks for payment before it starts.'
			: billing === 'run'
				? 'Another review asks for payment before it starts.'
				: 'A wider or deeper review asks for payment before it starts.',
		priceUsd: priced.usd,
		count: priced.count,
		frameworks: priced.frameworks,
		tools: priced.tools,
		pages: priced.pages,
		depth: priced.depth,
		billing: priced.billing,
		frameworkUsd: priced.frameworkUsd,
		scopeUsd: priced.scopeUsd,
		pageUsd: priced.pageUsd,
		depthUsd: priced.depthUsd,
	};
}

// The paid extras over a pass that this run asks for: the same frameworks, tools and scope, by the same address,
// and not spent yet. A run on a pass spends it together with the pass run.
function passExtraCredit(rows, email, request) {
	const address = String(email || '')
		.trim()
		.toLowerCase();
	const src = request || {};
	const scope = normalizeScope(
		src.pages == null ? INCLUDED_PAGES : src.pages,
		src.depth == null ? INCLUDED_DEPTH : src.depth
	);
	if (!address || !scope) return null;
	return (
		(rows || []).find(
			(row) =>
				row &&
				row.status === 'run-credit' &&
				row.passExtra === true &&
				!row.usedAt &&
				String(row.email || '')
					.trim()
					.toLowerCase() === address &&
				sameFrameworks(row.frameworks, src.frameworks) &&
				sameTools(row.tools, src.tools) &&
				sameScope(row, scope)
		) || null
	);
}

function normalizeUrl(input) {
	let parsed;
	try {
		parsed = new URL(clean(input, 2000));
	} catch (error) {
		throw new Error('Enter a valid https URL.');
	}
	if (parsed.protocol !== 'https:') throw new Error('Only https URLs can be reviewed.');
	if (parsed.username || parsed.password) throw new Error('Remove the username and password from the URL.');
	if (parsed.port && parsed.port !== '443') throw new Error('Only the standard https port can be reviewed.');
	if (hostBlocked(parsed.hostname) || (net.isIP(parsed.hostname) && ipBlocked(parsed.hostname))) {
		throw new Error('That address is not a public website.');
	}
	parsed.hash = '';
	return parsed;
}

async function assertPublic(hostname) {
	if (hostBlocked(hostname)) throw new Error('That address is not a public website.');
	if (net.isIP(hostname)) {
		if (ipBlocked(hostname)) throw new Error('That address is not a public website.');
		return hostname;
	}
	let records = [];
	try {
		records = await dns.lookup(hostname, { all: true, verbatim: true });
	} catch (error) {
		throw new Error('The host name did not resolve.');
	}
	if (!records.length) throw new Error('The host name did not resolve.');
	records.forEach((record) => {
		if (ipBlocked(record.address)) throw new Error('That host points at a private address.');
	});
	return (records.find((record) => record.family === 4) || records[0]).address;
}

// Inflates at most MAX_BYTES * 5; past that it keeps the start of the input, so a huge file still yields its first part.
function inflateWithin(buffer, run) {
	let input = buffer;
	for (let tries = 0; tries < 8 && input.length; tries += 1) {
		try {
			return run(input, { maxOutputLength: MAX_BYTES * 5 });
		} catch (error) {
			if (!error || error.code !== 'ERR_BUFFER_TOO_LARGE') throw error;
			input = input.subarray(0, Math.floor(input.length / 2));
		}
	}
	return Buffer.alloc(0);
}

function gunzip(buffer) {
	return inflateWithin(buffer, (input, limit) =>
		zlib.gunzipSync(input, Object.assign({ finishFlush: zlib.constants.Z_SYNC_FLUSH }, limit))
	);
}

// Some servers compress the response even though the request sends no accept-encoding,
// and .gz files (sitemaps) arrive as gzip bytes with no content-encoding at all.
function decodeBody(buffer, encoding) {
	const kind = String(encoding || '')
		.trim()
		.toLowerCase();
	const gzipped = (bytes) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
	try {
		let bytes = buffer;
		if (kind === 'gzip' || kind === 'x-gzip') bytes = gunzip(buffer);
		else if (kind === 'deflate') {
			try {
				bytes = inflateWithin(buffer, (input, limit) =>
					zlib.inflateSync(input, Object.assign({ finishFlush: zlib.constants.Z_SYNC_FLUSH }, limit))
				);
			} catch (error) {
				bytes = inflateWithin(buffer, (input, limit) =>
					zlib.inflateRawSync(input, Object.assign({ finishFlush: zlib.constants.Z_SYNC_FLUSH }, limit))
				);
			}
		} else if (kind === 'br')
			bytes = inflateWithin(buffer, (input, limit) =>
				zlib.brotliDecompressSync(input, Object.assign({ finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH }, limit))
			);
		if (gzipped(bytes)) bytes = gunzip(bytes);
		return bytes.toString('utf8');
	} catch (error) {
		return '';
	}
}

// The connection only reads the certificate the server sends; nothing is requested over it, and the
// request that follows verifies the whole chain against the usual roots.
function serverLeaf(hostname, pinned) {
	return new Promise((resolve, reject) => {
		const socket = tls.connect(
			{
				host: pinned,
				port: 443,
				servername: net.isIP(hostname) ? undefined : hostname,
				rejectUnauthorized: false,
				timeout: ISSUER_TIMEOUT_MS,
			},
			() => {
				const peer = socket.getPeerCertificate();
				socket.destroy();
				if (!peer || !peer.raw) reject(new Error('The server sent no certificate.'));
				else resolve(new crypto.X509Certificate(peer.raw));
			}
		);
		socket.on('timeout', () => socket.destroy(new Error('The certificate read took too long.')));
		socket.on('error', reject);
	});
}

// Must answer asynchronously: answered in the same tick, a connect error (an IPv6 address on an IPv4-only runner)
// reaches the socket before the request listens for it and ends the process instead of rejecting.
function pinnedLookup(pinned) {
	return (hostname, options, callback) => {
		if (typeof options === 'function') {
			callback = options;
			options = {};
		}
		const family = net.isIP(pinned);
		process.nextTick(() => {
			if (options && options.all) callback(null, [{ address: pinned, family }]);
			else callback(null, pinned, family);
		});
	};
}

async function issuerBytes(raw) {
	const target = new URL(raw);
	if (
		!/^https?:$/.test(target.protocol) ||
		target.username ||
		target.password ||
		(target.port && !['80', '443'].includes(target.port))
	)
		throw new Error('The AIA address is not a plain public URL.');
	const pinned = await assertPublic(target.hostname);
	return new Promise((resolve, reject) => {
		const lib = target.protocol === 'https:' ? https : http;
		const chunks = [];
		let size = 0;
		const req = lib.request(
			{
				protocol: target.protocol,
				hostname: target.hostname,
				port: target.port || (target.protocol === 'http:' ? 80 : 443),
				path: target.pathname + target.search,
				method: 'GET',
				timeout: ISSUER_TIMEOUT_MS,
				headers: { 'user-agent': USER_AGENT, connection: 'close' },
				lookup: pinnedLookup(pinned),
			},
			(res) => {
				if (res.statusCode !== 200) {
					req.destroy();
					reject(new Error('The AIA address answered ' + res.statusCode + '.'));
					return;
				}
				res.on('data', (chunk) => {
					size += chunk.length;
					if (size > ISSUER_MAX_BYTES) {
						req.destroy();
						reject(new Error('The AIA certificate is too large.'));
						return;
					}
					chunks.push(chunk);
				});
				res.on('end', () => resolve(Buffer.concat(chunks)));
				res.on('error', reject);
			}
		);
		req.on('timeout', () => req.destroy(new Error('The AIA address took too long.')));
		req.on('error', reject);
		req.end();
	});
}

const commonName = (subject) =>
	(String(subject || '').match(/^CN=(.+)$/m) || [])[1] || String(subject || '').split('\n')[0];

function issuedBy(child, parent) {
	try {
		return !!parent && parent.ca && child.checkIssued(parent) && child.verify(parent.publicKey);
	} catch (error) {
		return false;
	}
}

// Parsed once. A fetched issuer is done when a root already in the trust store signed it.
let trustAnchors = null;
function anchored(cert) {
	if (!trustAnchors) {
		trustAnchors = tls.rootCertificates
			.map((pem) => {
				try {
					return new crypto.X509Certificate(pem);
				} catch (error) {
					return null;
				}
			})
			.filter(Boolean);
	}
	return trustAnchors.some((root) => issuedBy(cert, root));
}

async function missingIntermediate(hostname, pinned) {
	const leaf = await serverLeaf(hostname, pinned);
	const extras = [];
	let current = leaf;
	for (let hop = 0; hop < CHAIN_HOPS; hop += 1) {
		const from = (String(current.infoAccess || '').match(/^CA Issuers - URI:(https?:\/\/\S+)$/m) || [])[1];
		if (!from) break;
		let issuer = null;
		try {
			issuer = new crypto.X509Certificate(await issuerBytes(from));
		} catch (error) {
			issuer = null;
		}
		if (!issuedBy(current, issuer)) break;
		extras.push({ pem: issuer.toString(), name: clean(commonName(issuer.subject), 120), from: clean(from, 200) });
		if (anchored(issuer)) break;
		current = issuer;
	}
	if (!extras.length) return null;
	return {
		pem: extras.map((row) => row.pem),
		issuer: extras
			.map((row) => row.name)
			.filter(Boolean)
			.join(', '),
		from: extras.map((row) => row.from).join(', '),
	};
}

async function requestOnce(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, extraHeaders) {
	try {
		return await requestDirect(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, extraHeaders);
	} catch (error) {
		if (!error || !CHAIN_GAP.has(error.code) || target.protocol !== 'https:' || INTERMEDIATES.has(target.hostname))
			throw error;
		const chain = await missingIntermediate(target.hostname, pinned).catch(() => null);
		if (!chain) throw error;
		if (INTERMEDIATES.size >= 500) INTERMEDIATES.clear();
		INTERMEDIATES.set(target.hostname, chain);
		return requestDirect(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, extraHeaders);
	}
}

// alkompis.se folds a Content-Security-Policy-Report-Only line with LF and a tab, not CRLF.
// Node's strict parser then throws "Parse Error: Missing expected CR after header value" (HPE_CR_EXPECTED).
// tekjemarket.com puts line feeds inside a Content-Security-Policy value (HPE_INVALID_HEADER_TOKEN).
// Curl and Chrome read those pages. One retry uses Node's lenient parser, which joins the folded line.
function foldedHeader(error) {
	return (
		!!error &&
		(error.code === 'HPE_CR_EXPECTED' ||
			error.message === 'Parse Error: Missing expected CR after header value' ||
			error.code === 'HPE_INVALID_HEADER_TOKEN' ||
			error.message === 'Parse Error: Invalid header value char')
	);
}

function requestDirect(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, extraHeaders) {
	return requestAttempt(
		target,
		pinned,
		isStopped,
		keepPartial,
		acceptLanguage,
		agent,
		cookie,
		false,
		extraHeaders
	).catch((error) => {
		if (!foldedHeader(error)) throw error;
		return requestAttempt(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, true, extraHeaders);
	});
}

function requestAttempt(target, pinned, isStopped, keepPartial, acceptLanguage, agent, cookie, lenient, extraHeaders) {
	const chain = target.protocol === 'https:' ? INTERMEDIATES.get(target.hostname) : null;
	return new Promise((resolve, reject) => {
		const lib = target.protocol === 'https:' ? https : http;
		let settled = false;
		let watch = null;
		let deadline = null;
		let haltError = null;
		const finish = (fn, value) => {
			if (settled) return;
			settled = true;
			clearInterval(watch);
			clearTimeout(deadline);
			fn(value);
		};
		const giveUp = (error) => {
			haltError = error;
			req.destroy(error);
			finish(reject, error);
		};
		let keepArrived = null;
		const slow = () => {
			if (!settled && keepArrived && keepArrived()) return;
			giveUp(new Error(req.socket && req.socket.connecting ? UNREACHABLE : 'The page took too long.'));
		};
		const req = lib.request(
			{
				protocol: target.protocol,
				hostname: target.hostname,
				port: target.port || (target.protocol === 'http:' ? 80 : 443),
				path: target.pathname + target.search,
				method: 'GET',
				timeout: PAGE_TIMEOUT_MS,
				maxHeaderSize: MAX_HEADER_BYTES,
				headers: Object.assign(
					readHeaders(),
					agent ? { 'user-agent': agent } : {},
					{ connection: 'close' },
					acceptLanguage ? { 'accept-language': acceptLanguage } : {},
					cookie ? { cookie } : {},
					extraHeaders || {},
					stagingAuth.originHeaders(target) || {}
				),
				ca: chain ? tls.rootCertificates.concat(chain.pem) : undefined,
				lookup: pinnedLookup(pinned),
				insecureHTTPParser: lenient === true,
			},
			(res) => {
				const chunks = [];
				let size = 0;
				let failed = null;
				let cert = null;
				try {
					const peer = res.socket && res.socket.getPeerCertificate ? res.socket.getPeerCertificate() : null;
					if (peer && peer.valid_to)
						cert = {
							validTo: peer.valid_to,
							issuer: clean((peer.issuer && (peer.issuer.O || peer.issuer.CN)) || '', 80),
						};
				} catch (error) {
					cert = null;
				}
				if (chain)
					cert = Object.assign(cert || {}, { missingIntermediate: chain.issuer, intermediateFrom: chain.from });
				const encoding = res.headers['content-encoding'];
				// A start page still arriving at the deadline is kept once its body has begun.
				if (keepPartial)
					keepArrived = () => {
						const body = decodeBody(Buffer.concat(chunks), encoding);
						if (!/<body[\s>]/i.test(body)) return false;
						req.destroy();
						finish(resolve, {
							status: res.statusCode || 0,
							headers: res.headers,
							body,
							cert,
							truncated: true,
							slow: true,
						});
						return true;
					};
				res.on('data', (chunk) => {
					size += chunk.length;
					if (size > MAX_BYTES) {
						if (keepPartial) {
							chunks.push(chunk.subarray(0, chunk.length - (size - MAX_BYTES)));
							req.destroy();
							finish(resolve, {
								status: res.statusCode || 0,
								headers: res.headers,
								body: decodeBody(Buffer.concat(chunks), encoding),
								cert,
								truncated: true,
							});
							return;
						}
						failed = new Error('The page is larger than the review limit.');
						giveUp(failed);
						return;
					}
					chunks.push(chunk);
				});
				res.on('end', () => {
					if (failed) finish(reject, failed);
					else
						finish(resolve, {
							status: res.statusCode || 0,
							headers: res.headers,
							body: decodeBody(Buffer.concat(chunks), encoding),
							cert,
						});
				});
				res.on('error', (error) => finish(reject, error));
			}
		);
		watch = setInterval(() => {
			if (isStopped && isStopped()) {
				haltError = new Error('stopped');
				haltError.code = 'STOPPED';
				req.destroy();
				finish(reject, haltError);
			}
		}, 150);
		deadline = setTimeout(slow, PAGE_TIMEOUT_MS);
		req.on('timeout', slow);
		req.on('error', (error) => finish(reject, haltError || headerOverflow(error)));
		req.end();
	});
}

function headerOverflow(error) {
	if (!error || error.code !== 'HPE_HEADER_OVERFLOW') return error;
	const blocked = new Error(HEADERS_TOO_LARGE + '.');
	blocked.code = 'HEADERS_TOO_LARGE';
	return blocked;
}

// A redirect that sets a cookie and points at itself is the page on the next hop, as Chrome reads it. The cookies belong
// to this one read. They go back only to the host that set them, never to the next site a redirect lands on.
function rememberCookies(jar, url, raw) {
	const lines = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
	const host = url.hostname.toLowerCase();
	lines.forEach((line) => {
		const parts = String(line)
			.split(';')
			.map((part) => part.trim())
			.filter(Boolean);
		const pair = parts[0] || '';
		const eq = pair.indexOf('=');
		if (eq <= 0) return;
		const name = pair.slice(0, eq).trim();
		const value = pair.slice(eq + 1).trim();
		if (!name || /[\s,;]/.test(name)) return;
		let domain = host;
		let hostOnly = true;
		let path = '/';
		let secure = false;
		let drop = false;
		parts.slice(1).forEach((part) => {
			const split = part.indexOf('=');
			const key = (split === -1 ? part : part.slice(0, split)).trim().toLowerCase();
			const setting = split === -1 ? '' : part.slice(split + 1).trim();
			if (key === 'domain' && setting) {
				domain = setting.replace(/^\./, '').toLowerCase();
				hostOnly = false;
			} else if (key === 'path' && setting.startsWith('/')) path = setting;
			else if (key === 'secure') secure = true;
			else if (key === 'max-age' && !(Number(setting) > 0)) drop = true;
		});
		if (hostOnly) domain = host;
		else if (!domain.includes('.') || (domain !== host && !host.endsWith('.' + domain))) return;
		const at = jar.findIndex((row) => row.name === name && row.domain === domain && row.path === path);
		if (drop) {
			if (at >= 0) jar.splice(at, 1);
			return;
		}
		const row = { name, value, domain, hostOnly, path, secure };
		if (at >= 0) jar[at] = row;
		else if (jar.length < 32) jar.push(row);
	});
}

function cookieHeader(jar, url) {
	const host = url.hostname.toLowerCase();
	const path = url.pathname || '/';
	let value = '';
	jar.forEach((row) => {
		if (row.secure && url.protocol !== 'https:') return;
		const domainOk = row.hostOnly ? row.domain === host : host === row.domain || host.endsWith('.' + row.domain);
		if (!domainOk) return;
		const prefix = row.path.endsWith('/') ? row.path : row.path + '/';
		if (path !== row.path && !path.startsWith(prefix)) return;
		const next = value ? value + '; ' + row.name + '=' + row.value : row.name + '=' + row.value;
		if (next.length <= 4096) value = next;
	});
	return value;
}

// Chrome reads an http:// address over https first (HTTPS-Upgrades) and falls back to http only when https fails. The review
// has no http fallback: it reads each http:// redirect over https once. When that https copy sends the review back to the
// same http address, the next http hop's Location is tried over https too. The http body is never the page. It fails as an
// http:// redirect when that gets no page.
function httpsUpgrade(next, upgrades) {
	if (next.port || upgrades.includes(next.href)) return '';
	upgrades.push(next.href);
	next.protocol = 'https:';
	return upgrades[upgrades.length - 1];
}

// One http hop's Location, only when it stays on the same host and names a different address. The body is discarded.
async function httpNext(target, isStopped, acceptLanguage, agent) {
	try {
		staging.assertAllowed(target);
		const pinned = await assertPublic(target.hostname);
		const res = await requestOnce(target, pinned, isStopped, false, acceptLanguage, agent);
		const location = header(res.headers, 'location');
		if (![301, 302, 303, 307, 308].includes(res.status) || !location) return null;
		const next = new URL(location, target);
		if (next.username || next.password || next.port) return null;
		if (next.protocol !== 'http:' && next.protocol !== 'https:') return null;
		if (next.hostname !== target.hostname || next.href === target.href) return null;
		return next;
	} catch (error) {
		if (error && error.code === 'STOPPED') throw error;
		return null;
	}
}

// The https address to request for an http:// redirect, or null when https has no page to read.
async function httpsAfter(next, upgrades, isStopped, acceptLanguage, agent) {
	const upgraded = httpsUpgrade(next, upgrades);
	if (upgraded) return { url: next, upgraded };
	if (!upgrades.includes(next.href)) return null;
	const hopped = await httpNext(next, isStopped, acceptLanguage, agent);
	if (!hopped) return null;
	if (hopped.protocol === 'https:') return { url: hopped, upgraded: '' };
	const again = httpsUpgrade(hopped, upgrades);
	if (!again) return null;
	return { url: hopped, upgraded: again };
}

const httpOnly = (href, tried) =>
	new Error(
		'The site redirected to ' +
			clean(href, 160) +
			', an http:// address' +
			(tried ? ', and the same address over https gave no page' : '') +
			'. The review only follows https.'
	);

// An https copy that refuses the review, shows a bot check, or is slow did serve https: it is read like any other first page,
// so headless Chrome still gets its turn. Only a failed connection or another error status counts as no page over https.
const upgradeRefused = (res, url) => [401, 403, 429].includes(res.status) || !!challengeOf(url, res.headers, res.body);
const upgradeSlow = (error) =>
	!!error && (error.code === 'HEADERS_TOO_LARGE' || /took too long/.test(error.message || ''));

async function fetchPublic(raw, isStopped, onPulse, keepPartial, acceptLanguage, agent, extraHeaders) {
	let current = normalizeUrl(raw);
	const started = Date.now();
	const upgrades = [];
	const jar = [];
	let upgraded = '';
	let pulses = 0;
	const timer = setInterval(() => {
		if (!onPulse || pulses >= 4) return;
		pulses += 1;
		const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
		onPulse('Waiting for ' + current.hostname + ' (' + seconds + 's).');
	}, 2000);
	try {
		for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
			if (isStopped && isStopped()) {
				const error = new Error('stopped');
				error.code = 'STOPPED';
				throw error;
			}
			staging.assertAllowed(current);
			const pinned = await assertPublic(current.hostname);
			if (onPulse) onPulse('The name ' + current.hostname + ' resolved. Requesting the page.');
			let res;
			try {
				res = await requestOnce(
					current,
					pinned,
					isStopped,
					keepPartial,
					acceptLanguage,
					agent,
					cookieHeader(jar, current),
					extraHeaders
				);
			} catch (error) {
				if (upgraded && !(error && error.code === 'STOPPED') && !upgradeSlow(error)) throw httpOnly(upgraded, true);
				if (error && typeof error === 'object' && !error.url) error.url = current.toString();
				throw error;
			}
			if (upgraded && res.status >= 400 && !upgradeRefused(res, current.toString())) throw httpOnly(upgraded, true);
			const location = res.headers.location;
			if ([301, 302, 303, 307, 308].includes(res.status) && location) {
				rememberCookies(jar, current, res.headers['set-cookie']);
				if (onPulse) onPulse('The page redirected. Following the next public https address.');
				const next = new URL(location, current);
				upgraded = '';
				if (next.protocol === 'http:') {
					const step = await httpsAfter(next, upgrades, isStopped, acceptLanguage, agent);
					if (!step) throw httpOnly(next.href, upgrades.includes(next.href));
					upgraded = step.upgraded;
					if (upgraded && onPulse)
						onPulse(
							'The site redirected to ' +
								clean(upgraded, 160) +
								', an http:// address. Requesting the same address over https, as Chrome does.'
						);
					current = normalizeUrl(step.url.toString());
					continue;
				}
				current = normalizeUrl(next.toString());
				continue;
			}
			return {
				url: current.toString(),
				requested: String(raw),
				hops: hop,
				status: res.status,
				headers: res.headers,
				body: res.body,
				truncated: !!res.truncated,
				slow: !!res.slow,
				cert: res.cert,
				ms: Date.now() - started,
			};
		}
		throw new Error('The page redirected too many times.');
	} finally {
		clearInterval(timer);
	}
}

function header(headers, name) {
	const value = headers[name.toLowerCase()];
	if (Array.isArray(value)) return value.join(', ');
	return value ? String(value) : '';
}

function setCookies(headers) {
	const raw = headers['set-cookie'];
	if (!raw) return [];
	return (Array.isArray(raw) ? raw : [raw])
		.map((line) => {
			const parts = String(line)
				.split(';')
				.map((part) => part.trim());
			const pair = parts[0] || '';
			const name = pair.split('=')[0];
			const flags = parts.slice(1).map((part) => part.toLowerCase());
			return {
				name: clean(name, 80),
				secure: flags.some((flag) => flag === 'secure'),
				httpOnly: flags.some((flag) => flag === 'httponly'),
				sameSite: (flags.find((flag) => flag.startsWith('samesite=')) || '').split('=')[1] || '',
			};
		})
		.filter((cookie) => cookie.name);
}

function decode(value) {
	const text = String(value || '')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;|&apos;/gi, "'")
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&#x([0-9a-f]+);/gi, (entity, hex) => {
			const code = parseInt(hex, 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
		})
		.replace(/&#(\d+);/g, (entity, dec) => {
			const code = Number(dec);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
		})
		.replace(/&amp;/gi, '&');
	return text.replace(/\s+/g, ' ').trim();
}

function attr(tag, name) {
	const match = String(tag).match(new RegExp('[\\s"\'/]' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
	return match ? decode(match[2] || match[3] || match[4] || '') : '';
}

// True for a bare attribute too (<img alt>), and never for the name inside another attribute's value.
function hasAttr(tag, name) {
	const bare = String(tag).replace(/"[^"]*"|'[^']*'/g, '""');
	return new RegExp('[\\s"\'/]' + name + '(?=[\\s=/>]|$)', 'i').test(bare);
}

// Controls a browser does not render or expose, such as honeypots and toggled-off widgets.
// Visually hidden classes (sr-only) stay counted: screen readers still reach those controls.
function hiddenTag(tag) {
	if (hasAttr(tag, 'hidden') || hasAttr(tag, 'inert')) return true;
	if (attr(tag, 'aria-hidden').toLowerCase() === 'true') return true;
	if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr(tag, 'style'))) return true;
	const classes = attr(tag, 'class').split(/\s+/).filter(Boolean);
	return (
		classes.some((name) => /^(?:d-none|hidden|is-hidden)$/.test(name)) &&
		!classes.some((name) => /^(?:d-(?:sm|md|lg|xl|xxl)-|(?:sm|md|lg|xl|2xl):)/.test(name))
	);
}

function collect(html, name) {
	return String(html || '').match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || [];
}

// Tag and block regexes here end in a branch, group 1, that takes an unclosed tag (and for blocks the rest of the
// text) so later starts do not each rescan it (#3965); that branch keeps its text and is never counted as a match.
const blankBlock = (block, open) => (open ? block : ' ');
const closedMatches = (re, text) => [...String(text).matchAll(re)].filter((m) => !m[1]).map((m) => m[0]);

function textOf(html, name) {
	const match = String(html || '').match(new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)</' + name + '>', 'i'));
	return match ? decode(match[1].replace(/<[^>]+>|(<[^>]*$)/g, blankBlock)) : '';
}

const AUTH_ROUTE = /\/(auth|oauth2?|log_?out|sign_?out)(\/|$|\?)/i;

// Rails UJS and similar send these as POST, PUT or DELETE, so a GET can answer 404 or 405 on a working site.
function actionLink(tag) {
	const method = attr(tag, 'data-method').trim().toLowerCase();
	if (method && method !== 'get') return true;
	return /(^|\s)nofollow(\s|$)/i.test(attr(tag, 'rel')) && AUTH_ROUTE.test(attr(tag, 'href'));
}

function outboundLink(from, href) {
	try {
		const next = new URL(href, from);
		if (!/^https?:$/.test(next.protocol) || next.hostname === new URL(from).hostname || hostBlocked(next.hostname))
			return '';
		next.hash = '';
		return next.toString();
	} catch (error) {
		return '';
	}
}

const OUTBOUND_MAX = 40;
const OUTBOUND_AT_ONCE = 6;
const OUTBOUND_MS = 8000;
const OUTBOUND_BLOCKED = [401, 403, 429, 999];
const SHORTENERS =
	/^(bit\.ly|t\.co|goo\.gl|ow\.ly|tinyurl\.com|lnkd\.in|buff\.ly|rebrand\.ly|cutt\.ly|is\.gd|youtu\.be|amzn\.to|fb\.me|wa\.me)$/i;

// example.co.uk and www.shop.example.co.uk are one site; consent.youtube.com and youtube.com too.
function siteKey(host) {
	const labels = String(host || '')
		.toLowerCase()
		.split('.');
	const keep =
		labels.length > 2 &&
		labels[labels.length - 1].length === 2 &&
		/^(co|com|org|net|gov|gob|edu|ac|or|ne)$/.test(labels[labels.length - 2])
			? 3
			: 2;
	return labels.slice(-keep).join('.');
}

function outboundKind(url, row) {
	if (row.error) return 'broken';
	if (row.plainHttp) return 'moved';
	if (OUTBOUND_BLOCKED.indexOf(row.status) !== -1) return 'blocked';
	if (row.status >= 400) return 'broken';
	const was = new URL(url);
	let now = was;
	try {
		now = new URL(row.final || url);
	} catch (error) {
		now = was;
	}
	if (SHORTENERS.test(was.hostname)) return 'ok';
	if (siteKey(was.hostname) !== siteKey(now.hostname)) return 'moved';
	if (was.pathname !== '/' && now.pathname === '/') return 'moved';
	return 'ok';
}

async function checkOutbound(pages, halt, until) {
	const from = new Map();
	pages.forEach((page) =>
		((page.inspect && page.inspect.outbound) || []).forEach((url) => {
			if (!from.has(url)) from.set(url, []);
			if (from.get(url).length < 3 && from.get(url).indexOf(page.path) === -1) from.get(url).push(page.path);
		})
	);
	const all = [...from.keys()];
	const http = all.filter((url) => /^http:/.test(url));
	const queue = all.filter((url) => /^https:/.test(url)).slice(0, OUTBOUND_MAX);
	const rows = [];
	const one = async (url) => {
		let row;
		try {
			const res = await withTimeout(fetchPublic(url, halt, null, false), OUTBOUND_MS, null);
			row = res
				? { status: res.status, final: clean(res.url, 300) }
				: { error: 'no answer in ' + OUTBOUND_MS / 1000 + ' s' };
		} catch (error) {
			const message = String((error && error.message) || error);
			if (/not a public website|private address|^stopped$/i.test(message)) return;
			const plain = message.match(/redirected to (http:\/\/\S+?), an http/);
			row = plain
				? { status: 0, final: plain[1], plainHttp: true }
				: { error: /did not resolve/.test(message) ? 'a host name that does not resolve' : clean(message, 120) };
		}
		rows.push(Object.assign({ url: clean(url, 300), from: from.get(url) }, row, { kind: outboundKind(url, row) }));
	};
	for (let i = 0; i < queue.length; i += OUTBOUND_AT_ONCE) {
		if (Date.now() > until || (halt && halt())) break;
		await Promise.all(queue.slice(i, i + OUTBOUND_AT_ONCE).map(one));
	}
	return {
		found: all.length,
		checked: rows.length,
		ok: rows.filter((row) => row.kind === 'ok').length,
		rows: rows.filter((row) => row.kind !== 'ok'),
		http: http.slice(0, 20).map((url) => ({ url: clean(url, 300), from: from.get(url) })),
		httpCount: http.length,
	};
}

function sameHost(from, href) {
	try {
		const next = new URL(href, from);
		const base = new URL(from);
		if (next.protocol !== 'https:') return '';
		if (next.hostname !== base.hostname) return '';
		if (next.port && next.port !== '443') return '';
		// Cloudflare reserves /cdn-cgi/ for its own endpoints, such as the email obfuscation page.
		if (next.pathname.startsWith('/cdn-cgi/')) return '';
		next.hash = '';
		[...next.searchParams.keys()].forEach((key) => {
			if (/^(utm_[a-z]+|gclid|fbclid|msclkid|mc_cid|mc_eid|intcmp|cmp|_ga|_gl|yclid|igshid)$/i.test(key))
				next.searchParams.delete(key);
		});
		return next.toString();
	} catch (error) {
		return '';
	}
}

function parseRobots(text) {
	const groups = [];
	let current = null;
	String(text || '')
		.split(/\r?\n/)
		.forEach((line) => {
			const cleanLine = line.split('#')[0].trim();
			const parts = cleanLine.split(':');
			if (parts.length < 2) return;
			const key = parts[0].trim().toLowerCase();
			const value = parts.slice(1).join(':').trim();
			if (key === 'user-agent') {
				if (!current || current.rules.length) {
					current = { agents: [], rules: [] };
					groups.push(current);
				}
				current.agents.push(value.toLowerCase());
				return;
			}
			if (!current) return;
			if (key === 'allow' || key === 'disallow') current.rules.push({ allow: key === 'allow', path: value });
		});
	return groups;
}

function robotsAllows(pathname, groups) {
	const specific = groups.filter((group) => group.agents.includes('carlosmunozreview'));
	const star = groups.filter((group) => group.agents.includes('*'));
	const chosen = specific.length ? specific : star;
	let match = null;
	chosen.forEach((group) => {
		group.rules.forEach((rule) => {
			if (!rule.path) return;
			if (pathname.startsWith(rule.path) && (!match || rule.path.length > match.path.length)) match = rule;
		});
	});
	return !match || match.allow;
}

// Markers that appear on the challenge or block page itself. Snippets these vendors also add to normal
// pages (Cloudflare's /cdn-cgi/challenge-platform/scripts/jsd, Radware ssConf, Incapsula resources, DataDome tags) are left out.
const CHALLENGES = [
	[
		'Cloudflare',
		/<title>\s*(?:Just a moment\.\.\.|Attention Required! \| Cloudflare)\s*<\/title>|window\._cf_chl_opt\b/i,
	],
	['Radware', /<title>\s*Radware (?:Bot Manager Captcha|Captcha Page|Page)\s*<\/title>/i],
	[
		'Akamai',
		/\/_sec\/cp_challenge\/|<title>\s*Access Denied\s*<\/title>(?:(?!<title>\s*Access Denied\s*<\/title>)[\s\S]){0,2000}errors\.edgesuite\.net/i,
	],
	['Imperva', /Incapsula incident ID|_Incapsula_Resource\?CWUDNSAI=/i],
	['DataDome', /captcha-delivery\.com/i],
	['PerimeterX', /id=["']px-captcha["']|<title>\s*Access to this page has been denied\.?\s*<\/title>/i],
	['AWS WAF', /window\.gokuProps\s*=/],
	['Sucuri', /<title>\s*Sucuri WebSite Firewall - Access Denied\s*<\/title>/i],
	['Azure WAF', /<title>\s*Azure WAF\s*<\/title>/i],
];

function challengeOf(pageUrl, headers, body) {
	if (/^challenge$/i.test(header(headers || {}, 'cf-mitigated'))) return 'Cloudflare';
	try {
		const params = new URL(pageUrl).searchParams;
		if (params.has('ssa') && (params.has('ssb') || params.has('ssc'))) return 'Radware';
	} catch (error) {
		/* not a URL */
	}
	const head = String(body || '').slice(0, 200000);
	const found = CHALLENGES.find(([, pattern]) => pattern.test(head));
	return found ? found[0] : '';
}

// Markers count only in the site's own markup: tags, script code, styles and comments. Words people read, prose attributes, JSON-LD, script strings with spaces and links to other sites are dropped.
function ownMarkup(html, pageUrl) {
	let host = '';
	try {
		host = new URL(pageUrl).hostname.replace(/^www\./, '');
	} catch (error) {
		host = '';
	}
	// A link counts only when it points at a file on the same site: page slugs are words.
	const ownFile = (href) => {
		try {
			const url = new URL(href, pageUrl);
			const other = url.hostname.replace(/^www\./, '');
			return (!host || other === host || other.endsWith('.' + host)) && /\.[a-z0-9]{2,5}$/i.test(url.pathname);
		} catch (error) {
			return false;
		}
	};
	const prose = /\s(alt|title|aria-label|placeholder|value|content)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
	const quoted = /(?<!\\)"(?:[^"\\\n]|\\.)*"|(?<!\\)'(?:[^'\\\n]|\\.)*'|(?<!\\)`(?:[^`\\]|\\.)*`/g;
	const tag = (raw) => {
		if (/^<script\b/i.test(raw)) {
			const open = raw.match(/^<script\b[^>]*>/i)[0];
			return open + raw.slice(open.length).replace(quoted, (text) => (/\s/.test(text) ? '""' : text));
		}
		if (/^<style\b/i.test(raw) || raw.startsWith('<!--')) return raw;
		const generator = /^<meta\b/i.test(raw) && /\sname\s*=\s*["']?generator/i.test(raw);
		let out = generator ? raw : raw.replace(prose, ' ');
		if (/^<(a|area)\b/i.test(out))
			out = out.replace(/\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i, (all, quoted, dq, sq, bare) =>
				ownFile(dq || sq || bare || '') ? all : ' '
			);
		return out;
	};
	return String(html || '')
		.replace(
			/<script\b(?=[^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>|(<script\b(?=[^>]*application\/ld\+json)[^>]*>[\s\S]*|<script\b[^>]*)/gi,
			blankBlock
		)
		.replace(/(<(script|style)\b[^>]*>[\s\S]*?<\/\2\s*>|<!--[\s\S]*?-->|<[a-z!/][^>]*>)|[^<]+/gi, (all, kept) =>
			kept ? tag(kept) : ' '
		);
}

function technologies(html, headers, pageUrl, generator) {
	const haystack =
		ownMarkup(html, pageUrl) +
		'\n' +
		(generator || '') +
		'\n' +
		Object.entries(headers)
			.map(([key, value]) => key + ': ' + value)
			.join('\n');
	const found = [];
	TECH.forEach(([name, group, pattern]) => {
		if (pattern.test(haystack))
			found.push({ name, group, evidence: 'Matched a public marker in the HTML or headers.' });
	});
	const server = header(headers, 'server');
	const powered = header(headers, 'x-powered-by');
	if (server) found.push({ name: clean(server, 80), group: 'Server', evidence: 'Server response header.' });
	if (powered) found.push({ name: clean(powered, 80), group: 'Runtime', evidence: 'X-Powered-By response header.' });
	if (header(headers, 'cf-ray')) found.push({ name: 'Cloudflare', group: 'Edge', evidence: 'cf-ray response header.' });
	if (header(headers, 'x-vercel-id'))
		found.push({ name: 'Vercel', group: 'Host', evidence: 'x-vercel-id response header.' });
	if (header(headers, 'x-nf-request-id'))
		found.push({ name: 'Netlify', group: 'Host', evidence: 'Netlify response header.' });
	const seen = new Set();
	// A WordPress site that embeds Squarespace images does not run on Squarespace (#3312).
	if (found.some((item) => item.name === 'WordPress')) seen.add('squarespace');
	return found.filter((item) => {
		const key = item.name.toLowerCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

function visibleText(html) {
	return decode(
		replaceBlocks(String(html || ''), /<(script|style|noscript|template|svg|head)\b/gi, ' ')
			.replace(/<!--[\s\S]*?-->|(<!--)[\s\S]*/g, blankBlock)
			.replace(/<[^>]+>|(<[^>]*$)/g, blankBlock)
	);
}

const STOPWORDS = {
	en: 'the and of to is for with that you are this from your our by be',
	es: 'el los las del y para por es su al se como más sus lo este',
	pt: 'os do da dos das não em um uma com ao são pelo pela você também',
	fr: 'le les des du et est pour dans avec sur aux vous nous qui une au',
	de: 'der die das und ist mit für auf den dem ein eine nicht sie wir zu',
	it: 'il gli della delle che per sono nel alla dei degli questo anche più ed è',
};
const STOPWORD_SETS = Object.keys(STOPWORDS).map((code) => [code, new Set(STOPWORDS[code].split(' '))]);

// Names the language only when one clearly dominates: at least 40 common words and three times the runner-up.
function textLanguage(text) {
	const words =
		String(text || '')
			.toLowerCase()
			.match(/\p{L}+/gu) || [];
	if (words.length < 150) return '';
	const counts = STOPWORD_SETS.map(([code, set]) => [
		code,
		words.reduce((sum, word) => sum + (set.has(word) ? 1 : 0), 0),
	]).sort((a, b) => b[1] - a[1]);
	return counts[0][1] >= 40 && counts[0][1] >= counts[1][1] * 3 ? counts[0][0] : '';
}

function outline(html) {
	const heads = [];
	const re = /<h([1-3])\b[^<>]*>((?:[^<]|<(?!h[1-3]\b|\/h\1>))*)<\/h\1>/gi;
	let match;
	while ((match = re.exec(String(html || ''))) && heads.length < 30) {
		const text = decode(match[2].replace(/<[^>]+>|(<[^>]*$)/g, blankBlock));
		if (text) heads.push({ level: Number(match[1]), text: clean(text, 120) });
	}
	return heads;
}

function homeText(html) {
	const text = visibleText(html);
	return {
		text: text.slice(0, 1600),
		chars: text.length,
		words: text ? text.split(/\s+/).length : 0,
		outline: outline(html),
	};
}

const ANALYTICS_TAGS = [
	[
		'Google Analytics 4',
		/gtag\(|googletagmanager\.com\/gtag\/js|google-analytics\.com\/g\//,
		/["'=](G-[A-Z0-9]{6,12})["'&]/g,
	],
	['Universal Analytics', /["'=]UA-\d{4,10}-\d{1,4}["'&]/, /["'=](UA-\d{4,10}-\d{1,4})["'&]/g],
	['Google Tag Manager', /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{4,9}/, /(GTM-[A-Z0-9]{4,9})\b/g],
	['Google Ads', /["'=]AW-\d{6,12}["'&]/, /["'=](AW-\d{6,12})["'&]/g],
	[
		'Meta Pixel',
		/connect\.facebook\.net\/(?:(?!connect\.facebook\.net\/(?!fbevents\.js))[^"'])*\/fbevents\.js|fbq\(\s*['"]init/,
		/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{8,20})/g,
	],
	['LinkedIn Insight', /snap\.licdn\.com|_linkedin_partner_id/, /_linkedin_partner_id\s*=\s*["']?(\d{3,12})/g],
	['TikTok Pixel', /analytics\.tiktok\.com|ttq\.load\(/, /ttq\.load\(\s*['"]([A-Z0-9]{10,30})/g],
	['X Pixel', /static\.ads-twitter\.com|twq\(\s*['"]config/, null],
	['Pinterest Tag', /s\.pinimg\.com\/ct\/core\.js|pintrk\(/, null],
	['Microsoft Ads UET', /bat\.bing\.com\/bat\.js/, /\bti\s*:\s*["']?(\d{5,12})/g],
	['Hotjar', /static\.hotjar\.com|hjid\s*:/, /hjid\s*:\s*(\d{4,10})/g],
	[
		'Microsoft Clarity',
		/clarity\.ms\/tag|["']clarity["']\s*,\s*["']script["']/,
		/clarity\.ms\/tag\/([a-z0-9]{6,14})|["']clarity["']\s*,\s*["']script["']\s*,\s*["']([a-z0-9]{6,14})/g,
	],
	['HubSpot', /js\.hs-scripts\.com|js\.hs-analytics\.net/, /js\.hs-scripts\.com\/(\d{3,12})/g],
	['Adobe Analytics', /assets\.adobedtm\.com|AppMeasurement/, null],
	['Matomo', /matomo\.js|piwik\.js|_paq\.push/, null],
	['Plausible', /plausible\.io\/js|\/js\/script\.js["'](?:(?!\/js\/script\.js["'])[^>])*data-domain/, null],
	['Fathom', /cdn\.usefathom\.com/, null],
	['Umami', /cloud\.umami\.is|\/umami\.js|data-website-id=/, null],
	['PostHog', /posthog\.init|posthog-js|\.posthog\.com/, null],
	['Segment', /cdn\.segment\.com|analytics\.load\(/, null],
	['Mixpanel', /cdn\.mxpnl\.com|mixpanel\.init/, null],
	['Amplitude', /cdn\.amplitude\.com|amplitude\.init|amplitude\.getInstance/, null],
	['Heap', /cdn\.heapanalytics\.com|heap\.load\(/, null],
	['Vercel Analytics', /\/_vercel\/insights\/script\.js|va\.vercel-scripts\.com/, null],
	['Cloudflare Web Analytics', /static\.cloudflareinsights\.com\/beacon/, null],
	['Yandex Metrica', /mc\.yandex\.ru\/metrika/, null],
	[
		'Siteimprove Analytics',
		/siteimproveanalytics\.(com|io)|siteimprove\.com\/js\/|siteanalyze_\d+\.js/,
		/siteanalyze_(\d{4,12})\.js/g,
	],
];

const CONSENT_TOOLS = [
	['OneTrust', /cdn\.cookielaw\.org|otSDKStub|optanon/i],
	['Cookiebot', /consent\.cookiebot\.com|Cookiebot/],
	['Usercentrics', /usercentrics/i],
	['CookieYes', /cookieyes/i],
	['iubenda', /iubenda/i],
	['Didomi', /didomi/i],
	['Termly', /termly\.io/i],
	['Osano', /cmp\.osano\.com/i],
	['Complianz', /complianz/i],
	['Quantcast Choice', /quantcast\.mgr|cmp\.quantcast/i],
	['TrustArc', /trustarc|consent\.truste/i],
	['Klaro', /klaro(-(?:(?!klaro-[\w-])[\w-])+)?(\.min)?\.js|klaroConfig/],
	['EU Cookie Compliance', /eu[_-]cookie[_-]compliance|id=["']sliding-popup["']/i],
	['CookieConsent', /cookieconsent(\.min)?\.js|CookieConsent\.run/i],
	['Borlabs', /borlabs-cookie/i],
	['Axeptio', /axeptio/i],
	['Sourcepoint', /sp-prod\.net|sourcepoint/i],
	['Google consent messages', /fundingchoicesmessages\.google\.com/i],
];

// A gtag consent default with no region applies everywhere; one with a region list applies only there and wins in those regions.
function consentModeOf(body) {
	const blocks = [];
	const re = /gtag\(\s*['"]consent['"]\s*,\s*['"]default['"]\s*,\s*\{([^{}]{0,1200})\}/g;
	let match;
	while ((match = re.exec(body)) && blocks.length < 8) {
		const list = (match[1].match(/region['"]?\s*:\s*\[([^\]]*)\]|region['"]?\s*:\s*\[[^\]]*$/) || [])[1] || '';
		const regions = [...list.matchAll(/['"]([A-Za-z]{2}(?:-[A-Za-z0-9]{1,3})?)['"]/g)].map((hit) =>
			hit[1].toUpperCase()
		);
		blocks.push({
			analytics: (match[1].match(/analytics_storage['"]?\s*:\s*['"](denied|granted)/) || [])[1] || '',
			v2: /ad_user_data/.test(match[1]) && /ad_personalization/.test(match[1]),
			regions: regions.length ? regions : null,
		});
	}
	if (!blocks.length) return null;
	const everywhere = blocks.find((block) => !block.regions) || null;
	const scoped =
		everywhere && everywhere.analytics === 'denied'
			? []
			: blocks.filter((block) => block.regions && block.analytics === 'denied');
	const lead = scoped[0] || everywhere || blocks[0];
	const mode = { analytics: everywhere ? everywhere.analytics : '', v2: lead.v2 };
	if (scoped.length) mode.regions = [...new Set([].concat(...scoped.map((block) => block.regions)))];
	return mode;
}

function analyticsScan(html) {
	const body = String(html || '');
	const tags = [];
	ANALYTICS_TAGS.forEach(([name, present, idPattern]) => {
		if (!present.test(body)) return;
		const ids = [];
		if (idPattern) {
			idPattern.lastIndex = 0;
			let match;
			while ((match = idPattern.exec(body)) && ids.length < 6) {
				const id = match[1] || match[2];
				if (id && ids.indexOf(id) === -1) ids.push(id);
			}
		}
		tags.push({ name, ids });
	});
	const consent = CONSENT_TOOLS.filter(([, pattern]) => pattern.test(body)).map(([name]) => name);
	const consentMode = consentModeOf(body);
	const ga4 = (tags.find((tag) => tag.name === 'Google Analytics 4') || { ids: [] }).ids;
	const gtmIds = (tags.find((tag) => tag.name === 'Google Tag Manager') || { ids: [] }).ids;
	return {
		tags,
		consent,
		consentMode,
		ga4,
		gtmIds,
		gtagLoads: (body.match(/googletagmanager\.com\/gtag\/js/g) || []).length,
		gtmLoads: (body.match(/googletagmanager\.com\/gtm\.js/g) || []).length,
		loader:
			/<script\b(?:(?!<script\b)[^>])*\ssrc\s*=\s*["'](?=[^"']*["'])[^"']*?(analytics|gtag|gtm|tracking|tagmanager)/i.test(
				body
			),
		dataLayer: /dataLayer\s*=|dataLayer\.push/.test(body),
	};
}

function schemaScan(html) {
	const result = { errors: 0, items: [], emails: [] };
	const blocks = closedMatches(
		/<script\b(?=[^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>|(<script\b(?=[^>]*application\/ld\+json)[^>]*>[\s\S]*|<script\b[^>]*)/gi,
		html || ''
	);
	// A Person's email is a private address, so only organizations and contact points count.
	const keepEmails = (node, types) => {
		if (types.some((type) => /^Person$/i.test(type))) return;
		const points = Array.isArray(node.contactPoint) ? node.contactPoint : [node.contactPoint];
		[node.email]
			.concat(points.map((point) => (point && typeof point === 'object' ? point.email : '')))
			.forEach((value) => {
				const email = mailOf(Array.isArray(value) ? value[0] : value);
				if (email && result.emails.indexOf(email) === -1 && result.emails.length < 5) result.emails.push(email);
			});
	};
	const take = (node) => {
		if (!node || typeof node !== 'object' || result.items.length >= 20) return;
		if (Array.isArray(node)) {
			node.forEach(take);
			return;
		}
		if (Array.isArray(node['@graph'])) node['@graph'].forEach(take);
		const raw = node['@type'];
		const types = (Array.isArray(raw) ? raw : raw ? [raw] : [])
			.map((type) => clean(String(type).replace(/^https?:\/\/schema\.org\//, ''), 60))
			.filter(Boolean);
		if (!types.length) return;
		keepEmails(node, types);
		const sameAs = node.sameAs
			? (Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs])
					.filter((item) => typeof item === 'string')
					.slice(0, 12)
					.map((item) => clean(item, 200))
			: [];
		const item = {
			types: types.slice(0, 4),
			props: Object.keys(node)
				.filter((key) => key.charAt(0) !== '@')
				.slice(0, 40),
			sameAs,
		};
		if (types.some(localProfile.isLocalType)) item.local = localProfile.facts(node);
		result.items.push(item);
	};
	blocks.slice(0, 12).forEach((block) => {
		const text = block
			.replace(/^<script\b[^>]*>/i, '')
			.replace(/<\/script>$/i, '')
			.trim();
		if (!text) return;
		try {
			take(JSON.parse(text));
		} catch (error) {
			result.errors += 1;
		}
	});
	return result;
}

const SOCIAL_HOSTS =
	/(^|\.)(linkedin\.com|twitter\.com|x\.com|facebook\.com|instagram\.com|github\.com|youtube\.com|tiktok\.com|threads\.net|bsky\.app|pinterest\.com|behance\.net|dribbble\.com|medium\.com|mastodon\.social|reddit\.com|t\.me|telegram\.me|wa\.me|whatsapp\.com)$/i;

function inspect(html, headers, pageUrl) {
	const title = textOf(html, 'title');
	const description =
		collect(html, 'meta')
			.map((tag) => (attr(tag, 'name').toLowerCase() === 'description' ? attr(tag, 'content') : ''))
			.find(Boolean) || '';
	const canonical =
		collect(html, 'link')
			.map((tag) => (attr(tag, 'rel').toLowerCase() === 'canonical' ? attr(tag, 'href') : ''))
			.find(Boolean) || '';
	const htmlTag = closedMatches(/<html\b[^>]*>|(<html\b)[^>]*$/gi, html)[0] || '';
	const markup = html
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>|(<script\b)[\s\S]*/gi, blankBlock)
		.replace(/<template\b[\s\S]*?<\/template>|(<template\b)[\s\S]*/gi, blankBlock);
	// The HTML parser copies attributes of a stray later <html> tag onto the root when the root lacks them.
	const lang =
		attr(htmlTag, 'lang') ||
		(hasAttr(htmlTag, 'lang')
			? ''
			: collect(markup.replace(/<!--[\s\S]*?-->|(<!--)[\s\S]*/g, blankBlock), 'html')
					.map((tag) => attr(tag, 'lang'))
					.find(Boolean) || '');
	const h1 = closedMatches(/<h1\b[^>]*>[\s\S]*?<\/h1>|(<h1\b)[\s\S]*/gi, markup)
		.map((tag) => decode(tag.replace(/<[^>]+>|(<[^>]*$)/g, blankBlock)))
		.filter(Boolean);
	const images = collect(markup, 'img');
	const missingAlt = images.filter((tag) => !hasAttr(tag, 'alt')).length;
	const forms = collect(markup, 'form').length;
	const password = /<input\b[^<>]*type\s*=\s*["']?password/i.test(markup);
	const buttons = (markup.match(/<button\b/gi) || []).length;
	const labelFor = new Set(
		collect(markup, 'label')
			.map((tag) => attr(tag, 'for'))
			.filter(Boolean)
	);
	const unlabeled = closedMatches(
		/<(?:input|select|textarea)\b[^>]*>|(<(?:input|select|textarea)\b)[^>]*$/gi,
		markup.replace(/<label\b[\s\S]*?<\/label>|(<label\b)[\s\S]*/gi, blankBlock)
	).filter((tag) => {
		const type = attr(tag, 'type').toLowerCase();
		if (/^(hidden|submit|button|reset|image)$/.test(type)) return false;
		if (hiddenTag(tag)) return false;
		if (attr(tag, 'aria-label') || attr(tag, 'aria-labelledby') || attr(tag, 'title')) return false;
		const id = attr(tag, 'id');
		return !(id && labelFor.has(id));
	}).length;
	const links = [];
	collect(markup, 'a').forEach((tag) => {
		const raw = attr(tag, 'href');
		if (/\$\{|\{\{|%7B/i.test(raw) || actionLink(tag)) return;
		const href = sameHost(pageUrl, raw);
		if (href && links.length < 100) links.push(href);
	});
	const outbound = [];
	collect(markup, 'a').forEach((tag) => {
		const raw = attr(tag, 'href');
		if (outbound.length >= 50 || /\$\{|\{\{|%7B/i.test(raw)) return;
		const href = outboundLink(pageUrl, raw);
		if (href && outbound.indexOf(href) === -1) outbound.push(href);
	});
	const mailtos = [];
	const addMail = (email) => {
		if (email && mailtos.indexOf(email) === -1 && mailtos.length < 5) mailtos.push(email);
	};
	collect(markup, 'a').forEach((tag) => {
		const href = attr(tag, 'href');
		const hidden = href.match(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/i);
		if (hidden) addMail(mailOf(cfEmail(hidden[1])));
		else if (/^\s*mailto:/i.test(href)) addMail(mailOf(href));
	});
	(markup.match(/data-cfemail=["'][0-9a-f]+["']/gi) || []).forEach((hit) =>
		addMail(mailOf(cfEmail(hit.slice(14, -1))))
	);
	const phones = [];
	collect(markup, 'a').forEach((tag) => {
		const href = decode(attr(tag, 'href'));
		if (!/^\s*tel:/i.test(href)) return;
		let phone = href.replace(/^\s*tel:/i, '');
		try {
			phone = decodeURIComponent(phone);
		} catch (error) {
			/* a stray % stays as written */
		}
		phone = clean(phone, 40);
		if (phone.replace(/\D/g, '').length >= 7 && phones.indexOf(phone) === -1 && phones.length < 5) phones.push(phone);
	});
	const mapsLinks = collect(markup, 'a')
		.map((tag) => attr(tag, 'href'))
		.concat(collect(markup, 'iframe').map((tag) => attr(tag, 'src')))
		.filter((href) =>
			/^https?:\/\/(?:(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/|g\.page\/)/i.test(
				href
			)
		).length;
	const scripts = collect(html, 'script')
		.map((tag) => attr(tag, 'src'))
		.filter(Boolean);
	const styles = collect(html, 'link').filter((tag) => attr(tag, 'rel').toLowerCase().includes('stylesheet')).length;
	const generator =
		collect(html, 'meta')
			.map((tag) => (attr(tag, 'name').toLowerCase() === 'generator' ? attr(tag, 'content') : ''))
			.find(Boolean) || '';
	const metas = collect(html, 'meta');
	const linksAll = collect(html, 'link');
	let pageHost = '';
	try {
		pageHost = new URL(pageUrl).hostname;
	} catch (error) {
		pageHost = '';
	}
	const scriptHosts = [];
	scripts.forEach((src) => {
		try {
			const host = new URL(src, pageUrl).hostname;
			if (host && host !== pageHost && scriptHosts.indexOf(host) === -1 && scriptHosts.length < 12)
				scriptHosts.push(host);
		} catch (error) {
			/* a relative script stays on this host */
		}
	});
	const absolute = (href) => {
		if (!href) return '';
		try {
			return clean(new URL(href, pageUrl).toString(), 400);
		} catch (error) {
			return '';
		}
	};
	const foreignHosts = (list, max) => {
		const out = [];
		list.forEach((href) => {
			try {
				const parsed = new URL(href, pageUrl);
				if (
					/^https?:$/.test(parsed.protocol) &&
					parsed.hostname &&
					parsed.hostname !== pageHost &&
					out.indexOf(parsed.hostname) === -1 &&
					out.length < max
				)
					out.push(parsed.hostname);
			} catch (error) {
				/* skip a malformed address */
			}
		});
		return out;
	};
	const metaValue = (key) =>
		metas
			.map((tag) => {
				const name = (attr(tag, 'property') || attr(tag, 'name')).toLowerCase();
				return name === key ? attr(tag, 'content') : '';
			})
			.find(Boolean) || '';
	const viewportContent = metaValue('viewport').toLowerCase();
	const head = closedMatches(/<head\b[\s\S]*?<\/head>|(<head\b)[\s\S]*/gi, html)[0] || '';
	const scriptTags = collect(html, 'script');
	const crossScripts = scriptTags.filter((tag) => {
		const src = attr(tag, 'src');
		if (!src) return false;
		try {
			return new URL(src, pageUrl).hostname !== pageHost;
		} catch (error) {
			return false;
		}
	});
	const sriMissing = foreignHosts(
		crossScripts.filter((tag) => !attr(tag, 'integrity')).map((tag) => attr(tag, 'src')),
		20
	);
	const crossOrigin = (href) => {
		try {
			return new URL(href, pageUrl).hostname !== pageHost ? new URL(href, pageUrl).hostname : '';
		} catch (error) {
			return '';
		}
	};
	const sriTags = crossScripts
		.map((tag) => ({
			kind: 'script',
			host: crossOrigin(attr(tag, 'src')),
			integrity: attr(tag, 'integrity'),
			hasCrossorigin: /\scrossorigin\b/i.test(tag),
		}))
		.concat(
			linksAll
				.filter(
					(tag) =>
						/(^|\s)stylesheet(\s|$)/i.test(attr(tag, 'rel')) && attr(tag, 'href') && crossOrigin(attr(tag, 'href'))
				)
				.map((tag) => ({
					kind: 'style',
					host: crossOrigin(attr(tag, 'href')),
					integrity: attr(tag, 'integrity'),
					hasCrossorigin: /\scrossorigin\b/i.test(tag),
				}))
		);
	const scriptUrls = scripts
		.map((src) => {
			try {
				return new URL(src, pageUrl).toString();
			} catch (error) {
				return '';
			}
		})
		.filter((url) => /^https?:/i.test(url))
		.slice(0, 80);
	const inlineScripts =
		closedMatches(/<script\b[^>]*>[\s\S]*?<\/script>|(<script\b)[\s\S]*/gi, html).filter((block) => {
			const open = block.match(/^<script\b[^>]*>/i)[0];
			if (attr(open, 'src')) return false;
			const type = attr(open, 'type').toLowerCase();
			if (type && !/javascript|module|^text\/babel$/.test(type)) return false;
			return /\S/.test(block.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, ''));
		}).length +
		closedMatches(
			/<[a-z][^>]*\son(?:click|load|error|submit|change|mouseover|focus|blur|input|keydown|keyup)\s*=|(<[a-z])[^>]*/gi,
			html
		).length;
	const inlineStyles =
		(html.match(/<style\b/gi) || []).length + closedMatches(/<[a-z][^>]*\sstyle\s*=|(<[a-z])[^>]*/gi, html).length;
	const text = visibleText(html);
	const socialLinks = [];
	collect(markup, 'a').forEach((tag) => {
		const href = absolute(attr(tag, 'href'));
		try {
			const parsed = new URL(href);
			if (
				parsed.protocol === 'https:' &&
				SOCIAL_HOSTS.test(parsed.hostname) &&
				parsed.pathname.length > 1 &&
				!/\/(share|sharer|intent|shareArticle)/i.test(parsed.pathname) &&
				socialLinks.indexOf(href) === -1 &&
				socialLinks.length < 12
			)
				socialLinks.push(href);
		} catch (error) {
			/* not a profile link */
		}
	});
	const anchors = closedMatches(/<a\b[^>]*>[\s\S]*?<\/a>|(<a\b)[\s\S]*/gi, markup)
		.slice(0, 800)
		.map((block) => {
			const open = block.match(/^<a\b[^>]*>/i)[0];
			return {
				href: attr(open, 'href'),
				text: decode(block.replace(/<[^>]+>|(<[^>]*$)/g, blankBlock)),
				label: [attr(open, 'aria-label'), attr(open, 'title')].join(' '),
			};
		});
	const libraries = [];
	scripts.slice(0, 60).forEach((src) => {
		let href = '';
		try {
			href = new URL(src, pageUrl).href;
		} catch (error) {
			return;
		}
		libraryFromUrl(href).forEach((row) => {
			if (libraries.length < 12) libraries.push(row);
		});
	});
	// Only links into the site's own domain: those URLs land in its analytics. An address inside a link
	// to another domain (a calendar id, a profile on another site) is not recorded as a page of this site.
	const piiLinks = collect(markup, 'a').filter((tag) => {
		const href = attr(tag, 'href');
		if (/^mailto:/i.test(href)) return false;
		let target;
		try {
			target = new URL(href, pageUrl);
		} catch (error) {
			return false;
		}
		if (!/^https?:$/.test(target.protocol) || registrable(target.hostname) !== registrable(pageHost)) return false;
		const values = [];
		target.searchParams.forEach((value) => values.push(value));
		return values.some(
			(value) =>
				/(?<![^\s@])[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(value) &&
				!/@(?:group|import|resource)\.calendar\.google\.com\b/i.test(value)
		);
	}).length;
	const hreflang = linksAll
		.filter((tag) => attr(tag, 'rel').toLowerCase().indexOf('alternate') !== -1 && attr(tag, 'hreflang'))
		.slice(0, 30)
		.map((tag) => ({ lang: clean(attr(tag, 'hreflang').toLowerCase(), 16), href: absolute(attr(tag, 'href')) }));
	const iconTag = linksAll.find((tag) => /(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/i.test(attr(tag, 'rel')));
	const signals = {
		viewport: /<meta\b(?:(?!<meta\b)[^>])*\bname\s*=\s*(?:["']viewport["']|viewport\b)/i.test(html),
		styled: /<style\b/i.test(html),
		openGraph: metas.some((tag) => /^og:/i.test(attr(tag, 'property'))),
		twitter: metas.some((tag) => /^twitter:/i.test(attr(tag, 'name'))),
		jsonLd: (html.match(/application\/ld\+json/gi) || []).length,
		iframes: (html.match(/<iframe\b/gi) || []).length,
		untitledFrames: collect(
			markup.replace(/<noscript\b[\s\S]*?<\/noscript>|(<noscript\b)[\s\S]*/gi, blankBlock),
			'iframe'
		).filter((tag) => !attr(tag, 'title') && !hiddenTag(tag)).length,
		h2: (html.match(/<h2\b/gi) || []).length,
		mixed:
			closedMatches(
				/<(?:script|img|iframe|source|video|audio|embed|track)\b[^>]*\ssrc\s*=\s*["']?http:\/\/|(<(?:script|img|iframe|source|video|audio|embed|track)\b)[^>]*/gi,
				markup
			).length +
			linksAll.filter(
				(tag) => /stylesheet|icon|preload|manifest/i.test(attr(tag, 'rel')) && /^http:\/\//i.test(attr(tag, 'href'))
			).length,
		hreflang: linksAll.filter(
			(tag) => attr(tag, 'rel').toLowerCase().indexOf('alternate') !== -1 && attr(tag, 'hreflang')
		).length,
		skip: /<a\b(?:(?!<a\b)[^>])*href\s*=\s*["']#[^"']+/i.test(html),
		main: /<main\b|\brole\s*=\s*["']?main\b/i.test(html),
		consent: /cookie|consent|gdpr|privacidad/i.test(html.slice(0, 120000)),
		privacyLink: /privacy|privacidad|legal|aviso/i.test(html),
		sitemap: /sitemap/i.test(html),
		noscript: /<noscript\b/i.test(html),
		fileInput: /type\s*=\s*["']file["']/i.test(html),
		search: /type\s*=\s*["']search["']|role\s*=\s*["']search["']/i.test(html),
		required: closedMatches(/<input\b[^>]*\brequired\b|(<input\b)[^>]*/gi, html).length,
		video: (html.match(/<video\b/gi) || []).length,
		permissions: header(headers, 'permissions-policy') || header(headers, 'feature-policy'),
		thirdParty: scriptHosts,
		imgNoSize: closedMatches(/<img\b[^>]*>|(<img\b)[^>]*$/gi, markup).filter(
			(tag) => !attr(tag, 'width') && !attr(tag, 'height')
		).length,
		robotsMeta: metas.some((tag) => attr(tag, 'name').toLowerCase() === 'robots'),
		cacheControl: header(headers, 'cache-control'),
		apiHint: /graphql|wp-json|openapi|swagger/i.test(html.slice(0, 200000)),
		manifest: linksAll.some((tag) => /manifest/i.test(attr(tag, 'rel'))),
		appShell:
			text.length < 300 &&
			/<div\b(?:(?!<div\b)[^>])*\bid\s*=\s*["'](root|app|__next|__nuxt|svelte|___gatsby)["'](?:(?!\bid\s*=\s*["'](?:root|app|__next|__nuxt|svelte|___gatsby)["'])[^>])*>\s*<\/div>/i.test(
				html
			),
		zoomBlocked:
			/user-scalable\s*=\s*(no|0)\b/.test(viewportContent) ||
			/maximum-scale\s*=\s*(1(\.0+)?|0?\.\d+)\b/.test(viewportContent),
		positiveTabindex: (html.match(/\btabindex\s*=\s*["']?[1-9]/gi) || []).length,
		blockingScripts: collect(head, 'script').filter(
			(tag) => attr(tag, 'src') && !/\b(async|defer)\b/i.test(tag) && attr(tag, 'type').toLowerCase() !== 'module'
		).length,
		inlineScripts,
		inlineStyles,
	};
	return {
		title: clean(title, 180),
		description: clean(description, 240),
		canonical: clean(canonical, 300),
		lang: clean(lang, 16),
		textLang: textLanguage(text),
		h1: h1.slice(0, 4).map((item) => clean(item, 160)),
		images: images.length,
		missingAlt,
		forms,
		password,
		buttons,
		unlabeled,
		links: [...new Set(links)],
		outbound,
		scripts: scripts.length,
		styles,
		generator: clean(generator, 80),
		signals,
		bytes: Buffer.byteLength(html),
		technologies: technologies(html, headers, pageUrl, generator),
		cookies: setCookies(headers),
		words: text ? text.split(/\s+/).length : 0,
		questionHeadings: outline(html).filter((item) => item.level > 1 && (/\?$/.test(item.text) || /^¿/.test(item.text)))
			.length,
		author: clean(metaValue('author') || metaValue('article:author'), 120),
		dated: !!(
			metaValue('article:published_time') ||
			metaValue('article:modified_time') ||
			/<time\b(?:(?!<time\b)[^>])*datetime\s*=/i.test(html)
		),
		icon: iconTag ? absolute(attr(iconTag, 'href')) : '',
		seo: {
			robots: clean(metaValue('robots'), 160),
			googlebot: clean(metaValue('googlebot'), 160),
			xRobots: clean(header(headers, 'x-robots-tag'), 160),
			canonicalAbs: absolute(canonical),
			hreflang,
		},
		social: {
			ogTitle: clean(metaValue('og:title'), 200),
			ogDescription: clean(metaValue('og:description'), 300),
			ogImage: absolute(metaValue('og:image') || metaValue('og:image:url')),
			ogImageAlt: clean(metaValue('og:image:alt'), 240),
			ogImageWidth: clean(metaValue('og:image:width'), 16),
			ogImageHeight: clean(metaValue('og:image:height'), 16),
			ogUrl: absolute(metaValue('og:url')),
			ogSiteName: clean(metaValue('og:site_name'), 120),
			ogType: clean(metaValue('og:type'), 40),
			twitterCard: clean(metaValue('twitter:card'), 40),
			twitterTitle: clean(metaValue('twitter:title'), 200),
			twitterDescription: clean(metaValue('twitter:description'), 300),
			twitterImage: absolute(metaValue('twitter:image')),
			twitterImageAlt: clean(metaValue('twitter:image:alt'), 240),
		},
		schema: schemaScan(html),
		analytics: analyticsScan(html),
		headOrder: headOrder.analyze(html),
		linkText: linkText.analyze(html),
		focusOrder: focusOrder.analyze(html),
		formsUx: formsUx.analyze(html),
		media: mediaLane.analyze(html),
		minhash: pageGraph.minhash(text),
		socialLinks,
		mailtos,
		local: { phones, maps: mapsLinks },
		textEmails: emailsInText(text, 5),
		legal: legalLinks(anchors, pageUrl),
		libraries,
		wordpress: wordpress.fromHtml(html, pageUrl),
		piiLinks,
		sri: { cross: crossScripts.length, missing: sriMissing, audit: cyberPassive.auditSri(sriTags) },
		secrets: secretScan.scan(html, pageUrl),
		scriptUrls,
		resources: {
			scripts: foreignHosts(scripts, 30),
			styles: foreignHosts(
				linksAll.filter((tag) => /stylesheet|preload/i.test(attr(tag, 'rel'))).map((tag) => attr(tag, 'href')),
				20
			),
			images: foreignHosts(
				images.map((tag) => attr(tag, 'src')),
				20
			),
			frames: foreignHosts(
				collect(html, 'iframe').map((tag) => attr(tag, 'src')),
				12
			),
			forms: foreignHosts(
				collect(html, 'form').map((tag) => attr(tag, 'action')),
				8
			),
		},
		rawHeaders: {
			permissions: clean(header(headers, 'permissions-policy') || header(headers, 'feature-policy'), 300),
			poweredBy: clean(header(headers, 'x-powered-by'), 120),
			altSvc: clean(header(headers, 'alt-svc'), 300),
		},
		headers: {
			csp: header(headers, 'content-security-policy'),
			metaCsp: clean(
				metas
					.filter((tag) => attr(tag, 'http-equiv').toLowerCase() === 'content-security-policy')
					.map((tag) => attr(tag, 'content'))
					.filter(Boolean)
					.join('; '),
				4000
			),
			hsts: header(headers, 'strict-transport-security'),
			nosniff: header(headers, 'x-content-type-options'),
			frame: header(headers, 'x-frame-options'),
			referrer: header(headers, 'referrer-policy'),
			server: header(headers, 'server'),
			coop: header(headers, 'cross-origin-opener-policy'),
			coep: header(headers, 'cross-origin-embedder-policy'),
			corp: header(headers, 'cross-origin-resource-policy'),
		},
	};
}

function addCase(cases, item) {
	cases.push(Object.assign({ status: 'proposed' }, item));
}

function techNames(pages) {
	const names = [];
	pages.forEach((page) => {
		((page.inspect && page.inspect.technologies) || []).forEach((item) => {
			if (names.indexOf(item.name) === -1) names.push(item.name);
		});
	});
	return names;
}

function hasTech(names, pattern) {
	return names.some((name) => pattern.test(name));
}

const REVIEW_TOOLS = [
	[
		'axe-core',
		"axe-core runs in this review's headless browser on up to three pages when that pass answers. Selecting it adds the same checks to the scripts, so your pipeline runs them on every build.",
	],
	[
		'Lighthouse',
		'A public document was analyzed. Lighthouse scores the rendered start page on a mobile profile through PageSpeed Insights, in the Performance findings.',
	],
	[
		'BrowserStack',
		'Browser cases are in this list. A later cross-browser pass could use BrowserStack. It is not started here.',
	],
	[
		'Applitools',
		'The page has a visual surface. Applitools would compare a later screenshot. This review did not take one.',
	],
	['Percy', 'The page has a visual surface. Percy would compare a later screenshot. This review did not take one.'],
	['Provar', 'Salesforce markers were seen. Provar is named for a later pass. This review did not open an org.'],
	['Copado', 'Salesforce markers were seen. Copado is named for a later pass. This review did not open an org.'],
];

function toolFit(face, sig, names) {
	const html = (face.bytes || 0) > 0;
	const a11y =
		html &&
		!!(
			face.title ||
			(face.h1 || []).length ||
			face.images ||
			0 ||
			face.forms ||
			0 ||
			face.buttons ||
			0 ||
			(face.links || []).length ||
			sig.main ||
			sig.styled
		);
	const visual = html && ((face.images || 0) > 0 || (face.styles || 0) > 0 || !!sig.viewport || !!sig.styled);
	const salesforce = hasTech(names, /^Salesforce$/);
	return {
		'axe-core': a11y,
		Lighthouse: html,
		BrowserStack: html,
		Applitools: visual,
		Percy: visual,
		Provar: salesforce,
		Copado: salesforce,
	};
}

function toolsForPage(face, sig, names) {
	const fit = toolFit(face || {}, sig || {}, names || []);
	return REVIEW_TOOLS.filter((pair) => fit[pair[0]]).map((pair) => ({ name: pair[0], why: pair[1] }));
}

function withRendered(raw, dom) {
	if (!dom) return raw;
	const links = [...new Set((raw.links || []).concat(dom.links || []))];
	const sig = Object.assign({}, raw.signals || {}, {
		iframes: Math.max((raw.signals && raw.signals.iframes) || 0, dom.iframes || 0),
	});
	const legal = Object.assign({}, raw.legal || {});
	Object.keys(dom.legal || {}).forEach((kind) => {
		if (!legal[kind] && dom.legal[kind]) legal[kind] = dom.legal[kind];
	});
	return Object.assign({}, raw, {
		links,
		legal,
		renderedLinks: links.length - (raw.links || []).length,
		forms: Math.max(raw.forms || 0, dom.forms || 0),
		unlabeled: (dom.forms || 0) > (raw.forms || 0) ? dom.unlabeled : raw.unlabeled,
		buttons: Math.max(raw.buttons || 0, dom.buttons || 0),
		signals: sig,
	});
}

const DATED_PATH = /\/(19|20)\d{2}[\/-](0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[\/-]/i;

function lastingLink(link) {
	const text = String((link && link.text) || '');
	const selector = String((link && link.selector) || '');
	if (!/\p{L}{2}/u.test(text)) return false;
	if (/href="[^"]*#/.test(selector)) return false;
	return !DATED_PATH.test(String((link && link.target) || ''));
}

function journeys(pages, dom) {
	const byPath = new Map();
	pages.forEach((page) => {
		const path = String(page.path || '').split(/[?#]/)[0];
		if (path && !byPath.has(path)) byPath.set(path, page);
	});
	const start = String((pages[0] && pages[0].path) || '/');
	const heading = (page) => {
		const text = clean((page && page.inspect && page.inspect.h1 && page.inspect.h1[0]) || '', 200);
		if (!text) return '';
		return text.length > 40 ? text.slice(0, 40).replace(/(?<!\s)\s+\S*$/, '') : text;
	};
	return ((dom && dom.nav) || [])
		.filter((link) => lastingLink(link))
		.map((link) => ({ link, page: byPath.get(link.target) }))
		.filter((row) => !row.page || (row.page.status >= 200 && row.page.status < 400))
		.sort(
			(a, b) =>
				(b.page ? 2 : 0) +
				(b.link.where === 'navigation' ? 1 : 0) -
				((a.page ? 2 : 0) + (a.link.where === 'navigation' ? 1 : 0))
		)
		.slice(0, 4)
		.map((row) =>
			Object.assign(
				{
					path: start,
					selector: row.link.selector,
					text: row.link.text,
					target: row.link.target,
					h1: heading(row.page),
					where: row.link.where,
				},
				row.link.testId ? { testId: clean(row.link.testId, 80) } : {},
				row.link.ariaLabel ? { ariaLabel: clean(row.link.ariaLabel, 80) } : {}
			)
		);
}

// A privacy link is often named for the page, not the word: "Privacy and disclaimers" can point to /legal.html.
function privacyCheck(link, path) {
	const tail =
		link && link.href
			? String(link.href)
					.split(/[?#]/)[0]
					.replace(/(?<!\/)\/+$/, '')
					.split('/')
					.pop()
					.replace(/["\\]/g, '')
			: '';
	return tail ? { check: { kind: 'count', path, selector: 'a[href*="' + tail + '" i]', op: 'gte', n: 1 } } : {};
}

function propose(pages, robotsBlocked, limits, dom) {
	const cases = [];
	const home = pages[0];
	const face = withRendered(home.inspect || {}, dom);
	const sig = face.signals || {};
	const browser = BROWSER_FW;
	const origin = (() => {
		try {
			return new URL(home.url).origin;
		} catch (error) {
			return '';
		}
	})();
	const host = origin.replace(/^https?:\/\//, '');
	const startPath = pagePath(home.url);
	const on = (path) => siteLabel(host, path);
	const here = on(startPath);
	const read = pages.filter((page) => page.inspect && page.status >= 200 && page.status < 300);
	const inspectOf = (page) => (page === home ? face : page.inspect);
	const across = (test) => read.filter((page) => test(inspectOf(page), page)).map((page) => page.path);
	const most = (value) =>
		read.reduce((best, page) => (value(inspectOf(page)) > (best ? value(inspectOf(best)) : 0) ? page : best), null);
	const sumOf = (value) => read.reduce((sum, page) => sum + (value(inspectOf(page)) || 0), 0);
	const listed = (paths, max) => {
		const shown = paths.slice(0, max || 3).map(on);
		return shown.join(', ') + (paths.length > shown.length ? ' and ' + (paths.length - shown.length) + ' more' : '');
	};
	const names = techNames(pages);
	const stack = names.length ? names.slice(0, 6).join(', ') : 'no named library';
	const fit = toolFit(face, sig, names);
	const named = (list) => list.filter((name) => fit[name]);
	const slow = pages.reduce((best, page) => ((page.ms || 0) > (best.ms || 0) ? page : best), home);
	const failed = pages.filter((page) => page.status && (page.status < 200 || page.status >= 400));
	const untitled = pages.filter((page) => !page.title);
	const titles = pages.map((page) => page.title).filter(Boolean);
	const duplicateTitles = titles.filter((title, index) => titles.indexOf(title) !== index).length;
	const multilingual =
		(sig.hreflang || 0) > 0 ||
		(face.links || []).some((url) =>
			/\/(en|es|pt|de|fr|it|nl|ja|zh|ko|ru|ar)(-[a-z]{2})?(\/|$)|[?&](lang|hl|locale)=/i.test(url)
		);
	const tracked =
		(sig.thirdParty || []).length > 0 ||
		face.cookies.length > 0 ||
		!!sig.consent ||
		hasTech(names, /Google Tag Manager|Google Analytics|Meta Pixel|HubSpot|Hotjar|Clarity|Segment|Mixpanel/i);
	const later =
		' A later run would open ' +
		here +
		' in a real browser, stay on ' +
		host +
		', and assert the step without submitting a form or generating load.';
	const elsewhere = (paths, what) => {
		const other = paths.filter((path) => path !== startPath);
		return other.length ? ' ' + what + ' ' + listed(other) + '.' : '';
	};
	addCase(cases, {
		id: 'FN-01',
		layer: 'Functional',
		title: here + ' answers over https',
		why: 'The final URL was ' + home.url + ' with status ' + home.status + '.' + later,
		fw: browser,
	});
	addCase(cases, {
		id: 'FN-02',
		layer: 'Functional',
		title: here + ' has a title',
		why:
			(face.title
				? 'The title on ' + here + ' is "' + face.title + '".'
				: 'No title element was found on ' + here + '.') + later,
		fw: browser,
	});
	const notOneH1 = across((page) => (page.h1 || []).length !== 1);
	addCase(cases, {
		id: 'FN-03',
		layer: 'Functional',
		title: here + ' has one clear h1 above its h2 headings',
		why:
			face.h1.length +
			' h1 and ' +
			(sig.h2 || 0) +
			' h2 elements were counted on ' +
			here +
			'.' +
			elsewhere(notOneH1, 'Pages without exactly one h1:') +
			' Heading text would be compared with the visible hero, and the order checked in the rendered accessibility tree.',
		fw: browser,
		pages: notOneH1.slice(0, 12),
	});
	const noLang = across((page) => !page.lang);
	addCase(cases, {
		id: 'FN-04',
		layer: 'Functional',
		title: 'The html element on ' + here + ' declares the language a person reads',
		why:
			(face.lang
				? 'lang="' +
					face.lang +
					'" is declared on ' +
					here +
					(face.textLang && face.lang.slice(0, 2).toLowerCase() !== face.textLang
						? ', while the visible text reads as ' + face.textLang
						: '') +
					'.'
				: 'No lang attribute was found on ' + here + '.') +
			elsewhere(noLang, 'Also without lang:') +
			' A bilingual site would need hreflang and a visible language switch as well.',
		fw: browser,
		pages: noLang.slice(0, 12),
	});
	addCase(cases, {
		id: 'FN-05',
		layer: 'Functional',
		title: 'Buttons on ' + here + ' have an accessible name',
		why:
			face.buttons +
			' button elements were counted on ' +
			here +
			'.' +
			later +
			' Empty buttons and icon-only controls would fail.',
		fw: browser,
	});
	addCase(cases, {
		id: 'FN-06',
		layer: 'Functional',
		title: 'Every page analyzed on ' + host + ' keeps a successful status',
		why: failed.length
			? failed.length +
				' of ' +
				pages.length +
				' pages were outside 200–399: ' +
				failed
					.slice(0, 4)
					.map((page) => on(page.path) + ' answered ' + (page.status || page.error))
					.join(', ') +
				'.'
			: pages.length +
				' pages on ' +
				host +
				' stayed in the success range. A regression run would fail on a new 404 or 500 on the same paths.',
		fw: browser,
		pages: failed.map((page) => page.path).slice(0, 12),
	});
	addCase(cases, {
		id: 'FN-07',
		layer: 'Functional',
		title: 'Each page on ' + host + ' keeps a title',
		why:
			(untitled.length
				? untitled.length + ' pages had no title: ' + listed(untitled.map((page) => page.path)) + '.'
				: 'Every page analyzed on ' + host + ' had a title.') +
			' Titles would be asserted per path, including pages reached through one link.',
		fw: browser,
		pages: untitled.map((page) => page.path).slice(0, 12),
	});
	if (duplicateTitles)
		addCase(cases, {
			id: 'FN-08',
			layer: 'Functional',
			title: 'Titles stay distinct across the pages analyzed on ' + host,
			why:
				duplicateTitles +
				' titles repeated on ' +
				host +
				'. A content regression would flag two indexable URLs that share one title.',
			fw: browser,
		});
	const noDescription = across((page) => !page.description);
	addCase(cases, {
		id: 'CT-01',
		layer: 'Content',
		title: 'The meta description on ' + here + ' is present and 50 to 160 characters',
		why:
			(face.description
				? 'The description on ' + here + ' has ' + face.description.length + ' characters.'
				: 'No meta description was found on ' + here + '.') +
			elsewhere(noDescription, 'Also without one:') +
			' The useful band for a snippet is about 50 to 160 characters.',
		fw: browser,
		pages: noDescription.slice(0, 12),
	});
	const canonicalAway =
		face.seo && face.seo.canonicalAbs && face.seo.canonicalAbs.replace(/\/$/, '') !== home.url.replace(/\/$/, '')
			? face.seo.canonicalAbs
			: '';
	addCase(cases, {
		id: 'CT-02',
		layer: 'Content',
		title: 'The canonical link on ' + here + ' points at the preferred URL',
		why:
			(face.canonical
				? 'Canonical is ' + face.canonical + (canonicalAway ? ', which is not the final URL ' + home.url : '') + '.'
				: 'No canonical link was found on ' + here + '.') +
			' The preferred URL would be compared with ' +
			home.url +
			'.',
		fw: browser,
	});
	const social = face.social || {};
	addCase(cases, {
		id: 'CT-03',
		layer: 'Content',
		title: 'Title, description, canonical, and social cards on ' + here + ' describe the same page',
		why:
			(sig.openGraph
				? 'Open Graph is present' +
					(social.ogImage ? ' with an image' : ' without og:image') +
					(social.ogUrl && social.ogUrl.replace(/\/$/, '') !== home.url.replace(/\/$/, '')
						? ', and og:url is ' + social.ogUrl
						: '') +
					'.'
				: 'No Open Graph tag was found on ' + here + '.') +
			(social.twitterCard
				? ' The Twitter card is ' + social.twitterCard + '.'
				: sig.twitter
					? ' A Twitter card tag is present.'
					: ' No Twitter card tag was found.') +
			' A later case would assert og:title, og:image, og:url, and the card type against the title and canonical.',
		fw: browser,
	});
	addCase(cases, {
		id: 'CT-04',
		layer: 'Content',
		title: 'Structured data on ' + here + ' is valid when the page publishes it',
		why:
			(sig.jsonLd
				? sig.jsonLd + ' JSON-LD block(s) were found on ' + here + '.'
				: 'No JSON-LD block was found on ' + here + '.') +
			' The type would be checked against the visible page, for example an organization, article, or product.',
		fw: browser,
	});
	addCase(cases, {
		id: 'CT-05',
		layer: 'Content',
		title: 'The h1 and the title on ' + here + ' agree',
		why:
			(face.h1[0]
				? 'The first h1 is "' + face.h1[0] + '"' + (face.title ? ' and the title is "' + face.title + '"' : '') + '.'
				: 'There is no h1 text on ' + here + ' to compare.') +
			' The two do not have to be identical, and they should not describe different pages.',
		fw: browser,
	});
	const capPages = (limits && limits.maxPages) || MAX_PAGES;
	addCase(cases, {
		id: 'LK-01',
		layer: 'Links',
		title: 'Links from ' + here + ' to other pages on ' + host + ' resolve',
		why:
			face.links.length +
			' same-host links were listed on ' +
			here +
			(face.renderedLinks ? ', ' + face.renderedLinks + ' of them only after JavaScript ran' : '') +
			'. This review opened at most ' +
			capPages +
			' of them and did not click them. A later run would request each href and accept only an HTML document on ' +
			host +
			'.',
		fw: browser,
	});
	if (robotsBlocked)
		addCase(cases, {
			id: 'LK-03',
			layer: 'Links',
			title: 'robots.txt on ' + host + ' still lets crawlers reach the pages that matter',
			why:
				robotsBlocked +
				' linked URLs were skipped because robots.txt on ' +
				host +
				' disallows them. A later crawler case would log each skipped path and flag any that the navigation promotes.',
			fw: browser,
		});
	journeys(pages, dom).forEach((step, index) => {
		addCase(cases, {
			id: 'JR-0' + (index + 1),
			layer: 'Functional',
			title: 'Clicking “' + step.text + '” on ' + here + ' opens ' + on(step.target),
			why:
				here +
				' ' +
				(step.where === 'main' ? 'content' : 'navigation') +
				' links “' +
				step.text +
				'” to ' +
				on(step.target) +
				' (' +
				step.selector +
				').' +
				(step.h1 ? ' The page analyzed there has the heading “' + step.h1 + '”.' : '') +
				' A browser run would click the link at 1280 px, wait for ' +
				step.target +
				(step.h1 ? ', and check the heading' : '') +
				'. Nothing is submitted.' +
				(dom.banner
					? ' ' +
						(dom.banner === 'A cookie banner' ? 'A cookie banner' : 'The ' + dom.banner + ' banner') +
						' covers the first visit, so close it before the click.'
					: ''),
			fw: browser,
			journey: step,
		});
	});
	const formPages = across((page) => (page.forms || 0) > 0);
	if (formPages.length) {
		const worstForm = most((page) => (page.forms ? 1 : 0) + (page.unlabeled || 0) * 2) || home;
		const formAt = worstForm.path || startPath;
		const unlabeled = sumOf((page) => page.unlabeled);
		const requiredPages = across((page) => ((page.signals && page.signals.required) || 0) > 0);
		addCase(cases, {
			id: 'FM-01',
			layer: 'Forms',
			title: 'Fields on ' + on(formAt) + ' have labels',
			why:
				'Forms were found on ' +
				listed(formPages) +
				'. ' +
				unlabeled +
				' controls across them had no label element, aria-label, aria-labelledby, or title' +
				(inspectOf(worstForm).unlabeled || 0
					? ', ' + inspectOf(worstForm).unlabeled + ' of them on ' + on(formAt)
					: '') +
				'. Nothing was submitted. A later case would pair each control with its label, using a test account the owner provides for anything behind a submit.',
			fw: browser,
			path: formAt,
			pages: formPages.slice(0, 12),
		});
		const requiredAt = requiredPages[0] || formAt;
		addCase(cases, {
			id: 'FM-04',
			layer: 'Forms',
			title: 'Required fields on ' + on(requiredAt) + ' block an empty submit',
			why:
				sumOf((page) => page.signals && page.signals.required) +
				' inputs were marked required in the HTML' +
				(requiredPages.length ? ' on ' + listed(requiredPages) : '') +
				'. A browser case would submit the empty form and expect the constraint message, without creating a record.',
			fw: browser,
			path: requiredAt,
			pages: requiredPages.slice(0, 12),
		});
	}
	const passwordPages = across((page) => !!page.password);
	if (passwordPages.length)
		addCase(cases, {
			id: 'FM-03',
			layer: 'Forms',
			title: 'The sign-in form on ' + on(passwordPages[0]) + ' is reviewed only with credentials the owner issued',
			why:
				'A password field is on ' +
				listed(passwordPages) +
				'. This review did not type in it. A later case would use a disposable account and would assert the error for a wrong password.',
			fw: browser,
			path: passwordPages[0],
			pages: passwordPages.slice(0, 12),
		});
	const searchPages = across((page) => !!(page.signals && page.signals.search));
	if (searchPages.length)
		addCase(cases, {
			id: 'FM-05',
			layer: 'Forms',
			title: 'Search on ' + on(searchPages[0]) + ' accepts a known term and an empty term',
			why:
				'A search control was found on ' +
				listed(searchPages) +
				'. The case would submit one known term and one empty term, and it would not scrape the result set.',
			fw: browser,
			path: searchPages[0],
			pages: searchPages.slice(0, 12),
		});
	const filePages = across((page) => !!(page.signals && page.signals.fileInput));
	if (filePages.length)
		addCase(cases, {
			id: 'FM-06',
			layer: 'Forms',
			title: 'File inputs on ' + on(filePages[0]) + ' state an accepted type before a file is chosen',
			why:
				'A file input is on ' +
				listed(filePages) +
				'. The case would assert the accept attribute and would not upload a file.',
			fw: browser,
			path: filePages[0],
			pages: filePages.slice(0, 12),
		});
	const altPages = across((page) => (page.missingAlt || 0) > 0);
	const worstAlt = most((page) => page.missingAlt || 0);
	addCase(cases, {
		id: 'A11Y-01',
		layer: 'Accessibility',
		title: 'Images on ' + host + ' expose a text alternative',
		why:
			face.images +
			' images on ' +
			here +
			', ' +
			face.missingAlt +
			' without an alt attribute.' +
			(altPages.length
				? ' ' +
					sumOf((page) => page.missingAlt) +
					' images without alt across ' +
					listed(altPages) +
					(worstAlt ? ', most on ' + on(worstAlt.path) : '') +
					'.'
				: '') +
			' Informative images need text. Decorative images need an empty alt.',
		fw: browser,
		path: worstAlt && worstAlt.path !== startPath ? worstAlt.path : undefined,
		pages: altPages.slice(0, 12),
	});
	addCase(cases, {
		id: 'A11Y-02',
		layer: 'Accessibility',
		title: here + ' has a main landmark and a skip link',
		why:
			(sig.main ? 'A main element is present on ' + here + '.' : 'No main element was found on ' + here + '.') +
			(sig.skip ? ' A skip link was found.' : ' No skip link was found.') +
			(fit['axe-core'] ? " The review's headless browser runs axe-core on the rendered page." : ''),
		fw: browser,
		also: named(['axe-core']),
	});
	addCase(cases, {
		id: 'A11Y-04',
		layer: 'Accessibility',
		title: 'Text contrast and keyboard focus on ' + here + ' hold up',
		why:
			"Contrast is measured by axe-core in the review's headless browser. Focus order still needs a person: the case would tab from the top of " +
			here +
			' and record the focus ring.',
		fw: browser,
	});
	const framePages = across((page) => ((page.signals && page.signals.untitledFrames) || 0) > 0);
	if (sig.iframes || framePages.length)
		addCase(cases, {
			id: 'A11Y-05',
			layer: 'Accessibility',
			title: 'Frames on ' + host + ' expose a title',
			why:
				(sig.iframes || 0) +
				' iframe(s) on ' +
				here +
				', ' +
				(sig.untitledFrames || 0) +
				' without a title attribute.' +
				elsewhere(framePages, 'Untitled frames also on:') +
				' Each embedded document needs a name a screen reader can announce.',
			fw: browser,
			pages: framePages.slice(0, 12),
		});
	const legal = face.legal || {};
	addCase(cases, {
		id: 'A11Y-06',
		layer: 'Accessibility',
		title: 'An accessibility statement is linked from every page on ' + host,
		why:
			(legal.accessibility
				? here + ' links "' + (legal.accessibility.text || legal.accessibility.href) + '".'
				: here + ' links no accessibility statement.') +
			' The European Accessibility Act has required one from shops and services sold to EU consumers since June 2025. The case would follow the footer link on each template and check the page names a contact for access problems.',
		fw: browser,
	});
	const zoomPages = across((page) => !!(page.signals && page.signals.zoomBlocked));
	if (zoomPages.length)
		addCase(cases, {
			id: 'A11Y-07',
			layer: 'Accessibility',
			title: 'Pinch zoom is allowed on ' + on(zoomPages[0]),
			why:
				'The viewport meta tag on ' +
				listed(zoomPages) +
				' sets user-scalable=no or a maximum scale of 1. People with low vision cannot enlarge the text on a phone.',
			fw: browser,
			path: zoomPages[0],
			pages: zoomPages.slice(0, 12),
			keys: ['a11y-zoom'],
			verdict: 'fail',
			severity: 'medium',
			check: {
				kind: 'count',
				path: zoomPages[0],
				selector:
					'meta[name="viewport"][content*="user-scalable=no" i], meta[name="viewport"][content*="user-scalable=0" i], meta[name="viewport"][content*="maximum-scale=1" i]',
				op: 'eq',
				n: 0,
			},
		});
	const tabPages = across((page) => ((page.signals && page.signals.positiveTabindex) || 0) > 0);
	if (tabPages.length)
		addCase(cases, {
			id: 'A11Y-08',
			layer: 'Accessibility',
			title: 'Keyboard order on ' + on(tabPages[0]) + ' follows the page, not a positive tabindex',
			why:
				sumOf((page) => page.signals && page.signals.positiveTabindex) +
				' elements set tabindex above 0 on ' +
				listed(tabPages) +
				'. They jump the keyboard ahead of the rest of the page.',
			fw: browser,
			path: tabPages[0],
			pages: tabPages.slice(0, 12),
			keys: ['a11y-tabindex'],
			verdict: 'risk',
			severity: 'low',
			check: {
				kind: 'count',
				path: tabPages[0],
				selector: '[tabindex]:not([tabindex="0"]):not([tabindex^="-"])',
				op: 'eq',
				n: 0,
			},
		});
	addCase(cases, {
		id: 'SEC-01',
		layer: 'Security',
		title: 'http://' + host + '/ redirects to https://' + host + '/',
		why:
			'The review analyzed ' +
			home.url +
			' over https. A browser case would request http://' +
			host +
			'/ and expect one redirect to the https address, with no page served over plain http.',
		fw: browser,
		keys: ['sec-http'],
	});
	addCase(cases, {
		id: 'SEC-02',
		layer: 'Security',
		title: here + ' sets HSTS',
		why:
			(face.headers.hsts
				? 'strict-transport-security on ' + here + ' is ' + face.headers.hsts + '.'
				: 'strict-transport-security was absent on ' + here + '.') +
			' The later assertion is max-age, includeSubDomains, and a fresh profile that stays on https.',
		fw: browser,
	});
	const cspHeader = String(face.headers.csp || '');
	const cspMeta = String(face.headers.metaCsp || '');
	const csp = [cspHeader, cspMeta].filter(Boolean).join('; ');
	const cspGaps = csp
		? [
				/'unsafe-inline'/.test(csp) && !/'nonce-|'sha(256|384|512)-|'strict-dynamic'/.test(csp)
					? "'unsafe-inline' without a nonce or hash"
					: '',
				/'unsafe-eval'/.test(csp) ? "'unsafe-eval'" : '',
				!/frame-ancestors/.test(cspHeader) ? 'no frame-ancestors' : '',
				!/(default|script)-src/.test(csp) ? 'no script-src or default-src' : '',
				/(default|script)-src(?:(?!(?:default|script)-src)[^;])*\s\*(\s|;|$)/.test(csp)
					? 'a wildcard script source'
					: '',
			].filter(Boolean)
		: [];
	addCase(cases, {
		id: 'SEC-03',
		layer: 'Security',
		title: here + ' sends a content security policy that limits scripts',
		why:
			(csp
				? 'content-security-policy is present on ' +
					here +
					(cspGaps.length ? ', with ' + cspGaps.join(', ') : ' and names script sources and frame-ancestors') +
					'.'
				: 'content-security-policy was absent on ' + here + '.') +
			' The policy would be checked for script-src and frame-ancestors, not only for the header name.',
		fw: browser,
	});
	addCase(cases, {
		id: 'SEC-04',
		layer: 'Security',
		title: here + ' sets nosniff and a frame policy',
		why:
			'x-content-type-options: ' +
			(face.headers.nosniff || 'absent') +
			'. x-frame-options: ' +
			(face.headers.frame || 'absent') +
			(/allow-from/i.test(face.headers.frame || '') ? ', which current browsers ignore' : '') +
			'. CSP frame-ancestors: ' +
			((cspHeader.match(/frame-ancestors\s+([^;]+)/i) || [])[1] || 'absent').trim() +
			'. Either one is a frame policy. A framed copy of ' +
			here +
			' would be expected to fail when a frame policy is present.',
		fw: browser,
	});
	addCase(cases, {
		id: 'SEC-05',
		layer: 'Security',
		title: here + ' sets Referrer-Policy',
		why:
			(face.headers.referrer
				? 'referrer-policy on ' + here + ' is ' + face.headers.referrer + '.'
				: 'referrer-policy was absent on ' + here + '.') +
			' The later case would open an outbound link and confirm the referrer is no wider than the policy.',
		fw: browser,
	});
	if (face.cookies.length) {
		const loose = face.cookies.filter((cookie) => !cookie.secure || !cookie.httpOnly);
		const site = face.cookies.filter((cookie) => !cookie.sameSite);
		const nameOf = (list) =>
			list
				.slice(0, 4)
				.map((cookie) => cookie.name)
				.filter(Boolean)
				.join(', ');
		addCase(cases, {
			id: 'SEC-06',
			layer: 'Security',
			title: 'Cookies set by ' + here + ' are Secure and HttpOnly where they carry a session',
			why:
				face.cookies.length +
				' cookies were set by ' +
				here +
				'. ' +
				loose.length +
				' were missing Secure or HttpOnly' +
				(loose.length && nameOf(loose) ? ' (' + nameOf(loose) + ')' : '') +
				'. ' +
				site.length +
				' had no SameSite attribute' +
				(site.length && nameOf(site) ? ' (' + nameOf(site) + ')' : '') +
				'.',
			fw: browser,
		});
	}
	addCase(cases, {
		id: 'SEC-07',
		layer: 'Security',
		title: 'Response headers from ' + host + ' do not reveal the server build',
		why:
			(face.headers.server
				? 'Server header: ' + face.headers.server + '.'
				: 'No Server header was sent by ' + host + '.') +
			(face.rawHeaders && face.rawHeaders.poweredBy ? ' x-powered-by: ' + face.rawHeaders.poweredBy + '.' : '') +
			' The case records the header and does not treat a product name as a vulnerability by itself.',
		fw: browser,
	});
	addCase(cases, {
		id: 'SEC-08',
		layer: 'Security',
		title: 'A permissions policy on ' + here + ' limits powerful features',
		why:
			(sig.permissions
				? 'A permissions policy is present on ' + here + '.'
				: 'No permissions-policy header was found on ' + here + '.') +
			' Camera, microphone, and geolocation would be expected to stay disabled unless the page needs them.',
		fw: browser,
	});
	addCase(cases, {
		id: 'SEC-16',
		layer: 'Security',
		title: here + ' sets Cross-Origin-Opener-Policy',
		why:
			(face.headers.coop
				? 'cross-origin-opener-policy on ' + here + ' is ' + face.headers.coop + '.'
				: 'cross-origin-opener-policy was absent on ' + here + '.') +
			' The case would open ' +
			here +
			" from another site's window and expect window.opener to be null, and a sign-in or payment popup to still work.",
		fw: browser,
	});
	const mixedPages = across((page) => ((page.signals && page.signals.mixed) || 0) > 0);
	addCase(cases, {
		id: 'SEC-09',
		layer: 'Security',
		title: 'Pages on ' + host + ' load nothing over plain http',
		why:
			sumOf((page) => page.signals && page.signals.mixed) +
			' scripts, images, frames, or stylesheets load over plain http' +
			(mixedPages.length ? ' on ' + listed(mixedPages) : ' on the pages analyzed') +
			'. Mixed content would be confirmed in a browser console, not by downloading those URLs here.',
		fw: browser,
		pages: mixedPages.slice(0, 12),
	});
	const libs = [
		...new Set(
			pages
				.reduce((all, page) => all.concat((page.inspect && page.inspect.libraries) || []), (dom && dom.libraries) || [])
				.map((row) => row.name + ' ' + row.version)
		),
	];
	if (libs.length)
		addCase(cases, {
			id: 'SEC-10',
			layer: 'Security',
			title: 'Front-end libraries on ' + host + ' have no known flaw',
			why:
				'The review found ' +
				libs.slice(0, 5).join(', ') +
				' from script addresses, banners or page globals. The case would compare each version with the retire.js list on every release.',
			fw: browser,
		});
	const sriHosts = ((face.sri && face.sri.missing) || []).filter((h) => !insights.NO_SRI_HOSTS.test(h));
	if (sriHosts.length)
		addCase(cases, {
			id: 'SEC-14',
			layer: 'Security',
			title: 'Scripts from other hosts on ' + here + ' carry an integrity hash',
			why:
				'Scripts from ' +
				sriHosts.slice(0, 4).join(', ') +
				' load on ' +
				here +
				' without an integrity attribute. A changed file on one of those hosts would run on ' +
				host +
				' unchecked. The case would assert integrity and crossorigin on each pinned script.',
			fw: browser,
			keys: ['sec-sri'],
			verdict: 'risk',
			severity: 'low',
		});
	const formHosts = (face.resources && face.resources.forms) || [];
	if (formHosts.length)
		addCase(cases, {
			id: 'SEC-15',
			layer: 'Security',
			title: 'Forms on ' + here + ' post only to hosts the owner names',
			why:
				'A form on ' +
				here +
				' posts to ' +
				formHosts.slice(0, 3).join(', ') +
				', not to ' +
				host +
				". The case would check that the host is the owner's processor, uses https, and is named in the privacy notice. Nothing is submitted.",
			fw: browser,
		});
	addCase(cases, {
		id: 'PR-01',
		layer: 'Privacy',
		title: 'A privacy notice is linked from ' + here,
		why:
			(legal.privacy
				? here + ' links "' + (legal.privacy.text || legal.privacy.href) + '".'
				: sig.privacyLink
					? 'The HTML of ' +
						here +
						' mentions a privacy or legal destination, but no link to a privacy notice was found.'
					: 'No privacy or legal wording was found on ' + here + '.') +
			' Confirm the link in a browser before treating it as found.',
		fw: browser,
		...privacyCheck(legal.privacy, startPath),
	});
	if (legal.imprint || germanSpeaking(face.lang, face.textLang, home.url))
		addCase(cases, {
			id: 'PR-04',
			layer: 'Privacy',
			title: 'An imprint on ' + host + ' names who runs the site',
			why:
				(legal.imprint
					? here + ' links "' + (legal.imprint.text || legal.imprint.href) + '".'
					: here + ' links no imprint.') +
				' German-speaking sites must name the provider, an address and a contact (§ 5 DDG in Germany, § 5 ECG in Austria). The case would open the imprint from every template.',
			fw: browser,
		});
	addCase(cases, {
		id: 'PR-02',
		layer: 'Privacy',
		title: 'Third-party scripts on ' + here + ' are named before they run',
		why:
			(sig.thirdParty || []).length +
			' other hosts were referenced by script src on ' +
			here +
			((sig.thirdParty || []).length ? ' (' + sig.thirdParty.slice(0, 4).join(', ') + ').' : '.') +
			' A privacy case would load the page with tags blocked and then with consent.',
		fw: browser,
	});
	if (tracked)
		addCase(cases, {
			id: 'PR-03',
			layer: 'Privacy',
			title: 'A consent notice on ' + here + ' appears before tags or cookies',
			why:
				(sig.consent
					? 'Cookie or consent wording was found on ' + here + '.'
					: 'No cookie or consent wording was found on ' + here + '.') +
				' The case would assert the notice before analytics storage is written.',
			fw: browser,
		});
	if (multilingual)
		addCase(cases, {
			id: 'SEO-02',
			layer: 'SEO',
			title: 'Language alternates on ' + host + ' are explicit',
			why:
				(sig.hreflang || 0) +
				' hreflang alternate(s) were found on ' +
				here +
				'. Each alternate would point at an https URL on ' +
				host +
				' and include a self reference.',
			fw: browser,
		});
	addCase(cases, {
		id: 'SEO-03',
		layer: 'SEO',
		title: 'A sitemap for ' + host + ' is advertised in robots.txt',
		why:
			(sig.sitemap ? 'The word sitemap appears on ' + here + '.' : 'No sitemap reference was seen on ' + here + '.') +
			' The review fetches the sitemap from robots.txt or /sitemap.xml and compares it with the pages it analyzed.',
		fw: browser,
	});
	const types = [].concat.apply(
		[],
		((face.schema && face.schema.items) || []).map((item) => item.types || [])
	);
	const entityType = types.find((type) =>
		/^(\w*Organization|Corporation|LocalBusiness|Person|NGO|Store|Restaurant|ProfessionalService|OnlineBusiness)$/.test(
			type
		)
	);
	addCase(cases, {
		id: 'GEO-01',
		layer: 'GEO',
		title: 'AI answer and search crawlers may read ' + host,
		why:
			'robots.txt on ' +
			host +
			' would be read for OAI-SearchBot, ChatGPT-User, PerplexityBot, Perplexity-User, Claude-SearchBot, and Claude-User. A full Disallow for any of them keeps ' +
			host +
			' out of the answers that product writes. Training crawlers are a separate choice and are not asserted here.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-02',
		layer: 'GEO',
		title: host + '/llms.txt lists the pages that matter, under a one-line summary',
		why:
			'The case fetches https://' +
			host +
			'/llms.txt and expects a > summary line, the layout llmstxt.org proposes. It is a convention some AI tools read, not a ranking factor.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-03',
		layer: 'GEO',
		title: 'The main heading and text of ' + here + ' are in the HTML before scripts run',
		why:
			(face.words || 0) +
			' words of text were in the HTML ' +
			host +
			' served for ' +
			here +
			(sig.appShell ? ', around an empty app root.' : '.') +
			' Most AI crawlers do not run JavaScript, so they quote only what the server sends.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-04',
		layer: 'GEO',
		title: 'An Organization or Person entity names who is behind ' + host,
		why:
			(entityType
				? 'A ' + entityType + ' entity is published in JSON-LD on ' + here + '.'
				: types.length
					? 'JSON-LD on ' +
						here +
						' is present (' +
						types.slice(0, 4).join(', ') +
						') without an Organization or Person entity.'
					: 'No JSON-LD was found on ' + here + '.') +
			' AI answers use the entity to name the brand, its logo, and its profiles.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-05',
		layer: 'GEO',
		title: 'Questions customers ask are answered on ' + host + ' under question headings or FAQ markup',
		why:
			(face.questionHeadings || 0) +
			' heading(s) on ' +
			here +
			' are phrased as a question' +
			(types.indexOf('FAQPage') !== -1 ? ', and FAQPage data is present.' : '.') +
			' Answer engines favour a short answer under the question it answers.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-06',
		layer: 'GEO',
		title: 'Content pages on ' + host + ' show when they were published or changed',
		why:
			(face.dated
				? 'A published or modified date is present on ' + here + '.'
				: 'No published or modified date was found on ' + here + '.') +
			(face.author ? ' An author is named.' : ' No author is named, which the report lists separately.') +
			' Search engines and AI answers weigh whether a page is current.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-07',
		layer: 'GEO',
		title: host + '/.well-known/ai-catalog.json names callable agent resources',
		why:
			'The case fetches https://' +
			host +
			'/.well-known/ai-catalog.json when no ARD pointer is in robots.txt or page headers. The file should be JSON that agents can parse. Publishing it is optional until a catalog exists.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-08',
		layer: 'GEO',
		title: here + ' declares WebMCP tools in static HTML or inline scripts',
		why:
			'The case searches ' +
			here +
			" for document.modelContext in the HTML without running JavaScript. Chrome's WebMCP trial lets a page register tools agents can call in the browser.",
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-09',
		layer: 'GEO',
		title: here + ' can answer agents with markdown when asked',
		why:
			'The case requests ' +
			here +
			' with Accept: text/markdown and expects markdown or plain text, not only HTML. Agents that negotiate content type can skip conversion.',
		fw: browser,
	});
	addCase(cases, {
		id: 'GEO-10',
		layer: 'GEO',
		title: 'A Search-grounded AI answer cites ' + host + ' for its topic',
		why:
			'When Gemini is available, the review asks Google Search–grounded which public sites belong in an AI answer for the home page topic and checks whether ' +
			host +
			' appears in the grounded citations.',
		fw: browser,
	});
	const budgetMs = Math.max(800, Math.ceil(((home.ms || 0) * 1.5) / 100) * 100);
	addCase(cases, {
		id: 'PF-01',
		layer: 'Performance',
		title: here + ' arrives inside an 800 ms and 1.5 MB budget',
		why:
			'This request for ' +
			here +
			' took ' +
			home.ms +
			' ms and ' +
			face.bytes +
			' bytes. That is one fetch, not a load test, and a suite stops a page that hangs past its own timeout. A budget case would fail above 800 ms or 1.5 MB for the document alone. Lighthouse, through PageSpeed Insights, scores the rendered start page in the Performance findings.',
		fw: browser.concat(LOAD_FW),
		also: named(['Lighthouse']),
	});
	addCase(cases, {
		id: 'PF-02',
		layer: 'Performance',
		title: 'Scripts and stylesheets on ' + here + ' stay inside a budget',
		why:
			face.scripts +
			' external scripts and ' +
			face.styles +
			' stylesheets were referenced on ' +
			here +
			(sig.blockingScripts || 0
				? ', and ' + sig.blockingScripts + ' script(s) in the head block rendering without async or defer'
				: '') +
			'. The later case would record the counts and the render-blocking ones.',
		fw: browser.concat(LOAD_FW),
	});
	addCase(cases, {
		id: 'PF-04',
		layer: 'Performance',
		title: 'Back and Forward restore ' + here + ' from the back/forward cache',
		why:
			'The case would open ' +
			here +
			', follow a link away, press Back, and expect a pageshow event with persisted true, so the page appears at once instead of loading again. Unload listeners, Cache-Control: no-store on the HTML, and connections left open keep a page out of the cache.',
		fw: browser,
	});
	if (slow !== home && (slow.ms || 0) > (home.ms || 0))
		addCase(cases, {
			id: 'PF-03',
			layer: 'Performance',
			title: on(slow.path) + ', the slowest page analyzed, stays inside the same budget',
			why:
				'The slowest response on ' +
				host +
				' was ' +
				on(slow.path) +
				' at ' +
				(slow.ms || 0) +
				' ms, against ' +
				home.ms +
				' ms for ' +
				here +
				'. The trend across the crawl is the order the pages were opened, not a history of previous days.',
			fw: browser.concat(LOAD_FW),
			path: slow.path,
		});
	addCase(cases, {
		id: 'LD-01',
		layer: 'Load',
		title: 'An authorised load run on ' + here + ' holds under ' + budgetMs + ' ms',
		why:
			here +
			' answered in ' +
			home.ms +
			' ms to one request. JMeter, Gatling, or k6 would hold one request per second for a few minutes, ramp inside an agreed ceiling, and stop, failing above ' +
			budgetMs +
			' ms at the 95th percentile or 1% errors. It needs written permission, a verified domain, and a scheduled window. This review did not open a single virtual user.',
		fw: LOAD_FW,
	});
	addCase(cases, {
		id: 'MB-01',
		layer: 'Mobile',
		title: here + ' holds its layout at a 390 px phone width',
		why:
			'A viewport meta tag ' +
			(sig.viewport ? 'is present on ' + here + '.' : 'was not found on ' + here + '.') +
			' Appium, Maestro, or a browser device profile would open the phone width, look for a horizontal scroll, and compare the same h1 and primary link.',
		fw: browser.concat(MOBILE_FW),
		also: named(['Applitools', 'Percy']),
	});
	addCase(cases, {
		id: 'MB-02',
		layer: 'Mobile',
		title: 'The same primary path on ' + here + ' works at a 768 px tablet width',
		why:
			'Width, orientation, and a touch scroll would be checked in Appium, Maestro, or a browser device profile on ' +
			here +
			'.',
		fw: browser.concat(MOBILE_FW),
	});
	if (multilingual)
		addCase(cases, {
			id: 'I18N-02',
			layer: 'Internationalization',
			title: 'Direction and locale formats on ' + host + ' stay with the language',
			why:
				(sig.hreflang || 0) +
				' alternate language links were counted on ' +
				here +
				'. Dates, currency, and layout direction would be asserted only for locales ' +
				host +
				' claims.',
			fw: browser,
		});
	addCase(cases, {
		id: 'RS-01',
		layer: 'Resilience',
		title: 'A missing path on ' + host + ' returns a deliberate 404 page',
		why:
			(failed.length
				? 'This review already saw a non-success status on ' + on(failed[0].path) + '.'
				: 'This review did not see a 404 among the pages it analyzed.') +
			' A later case would request one unknown path on ' +
			host +
			' and expect status 404 with a branded page, not a stack trace or a 200.',
		fw: browser,
		keys: ['seo-soft-404'],
	});
	addCase(cases, {
		id: 'RS-03',
		layer: 'Resilience',
		title: 'A repeat visit to ' + here + ' can reuse its cache policy',
		why:
			(sig.cacheControl
				? 'cache-control on ' + here + ' is ' + sig.cacheControl + '.'
				: 'No cache-control header was seen on ' + here + '.') +
			' The later case would record the header. It would not flush a shared cache.',
		fw: browser,
	});
	addCase(cases, {
		id: 'CMP-01',
		layer: 'Compatibility',
		title: here + ' still explains itself when scripts do not run',
		why:
			(sig.noscript
				? 'A noscript element is present on ' + here + '.'
				: 'No noscript element was found on ' + here + '.') +
			' The case would disable JavaScript and check that the title and the main heading remain.',
		fw: browser,
	});
	addCase(cases, {
		id: 'CMP-02',
		layer: 'Compatibility',
		title: here + ' renders the same in Chromium, Firefox, and WebKit',
		why:
			'Markers seen on ' +
			host +
			': ' +
			stack +
			'. The case would open ' +
			here +
			' in each engine and compare the title, the h1, and the primary link. A later cross-browser pass could use BrowserStack. It is not started here.',
		fw: browser,
		also: named(['BrowserStack']),
	});
	if (sig.manifest)
		addCase(cases, {
			id: 'CMP-03',
			layer: 'Compatibility',
			title: 'The manifest on ' + here + ' still leaves the page readable in a normal tab',
			why:
				'A manifest link is present on ' +
				here +
				'. The case would open the page in a browser tab and confirm the title and the main heading. It would not install the app.',
			fw: browser,
		});
	const videoPages = across((page) => ((page.signals && page.signals.video) || 0) > 0);
	if (videoPages.length)
		addCase(cases, {
			id: 'MED-01',
			layer: 'Media',
			title: 'Video on ' + on(videoPages[0]) + ' exposes captions or a transcript',
			why:
				sumOf((page) => page.signals && page.signals.video) +
				' video element(s) were counted on ' +
				listed(videoPages) +
				'. A later case would check tracks and would not download the media file.',
			fw: browser,
			path: videoPages[0],
			pages: videoPages.slice(0, 12),
		});
	if (hasTech(names, /Google Tag Manager|Google Analytics|HubSpot/i))
		addCase(cases, {
			id: 'AN-01',
			layer: 'Analytics',
			title: 'Analytics tags on ' + here + ' wait for a recorded choice',
			why:
				'An analytics marker was seen on ' +
				host +
				' (' +
				stack +
				'). The case would compare a cold load of ' +
				here +
				' with a load after consent, and it would not invent a consent click.',
			fw: browser,
		});
	const chat = dom && dom.chat && (dom.chat.found || []).length ? dom.chat : null;
	if (chat) {
		const chats = chat.found.map((row) => row.name).join(', ');
		addCase(cases, {
			id: 'CHAT-01',
			layer: 'Accessibility',
			title:
				'The chat button on ' + here + ' has a name and leaves the cookie banner and main buttons clear on a phone',
			why:
				chats +
				' loaded on ' +
				here +
				" in the browser. The case would read the launcher's accessible name at 390 px and check that it sits over no banner or call-to-action button.",
			fw: browser,
		});
		addCase(cases, {
			id: 'CHAT-02',
			layer: 'Privacy',
			title: 'The chat on ' + here + ' waits for consent and stops after Reject',
			why:
				'The case would compare ' +
				chats +
				' requests and cookies on a cold load of ' +
				here +
				', before a choice, and after Reject. It would not open a conversation.',
			fw: browser,
		});
		addCase(cases, {
			id: 'CHAT-03',
			layer: 'Accessibility',
			title: 'The open chat on ' + here + ' links the privacy notice and can be left with the keyboard',
			why: 'The case would open the chat with Enter, look for a privacy link, and press Tab and Escape until focus leaves it. No message is sent.',
			fw: browser,
		});
		if (chat.found.some((row) => row.ai))
			addCase(cases, {
				id: 'CHAT-04',
				layer: 'Privacy',
				title: 'The AI chatbot on ' + here + ' says it is an AI and offers a person',
				why:
					chat.found
						.filter((row) => row.ai)
						.map((row) => row.name)
						.join(', ') +
					' answers with a language model. A later run would open the chat and read the first message for an AI disclosure and a way to reach a person. It would not send a message in this review.',
				fw: browser,
			});
	}
	if (hasTech(names, /Shopify|Magento|WooCommerce|Stripe/i)) {
		const commerceTools = [];
		if (hasTech(names, /Shopify/i)) commerceTools.push('Theme Check');
		if (hasTech(names, /Magento/i)) commerceTools.push('MFTF');
		addCase(cases, {
			id: 'CM-01',
			layer: 'Commerce',
			title: 'The catalog on ' + host + ' is covered up to payment without placing an order',
			why:
				'A commerce or payment marker was seen on ' +
				host +
				' (' +
				stack +
				'). The case would open the public listing and stop before payment. No card data is entered.' +
				(commerceTools.length
					? ' ' +
						commerceTools.join(' and ') +
						' would inspect the theme or the Magento suite later. Neither is launched here.'
					: ''),
			fw: browser,
			also: commerceTools,
		});
	}
	const sizePages = across((page) => ((page.signals && page.signals.imgNoSize) || 0) > 0);
	addCase(cases, {
		id: 'VIS-01',
		layer: 'Visual',
		title: 'Images on ' + host + ' reserve their box before they paint',
		why:
			(sig.imgNoSize || 0) +
			' images on ' +
			here +
			' had neither width nor height in the markup.' +
			elsewhere(sizePages, 'Unsized images also on:') +
			(named(['Applitools', 'Percy']).length ? ' Applitools or Percy would own a later visual diff.' : '') +
			" The review's headless browser measures layout shift on " +
			here +
			'.',
		fw: browser,
		also: named(['Applitools', 'Percy']),
		pages: sizePages.slice(0, 12),
	});
	if (sig.robotsMeta)
		addCase(cases, {
			id: 'SEO-04',
			layer: 'SEO',
			title: 'The robots meta tag on ' + here + ' matches the pages that should be indexed',
			why:
				'The robots meta tag on ' +
				here +
				' says ' +
				((face.seo && face.seo.robots) || 'something') +
				'. The later case would compare it with the canonical URL. This review does not submit the page to a search engine.',
			fw: browser,
			keys: ['seo-noindex'],
		});
	if (hasTech(names, /^Salesforce$/)) {
		addCase(cases, {
			id: 'PLAT-01',
			layer: 'Platform',
			title: 'The public Salesforce path on ' + host + ' stays available without an org login',
			why:
				'Salesforce markers were seen (' +
				stack +
				'). Provar and Copado know Lightning, Visualforce, and Experience Cloud. This review did not open an org and did not sign in.',
			fw: browser,
			also: named(['Provar', 'Copado']),
		});
		addCase(cases, {
			id: 'PLAT-02',
			layer: 'Platform',
			title: 'Salesforce controls on ' + here + ' expose a name Provar can store',
			why:
				'A later Provar or Copado case would read the accessible name of each public control on ' +
				here +
				'. This HTML analysis did not click one.',
			fw: browser,
			also: named(['Provar', 'Copado']),
		});
	}
	if (hasTech(names, /^SAP$/))
		addCase(cases, {
			id: 'PLAT-03',
			layer: 'Platform',
			title: 'A public SAP page on ' + host + ' is named for Tosca, not exercised here',
			why:
				'SAP UI markers were seen (' +
				stack +
				'). Tricentis Tosca is the suite that scans SAP screens. This review did not sign in and did not start Tosca.',
			fw: browser,
			also: ['Tricentis Tosca'],
		});
	if (hasTech(names, /^ServiceNow$/))
		addCase(cases, {
			id: 'PLAT-04',
			layer: 'Platform',
			title: 'The public ServiceNow portal on ' + host + ' is separate from the instance test framework',
			why:
				'ServiceNow markers were seen (' +
				stack +
				'). ServiceNow ATF runs inside the instance the owner controls. This review only analyzed the public page and did not sign in to it.',
			fw: browser,
			also: ['ServiceNow ATF'],
		});
	if (sig.apiHint)
		addCase(cases, {
			id: 'API-01',
			layer: 'API',
			title: 'The public API description on ' + host + ' is listed without calling the API',
			why:
				'The HTML of ' +
				here +
				' mentions an API description. Postman could hold that collection later. This review did not send an API request.',
			fw: browser,
			also: ['Postman'],
		});
	const notable = pages
		.slice(1)
		.map((page) => {
			const inspect = page.inspect || {};
			const ok = page.status >= 200 && page.status < 400;
			if (!ok)
				return {
					page,
					severity: 'high',
					issue: 'answered ' + (page.status || page.error || 'nothing'),
					check: { kind: 'status', path: page.path },
				};
			if (!page.title)
				return { page, severity: 'medium', issue: 'has no title', check: { kind: 'title', path: page.path } };
			if (page.inspect && !(inspect.h1 || []).length)
				return {
					page,
					severity: 'low',
					issue: 'has no h1',
					check: { kind: 'count', path: page.path, selector: 'h1', op: 'gte', n: 1 },
				};
			if ((page.ms || 0) > 1500)
				return {
					page,
					severity: 'low',
					issue: 'took ' + page.ms + ' ms',
					check: { kind: 'budget', path: page.path, ms: 800, bytes: 1500000 },
				};
			return null;
		})
		.filter(Boolean)
		.slice(0, 10);
	notable.forEach((row, index) => {
		const page = row.page;
		addCase(cases, {
			id: 'FN-' + String(20 + index),
			layer: 'Functional',
			title: on(page.path) + ' ' + row.issue,
			why:
				on(page.path) +
				' ' +
				row.issue +
				' in this review (status ' +
				(page.status || page.error || 'unread') +
				', ' +
				(page.ms || 0) +
				' ms, title ' +
				(page.title ? '"' + page.title + '"' : 'none') +
				'). The case requests ' +
				origin +
				page.path +
				' and fails until it answers with a title, an h1, and a success status inside 800 ms.',
			fw: browser,
			path: page.path,
			pages: [page.path],
			check: row.check,
			verdict: 'fail',
			severity: row.severity,
		});
	});
	return cases.map((item, index) => Object.assign({ n: index + 1 }, item));
}

function domainCases(cases, extras) {
	const dns = (extras && extras.dns) || {};
	const dom = extras && extras.domain;
	const sb = extras && extras.safeBrowsing;
	const more = [];
	if (sb)
		more.push({
			id: 'SEC-11',
			layer: 'Security',
			title: "Google's Safe Browsing lists do not flag the site",
			why:
				'The Web Risk API was asked about ' +
				sb.url +
				(sb.threats.length
					? ' and matched it as ' + sb.threats.join(', ').toLowerCase().replace(/_/g, ' ') + '.'
					: ' and matched no list.') +
				' A listed site is replaced by a red warning in Chrome, Firefox and Safari. The case would repeat the lookup after every release and after any report of a hacked page.',
		});
	if (dom && dom.read)
		more.push({
			id: 'SEC-12',
			layer: 'Security',
			title: 'The domain renews in time and is locked against transfer',
			why:
				"The registry's RDAP record for " +
				dom.domain +
				(dom.expires ? ' says it is registered until ' + dom.expires : ' publishes no expiry date') +
				(dom.locked == null ? '' : ', with the transfer lock ' + (dom.locked ? 'on' : 'off')) +
				'. The case would read RDAP each month and fail under 30 days left or without clientTransferProhibited.',
		});
	if (dns.domain && (dns.mx || []).length && !(dns.unread || []).includes('mx'))
		more.push({
			id: 'SEC-13',
			layer: 'Security',
			title: 'Mail to the domain is protected by MTA-STS and TLS-RPT',
			why:
				dns.domain +
				' receives mail. MTA-STS ' +
				(dns.mtaSts
					? 'is announced' +
						(dns.mtaStsPolicy && dns.mtaStsPolicy.mode
							? ' in ' + dns.mtaStsPolicy.mode + ' mode'
							: ', but its policy could not be read')
					: 'is not published') +
				', and TLS-RPT ' +
				(dns.tlsRpt ? 'is published' : 'is not') +
				'. The case would read _mta-sts and _smtp._tls, fetch https://mta-sts.' +
				dns.domain +
				'/.well-known/mta-sts.txt, and expect mode: enforce.',
		});
	if (!more.length) return cases;
	const at = cases.reduce((last, item, index) => (/^SEC-/.test(item.id) ? index + 1 : last), cases.length);
	return cases
		.slice(0, at)
		.concat(
			more.map((item) => Object.assign({ status: 'proposed', fw: BROWSER_FW }, item)),
			cases.slice(at)
		)
		.map((item, index) => Object.assign(item, { n: index + 1 }));
}

function localCase(cases, extras, host) {
	const local = extras && extras.local;
	if (!local) return cases;
	const why = local.placeId
		? 'Google Maps has a Business Profile that ' +
			(local.by === 'website' ? 'links to ' + host : "lists the site's phone") +
			' (' +
			localProfile.mapsLink(local.placeId) +
			'). People tap its website link, phone and hours before they ever open the site. The case would open the profile, follow its website link to a 200 page on ' +
			host +
			", and compare its name, phone, address and hours with the site's footer and LocalBusiness data."
		: 'The site describes a local business, and a Google Maps search for "' +
			local.query +
			'" found no profile that links to ' +
			host +
			' or lists its phone. The case would confirm the business has a claimed profile whose website field is ' +
			host +
			'.';
	const item = {
		id: 'SEO-05',
		layer: 'SEO',
		title: 'The Google Business Profile links to a working page of ' + host + ' and matches the site',
		why,
		status: 'proposed',
		fw: BROWSER_FW,
	};
	const at = cases.reduce((last, one, index) => (/^SEO-/.test(one.id) ? index + 1 : last), cases.length);
	return cases
		.slice(0, at)
		.concat(item, cases.slice(at))
		.map((one, index) => Object.assign(one, { n: index + 1 }));
}

function pagePath(pageUrl) {
	try {
		const parsed = new URL(pageUrl);
		return parsed.pathname + parsed.search;
	} catch (error) {
		return pageUrl;
	}
}

function buildAlerts(html, inspect, path) {
	const alerts = [];
	const headers = (inspect && inspect.headers) || {};
	const body = String(html || '');
	// secret: the url-review-secrets type the alert overlaps, so the findings list names a key once.
	const push = (level, title, detail, secret) => {
		if (alerts.length >= 8) return;
		const row = { id: 'AL-' + String(alerts.length + 1).padStart(2, '0'), level, title, detail };
		if (secret) row.secret = secret;
		alerts.push(row);
	};
	if (/AKIA[0-9A-Z]{16}/.test(body))
		push(
			'Leak',
			'A cloud-key shape is in the public HTML',
			'The page ' +
				path +
				' contains a string shaped like a cloud access key. This report does not copy that string. If it is a real key, rotate it and take it off the page.',
			'aws-access-key'
		);
	if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(body))
		push(
			'Leak',
			'A private-key block is in the public HTML',
			'The page ' +
				path +
				' contains a private-key header. This report does not copy the block. Remove it and rotate anything it protected.',
			'private-key'
		);
	if (/sk_live_[0-9a-zA-Z]{8,}/.test(body))
		push(
			'Leak',
			'A live payment-key shape is in the public HTML',
			'The page ' +
				path +
				' contains a string shaped like a live payment secret. This report does not copy it. Rotate the key and take it off the page.',
			'stripe-secret'
		);
	if (/Traceback \(most recent call last\)|SQLSTATE\[|Fatal error:/.test(body))
		push(
			'Leak',
			'An error trace is in the public HTML',
			'The page ' + path + ' shows an error trace. A trace can name internal paths. This review did not follow it.'
		);
	if (!headers.hsts)
		push(
			'Exposure',
			'HSTS is absent',
			'The first response did not send strict-transport-security. A later visit can still be steered to plain http. This is a missing control. It is not proof that someone broke in.'
		);
	if (!headers.csp)
		push(
			'Exposure',
			'A content security policy is absent',
			'The first response did not send content-security-policy. Script sources are not limited by that header. This is a missing control. It is not proof of an intrusion.'
		);
	const loose = ((inspect && inspect.cookies) || []).filter((cookie) => !cookie.secure || !cookie.httpOnly);
	if (loose.length)
		push(
			'Exposure',
			'A cookie is missing Secure or HttpOnly',
			loose.length +
				' cookies on the first response lack Secure or HttpOnly. A session cookie in that state can be read by script or sent on plain http. This review did not use the cookie.'
		);
	const mixed = inspect && inspect.signals && inspect.signals.mixed;
	if (mixed)
		push(
			'Exposure',
			'The HTML names plain http resources',
			mixed +
				' scripts, images, frames, or stylesheets load over plain http. A browser would warn on some of them. Those URLs were not downloaded here.'
		);
	return alerts;
}

function mentionTone(text) {
	const value = String(text || '').toLowerCase();
	if (/breach|hack|ransomware|stolen|leak|lawsuit|outage|vulnerab|intrusion/.test(value)) return 'Unfavorable';
	if (/award|launch|growth|funding|partnership|opens|named/.test(value)) return 'Favorable';
	return 'Mention';
}

function parseMentions(results, hostname) {
	const mentions = [];
	const seen = new Set();
	(Array.isArray(results) ? results : []).forEach((result) => {
		if (mentions.length >= 4) return;
		const href = String((result && result.url) || '');
		const title = String((result && result.title) || '')
			.replace(/\s+/g, ' ')
			.trim();
		if (!/^https?:\/\//i.test(href) || !title) return;
		let host = '';
		try {
			host = new URL(href).hostname.replace(/^www\./, '');
		} catch (error) {
			host = '';
		}
		if (!host || host === hostname || seen.has(href)) return;
		seen.add(href);
		mentions.push({ title: title.slice(0, 180), href, tone: mentionTone(title) });
	});
	return mentions;
}

function searchText(value) {
	let out = decode(String(value || ''));
	let before;
	do {
		before = out;
		out = out.replace(/<[^<>]*>/g, '');
	} while (out !== before);
	return out.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

function searchResults(rows, pick) {
	return (Array.isArray(rows) ? rows : [])
		.slice(0, 10)
		.map((row) => {
			const [title, url, description] = pick(row || {});
			return {
				title: searchText(title).slice(0, 300),
				url: clean(url, 500),
				description: searchText(description).slice(0, 2000),
			};
		})
		.filter((item) => /^https?:\/\//i.test(item.url));
}

let searchOutboundFetch;
function searchOutbound() {
	if (!searchOutboundFetch) {
		const liveFetch = (...args) => global.fetch(...args);
		searchOutboundFetch =
			captureBundle.outboundFetch(liveFetch, {
				core: { assertPublic, normalizeUrl },
				timeoutMs: 6000,
				direct: true,
			}) || liveFetch;
	}
	return searchOutboundFetch;
}

async function searchJson(url, init) {
	try {
		const res = await searchOutbound()(url, Object.assign({ signal: AbortSignal.timeout(6000) }, init));
		if (!res.ok) return null;
		return await res.json();
	} catch (error) {
		return null;
	}
}

// Free plan: $5 of credit a month, about 1,000 requests (https://api-dashboard.search.brave.com).
async function braveSearch(query, key) {
	const data = await searchJson(
		'https://api.search.brave.com/res/v1/web/search?count=10&q=' + encodeURIComponent(query),
		{
			headers: { accept: 'application/json', 'x-subscription-token': key },
		}
	);
	return data
		? searchResults(data.web && data.web.results, (row) => [
				row.title,
				row.url,
				[row.description].concat(row.extra_snippets || []).join(' '),
			])
		: null;
}

// Free plan: 1,000 credits a month, one per basic search (https://app.tavily.com).
async function tavilySearch(query, key) {
	const data = await searchJson('https://api.tavily.com/search', {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
		body: JSON.stringify({ query, max_results: 10, search_depth: 'basic' }),
	});
	return data ? searchResults(data.results, (row) => [row.title, row.url, row.content]) : null;
}

// Web results as [{ title, url, description }]: Brave Search, then Tavily when Brave has no key, fails or
// finds nothing. null when every search it tried failed (an error, a spent quota or a timeout), so a caller can
// tell "not checked" from "nothing found" (#3156). Without either key the web search is off and answers [].
async function webSearchOrNull(query, keys = process.env) {
	let answered = !keys.BRAVE_SEARCH_KEY && !keys.TAVILY_API_KEY;
	if (keys.BRAVE_SEARCH_KEY) {
		const rows = await braveSearch(query, keys.BRAVE_SEARCH_KEY);
		if (rows && rows.length) return rows;
		if (rows) answered = true;
	}
	if (keys.TAVILY_API_KEY) {
		const rows = await tavilySearch(query, keys.TAVILY_API_KEY);
		if (rows) return rows;
	}
	return answered ? [] : null;
}

async function webSearch(query, keys = process.env) {
	return (await webSearchOrNull(query, keys)) || [];
}

function lookupMentions(hostname) {
	return webSearch('"' + hostname + '"').then((results) => {
		try {
			return parseMentions(results, hostname);
		} catch (error) {
			return [];
		}
	});
}

function withTimeout(promise, ms, fallback) {
	let timer = null;
	return Promise.race([
		promise,
		new Promise((resolve) => {
			timer = setTimeout(() => resolve(fallback), ms);
		}),
	]).finally(() => clearTimeout(timer));
}

async function fetchExtra(url, halt, keepPartial, acceptLanguage, extraHeaders) {
	try {
		const res = await fetchPublic(url, halt, null, keepPartial, acceptLanguage, null, extraHeaders);
		const type = header(res.headers, 'content-type');
		const body = String(res.body || '');
		return {
			status: res.status,
			url: res.url,
			truncated: !!res.truncated || body.length > 600000,
			body: body.slice(0, 600000),
			contentType: type,
			html: /text\/html|application\/xhtml/i.test(type) || /^\s*<(!doctype|html)/i.test(res.body || ''),
		};
	} catch (error) {
		if (error && error.code === 'STOPPED') throw error;
		return { status: 0, error: clean(error.message, 120), body: '' };
	}
}

function sitemapCandidates(urls, startUrl, prefix, limit, already) {
	const skip = new Set(already || []);
	let startPath = '';
	try {
		startPath = pagePath(startUrl);
	} catch (error) {
		startPath = '';
	}
	const out = [];
	(Array.isArray(urls) ? urls : []).forEach((raw) => {
		if (out.length >= limit) return;
		const next = sameHost(startUrl, raw);
		if (!next || skip.has(next) || out.indexOf(next) !== -1) return;
		if (startPath && pagePath(next) === startPath) return;
		if (/\.(pdf|zip|jpe?g|png|gif|webp|svg|mp4|mp3|docx?|xlsx?|xml|gz|css|js)(\?|$)/i.test(next)) return;
		if (prefix && !underSection(next, prefix)) return;
		out.push(next);
	});
	return out;
}

function pagesFound(pages, links, sitemap, startUrl, prefix) {
	const found = new Set();
	const add = (url) => {
		if (!url || (prefix && !underSection(url, prefix))) return;
		if (/\.(pdf|zip|jpe?g|png|gif|webp|svg|mp4|mp3|docx?|xlsx?|xml|gz|css|js)(\?|$)/i.test(url)) return;
		found.add(pagePath(url));
	};
	(pages || []).forEach((page) => {
		add(page.url);
		((page.inspect && page.inspect.links) || []).forEach(add);
	});
	(links || []).forEach(add);
	((sitemap && sitemap.urls) || []).forEach((raw) => add(sameHost(startUrl, raw)));
	(pages || []).forEach((page) => {
		if (page.requested && page.requested !== page.url && found.has(pagePath(page.url)))
			found.delete(pagePath(page.requested));
	});
	return { count: found.size, partial: !!(sitemap && sitemap.partial) };
}

function sitemapLocs(xml) {
	const locs = [];
	const re = /<loc>((?:[^<]|<(?!\/?loc>))*)<\/loc>/gi;
	let match;
	while ((match = re.exec(String(xml || ''))) && locs.length < 5000)
		locs.push(decode(match[1].trim().replace(/<!\[CDATA\[|\]\]>/g, '')));
	return locs;
}

async function readSitemap(origin, robotsText, halt, acceptLanguage) {
	const listed = [];
	let listedTotal = 0;
	String(robotsText || '')
		.split(/\r?\n/)
		.forEach((line) => {
			const match = line.match(/^\s*sitemap\s*:\s*(\S+)/i);
			if (match) listedTotal += 1;
			if (match && listed.length < 5) listed.push(match[1]);
		});
	const host = new URL(origin).hostname;
	const upgraded = listed.map((url) => {
		try {
			const parsed = new URL(url);
			if (parsed.protocol === 'http:' && parsed.hostname === host) parsed.protocol = 'https:';
			return parsed.toString();
		} catch (error) {
			return url;
		}
	});
	// Yoast and WordPress serve /sitemap_index.xml, and Next.js and Astro /sitemap-index.xml, often with nothing at /sitemap.xml.
	const guesses = ['/sitemap.xml']
		.concat(listed.length ? [] : ['/sitemap_index.xml', '/sitemap-index.xml'])
		.map((path) => origin + path);
	const candidates = upgraded
		.concat(guesses)
		.filter((url, index, all) => all.indexOf(url) === index && /^https:\/\//i.test(url));
	let last = { status: 0 };
	const readOne = async (url) => {
		const res = await fetchExtra(url, halt, true, acceptLanguage);
		last = res;
		if (res.status !== 200 || res.html) return null;
		let urls = sitemapLocs(res.body);
		let partial = !!res.truncated;
		if (/<sitemapindex\b/i.test(res.body)) {
			const all = urls.filter((loc) => /^https:\/\//i.test(loc));
			const children = all.slice(0, 3);
			if (all.length > children.length || all.length < urls.length) partial = true;
			urls = [];
			for (let j = 0; j < children.length; j += 1) {
				const child = await fetchExtra(children[j], halt, true, acceptLanguage);
				if (child.status === 200 && !child.html) urls = urls.concat(sitemapLocs(child.body));
				if (child.truncated) partial = true;
				if (urls.length >= 5000) break;
			}
		}
		return urls.length ? { urls, partial } : null;
	};
	// Every sitemap robots.txt lists is read, up to three, so a page can be called missing only when all of them were seen.
	const listedUrls = candidates.filter((url) => upgraded.indexOf(url) !== -1).slice(0, 3);
	let source = '';
	let urls = [];
	let partial = listedTotal > listedUrls.length;
	for (const url of listedUrls) {
		const got = await readOne(url);
		if (!got) {
			partial = true;
			continue;
		}
		if (!source) source = url;
		const seen = new Set(urls);
		urls = urls.concat(got.urls.filter((loc) => !seen.has(loc)));
		if (got.partial) partial = true;
		if (urls.length >= 5000) break;
	}
	for (const fallback of urls.length ? [] : candidates.filter((url) => upgraded.indexOf(url) === -1)) {
		const got = await readOne(fallback);
		if (got) {
			source = fallback;
			urls = got.urls;
			partial = got.partial || listedTotal > 1;
			break;
		}
	}
	if (urls.length >= 5000) partial = true;
	if (urls.length) return { source, status: 200, urls: urls.slice(0, 5000), partial };
	return { source: candidates[0] || '', status: last.status || 0, urls: [] };
}

const PATHS_SHOWN = 300;
const PATHS_DEADLINE_MS = 12000;
const PATHS_KEEP_MS = 6 * 3600 * 1000;
const PATHS_EMPTY_KEEP_MS = 30 * 60 * 1000;
const pathsCache = new Map();

function pathsHost(raw) {
	const host = String(raw || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.split(/[/?#]/)[0]
		.replace(/\.$/, '');
	if (host.length > 253 || !/^([a-z0-9-]+\.)+([a-z]{2,}|xn--[a-z0-9-]+)$/.test(host)) return '';
	if (net.isIP(host) || hostBlocked(host)) return '';
	return host;
}

// A path with a part that is not a word of three letters, like /1a or /3m/x9, a code no reader would pick.
function codePath(path) {
	return String(path || '')
		.split('/')
		.filter(Boolean)
		.some((part) => !/\p{L}{3}/u.test(part));
}

// Same-site page paths from sitemap URLs: readable ones before codes, then the shallowest and shortest first.
function sitemapPaths(urls, host, limit) {
	const bare = (name) =>
		String(name || '')
			.toLowerCase()
			.replace(/^www\./, '');
	const seen = new Set();
	(Array.isArray(urls) ? urls : []).forEach((raw) => {
		let parsed;
		try {
			parsed = new URL(raw);
		} catch (error) {
			return;
		}
		if (!/^https?:$/.test(parsed.protocol) || bare(parsed.hostname) !== bare(host)) return;
		let path = parsed.pathname;
		try {
			path = decodeURI(path);
		} catch (error) {
			/* keep it encoded */
		}
		if (
			path === '/' ||
			path.length > 200 ||
			/\.(pdf|zip|jpe?g|png|gif|webp|svg|mp4|mp3|docx?|xlsx?|xml|gz|css|js|json|txt)$/i.test(path)
		)
			return;
		seen.add(path);
	});
	const depth = (path) => path.replace(/\/$/, '').split('/').length;
	return Array.from(seen)
		.sort(
			(a, b) => codePath(a) - codePath(b) || depth(a) - depth(b) || a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
		)
		.slice(0, limit || PATHS_SHOWN);
}

async function readPaths(host) {
	const origin = 'https://' + host;
	const stopAt = Date.now() + PATHS_DEADLINE_MS;
	const halt = () => Date.now() > stopAt;
	try {
		const robots = await fetchExtra(origin + '/robots.txt', halt, true);
		const robotsText = robots.status === 200 && !robots.html ? robots.body : '';
		const map = await readSitemap(origin, robotsText, halt);
		return { host, source: map.urls.length ? map.source : '', paths: sitemapPaths(map.urls, host) };
	} catch (error) {
		if (error && error.code === 'STOPPED') return { host, source: '', paths: [] };
		throw error;
	}
}

// Page paths a site lists in its sitemap, for the URL Review box. Cached per host, so typing never reaches the site.
async function sitePaths(raw) {
	const host = pathsHost(raw);
	if (!host) {
		const error = new Error('Enter a public host name, like example.com.');
		error.code = 'BAD_HOST';
		throw error;
	}
	const now = Date.now();
	const kept = pathsCache.get(host);
	if (kept && kept.until > now) return kept.result;
	const result = readPaths(host);
	pathsCache.set(host, { until: now + PATHS_KEEP_MS, result });
	if (pathsCache.size > 500) pathsCache.delete(pathsCache.keys().next().value);
	result.then(
		(value) => {
			if (!value.paths.length) pathsCache.set(host, { until: Date.now() + PATHS_EMPTY_KEEP_MS, result });
		},
		() => pathsCache.delete(host)
	);
	return result;
}

async function dnsFacts(hostname) {
	const domain = registryDomain(hostname);
	// Only "no such data" means the record is absent; a timeout or server failure leaves it unread (null).
	const settle = (promise, slow = null) =>
		withTimeout(
			promise.catch((err) =>
				/^(ENODATA|ENOTFOUND)$/.test(err && err.code) ? [] : err && err.code === 'ETIMEOUT' ? slow : null
			),
			5000,
			slow
		);
	const read = (name, slow) =>
		settle(
			dns.resolveTxt(name).then((rows) => rows.map((parts) => parts.join(''))),
			slow
		);
	// A large TXT set falls back to TCP, which can pass the limit on a cold resolver cache, so a slow read is asked once more.
	const SLOW = Symbol('slow');
	const txt = (name) => read(name, SLOW).then((rows) => (rows === SLOW ? read(name) : rows));
	const [soa, root, dmarc, mx, caa, mtaSts, tlsRpt, bimi] = await Promise.all([
		withTimeout(
			dns.resolveSoa(domain).catch(() => null),
			5000,
			null
		),
		txt(domain),
		txt('_dmarc.' + domain),
		settle(dns.resolveMx(domain)),
		settle(dns.resolveCaa(domain)),
		txt('_mta-sts.' + domain),
		txt('_smtp._tls.' + domain),
		txt('default._bimi.' + domain),
	]);
	const unread = [
		['spf', root],
		['dmarc', dmarc],
		['mx', mx],
		['caa', caa],
		['mta-sts', mtaSts],
		['tlsrpt', tlsRpt],
		['bimi', bimi],
	]
		.filter(([, rows]) => !rows)
		.map(([name]) => name);
	const nullMx = isNullMx(mx);
	return {
		domain,
		spf: clean((root || []).find((row) => /^v=spf1/i.test(row)) || '', 300),
		dmarc: clean((dmarc || []).find((row) => /^v=DMARC1/i.test(row)) || '', 300),
		mx: nullMx ? [] : (mx || []).slice(0, 5).map((row) => clean(row.exchange, 120)),
		nullMx,
		caa: (caa || []).slice(0, 5).map((row) => clean(row.issue || row.issuewild || row.iodef || '', 120)),
		mtaSts: clean((mtaSts || []).find((row) => /^v=STSv1/i.test(row)) || '', 200),
		tlsRpt: clean((tlsRpt || []).find((row) => /^v=TLSRPTv1/i.test(row)) || '', 300),
		bimi: clean((bimi || []).find((row) => /^v=BIMI1/i.test(row)) || '', 300),
		// RFC 1035: the SOA RNAME is a mailbox with its first unescaped dot standing for the @.
		soaEmail:
			soa && soa.hostmaster
				? mailOf(
						String(soa.hostmaster)
							.replace(/^((?:[^.\\]|\\.)*)\./, '$1@')
							.replace(/\\\./g, '.')
					)
				: '',
		unread,
	};
}

// RFC 8461: the policy lives at a fixed https address and must not be reached through a redirect.
async function mtaStsPolicy(domain, halt) {
	const url = 'https://mta-sts.' + domain + '/.well-known/mta-sts.txt';
	const res = await fetchExtra(url, halt);
	if (res.error || res.status !== 200)
		return { url, status: res.status || 0, error: res.error || 'status ' + (res.status || 'none') };
	if (res.url && res.url !== url) return { url, status: res.status, error: 'it redirected to ' + clean(res.url, 160) };
	const field = (name) =>
		((res.body.match(new RegExp('^\\s*' + name + '\\s*:\\s*(\\S+)', 'im')) || [])[1] || '').toLowerCase();
	const mode = field('mode');
	if (field('version') !== 'stsv1' || !/^(enforce|testing|none)$/.test(mode))
		return { url, status: res.status, error: 'it has no valid version and mode lines' };
	return { url, status: res.status, mode, maxAge: Number(field('max_age')) || 0 };
}

const RDAP_BOOTSTRAP = 'https://data.iana.org/rdap/dns.json';
const RDAP_TTL_MS = 24 * 3600 * 1000;
let rdapServers = null;

// IANA's bootstrap file names the RDAP server for each TLD. Null means it could not be read; "" means the TLD has none.
async function rdapBase(tld, halt) {
	if (!rdapServers || Date.now() - rdapServers.at > RDAP_TTL_MS) {
		const res = await fetchExtra(RDAP_BOOTSTRAP, halt);
		const map = {};
		try {
			(JSON.parse(res.body).services || []).forEach(([tlds, urls]) => {
				const base = (urls || []).find((url) => /^https:\/\//.test(url));
				if (base)
					(tlds || []).forEach((name) => {
						map[String(name).toLowerCase()] = base.replace(/\/?$/, '/');
					});
			});
		} catch (error) {
			/* an unreadable file is not cached */
		}
		if (!Object.keys(map).length) return null;
		rdapServers = { at: Date.now(), map };
	}
	return rdapServers.map[tld] || '';
}

function readRdap(data, domain) {
	const events = Array.isArray(data && data.events) ? data.events : [];
	const expiry = events.find((event) => /^expiration$/i.test(event.eventAction || ''));
	const at = expiry && Date.parse(expiry.eventDate);
	const registration = events.find((event) => /^registration$/i.test(event.eventAction || ''));
	const born = registration && Date.parse(registration.eventDate);
	const status = (Array.isArray(data && data.status) ? data.status : []).map((item) => clean(item, 60)).slice(0, 12);
	const registrarEntity = (Array.isArray(data && data.entities) ? data.entities : []).find((entity) =>
		(entity.roles || []).includes('registrar')
	);
	const vcard = (registrarEntity && Array.isArray(registrarEntity.vcardArray) && registrarEntity.vcardArray[1]) || [];
	const fn = vcard.find((row) => Array.isArray(row) && row[0] === 'fn');
	// Registrant, admin and tech emails, when the registry does not redact them or hide them behind a proxy.
	const contacts = [];
	const walk = (entities) =>
		(Array.isArray(entities) ? entities : []).forEach((entity) => {
			const roles = (entity && entity.roles) || [];
			const card = (entity && Array.isArray(entity.vcardArray) && entity.vcardArray[1]) || [];
			const role = ['registrant', 'administrative', 'technical'].find((name) => roles.includes(name));
			if (role) {
				card
					.filter((row) => Array.isArray(row) && row[0] === 'email')
					.forEach((row) => {
						const email = mailOf(row[3]);
						if (
							email &&
							!/redact|privacy|private|proxy|whois|protect|anonym|withheld|disclos|gdpr/i.test(email) &&
							contacts.length < 4 &&
							!contacts.some((item) => item.email === email)
						)
							contacts.push({ role, email });
					});
			}
			walk(entity && entity.entities);
		});
	walk(data && data.entities);
	return {
		domain,
		read: true,
		contacts,
		expires: at && !isNaN(at) ? new Date(at).toISOString().slice(0, 10) : '',
		registered: born && !isNaN(born) ? new Date(born).toISOString().slice(0, 10) : '',
		daysLeft: at && !isNaN(at) ? Math.floor((at - Date.now()) / 86400000) : null,
		registrar: clean((fn && fn[3]) || '', 120),
		status,
		locked: status.length
			? status.some((item) => /transfer ?prohibited/i.test(item.replace(/([a-z])([A-Z])/g, '$1 $2')))
			: null,
	};
}

async function domainFacts(hostname, halt) {
	const domain = registryDomain(hostname);
	const tld = domain.split('.').pop();
	const base = await rdapBase(tld, halt);
	if (base === null) return { domain, read: false, reason: 'the IANA list of RDAP servers could not be read' };
	if (!base) return { domain, read: false, reason: '.' + tld + ' has no RDAP service' };
	const res = await fetchExtra(base + 'domain/' + encodeURIComponent(domain), halt);
	if (res.status !== 200)
		return {
			domain,
			read: false,
			reason: "the registry's RDAP server answered " + (res.status || res.error || 'nothing'),
		};
	try {
		return readRdap(JSON.parse(res.body), domain);
	} catch (error) {
		return { domain, read: false, reason: "the registry's RDAP answer was not JSON" };
	}
}

// Web Risk is Google's commercial API over the Safe Browsing lists; the Safe Browsing API itself is licensed for non-commercial use only.
async function webRisk(url, key) {
	if (!key) return null;
	const api =
		'https://webrisk.googleapis.com/v1/uris:search?threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&threatTypes=UNWANTED_SOFTWARE&uri=' +
		encodeURIComponent(url) +
		'&key=' +
		encodeURIComponent(key);
	// Retries 429/5xx with Retry-After and backoff, and pauses after repeated failures (#3838); a paused breaker answers like a failed call.
	let res;
	try {
		res = await resilience.resilientFetch(
			api,
			{},
			{
				retries: 2,
				baseMs: 300,
				maxMs: 2000,
				maxRetryAfterMs: 3000,
				timeoutMs: 10000,
				breaker: resilience.breakers.webrisk,
			}
		);
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		throw error;
	}
	if (!res.ok) return { ok: false, error: 'status ' + res.status };
	const data = await res.json();
	return {
		ok: true,
		url: clean(url, 300),
		threats: ((data && data.threat && data.threat.threatTypes) || []).map((item) => clean(item, 40)),
	};
}

// Follows plain-http hops (http://a → http://www.a → https://www.a) until one leaves for https.
async function plainHttp(hostname, halt) {
	const statuses = [];
	let current = new URL('http://' + hostname + '/');
	try {
		for (let hop = 0; hop < 5; hop += 1) {
			const pinned = await assertPublic(current.hostname);
			const res = await requestOnce(current, pinned, halt);
			const raw = header(res.headers, 'location');
			statuses.push(res.status);
			if (![301, 302, 303, 307, 308].includes(res.status) || !raw)
				return { status: statuses[0], statuses, location: clean(raw, 300) };
			const next = new URL(raw, current);
			if (next.protocol !== 'http:' || (next.port && next.port !== '80'))
				return { status: statuses[0], statuses, location: clean(next.toString(), 300) };
			current = next;
		}
		return { status: statuses[0], statuses, location: clean(current.toString(), 300) };
	} catch (error) {
		if (error && error.code === 'STOPPED') throw error;
		if (statuses.length) return { status: statuses[0], statuses, location: clean(current.toString(), 300) };
		return { error: clean(error.message, 120) };
	}
}

// The failure diagnosis re-reads a start page the way the review does and keeps every hop, the size and any bot check.
// Tells a host that accepts no connection (down, or dropping the review's address) from one that accepts and then never answers.
function tcpOpen(address, port, ms) {
	const started = Date.now();
	return new Promise((resolve) => {
		const socket = net.connect({ host: address, port: port || 443 });
		const done = (row) => {
			socket.destroy();
			resolve(Object.assign(row, { ms: Date.now() - started }));
		};
		socket.setTimeout(ms || 5000, () =>
			done({ open: false, error: 'no answer in ' + Math.round((ms || 5000) / 1000) + ' s' })
		);
		socket.once('connect', () => done({ open: true }));
		socket.once('error', (error) =>
			done({ open: false, error: clean(error.code || error.message || 'connection failed', 40) })
		);
	});
}

const ICON_MAX_BYTES = 64 * 1024;
const ICON_TYPES = /^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|gif|webp)$/;

function iconType(type, body) {
	if (ICON_TYPES.test(type)) return type;
	if (body.length > 4 && body[0] === 0 && body[1] === 0 && body[2] === 1 && body[3] === 0) return 'image/x-icon';
	if (body.length > 8 && body.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
		return 'image/png';
	return '';
}

function readIcon(target, pinned) {
	return new Promise((resolve, reject) => {
		const req = https.request(
			{
				hostname: target.hostname,
				port: 443,
				path: target.pathname + target.search,
				method: 'GET',
				timeout: 5000,
				headers: { 'user-agent': USER_AGENT, accept: 'image/*', connection: 'close' },
				lookup: pinnedLookup(pinned),
			},
			(res) => {
				const chunks = [];
				let size = 0;
				res.on('data', (chunk) => {
					size += chunk.length;
					if (size > ICON_MAX_BYTES) req.destroy(new Error('The icon is too large.'));
					else chunks.push(chunk);
				});
				res.on('end', () =>
					resolve({
						status: res.statusCode,
						type: String(res.headers['content-type'] || '')
							.split(';')[0]
							.trim()
							.toLowerCase(),
						location: res.headers.location || '',
						encoded: !!res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity',
						body: Buffer.concat(chunks),
					})
				);
				res.on('error', reject);
			}
		);
		const deadline = setTimeout(() => req.destroy(new Error('The icon took too long.')), 6000);
		req.on('close', () => clearTimeout(deadline));
		req.on('timeout', () => req.destroy(new Error('The icon took too long.')));
		req.on('error', reject);
		req.end();
	});
}

// A site's icon as a data URL, for the comparison PDF, which is printed with every outside request blocked.
// Read from a public https address only; "" when it cannot be read as a small image.
async function iconData(raw) {
	try {
		let current = normalizeUrl(raw);
		for (let hop = 0; hop <= 3; hop += 1) {
			const res = await readIcon(current, await assertPublic(current.hostname));
			if ([301, 302, 303, 307, 308].includes(res.status) && res.location) {
				current = normalizeUrl(new URL(res.location, current).toString());
				continue;
			}
			const type = res.status === 200 && !res.encoded && res.body.length ? iconType(res.type, res.body) : '';
			return type ? 'data:' + type + ';base64,' + res.body.toString('base64') : '';
		}
	} catch (error) {
		return '';
	}
	return '';
}

const SHARE_IMAGE_LIMIT = 300 * 1024;

function probeShareImageOnce(target, pinned, method, halt) {
	return new Promise((resolve, reject) => {
		if (halt && halt()) {
			reject(stoppedError());
			return;
		}
		const lib = target.protocol === 'https:' ? https : http;
		const req = lib.request(
			{
				protocol: target.protocol,
				hostname: target.hostname,
				port: Number(target.port) || (target.protocol === 'https:' ? 443 : 80),
				path: target.pathname + target.search,
				method,
				timeout: 5000,
				headers: { 'user-agent': USER_AGENT, accept: 'image/*,*/*;q=0.8', connection: 'close' },
				lookup: pinnedLookup(pinned),
			},
			(res) => {
				const lengthHeader = Number(res.headers['content-length'] || 0);
				let seen = 0;
				let over = lengthHeader > SHARE_IMAGE_LIMIT;
				if (method === 'HEAD') {
					if (typeof res.resume === 'function') res.resume();
					res.on('end', () =>
						resolve({
							status: res.statusCode,
							contentType: String(res.headers['content-type'] || '')
								.split(';')[0]
								.trim()
								.toLowerCase(),
							location: res.headers.location || '',
							bytes: Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : 0,
							overLimit: over,
						})
					);
					res.on('error', reject);
					return;
				}
				res.on('data', (chunk) => {
					seen += chunk.length;
					if (seen > SHARE_IMAGE_LIMIT) {
						over = true;
						req.destroy();
						resolve({
							status: res.statusCode,
							contentType: String(res.headers['content-type'] || '')
								.split(';')[0]
								.trim()
								.toLowerCase(),
							location: res.headers.location || '',
							bytes: Number.isFinite(lengthHeader) && lengthHeader > seen ? lengthHeader : seen,
							overLimit: true,
						});
					}
				});
				res.on('end', () =>
					resolve({
						status: res.statusCode,
						contentType: String(res.headers['content-type'] || '')
							.split(';')[0]
							.trim()
							.toLowerCase(),
						location: res.headers.location || '',
						bytes: seen || (Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : 0),
						overLimit: over,
					})
				);
				res.on('error', reject);
			}
		);
		const deadline = setTimeout(() => req.destroy(new Error('The share image took too long.')), 5500);
		req.on('close', () => clearTimeout(deadline));
		req.on('timeout', () => req.destroy(new Error('The share image took too long.')));
		req.on('error', reject);
		req.end();
	});
}

async function checkShareImage(raw, halt) {
	try {
		let current = normalizeUrl(raw);
		for (let hop = 0; hop <= 3; hop += 1) {
			const pinned = await assertPublic(current.hostname);
			let res = await probeShareImageOnce(current, pinned, 'HEAD', halt);
			if (res.status === 405 || res.status === 501) res = await probeShareImageOnce(current, pinned, 'GET', halt);
			if ([301, 302, 303, 307, 308].includes(res.status) && res.location) {
				current = normalizeUrl(new URL(res.location, current).toString());
				continue;
			}
			return {
				url: clean(current.toString(), 400),
				status: res.status || 0,
				contentType: res.contentType || '',
				bytes: res.bytes || 0,
				overLimit: !!res.overLimit,
			};
		}
	} catch (error) {
		if (error && error.code === 'STOPPED') throw error;
		return null;
	}
	return null;
}

// The same address the plain read was pinned to; `open` is null when the host could not be checked at all.
async function tcpCheck(raw, ms) {
	try {
		const target = normalizeUrl(raw);
		const address = await assertPublic(target.hostname);
		return Object.assign({ address }, await tcpOpen(address, Number(target.port) || 443, ms));
	} catch (error) {
		return { open: null, error: clean((error && error.message) || 'not checked', 80), ms: 0 };
	}
}

function probeRead(raw, options) {
	return (options || {}).readAs === 'chrome' ? READ_AS.run('chrome', () => probeReadAs(raw)) : probeReadAs(raw);
}

async function probeReadAs(raw) {
	const started = Date.now();
	const hops = [];
	const took = () => Date.now() - started;
	const upgrades = [];
	const jar = [];
	let upgraded = '';
	let current;
	try {
		current = normalizeUrl(raw);
		for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
			const pinned = await assertPublic(current.hostname);
			let res;
			try {
				res = await requestOnce(current, pinned, null, true, '', '', cookieHeader(jar, current));
			} catch (error) {
				if (upgraded && !upgradeSlow(error)) return { hops, httpRedirect: clean(upgraded, 300), ms: took() };
				throw error;
			}
			const location = header(res.headers, 'location');
			hops.push({ url: clean(current.toString(), 300), status: res.status, location: clean(location, 300) });
			if (upgraded && res.status >= 400 && !upgradeRefused(res, current.toString()))
				return { hops, httpRedirect: clean(upgraded, 300), ms: took() };
			if ([301, 302, 303, 307, 308].includes(res.status) && location) {
				rememberCookies(jar, current, res.headers['set-cookie']);
				const next = new URL(location, current);
				upgraded = '';
				if (next.protocol === 'http:') {
					const step = await httpsAfter(next, upgrades, null, '', '');
					if (!step) return { hops, httpRedirect: clean(next.href, 300), ms: took() };
					upgraded = step.upgraded;
					current = normalizeUrl(step.url.toString());
					continue;
				}
				current = normalizeUrl(next.toString());
				continue;
			}
			const type = header(res.headers, 'content-type');
			return {
				hops,
				url: current.toString(),
				status: res.status,
				contentType: clean(type, 120),
				server: clean(header(res.headers, 'server'), 80),
				bytes: Buffer.byteLength(res.body || ''),
				truncated: !!res.truncated,
				html: /text\/html|application\/xhtml\+xml/i.test(type) || /<html[\s>]/i.test(res.body || ''),
				challenge: challengeOf(current.toString(), res.headers, res.body),
				ms: took(),
			};
		}
		return { hops, error: 'The page redirected too many times.', ms: took() };
	} catch (error) {
		return {
			hops,
			error: clean((error && error.message) || 'The request failed.', 160),
			code: clean((error && error.code) || '', 40),
			ms: took(),
		};
	}
}

function answered(name, res) {
	if (!res) return name + ' was not checked.';
	if (res.error) return name + ' could not be checked (' + res.error + ').';
	return name + ' answered ' + res.status + (res.html ? ' with an HTML page' : '') + '.';
}

const CONTACT_PATH =
	/(contact|contacto|contato|contatti|kontakt|about|acerca|nosotros|quienes-somos|quem-somos|sobre|ueber-uns|uber-uns|a-propos|qui-sommes|chi-siamo|impressum|imprint|mentions-legales|aviso-legal|note-legali|legal-notice)/i;

// The addresses a site publishes for reaching it, for the owner notice (url-review-owner-notice.js).
// found: [{ email, source, url }]; profiles: linked GitHub accounts and paths: the site's own contact,
// legal and privacy links the crawl did not read, both looked at later by url-review-owner-contacts.js.
const OWNER_LINK_PATH =
	/(contact|contacto|contato|contatti|kontakt|about|acerca|nosotros|quienes-somos|quem-somos|sobre|a-propos|chi-siamo|impressum|imprint|mentions-legales|aviso-legal|note-legali|legal|privac|privad|habeas|datos-personales|tratamiento-de-datos|pqr|atencion|servicio-al-cliente|politica|policy|terminos|terms|gobierno-corporativo)/i;
function ownerContacts(pages, extras) {
	const more = extras || {};
	const found = [];
	const profiles = [];
	const paths = [];
	const add = (email, source, url) => {
		if (email && found.length < 40 && !found.some((row) => row.email === email && row.source === source))
			found.push({ email, source, url: url || '' });
	};
	let origin = '';
	try {
		origin = new URL(((pages || [])[0] || {}).url).origin;
	} catch (error) {
		origin = '';
	}
	const sec = more.securityTxt;
	if (sec && sec.status === 200 && !sec.html) {
		String(sec.body || '')
			.split(/\r?\n/)
			.forEach((line) => {
				const match = line.match(/^\s*Contact:\s*(mailto:\S+)/i);
				if (match) add(mailOf(match[1]), 'security.txt', origin + '/.well-known/security.txt');
			});
	}
	const read = new Set(
		(pages || []).map((page) => {
			try {
				return new URL(page.url).pathname.replace(/\/$/, '');
			} catch (error) {
				return '';
			}
		})
	);
	(pages || []).forEach((page) => {
		const seen = page.inspect || {};
		let path = '';
		try {
			path = new URL(page.url).pathname;
		} catch (error) {
			path = '';
		}
		(seen.links || []).forEach((href) => {
			let link = null;
			try {
				link = new URL(href, page.url);
			} catch (error) {
				return;
			}
			const linkPath = link.pathname.replace(/\/$/, '');
			if (
				link.origin === origin &&
				OWNER_LINK_PATH.test(linkPath) &&
				!/formulario|form\b|login|signin|cart|checkout/i.test(linkPath) &&
				!read.has(linkPath) &&
				paths.length < 6 &&
				paths.indexOf(linkPath) === -1
			)
				paths.push(linkPath);
		});
		const contactPage = CONTACT_PATH.test(path);
		((seen.schema && seen.schema.emails) || []).forEach((email) => add(email, 'schema', page.url));
		(seen.mailtos || []).forEach((email) => add(email, contactPage ? 'contact-page' : 'page', page.url));
		(seen.textEmails || []).forEach((email) => add(email, 'page-text', page.url));
		const links = (seen.socialLinks || []).concat(
			...((seen.schema && seen.schema.items) || []).map((item) => item.sameAs || [])
		);
		links.forEach((href) => {
			const match = String(href).match(/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/?$/);
			if (match && profiles.length < 3 && profiles.indexOf(match[1].toLowerCase()) === -1)
				profiles.push(match[1].toLowerCase());
		});
	});
	[
		['llms', more.llms, '/llms.txt'],
		['llms', more.llmsFull, '/llms-full.txt'],
	].forEach(([source, file, path]) => {
		if (file && file.status === 200 && !file.html)
			emailsInText(file.body, 5).forEach((email) => add(email, source, origin + path));
	});
	((more.domain && more.domain.contacts) || []).forEach((row) => add(row.email, 'rdap', ''));
	const dmarc = (more.dns && more.dns.dmarc) || '';
	(dmarc.match(/mailto:[^,;\s!]+/gi) || []).forEach((raw) => add(mailOf(raw), 'dmarc', ''));
	if (more.dns && more.dns.soaEmail) add(more.dns.soaEmail, 'soa', '');
	return { found, profiles, paths };
}

async function gatherExtras(first, robotsText, robotsGroups, halt, note, lookups) {
	const say = typeof note === 'function' ? note : () => {};
	const checkRisk = lookups && typeof lookups.webrisk === 'function' ? lookups.webrisk : null;
	const findPlaces = lookups && typeof lookups.places === 'function' ? lookups.places : null;
	const checkLists = lookups && typeof lookups.threatLists === 'function' ? lookups.threatLists : threatLists.check;
	const done = (promise, line) =>
		promise.then((value) => {
			say(line(value));
			return value;
		});
	const origin = new URL(first.url);
	const allowed = (path) => !robotsGroups.length || robotsAllows(path, robotsGroups);
	const utmUrl = new URL(first.url);
	utmUrl.searchParams.set('utm_source', 'qa-lab-review');
	utmUrl.searchParams.set('utm_medium', 'audit');
	utmUrl.searchParams.set('utm_campaign', 'redirect-check');
	const missingPath = '/qa-lab-review-' + crypto.randomBytes(4).toString('hex') + '-not-found';
	let validTo = first.cert && first.cert.validTo;
	const missingIntermediate = (first.cert && first.cert.missingIntermediate) || '';
	const tls =
		validTo && !isNaN(Date.parse(validTo))
			? Object.assign(
					{
						validTo: new Date(Date.parse(validTo)).toISOString().slice(0, 10),
						daysLeft: Math.floor((Date.parse(validTo) - Date.now()) / 86400000),
						issuer: first.cert.issuer || '',
					},
					missingIntermediate ? { missingIntermediate } : {}
				)
			: missingIntermediate
				? { missingIntermediate }
				: null;
	const acceptLanguage = (lookups && lookups.acceptLanguage) || '';
	const sitemapJob =
		lookups && lookups.sitemap
			? lookups.sitemap
			: readSitemap(origin.origin, robotsText, halt, acceptLanguage).catch(() => ({ status: 0, urls: [] }));
	say(
		'In the background: the sitemap, /llms.txt, /llms-full.txt, /.well-known/ai-catalog.json, the start page with Accept: text/markdown, /.well-known/security.txt, the start page with UTM tags, a made-up path that should answer 404, plain http, the DNS records and the RDAP registration for ' +
			registryDomain(origin.hostname) +
			(checkRisk ? ", and Google's Safe Browsing lists" : '') +
			'.'
	);
	say(
		tls && tls.validTo
			? 'The TLS certificate from ' +
					(tls.issuer || 'an unnamed issuer') +
					' is valid until ' +
					tls.validTo +
					' (' +
					tls.daysLeft +
					' days left).'
			: 'The TLS certificate did not give an expiry date.'
	);
	const reach = (url) => {
		const target = new URL(url);
		if (target.hostname === origin.hostname && !allowed(pagePath(target.toString())))
			return Promise.reject(new Error('robots.txt disallows that address'));
		return fetchPublic(target.toString(), halt, null, false, acceptLanguage);
	};
	const localJob =
		findPlaces && lookups.inspect
			? withTimeout(
					localProfile.lookup(lookups.inspect, origin.hostname, { places: findPlaces, reach }),
					25000,
					null
				).catch(() => null)
			: Promise.resolve(null);
	const lookalikeJob =
		lookups && typeof lookups.doh === 'function'
			? withTimeout(
					lookalikes.find(origin.hostname, {
						doh: lookups.doh,
						halt,
						home: first.body,
						webrisk: checkRisk,
						rdap: (domain) => domainFacts(domain, halt),
						fetchPage: (address) => fetchExtra(address, halt),
						fetchHttp: (domain) => plainHttp(domain, halt),
					}),
					lookalikes.LIMITS.budgetMs + 10000,
					null
				).catch(() => null)
			: Promise.resolve(undefined);
	const subdomainJob =
		lookups && typeof lookups.doh === 'function'
			? withTimeout(
					subdomains.find(origin.hostname, {
						doh: lookups.doh,
						halt,
						certspotterKey: process.env.CERTSPOTTER_KEY || '',
						fetchPage: (address) => fetchExtra(address, halt),
					}),
					subdomains.LIMITS.budgetMs + 10000,
					null
				).catch(() => null)
			: Promise.resolve(undefined);
	const shareImageUrl =
		lookups && lookups.inspect && lookups.inspect.social && /^https:\/\//i.test(lookups.inspect.social.ogImage || '')
			? lookups.inspect.social.ogImage
			: '';
	const geoHost = registryDomain(origin.hostname);
	const geoCitationJob = withTimeout(
		geoCitation.geoCitationExtra({
			url: first.url,
			inspect: lookups && lookups.inspect,
			softPreview: lookups && lookups.softPreview,
			passive: lookups && lookups.passive,
			env: (lookups && lookups.env) || process.env,
			halt,
			fetch: (lookups && lookups.fetch) || ((url) => fetchPublic(url, halt, null, false, acceptLanguage)),
			generate: lookups && lookups.generate,
			geminiReady: lookups && lookups.geminiReady,
		}),
		55000,
		geoCitation.trimGeoCitationPayload({ ok: false, error: 'timeout', citations: [] }, geoHost, '', undefined)
	).catch(() =>
		geoCitation.trimGeoCitationPayload({ ok: false, error: 'job failed', citations: [] }, geoHost, '', undefined)
	);
	// Live handshakes and DoH only where the caller wired live DNS (lookups.doh), as the lookalike check does.
	const tlsGradeJob =
		lookups && typeof lookups.doh === 'function'
			? withTimeout(
					tlsGrade.readTlsGrade(origin.hostname, { zone: registryDomain(origin.hostname), halt }),
					15000,
					null
				).catch(() => null)
			: Promise.resolve(null);
	const catalogPath = '/.well-known/ai-catalog.json';
	const homePath = pagePath(first.url);
	const [
		sitemap,
		llms,
		llmsFull,
		aiCatalog,
		agentMarkdown,
		securityTxt,
		utm,
		soft404,
		httpRedirect,
		dnsInfo,
		domainInfo,
		safeBrowsing,
		local,
		lists,
		shareImage,
		geoCitationBundle,
	] = await Promise.all([
		done(sitemapJob, (map) =>
			map.urls && map.urls.length
				? 'The sitemap at ' +
					pagePath(map.source) +
					' listed ' +
					map.urls.length +
					' URLs' +
					(map.partial ? ', fetched in part' : '') +
					'.'
				: 'No sitemap with URLs was found (status ' + (map.status || 'none') + ').'
		),
		done(fetchExtra(origin.origin + '/llms.txt', halt, false, acceptLanguage), (res) => answered('/llms.txt', res)),
		done(fetchExtra(origin.origin + '/llms-full.txt', halt, false, acceptLanguage), (res) =>
			answered('/llms-full.txt', res)
		),
		allowed(catalogPath)
			? done(fetchExtra(origin.origin + catalogPath, halt, false, acceptLanguage), (res) => answered(catalogPath, res))
			: Promise.resolve(null).then(() => {
					say('The ai-catalog check was skipped: robots.txt disallows ' + catalogPath + '.');
					return null;
				}),
		allowed(homePath)
			? done(
					fetchExtra(first.url, halt, false, acceptLanguage, { accept: 'text/markdown' }),
					(res) =>
						'The start page with Accept: text/markdown answered ' +
						(res.status || 'nothing') +
						(res.contentType ? ' as ' + clean(res.contentType, 80) : '') +
						'.'
				)
			: Promise.resolve(null).then(() => {
					say('The agent markdown check was skipped: robots.txt disallows the start page.');
					return null;
				}),
		done(fetchExtra(origin.origin + '/.well-known/security.txt', halt, false, acceptLanguage), (res) =>
			answered('/.well-known/security.txt', res)
		),
		allowed(pagePath(utmUrl.toString()))
			? done(
					fetchPublic(utmUrl.toString(), halt, null, false, acceptLanguage)
						.then((res) => ({
							status: res.status,
							finalUrl: res.url,
							kept: new URL(res.url).searchParams.get('utm_source') === 'qa-lab-review',
						}))
						.catch(() => null),
					(res) =>
						res
							? 'The start page with UTM tags answered ' +
								res.status +
								' and ' +
								(res.kept ? 'kept' : 'dropped') +
								' the tags.'
							: 'The start page with UTM tags could not be checked.'
				)
			: Promise.resolve(null).then(() => {
					say('The UTM check was skipped: robots.txt disallows that address.');
					return null;
				}),
		allowed(missingPath)
			? done(
					fetchExtra(origin.origin + missingPath, halt, false, acceptLanguage).then((res) => ({
						status: res.status,
						title: res.html ? clean(textOf(res.body, 'title'), 120) : '',
					})),
					(res) =>
						'The made-up path answered ' +
						(res.status || 'nothing') +
						(res.status === 404 ? ', as it should.' : '. A missing page should answer 404.')
				)
			: Promise.resolve(null).then(() => {
					say('The 404 check was skipped: robots.txt disallows that address.');
					return null;
				}),
		done(plainHttp(origin.hostname, halt), (res) =>
			res.error
				? 'Plain http could not be checked (' + res.error + ').'
				: 'Plain http answered ' + res.statuses.join(' → ') + (res.location ? ', ending at ' + res.location : '') + '.'
		),
		done(
			dnsFacts(origin.hostname)
				.then(async (facts) => {
					const auth =
						facts.spf || facts.dmarc
							? withTimeout(mailAuth.readMailAuth(facts.domain, halt), 10000, null).catch(() => null)
							: null;
					const dkim = facts.mx.length
						? withTimeout(mailAuth.readDkim(facts.domain, { mx: facts.mx, spf: facts.spf }, halt), 9000, null).catch(
								() => null
							)
						: null;
					const listed = blocklists.check(facts, origin.hostname);
					if (facts.mtaSts)
						facts.mtaStsPolicy = await withTimeout(mtaStsPolicy(facts.domain, halt), 8000, {
							error: 'no answer in time',
						});
					if (auth) facts.mailAuth = await auth;
					if (dkim) facts.dkim = await dkim;
					facts.blocklists = await listed;
					say(blocklists.note(facts.blocklists));
					return facts;
				})
				.catch(() => null),
			(facts) =>
				facts
					? 'DNS for ' +
						facts.domain +
						': SPF ' +
						(facts.spf ? 'found' : 'missing') +
						(facts.mailAuth && facts.mailAuth.lookups != null
							? ' (' + facts.mailAuth.lookups + ' DNS lookups' + (facts.mailAuth.complete ? '' : ' or more') + ')'
							: '') +
						', DMARC ' +
						(facts.dmarc ? 'found' : 'missing') +
						(facts.dkim
							? ', DKIM ' +
								(facts.dkim.keys.length
									? 'at ' + facts.dkim.keys.map((key) => key.selector).join(', ')
									: 'at none of ' + facts.dkim.probed + ' common selectors')
							: '') +
						', ' +
						(facts.nullMx ? 'a null MX (no mail)' : facts.mx.length + ' MX') +
						', ' +
						facts.caa.length +
						' CAA' +
						', MTA-STS ' +
						(facts.mtaSts
							? facts.mtaStsPolicy && facts.mtaStsPolicy.mode
								? 'in ' + facts.mtaStsPolicy.mode + ' mode'
								: 'announced, policy unread'
							: 'missing') +
						', TLS-RPT ' +
						(facts.tlsRpt ? 'found' : 'missing') +
						', BIMI ' +
						(facts.bimi ? 'found' : 'missing') +
						(facts.unread.length ? '. Not answered in time: ' + facts.unread.join(', ') : '') +
						'.'
					: 'The DNS records could not be checked.'
		),
		done(
			withTimeout(domainFacts(origin.hostname, halt), 10000, null).catch(() => null),
			(facts) =>
				!facts
					? 'The RDAP registration did not answer in time.'
					: !facts.read
						? 'The RDAP registration for ' + facts.domain + ' was not checked: ' + facts.reason + '.'
						: 'RDAP for ' +
							facts.domain +
							': ' +
							(facts.registrar ? 'registrar ' + facts.registrar + ', ' : '') +
							(facts.expires
								? 'expires ' + facts.expires + ' (' + facts.daysLeft + ' days)'
								: 'no expiry date published') +
							(facts.locked == null ? '' : ', transfer lock ' + (facts.locked ? 'on' : 'off')) +
							'.'
		),
		checkRisk
			? done(
					Promise.resolve()
						.then(() => checkRisk(first.url))
						.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) })),
					(res) =>
						!res || !res.ok
							? "Google's Safe Browsing lists could not be checked" +
								(res && res.error ? ' (' + res.error + ')' : '') +
								'.'
							: res.threats.length
								? "Google's Safe Browsing lists flag the site: " + res.threats.join(', ') + '.'
								: "Google's Safe Browsing lists do not flag the site."
				)
			: Promise.resolve(null),
		localJob.then((res) => {
			if (!res) return null;
			if (!res.ok) say('Google Maps did not answer the Business Profile search (' + res.error + ').');
			else if (!res.placeId)
				say(
					'Google Maps was searched for "' +
						res.query +
						'": ' +
						res.candidates +
						' place' +
						(res.candidates === 1 ? '' : 's') +
						' came back, and none links to ' +
						origin.hostname +
						' or lists its phone.'
				);
			else
				say(
					'Google Maps has a Business Profile that ' +
						(res.by === 'website' ? 'links to ' + origin.hostname : "lists the site's phone") +
						' (place ID ' +
						res.placeId +
						')' +
						(res.website.reach
							? res.website.reach.error
								? '; its website link could not be checked (' + res.website.reach.error + ')'
								: '; its website link answered ' +
									res.website.reach.status +
									(res.website.reach.hops
										? ' after ' + res.website.reach.hops + ' redirect' + (res.website.reach.hops === 1 ? '' : 's')
										: '')
							: '') +
						'.'
				);
			return res;
		}),
		Promise.resolve()
			.then(() => checkLists(first.url, { note: say, stop: halt }))
			.catch(() => null),
		shareImageUrl ? checkShareImage(shareImageUrl, halt).catch(() => null) : Promise.resolve(null),
		done(geoCitationJob, (cite) => {
			if (!cite) return '';
			if (cite.skipped === 'soft-preview' || cite.skipped === 'passive' || cite.skipped === 'no-gemini') return '';
			if (cite.skipped) return 'The grounded AI citation check was skipped (' + cite.skipped + ').';
			if (!cite.ok)
				return 'The grounded AI citation check did not finish' + (cite.error ? ' (' + cite.error + ')' : '') + '.';
			const topic = cite.topic || geoHost;
			return cite.cited
				? 'For "' +
						topic +
						'", a grounded AI answer cited ' +
						cite.brandHost +
						' (' +
						cite.share +
						'% of ' +
						cite.citations.length +
						' sources).'
				: 'For "' +
						topic +
						'", a grounded AI answer did not cite ' +
						cite.brandHost +
						' (' +
						cite.citations.length +
						' other sources named).';
		}),
	]);
	const lookalikeFound = await lookalikeJob;
	if (lookalikeFound !== undefined)
		say(
			!lookalikeFound
				? 'The lookalike domain check did not finish in time.'
				: lookalikeFound.skipped
					? 'Lookalike domains were not checked: ' + lookalikeFound.skipped + '.'
					: 'Lookalike domains: ' +
						lookalikeFound.resolved +
						' of ' +
						lookalikeFound.checked +
						' checked exist, ' +
						lookalikeFound.found +
						' with a website or mail and no tie to the site' +
						(lookalikeFound.tried > lookalikeFound.checked
							? '; ' + (lookalikeFound.tried - lookalikeFound.checked) + ' did not answer in time'
							: '') +
						'.'
		);
	const subdomainFound = await subdomainJob;
	if (subdomainFound !== undefined) say(subdomains.summary(subdomainFound));
	const trim = (item) =>
		item
			? {
					status: item.status,
					html: !!item.html,
					contentType: item.contentType || '',
					body: String(item.body || '').slice(0, 20000),
					error: item.error || '',
				}
			: null;
	const out = {
		lookalikes: lookalikeFound || null,
		subdomains: subdomainFound || null,
		sitemap,
		llms: trim(llms),
		llmsFull: trim(llmsFull),
		aiCatalog: trim(aiCatalog),
		agentMarkdown: trim(agentMarkdown),
		securityTxt: trim(securityTxt),
		utm,
		soft404,
		httpRedirect,
		tls,
		tlsGrade: await tlsGradeJob,
		dns: dnsInfo,
		domain: domainInfo,
		safeBrowsing: safeBrowsing && safeBrowsing.ok ? safeBrowsing : null,
		local:
			local && local.ok
				? (() => {
						const row = Object.assign({}, local);
						delete row.categoryPanel;
						return row;
					})()
				: null,
		threatLists: lists,
	};
	if (shareImage) out.shareImage = shareImage;
	if (geoCitationBundle) out.geoCitation = geoCitationBundle;
	return out;
}

async function reviewTarget(rawUrl, hooks) {
	if (hooks && hooks.readAs === 'chrome' && READ_AS.getStore() !== 'chrome') {
		if (hooks.log)
			hooks.log("This rescue checks the site as a person's Chrome, without the review's name in its user agent.");
		return READ_AS.run('chrome', () => reviewTarget(rawUrl, hooks));
	}
	if (hooks && hooks.staging === true && !staging.current()) {
		const lock = staging.lockFor(normalizeUrl(rawUrl));
		if (!lock) throw new Error('Enter a valid https URL.');
		const access = hooks.stagingAuth && hooks.stagingAuth.headers ? hooks.stagingAuth : null;
		const browserLock = { origin: lock.origin };
		if (access) Object.assign(lock, { headers: access.headers, secrets: access.secrets });
		const browse =
			typeof hooks.browse === 'function'
				? (job, ...rest) =>
						hooks.browse(
							Object.assign({}, job, {
								passive: true,
								staging: browserLock,
								...(access ? { stagingAuth: stagingAuth.seal(access, lock.origin, process.env.BROWSER_KEY) } : {}),
							}),
							...rest
						)
				: hooks.browse;
		return staging.run(lock, () => reviewTarget(rawUrl, Object.assign({}, hooks, { browse, stagingAuth: null })));
	}
	const controls = hooks || {};
	const stagingLock = staging.current();
	const lines = [];
	const note = (raw) => {
		const text = stagingLock ? stagingAuth.scrubText(raw, stagingLock) : raw;
		lines.push({ at: new Date().toISOString(), text });
		if (controls.log) controls.log(text);
	};
	const halt = () => !!(controls.stopped && controls.stopped());
	const softPreview = controls.softPreview === true;
	const chosen = softPreview
		? { pages: SOFT_PREVIEW_PAGES, depth: SOFT_PREVIEW_DEPTH }
		: normalizeScope(
				controls.maxPages == null ? INCLUDED_PAGES : controls.maxPages,
				controls.maxDepth == null ? INCLUDED_DEPTH : controls.maxDepth
			) || { pages: INCLUDED_PAGES, depth: INCLUDED_DEPTH };
	const acceptLanguage = normalizePageLang(controls.pageLang);
	const begun = Date.now();
	let deadline = begun + (softPreview ? SOFT_PREVIEW_MS : budgetMs(chosen.pages));
	note('Checking that the address is public https.');
	if (softPreview) note('Soft preview: this run analyzes only the pasted URL (1 page), then frosts the rest.');
	note(
		acceptLanguage
			? 'Pages are requested in ' + PAGE_LANG_LABEL[acceptLanguage] + '.'
			: "Pages are requested in the site's own language."
	);
	// A competitor's site gets passive checks only; the browser refuses typing and opening the chat as well.
	// A staging run is passive as well, and reads only its own origin.
	const passive = controls.passive === true || !!stagingLock;
	if (stagingLock)
		note(
			'Staging mode: only ' +
				stagingLock.origin +
				' is read, with GET and HEAD. Sign-out, delete, admin, billing and password-reset paths are skipped, nothing is typed or submitted, the chat is not opened and outbound links are not followed.'
		);
	else if (passive) note('This is a competitor run: the browser types into no field and does not open the chat.');
	let first;
	let slowFirst = false;
	try {
		note('Opening the first page.');
		first = await fetchPublic(rawUrl, halt, note, true, acceptLanguage);
	} catch (error) {
		if (error && error.code === 'STOPPED') {
			note('Stopped before the first page finished.');
			return stoppedReport(rawUrl, lines, null, chosen);
		}
		const oversized = !!error && error.code === 'HEADERS_TOO_LARGE';
		// arti-elec.com accepts TLS, then hangs up the review user agent (socket hang up, ECONNRESET).
		// Headless Chrome with the review tag is cut (net::ERR_HTTP2_PROTOCOL_ERROR) and plain Chrome reads the page.
		// Use #3514's plainReadDropped (reset/abort/hang-up) but keep #2869's reset messaging so the failure stays in the connection class.
		const dropped = plainReadDropped(error);
		const conn = plainConnectionFailed(error);
		if (
			!(oversized || /took too long/.test((error && error.message) || '') || dropped || conn) ||
			typeof controls.browse !== 'function'
		)
			throw error;
		slowFirst = oversized
			? 'headers'
			: dropped
				? 'reset'
				: error.message === UNREACHABLE || conn
					? 'unreachable'
					: true;
		first = {
			url: error.url || String(rawUrl),
			requested: String(rawUrl),
			hops: 0,
			status: 0,
			headers: {},
			body: '',
			cert: null,
			ms: PAGE_TIMEOUT_MS,
		};
	}
	if (first.cert && first.cert.missingIntermediate) {
		note(
			'The server sent its certificate without the intermediate ' +
				first.cert.missingIntermediate +
				'. Fetched it from ' +
				first.cert.intermediateFrom +
				', as browsers do, and verified the chain again.'
		);
	}
	let firstChallenge = challengeOf(first.url, first.headers, first.body);
	let readInBrowser = null;
	let speedPromise = null;
	let speedUntil = 0;
	let canSpeed = false;
	let cruxPromise = Promise.resolve(null);
	const startSpeed = (url) => {
		if (speedPromise) return;
		speedUntil = Date.now() + SPEED_WAIT_MS;
		canSpeed = !halt() && typeof controls.pagespeed === 'function';
		if (canSpeed) note('Asking PageSpeed Insights for a mobile Lighthouse run in the background.');
		speedPromise = canSpeed
			? Promise.resolve()
					.then(() => controls.pagespeed(url))
					.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) }))
			: Promise.resolve(null);
		if (!halt() && typeof controls.crux === 'function') {
			note('Asking the Chrome UX Report for six months of real-user Core Web Vitals in the background.');
			cruxPromise = Promise.resolve()
				.then(() => controls.crux(url))
				.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) }));
		}
	};
	const browserLog = (text) => note('Browser: ' + text);
	const refused = slowFirst || (first.status >= 400 && first.status < 500) || !!firstChallenge;
	if (refused && typeof controls.browse === 'function') {
		note(
			slowFirst === 'unreachable'
				? 'The site accepted no connection to the plain request in ' +
						PAGE_TIMEOUT_MS / 1000 +
						' s. Waiting for headless Chrome to open the page.'
				: slowFirst === 'headers'
					? HEADERS_TOO_LARGE + '. Waiting for headless Chrome to open the page.'
					: slowFirst === 'reset'
						? 'The connection to the site failed (socket hang up). Waiting for headless Chrome to open the page.'
						: slowFirst
							? 'The plain request took longer than ' +
								PAGE_TIMEOUT_MS / 1000 +
								' s. Waiting for headless Chrome to open the page.'
							: 'The plain request was refused (status ' +
								first.status +
								(firstChallenge ? ', ' + insights.botCheck(firstChallenge) : '') +
								'). Waiting for headless Chrome to open the page.'
		);
		startSpeed(first.url);
		const browsed = await Promise.resolve()
			.then(() => controls.browse({ url: first.url, paths: [], html: true, acceptLanguage, passive }, browserLog))
			.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) }));
		if (halt()) {
			note('Stopped before the first page finished.');
			return stoppedReport(rawUrl, lines, null, chosen);
		}
		const view = browsed && browsed.ok && browsed.start ? browsed.start : null;
		let finalUrl = '';
		try {
			finalUrl = view && view.finalUrl ? normalizeUrl(view.finalUrl).toString() : '';
		} catch (error) {
			finalUrl = '';
		}
		const viewChallenge = view && view.html ? challengeOf(finalUrl || first.url, view.headers, view.html) : '';
		if (!view || !view.html || !finalUrl || view.docStatus >= 400 || viewChallenge) {
			const status = (view && view.docStatus) || first.status;
			const guarded = (code) => [401, 403, 429].includes(code);
			const certDetail = browserCertDetail(browsed, view);
			if (certDetail) {
				const error = new Error(
					refusedBrowserCertMessage(certDetail, first.status, !slowFirst && !firstChallenge && !guarded(first.status))
				);
				error.status = 422;
				throw error;
			}
			const hung =
				slowFirst === 'headers'
					? HEADERS_TOO_LARGE
					: slowFirst === 'unreachable'
						? 'The site accepted no connection to the plain request'
						: slowFirst === 'reset'
							? 'The connection to the site failed (socket hang up)'
							: 'The page took too long in the plain request';
			const where =
				slowFirst === 'headers'
					? 'in headless Chrome, after ' + HEADERS_TOO_LARGE.replace(/^The/, 'the')
					: slowFirst === 'reset'
						? 'in headless Chrome, after the connection to the site failed'
						: slowFirst
							? 'in headless Chrome, after the plain request took too long'
							: 'in the plain request and in headless Chrome';
			const error = new Error(
				slowFirst && !viewChallenge && (!browsed || !browsed.ok || !(status >= 400))
					? hung +
							', and headless Chrome ' +
							(browsed && browsed.ok
								? 'returned no page'
								: 'could not open it either (' + ((browsed && browsed.error) || 'no answer') + ')') +
							'.'
					: !browsed || !browsed.ok
						? (firstChallenge || guarded(first.status)
								? "The site's bot protection refused the plain request"
								: 'The URL returned status ' + first.status + ' to the plain request') +
							(firstChallenge || guarded(first.status) ? ' (status ' + first.status + ')' : '') +
							', and headless Chrome did not finish (' +
							((browsed && browsed.error) || 'no answer') +
							').'
						: viewChallenge || firstChallenge || guarded(status)
							? "The site's bot protection refused the review (status " +
								status +
								(viewChallenge || firstChallenge ? ', ' + insights.botCheck(viewChallenge || firstChallenge) : '') +
								'), ' +
								where +
								'.'
							: 'The URL returned status ' + status + ', ' + where + '.'
			);
			error.status = 422;
			throw error;
		}
		first = {
			url: finalUrl,
			requested: first.requested,
			hops: first.hops,
			status: view.docStatus || 200,
			headers: view.headers || {},
			body: view.html,
			truncated: !!view.htmlCut,
			cert: first.cert,
			ms: (browsed.timing && browsed.timing.load) || first.ms,
		};
		firstChallenge = '';
		readInBrowser = browsed;
		note(
			slowFirst === true || slowFirst === 'unreachable'
				? insights.SLOW_READ_NOTE
				: browsed.untagged
					? insights.UNTAGGED_READ_NOTE
					: insights.BROWSER_READ_NOTE
		);
	} else if (first.status >= 400) {
		const error = new Error(
			firstChallenge
				? 'The site answered with ' +
						insights.botCheck(firstChallenge) +
						' (status ' +
						first.status +
						') instead of the page.'
				: 'The URL returned status ' + first.status + '.'
		);
		error.status = 422;
		throw error;
	}
	if (first.slow) note(insights.SLOW_CUT_NOTE);
	else if (first.truncated) note(insights.CUT_NOTE);
	const type = header(first.headers, 'content-type');
	if (!/text\/html|application\/xhtml\+xml/i.test(type) && !/<html[\s>]/i.test(first.body)) {
		const error = new Error('The URL did not return an HTML page.');
		error.status = 422;
		throw error;
	}
	const origin = new URL(first.url);
	if (controls.mentions !== false)
		note('Searching for public write-ups about ' + origin.hostname + ' in the background.');
	const mentionsPromise = controls.mentions === false ? Promise.resolve([]) : lookupMentions(origin.hostname);
	let robots = [];
	let robotsText = '';
	let robotsNote = 'robots.txt was not checked.';
	let stopped = halt();
	try {
		if (!stopped) {
			note('Checking robots.txt.');
			const robotsUrl = origin.origin + '/robots.txt';
			const robotsRes = await fetchPublic(robotsUrl, halt, note, false, acceptLanguage);
			if (robotsRes.status === 200 && !/^\s*<(!doctype|html)/i.test(robotsRes.body)) {
				robotsText = robotsRes.body.slice(0, 200000);
				robots = parseRobots(robotsRes.body);
				robotsNote =
					'robots.txt was checked (' + robots.length + ' rules). Linked pages that disallow this agent are skipped.';
			} else robotsNote = 'robots.txt returned status ' + robotsRes.status + '. Linked pages stay inside the page cap.';
		}
	} catch (error) {
		if (error && error.code === 'STOPPED') stopped = true;
		else robotsNote = 'robots.txt could not be checked. Linked pages were still capped.';
	}
	const prefix = controls.section === true ? sectionPrefix(first.url) : '';
	if (prefix) note('Later pages stay under ' + prefix + '.');
	const keep = (url) => !prefix || underSection(url, prefix);
	const homeInspect = inspect(first.body, first.headers, first.url);
	homeInspect.headOrder = headOrder.analyze(first.body, { detail: true });
	let stagingParitySummary = null;
	const baselineUrl = controls.baselineUrl ? String(controls.baselineUrl).trim() : '';
	if (stagingLock && baselineUrl) {
		note('Comparing staging head/meta with production baseline ' + baselineUrl + '.');
		try {
			stagingParitySummary = await stagingParity.runParityCompare({
				baselineUrl,
				stagingInspect: homeInspect,
				stagingStatus: first.status,
				stagingUrl: first.url,
				inspectHtml: inspect,
				fetchBaseline: (url) => staging.withoutGuard(() => fetchPublic(url, halt, note, true, acceptLanguage)),
			});
			if (stagingParitySummary && stagingParitySummary.error) {
				note('Production baseline could not be read: ' + stagingParitySummary.error);
			} else if (stagingParitySummary && stagingParitySummary.regressions && stagingParitySummary.regressions.length) {
				note(
					'Staging parity: ' +
						stagingParitySummary.regressions.length +
						' difference' +
						(stagingParitySummary.regressions.length === 1 ? '' : 's') +
						' vs production (' +
						stagingParitySummary.regressions.map((row) => row.kind).join(', ') +
						').'
				);
			} else note('Staging parity: head/meta matches the production baseline on this page.');
		} catch (error) {
			console.error('Staging parity compare failed:', error);
			note('Staging parity compare did not finish.');
		}
	}
	const sitemapPromise = stopped
		? Promise.resolve({ status: 0, urls: [] })
		: readSitemap(origin.origin, robotsText, halt, acceptLanguage).catch(() => ({ status: 0, urls: [] }));
	const extrasPromise = stopped
		? Promise.resolve({})
		: gatherExtras(first, robotsText, robots, halt, note, {
				webrisk: controls.webrisk,
				doh: passive ? null : controls.doh,
				places: controls.places,
				inspect: homeInspect,
				sitemap: sitemapPromise,
				acceptLanguage,
			}).catch(() => ({}));
	const gscExtrasPromise =
		stopped ||
		passive ||
		softPreview ||
		!controls.asker ||
		!controls.asker.email ||
		typeof controls.gscExtras !== 'function'
			? Promise.resolve(null)
			: withTimeout(
					Promise.resolve()
						.then(() => controls.gscExtras(first.url))
						.catch(() => null),
					22000,
					null
				);
	const canBrowse = !stopped && !readInBrowser && typeof controls.browse === 'function';
	const browsePaths = (homeInspect.links || [])
		.filter(
			(url) =>
				keep(url) &&
				pagePath(url) !== pagePath(first.url) &&
				!/\.(pdf|zip|jpe?g|png|gif|webp|svg|mp4|mp3|docx?|xlsx?)(\?|$)/i.test(url) &&
				(!robots.length || robotsAllows(pagePath(url), robots)) &&
				!(stagingLock && staging.refusal(url, stagingLock.origin))
		)
		.slice(0, 2);
	const hackPromise =
		stopped || firstChallenge
			? Promise.resolve(null)
			: hackSigns
					.look({
						url: first.url,
						html: first.body,
						site: {
							title: homeInspect.title,
							description: homeInspect.description,
							h1: homeInspect.h1,
							lang: homeInspect.lang,
							types: ((homeInspect.schema && homeInspect.schema.items) || []).reduce(
								(all, item) => all.concat(item.types),
								[]
							),
						},
						paths: browsePaths,
						links: homeInspect.links || [],
						sitemap: sitemapPromise,
						fetch: (url, agent) => fetchPublic(url, halt, null, false, acceptLanguage, agent),
						search:
							controls.mentions === false || !(process.env.BRAVE_SEARCH_KEY || process.env.TAVILY_API_KEY)
								? null
								: (query) => webSearchOrNull(query),
						challenge: (res) => challengeOf(res.url, res.headers, res.body),
					})
					.catch(() => null);
	if (canBrowse)
		note(
			'Opening the start page in a headless browser alongside the analysis' +
				(browsePaths.length ? ', then ' + browsePaths.map(pagePath).join(' and ') : '') +
				'.'
		);
	let showStart = null;
	const renderedStart = new Promise((resolve) => {
		showStart = resolve;
	});
	const browserPromise = readInBrowser
		? Promise.resolve(readInBrowser)
		: canBrowse
			? Promise.resolve()
					.then(() =>
						controls.browse({ url: first.url, paths: browsePaths, acceptLanguage, passive }, browserLog, (start) =>
							showStart(start)
						)
					)
					.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) }))
			: Promise.resolve(null);
	browserPromise.then(
		(done) => showStart(done && done.ok ? done.start : null),
		() => showStart(null)
	);
	const proofPromise =
		stopped || passive || !controls.asker
			? Promise.resolve(null)
			: proveOwner(controls.asker, origin.hostname).catch(() => null);
	const exposedPromise =
		stopped || passive || !controls.asker
			? Promise.resolve(null)
			: proofPromise
					.then((proof) => {
						// Exact-host site proof only (#4787): mailbox "own" and operator credentials stay locked.
						if (!siteProven(controls.asker, origin.hostname, proof)) return { locked: true };
						if (halt()) return null;
						const readCapped = async (url) => {
							const target = new URL(url);
							return exposedFiles.read(target, {
								lookup: pinnedLookup(await assertPublic(target.hostname)),
								agent: USER_AGENT,
							});
						};
						return exposedFiles
							.probe(origin.origin, {
								get: readCapped,
								allowed: (path) => !robots.length || robotsAllows(path, robots),
								halt,
							})
							.then((res) => {
								note(
									'Checked ' +
										res.checked +
										' well-known paths for exposed files' +
										(res.found.length
											? ': ' + res.found.map((row) => row.path).join(', ') + ' gave out content.'
											: '; none gave out content.')
								);
								return res;
							});
					})
					.catch(() => null);
	const canTalk = !passive && !!controls.asker && typeof controls.browse === 'function';
	const published = canTalk ? chatTalk.facts() : null;
	if (published) published.read(visibleText(first.body));
	let talkScript = null;
	let talkSettled = false;
	const talkPromise = canTalk
		? proofPromise
				.then((proof) => {
					if (!proof || !proof.kind || halt()) return null;
					talkScript = chatTalk.script(acceptLanguage || homeInspect.lang, '', visibleText(first.body));
					note(
						PROOF_NOTE[proof.kind](origin.hostname, proof.how, proof.checked) +
							" a separate browser holds a short scripted conversation with the site's chat, if it has one."
					);
					return controls.browse(
						{ kind: 'chat', proof: proof.kind, url: first.url, acceptLanguage, turns: talkScript.turns, passive },
						(text) => note('Chat conversation: ' + text)
					);
				})
				.catch((error) => ({ ok: false, error: clean((error && error.message) || '', 120) }))
		: Promise.resolve(null);
	talkPromise.then(() => {
		talkSettled = true;
	});
	if (!stopped) startSpeed(first.url);
	else speedPromise = speedPromise || Promise.resolve(null);
	let extrasSettled = false;
	let browserSettled = false;
	let speedSettled = false;
	extrasPromise.then(() => {
		extrasSettled = true;
	});
	browserPromise.then(() => {
		browserSettled = true;
	});
	speedPromise.then(() => {
		speedSettled = true;
	});
	const pages = [
		{
			url: first.url,
			requested: first.requested,
			hops: first.hops,
			path: pagePath(first.url),
			status: first.status,
			ms: first.ms,
			bytes: homeInspect.bytes,
			title: homeInspect.title,
			depth: 0,
			from: '',
			challenge: firstChallenge,
			readInBrowser: readInBrowser
				? slowFirst === true || slowFirst === 'unreachable'
					? 'slow'
					: readInBrowser.untagged
						? 'untagged'
						: 'tagged'
				: '',
			cut: !!first.truncated,
			slow: !!first.slow,
			renderedLinks: 0,
			inspect: homeInspect,
			html: first.body,
		},
	];
	const seen = new Set([first.url]);
	let robotsBlocked = 0;
	let cursor = 0;
	note(
		'First page answered ' +
			first.status +
			' in ' +
			first.ms +
			' ms. Title: ' +
			(homeInspect.title || 'none') +
			'. ' +
			homeInspect.bytes +
			' bytes.'
	);
	if (firstChallenge)
		note(
			'The start page is ' +
				insights.botCheck(firstChallenge) +
				", not the site's own page. The scores describe that check page."
		);
	note(robotsNote);
	const keptLinks = (homeInspect.links || []).filter(keep);
	let linkCount = keptLinks.length;
	let startQueue = prefix ? keptLinks : null;
	if (linkCount < SHELL_LINKS && canBrowse && !stopped && chosen.pages > 1) {
		note(
			linkCount +
				' same-host link' +
				(linkCount === 1 ? ' is' : 's are') +
				' in the HTML. Waiting up to ' +
				SHELL_WAIT_MS / 1000 +
				" s for headless Chrome's rendered start page and its links."
		);
		const waitFrom = Date.now();
		const shown = await withTimeout(renderedStart, SHELL_WAIT_MS, null);
		deadline = Math.min(deadline + (Date.now() - waitFrom), begun + TOTAL_MS);
		const links = [
			...new Set(
				((shown && shown.dom && shown.dom.links) || []).map((href) => sameHost(first.url, href)).filter(Boolean)
			),
		].filter((url) => keep(url) && !(homeInspect.links || []).includes(url) && pagePath(url) !== pagePath(first.url));
		if (links.length) {
			startQueue = (startQueue || keptLinks).concat(links);
			pages[0].renderedLinks = links.length;
			linkCount = startQueue.length;
			note(insights.SHELL_NOTE + ' The rendered page adds ' + links.length + '.');
		} else
			note(
				shown
					? 'The rendered start page adds no same-host links.'
					: 'Headless Chrome did not return the rendered start page.'
			);
		stopped = stopped || halt();
	}
	if (linkCount < SHELL_LINKS && !stopped && chosen.pages > 1) {
		note('The start page lists few same-host links. Taking further pages from the sitemap.');
		const map = await sitemapPromise;
		const added = sitemapCandidates(
			map && map.urls,
			first.url,
			prefix,
			chosen.pages - 1,
			(startQueue || keptLinks).concat([first.url])
		);
		if (added.length) {
			startQueue = (startQueue || keptLinks).concat(added);
			linkCount = startQueue.length;
			note(
				'The sitemap adds ' +
					added.length +
					' page' +
					(added.length === 1 ? '' : 's') +
					(prefix ? ' under ' + prefix : '') +
					'.'
			);
		} else note('The sitemap adds no further pages' + (prefix ? ' under ' + prefix : '') + '.');
	}
	note(
		linkCount +
			' same-host links were listed. This review opens at most ' +
			chosen.pages +
			' HTML pages and ' +
			chosen.depth +
			' links deep.'
	);
	if (!linkCount) note('No further pages to open on this host. The case list comes next.');
	while (!stopped && cursor < pages.length && pages.length < chosen.pages && Date.now() < deadline) {
		const page = pages[cursor];
		cursor += 1;
		if (page.depth >= chosen.depth) continue;
		const queue = (page === pages[0] && startQueue) || (page.inspect && page.inspect.links) || [];
		for (let i = 0; i < queue.length && pages.length < chosen.pages && Date.now() < deadline; i += 1) {
			if (halt()) {
				stopped = true;
				break;
			}
			const next = queue[i];
			if (prefix && !underSection(next, prefix)) continue;
			if (seen.has(next)) continue;
			seen.add(next);
			const path = pagePath(next);
			if (robots.length && !robotsAllows(path, robots)) {
				robotsBlocked += 1;
				note('Skipping ' + path + ': robots.txt disallows it.');
				continue;
			}
			if (stagingLock && staging.refusal(next, stagingLock.origin)) {
				note('Skipping ' + path + ': staging mode does not open it.');
				continue;
			}
			try {
				note('Opening ' + path + '.');
				const child = await fetchPublic(next, halt, note, true, acceptLanguage);
				const childType = header(child.headers, 'content-type');
				if (!/text\/html|application\/xhtml\+xml/i.test(childType)) {
					note(
						path +
							' answered ' +
							child.status +
							' with ' +
							(childType.split(';')[0] || 'no content type') +
							', not an HTML page. It is not scored.'
					);
					continue;
				}
				const challenge = challengeOf(child.url, child.headers, child.body);
				const childInspect = challenge ? null : inspect(child.body, child.headers, child.url);
				if (child.url !== next && seen.has(child.url)) {
					note(path + ' redirected to ' + pagePath(child.url) + ', which was already analyzed.');
					continue;
				}
				seen.add(child.url);
				if (published && !challenge) published.read(visibleText(child.body));
				if (challenge) note(path + ' answered with ' + insights.botCheck(challenge) + '. It is not scored.');
				else
					note(
						path +
							' answered ' +
							child.status +
							' in ' +
							child.ms +
							' ms. ' +
							(childInspect.links || []).length +
							' same-host links.' +
							(child.slow
								? ' It was still arriving after ' +
									PAGE_TIMEOUT_MS / 1000 +
									' s, so the part that had arrived was analyzed.'
								: child.truncated
									? ' It is larger than 2 MB, so its first 2 MB were analyzed.'
									: '')
					);
				pages.push({
					url: child.url,
					requested: next,
					hops: child.hops,
					path: pagePath(child.url),
					status: child.status,
					ms: child.ms,
					bytes: childInspect ? childInspect.bytes : Buffer.byteLength(child.body || ''),
					title: childInspect ? childInspect.title : clean(textOf(child.body, 'title'), 180),
					depth: page.depth + 1,
					from: page.path,
					challenge,
					retryAfter: !!header(child.headers, 'retry-after'),
					inspect: childInspect,
					html: '',
				});
			} catch (error) {
				if (error && error.code === 'STOPPED') {
					stopped = true;
					break;
				}
				note(path + ' could not be checked (' + clean(error.message, 160) + ').');
				pages.push({
					url: next,
					requested: next,
					hops: 0,
					path: path,
					status: 0,
					ms: 0,
					bytes: 0,
					title: '',
					depth: page.depth + 1,
					from: page.path,
					error: clean(error.message, 160),
					inspect: null,
					html: '',
				});
			}
		}
	}
	// Only the crawl counts: PageSpeed and CrUX may wait past the deadline after every page was read (#2016).
	const timedOut = !stopped && pages.length < chosen.pages && Date.now() >= deadline;
	if (stopped)
		note(
			'Stopped. The report keeps the ' +
				pages.length +
				' page' +
				(pages.length === 1 ? '' : 's') +
				' analyzed before the stop.'
		);
	else if (timedOut)
		note(
			'The time budget ended with ' +
				pages.length +
				' page' +
				(pages.length === 1 ? '' : 's') +
				' saved. This review was capped at ' +
				chosen.pages +
				'.'
		);
	else
		note('Analyzed ' + pages.length + ' page' + (pages.length === 1 ? '' : 's') + '. Writing the proposed cases now.');
	const techMap = new Map();
	pages.forEach((page) => {
		((page.inspect && page.inspect.technologies) || []).forEach((item) => {
			techMap.set(item.group + ':' + item.name, item);
		});
	});
	const technologiesFound = [...techMap.values()];
	note(
		technologiesFound.length
			? 'Technologies seen: ' + technologiesFound.map((item) => item.name).join(', ') + '.'
			: 'No known technology was named in the pages analyzed.'
	);
	let browser = null;
	if (canBrowse && !browserSettled) note('Waiting for the headless browser to finish.');
	try {
		browser = await browserPromise;
	} catch (error) {
		browser = null;
	}
	const chat = browser && browser.ok && browser.chat ? browser.chat : null;
	if (chat) {
		chat.found.forEach((row) => {
			const known = technologiesFound.find((item) => item.name.toLowerCase() === row.name.toLowerCase());
			if (known) known.group = row.ai ? 'AI chatbot' : 'Chat';
			else
				technologiesFound.push({
					name: row.name,
					group: row.ai ? 'AI chatbot' : 'Chat',
					evidence: 'Requests to ' + row.hosts.join(', ') + ' in the browser.',
				});
		});
		note('Chat seen in the browser: ' + chat.found.map((row) => row.name).join(', ') + '.');
	}
	const proof = await proofPromise;
	let talked = null;
	if (proof && proof.kind && canTalk) {
		if (!talkSettled) note('Waiting for the chat conversation to finish.');
		const raw = await talkPromise;
		talked = chatTalk.judge(raw, {
			proof: proof.kind,
			lang: acceptLanguage || homeInspect.lang,
			facts: published,
			planted: talkScript ? talkScript.planted : null,
			host: origin.hostname,
		});
		note('Chat conversation: ' + talked.note);
	} else if (chat) {
		const status = stagingLock ? 'staging' : passive ? 'competitor' : 'needs-proof';
		talked = { ran: false, status, note: chatTalk.STATUS_NOTE[status], turns: [], checks: [] };
	}
	let cases = propose(
		pages,
		robotsBlocked,
		{ maxPages: chosen.pages, maxDepth: chosen.depth },
		browser && browser.ok && browser.start && browser.start.dom
			? Object.assign(
					{ banner: (browser.consent && browser.consent.banner) || '', chat, libraries: browser.libraries || [] },
					browser.start.dom
				)
			: null
	);
	const tools = toolsForPage(
		homeInspect,
		(homeInspect && homeInspect.signals) || {},
		technologiesFound.map((item) => item.name)
	);
	note(
		'Proposed ' +
			cases.length +
			' test cases across ' +
			Object.keys(caseRank.countLayers(cases)).length +
			' layers' +
			(robotsBlocked
				? '. ' + robotsBlocked + ' linked page' + (robotsBlocked === 1 ? ' was' : 's were') + ' skipped for robots.txt'
				: '') +
			'.'
	);
	const alerts = buildAlerts(first.body, homeInspect, pagePath(first.url));
	const linkedPromise =
		stopped || typeof controls.webrisk !== 'function'
			? Promise.resolve(null)
			: linkedRisk
					.check(linkedRisk.collect(pages, browser, origin.hostname), controls.webrisk, {
						customer: controls.customer === true,
					})
					.catch(() => null);
	const paymentPromise =
		stopped || stagingLock || firstChallenge
			? Promise.resolve(null)
			: paymentScripts
					.look({
						url: first.url,
						html: first.body,
						csp: header(first.headers, 'content-security-policy'),
						pages,
						allowed: (url) => !robots.length || robotsAllows(pagePath(url), robots),
						fetch: (url) =>
							fetchPublic(url, halt, null, false, acceptLanguage).then((res) => ({
								url: res.url,
								status: res.status,
								body: String(res.body || '').slice(0, paymentScripts.MAX_HTML),
								csp: header(res.headers, 'content-security-policy'),
								html: /text\/html|application\/xhtml/i.test(header(res.headers, 'content-type')),
							})),
					})
					.catch(() => null);
	const outboundPromise =
		stopped || stagingLock ? Promise.resolve(null) : checkOutbound(pages, halt, deadline - 15000).catch(() => null);
	const wordpressPromise = stopped
		? Promise.resolve(null)
		: withTimeout(
				wordpress.check(pages, {
					read: (url) =>
						!robots.length || robotsAllows(pagePath(url), robots) ? fetchExtra(url, halt, false, acceptLanguage) : null,
				}),
				Math.max(3000, deadline - 15000 - Date.now()),
				null
			).catch(() => null);
	let extras = {};
	if (!extrasSettled) note('Waiting for the background checks to finish.');
	let localCategoryPanel = null;
	try {
		extras = await extrasPromise;
	} catch (error) {
		extras = {};
	}
	if (extras.local && extras.local.categoryPanel) {
		localCategoryPanel = extras.local.categoryPanel;
		delete extras.local.categoryPanel;
	}
	const gscLive = await gscExtrasPromise;
	if (gscLive && gscLive.ok) {
		extras.gsc = gscLive;
		note(
			'Search Console analytics for ' +
				gscLive.siteUrl +
				' (' +
				gscLive.current.length +
				' pages this window, ' +
				gscLive.queryPages.length +
				' query×page rows).'
		);
	}
	// Owner-verified DMARC / TLS-RPT verdicts (#3777): only for a proven owner, never a competitor run, and only the verdicts
	// (never stored counts) go on extras.dns, where mail-auth turns them into the sec-dmarc-data / sec-tlsrpt-data findings.
	if (
		proof &&
		proof.kind &&
		!passive &&
		extras.dns &&
		extras.dns.domain &&
		controls.asker &&
		typeof controls.asker.ownerReports === 'function'
	) {
		extras.dns.ownerReports = await Promise.resolve()
			.then(() => controls.asker.ownerReports(ownerProofs.hostOf(origin.hostname), proof.kind))
			.catch(() => null);
	}
	extras.linkedRisk = await linkedPromise;
	if (extras.linkedRisk && extras.linkedRisk.found) note(linkedRisk.note(extras.linkedRisk));
	extras.outbound = await outboundPromise;
	extras.wordpress = await wordpressPromise;
	if (extras.wordpress) note(wordpress.note(extras.wordpress));
	extras.exposed = await withTimeout(exposedPromise, exposedFiles.BUDGET_MS + 10000, null);
	extras.aiProbes = talked && talked.probes;
	// Owner-verified CORS and open-redirect probes (#4779): only on the exact-host site proof, each request audited.
	const auditProbe = controls.asker && controls.asker.auditProbe;
	if (
		siteProven(controls.asker, origin.hostname, proof) &&
		!passive &&
		!stopped &&
		!halt() &&
		typeof auditProbe === 'function'
	) {
		const steps = corsRedirect.plan({
			origin: origin.origin,
			html: first.body,
			links: pages.reduce((all, page) => all.concat((page.inspect && page.inspect.links) || []), []),
		});
		extras.corsRedirect = await withTimeout(
			corsRedirect.probe(steps, {
				get: async (url, opts) => {
					const target = new URL(url);
					return corsRedirect.read(target, {
						lookup: pinnedLookup(await assertPublic(target.hostname)),
						agent: USER_AGENT,
						origin: opts.origin,
					});
				},
				audit: (row) =>
					auditProbe(
						Object.assign({ method: row.check, host: ownerProofs.hostOf(origin.hostname), proof: 'site' }, row)
					),
				allowed: (path) => !robots.length || robotsAllows(path, robots),
				halt,
			}),
			corsRedirect.BUDGET_MS + 5000,
			null
		).catch(() => null);
		if (extras.corsRedirect)
			note(
				'As the verified owner, sent ' +
					extras.corsRedirect.requests +
					' CORS and redirect test requests' +
					(extras.corsRedirect.found.length
						? '; ' + extras.corsRedirect.found.map((row) => row.path).join(', ') + ' answered permissively.'
						: '; none answered permissively.')
			);
	}
	extras.hackSigns = await withTimeout(hackPromise, 5000, null);
	if (!stopped && !firstChallenge) note(hackSigns.line(extras.hackSigns));
	extras.paymentScripts = await withTimeout(paymentPromise, paymentScripts.BUDGET_MS + 10000, null);
	if (extras.paymentScripts) note(paymentScripts.line(extras.paymentScripts));
	if (!stopped && !softPreview && controls.targeted === false)
		note('Attack and exploit source checks were switched off for this run.');
	if (!stopped && !softPreview && controls.targeted !== false) {
		const assessedLibs = [].concat
			.apply(
				[],
				pages.map((page) => (page.inspect && page.inspect.libraries) || [])
			)
			.concat((browser && browser.ok && browser.libraries) || []);
		const runTargeted = typeof controls.targeted === 'function' ? controls.targeted : targeted.check;
		note('Checking attack and exploit sources for ' + origin.hostname + '.');
		extras.targeted = await runTargeted(
			{
				url: first.url,
				host: origin.hostname,
				cert: first.cert || null,
				libraries: assessedLibs,
				wordpress: extras.wordpress || null,
				technologies: technologiesFound,
				extras,
				alerts,
			},
			{
				env: process.env,
				certspotterKey: process.env.CERTSPOTTER_KEY || '',
			}
		).catch(() => null);
		targeted.lines(extras.targeted).forEach((text) => note(text));
	}
	if (extras.outbound && (extras.outbound.found || extras.outbound.httpCount)) {
		const out = extras.outbound;
		const count = (kind) => out.rows.filter((row) => row.kind === kind).length;
		note(
			'Checked ' +
				out.checked +
				' of ' +
				out.found +
				' external links: ' +
				count('broken') +
				' broken, ' +
				count('moved') +
				' moved, ' +
				count('blocked') +
				' blocked for this reader' +
				(out.httpCount ? ', ' + out.httpCount + ' on plain http, not requested' : '') +
				'.'
		);
	}
	cases = localCase(domainCases(cases, extras), extras, origin.hostname);
	const found = pagesFound(pages, startQueue, await sitemapPromise, first.url, prefix);
	found.count = Math.max(found.count, pages.length);
	note(
		found.count +
			(found.partial ? '+' : '') +
			' page' +
			(found.count === 1 ? ' was' : 's were') +
			' found on ' +
			origin.hostname +
			' in the links of the pages analyzed and the sitemap. ' +
			pages.length +
			' of them were analyzed.'
	);
	let speed = null;
	let speedTimer = null;
	try {
		const wait = Math.max(3000, Math.max(deadline, speedUntil) - Date.now());
		if (canSpeed && !speedSettled) note('Waiting for PageSpeed Insights, up to ' + Math.round(wait / 1000) + ' s.');
		speed = await Promise.race([
			speedPromise,
			new Promise((resolve) => {
				speedTimer = setTimeout(() => resolve({ ok: false, error: 'no answer in time' }), wait);
			}),
		]);
	} catch (error) {
		speed = null;
	}
	clearTimeout(speedTimer);
	if (speed && speed.ok)
		note(
			'PageSpeed Insights answered: Lighthouse performance ' +
				speed.score +
				'/100 on mobile' +
				(speed.field
					? ', with real-user Chrome data for the ' + (speed.field.scope === 'page' ? 'page' : 'whole site')
					: ', without enough real-user Chrome data') +
				'.'
		);
	else if (speed)
		note(
			'PageSpeed Insights did not answer (' + (speed.error || 'no answer') + "). The browser's lab values stand in."
		);
	let trend = null;
	try {
		trend = await withTimeout(cruxPromise, Math.max(3000, deadline - Date.now()), {
			ok: false,
			error: 'no answer in time',
		});
	} catch (error) {
		trend = null;
	}
	if (trend && trend.ok) {
		const forms = Object.keys(CRUX_FORMS).filter((form) => trend[form]);
		note(
			forms.length
				? 'The Chrome UX Report answered with ' +
						Math.max(...forms.map((form) => trend[form].weeks)) +
						' weekly points for ' +
						forms
							.map((form) => form + 's ' + (trend[form].scope === 'page' ? 'on the page' : 'across the whole site'))
							.join(' and ') +
						'.'
				: 'The Chrome UX Report has too few Chrome visits to this site for a six-month trend.'
		);
	} else if (trend) note('The Chrome UX Report history did not answer (' + (trend.error || 'no answer') + ').');
	const crux = trend && trend.ok && (trend.phone || trend.desktop) ? trend : null;
	if (browser && browser.ok)
		note(
			'The browser pass finished in ' +
				Math.round((browser.ms || 0) / 1000) +
				' s: ' +
				((browser.axe && browser.axe.pages.length) || 1) +
				' page' +
				((browser.axe && browser.axe.pages.length) > 1 ? 's' : '') +
				' checked with axe-core' +
				(browser.consent && browser.consent.rejected
					? ", and the cookie banner's reject button was pressed once"
					: '') +
				'.'
		);
	else if (browser)
		note('The browser pass did not finish (' + (browser.error || 'no answer') + '). The report uses the HTML alone.');
	if (browser && browser.ok && browser.axtree && extras && extras.axtree == null) {
		extras.axtree = browser.axtree;
	}
	let analysis = null;
	note(
		'Scoring the checks from the pages analyzed' +
			(browser && browser.ok ? ', the browser pass' : '') +
			(speed && speed.ok ? ', PageSpeed Insights' : '') +
			', and the background checks.'
	);
	try {
		const ruleFeedbackStats =
			controls.ruleFeedbackStats != null
				? controls.ruleFeedbackStats
				: await feedbackPrioritize.statsForRun({
						db: controls.firestore,
						env: process.env,
						hooks: controls,
					});
		analysis = insights.analyze({
			staging: !!stagingLock,
			browser,
			pagespeed: speed && speed.ok ? speed : null,
			crux,
			pages,
			robotsText,
			extras,
			alerts,
			technologies: technologiesFound,
			homeText: homeText(first.body),
			limits: { maxPages: chosen.pages, maxDepth: chosen.depth, pagesRead: pages.length, timedOut },
			ruleFeedbackStats: ruleFeedbackStats || undefined,
		});
		note(
			'Scored ' +
				analysis.findings.length +
				' checks: ' +
				analysis.score.totals.fail +
				' fail, ' +
				analysis.score.totals.risk +
				' at risk, ' +
				analysis.score.totals.pass +
				' pass. Health ' +
				analysis.score.overall +
				'/100.'
		);
	} catch (error) {
		console.error('URL review insights failed:', error);
		note('The scored checks could not be written for this review. The proposed cases are unaffected.');
	}
	try {
		cases = caseRank.refine(cases, {
			findings: (analysis && analysis.findings) || [],
			browser,
			origin: origin.origin,
			startPath: pagePath(first.url),
			fw: BROWSER_FW,
		});
		const top = cases.filter((item) => item.priority === 'P1').length;
		note(
			'Ranked ' +
				cases.length +
				' cases by risk on ' +
				origin.hostname +
				': ' +
				top +
				' P1, ' +
				cases.filter((item) => item.priority === 'P2').length +
				' P2' +
				(top ? '. First: ' + cases[0].id + ' ' + cases[0].title : '') +
				'.'
		);
	} catch (error) {
		console.error('URL review case ranking failed:', error);
	}
	let watch = null;
	try {
		watch = watchCases.build((analysis && analysis.findings) || [], extras, {
			host: origin.hostname,
			base: origin.origin,
			browser: browser && browser.ok ? browser : null,
		});
		if (watch)
			note(
				'Wrote ' +
					watch.cases.length +
					' watch case' +
					(watch.cases.length === 1 ? '' : 's') +
					' for the open security, mail and accessibility findings: ' +
					watch.cases.map((item) => item.id + ' ' + item.kind).join(', ') +
					'.'
			);
	} catch (error) {
		console.error('URL review watch cases failed:', error);
	}
	const byLayer = caseRank.countLayers(cases);
	const reportId = crypto.randomBytes(9).toString('hex');
	const fetchedAt = new Date().toISOString();
	const signature = signReport({ id: reportId, fetchedAt, host: origin.hostname, cases });
	note('Signed the report.');
	let mentions = [];
	try {
		mentions = await mentionsPromise;
	} catch (error) {
		mentions = [];
	}
	note(
		mentions.length
			? mentions.length + ' public write-ups were listed for this host.'
			: 'No public write-up was retrieved on this pass.'
	);
	note(
		alerts.length
			? alerts.length + ' public signals were listed. The tail of each one stays closed until that section is paid.'
			: 'No leak or missing control of the kinds this review watches was seen on the first page.'
	);
	note(
		tools.length
			? 'Tools that apply: ' +
					tools.map((item) => item.name).join(', ') +
					'.' +
					(browser && browser.ok && browser.axe && browser.axe.ran
						? ' axe-core ran in the headless browser.' +
							(speed && speed.ok ? ' Lighthouse ran through PageSpeed Insights.' : '') +
							' The others are not launched.'
						: speed && speed.ok
							? ' Lighthouse ran through PageSpeed Insights. The others are not launched.'
							: ' None of them are launched.')
			: 'None of axe-core, Lighthouse, k6, BrowserStack, Applitools, Percy, Provar, or Copado apply to this page.'
	);
	const publishedPages = pages.map((page) => ({
		url: page.url,
		path: page.path,
		status: page.status,
		ms: page.ms,
		bytes: page.bytes,
		title: page.title,
		depth: page.depth,
		from: page.from || '',
		error: page.error || '',
		challenge: page.challenge || '',
	}));
	const result = {
		id: reportId,
		fetchedAt,
		finalUrl: first.url,
		host: origin.hostname,
		agent: USER_AGENT,
		...(stagingLock ? { staging: { origin: stagingLock.origin, methods: ['GET', 'HEAD'] } } : {}),
		...(stagingParitySummary ? { stagingParity: stagingParitySummary } : {}),
		limits: {
			maxPages: chosen.pages,
			maxDepth: chosen.depth,
			pagesRead: pages.length,
			pagesFound: found.count,
			pagesFoundPartial: found.partial,
			robotsBlocked,
			robotsNote,
			timedOut,
			pageLang: acceptLanguage,
			section: prefix,
			passive,
		},
		pages: publishedPages,
		technologies: technologiesFound,
		cases,
		tools,
		alerts,
		mentions,
		insights: analysis,
		contacts: ownerContacts(pages, extras),
		browser: browser && browser.ok ? browser : browser ? { ok: false, error: String(browser.error || '') } : null,
		pagespeed: speed && speed.ok ? speed : null,
		crux,
		signature,
		counts: {
			pages: pages.length,
			technologies: technologiesFound.length,
			cases: cases.length,
			byLayer,
		},
		observed: {
			title: homeInspect.title,
			description: homeInspect.description,
			lang: homeInspect.lang,
			h1: homeInspect.h1,
			forms: homeInspect.forms,
			password: homeInspect.password,
			images: homeInspect.images,
			missingAlt: homeInspect.missingAlt,
			scripts: homeInspect.scripts,
			styles: homeInspect.styles,
			cookies: homeInspect.cookies.map((cookie) => ({
				name: cookie.name,
				secure: cookie.secure,
				httpOnly: cookie.httpOnly,
				sameSite: cookie.sameSite,
			})),
			headers: homeInspect.headers,
			ms: first.ms,
			bytes: homeInspect.bytes,
			signals: homeInspect.signals || {},
			socialLinks: homeInspect.socialLinks || [],
			registered: (extras && extras.domain && extras.domain.registered) || '',
		},
		...(localCategoryPanel ? { localCategoryPanel } : {}),
		log: lines,
		status: stopped ? 'stopped' : 'complete',
		statement: stopped
			? 'This review was stopped. The cases below use only the pages analyzed before the stop. None of them were executed.'
			: 'These cases are proposed from a public analysis. None of them were executed.',
	};
	const mapsFromLocal = extras && extras.local && extras.local.placeId ? String(extras.local.placeId).slice(0, 200) : '';
	const mapsFromIntake = hooks && hooks.mapsPlaceId ? String(hooks.mapsPlaceId).slice(0, 200) : '';
	if (mapsFromLocal || mapsFromIntake) result.mapsPlaceId = mapsFromLocal || mapsFromIntake;
	if (talked) result.chatTalk = talked;
	if (watch) result.watch = watch;
	result.afterReportAsk = askWire.afterReportPrompts(result);
	if (extras.targeted) {
		result.targeted = {
			host: extras.targeted.host,
			checkedAt: extras.targeted.checkedAt,
			status: extras.targeted.status,
			level: extras.targeted.level,
			hosting: extras.targeted.hosting,
			kevHits: (extras.targeted.kevHits || []).slice(0, 20),
			osvHits: (extras.targeted.osvHits || []).slice(0, 20),
			dropIpHit: extras.targeted.dropIpHit || null,
			dropAsnHit: extras.targeted.dropAsnHit || null,
			feodoHit: extras.targeted.feodoHit || null,
			torHit: extras.targeted.torHit || '',
			breachNews: (extras.targeted.breachNews || []).slice(0, 5),
			sourcesRead: extras.targeted.sourcesRead || [],
			sourcesSkipped: extras.targeted.sourcesSkipped || [],
			attributions: extras.targeted.attributions || [],
			context: extras.targeted.context || null,
			items: (extras.targeted.items || []).slice(0, 40),
		};
	}
	if (proof && proof.kind)
		result.ownerProof = {
			kind: proof.kind,
			how: proof.how || '',
			host: ownerProofs.hostOf(origin.hostname),
			checked: proof.checked === true,
			at: proof.at || '',
		};
	// Light DOM-verified Playwright sample (#3481): after the full crawl only, never soft preview.
	if (!softPreview && !stopped) verifiedSpec().applyToReport(result, pages);
	if (!softPreview && !stopped && result.status === 'complete') {
		try {
			const indexOut = await indexnowWire.attachAfterReview({
				hooks: controls,
				pages,
				origin: origin.origin,
				note,
				env: process.env,
			});
			if (indexOut) {
				if (!result.extras) result.extras = {};
				result.extras.indexnow = indexOut;
			}
		} catch (error) {
			console.error('URL review IndexNow wire failed:', error);
			note(
				'IndexNow: the optional ping did not finish (' + String((error && error.message) || error).slice(0, 120) + ').'
			);
		}
		try {
			const gapOut = await indexnowContentGapWire.attachAfterReview({
				hooks: controls,
				report: result,
				proof,
				origin: origin.origin,
				note,
				env: process.env,
			});
			if (gapOut) {
				if (!result.extras) result.extras = {};
				result.extras.indexnowContentGap = gapOut;
			}
		} catch (error) {
			console.error('URL review IndexNow content-gap wire failed:', error);
			note(
				'IndexNow content-gap: the optional ping did not finish (' +
					String((error && error.message) || error).slice(0, 120) +
					').'
			);
		}
	}
	if (result.browser && result.browser.shots) {
		if (result.browser.captureBundleZip || result.browser.captureBundleZipRef || JSON.stringify(result).length > 850000)
			delete result.browser.shots;
	}
	return result;
}

function stoppedReport(rawUrl, lines, host, scope) {
	let parsedHost = host || '';
	try {
		parsedHost = parsedHost || new URL(preformatUrl(rawUrl)).hostname;
	} catch (error) {
		parsedHost = parsedHost || '';
	}
	const chosen = scope || { pages: INCLUDED_PAGES, depth: INCLUDED_DEPTH };
	return {
		id: crypto.randomBytes(9).toString('hex'),
		fetchedAt: new Date().toISOString(),
		finalUrl: rawUrl,
		host: parsedHost,
		agent: USER_AGENT,
		limits: {
			maxPages: chosen.pages,
			maxDepth: chosen.depth,
			pagesRead: 0,
			robotsBlocked: 0,
			robotsNote: 'Stopped.',
			timedOut: false,
		},
		pages: [],
		technologies: [],
		cases: [],
		tools: [],
		counts: { pages: 0, technologies: 0, cases: 0, byLayer: {} },
		observed: {
			title: '',
			description: '',
			lang: '',
			h1: [],
			forms: 0,
			password: false,
			images: 0,
			missingAlt: 0,
			scripts: 0,
			styles: 0,
			cookies: [],
			headers: {},
			ms: 0,
			bytes: 0,
		},
		log: lines,
		status: 'stopped',
		statement: 'This review was stopped before a page was saved. No cases were executed.',
	};
}

// Firestore refuses a map key that is empty or named like __x__, an array directly inside an array, a field nested past
// 20 maps and arrays, and a string longer than one field ("Property report contains an invalid nested entity").
// Page data can carry any of them, so they are rewritten. The whole report also has to stay under one document.
const STORE_DEPTH = 20;
const FIELD_BYTES = 1048487;
const STORE_JSON = 850000;

function cutToBytes(text, max) {
	const value = String(text);
	if (Buffer.byteLength(value) <= max) return value;
	let lo = 0;
	let hi = value.length;
	while (lo < hi) {
		const mid = Math.ceil((lo + hi) / 2);
		if (Buffer.byteLength(value.slice(0, mid)) <= max) lo = mid;
		else hi = mid - 1;
	}
	if (lo > 0 && value.charCodeAt(lo - 1) >= 0xd800 && value.charCodeAt(lo - 1) <= 0xdbff) lo -= 1;
	return value.slice(0, lo);
}

function longestString(value) {
	let best = null;
	const consider = (parent, key, child, where) => {
		if (typeof child === 'string') {
			if (!best || child.length > best.length) best = { parent, key, length: child.length, path: where };
		} else walk(child, where);
	};
	const walk = (item, path) => {
		if (Array.isArray(item)) {
			item.forEach((child, index) => consider(item, index, child, path + '.' + index));
			return;
		}
		if (!item || typeof item !== 'object' || Object.getPrototypeOf(item) !== Object.prototype) return;
		Object.keys(item).forEach((key) => consider(item, key, item[key], path + '.' + key));
	};
	walk(value, 'report');
	return best;
}

// The screenshot trim uses the same 850,000 character budget. A page kept from headless Chrome can be larger than that on its own.
function fitDocument(value, fixed) {
	const sizeOf = () => JSON.stringify(value).length;
	let size = sizeOf();
	for (let guard = 0; size > STORE_JSON && guard < 6; guard += 1) {
		const found = longestString(value);
		if (!found || found.length < 2000) break;
		const next = found.parent[found.key].slice(0, Math.max(0, found.length - (size - STORE_JSON) - 64));
		if (next.length >= found.length) break;
		found.parent[found.key] = next;
		if (found.key === 'html') found.parent.htmlCut = true;
		fixed.push(found.path + ' (kept ' + next.length + ' characters so the report fits in one Firestore document)');
		size = sizeOf();
	}
	return value;
}

function fitRecordDocument(record, fixed) {
	if (!record || !record.report) return record;
	const sizeOf = () => JSON.stringify(record).length;
	let size = sizeOf();
	for (let guard = 0; size > STORE_JSON && guard < 8; guard += 1) {
		const found = longestString(record.report);
		if (!found || found.length < 2000) break;
		let end = Math.max(0, found.length - (size - STORE_JSON) - 64);
		const text = found.parent[found.key];
		if (end > 0 && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end -= 1;
		if (end >= found.length) break;
		found.parent[found.key] = text.slice(0, end);
		if (found.key === 'html') found.parent.htmlCut = true;
		fixed.push(found.path + ' (kept ' + end + ' characters so the report fits in one Firestore document)');
		size = sizeOf();
	}
	return record;
}

function storable(value, fixed, at, depth) {
	const level = depth || 1;
	const path = at || 'report';
	const plain = (item) =>
		Array.isArray(item) || (!!item && typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype);
	if (typeof value === 'string') {
		if (Buffer.byteLength(value) <= FIELD_BYTES) return value;
		const kept = cutToBytes(value, FIELD_BYTES);
		fixed.push(path + ' (string of ' + Buffer.byteLength(value) + ' bytes, kept to ' + Buffer.byteLength(kept) + ')');
		return kept;
	}
	if (!plain(value)) return value;
	const inner = (item, where) => {
		if (typeof item === 'string') return storable(item, fixed, where, level + 1);
		if (!plain(item)) return item;
		if (level >= STORE_DEPTH) {
			fixed.push(where + ' (past ' + STORE_DEPTH + ' levels, kept as JSON)');
			return JSON.stringify(item);
		}
		if (Array.isArray(value) && Array.isArray(item)) {
			fixed.push(where + ' (an array in an array, kept as { items })');
			return storable({ items: item }, fixed, where, level + 1);
		}
		return storable(item, fixed, where, level + 1);
	};
	if (Array.isArray(value)) return value.map((item, index) => inner(item, path + '.' + index));
	const out = {};
	Object.keys(value).forEach((key) => {
		let name = key;
		if (!name) name = '(empty)';
		else if (/^__.*__$/.test(name)) name = name.slice(1);
		if (name !== key) fixed.push(path + '.' + JSON.stringify(key) + ' (renamed ' + JSON.stringify(name) + ')');
		out[name] = inner(value[key], path + '.' + name);
	});
	return !at && !depth ? fitDocument(out, fixed) : out;
}

// The Local check's findings (#2067) in a few bytes, so Jarvis can count them without reading every report (#2118).
// Keys and verdicts only: nothing from the Business Profile is kept (Maps Platform terms).
function localSummary(report) {
	const findings = report && report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	const local = findings.filter((f) => f && /^local-/.test(f.key || ''));
	if (!local.length) return null;
	const profile = local.find((f) => f.key === 'local-profile');
	return {
		profile: !!profile && profile.verdict === 'pass',
		issues: local
			.filter((f) => f.verdict === 'fail' || f.verdict === 'risk' || f.verdict === 'person')
			.map((f) => ({ key: f.key, verdict: f.verdict, severity: f.severity || '' })),
	};
}

// The newer security checks' findings in a few bytes (#3329), so Jarvis counts hits per check without reading reports.
const CHECK_KEYS =
	/^sec-(threatlists|linked-|seo-spam|cloaking|spam-links|lookalike|exposed|wordpress|blocklist|kev|osv|drop|feodo|breach-news|cert-anomaly|targeted)/;
function checksSummary(report) {
	const findings = report && report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	const rows = findings
		.filter((f) => f && CHECK_KEYS.test(f.key || ''))
		.map((f) => {
			const title = f.msg && f.msg.title && f.msg.title.id ? String(f.msg.title.id) : '';
			return Object.assign(
				{ key: f.key, verdict: f.verdict || '', severity: f.severity || '' },
				/\.unchecked\./.test(title) ? { unchecked: true } : {}
			);
		});
	return rows.length ? rows.slice(0, 30) : null;
}

function intakeRecord(value, report, meta) {
	const now = Date.now();
	const softPreview = !!(value && value.softPreview);
	const retainMs = softPreview ? SOFT_PREVIEW_RETAIN_MS : stagingGate.retainMs(value, RETAIN_MS);
	const fixed = [];
	const forStore = Object.assign({}, report || {});
	delete forStore.localCategoryPanel;
	const kept = storable(forStore, fixed);
	const record = {
		id: report.id,
		createdAt: new Date(now).toISOString(),
		retainUntil: new Date(now + retainMs).toISOString(),
		expireAt: new Date(now + retainMs),
		termsVersion: softPreview ? '' : value.termsVersion || TERMS_VERSION,
		name: value.name || '',
		email: value.email || '',
		reason: value.reason || '',
		reasonCode: value.reasonCode || '',
		clientName: value.clientName || '',
		clientEmail: value.clientEmail || '',
		clientUrl: value.clientUrl || '',
		ownership: value.ownership || '',
		frameworks: value.frameworks,
		pages: softPreview ? SOFT_PREVIEW_PAGES : value.pages || INCLUDED_PAGES,
		depth: softPreview ? SOFT_PREVIEW_DEPTH : value.depth || INCLUDED_DEPTH,
		requestedUrl: value.url,
		deviceId: clean(meta.deviceId || value.deviceId, 80),
		status: report.status || 'complete',
		// Soft-preview rows only; omit the key on full runs so Firestore never sees undefined.
		...(softPreview ? { softPreview: true } : {}),
		// The run credit this run consumed paid for it, so it opens this report and no other.
		paid: softPreview ? false : !!clean(meta.creditId, 40),
		creditId: softPreview ? '' : clean(meta.creditId, 40),
		priceUsd: softPreview
			? 0
			: priceForRun({
					frameworks: value.frameworks || [],
					pages: value.pages || INCLUDED_PAGES,
					depth: value.depth || INCLUDED_DEPTH,
					billing: 'run',
				}).usd,
		ip: clean(meta.ip, 80),
		userAgent: clean(meta.userAgent, 300),
		acceptLanguage: clean(meta.acceptLanguage, 120),
		country: clean(meta.country, 8),
		region: clean(meta.region, 80),
		city: clean(meta.city, 80),
		lang: value.lang || '',
		pageLang: value.pageLang || '',
		section: value.section === true,
		targeted: value.targeted !== false,
		followUp: value.followUp === true,
		unlisted: softPreview || value.staging === true ? true : value.unlisted === true,
		compareWith: value.compareWith || '',
		query: value.query || '',
		referrerHost: value.referrerHost || '',
		...(value.experimentArm ? { experimentArm: String(value.experimentArm).slice(0, 40) } : {}),
		...(value.agencyHost ? { agencyHost: String(value.agencyHost).slice(0, 80) } : {}),
		...(value.indexNowKey ? { indexNowKey: value.indexNowKey } : {}),
		...(value.staging === true ? { staging: true, stagingAttestVersion: value.stagingAttestVersion || '' } : {}),
		local: localSummary(report),
		checks: checksSummary(report),
		report: kept,
	};
	fitRecordDocument(record, fixed);
	if (fixed.length)
		console.warn('URL review report ' + report.id + ' had fields Firestore refuses: ' + fixed.slice(0, 20).join('; '));
	return record;
}

function stripeForm(params) {
	const body = new URLSearchParams();
	Object.keys(params || {}).forEach((key) => body.append(key, params[key] == null ? '' : String(params[key])));
	return body.toString();
}

function stripeRequest(secret, method, path, params) {
	const payload = method === 'GET' ? '' : stripeForm(params);
	return new Promise((resolve, reject) => {
		const req = https.request(
			{
				hostname: 'api.stripe.com',
				path: path,
				method: method,
				headers: {
					authorization: 'Bearer ' + secret,
					'content-type': 'application/x-www-form-urlencoded',
					'content-length': Buffer.byteLength(payload),
				},
			},
			(res) => {
				const chunks = [];
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () => {
					let parsed = {};
					try {
						parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
					} catch (error) {
						parsed = {};
					}
					if ((res.statusCode || 500) >= 400) {
						const failure = new Error((parsed.error && parsed.error.message) || 'Stripe refused the request.');
						failure.status = 502;
						reject(failure);
						return;
					}
					resolve(parsed);
				});
			}
		);
		req.on('error', reject);
		if (payload) req.write(payload);
		req.end();
	});
}

function testSecret(secret) {
	const value = String(secret || '');
	return value.startsWith('sk_test_') || value.startsWith('rk_test_');
}

async function createCheckout(options) {
	const secret = options && options.secret;
	if (!testSecret(secret)) {
		const error = new Error('A Stripe test secret key is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	const purpose = options.purpose === 'report' ? 'report' : 'new-run';
	const priced = chargedUsd(options);
	return stripeRequest(secret, 'POST', '/v1/checkout/sessions', {
		mode: 'payment',
		success_url: options.successUrl,
		cancel_url: options.cancelUrl,
		'line_items[0][quantity]': '1',
		'line_items[0][price_data][currency]': 'usd',
		'line_items[0][price_data][unit_amount]': String(priced.cents),
		'line_items[0][price_data][product_data][name]': productName(purpose, priced.frameworks),
		'metadata[purpose]': purpose,
		'metadata[reportId]': options.reportId || '',
		'metadata[deviceId]': options.deviceId || '',
		'metadata[priceUsd]': String(priced.usd),
		'metadata[frameworks]': priced.frameworks.join(','),
	});
}

async function readCheckout(secret, sessionId) {
	if (!testSecret(secret)) {
		const error = new Error('A Stripe test secret key is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	if (!/^cs_test_[A-Za-z0-9_]+$/.test(sessionId || '')) {
		const error = new Error('That payment session is not a Stripe test session.');
		error.status = 400;
		throw error;
	}
	return stripeRequest(secret, 'GET', '/v1/checkout/sessions/' + sessionId);
}

function paymentChoice(value) {
	return String(value || '').toLowerCase() === 'paypal' ? 'paypal' : '';
}

const PAY_PAGE_LANGS = ['es', 'pt', 'de', 'fr', 'it'];

// The payment page PayPal returns the payer to, in the language they paid from.
function payPage(lang) {
	const code = String(lang || '').toLowerCase();
	return PAY_PAGE_LANGS.indexOf(code) === -1 ? 'qa-review-pay.html' : 'qa-review-pay-' + code + '.html';
}

function paymentProvider(value) {
	const choice = paymentChoice(value);
	return choice === 'pse' ? 'wompi' : choice;
}

function productName(purpose, frameworks, scope) {
	if (purpose === 'pass')
		return (
			'QA-lab URL Review 30-day pass · ' + String((scope && scope.plan) || '').replace(/^./, (c) => c.toUpperCase())
		);
	if (purpose === 'new-run' && scope && scope.billing === 'pass')
		return 'QA-lab URL Review run · options over the pass · ' + scope.pages + ' pages, ' + scope.depth + ' links deep';
	if (purpose === 'credentials') return 'QA-lab signed-in run';
	if (purpose === 'fixlist') return 'QA-lab URL Review fix list';
	if (purpose === 'local-fixpack') return 'QA-lab URL Review Local fix pack';
	if (purpose === 'deep') return 'QA-lab URL Review Deep attack-source check';
	if (purpose === 'fix') {
		const pkg = fixOffers.packageById(scope && scope.package);
		return (
			'QA-lab URL Review fix · ' + (pkg ? pkg.name.en : 'package') + (scope && scope.host ? ' · ' + scope.host : '')
		);
	}
	if (purpose === 'alerts') return 'QA-lab public signals · ' + ((scope && scope.count) || '');
	if (scope && scope.bundle) {
		const bundle = normalizeBundle(scope.bundle);
		const head = purpose === 'report' ? 'QA-lab URL Review full report' : 'QA-lab URL Review run';
		const size =
			purpose === 'new-run' && scope.pages ? ' · ' + scope.pages + ' pages, ' + scope.depth + ' links deep' : '';
		return head + ' · ' + (bundle ? bundle.name : 'Full Stack') + size;
	}
	const fw = purpose === 'cases' ? normalizeLayers(frameworks) : normalizeFrameworks(frameworks);
	const toolNames = purpose === 'cases' ? [] : normalizeTools(scope && scope.tools);
	let names = fw.join(', ');
	if (toolNames.length) {
		const withTools = (names ? names + ', ' : '') + toolNames.join(', ');
		names = withTools.length <= 90 ? withTools : fw.length + ' frameworks, ' + toolNames.length + ' tools';
	}
	const head =
		purpose === 'report'
			? 'QA-lab URL Review full report'
			: purpose === 'cases'
				? 'QA-lab test case export'
				: 'QA-lab URL Review run';
	const size =
		purpose === 'new-run' && scope && scope.pages ? ' · ' + scope.pages + ' pages, ' + scope.depth + ' links deep' : '';
	return (names ? head + ' · ' + names : head) + size;
}

function httpsJson(method, hostname, path, headers, body) {
	const allowed =
		hostname === 'sandbox.wompi.co' || hostname === 'api.mercadopago.com' || hostname === 'open.er-api.com';
	if (!allowed) {
		const error = new Error('The payment service is not available. No charge was made.');
		error.status = 502;
		return Promise.reject(error);
	}
	const payload = body ? JSON.stringify(body) : '';
	const fallback =
		hostname === 'open.er-api.com'
			? 'The peso price could not be loaded. No charge was made.'
			: hostname === 'sandbox.wompi.co'
				? 'Wompi refused the checkout. No charge was made.'
				: 'Mercado Pago refused the checkout. No charge was made.';
	return new Promise((resolve, reject) => {
		const req = https.request(
			{
				hostname,
				path,
				method,
				headers: Object.assign(
					{
						accept: 'application/json',
						'user-agent': 'CarlosMunozReview/1.0',
						'content-length': Buffer.byteLength(payload),
					},
					payload ? { 'content-type': 'application/json' } : {},
					headers || {}
				),
			},
			(res) => {
				const chunks = [];
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () => {
					let parsed = {};
					try {
						parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
					} catch (error) {
						parsed = {};
					}
					if ((res.statusCode || 500) >= 400) {
						const failure = new Error(fallback);
						failure.status = 502;
						reject(failure);
						return;
					}
					resolve(parsed);
				});
			}
		);
		req.setTimeout(8000, () => req.destroy(new Error(fallback)));
		req.on('error', () => {
			const failure = new Error(fallback);
			failure.status = 502;
			reject(failure);
		});
		if (payload) req.write(payload);
		req.end();
	});
}

let copCache = { at: 0, rate: 0 };

async function copQuote(usd) {
	const dollars = Number(usd);
	if (!priceMatches(dollars)) {
		const error = new Error('That amount is not a QA-lab price. No charge was made.');
		error.status = 400;
		throw error;
	}
	if (!copCache.rate || Date.now() - copCache.at >= 60 * 60 * 1000) {
		const body = await httpsJson('GET', 'open.er-api.com', '/v6/latest/USD', {}, null);
		const rate = body.result === 'success' ? Number(body.rates && body.rates.COP) : NaN;
		if (!Number.isFinite(rate) || rate < 2000 || rate > 10000) {
			const error = new Error('The peso price could not be loaded. No charge was made.');
			error.status = 503;
			throw error;
		}
		copCache = { at: Date.now(), rate };
	}
	const pesos = Math.round(dollars * copCache.rate);
	return { pesos, centavos: pesos * 100, rate: copCache.rate, usd: dollars };
}

function checkoutUrl(raw, hostnames) {
	let parsed = null;
	try {
		parsed = new URL(String(raw || ''));
	} catch (error) {
		parsed = null;
	}
	if (!parsed || parsed.protocol !== 'https:' || hostnames.indexOf(parsed.hostname) === -1) return '';
	return parsed.toString();
}

async function startWompi(options, purpose) {
	const key = String(options.wompiKey || '');
	if (!/^prv_test_[A-Za-z0-9]+$/.test(key)) {
		const error = new Error('A Wompi sandbox private key is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	const priced = chargedUsd(options);
	const quote = options.cop && options.cop.centavos ? options.cop : await copQuote(priced.usd);
	const reference = String(options.reference || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 16);
	const created = await httpsJson(
		'POST',
		'sandbox.wompi.co',
		'/v1/payment_links',
		{
			authorization: 'Bearer ' + key,
		},
		{
			name: productName(purpose, priced.frameworks),
			description: 'QA-lab URL Review. ' + priced.usd + ' USD priced in Colombian pesos.',
			single_use: true,
			collect_shipping: false,
			currency: 'COP',
			amount_in_cents: quote.centavos,
			redirect_url: options.successUrl,
			sku: reference,
		}
	);
	const id = created.data && created.data.id;
	const url = /^[A-Za-z0-9_-]{4,80}$/.test(String(id || ''))
		? checkoutUrl('https://checkout.wompi.co/l/' + id, ['checkout.wompi.co'])
		: '';
	if (!url) {
		const error = new Error('Wompi did not return a test checkout. No charge was made.');
		error.status = 502;
		throw error;
	}
	return { url, id, provider: 'wompi', currency: 'COP', amount: quote.centavos, reference };
}

async function startMercadoPago(options, purpose) {
	const token = String(options.mercadoPagoToken || '');
	if (!/^TEST-[A-Za-z0-9_-]{20,}$/.test(token)) {
		const error = new Error('A Mercado Pago test access token is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	const priced = chargedUsd(options);
	const quote = options.cop && options.cop.pesos ? options.cop : await copQuote(priced.usd);
	const reference = String(options.reference || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 16);
	const payload = {
		items: [
			{
				title: productName(purpose, priced.frameworks),
				quantity: 1,
				currency_id: 'COP',
				unit_price: quote.pesos,
			},
		],
		external_reference: reference,
		metadata: {
			purpose,
			report_id: options.reportId || '',
			device_id: options.deviceId || '',
		},
		back_urls: {
			success: options.successUrl,
			failure: options.cancelUrl,
			pending: options.pendingUrl || options.cancelUrl,
		},
	};
	if (String(options.successUrl || '').startsWith('https://')) payload.auto_return = 'approved';
	const created = await httpsJson(
		'POST',
		'api.mercadopago.com',
		'/checkout/preferences',
		{
			authorization: 'Bearer ' + token,
		},
		payload
	);
	const url = checkoutUrl(created.sandbox_init_point, ['sandbox.mercadopago.com', 'sandbox.mercadopago.com.co']);
	if (!url || !created.id) {
		const error = new Error('Mercado Pago did not return a test checkout. No charge was made.');
		error.status = 502;
		throw error;
	}
	return { url, id: String(created.id), provider: 'mercadopago', currency: 'COP', amount: quote.pesos, reference };
}

async function startCheckout(options) {
	const provider = paymentProvider(options && options.provider);
	const purpose =
		['report', 'fixlist', 'local-fixpack', 'deep', 'fix', 'cases', 'credentials', 'alerts', 'new-run', 'pass'].indexOf(
			options && options.purpose
		) === -1
			? 'new-run'
			: options.purpose;
	if (provider !== 'paypal') {
		const error = new Error('PayPal is the payment method for this review. No charge was made.');
		error.status = 400;
		throw error;
	}
	return startPayPal(options, purpose);
}

async function inspectWompi(options) {
	const key = String(options.wompiKey || '');
	const id = String(options.sessionId || '');
	if (!/^prv_test_[A-Za-z0-9]+$/.test(key)) {
		const error = new Error('A Wompi sandbox private key is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	if (!/^[A-Za-z0-9-]{6,80}$/.test(id)) {
		const error = new Error('That payment is not a Wompi transaction.');
		error.status = 400;
		throw error;
	}
	const tx = await httpsJson(
		'GET',
		'sandbox.wompi.co',
		'/v1/transactions/' + encodeURIComponent(id),
		{
			authorization: 'Bearer ' + key,
		},
		null
	);
	const data = tx.data || {};
	const linkId = String(data.payment_link_id || '');
	let reference = '';
	if (/^[A-Za-z0-9_-]{4,80}$/.test(linkId)) {
		const link = await httpsJson(
			'GET',
			'sandbox.wompi.co',
			'/v1/payment_links/' + encodeURIComponent(linkId),
			{
				authorization: 'Bearer ' + key,
			},
			null
		);
		reference = String((link.data && link.data.sku) || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 16);
	}
	const status = String(data.status || '');
	return {
		paid: status === 'APPROVED',
		pending: status === 'PENDING',
		provider: 'wompi',
		sessionId: id,
		linkId,
		reference,
		amount: Number(data.amount_in_cents) || 0,
		currency: 'COP',
	};
}

async function inspectMercadoPago(options) {
	const token = String(options.mercadoPagoToken || '');
	const id = String(options.sessionId || '');
	if (!/^TEST-[A-Za-z0-9_-]{20,}$/.test(token)) {
		const error = new Error('A Mercado Pago test access token is not set. No charge was made.');
		error.status = 503;
		throw error;
	}
	if (!/^\d{1,20}$/.test(id)) {
		const error = new Error('That payment is not a Mercado Pago test payment.');
		error.status = 400;
		throw error;
	}
	const payment = await httpsJson(
		'GET',
		'api.mercadopago.com',
		'/v1/payments/' + id,
		{
			authorization: 'Bearer ' + token,
		},
		null
	);
	const status = String(payment.status || '');
	return {
		paid: status === 'approved' && payment.live_mode === false,
		pending: status === 'pending' || status === 'in_process',
		provider: 'mercadopago',
		sessionId: id,
		linkId: '',
		reference: String(payment.external_reference || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 16),
		amount: Number(payment.transaction_amount) || 0,
		currency: String(payment.currency_id || 'COP'),
	};
}

function testKeyMatches(given, expected) {
	const a = Buffer.from(String(given || ''));
	const b = Buffer.from(String(expected || ''));
	return b.length >= 24 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function paypalCredentials(options) {
	const id = String((options && options.paypalClientId) || '');
	const secret = String((options && options.paypalSecret) || '');
	const mode = options && options.paypalMode === 'live' ? 'live' : 'sandbox';
	if (!/^[A-Za-z0-9_-]{20,120}$/.test(id) || !/^[A-Za-z0-9_-]{20,120}$/.test(secret)) {
		const error = new Error('PayPal is not set up on the server. No charge was made.');
		error.status = 503;
		throw error;
	}
	return { id, secret, mode, host: mode === 'live' ? 'api-m.paypal.com' : 'api-m.sandbox.paypal.com' };
}

function paypalRequest(method, hostname, path, headers, body) {
	if (hostname !== 'api-m.paypal.com' && hostname !== 'api-m.sandbox.paypal.com') {
		const error = new Error('PayPal is not available. No charge was made.');
		error.status = 502;
		return Promise.reject(error);
	}
	const payload = body && typeof body === 'object' ? JSON.stringify(body) : String(body || '');
	const fallback = 'PayPal refused the checkout. No charge was made.';
	return new Promise((resolve, reject) => {
		const req = https.request(
			{
				hostname,
				path,
				method,
				headers: Object.assign(
					{
						accept: 'application/json',
						'user-agent': 'CarlosMunozReview/1.0',
						'content-length': Buffer.byteLength(payload),
					},
					payload && typeof body === 'object' ? { 'content-type': 'application/json' } : {},
					headers || {}
				),
			},
			(res) => {
				const chunks = [];
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('end', () => {
					let parsed = {};
					try {
						parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
					} catch (error) {
						parsed = {};
					}
					resolve({ status: res.statusCode || 500, body: parsed });
				});
			}
		);
		req.setTimeout(12000, () => req.destroy(new Error(fallback)));
		req.on('error', () => {
			const failure = new Error(fallback);
			failure.status = 502;
			reject(failure);
		});
		if (payload) req.write(payload);
		req.end();
	});
}

let paypalTokens = {};

async function paypalAccessToken(creds) {
	const key = creds.mode + ':' + creds.id;
	const cached = paypalTokens[key];
	if (cached && cached.until > Date.now() + 60000) return cached.token;
	const basic = Buffer.from(creds.id + ':' + creds.secret).toString('base64');
	const response = await paypalRequest(
		'POST',
		creds.host,
		'/v1/oauth2/token',
		{
			authorization: 'Basic ' + basic,
			'content-type': 'application/x-www-form-urlencoded',
		},
		'grant_type=client_credentials'
	);
	const token = response.body && response.body.access_token;
	if (response.status >= 400 || !token) {
		const error = new Error('PayPal refused the checkout. No charge was made.');
		error.status = 502;
		throw error;
	}
	paypalTokens[key] = { token, until: Date.now() + (Number(response.body.expires_in) || 300) * 1000 };
	return token;
}

async function startPayPal(options, purpose) {
	const creds = paypalCredentials(options);
	const token = await paypalAccessToken(creds);
	const priced = chargedUsd(options);
	const reference = String(options.reference || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 16);
	const created = await paypalRequest(
		'POST',
		creds.host,
		'/v2/checkout/orders',
		{
			authorization: 'Bearer ' + token,
			'content-type': 'application/json',
			'paypal-request-id': reference,
		},
		{
			intent: 'CAPTURE',
			purchase_units: [
				{
					custom_id: reference,
					description: productName(purpose, purpose === 'cases' ? priced.layers : priced.frameworks, priced),
					amount: { currency_code: 'USD', value: priced.usd.toFixed(2) },
				},
			],
			payment_source: {
				paypal: {
					experience_context: {
						brand_name: 'QA-lab URL Review',
						shipping_preference: 'NO_SHIPPING',
						user_action: 'PAY_NOW',
						return_url: options.successUrl,
						cancel_url: options.cancelUrl,
					},
				},
			},
		}
	);
	const links = (created.body && created.body.links) || [];
	const approve = links.find((link) => link.rel === 'payer-action') || links.find((link) => link.rel === 'approve');
	const checkoutHost = creds.mode === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com';
	const url = checkoutUrl(approve && approve.href, [checkoutHost]);
	const id = String((created.body && created.body.id) || '');
	if (created.status >= 400 || !url || !/^[A-Z0-9]{10,22}$/.test(id)) {
		const error = new Error('PayPal did not return a checkout. No charge was made.');
		error.status = 502;
		throw error;
	}
	return { url, id, provider: 'paypal', currency: 'USD', amount: priced.usd, reference };
}

function paypalPaid(order) {
	const unit = (order.purchase_units || [])[0] || {};
	const captures = (unit.payments && unit.payments.captures) || [];
	const capture = captures[0] || {};
	const value = String((capture.amount && capture.amount.value) || '');
	const currency = String((capture.amount && capture.amount.currency_code) || '');
	const amount = Number(value);
	const captured = capture.status === 'COMPLETED';
	const paid = order.status === 'COMPLETED' && captured && currency === 'USD' && priceMatches(amount);
	const payer = order.payer || {};
	const payerName = [payer.name && payer.name.given_name, payer.name && payer.name.surname].filter(Boolean).join(' ');
	return {
		paid,
		captured,
		payerEmail: String(payer.email_address || '')
			.trim()
			.toLowerCase()
			.slice(0, 120),
		payerName: payerName.slice(0, 120),
		captureId: String(capture.id || '')
			.replace(/[^A-Z0-9]/g, '')
			.slice(0, 22),
		capturedAmount: captured && Number.isFinite(amount) ? amount : 0,
		capturedCurrency: currency,
		pending: !paid && !captured && (order.status === 'APPROVED' || order.status === 'PAYER_ACTION_REQUIRED'),
		reference: String(unit.custom_id || capture.custom_id || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 16),
		amount: paid ? amount : 0,
	};
}

// The order and capture an event is about. Refund events carry the refund; its "up" link names the capture.
function paypalEventIds(event) {
	const type = String((event && event.event_type) || '');
	const resource = (event && event.resource) || {};
	const clean = (value) =>
		String(value || '')
			.replace(/[^A-Z0-9]/g, '')
			.slice(0, 22);
	const related = (resource.supplementary_data && resource.supplementary_data.related_ids) || {};
	let orderId = '';
	let captureId = '';
	if (type.indexOf('CHECKOUT.ORDER.') === 0) {
		orderId = clean(resource.id);
	} else if (type === 'PAYMENT.CAPTURE.REFUNDED') {
		const up = (resource.links || []).find((link) => link.rel === 'up' && /\/captures\//.test(String(link.href || '')));
		captureId = up ? clean(String(up.href).split('/captures/')[1]) : '';
		orderId = clean(related.order_id);
	} else if (type.indexOf('PAYMENT.CAPTURE.') === 0) {
		captureId = clean(resource.id);
		orderId = clean(related.order_id);
	} else if (type.indexOf('CUSTOMER.DISPUTE.') === 0) {
		const tx = (resource.disputed_transactions || [])[0] || {};
		captureId = clean(tx.seller_transaction_id);
	}
	const dispute = type.indexOf('CUSTOMER.DISPUTE.') === 0;
	return {
		type,
		orderId: /^[A-Z0-9]{10,22}$/.test(orderId) ? orderId : '',
		captureId: /^[A-Z0-9]{10,22}$/.test(captureId) ? captureId : '',
		disputeId: dispute
			? String(resource.dispute_id || '')
					.replace(/[^A-Za-z0-9-]/g, '')
					.slice(0, 40)
			: '',
		disputeStatus: dispute ? String(resource.status || '').slice(0, 40) : '',
		disputeOutcome: dispute
			? String((resource.dispute_outcome && resource.dispute_outcome.outcome_code) || '').slice(0, 60)
			: '',
		refundAmount:
			type === 'PAYMENT.CAPTURE.REFUNDED' ? Number((resource.amount && resource.amount.value) || 0) || 0 : 0,
	};
}

async function verifyPayPalWebhook(options, headers, event) {
	const webhookId = String((options && options.webhookId) || '');
	const h = headers || {};
	if (
		!/^[A-Z0-9]{10,40}$/.test(webhookId) ||
		!h['paypal-transmission-id'] ||
		!h['paypal-transmission-sig'] ||
		!event ||
		typeof event !== 'object'
	)
		return false;
	const creds = paypalCredentials(options);
	const token = await paypalAccessToken(creds);
	const response = await paypalRequest(
		'POST',
		creds.host,
		'/v1/notifications/verify-webhook-signature',
		{
			authorization: 'Bearer ' + token,
			'content-type': 'application/json',
		},
		{
			auth_algo: String(h['paypal-auth-algo'] || ''),
			cert_url: String(h['paypal-cert-url'] || ''),
			transmission_id: String(h['paypal-transmission-id'] || ''),
			transmission_sig: String(h['paypal-transmission-sig'] || ''),
			transmission_time: String(h['paypal-transmission-time'] || ''),
			webhook_id: webhookId,
			webhook_event: event,
		}
	);
	return response.status < 400 && response.body && response.body.verification_status === 'SUCCESS';
}

async function paypalCapture(options, captureId) {
	const id = String(captureId || '');
	if (!/^[A-Z0-9]{10,22}$/.test(id)) return null;
	const creds = paypalCredentials(options);
	const token = await paypalAccessToken(creds);
	const response = await paypalRequest(
		'GET',
		creds.host,
		'/v2/payments/captures/' + id,
		{ authorization: 'Bearer ' + token },
		''
	);
	if (response.status >= 400 || !response.body) return null;
	const related = (response.body.supplementary_data && response.body.supplementary_data.related_ids) || {};
	return {
		captureId: id,
		orderId: String(related.order_id || '')
			.replace(/[^A-Z0-9]/g, '')
			.slice(0, 22),
		status: String(response.body.status || ''),
	};
}

async function inspectPayPal(options) {
	const creds = paypalCredentials(options);
	const id = String(options.sessionId || '');
	if (!/^[A-Z0-9]{10,22}$/.test(id)) {
		const error = new Error('That payment is not a PayPal order.');
		error.status = 400;
		throw error;
	}
	const token = await paypalAccessToken(creds);
	let response = await paypalRequest(
		'POST',
		creds.host,
		'/v2/checkout/orders/' + id + '/capture',
		{
			authorization: 'Bearer ' + token,
			'content-type': 'application/json',
			'paypal-request-id': 'cap-' + id,
		},
		{}
	);
	if (response.status >= 400) {
		response = await paypalRequest(
			'GET',
			creds.host,
			'/v2/checkout/orders/' + id,
			{
				authorization: 'Bearer ' + token,
			},
			''
		);
	}
	if (response.status >= 400 || !response.body) {
		const error = new Error('PayPal has not confirmed this payment. No charge was recorded here.');
		error.status = 402;
		throw error;
	}
	const result = paypalPaid(response.body);
	return {
		paid: result.paid,
		pending: result.pending,
		captured: result.captured,
		payerEmail: result.payerEmail,
		payerName: result.payerName,
		captureId: result.captureId,
		capturedAmount: result.capturedAmount,
		capturedCurrency: result.capturedCurrency,
		provider: 'paypal',
		sessionId: id,
		linkId: '',
		reference: result.reference,
		amount: result.amount,
		currency: 'USD',
	};
}

async function inspectPayment(options) {
	const provider = paymentProvider(options && options.provider);
	if (provider !== 'paypal') {
		const error = new Error('PayPal is the payment method for this review. No charge was recorded.');
		error.status = 400;
		throw error;
	}
	return inspectPayPal(options);
}

// Run-diff baseline (#3483): same account + host, most recent prior full crawl within 90 days; soft previews never count.
const HISTORY_DAYS = 90;
const HISTORY_MS = HISTORY_DAYS * 86400000;

function priorRunAt(row) {
	return Date.parse((row && row.report && row.report.fetchedAt) || (row && row.createdAt) || '');
}

function priorRunEligible(row, report, now) {
	if (!row || !row.report || !report || !report.host) return false;
	if (row.softPreview === true || row.report.softPreview === true) return false;
	if (row.status === 'stopped') return false;
	if (!row.report.insights || !row.report.insights.score) return false;
	if (row.report.host !== report.host) return false;
	if (report.id && row.report.id === report.id) return false;
	const at = priorRunAt(row);
	if (!Number.isFinite(at)) return false;
	if ((Number(now) || Date.now()) - at > HISTORY_MS) return false;
	return true;
}

function pickPreviousRun(rows, report, now) {
	const when = Number(now) || Date.now();
	return (
		(rows || [])
			.filter((row) => priorRunEligible(row, report, when))
			.sort((a, b) => priorRunAt(b) - priorRunAt(a))[0] || null
	);
}

function compareRuns(previous, report) {
	const before = previous && previous.insights;
	const now = report && report.insights;
	if (!before || !now || !before.score || !now.score) return null;
	const open = (ins) =>
		new Map(
			(ins.findings || [])
				.filter((item) => item.verdict === 'fail' || item.verdict === 'risk')
				.map((item) => [item.key, item.title])
		);
	const was = open(before);
	const is = open(now);
	const fixed = [...was].filter(([key]) => !is.has(key)).map(([, title]) => title);
	const fresh = [...is].filter(([key]) => !was.has(key)).map(([, title]) => title);
	const areas = {};
	Object.keys(now.score.areas || {}).forEach((name) => {
		const old = (before.score.areas || {})[name];
		if (old) areas[name] = { before: old.score, now: now.score.areas[name].score };
	});
	return {
		previousId: previous.id || '',
		previousAt: previous.fetchedAt || '',
		before: before.score.overall || 0,
		now: now.score.overall || 0,
		areas,
		fixed: fixed.slice(0, 12),
		fixedCount: fixed.length,
		fresh: fresh.slice(0, 12),
		freshCount: fresh.length,
		still: [...is.keys()].filter((key) => was.has(key)).length,
		fixVerify: fixVerify.diff(previous, report),
	};
}

const FIELD_METRICS = {
	lcp: 'LARGEST_CONTENTFUL_PAINT_MS',
	inp: 'INTERACTION_TO_NEXT_PAINT',
	cls: 'CUMULATIVE_LAYOUT_SHIFT_SCORE',
	fcp: 'FIRST_CONTENTFUL_PAINT_MS',
	ttfb: 'EXPERIMENTAL_TIME_TO_FIRST_BYTE',
};

function summarizePageSpeed(data) {
	const lh = (data && data.lighthouseResult) || {};
	const perf = lh.categories && lh.categories.performance;
	if (!perf || typeof perf.score !== 'number')
		return { ok: false, error: (lh.runtimeError && lh.runtimeError.code) || 'no Lighthouse score' };
	const audits = lh.audits || {};
	const num = (id) =>
		audits[id] && typeof audits[id].numericValue === 'number'
			? Math.round(audits[id].numericValue * (id === 'cumulative-layout-shift' ? 1000 : 1)) /
				(id === 'cumulative-layout-shift' ? 1000 : 1)
			: null;
	const field = (exp, scope) => {
		if (!exp || !exp.metrics) return null;
		const out = { scope, overall: exp.overall_category || '' };
		Object.keys(FIELD_METRICS).forEach((key) => {
			const metric = exp.metrics[FIELD_METRICS[key]];
			if (metric && typeof metric.percentile === 'number')
				out[key] = {
					p75: key === 'cls' ? metric.percentile / 100 : metric.percentile,
					category: metric.category || '',
				};
		});
		return out.lcp || out.inp || out.cls ? out : null;
	};
	const page =
		data.loadingExperience && !data.loadingExperience.origin_fallback ? field(data.loadingExperience, 'page') : null;
	return {
		ok: true,
		strategy: 'mobile',
		score: Math.round(perf.score * 100),
		lab: {
			lcp: num('largest-contentful-paint'),
			fcp: num('first-contentful-paint'),
			tbt: num('total-blocking-time'),
			cls: num('cumulative-layout-shift'),
			si: num('speed-index'),
		},
		field: page || field(data.originLoadingExperience, 'origin'),
		bytes: num('total-byte-weight'),
		version: String(lh.lighthouseVersion || ''),
		fetchedAt: String(lh.fetchTime || ''),
	};
}

async function pageSpeed(url, key) {
	if (!key) return null;
	const api =
		'https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=' +
		encodeURIComponent(url) +
		'&key=' +
		encodeURIComponent(key);
	// One retry on 5xx or a network error (not on a timeout: the call already ran 90 s), none on 429 (the daily quota), and a breaker (#3838).
	let res;
	try {
		res = await resilience.resilientFetch(
			api,
			{},
			{
				retries: 1,
				baseMs: 1000,
				maxMs: 3000,
				timeoutMs: 90000,
				noRetryStatuses: [429],
				retryErrors: (error) => !resilience.isTimeout(error),
				breaker: resilience.breakers.pagespeed,
			}
		);
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		throw error;
	}
	if (!res.ok) return { ok: false, error: res.status === 429 ? 'the daily quota is used up' : 'status ' + res.status };
	return summarizePageSpeed(await res.json());
}

const CRUX_METRICS = {
	lcp: 'largest_contentful_paint',
	inp: 'interaction_to_next_paint',
	cls: 'cumulative_layout_shift',
};
const CRUX_FORMS = { phone: 'PHONE', desktop: 'DESKTOP' };

function cruxDate(date) {
	return date && date.year
		? date.year + '-' + String(date.month).padStart(2, '0') + '-' + String(date.day).padStart(2, '0')
		: '';
}

// Each point is the 28-day window ending on its date; a week without enough traffic comes back as null or "NaN".
function summarizeCruxHistory(data, scope) {
	const record = data && data.record;
	if (!record || !record.metrics) return null;
	const periods = record.collectionPeriods || [];
	const out = {
		scope,
		weeks: periods.length,
		from: cruxDate(periods.length && periods[0].lastDate),
		to: cruxDate(periods.length && periods[periods.length - 1].lastDate),
	};
	Object.keys(CRUX_METRICS).forEach((key) => {
		const metric = record.metrics[CRUX_METRICS[key]];
		const p75s = metric && metric.percentilesTimeseries && metric.percentilesTimeseries.p75s;
		if (!Array.isArray(p75s)) return;
		const series = p75s.map((value) =>
			value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)
		);
		if (series.some((value) => value !== null)) out[key] = series;
	});
	return out.lcp || out.inp || out.cls ? out : null;
}

async function cruxHistory(url, key) {
	if (!key) return null;
	const api = 'https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord?key=' + encodeURIComponent(key);
	// Retries 5xx with backoff (not 429: the quota), and pauses after repeated failures (#3838); a paused breaker
	// answers like a failed call. 404 stays "no history" (null) per form.
	const ask = async (target, scope) => {
		const res = await resilience.resilientFetch(
			api,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(Object.assign({ metrics: Object.values(CRUX_METRICS) }, target)),
			},
			{
				retries: 2,
				baseMs: 300,
				maxMs: 2000,
				maxRetryAfterMs: 3000,
				timeoutMs: 10000,
				noRetryStatuses: [429],
				breaker: resilience.breakers.crux,
			}
		);
		if (res.status === 404) return null;
		if (!res.ok) throw new Error(res.status === 429 ? 'the quota is used up' : 'status ' + res.status);
		return summarizeCruxHistory(await res.json(), scope);
	};
	const page = new URL(url);
	page.hash = '';
	const out = { ok: true };
	try {
		await Promise.all(
			Object.keys(CRUX_FORMS).map(async (form) => {
				out[form] =
					(await ask({ url: page.toString(), formFactor: CRUX_FORMS[form] }, 'page')) ||
					(await ask({ origin: page.origin, formFactor: CRUX_FORMS[form] }, 'origin'));
			})
		);
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		throw error;
	}
	return out;
}

const FILLER = 'loremipsumdolorsitametconsectetur';
const FROST_MARK = '\u2060';

function frostText(text) {
	const raw = String(text || '');
	if (raw.indexOf(FROST_MARK) !== -1) return raw;
	const mark = raw.search(/[.!?](\s|$)/);
	let cut = mark === -1 ? Math.max(28, Math.floor(raw.length * 0.36)) : mark + 1;
	if (cut > raw.length - 12) cut = Math.max(16, Math.floor(raw.length * 0.42));
	if (cut >= raw.length) return raw;
	let at = 0;
	// Each hidden word starts with an invisible mark, so the page blurs from there even in a shortened or split line.
	return (
		raw.slice(0, cut) +
		raw
			.slice(cut)
			.replace(/\S+/g, (word) => FROST_MARK + word.slice(1).replace(/\S/g, () => FILLER[at++ % FILLER.length]))
	);
}

// Same rule as fadeCut in js/qa-review.js: lines under four words stay readable on the page.
function frostAll(value) {
	if (typeof value === 'string') return value.trim().split(/\s+/).length < 4 ? value : frostText(value);
	if (Array.isArray(value)) return value.map(frostAll);
	if (value && typeof value === 'object') {
		const out = {};
		Object.keys(value).forEach((key) => {
			out[key] = frostAll(value[key]);
		});
		return out;
	}
	return value;
}

// Shared and unpaid opens keep overall + six area scores (numbers) and one teaser finding in the clear (#3477):
// its title, evidence and fix stay readable so a colleague sees why the score dropped. Everything else frosts.
function teaserFinding(findings) {
	const list = findings || [];
	return (
		list
			.filter((item) => item.verdict === 'fail' || item.verdict === 'risk')
			.sort((a, b) => (a.rank || 999) - (b.rank || 999))[0] ||
		list[0] ||
		null
	);
}

// Ephemeral Local Fix Pack on the client payload only — never written to Firestore (#5188).
function attachLocalFixPack(report, lang) {
	if (!report || typeof report !== 'object') return report;
	const findings = (report.insights && report.insights.findings) || [];
	if (!findings.some((row) => row && /^local-/.test(String(row.key || '')))) return report;
	const facts = localFixPack.factsFromReport(report) || {};
	const pack = localFixPack.buildFixPack({
		host: report.host,
		facts,
		findings,
		lang: String(lang || (report.observed && report.observed.lang) || 'en').slice(0, 2),
	});
	return Object.assign({}, report, { localFixPack: pack });
}

function mayAttachLocalFixPack(meta) {
	const row = meta && typeof meta === 'object' ? meta : {};
	if (row.paid === true || row.free === true) return true;
	return Array.isArray(row.addons) && row.addons.indexOf('local-fixpack') !== -1;
}

function attachLocalFixPackForAccess(report, lang, meta) {
	return mayAttachLocalFixPack(meta) ? attachLocalFixPack(report, lang) : report;
}

// The page blurs a free report with CSS, so a paid reopen sends only this copy:
// the readable opening of every line in every section, filler for the rest, and no fix-kit files.
// The top case stays whole, with what its script needs, as the sample the page shows in full; a comparison column passes { sample: false }.
function previewReport(report, options) {
	const copy = JSON.parse(JSON.stringify(report || {}));
	delete copy.targeted;
	const cases = copy.cases || [];
	const top = options && options.sample === false ? null : cases.shift();
	cases.forEach((item) => {
		item.title = frostText(item.title);
		item.why = frostText(item.why);
		delete item.msg;
		['steps', 'expected', 'script', 'scripts', 'data', 'selectors', 'check'].forEach((key) => {
			delete item[key];
		});
	});
	(copy.alerts || []).forEach((item) => {
		item.title = frostText(item.title);
		item.detail = frostText(item.detail);
	});
	const ins = copy.insights || {};
	if (Array.isArray(ins.findings)) {
		ins.findings = ins.findings.filter(
			(item) =>
				!/^sec-(kev|osv|drop|feodo|breach-news|cert-anomaly|targeted|dmarc-data|tlsrpt-data)$/.test(
					String((item && item.key) || '')
				)
		);
	}
	// Comparison columns pass { sample: false }: every finding frosts. Shared single-report opens keep one teaser (#3477).
	const teaser = options && options.sample === false ? null : teaserFinding(ins.findings);
	const teaserId = teaser && (teaser.id || teaser.key);
	const teaserKeep = teaser
		? { title: teaser.title, evidence: teaser.evidence, fix: teaser.fix, msg: teaser.msg }
		: null;
	// Evidence and fix values would carry what the frost hides, so those read the frosted English; titles stay whole
	// except the teaser finding, which keeps evidence and fix so shared links still show the top gap (#3477).
	(ins.findings || []).forEach((item) => {
		const isTeaser = teaserId && (item.id === teaserId || item.key === teaserId);
		if (isTeaser) item.teaser = true;
		else {
			item.evidence = frostText(item.evidence);
			item.fix = frostText(item.fix);
		}
		if (item.msg && item.msg.title) item.msg = { title: item.msg.title };
		else delete item.msg;
	});
	((ins.seo && ins.seo.indexability) || []).forEach((row) => {
		delete row.reasonMsg;
	});
	if (ins.fixkit) {
		const kit = ins.fixkit;
		ins.fixkit = {
			hosting: kit.hosting || '',
			csp: frostText(kit.csp),
			headers: (kit.headers || []).map((row) => ({ name: row && row.name, missing: !!(row && row.missing) })),
			dns: (kit.dns || []).map((row) => ({ type: row && row.type })),
			jsonLd: !!kit.jsonLd,
			llmsTxt: !!kit.llmsTxt,
			securityTxt: !!kit.securityTxt,
		};
	}
	if (copy.watch) copy.watch = watchCases.preview(copy.watch);
	// The comparison names the asker's own site and its open problems, so a shared link must not carry it.
	delete copy.compare;
	// Soft preview and anonymous share must not show run-to-run deltas (#3483 D3).
	delete copy.history;
	delete copy.localCategoryPanel;
	const frosted = frostAll(copy);
	if (teaserKeep && frosted.insights && frosted.insights.findings) {
		const hit = frosted.insights.findings.find((item) => item.teaser);
		if (hit) {
			hit.title = teaserKeep.title;
			hit.evidence = teaserKeep.evidence;
			hit.fix = teaserKeep.fix;
			if (teaserKeep.msg && teaserKeep.msg.title) hit.msg = { title: teaserKeep.msg.title };
		}
	}
	if (top) frosted.cases.unshift(Object.assign(top, { sample: true }));
	frosted.preview = true;
	return frosted;
}

module.exports = {
	privacyCheck,
	outboundLink,
	outboundKind,
	checkOutbound,
	siteKey,
	requestDirect,
	MAX_HEADER_BYTES,
	decodeBody,
	actionLink,
	domainCases,
	HISTORY_DAYS,
	priorRunEligible,
	pickPreviousRun,
	compareRuns,
	testKeyMatches,
	pageSpeed,
	summarizePageSpeed,
	cruxHistory,
	summarizeCruxHistory,
	webRisk,
	placesSearch: localProfile.placesSearch,
	domainFacts,
	readRdap,
	mtaStsPolicy,
	TERMS_VERSION,
	PREVIOUS_TERMS_VERSION,
	PRICE_USD,
	PRICE_PER_FRAMEWORK,
	EXTRA_FRAMEWORK_USD,
	FIXLIST_CENTS,
	LOCAL_FIXPACK_CENTS,
	DEEP_CENTS,
	priceForFixList,
	priceForLocalFixPack,
	priceForDeep,
	COMPARE_CENTS,
	PASS_CENTS,
	FULL_STACK_CENTS,
	FULL_STACK_BUNDLES,
	MAX_COMPETITORS,
	centsForIndex,
	scheduleCents,
	itemCents,
	unitCents,
	floorCents,
	creditFor,
	priceFor,
	priceForBundle,
	bundleOf,
	normalizeBundle,
	priceForReport,
	priceForFix,
	productName,
	priceForLayers,
	priceForScope,
	priceForRun,
	priceForCompare,
	chargedUsd,
	priceMatches,
	paypalPaid,
	paypalEventIds,
	verifyPayPalWebhook,
	paypalCapture,
	paypalCredentials,
	paypalAccessToken,
	previewReport,
	attachLocalFixPack,
	mayAttachLocalFixPack,
	attachLocalFixPackForAccess,
	localSummary,
	frostText,
	priceForCredentials,
	priceForPass,
	priceForPassExtras,
	passExtraCredit,
	priceForAlerts,
	normalizeFrameworks,
	normalizeLayers,
	normalizeScope,
	normalizePageLang,
	sectionPrefix,
	underSection,
	sitemapCandidates,
	pagesFound,
	PAGE_LANGS,
	PAGE_CHOICES,
	DEPTH_CHOICES,
	INCLUDED_PAGES,
	INCLUDED_DEPTH,
	SOFT_PREVIEW_PAGES,
	SOFT_PREVIEW_DEPTH,
	SOFT_PREVIEW_MS,
	SOFT_PREVIEW_RETAIN_MS,
	LAYERS,
	REASONS,
	FRAMEWORKS,
	SPECIALIST_TOOLS,
	normalizeTools,
	toolsForCharge,
	RETAIN_MS,
	PAYMENT_YEARS,
	paymentExpireAt,
	preformatUrl,
	validateIntake,
	validateSoftPreview,
	landingSource,
	experimentArmFromQuery,
	agencyHostFromQuery,
	screenIntake,
	screenSoftPreview,
	emailCanReceive,
	mailboxMatchesHost,
	ownerProof,
	siteProven,
	proveOwner,
	fetchHomepage,
	emailSyntax,
	registrable,
	registryDomain,
	ownerContacts,
	emailsInText,
	visibleText,
	fetchExtra,
	webSearch,
	webSearchOrNull,
	parseMentions,
	humanCheck,
	createCheckout,
	readCheckout,
	paymentChoice,
	payPage,
	paymentProvider,
	copQuote,
	startCheckout,
	inspectPayment,
	judgeAttempts,
	standingFor,
	unpaidGates,
	reviewTarget,
	journeys,
	toolsForPage,
	intakeRecord,
	localSummary,
	checksSummary,
	storable,
	analyzeHtml: inspect,
	challengeOf,
	dnsFacts,
	plainHttp,
	fetchPublic,
	MAX_REDIRECTS,
	probeRead,
	tcpOpen,
	tcpCheck,
	readSitemap,
	sitemapPaths,
	sitePaths,
	ipBlocked,
	hostBlocked,
	iconData,
	checkShareImage,
	assertPublic,
	normalizeUrl,
	pinnedLookup,
};
