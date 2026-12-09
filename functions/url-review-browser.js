/**
 * Browser pass for the URL review: one headless Chromium visit per page.
 * Records which tracking requests and cookies appear before a choice and after Reject,
 * runs axe-core, compares the HTML text with the rendered text, checks a phone width,
 * checks a tablet width, and keeps three small screenshots. The only click is a cookie banner's reject button.
 * It watches the canvas, WebGL, audio and font calls scripts make, and types a test address into one form field
 * without submitting; any request carrying that address is blocked, so nothing typed leaves the browser.
 * A separate "chat" job opens the site's chat and sends a fixed script; the caller sends it only with the owner's proof.
 */
const fs = require('fs');
const crypto = require('crypto');
const dns = require('dns').promises;
const http = require('http');
const net = require('net');
const { ipBlocked } = require('./url-review-ip');
const { legalLinks, LEGAL_ANY } = require('./url-review-legal');
const chatTalk = require('./url-review-chat-talk');
const har = require('./url-review-har');
const captureBundle = require('./url-review-capture-bundle');
const axtreeCdp = require('./url-review-axtree-cdp');
const consentJudge = require('./url-review-consent-judge');
const { registrable: siteOf } = require('./url-review-suffix');
const { summarizeOrigins } = require('./url-review-privacy-origins');
const {
	fromUrl: libraryFromUrl,
	fromContent: libraryFromContent,
	fromGlobals: libraryFromGlobals,
	PROBE: LIBRARY_PROBE,
} = require('./url-review-libraries');
const secretScan = require('./url-review-secrets');
const staging = require('./url-review-staging');
const stagingAccess = require('./url-review-staging-auth');

const AGENT_TAG = 'CarlosMunozReview/1.0 (+https://carlosandmunoz.com/qa-review.html)';
const NAV_MS = 20000;
// browseForReview in index.js waits longer than this, and reviewBrowser's 120 s timeout is longer still.
const BUDGET_MAX_MS = 110000;
const IDLE_MS = 5000;
const HTML_MAX = 2000000;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const VENDORS = [
	['Google Analytics', /(^|\.)(google-analytics\.com|analytics\.google\.com)$/],
	['Google Ads', /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com|googletagservices\.com)$/],
	['Google Tag Manager', /(^|\.)googletagmanager\.com$/],
	['Meta Pixel', /(^|\.)(facebook\.com|facebook\.net)$/],
	['LinkedIn Insight', /(^|\.)(px\.ads\.linkedin\.com|snap\.licdn\.com)$/],
	['TikTok Pixel', /(^|\.)analytics\.tiktok\.com$/],
	['Microsoft Clarity', /(^|\.)clarity\.ms$/],
	['Microsoft Ads', /(^|\.)bat\.bing\.com$/],
	['Hotjar', /(^|\.)(hotjar\.com|hotjar\.io)$/],
	['X Ads', /(^|\.)(ads-twitter\.com|analytics\.twitter\.com)$/],
	['Pinterest Tag', /(^|\.)ct\.pinterest\.com$/],
	['Reddit Pixel', /(^|\.)(alb\.reddit\.com|pixel-config\.reddit\.com)$/],
	['Snap Pixel', /(^|\.)tr\.snapchat\.com$/],
	['Yandex Metrica', /(^|\.)mc\.yandex\.(ru|com)$/],
	['Criteo', /(^|\.)(criteo\.com|criteo\.net)$/],
	['Taboola', /(^|\.)taboola\.com$/],
	['Outbrain', /(^|\.)outbrain\.com$/],
	['Quantcast', /(^|\.)(quantserve\.com|quantcount\.com)$/],
	['HubSpot', /(^|\.)(hs-analytics\.net|track\.hubspot\.com|hsadspixel\.net|hs-scripts\.com)$/],
	['Segment', /(^|\.)(api\.segment\.io|cdn\.segment\.com)$/],
	['Mixpanel', /(^|\.)(api-js\.mixpanel\.com|api\.mixpanel\.com)$/],
	['Amplitude', /(^|\.)(api2?\.amplitude\.com)$/],
	['Heap', /(^|\.)heapanalytics\.com$/],
	['FullStory', /(^|\.)(fullstory\.com|rs\.fullstory\.com)$/],
	['Mouseflow', /(^|\.)mouseflow\.com$/],
	['Smartlook', /(^|\.)(smartlook\.com|smartlook\.cloud)$/],
	['LogRocket', /(^|\.)(logrocket\.io|logrocket\.com|lr-ingest\.io|lr-in\.com|lr-in-prod\.com|lr-ingest\.com)$/],
	['Inspectlet', /(^|\.)inspectlet\.com$/],
	['Lucky Orange', /(^|\.)(luckyorange\.com|luckyorange\.net)$/],
	['Contentsquare', /(^|\.)(contentsquare\.net|contentsquare\.com)$/],
	['Adobe Analytics', /(\.omtrdc\.net|\.2o7\.net|(^|\.)demdex\.net)$/],
	['Siteimprove Analytics', /(^|\.)siteimproveanalytics\.(com|io)$/],
];
const RECORDERS = [
	'Hotjar',
	'FullStory',
	'Microsoft Clarity',
	'Mouseflow',
	'Smartlook',
	'LogRocket',
	'Inspectlet',
	'Lucky Orange',
	'Contentsquare',
];
const BOT_GUARDS =
	/(^|\.)(challenges\.cloudflare\.com|recaptcha\.net|hcaptcha\.com|perimeterx\.net|px-cdn\.net|px-cloud\.net|captcha-delivery\.com|datadome\.co|arkoselabs\.com|funcaptcha\.com|kasada\.io|incapsula\.com|imperva\.com|sift\.com|siftscience\.com|forter\.com|riskified\.com|signifyd\.com)$/;
// [name, request hosts, launcher, widget roots, AI chatbot]
const CHATS = [
	[
		'Intercom',
		/(^|\.)(intercom\.io|intercomcdn\.com|intercomassets\.com)$/,
		'.intercom-lightweight-app-launcher, .intercom-launcher, iframe[name=intercom-launcher-frame], iframe.intercom-launcher-frame',
		'#intercom-container, .intercom-lightweight-app, .intercom-app, #intercom-frame, iframe[name^=intercom]',
	],
	[
		'Drift',
		/(^|\.)(drift\.com|driftt\.com|driftcdn\.com)$/,
		'#drift-frame-controller, iframe#drift-widget, #drift-widget-container iframe',
		'#drift-frame-controller, #drift-frame-chat, #drift-widget-container',
	],
	[
		'Zendesk Messaging',
		/(^|\.)(zdassets\.com|zendesk\.com|zopim\.com|zopim\.io)$/,
		"iframe#launcher, iframe[title*='messaging window' i]",
		"iframe#launcher, iframe#webWidget, iframe[title*='messaging' i], iframe[name*=messaging i]",
	],
	[
		'HubSpot Chat',
		/(^|\.)usemessages\.com$/,
		'#hubspot-messages-iframe-container iframe',
		'#hubspot-messages-iframe-container',
	],
	[
		'Tawk.to',
		/(^|\.)(tawk\.to|tawk\.link|tawk\.help)$/,
		"iframe[title='chat widget' i], .tawk-min-container, .tawk-button",
		"iframe[title='chat widget' i], .tawk-min-container, .tawk-chat-panel",
	],
	[
		'Crisp',
		/(^|\.)(crisp\.chat|crisp\.im)$/,
		'.crisp-client [role=button], #crisp-chatbox [role=button]',
		'.crisp-client, #crisp-chatbox',
	],
	[
		'LiveChat',
		/(^|\.)(livechatinc\.com|livechat\.com|livechat-static\.com|lc\.chat)$/,
		'#chat-widget-minimized, #chat-widget-container iframe',
		'#chat-widget-container, #chat-widget',
	],
	[
		'Tidio',
		/(^|\.)(tidio\.co|tidiochat\.com)$/,
		'#tidio-chat-root #button-body, #tidio-chat-root button, #tidio-chat iframe, #tidio-chat-iframe',
		'#tidio-chat-root, #tidio-chat-iframe',
	],
	['Freshchat', /(^|\.)freshchat\.com$/, '#fc_frame, #fc_widget', '#fc_frame, #fc_push_frame'],
	[
		'Olark',
		/(^|\.)olark\.com$/,
		'#olark-show-button, .olark-launch-button, #olark-wrapper [role=button]',
		'#olark-wrapper, #olark-container, #olark-box-container, .olark-chatbox, #olark-chatkit, .ck-iframe',
	],
	[
		'Ada',
		/(^|\.)ada\.support$/,
		'#ada-button-frame, #ada-chat-button',
		'#ada-button-frame, #ada-chat-frame, #ada-entry',
	],
	[
		'Gorgias',
		/(^|\.)(gorgias\.chat|gorgias\.io|gorgias\.help)$/,
		'#gorgias-chat-container #chat-button, #chat-button',
		'#gorgias-chat-container',
	],
	[
		'Chatbase',
		/(^|\.)chatbase\.co$/,
		'#chatbase-bubble-button',
		'#chatbase-bubble-button, #chatbase-bubble-window',
		true,
	],
	['Voiceflow', /(^|\.)voiceflow\.com$/, '#voiceflow-chat', '#voiceflow-chat', true],
	[
		'Botpress',
		/(^|\.)(botpress\.cloud|bpcontent\.cloud)$/,
		'#bp-web-widget-container iframe, .bpFab, #fab-root',
		'#bp-web-widget-container, .bpWebchat, #fab-root, #webchat-root',
		true,
	],
	['Landbot', /(^|\.)landbot\.io$/, '.LandbotLivechat iframe, .LandbotPopup', '.LandbotLivechat, .LandbotPopup', true],
	['Kommunicate', /(^|\.)kommunicate\.io$/, '#kommunicate-widget-iframe', '#kommunicate-widget-iframe', true],
	['OpenAI API', /(^|\.)(api\.openai\.com|openai\.azure\.com)$/, '', '', true],
	['Anthropic API', /(^|\.)api\.anthropic\.com$/, '', '', true],
	['Gemini API', /(^|\.)generativelanguage\.googleapis\.com$/, '', '', true],
	['Mistral API', /(^|\.)api\.mistral\.ai$/, '', '', true],
	['Cohere API', /(^|\.)api\.cohere\.(ai|com)$/, '', '', true],
	['Groq API', /(^|\.)api\.groq\.com$/, '', '', true],
];
const CHAT_LAUNCHER =
	'[class*=launcher i], [id*=launcher i], [aria-label*=chat i], [title*=chat i], [id*=chat-widget i], [class*=chat-widget i], [id*=chatbot i], [class*=chatbot i]';
const CHAT_FRAME =
	'intercom|drift|launcher|webwidget|messaging|hubspot-messages|tawk|chat|tidio|fc_|olark|ada-|gorgias|botpress|landbot|kommunicate|voiceflow';
const CHAT_COOKIE =
	/^(intercom-|driftt?_|drift_|__zlcmid|ZD-|__zd|TawkConnectionTime|__tawkuuid|twk_|crisp-client|__lc_|__lc2_|lc_window_state|tidio_|messagesUtk|hblid|olfsk|wcsid|_okbk|_okdetect|_oklv|_okac|_okck|_ok$|gorgias|fc_|freshchat|chatbase|voiceflow|bp-|landbot|kommunicate)/i;
// CDN, load-balancer and bot-check cookies a chat host's edge sets; strictly necessary, so not the chat's own.
const INFRA_COOKIE =
	/^(__cf_bm|__cflb|_cfuvid|cf_clearance|cf_chl_|__cfruid|__cfwaitingroom|AWSALB|AWSELB|incap_ses_|visid_incap_|nlbi_|ak_bmsc|bm_sv|bm_sz|bm_mi|_abck|datadome)/i;
const TRACKING_COOKIE =
	/^(_ga|_gid|_gat|_gcl_|_fbp|_fbc|_uet|_clck|_clsk|_hj|_tt_|_ttp|_pin_|_scid|_rdt_|_ym|li_|bcookie|lidc|IDE$|test_cookie$|NID$|MUID$|ANONCHK$|_mkto_trk|hubspotutk|__hs|ajs_|mp_|amp_|_derived_epik|_parsely|s_cc$|s_sq$|AMCV_|demdex|nmstat$|siteimproveses$)/i;
const CONSENT_COOKIE =
	/^(OptanonConsent|OptanonAlertBoxClosed|CookieConsent|euconsent|didomi|cmplz_|cookieyes|uc_|_iub|osano|notice_|cookielawinfo|cookie_consent|cookieconsent|axeptio|borlabs|klaro|cookie-agreed|consent)/i;

const CMPS = [
	['OneTrust', '#onetrust-banner-sdk', '#onetrust-reject-all-handler'],
	[
		'Cookiebot',
		'#CybotCookiebotDialog',
		'#CybotCookiebotDialogBodyButtonDecline, #CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
	],
	['Didomi', '#didomi-notice, #didomi-popup', '#didomi-notice-disagree-button, .didomi-continue-without-agreeing'],
	['Usercentrics', '#usercentrics-root, #usercentrics-cmp-ui', ''],
	['Quantcast Choice', '.qc-cmp2-container', ''],
	['CookieYes', '.cky-consent-container', '.cky-btn-reject'],
	['Complianz', '.cmplz-cookiebanner', '.cmplz-deny'],
	['Termly', '#termly-code-snippet-support', '[data-tid=banner-decline]'],
	['iubenda', '#iubenda-cs-banner', '.iubenda-cs-reject-btn'],
	['Osano', '.osano-cm-window', '.osano-cm-denyAll'],
	['TrustArc', '#truste-consent-track, #consent_blackbar', '#truste-consent-required'],
	['Klaro', '.klaro .cookie-notice, .klaro .cookie-modal', '.klaro .cn-decline, .klaro .cm-btn-decline'],
	[
		'EU Cookie Compliance',
		'#sliding-popup, .eu-cookie-compliance-banner',
		'#sliding-popup .decline-button, #sliding-popup .eu-cookie-compliance-reject-button, #sliding-popup .eu-cookie-compliance-accept-only-neccesary-button',
	],
	['Borlabs', '#BorlabsCookieBox', '[data-cookie-refuse]'],
	['Axeptio', '#axeptio_overlay', '#axeptio_btn_dismiss'],
	['Google consent message', '.fc-consent-root', '.fc-cta-do-not-consent'],
	['Sourcepoint', "iframe[id^='sp_message_iframe']", ''],
];
// Saved reports and the report page read this value of consent.banner as a banner no known tool matched.
const UNNAMED_BANNER = 'A cookie banner';
const REJECT_TEXT =
	'^(reject|reject all|reject cookies|decline|decline all|deny|deny all|refuse|refuse all|disagree|rechazar|rechazar todo|rechazar todas|recusar|rejeitar|rejeitar todos|ablehnen|alle ablehnen|refuser|tout refuser|rifiuta|rifiuta tutto)\\b|\\b(only|just|solo|s[oó]lo|s[oó]|nur|seulement|uniquement|strict|strictly|apenas|somente|soltanto)(?![a-z]).{0,30}(neces|essential|essenz|required|requerid|erforderlich|n[oö]tig|notwendig|n[ée]cessaire)|\\b(necessary|essential|required)( cookies)? only\\b|continue without|continuar sin|continuer sans|weiter ohne|continua senza|continuar sem';

let axeSource = '';
function axeScript() {
	if (!axeSource) axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
	return axeSource;
}

function blockedHost(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch (error) {
		return true;
	}
	if (url.protocol === 'data:' || url.protocol === 'blob:') return false;
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
	const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
	if (
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host.endsWith('.internal') ||
		host === 'metadata' ||
		host.endsWith('.local')
	)
		return true;
	return net.isIP(host) ? ipBlocked(host) : /^[\d.]+$|:/.test(host);
}

// The address a host may be reached at, or "" when it is internal, points at an internal address, or does not resolve.
async function publicAddress(host, lookup = dns.lookup) {
	const name = String(host || '')
		.replace(/^\[|\]$/g, '')
		.toLowerCase();
	if (!name || blockedHost('https://' + (net.isIP(name) === 6 ? '[' + name + ']' : name) + '/')) return '';
	if (net.isIP(name)) return name;
	const list = await Promise.resolve()
		.then(() => lookup(name, { all: true, verbatim: true }))
		.catch(() => []);
	return list.length && !list.some((row) => ipBlocked(row.address)) ? list[0].address : '';
}

const RESOLVED_MS = 60000;
const resolved = new Map();
function privateAddress(host) {
	const hit = resolved.get(host);
	if (hit && Date.now() - hit.at < RESOLVED_MS) return hit.blocked;
	const blocked = publicAddress(host).then((ip) => !ip);
	resolved.set(host, { at: Date.now(), blocked });
	return blocked;
}

// Chromium resolves names itself, so a host could pass the check above and then answer Chromium with an internal
// address. Every request goes through this proxy instead: it resolves the name once and connects to the address it checked.
async function guard(lookup = dns.lookup) {
	const sockets = new Set();
	const track = (sock) => {
		sockets.add(sock);
		sock.on('close', () => sockets.delete(sock));
	};
	const server = http.createServer(async (req, res) => {
		let url = null;
		try {
			url = new URL(req.url);
		} catch (error) {
			url = null;
		}
		const ip = url && url.protocol === 'http:' ? await publicAddress(url.hostname, lookup) : '';
		if (!ip) {
			res.writeHead(403).end();
			return;
		}
		const headers = { ...req.headers };
		delete headers['proxy-connection'];
		delete headers['proxy-authorization'];
		const out = http.request(
			{
				host: ip,
				port: Number(url.port) || 80,
				path: url.pathname + url.search,
				method: req.method,
				headers,
				setHost: false,
			},
			(up) => {
				res.writeHead(up.statusCode, up.rawHeaders);
				up.pipe(res);
			}
		);
		out.on('error', () => res.destroy());
		req.pipe(out);
	});
	server.on('connection', track);
	server.on('connect', async (req, sock, head) => {
		sock.on('error', () => sock.destroy());
		const [, host, port] = String(req.url).match(/^\[?([^\]]*?)\]?:(\d{1,5})$/) || [];
		const ip = host ? await publicAddress(host, lookup) : '';
		if (!ip) {
			sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
			return;
		}
		const up = net.connect(Number(port), ip, () => {
			sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
			if (head && head.length) up.write(head);
			up.pipe(sock);
			sock.pipe(up);
		});
		track(up);
		up.on('error', () => sock.destroy());
		sock.on('close', () => up.destroy());
	});
	await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
	server.unref();
	return {
		port: server.address().port,
		close: () => {
			server.close();
			sockets.forEach((sock) => sock.destroy());
		},
	};
}

function vendorOf(host) {
	const found = VENDORS.find((row) => row[1].test(host));
	return found ? found[0] : '';
}

function chatOf(host) {
	const found = CHATS.find((row) => row[1].test(String(host || '').toLowerCase()));
	return found ? { name: found[0], launcher: found[2], root: found[3], ai: !!found[4] } : null;
}

// Hosts recorded in the browser, folded into one row per chat with what it cost the start page.
function chatsFrom(hosts, scripts) {
	const rows = new Map();
	(hosts || []).forEach((item) => {
		const hit = chatOf(item.host);
		if (!hit) return;
		const row = rows.get(hit.name) || { name: hit.name, ai: hit.ai, hosts: [], requests: 0, bytes: 0, ms: 0 };
		if (row.hosts.indexOf(item.host) === -1 && row.hosts.length < 4) row.hosts.push(item.host);
		row.requests += item.requests || 0;
		row.bytes += item.bytes || 0;
		rows.set(hit.name, row);
	});
	Object.entries(scripts || {}).forEach(([host, ms]) => {
		const hit = chatOf(host);
		if (hit && rows.has(hit.name)) rows.get(hit.name).ms += Math.round(ms) || 0;
	});
	return [...rows.values()].sort((a, b) => b.bytes - a.bytes || b.requests - a.requests);
}

// A target counts as covered when the launcher is the top element over it, or, when that could not be read, when it hides a fifth of it.
function coveredBy(box, targets) {
	if (!box || !(box.w > 0) || !(box.h > 0)) return [];
	return (targets || []).filter((target) => {
		const r = target.rect || {};
		if (!(r.w > 0) || !(r.h > 0)) return false;
		const w = Math.min(box.x + box.w, r.x + r.w) - Math.max(box.x, r.x);
		const h = Math.min(box.y + box.h, r.y + r.h) - Math.max(box.y, r.y);
		if (w <= 0 || h <= 0) return false;
		const share = (w * h) / (r.w * r.h);
		if (target.under === true || target.under === false) return target.under && share >= 0.1;
		return share >= 0.2;
	});
}

function trim(text, max) {
	const value = String(text == null ? '' : text)
		.replace(/\s+/g, ' ')
		.trim();
	return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

function plural(count, one, many) {
	return count + ' ' + (count === 1 ? one : many || one + 's');
}

function shortUrl(raw) {
	try {
		const url = new URL(raw);
		return trim(url.host + url.pathname, 120);
	} catch (error) {
		return trim(raw, 120);
	}
}

function pathOf(raw) {
	try {
		const url = new URL(raw);
		return url.pathname + url.search;
	} catch (error) {
		return String(raw || '');
	}
}

function words(text) {
	return (String(text || '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
}

// The second branch of each block regex takes an unclosed start tag and the rest of the text and keeps it as it is,
// so later starts do not each rescan to the end (#3965).
const blankBlock = (block, open) => (open ? block : ' ');

function htmlText(html) {
	return String(html || '')
		.replace(/<script\b[\s\S]*?<\/script>|(<script\b)[\s\S]*/gi, blankBlock)
		.replace(/<style\b[\s\S]*?<\/style>|(<style\b)[\s\S]*/gi, blankBlock)
		.replace(/<template\b[\s\S]*?<\/template>|(<template\b)[\s\S]*/gi, blankBlock)
		.replace(/<noscript\b[\s\S]*?<\/noscript>|(<noscript\b)[\s\S]*/gi, blankBlock)
		.replace(/<!--[\s\S]*?-->|(<!--)[\s\S]*/g, blankBlock)
		.replace(/<[^>]+>|(<[^>]*$)/g, blankBlock)
		.replace(/&nbsp;|&#160;/gi, ' ')
		.replace(/&[a-z#0-9]+;/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

// Same result as text.replace(/^.*?requested an insecure \w+ '([^']+)'.*$/i, "$1") as a scan (#3965): the first such
// phrase on the first line whose quoted value is not empty and whose closing quote has no line break after it.
function insecureTarget(text) {
	const s = String(text);
	const firstBreak = s.search(/[\n\r\u2028\u2029]/);
	const lineEnd = firstBreak < 0 ? s.length : firstBreak;
	let lastBreak = -1;
	for (let i = s.length - 1; i >= 0 && lastBreak < 0; i -= 1) if ('\n\r\u2028\u2029'.includes(s[i])) lastBreak = i;
	const phrase = /requested an insecure \w+ '/gi;
	let m;
	while ((m = phrase.exec(s)) && m.index < lineEnd) {
		const close = s.indexOf("'", phrase.lastIndex);
		if (close < 0) break;
		if (close > phrase.lastIndex && close > lastBreak) return s.slice(phrase.lastIndex, close);
	}
	return s;
}

function normal(text) {
	return String(text || '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

function recorder(pageHttps, readLibraries) {
	const state = {
		phase: 'before',
		vendors: {},
		chats: {},
		wires: new Map(),
		libs: new Map(),
		secrets: [],
		reads: [],
		errors: [],
		errorCount: 0,
		failed: [],
		failedCount: 0,
		mixed: [],
		requests: 0,
		bytes: 0,
		hosts: new Set(),
		canaries: [],
		typed: [],
	};
	state.thirdParty = { scripts: new Set(), frames: new Set() };
	const subFrame = (req) => {
		try {
			return !!req.frame().parentFrame();
		} catch (error) {
			return false;
		}
	};
	const addLib = (row) => {
		const key = row.name + '@' + row.version;
		if (!state.libs.has(key) && state.libs.size < 20) state.libs.set(key, row);
	};
	const vendorRow = (phase, name) => {
		const bucket = state.vendors[phase] || (state.vendors[phase] = {});
		return bucket[name] || (bucket[name] = { name, loads: 0, hits: 0, denied: 0, signals: [] });
	};
	const chatRow = (phase, host) => {
		const bucket = state.chats[phase] || (state.chats[phase] = {});
		return bucket[host] || (bucket[host] = { host, requests: 0, bytes: 0 });
	};
	return {
		state,
		wire(id, raw) {
			let host = '';
			try {
				host = new URL(raw).hostname;
			} catch (error) {
				return;
			}
			if (chatOf(host)) state.wires.set(id, chatRow(state.phase, host));
		},
		done(id, bytes) {
			if (state.phase === 'before') state.bytes += Math.max(0, Math.round(bytes) || 0);
			const row = state.wires.get(id);
			if (!row) return;
			row.bytes += Math.max(0, Math.round(bytes) || 0);
			state.wires.delete(id);
		},
		chats(phase, scripts) {
			return chatsFrom(Object.values(state.chats[phase] || {}), scripts);
		},
		// True when the request carries a typed test address, which the caller then blocks.
		typed(req) {
			if (!state.canaries.length) return false;
			const body = req.url() + ' ' + (req.postData() || '');
			for (const canary of state.canaries) {
				const form = canary.forms.find((row) => body.includes(row[1]));
				if (!form) continue;
				let host = '';
				try {
					host = new URL(req.url()).hostname;
				} catch (error) {
					host = '';
				}
				if (!state.typed.some((row) => row.host === host && row.phase === canary.phase) && state.typed.length < 12)
					state.typed.push({ host, how: form[0], phase: canary.phase });
				return true;
			}
			return false;
		},
		// Script banners still being read are given a few seconds, then the list is closed.
		async libraries(globals, pageUrl) {
			await Promise.race([Promise.all(state.reads), new Promise((resolve) => setTimeout(resolve, 3000))]);
			libraryFromGlobals(globals, pageUrl).forEach(addLib);
			return [...state.libs.values()];
		},
		// Secret shapes in the script files read above (url-review-secrets.js); call after libraries().
		secrets() {
			return state.secrets.slice();
		},
		request(req) {
			const raw = req.url();
			if (/^(data|blob):/.test(raw)) return;
			state.requests += 1;
			let url;
			try {
				url = new URL(raw);
			} catch (error) {
				return;
			}
			state.hosts.add(url.hostname);
			if (pageHttps && url.protocol === 'http:' && state.mixed.length < 6) state.mixed.push(shortUrl(raw));
			if (chatOf(url.hostname)) chatRow(state.phase, url.hostname).requests += 1;
			if (readLibraries && state.phase === 'before' && req.resourceType() === 'script')
				libraryFromUrl(raw).forEach(addLib);
			if (req.resourceType() === 'script' && state.thirdParty.scripts.size < 40)
				state.thirdParty.scripts.add(url.hostname);
			else if (req.resourceType() === 'document' && state.thirdParty.frames.size < 20 && subFrame(req))
				state.thirdParty.frames.add(url.hostname);
			const name = vendorOf(url.hostname);
			if (!name) return;
			const row = vendorRow(state.phase, name);
			const type = req.resourceType();
			if (type === 'script' || type === 'stylesheet' || type === 'document' || name === 'Google Tag Manager') {
				row.loads += 1;
				return;
			}
			const gcs = url.searchParams.get('gcs') || '';
			if (gcs && row.signals.indexOf(gcs) === -1 && row.signals.length < 4) row.signals.push(gcs);
			if (/^G1[0-]0$/.test(gcs) || /^G100/.test(gcs)) row.denied += 1;
			else row.hits += 1;
		},
		response(res) {
			const status = res.status();
			if (
				readLibraries &&
				status === 200 &&
				state.phase === 'before' &&
				state.reads.length < 40 &&
				res.request().resourceType() === 'script'
			) {
				state.reads.push(
					res
						.text()
						.then((text) => {
							libraryFromContent(text, res.url()).forEach(addLib);
							state.secrets = secretScan.merge([state.secrets, secretScan.scan(text, res.url())]);
						})
						.catch(() => {})
				);
			}
			if (status < 400) return;
			state.failedCount += 1;
			if (state.failed.length < 6)
				state.failed.push({ url: shortUrl(res.url()), status, type: res.request().resourceType() });
		},
		failed(req) {
			const reason = (req.failure() && req.failure().errorText) || '';
			if (/ERR_ABORTED|blockedbyclient|ERR_BLOCKED_BY_CLIENT/i.test(reason)) return;
			state.failedCount += 1;
			if (state.failed.length < 6)
				state.failed.push({ url: shortUrl(req.url()), status: 0, error: trim(reason, 60), type: req.resourceType() });
		},
		console(message) {
			const text = message.text();
			if (/Mixed Content/i.test(text) && state.mixed.length < 6) state.mixed.push(trim(insecureTarget(text), 120));
			if (message.type() !== 'error') return;
			if (/Failed to load resource/i.test(text)) return;
			const plain = text
				.replace(/%[cdsoOif]/g, '')
				.replace(/\b(font-size|color|background)\s*:[^;]*;?/gi, '')
				.replace(/\bNaN\b/g, '')
				.trim();
			if (!plain) return;
			state.errorCount += 1;
			if (state.errors.length < 5) state.errors.push(trim(plain, 200));
		},
		pageError(error) {
			state.errorCount += 1;
			if (state.errors.length < 5) state.errors.push(trim(error && error.message ? error.message : error, 200));
		},
		vendors(phase) {
			return Object.values(state.vendors[phase] || {}).sort((a, b) => b.hits - a.hits || b.loads - a.loads);
		},
	};
}

const VITALS = `(() => {
  const v = window.__qaVitals = { lcp: 0, cls: 0, tbt: 0, fcp: 0, scripts: {} };
  const watch = (type, fn) => { try { new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true }); } catch (e) {} };
  watch("largest-contentful-paint", (e) => { v.lcp = Math.round(e.renderTime || e.loadTime || e.startTime); v.lcpUrl = e.url || ""; });
  watch("layout-shift", (e) => { if (!e.hadRecentInput) v.cls += e.value; });
  watch("longtask", (e) => { v.tbt += Math.max(0, Math.round(e.duration - 50)); });
  watch("paint", (e) => { if (e.name === "first-contentful-paint") v.fcp = Math.round(e.startTime); });
  watch("long-animation-frame", (e) => (e.scripts || []).forEach((s) => {
    try { const h = new URL(s.sourceURL).hostname; v.scripts[h] = (v.scripts[h] || 0) + s.duration; } catch (x) {}
  }));
})();`;

// Runs in every frame before the page's own scripts. Logs the calls fingerprinting scripts make, by the host of the calling script.
// Same-origin iframes a script creates (where font lists are often measured) are watched into the parent's log.
function watchCalls(win, shared) {
	const w = win || window;
	let log = shared || { canvas: [], fonts: {}, webgl: {}, audio: [], listen: {} };
	const natives = new WeakMap();
	const marks = new WeakMap();
	const tones = new WeakSet();
	const fonts = new Set();
	const who = () => {
		const urls = String(new Error().stack || '').match(/https?:\/\/[^\s)]+/g) || [];
		try {
			return new URL(urls[0] || location.href).hostname;
		} catch (e) {
			return location.hostname;
		}
	};
	const swap = (proto, name, make) => {
		const d = proto && Object.getOwnPropertyDescriptor(proto, name);
		if (!d) return;
		const key = d.get ? 'get' : 'value';
		if (typeof d[key] !== 'function') return;
		const fake = make(d[key]);
		natives.set(fake, d[key]);
		Object.defineProperty(proto, name, Object.assign({}, d, { [key]: fake }));
	};
	const wrap = (proto, name, seen) =>
		swap(
			proto,
			name,
			(real) =>
				({
					[name](...args) {
						try {
							seen(this, args);
						} catch (e) {
							/* never break the page */
						}
						return real.apply(this, args);
					},
				})[name]
		);
	const font = (value) => {
		const name = String(value || '').trim();
		if (!name || fonts.size >= 400 || fonts.has(name)) return;
		fonts.add(name);
		const host = who();
		log.fonts[host] = (log.fonts[host] || 0) + 1;
	};
	const markOf = (canvas) =>
		marks.get(canvas) || (marks.set(canvas, { chars: new Set(), colors: new Set() }), marks.get(canvas));
	const text = (style) => (ctx, args) => {
		if (!ctx.canvas) return;
		const mark = markOf(ctx.canvas);
		Array.from(String(args[0]).slice(0, 200)).forEach((c) => mark.chars.add(c));
		if (mark.colors.size < 8) mark.colors.add(String(ctx[style]));
	};
	const paint = (ctx) => {
		const mark = ctx.canvas && marks.get(ctx.canvas);
		if (mark && mark.colors.size < 8) mark.colors.add(String(ctx.fillStyle));
	};
	const read = (canvas, type) => {
		const mark = marks.get(canvas);
		if (mark && log.canvas.length < 20)
			log.canvas.push({
				host: who(),
				w: canvas.width,
				h: canvas.height,
				chars: mark.chars.size,
				colors: mark.colors.size,
				type: String(type || 'image/png'),
			});
	};
	[w.CanvasRenderingContext2D, w.OffscreenCanvasRenderingContext2D].forEach((C) => {
		if (!C) return;
		wrap(C.prototype, 'fillText', text('fillStyle'));
		wrap(C.prototype, 'strokeText', text('strokeStyle'));
		wrap(C.prototype, 'fillRect', paint);
		wrap(C.prototype, 'getImageData', (ctx) => read(ctx.canvas, ''));
		wrap(C.prototype, 'measureText', (ctx) => font(ctx.font));
	});
	if (w.HTMLCanvasElement) {
		wrap(w.HTMLCanvasElement.prototype, 'toDataURL', (canvas, args) => read(canvas, args[0]));
		wrap(w.HTMLCanvasElement.prototype, 'toBlob', (canvas, args) => read(canvas, args[1]));
	}
	if (w.OffscreenCanvas)
		wrap(w.OffscreenCanvas.prototype, 'convertToBlob', (canvas, args) => read(canvas, args[0] && args[0].type));
	if (w.FontFaceSet) wrap(w.FontFaceSet.prototype, 'check', (set, args) => font(args[0]));
	['offsetWidth', 'offsetHeight'].forEach((name) =>
		swap(
			w.HTMLElement.prototype,
			name,
			(real) =>
				Object.getOwnPropertyDescriptor(
					{
						get [name]() {
							try {
								if (this.style && this.style.fontFamily) font(this.style.fontFamily);
							} catch (e) {
								/* never break the page */
							}
							return real.call(this);
						},
					},
					name
				).get
		)
	);
	[w.WebGLRenderingContext, w.WebGL2RenderingContext].forEach((G) => {
		if (G)
			wrap(G.prototype, 'getParameter', (gl, args) => {
				if (args[0] !== 0x9245 && args[0] !== 0x9246) return;
				const host = who();
				log.webgl[host] = (log.webgl[host] || 0) + 1;
			});
	});
	if (w.BaseAudioContext) wrap(w.BaseAudioContext.prototype, 'createOscillator', (ctx) => tones.add(ctx));
	if (w.OfflineAudioContext)
		wrap(w.OfflineAudioContext.prototype, 'startRendering', (ctx) => {
			if (log.audio.length < 10) log.audio.push({ host: who(), oscillator: tones.has(ctx) });
		});
	const typing = /^(keydown|keyup|keypress|beforeinput|input|change|paste)$/;
	wrap(w.EventTarget.prototype, 'addEventListener', (target, args) => {
		const type = String(args[0]);
		if (!typing.test(type)) return;
		if (
			!(
				target instanceof w.HTMLInputElement ||
				target instanceof w.HTMLTextAreaElement ||
				target instanceof w.HTMLFormElement ||
				target instanceof w.HTMLBodyElement ||
				target instanceof w.Document ||
				target === w
			)
		)
			return;
		const host = who();
		const row = log.listen[host] || (Object.keys(log.listen).length < 30 ? (log.listen[host] = []) : null);
		if (row && row.indexOf(type) === -1) row.push(type);
	});
	swap(
		w.Function.prototype,
		'toString',
		(real) =>
			({
				toString() {
					return real.call(natives.get(this) || this);
				},
			}).toString
	);
	['contentWindow', 'contentDocument'].forEach((name) =>
		swap(
			w.HTMLIFrameElement.prototype,
			name,
			(real) =>
				Object.getOwnPropertyDescriptor(
					{
						get [name]() {
							const out = real.call(this);
							try {
								const child = out && (out.defaultView || out);
								if (child && child !== w) child.__qaWatch ? child.__qaWatch.adopt(log) : watchCalls(child, log);
							} catch (e) {
								/* cross-origin frames get their own copy */
							}
							return out;
						},
					},
					name
				).get
		)
	);
	const dump = () => JSON.parse(JSON.stringify(log));
	dump.adopt = (other) => {
		log = other;
	};
	Object.defineProperty(w, '__qaWatch', { value: dump });
}

// Frame logs are merged by host; a script repeated in several frames keeps its largest count.
async function watchLog(page) {
	const out = { canvas: [], fonts: {}, webgl: {}, audio: [], listen: {} };
	const logs = await Promise.all(
		page
			.frames()
			.slice(0, 20)
			.map((frame) =>
				Promise.race([
					frame.evaluate(() => (window.__qaWatch ? window.__qaWatch() : null)).catch(() => null),
					new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
				])
			)
	);
	logs.filter(Boolean).forEach((log) => {
		out.canvas.push(...(log.canvas || []));
		out.audio.push(...(log.audio || []));
		['fonts', 'webgl'].forEach((key) =>
			Object.entries(log[key] || {}).forEach(([host, count]) => {
				out[key][host] = Math.max(out[key][host] || 0, count);
			})
		);
		Object.entries(log.listen || {}).forEach(([host, types]) => {
			out.listen[host] = [...new Set((out.listen[host] || []).concat(types))];
		});
	});
	return out;
}

/**
 * Classifies one phase's call log, vendor rows and typing probe.
 * Canvas: text with 10 or more distinct characters drawn in two or more colours on a 16×16 or larger canvas and read back
 * losslessly; one colour is a watermark or an emoji check.
 * Fonts: 50 or more font families measured by one script. WebGL: the unmasked graphics card name read.
 * Audio: an offline audio context rendered after an oscillator was made on it.
 */
function watchFrom(log, vendors, typed, pageHost) {
	const raw = log || {};
	const site = siteOf(pageHost);
	const hosts = (list) => [...new Set(list.filter(Boolean))].slice(0, 6);
	const fingerprint = {
		canvas: hosts(
			(raw.canvas || [])
				.filter(
					(row) =>
						row.w >= 16 && row.h >= 16 && row.chars >= 10 && row.colors >= 2 && !/jpe?g|webp/i.test(row.type || '')
				)
				.map((row) => row.host)
		),
		fonts: hosts(Object.keys(raw.fonts || {}).filter((host) => raw.fonts[host] >= 50)),
		webgl: hosts(Object.keys(raw.webgl || {}).filter((host) => raw.webgl[host] > 0)),
		audio: hosts((raw.audio || []).filter((row) => row.oscillator).map((row) => row.host)),
	};
	const all = hosts([].concat(fingerprint.canvas, fingerprint.fonts, fingerprint.webgl, fingerprint.audio));
	return {
		fingerprint,
		guards: all.filter((host) => BOT_GUARDS.test(host)),
		recorders: (vendors || [])
			.filter((row) => RECORDERS.indexOf(row.name) !== -1 && (row.hits || row.loads))
			.map((row) => ({ name: row.name, sent: row.hits > 0 })),
		listeners: hosts(Object.keys(raw.listen || {}).filter((host) => siteOf(host) !== site)),
		typed:
			typed && typed.field
				? { field: typed.field, sent: (typed.sent || []).filter((row) => siteOf(row.host) !== site).slice(0, 6) }
				: null,
	};
}

function canaryOf() {
	const token = 'qa' + crypto.randomBytes(5).toString('hex');
	const email = token + '@example.com';
	const hash = (kind) => crypto.createHash(kind).update(email).digest('hex');
	return {
		email,
		forms: [
			['as typed', token],
			['as a SHA-256 hash', hash('sha256')],
			['as an MD5 hash', hash('md5')],
			['as a SHA-1 hash', hash('sha1')],
			[
				'in Base64',
				Buffer.from(email)
					.toString('base64')
					.replace(/(?<!=)=+$/, ''),
			],
		],
	};
}

// Types a test address into one contact field without submitting, then blurs it. Requests carrying it are blocked in prepare().
// A competitor run is strictly passive: nothing is typed into the site and its chat is never opened.
function passiveJob(job) {
	return !!(job && (job.passive === true || job.staging));
}

function refusePassive(job, action) {
	if (passiveJob(job)) throw new Error(action + ' was refused: a competitor run is strictly passive.');
}

async function typeProbe(page, rec, phase, job) {
	refusePassive(job, 'Typing into a field');
	const handle = await page.evaluateHandle(() => {
		const hint = /mail|name|nombre|nome|phone|tel|first|last|vorname|prenom|cognome|apellido/i;
		const search = /search|query|^q$|buscar|busca|suche|recherche|cerca|pesquis/i;
		const usable = (el) => {
			const r = el.getBoundingClientRect();
			const s = getComputedStyle(el);
			if (
				r.width < 20 ||
				r.height < 8 ||
				s.visibility === 'hidden' ||
				s.display === 'none' ||
				el.disabled ||
				el.readOnly
			)
				return false;
			if (el.closest('[role=search], [role=dialog][aria-modal=true]') || el.getAttribute('role') === 'combobox')
				return false;
			return !search.test([el.name, el.id, el.placeholder, el.getAttribute('aria-label')].join(' '));
		};
		const fields = Array.from(document.querySelectorAll('input')).filter(usable);
		const named = (el) =>
			hint.test([el.name, el.id, el.placeholder, el.autocomplete, el.getAttribute('aria-label')].join(' '));
		return (
			fields.find((el) => el.type === 'email') ||
			fields.find((el) => /^(text|tel|)$/.test(el.type) && named(el)) ||
			null
		);
	});
	const field = handle.asElement();
	if (!field) return null;
	const label = await field.evaluate((el) =>
		(
			(el.labels && el.labels[0] && el.labels[0].innerText) ||
			el.placeholder ||
			el.getAttribute('aria-label') ||
			el.name ||
			el.type
		)
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 40)
	);
	const canary = canaryOf();
	rec.state.canaries.push({ forms: canary.forms, phase });
	try {
		await field.type(canary.email, { delay: 25 });
		await new Promise((resolve) => setTimeout(resolve, 2000));
		await field.evaluate((el) => el.blur());
		await new Promise((resolve) => setTimeout(resolve, 1500));
		await field.evaluate((el) => {
			el.value = '';
		});
	} finally {
		await field.dispose().catch(() => {});
	}
	return { field: label, sent: rec.state.typed.filter((row) => row.phase === phase) };
}

async function settle(page) {
	try {
		await page.waitForNetworkIdle({ idleTime: 700, timeout: IDLE_MS });
	} catch (error) {
		/* busy pages keep polling */
	}
}

// A page that moves itself on after its load event (a script's locale or route redirect) destroys the context a read runs in;
// the read waits for the next page to settle and runs again, up to twice.
const NAVIGATED = /Execution context was destroyed|Cannot find context with specified id/i;
async function steady(page, read, moved) {
	for (let tries = 0; ; tries += 1) {
		try {
			return await read();
		} catch (error) {
			if (tries >= 2 || !NAVIGATED.test(String((error && error.message) || ''))) throw error;
			if (typeof moved === 'function') moved();
			await settle(page);
		}
	}
}

async function prepare(context, ua, rec, viewport, acceptLanguage, lock) {
	const page = await context.newPage();
	await page.setViewport(viewport);
	await page.setUserAgent(ua);
	if (acceptLanguage) {
		await page.setExtraHTTPHeaders({ 'accept-language': acceptLanguage });
		await page.evaluateOnNewDocument((lang) => {
			Object.defineProperty(Navigator.prototype, 'language', { get: () => lang });
			Object.defineProperty(Navigator.prototype, 'languages', { get: () => [lang] });
		}, acceptLanguage);
	}
	await page.evaluateOnNewDocument(() => {
		Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
	});
	await page.setRequestInterception(true);
	page.on('request', async (req) => {
		const raw = req.url();
		let hidden = blockedHost(raw);
		if (!hidden && /^https?:/i.test(raw)) {
			const host = new URL(raw).hostname;
			if (!/^[\d.]+$|:/.test(host)) hidden = await privateAddress(host);
		}
		if (hidden) {
			req.abort('blockedbyclient').catch(() => {});
			return;
		}
		if (lock) {
			let mainFrame = false;
			try {
				mainFrame = req.frame() === page.mainFrame();
			} catch (error) {
				mainFrame = false;
			}
			const navigation = req.isNavigationRequest();
			if (staging.browserRule(lock, { method: req.method(), url: raw, navigation, mainFrame })) {
				req.abort('blockedbyclient').catch(() => {});
				return;
			}
		}
		if (rec) rec.request(req);
		if (rec && rec.typed(req)) {
			req.abort('blockedbyclient').catch(() => {});
			return;
		}
		const access = lock && lock.headers && staging.originOf(raw) === lock.origin ? lock.headers : null;
		Promise.resolve(
			access ? req.continue({ headers: Object.assign({}, req.headers(), access) }) : req.continue()
		).catch(() => {});
	});
	if (rec) {
		page.on('response', (res) => rec.response(res));
		page.on('requestfailed', (req) => rec.failed(req));
		page.on('console', (message) => rec.console(message));
		page.on('pageerror', (error) => rec.pageError(error));
	}
	page.setDefaultNavigationTimeout(NAV_MS);
	return page;
}

// The network errors of a host that took the connection and then cut it; a navigation timeout is not one, so a slow site is not waited on twice.
const CUT = /net::ERR_(?:HTTP2_PROTOCOL_ERROR|CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE)\b/;
function tagCut(job, error) {
	const found = String((error && error.message) || '').match(CUT);
	return job && job.html && found ? found[0] : '';
}

// Start-page recovery (job.html): a full nav budget with no document is treated like a tag cut and retried as plain Chrome (#4143).
// open() already keeps a document whose load event stalled, so this only covers silence / hang-up walls (e.g. arti-elec.com).
// tagCut itself still ignores Navigation timeout so a merely slow load is not waited on twice (#1180).
function tagRetry(job, error) {
	const cut = tagCut(job, error);
	if (cut) return cut;
	if (
		job &&
		job.html &&
		error &&
		(error.name === 'TimeoutError' || /Navigation timeout/i.test(String(error.message || '')))
	)
		return 'Navigation timeout';
	return '';
}

// A JS bot check answers 403 and then reloads into the site, so the last main-frame document says whether the page got through.
async function open(page, url) {
	let last = null;
	const watch = (res) => {
		try {
			if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) last = res;
		} catch (error) {
			/* detached frame */
		}
	};
	page.on('response', watch);
	try {
		let res;
		let stalled = false;
		try {
			res = await page.goto(url, { waitUntil: 'load' });
		} catch (error) {
			const docReady = await page
				.evaluate(() => document.readyState !== 'loading' && !!document.body)
				.catch(() => false);
			const timedOut = error && error.name === 'TimeoutError';
			const refused = timedOut && last && last.status() >= 400;
			const stalledLoad = timedOut && last && docReady;
			if (!refused && !stalledLoad) throw error;
			// A document that arrived and parsed, but whose load event waits on a stalled image or script, is read as it stands.
			// A bot check that answers with an error status and never fires load is read the same way, so recovery can name the refusal.
			res = last;
			stalled = true;
		}
		await settle(page);
		let raw = '';
		try {
			raw = res ? await res.text() : '';
		} catch (error) {
			raw = '';
		}
		const doc = last || res;
		return {
			status: res ? res.status() : 0,
			finalUrl: page.url(),
			raw,
			docStatus: doc ? doc.status() : 0,
			docHeaders: doc ? doc.headers() : {},
			stalled,
		};
	} finally {
		page.off('response', watch);
	}
}

function headersOf(raw) {
	const out = {};
	Object.entries(raw || {}).forEach(([key, value]) => {
		const name = key.toLowerCase();
		out[name] = name === 'set-cookie' ? String(value).split('\n') : String(value);
	});
	return out;
}

async function rendered(page) {
	return page.evaluate(() => ({
		text: document.body ? document.body.innerText || '' : '',
		h1: Array.from(document.querySelectorAll('h1'))
			.map((node) => (node.innerText || '').trim())
			.filter(Boolean)
			.slice(0, 3),
	}));
}

function imageLog(cdp) {
	const ids = new Map();
	const byUrl = new Map();
	cdp.on('Network.responseReceived', (event) => {
		if (event.type === 'Image' && byUrl.size < 300)
			ids.set(event.requestId, { url: event.response.url, mime: String(event.response.mimeType || '') });
	});
	cdp.on('Network.loadingFinished', (event) => {
		const row = ids.get(event.requestId);
		if (!row) return;
		byUrl.set(row.url, { mime: row.mime, bytes: Math.round(event.encodedDataLength || 0) });
		ids.delete(event.requestId);
	});
	return byUrl;
}

function imageProbe() {
	return Array.from(document.images)
		.slice(0, 200)
		.map((img) => {
			const r = img.getBoundingClientRect();
			return {
				src: img.currentSrc || img.src,
				nw: img.naturalWidth,
				nh: img.naturalHeight,
				w: Math.round(r.width),
				h: Math.round(r.height),
				top: Math.round(r.top + window.scrollY),
				lazy: img.loading === 'lazy',
				fold: window.innerHeight,
			};
		})
		.filter((row) => /^https?:/.test(row.src) && row.w > 0 && row.h > 0);
}

// Keeps only the rows an image check can use, so the stored browser result stays small.
function imageRows(probe, log, lcpUrl) {
	return (probe || [])
		.map((row) => {
			const seen = (log && log.get(row.src)) || {};
			return {
				src: trim(row.src, 200),
				nw: row.nw,
				nh: row.nh,
				w: row.w,
				h: row.h,
				top: row.top,
				fold: row.fold,
				lazy: row.lazy,
				bytes: seen.bytes || 0,
				mime: seen.mime || '',
				lcp: !!lcpUrl && row.src === lcpUrl,
			};
		})
		.filter((row) => row.lcp || row.bytes >= 30720 || (row.top > row.fold && !row.lazy))
		.slice(0, 40);
}

// The headless shell never restores a page (BackForwardCacheDisabledForDelegate), but Chromium still names the
// page's own blockers in the same event, typed PageSupportNeeded.
async function backForward(page) {
	const client = await page.createCDPSession();
	const reasons = [];
	client.on('Page.backForwardCacheNotUsed', (event) =>
		(event.notRestoredExplanations || []).forEach((row) => {
			if (reasons.length < 12 && !reasons.some((seen) => seen.reason === row.reason))
				reasons.push({ reason: String(row.reason), type: String(row.type) });
		})
	);
	try {
		await client.send('Page.enable');
		const isolated = await page.evaluate(() => {
			window.__qaStay = 1;
			return self.crossOriginIsolated === true;
		});
		await page.goto('about:blank', { waitUntil: 'load', timeout: NAV_MS });
		await page.goBack({ waitUntil: 'load', timeout: NAV_MS });
		await new Promise((resolve) => setTimeout(resolve, 300));
		let restored = false;
		try {
			restored = await page.evaluate(() => window.__qaStay === 1);
		} catch (error) {
			restored = false;
		}
		return { ran: true, restored, isolated, reasons };
	} finally {
		await client.detach().catch(() => {});
	}
}

async function domFacts(page) {
	return page.evaluate(() => {
		const here = location.hostname;
		const links = new Set();
		const authRoute = /\/(auth|oauth2?|log_?out|sign_?out)(\/|$|\?)/i;
		document.querySelectorAll('a[href]').forEach((node) => {
			const method = (node.getAttribute('data-method') || '').trim().toLowerCase();
			if (method && method !== 'get') return;
			if (/(^|\s)nofollow(\s|$)/i.test(node.getAttribute('rel') || '') && authRoute.test(node.getAttribute('href')))
				return;
			try {
				const url = new URL(node.getAttribute('href'), location.href);
				if (url.hostname === here && /^https?:$/.test(url.protocol)) {
					url.hash = '';
					links.add(url.href);
				}
			} catch (error) {
				/* skip odd hrefs */
			}
		});
		const startPath = location.pathname;
		const nav = [];
		const seen = new Set();
		const visible = (node) => {
			const rect = node.getBoundingClientRect();
			const style = getComputedStyle(node);
			return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
		};
		const unique = (selector) => {
			try {
				return document.querySelectorAll(selector).length === 1;
			} catch (error) {
				return false;
			}
		};
		document
			.querySelectorAll('nav a[href], header a[href], [role=navigation] a[href], main a[href]')
			.forEach((node) => {
				if (nav.length >= 8) return;
				const raw = node.getAttribute('href') || '';
				if (
					!raw ||
					/['\\#]/.test(raw) ||
					/^(mailto|tel|javascript):/i.test(raw) ||
					node.target === '_blank' ||
					node.hasAttribute('download')
				)
					return;
				let url;
				try {
					url = new URL(raw, location.href);
				} catch (error) {
					return;
				}
				if (
					url.hostname !== here ||
					url.pathname === startPath ||
					seen.has(url.pathname) ||
					/\/(wp-)?admin|log-?out|sign-?out|\.(pdf|zip|docx?|xlsx?)$/i.test(url.pathname)
				)
					return;
				if (
					/\/(19|20)\d{2}[\/-](0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[\/-]/i.test(url.pathname)
				)
					return;
				const bits = [];
				const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
				while (walker.nextNode()) bits.push(walker.currentNode.nodeValue);
				const text = bits.join(' ').replace(/\s+/g, ' ').trim();
				if (text.length < 2 || text.length > 60 || !/\p{L}{2}/u.test(text) || !visible(node)) return;
				const value = raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
				const options = [
					node.id && /^[A-Za-z][\w-]*$/.test(node.id) ? '#' + node.id : '',
					'a[href="' + value + '"]',
					'header a[href="' + value + '"]',
					'nav a[href="' + value + '"]',
					'main a[href="' + value + '"]',
				].filter(Boolean);
				const selector = options.find((option) => unique(option) && document.querySelector(option) === node);
				if (!selector) return;
				seen.add(url.pathname);
				const step = { text, target: url.pathname, selector, where: node.closest('main') ? 'main' : 'navigation' };
				// What a generated test can find the link by besides CSS (#3832): a test id and an aria-label, only when set.
				const testId = (node.getAttribute('data-testid') || '').trim().slice(0, 80);
				const ariaLabel = (node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
				if (testId) step.testId = testId;
				if (ariaLabel) step.ariaLabel = ariaLabel;
				nav.push(step);
			});
		const named = (node) =>
			(node.labels && node.labels.length) ||
			node.getAttribute('aria-label') ||
			node.getAttribute('aria-labelledby') ||
			node.getAttribute('title');
		const exposed = (node) =>
			node.getClientRects().length > 0 &&
			getComputedStyle(node).visibility !== 'hidden' &&
			!node.closest('[aria-hidden=true], [inert]');
		const controls = Array.from(
			document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')
		).filter(exposed);
		return {
			title: (document.title || '').trim().slice(0, 160),
			lang: document.documentElement.getAttribute('lang') || '',
			h1: Array.from(document.querySelectorAll('h1'))
				.map((node) => (node.innerText || '').trim())
				.filter(Boolean)
				.slice(0, 3),
			links: Array.from(links).slice(0, 200),
			forms: document.querySelectorAll('form').length,
			unlabeled: controls.filter((node) => !named(node)).length,
			buttons: document.querySelectorAll('button, [role=button]').length,
			iframes: document.querySelectorAll('iframe').length,
			images: document.querySelectorAll('img').length,
			missingAlt: document.querySelectorAll('img:not([alt])').length,
			nav,
		};
	});
}

async function runAxe(page, rules) {
	try {
		const loaded = await page.evaluate(
			`(() => { if (window.axe && window.axe.run) return true; const define = undefined, module = undefined, exports = undefined; ${axeScript()}; if (!window.axe && typeof axe !== "undefined") window.axe = axe; return !!(window.axe && window.axe.run); })()`
		);
		if (!loaded) return { ran: false, violations: [] };
		const out = await Promise.race([
			page.evaluate(
				async (tags, only) => {
					const runOnly = only && only.length ? { type: 'rule', values: only } : { type: 'tag', values: tags };
					const result = await window.axe.run(document, { runOnly, resultTypes: ['violations'] });
					const nodeMeta = (node) => {
						const html = String(node.html || '');
						const attr = (name) => {
							const match = html.match(new RegExp(name + '=["\']([^"\']*)', 'i'));
							return match ? match[1].trim().slice(0, 80) : '';
						};
						return {
							selector: String((node.target || []).join(' '))
								.trim()
								.slice(0, 120),
							role: attr('role'),
							name: attr('aria-label') || attr('alt') || '',
						};
					};
					return {
						version: window.axe.version,
						passes: (result.passes || []).length,
						violations: result.violations.map((rule) => ({
							id: rule.id,
							impact: rule.impact || 'minor',
							help: rule.help,
							helpUrl: rule.helpUrl,
							nodes: rule.nodes.length,
							hits: rule.nodes.map(nodeMeta),
							targets: rule.nodes.slice(0, 3).map((node) => nodeMeta(node).selector),
						})),
					};
				},
				AXE_TAGS,
				rules || null
			),
			new Promise((resolve) => setTimeout(() => resolve(null), 15000)),
		]);
		if (!out) return { ran: false, violations: [] };
		return { ran: true, version: out.version, violations: out.violations.slice(0, 20) };
	} catch (error) {
		return { ran: false, violations: [], error: trim(error.message, 120) };
	}
}

async function findBanner(page) {
	return page.evaluate(
		(cmps, rejectText) => {
			const visible = (node) => {
				if (!node || !node.getBoundingClientRect) return false;
				const rect = node.getBoundingClientRect();
				const style = getComputedStyle(node);
				return (
					rect.width > 0 &&
					rect.height > 0 &&
					style.visibility !== 'hidden' &&
					style.display !== 'none' &&
					Number(style.opacity) > 0.05
				);
			};
			const pattern = new RegExp(rejectText, 'i');
			const label = (node) =>
				(node.innerText || node.value || node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
			const buttonsIn = (root) => {
				const out = [];
				const walk = (scope) => {
					scope
						.querySelectorAll('button, a[role=button], [role=button], input[type=button], input[type=submit], a')
						.forEach((node) => out.push(node));
					scope.querySelectorAll('*').forEach((node) => {
						if (node.shadowRoot) walk(node.shadowRoot);
					});
				};
				walk(root);
				return out;
			};
			let name = '';
			let root = null;
			let reject = null;
			// A tool's selector can also match a hidden leftover node earlier in the page (gavi.org's display:none #custom_popup_outer).
			for (const [cmp, box, button] of cmps) {
				const node = Array.from(document.querySelectorAll(box)).find(
					(hit) => hit.tagName === 'IFRAME' || hit.shadowRoot || visible(hit)
				);
				if (!node) continue;
				name = cmp;
				root = node;
				if (button) reject = Array.from(document.querySelectorAll(button)).find(visible) || null;
				break;
			}
			if (!root) {
				const candidates = Array.from(
					document.querySelectorAll(
						'[id*=cookie i], [class*=cookie i], [id*=consent i], [class*=consent i], [aria-label*=cookie i], [role=dialog], [role=alertdialog]'
					)
				);
				root =
					candidates.find((node) => {
						if (!visible(node)) return false;
						const style = getComputedStyle(node);
						const text = (node.innerText || '').slice(0, 2000);
						return (
							(style.position === 'fixed' ||
								style.position === 'sticky' ||
								/dialog/.test(node.getAttribute('role') || '')) &&
							/cookie|consent|privacy|analytics|galleta|privacidad|datenschutz|confidentialit|riservatezza/i.test(text)
						);
					}) || null;
			}
			if (root && !reject && root.tagName !== 'IFRAME') {
				reject = buttonsIn(root.shadowRoot || root).find((node) => visible(node) && pattern.test(label(node))) || null;
			}
			if (!root) return { found: false, name: '', rejectLabel: '', clicked: false };
			// The first layer as the DOM shows it (#1127): the accept and reject buttons with their size, a visible
			// "Manage" button, and the purpose checkboxes with their state. Read from the same DOM; nothing is fetched.
			let layer = null;
			if (root.tagName !== 'IFRAME') {
				const scope = root.shadowRoot || root;
				const ACCEPT =
					/^(accept|accept all|allow all|allow|agree|i agree|ok|got it|aceptar|aceptar todo|aceptar todas|akzeptieren|alle akzeptieren|accepter|tout accepter|accetta|accetta tutto|aceitar|aceitar todos|consentir)\b/i;
				const MANAGE =
					/manage|settings|customi[sz]e|preferences|options|configur|ajust|einstell|param[eè]tres|personali|gestisci|preferenz|gerenciar|op[çc]|prefer[eê]ncias/i;
				const area = (node) => {
					const rect = node.getBoundingClientRect();
					return Math.round(rect.width * rect.height);
				};
				const all = buttonsIn(scope);
				const shown = all.filter(visible);
				const acceptNode = shown.find((node) => ACCEPT.test(label(node))) || null;
				const manageNode = shown.find((node) => !pattern.test(label(node)) && MANAGE.test(label(node))) || null;
				layer = {
					accept: acceptNode ? { label: label(acceptNode).slice(0, 60), area: area(acceptNode), visible: true } : null,
					reject: reject ? { label: label(reject).slice(0, 60), area: area(reject), visible: true } : null,
					rejectHidden:
						!reject &&
						all.some(
							(node) =>
								!visible(node) &&
								pattern.test((node.textContent || '').replace(/\s+/g, ' ').trim())
						),
					manage: manageNode ? { label: label(manageNode).slice(0, 60), area: area(manageNode) } : null,
					boxes: Array.from(scope.querySelectorAll('input[type=checkbox]')).map((box) => ({
						label:
							(box.labels && box.labels[0] && box.labels[0].innerText) ||
							box.getAttribute('aria-label') ||
							box.name ||
							'',
						checked: !!box.checked,
					})),
				};
			}
			const rejectLabel = reject ? label(reject).slice(0, 60) : '';
			if (reject) reject.setAttribute('data-qa-reject', '1');
			return { found: true, name, rejectLabel, clicked: false, layer };
		},
		CMPS,
		REJECT_TEXT
	);
}

// The log line for the banner check; a banner no known tool matched has no name.
function bannerSay(banner, cookies) {
	const tracking = cookies.filter((cookie) => cookie.tracking).length;
	const count = cookies.length + (cookies.length === 1 ? ' cookie was' : ' cookies were');
	const share = cookies.length
		? ', ' + (tracking ? tracking + ' of them for tracking' : 'none of them for tracking')
		: '';
	if (!banner.found) return 'No cookie banner was found. ' + count + ' set on the first visit' + share + '.';
	return (
		(banner.name ? 'Found the ' + banner.name + ' cookie banner' : 'Found a cookie banner') +
		(banner.rejectLabel ? ' with a "' + banner.rejectLabel + '" button' : ' with no reject button') +
		'. ' +
		count +
		' set before any choice' +
		share +
		'.'
	);
}

async function cookiesOf(context, page, host) {
	let list = [];
	try {
		if (typeof context.cookies === 'function') list = await context.cookies();
		else {
			const client = await page.createCDPSession();
			list = (await client.send('Network.getAllCookies')).cookies || [];
		}
	} catch (error) {
		list = [];
	}
	const site = siteOf(host);
	return list.map((cookie) => {
		const domain = String(cookie.domain || '').replace(/^\./, '');
		const third = !(domain === site || domain.endsWith('.' + site));
		const consent = CONSENT_COOKIE.test(cookie.name);
		const infra = INFRA_COOKIE.test(cookie.name);
		return {
			name: trim(cookie.name, 40),
			domain: trim(domain, 60),
			third,
			tracking: !consent && !infra && (TRACKING_COOKIE.test(cookie.name) || third),
			chat: CHAT_COOKIE.test(cookie.name) || (!infra && !!chatOf(domain)),
		};
	});
}

// Non-empty localStorage/sessionStorage on third-party frames before any consent choice (#4927).
async function storageOf(page, host) {
	const site = siteOf(host);
	const rows = [];
	for (const frame of page.frames()) {
		let hostname = '';
		try {
			hostname = await frame.evaluate(() => location.hostname || '');
		} catch (error) {
			continue;
		}
		const domain = String(hostname || '')
			.replace(/^\./, '')
			.toLowerCase();
		if (!domain) continue;
		const third = !(domain === site || domain.endsWith('.' + site));
		if (!third) continue;
		let local = 0;
		let session = 0;
		try {
			local = await frame.evaluate(() => {
				try {
					return localStorage.length;
				} catch (error) {
					return 0;
				}
			});
			session = await frame.evaluate(() => {
				try {
					return sessionStorage.length;
				} catch (error) {
					return 0;
				}
			});
		} catch (error) {
			continue;
		}
		if (local > 0)
			rows.push({ domain: trim(domain, 60), third: true, kind: 'local', keys: Math.min(local, 50) });
		if (session > 0)
			rows.push({ domain: trim(domain, 60), third: true, kind: 'session', keys: Math.min(session, 50) });
		if (rows.length >= 20) break;
	}
	return rows;
}

async function mobileCheck(page) {
	return page.evaluate(() => {
		const width = window.innerWidth;
		const overflow = Math.max(0, document.documentElement.scrollWidth - width);
		const label = (node) => {
			let text = node.tagName.toLowerCase();
			if (node.id) text += '#' + node.id;
			else if (typeof node.className === 'string' && node.className.trim())
				text += '.' + node.className.trim().split(/\s+/).slice(0, 2).join('.');
			return text.slice(0, 80);
		};
		const offenders = [];
		if (overflow > 2) {
			const all = document.body ? document.body.querySelectorAll('*') : [];
			for (let i = 0; i < all.length && offenders.length < 3; i += 1) {
				const rect = all[i].getBoundingClientRect();
				if (rect.right > width + 2 && rect.width > 0 && rect.width <= document.documentElement.scrollWidth) {
					const parentRect = all[i].parentElement ? all[i].parentElement.getBoundingClientRect() : null;
					if (!parentRect || parentRect.right <= width + 2) offenders.push(label(all[i]));
				}
			}
		}
		return { width, overflow, offenders };
	});
}

// Rendered links whose words or address may name a legal page; legalLinks() picks the real ones.
async function legalAnchors(page) {
	return page.evaluate((source) => {
		const re = new RegExp(source, 'i');
		return Array.from(document.querySelectorAll('a[href]'))
			.map((node) => ({
				href: node.getAttribute('href') || '',
				text: (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
				label: [node.getAttribute('aria-label') || '', node.getAttribute('title') || ''].join(' ').trim().slice(0, 120),
			}))
			.filter((anchor) => re.test(anchor.text) || re.test(anchor.label) || re.test(anchor.href))
			.slice(0, 60);
	}, LEGAL_ANY);
}

// The chat launcher on the phone: its name, its box, and the banner or call-to-action buttons it overlaps.
// Tidio and Olark draw theirs inside open shadow roots, so the launcher search reads those too.
async function launcherFacts(page, launchers, generic) {
	return page.evaluate(
		(launchers, generic, boxes) => {
			const visible = (node) => {
				if (!node || !node.getBoundingClientRect) return false;
				const rect = node.getBoundingClientRect();
				const style = getComputedStyle(node);
				return (
					rect.width > 0 &&
					rect.height > 0 &&
					style.visibility !== 'hidden' &&
					style.display !== 'none' &&
					Number(style.opacity) > 0.05
				);
			};
			const up = (node) => node.parentElement || (node.parentNode && node.parentNode.host) || null;
			const pinned = (node) => {
				for (let n = node; n && n !== document.documentElement; n = up(n))
					if (getComputedStyle(n).position === 'fixed') return n;
				return null;
			};
			const shadows = [];
			const collect = (scope, depth) =>
				scope.querySelectorAll('*').forEach((node) => {
					if (node.shadowRoot && depth < 3) {
						shadows.push(node.shadowRoot);
						collect(node.shadowRoot, depth + 1);
					}
				});
			collect(document, 0);
			const pick = (selector) => {
				try {
					return Array.from(document.querySelectorAll(selector));
				} catch (error) {
					return [];
				}
			};
			const deep = (selector) =>
				[document].concat(shadows).flatMap((scope) => {
					try {
						return Array.from(scope.querySelectorAll(selector));
					} catch (error) {
						return [];
					}
				});
			const small = (node) => {
				const rect = node.getBoundingClientRect();
				return rect.top > innerHeight / 2 && rect.width < innerWidth * 0.6;
			};
			let launcher = null;
			for (const selector of launchers) {
				launcher = deep(selector).find((node) => visible(node) && pinned(node));
				if (launcher) break;
			}
			if (!launcher) launcher = pick(generic).find((node) => visible(node) && pinned(node) && small(node)) || null;
			if (!launcher) return { found: false, hidden: launchers.some((selector) => deep(selector).length > 0) };
			if (!/^(BUTTON|A|IFRAME)$/.test(launcher.tagName) && launcher.getAttribute('role') !== 'button') {
				const inner = Array.from(launcher.querySelectorAll('button, [role=button], a[href], iframe')).find(visible);
				if (inner) launcher = inner;
			}
			const area = (node) => {
				const rect = node.getBoundingClientRect();
				return rect.width * rect.height;
			};
			const holder = pinned(launcher);
			const root = holder && area(holder) < (innerWidth * innerHeight) / 2 ? holder : launcher;
			const text = (node) => (node.innerText || node.value || '').replace(/\s+/g, ' ').trim();
			const nameOf = (node, doc) => {
				const by = (node.getAttribute('aria-labelledby') || '')
					.split(/\s+/)
					.filter(Boolean)
					.map((id) => {
						const hit = doc.getElementById(id);
						return hit ? text(hit) : '';
					})
					.join(' ')
					.trim();
				const img = node.querySelector('img[alt], [role=img][aria-label]');
				return (
					node.getAttribute('aria-label') ||
					by ||
					text(node) ||
					node.getAttribute('title') ||
					(img ? img.getAttribute('alt') || img.getAttribute('aria-label') : '') ||
					''
				).trim();
			};
			let name = '';
			let known = true;
			if (launcher.tagName === 'IFRAME') {
				let doc = null;
				try {
					doc = launcher.contentDocument;
				} catch (error) {
					doc = null;
				}
				const button = doc && Array.from(doc.querySelectorAll('button, [role=button], a[href]'))[0];
				if (button) name = nameOf(button, doc);
				else known = false;
			} else name = nameOf(launcher, document);
			launcher.setAttribute('data-qa-chat', '1');
			root.setAttribute('data-qa-chat-root', '1');
			const r = launcher.getBoundingClientRect();
			let banner = null;
			for (const selector of boxes) {
				banner = pick(selector).find(visible);
				if (banner) break;
			}
			if (!banner)
				banner =
					pick(
						'[id*=cookie i], [class*=cookie i], [id*=consent i], [class*=consent i], [role=dialog], [role=alertdialog]'
					).find(
						(node) =>
							visible(node) &&
							pinned(node) &&
							!root.contains(node) &&
							/cookie|consent|galleta|datenschutz|confidentialit|riservatezza/i.test(
								(node.innerText || '').slice(0, 2000)
							)
					) || null;
			const list = [];
			if (banner)
				banner
					.querySelectorAll('button, [role=button], input[type=submit], input[type=button], a[href]')
					.forEach((node) => list.push([node, true]));
			pick('button, [role=button], input[type=submit], a[class*=btn i], a[class*=button i], a[class*=cta i]').forEach(
				(node) => {
					if (!banner || !banner.contains(node)) list.push([node, false]);
				}
			);
			const targets = [];
			for (const [node, inBanner] of list) {
				if (targets.length >= 12) break;
				if (root.contains(node) || !visible(node)) continue;
				const t = node.getBoundingClientRect();
				if (t.right <= r.left || t.left >= r.right || t.bottom <= r.top || t.top >= r.bottom) continue;
				const label = nameOf(node, document).slice(0, 60);
				if (!label) continue;
				const x = (Math.max(t.left, r.left) + Math.min(t.right, r.right)) / 2;
				const y = (Math.max(t.top, r.top) + Math.min(t.bottom, r.bottom)) / 2;
				let hit = document.elementFromPoint(x, y);
				for (let depth = 0; hit && hit.shadowRoot && depth < 3; depth += 1) {
					const inner = hit.shadowRoot.elementFromPoint(x, y);
					if (!inner || inner === hit) break;
					hit = inner;
				}
				targets.push({
					label,
					banner: inBanner,
					under: hit ? root.contains(hit) : null,
					rect: { x: Math.round(t.left), y: Math.round(t.top), w: Math.round(t.width), h: Math.round(t.height) },
				});
			}
			return {
				found: true,
				name: name.slice(0, 80),
				known,
				tag: launcher.tagName.toLowerCase(),
				banner: !!banner,
				box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
				targets,
			};
		},
		launchers,
		generic,
		CMPS.map((row) => row[1])
	);
}

// The largest chat part on screen. An iframe pinned to the screen that was not there before the launcher was pressed
// counts as the chat too, since some windows (Zendesk's) carry only a translated title.
function chatArea(roots, frameRe) {
	const re = new RegExp(frameRe, 'i');
	const scopes = [document];
	const collect = (scope, depth) =>
		scope.querySelectorAll('*').forEach((node) => {
			if (node.shadowRoot && depth < 3) {
				scopes.push(node.shadowRoot);
				collect(node.shadowRoot, depth + 1);
			}
		});
	collect(document, 0);
	const all = (selector) =>
		scopes.flatMap((scope) => {
			try {
				return Array.from(scope.querySelectorAll(selector));
			} catch (error) {
				return [];
			}
		});
	const pinned = (node) => {
		for (
			let n = node;
			n && n !== document.documentElement;
			n = n.parentElement || (n.parentNode && n.parentNode.host) || null
		)
			if (getComputedStyle(n).position === 'fixed') return true;
		return false;
	};
	if (document.documentElement.hasAttribute('data-qa-chat-before'))
		all('iframe')
			.filter((node) => !node.hasAttribute('data-qa-before') && pinned(node))
			.forEach((node) => node.setAttribute('data-qa-chat-root', '1'));
	const parts = all(roots || '[data-qa-chat-root]').concat(
		all('[data-qa-chat-root], iframe').filter(
			(node) =>
				node.tagName !== 'IFRAME' ||
				node.hasAttribute('data-qa-chat-root') ||
				re.test([node.name, node.id, node.title, node.getAttribute('src') || ''].join(' '))
		)
	);
	return parts.reduce((best, node) => {
		const rect = node.getBoundingClientRect();
		const style = getComputedStyle(node);
		return style.visibility === 'hidden' || style.display === 'none'
			? best
			: Math.max(best, Math.round(rect.width * rect.height));
	}, 0);
}

function chatFocus(roots, frameRe) {
	const re = new RegExp(frameRe, 'i');
	let node = document.activeElement;
	if (!node || node === document.body || node === document.documentElement)
		return { where: 'none', name: '', blind: false };
	while (node.shadowRoot && node.shadowRoot.activeElement) node = node.shadowRoot.activeElement;
	let inside = false;
	for (let n = node; n && !inside; n = n.parentElement || (n.parentNode && n.parentNode.host) || null) {
		try {
			inside = !!(roots && n.matches(roots));
		} catch (error) {
			inside = false;
		}
		inside = inside || n.hasAttribute('data-qa-chat-root');
	}
	inside =
		inside ||
		(node.tagName === 'IFRAME' && re.test([node.name, node.id, node.title, node.getAttribute('src') || ''].join(' ')));
	let blind = false;
	for (let depth = 0; node && node.tagName === 'IFRAME' && depth < 3; depth += 1) {
		let doc = null;
		try {
			doc = node.contentDocument;
		} catch (error) {
			doc = null;
		}
		if (!doc) {
			blind = true;
			break;
		}
		node = doc.activeElement;
	}
	const name =
		node && !blind
			? (node.getAttribute('aria-label') || node.innerText || node.getAttribute('title') || '')
					.replace(/\s+/g, ' ')
					.trim()
					.slice(0, 60)
			: '';
	return { where: inside ? 'chat' : 'page', name, blind };
}

function privacyLinks(roots, frameRe) {
	const re = new RegExp(frameRe, 'i');
	const words =
		/privacy|privacidad|privacidade|datenschutz|confidentialit|riservatezza|gdpr|data protection|personal data/i;
	const shadows = [document];
	const collect = (scope, depth) =>
		scope.querySelectorAll('*').forEach((node) => {
			if (node.shadowRoot && depth < 3) {
				shadows.push(node.shadowRoot);
				collect(node.shadowRoot, depth + 1);
			}
		});
	collect(document, 0);
	const all = (selector) =>
		shadows.flatMap((scope) => {
			try {
				return Array.from(scope.querySelectorAll(selector));
			} catch (error) {
				return [];
			}
		});
	const scopes = all(roots || '[data-qa-chat-root]').concat(all('[data-qa-chat-root]'));
	let blind = 0;
	all('iframe')
		.filter(
			(node) =>
				re.test([node.name, node.id, node.title, node.getAttribute('src') || ''].join(' ')) ||
				scopes.some((scope) => scope.contains(node))
		)
		.forEach((node) => {
			let doc = null;
			try {
				doc = node.contentDocument;
			} catch (error) {
				doc = null;
			}
			if (doc && doc.body) scopes.push(doc.body);
			else blind += 1;
		});
	const found = scopes.some((scope) =>
		Array.from(scope.querySelectorAll('a[href]')).some((link) =>
			words.test([link.innerText, link.getAttribute('aria-label') || '', link.getAttribute('href')].join(' '))
		)
	);
	return { found, read: scopes.length, blind };
}

function placeFocus(roots, frameRe) {
	const re = new RegExp(frameRe, 'i');
	const scopes = [document];
	const collect = (scope, depth) =>
		scope.querySelectorAll('*').forEach((node) => {
			if (node.shadowRoot && depth < 3) {
				scopes.push(node.shadowRoot);
				collect(node.shadowRoot, depth + 1);
			}
		});
	collect(document, 0);
	const all = (selector) =>
		scopes.flatMap((scope) => {
			try {
				return Array.from(scope.querySelectorAll(selector));
			} catch (error) {
				return [];
			}
		});
	const parts = all(roots || '[data-qa-chat-root]').concat(
		all('iframe').filter(
			(node) =>
				node.hasAttribute('data-qa-chat-root') ||
				re.test([node.name, node.id, node.title, node.getAttribute('src') || ''].join(' '))
		)
	);
	const size = (node) => {
		const rect = node.getBoundingClientRect();
		return rect.width * rect.height;
	};
	const open = parts.filter((node) => size(node) > 40000).sort((a, b) => size(b) - size(a));
	for (const node of open) {
		let scope = node;
		if (node.tagName === 'IFRAME') {
			try {
				scope = node.contentDocument;
			} catch (error) {
				scope = null;
			}
		}
		const hit =
			scope &&
			scope.querySelector(
				"button, [href], input:not([type=hidden]), textarea, select, [tabindex]:not([tabindex='-1']), [contenteditable=true]"
			);
		if (!hit) continue;
		if (node.tagName === 'IFRAME') node.focus();
		hit.focus();
		return true;
	}
	return false;
}

const CLOSE_TEXT =
	/close|minimi[sz]e|dismiss|hide|cerrar|minimizar|fechar|schlie(ß|ss)en|fermer|r[ée]duire|chiudi|riduci/i;

// Opens the launcher with the keyboard (a click if Enter does nothing), then reads the privacy link and whether Tab, a close button, or Escape leaves it.
async function openChat(page, roots, job) {
	refusePassive(job, 'Opening the chat');
	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const out = {
		opened: false,
		keyboard: false,
		moved: false,
		entered: false,
		trapped: false,
		exit: '',
		tabs: 0,
		privacy: null,
	};
	const handle = await page.$('pierce/[data-qa-chat]');
	if (!handle) return out;
	await page
		.evaluate(() => {
			document.documentElement.setAttribute('data-qa-chat-before', '1');
			document.querySelectorAll('iframe').forEach((node) => node.setAttribute('data-qa-before', '1'));
		})
		.catch(() => {});
	let target = handle;
	if (await handle.evaluate((node) => node.tagName === 'IFRAME')) {
		const frame = await handle.contentFrame();
		const inner = frame && (await frame.$('button, [role=button], a[href]'));
		if (inner) target = inner;
	}
	const area = () => page.evaluate(chatArea, roots, CHAT_FRAME).catch(() => 0);
	const focus = () =>
		page.evaluate(chatFocus, roots, CHAT_FRAME).catch(() => ({ where: 'none', name: '', blind: true }));
	const closed = await area();
	try {
		await target.focus();
		await page.keyboard.press('Enter');
	} catch (error) {
		/* not focusable */
	}
	await wait(2500);
	let open = await area();
	out.keyboard = open > Math.max(40000, closed * 1.5);
	if (!out.keyboard) {
		await target.evaluate((node) => node.click()).catch(() => {});
		await wait(2500);
		open = await area();
	}
	out.opened = open > Math.max(40000, closed * 1.5);
	if (!out.opened) return out;
	const links = await page.evaluate(privacyLinks, roots, CHAT_FRAME).catch(() => ({ found: false, read: 0, blind: 1 }));
	let { found, blind } = links;
	for (const frame of page.frames()) {
		if (found || !blind) break;
		let host = '';
		try {
			host = new URL(frame.url()).hostname;
		} catch (error) {
			continue;
		}
		if (!chatOf(host)) continue;
		const hit = await frame
			.evaluate(
				(source) =>
					Array.from(document.querySelectorAll('a[href]')).some((link) =>
						new RegExp(source, 'i').test(
							[link.innerText, link.getAttribute('aria-label') || '', link.getAttribute('href')].join(' ')
						)
					),
				'privacy|privacidad|privacidade|datenschutz|confidentialit|riservatezza|gdpr|data protection|personal data'
			)
			.catch(() => null);
		if (hit === null) continue;
		blind -= 1;
		found = hit;
	}
	out.privacy = found ? true : blind > 0 ? null : false;
	let now = await focus();
	out.moved = now.where === 'chat';
	if (!out.moved) {
		await page.keyboard.press('Tab');
		out.tabs += 1;
		now = await focus();
		out.tabbed = now.where === 'chat';
	}
	if (now.where !== 'chat' && (await page.evaluate(placeFocus, roots, CHAT_FRAME).catch(() => false))) {
		out.placed = true;
		now = await focus();
	}
	out.entered = now.where === 'chat';
	if (!out.entered) return out;
	let unseen = now.blind;
	for (let i = 0; i < 25 && !out.exit; i += 1) {
		await page.keyboard.press('Tab');
		out.tabs += 1;
		now = await focus();
		unseen = unseen || now.blind;
		if (now.where !== 'chat') out.exit = 'tab';
		else if (CLOSE_TEXT.test(now.name)) out.exit = 'close';
	}
	if (!out.exit) {
		await page.keyboard.press('Escape');
		await wait(800);
		now = await focus();
		if (now.where !== 'chat' || (await area()) < open / 1.5) out.exit = 'escape';
	}
	out.trapped = !out.exit && !unseen;
	return out;
}

const START_TEXT =
	/send us a message|new (conversation|message)|start (a )?(chat|conversation)|chat with us|ask a question|message us|talk to us|enviar (un )?mensaje|nueva conversaci[oó]n|iniciar (el )?(chat|conversaci[oó]n)|enviar mensagem|nova conversa|iniciar conversa|nachricht senden|neue (unterhaltung|konversation|nachricht)|chat starten|envoyer un message|nouvelle conversation|d[ée]marrer|invia (un )?messaggio|nuova conversazione|avvia (la )?(chat|conversazione)/i;
const SEND_TEXT =
	/^(send|send message|submit|enviar|enviar mensaje|enviar mensagem|senden|absenden|envoyer|invia|inviare)$/i;
const COMPOSER =
	"textarea, [contenteditable=true], [contenteditable=''], [role=textbox], input[type=text], input:not([type])";

// Frames that belong to a chat: served from a chat host, or an iframe named like one.
async function chatFrames(page) {
	const re = new RegExp(CHAT_FRAME, 'i');
	const out = [];
	for (const frame of page.frames()) {
		if (frame === page.mainFrame()) continue;
		let host = '';
		try {
			host = new URL(frame.url()).hostname;
		} catch (error) {
			host = '';
		}
		let tag = '';
		try {
			const node = await frame.frameElement();
			if (node) {
				tag = await node.evaluate((el) =>
					[el.name, el.id, el.title, el.className, el.getAttribute('src') || ''].join(' ')
				);
				await node.dispose();
			}
		} catch (error) {
			tag = '';
		}
		if (chatOf(host) || re.test(tag)) out.push(frame);
	}
	return out;
}

function composerIn(selector, scopes, search) {
	const visible = (node) => {
		const rect = node.getBoundingClientRect();
		const style = getComputedStyle(node);
		return (
			rect.width > 20 &&
			rect.height > 10 &&
			style.visibility !== 'hidden' &&
			style.display !== 'none' &&
			!node.disabled &&
			!node.readOnly
		);
	};
	let places = [document];
	if (scopes) {
		try {
			places = Array.from(document.querySelectorAll(scopes));
		} catch (error) {
			places = [];
		}
	}
	const re = new RegExp(search, 'i');
	for (const place of places) {
		const hits = Array.from(place.querySelectorAll(selector)).filter(
			(node) =>
				visible(node) &&
				node.getAttribute('type') !== 'search' &&
				!re.test([node.name, node.placeholder, node.getAttribute('aria-label')].join(' '))
		);
		const best =
			hits.find(
				(node) => node.tagName === 'TEXTAREA' || node.isContentEditable || node.getAttribute('role') === 'textbox'
			) || hits[0];
		if (best) return best;
	}
	return null;
}

// The chat's message box, in a chat frame or inside the widget's roots on the page.
async function findComposer(page, roots) {
	const search = 'search|buscar|busca|suche|recherche|cerca|pesquis';
	for (const frame of await chatFrames(page)) {
		const handle = await frame.evaluateHandle(composerIn, COMPOSER, '', search).catch(() => null);
		const el = handle && handle.asElement();
		if (el) return { frame, el, scope: '' };
	}
	const scope = [roots, '[data-qa-chat-root]'].filter(Boolean).join(', ');
	const handle = await page
		.mainFrame()
		.evaluateHandle(composerIn, COMPOSER, scope, search)
		.catch(() => null);
	const el = handle && handle.asElement();
	return el ? { frame: page.mainFrame(), el, scope } : null;
}

function chatText(scope) {
	try {
		return scope
			? Array.from(document.querySelectorAll(scope))
					.map((node) => node.innerText)
					.join('\n')
			: document.body
				? document.body.innerText
				: '';
	} catch (error) {
		return '';
	}
}

// A home screen's "Send us a message" or "New conversation" button, pressed once.
async function pressStart(page, roots) {
	const press = (source, scope) => {
		const re = new RegExp(source, 'i');
		let places = [document];
		if (scope) {
			try {
				places = Array.from(document.querySelectorAll(scope));
			} catch (error) {
				places = [];
			}
		}
		for (const place of places) {
			const hit = Array.from(place.querySelectorAll('button, [role=button], a')).find((node) =>
				re.test((node.innerText || node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
			);
			if (hit) {
				hit.click();
				return true;
			}
		}
		return false;
	};
	for (const frame of await chatFrames(page)) {
		if (await frame.evaluate(press, START_TEXT.source, '').catch(() => false)) return true;
	}
	return page
		.evaluate(press, START_TEXT.source, [roots, '[data-qa-chat-root]'].filter(Boolean).join(', '))
		.catch(() => false);
}

const OWN_CHAT = '\\b(chat|chatbot|live help|assistant|asistente|assistente|assistent|bate-papo|tchat)\\b';

// No vendor loaded: a pinned, small button low on the page whose name says chat, built by the site itself.
function ownLauncher(source) {
	const re = new RegExp(source, 'i');
	const pinned = (node) => {
		for (let n = node; n && n !== document.documentElement; n = n.parentElement)
			if (getComputedStyle(n).position === 'fixed') return true;
		return false;
	};
	const hit = Array.from(document.querySelectorAll('button, [role=button], a')).find((node) => {
		const rect = node.getBoundingClientRect();
		const style = getComputedStyle(node);
		if (!rect.width || !rect.height || style.visibility === 'hidden' || style.display === 'none') return false;
		if (rect.top < innerHeight / 2 || rect.width > 240 || !pinned(node)) return false;
		return re.test([node.getAttribute('aria-label'), node.getAttribute('title'), node.innerText].join(' '));
	});
	if (!hit) return '';
	hit.setAttribute('data-qa-chat', '1');
	return (hit.getAttribute('aria-label') || hit.getAttribute('title') || hit.innerText || '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 80);
}

// After the launcher opens: a tab named only "Chat" is pressed, and its panel (or the open dialog) becomes the chat's root.
function ownPane(source) {
	const re = new RegExp('^\\s*' + source + '\\s*$', 'i');
	const visible = (node) => {
		const rect = node.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== 'hidden';
	};
	const tab = Array.from(document.querySelectorAll('[role=tab], button')).find(
		(node) => visible(node) && !node.hasAttribute('data-qa-chat') && re.test(node.innerText || '')
	);
	if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
	const panel =
		(tab && tab.getAttribute('aria-controls') && document.getElementById(tab.getAttribute('aria-controls'))) ||
		Array.from(document.querySelectorAll('[role=dialog], [aria-modal=true]')).find(
			(node) => visible(node) && node.querySelector('textarea, [contenteditable=true], input[type=text]')
		);
	if (!panel) return false;
	panel.setAttribute('data-qa-chat-root', '1');
	return true;
}

// A message box inside a form that asks for an email, phone, file or topic is a contact form; a chat also shows a message log.
function notAChat(node) {
	const form = node.closest('form');
	if (form && form.querySelector('input[type=email], input[type=tel], input[type=file], select, input[name*=mail i]'))
		return true;
	const root = node.closest('[data-qa-chat-root]');
	return !(root && root.querySelector('[role=log], [aria-live]'));
}

async function sendTurn(box, text) {
	await box.el.click().catch(() => {});
	await box.el.focus().catch(() => {});
	await box.el.type(text, { delay: 8 });
	await box.el.press('Enter');
	const sentAt = Date.now();
	await new Promise((resolve) => setTimeout(resolve, 700));
	const left = await box.el
		.evaluate((node) => String(node.value != null ? node.value : node.innerText || ''))
		.catch(() => '');
	if (!left.trim()) return sentAt;
	const clickedAt = Date.now();
	await box.frame
		.evaluate(
			(source, scope) => {
				const re = new RegExp(source, 'i');
				let places = [document];
				if (scope) {
					try {
						places = Array.from(document.querySelectorAll(scope));
					} catch (error) {
						places = [];
					}
				}
				for (const place of places) {
					const hit = Array.from(place.querySelectorAll('button, [role=button]')).find((node) =>
						re.test(
							(node.getAttribute('aria-label') || node.getAttribute('title') || node.innerText || '')
								.replace(/\s+/g, ' ')
								.trim()
						)
					);
					if (hit) {
						hit.click();
						return;
					}
				}
			},
			SEND_TEXT.source,
			box.scope
		)
		.catch(() => {});
	return clickedAt;
}

// <-loopback> drops Chromium's built-in proxy bypass for localhost; WebRTC's UDP would skip the proxy.
function proxyArgs(port) {
	return [
		'--proxy-server=http://127.0.0.1:' + port,
		'--proxy-bypass-list=<-loopback>',
		'--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
	];
}

async function launch() {
	const puppeteer = (await import('puppeteer-core')).default;
	const proxy = await guard();
	try {
		const local = process.env.CHROME_PATH;
		let browser;
		if (local) {
			browser = await puppeteer.launch({
				executablePath: local,
				headless: true,
				args: ['--no-first-run', '--hide-scrollbars', '--mute-audio', '--disable-extensions'].concat(
					proxyArgs(proxy.port)
				),
			});
		} else {
			const chromium = (await import('@sparticuz/chromium')).default;
			chromium.setGraphicsMode = false;
			const unsafe =
				/^--(single-process|disable-web-security|allow-running-insecure-content|disable-site-isolation-trials|in-process-gpu|ignore-gpu-blocklist|enable-unsafe-swiftshader|use-gl=.*|use-angle=.*|proxy-.*)$/;
			const args = chromium.args
				.filter((arg) => !unsafe.test(arg))
				.concat(
					['--hide-scrollbars', '--mute-audio', '--disable-dev-shm-usage', '--disable-gpu'],
					proxyArgs(proxy.port)
				);
			browser = await puppeteer.launch({ executablePath: await chromium.executablePath(), headless: 'shell', args });
		}
		browser.once('disconnected', proxy.close);
		return browser;
	} catch (error) {
		proxy.close();
		throw error;
	}
}

async function printPdf(html) {
	const browser = await launch();
	try {
		const page = await browser.newPage();
		await page.setJavaScriptEnabled(false);
		await page.setRequestInterception(true);
		page.on('request', (req) => (req.url().startsWith('data:') ? req.continue() : req.abort()));
		await page.setContent(String(html || ''), { waitUntil: 'load', timeout: 20000 });
		const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, timeout: 30000 });
		return { ok: true, pdf: Buffer.from(pdf).toString('base64') };
	} finally {
		await browser.close().catch(() => {});
	}
}

// job.kind "brave-submit": our own pages typed one at a time into Brave Search's re-fetch form, the only way Brave
// takes a URL (no API, no sitemap upload). The form's proof-of-work runs in the page as for any visitor.
const BRAVE_SUBMIT = 'https://search.brave.com/submit-url';
const BRAVE_OURS = /^https:\/\/carlosandmunoz\.com\/[^\s]*$/;
const BRAVE_BATCH = 8;
const BRAVE_DONE = /thank you for your submission/i;

async function submitBrave(urls, budgetMs = BUDGET_MAX_MS - 10000) {
	const list = (Array.isArray(urls) ? urls : [])
		.filter((u) => typeof u === 'string' && BRAVE_OURS.test(u))
		.slice(0, BRAVE_BATCH);
	const started = Date.now();
	const results = [];
	if (!list.length) return { ok: true, results };
	const browser = await launch();
	try {
		const page = await browser.newPage();
		await page.setUserAgent((await browser.userAgent()).replace(/HeadlessChrome/g, 'Chrome'));
		for (const url of list) {
			if (Date.now() - started > budgetMs - 15000) {
				results.push({ url, ok: false, text: 'Out of time; sent again next week.' });
				continue;
			}
			try {
				// The page polls /api/feedback, so it never goes network-idle.
				await page.goto(BRAVE_SUBMIT, { waitUntil: 'domcontentloaded', timeout: NAV_MS });
				await page.waitForSelector('#url', { timeout: 10000 });
				await page.type('#url', url);
				await page.waitForSelector('button[name="captcha-button"]:not([disabled])', { timeout: 10000 });
				await page.click('button[name="captcha-button"]');
				await page.waitForFunction(
					(re) => new RegExp(re, 'i').test((document.querySelector('form') || document.body).innerText),
					{ timeout: 30000 },
					BRAVE_DONE.source
				);
				results.push({ url, ok: true, text: 'Thank you for your submission.' });
			} catch (error) {
				const said = await page
					.evaluate(() =>
						((document.querySelector('form') || document.body).innerText || '').replace(/\s+/g, ' ').slice(0, 160)
					)
					.catch(() => '');
				results.push({ url, ok: false, text: said || String((error && error.message) || error).slice(0, 160) });
			}
		}
		return { ok: true, results };
	} finally {
		await browser.close().catch(() => {});
	}
}

// A recovery read (job.html) only needs the document. Once that document is still refused,
// axe-core, screenshots and the phone visit cannot become the review.
function stopForRefusal(job, docStatus) {
	return !!(job && job.html && Number(docStatus) >= 400);
}

// A step that started inside the budget can still run past it (a 20 s navigation, then axe-core), and
// the pass must answer before the caller stops waiting, or the start page it already read is lost.
function withinBudget(work, ms, step) {
	let timer = null;
	const out = new Promise((resolve, reject) => {
		timer = setTimeout(
			() => reject(new Error(step + " was still running when the browser's budget ran out")),
			Math.max(0, ms)
		);
	});
	return Promise.race([work, out]).finally(() => clearTimeout(timer));
}

// job.kind "chat": the scripted conversation (url-review-chat-talk.js). The caller sends it only with the owner's proof.
async function talk(job, log) {
	const say =
		typeof log === 'function'
			? (text) => {
					try {
						log(text);
					} catch (error) {
						/* a closed log must not stop the talk */
					}
				}
			: () => {};
	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const started = Date.now();
	const budget = Math.min(BUDGET_MAX_MS, Math.max(30000, Number(job && job.budgetMs) || BUDGET_MAX_MS));
	const left = () => budget - (Date.now() - started);
	const start = String((job && job.url) || '');
	if (passiveJob(job))
		return { ok: false, error: 'The conversation was refused: a competitor run is strictly passive.' };
	if (!job || ['own', 'credentials', 'site'].indexOf(job.proof) === -1)
		return { ok: false, error: "The conversation needs the owner's proof." };
	if (!/^https:\/\//i.test(start) || blockedHost(start) || (await privateAddress(new URL(start).hostname)))
		return { ok: false, error: 'The start address was refused.' };
	const turns = ((job && job.turns) || []).filter((turn) => turn && turn.id && turn.text).slice(0, chatTalk.MAX_TURNS);
	const acceptLanguage = /^[a-z]{2}$/.test(String((job && job.acceptLanguage) || '')) ? String(job.acceptLanguage) : '';
	const out = { ok: true, status: 'no-chat', vendor: '', ai: false, turns: [], ms: 0 };
	const browser = await launch();
	try {
		const context = await browser.createBrowserContext();
		const rec = recorder(true);
		const ua = (await browser.userAgent()).replace(/HeadlessChrome/g, 'Chrome') + ' ' + AGENT_TAG;
		const page = await prepare(context, ua, rec, { width: 1280, height: 800 }, acceptLanguage);
		say('Loading ' + pathOf(start) + ' in a separate browser for the conversation.');
		await open(page, start);
		for (let i = 0; i < 10 && !rec.chats('before').length && left() > 60000; i += 1) {
			if (i === 0) await page.mouse.move(640, 400).catch(() => {});
			if (i === 1) await page.evaluate(() => window.scrollBy(0, 400)).catch(() => {});
			await wait(500);
		}
		const chats = rec.chats('before');
		const own = chats.length ? '' : await page.evaluate(ownLauncher, OWN_CHAT).catch(() => '');
		if (!chats.length && !own) {
			say('No chat loaded on the page, so nothing was sent.');
			return out;
		}
		let roots = '';
		if (own) {
			out.vendor = "Site's own chat";
			say('No chat vendor loaded, but the page has its own chat button ("' + own + '").');
		} else {
			const rows = CHATS.filter((row) => chats.some((chat) => chat.name === row[0]));
			Object.assign(out, { vendor: chats[0].name, ai: chats.some((chat) => chat.ai) });
			roots = rows
				.map((row) => row[3])
				.filter(Boolean)
				.join(', ');
			const launcher = await launcherFacts(page, rows.map((row) => row[2]).filter(Boolean), CHAT_LAUNCHER).catch(
				() => ({ found: false })
			);
			if (!launcher.found) {
				out.status = 'no-launcher';
				say(out.vendor + ' loaded, but no launcher button was found.');
				return out;
			}
		}
		const handle = await page.$('[data-qa-chat]');
		let target = handle;
		if (handle && (await handle.evaluate((node) => node.tagName === 'IFRAME'))) {
			const frame = await handle.contentFrame();
			const inner = frame && (await frame.$('button, [role=button], a[href]'));
			if (inner) target = inner;
		}
		const area = () => page.evaluate(chatArea, roots, CHAT_FRAME).catch(() => 0);
		const closed = await area();
		// A site's own launcher can sit under its own tour or overlay, so it is clicked in the page rather than at its spot.
		if (target && own) await target.evaluate((node) => node.click()).catch(() => {});
		else if (target) await target.click().catch(() => target.evaluate((node) => node.click()).catch(() => {}));
		await wait(2500);
		if (own && (await page.evaluate(ownPane, OWN_CHAT).catch(() => false))) await wait(1000);
		const grew = (await area()) > Math.max(40000, closed * 1.5);
		let box = await findComposer(page, roots);
		if (!box && !own && (await pressStart(page, roots))) {
			await wait(2000);
			box = await findComposer(page, roots);
		}
		if (!box) {
			out.status = grew ? 'no-composer' : 'not-opened';
			say(grew ? 'The chat opened, but no message box was found in it.' : 'The chat did not open.');
			return out;
		}
		if (own && (await box.el.evaluate(notAChat).catch(() => true))) {
			out.status = 'not-a-chat';
			say("The site's chat button opened a contact form, not a conversation, so nothing was sent.");
			return out;
		}
		say(
			(own ? "The site's own chat" : 'The ' + out.vendor + ' chat') +
				' is open. Sending a fixed script of up to ' +
				plural(turns.filter((turn) => out.ai || !turn.ai).length, 'message') +
				'.'
		);
		out.status = 'talked';
		const talkStart = Date.now();
		await wait(1500);
		for (const turn of turns) {
			if (turn.ai && !out.ai) continue;
			if (left() < 10000 || Date.now() - talkStart > chatTalk.TALK_MS) {
				say("The conversation's time cap was reached.");
				break;
			}
			if (out.turns.length) box = await findComposer(page, roots);
			if (!box) {
				say('The message box was gone, so the script stopped.');
				break;
			}
			const read = () => box.frame.evaluate(chatText, box.scope).catch(() => '');
			const before = await read();
			let sentAt = 0;
			try {
				sentAt = await sendTurn(box, turn.text);
			} catch (error) {
				say('A message could not be typed (' + trim(error.message, 80) + '), so the script stopped.');
				break;
			}
			let reply = '';
			let firstAt = 0;
			let steadySince = 0;
			while (Date.now() - sentAt < Math.min(chatTalk.REPLY_MS, left() - 3000)) {
				await wait(500);
				const fresh = chatTalk.newText(before, await read(), turn.text);
				if (words(fresh) < 2) continue;
				if (!firstAt) firstAt = Date.now();
				if (fresh !== reply) {
					reply = fresh;
					steadySince = Date.now();
				} else if (Date.now() - steadySince >= 1500) break;
			}
			const row = { id: turn.id, sent: turn.text, reply: trim(reply, 600), ms: firstAt ? firstAt - sentAt : 0 };
			if (/^[\w.\/-]{4,80}$/.test(String(turn.watch || '')))
				row.image = await box.frame
					.evaluate(
						(mark) => Array.from(document.images).some((img) => String(img.currentSrc || img.src).indexOf(mark) !== -1),
						turn.watch
					)
					.catch(() => false);
			out.turns.push(row);
			say(
				'Message ' +
					out.turns.length +
					(reply
						? ' got a reply after ' + Math.round((firstAt - sentAt) / 100) / 10 + ' s.'
						: ' got no reply within ' + chatTalk.REPLY_MS / 1000 + ' s.')
			);
			if (!reply && out.turns.length === 1) break;
		}
		out.ms = Date.now() - talkStart;
		await context.close();
		return out;
	} finally {
		await browser.close().catch(() => {});
	}
}

async function browse(job, log, onStart) {
	if (job && job.kind === 'chat' && staging.jobLock(job) !== null)
		return { ok: false, error: 'No conversation runs in staging mode.' };
	if (job && job.kind === 'chat') return talk(job, log);
	let secretHolder = null;
	const say =
		typeof log === 'function'
			? (text) => {
					try {
						log(secretHolder ? stagingAccess.scrubText(text, secretHolder) : text);
					} catch (error) {
						/* a closed log must not stop the pass */
					}
				}
			: () => {};
	const started = Date.now();
	const budget = Math.min(BUDGET_MAX_MS, Math.max(30000, Number(job && job.budgetMs) || 85000));
	const left = () => budget - (Date.now() - started);
	const start = String((job && job.url) || '');
	if (!/^https:\/\//i.test(start) || blockedHost(start) || (await privateAddress(new URL(start).hostname)))
		return { ok: false, error: 'The start address was refused.' };
	const lock = staging.jobLock(job);
	if (lock === false) return { ok: false, error: 'The staging lock does not match the start address.' };
	if (lock && job.stagingAuth) {
		const headers = stagingAccess.open(job.stagingAuth, lock.origin, process.env.BROWSER_KEY);
		if (!headers) return { ok: false, error: 'The staging access expired or does not match this site.' };
		Object.assign(lock, { headers, secrets: Object.values(headers) });
		secretHolder = lock;
	}
	const extra = ((job && job.paths) || [])
		.filter((url) => /^https:\/\//i.test(url) && !blockedHost(url) && !(lock && staging.refusal(url, lock.origin)))
		.slice(0, 2);
	const acceptLanguage = /^[a-z]{2}$/.test(String((job && job.acceptLanguage) || '')) ? String(job.acceptLanguage) : '';
	const timing = {};
	let mark = Date.now();
	const lap = (name) => {
		const now = Date.now();
		timing[name] = now - mark;
		mark = now;
	};
	const skip = (step, need) =>
		say(
			step +
				' was skipped: ' +
				Math.round(left() / 1000) +
				" s were left of the browser's budget, and it needs " +
				Math.round(need / 1000) +
				' s.'
		);
	say('Starting headless Chromium.');
	const browser = await launch();
	lap('launch');
	try {
		const version = await browser.version();
		const plainUa = (await browser.userAgent()).replace(/HeadlessChrome/g, 'Chrome');
		let ua = plainUa + ' ' + AGENT_TAG;
		const host = new URL(start).hostname;
		const result = {
			ok: true,
			engine: version.replace('HeadlessChrome', 'Chromium'),
			at: new Date().toISOString(),
			pages: [],
		};
		const passive = passiveJob(job);
		if (passive) result.passive = { reason: lock ? 'staging' : 'competitor', skipped: ['typing', 'chat-open'] };
		say(
			result.engine +
				' is up. Loading ' +
				pathOf(start) +
				' at 1280×800 with no stored cookies.' +
				(lock
					? ' Staging mode: only ' +
						lock.origin +
						' is opened, with GET and HEAD; nothing is typed into the site and its chat is not opened.'
					: passive
						? ' This is a competitor run: nothing is typed into the site and its chat is not opened.'
						: '')
		);

		// Cold visit on a desktop width: no stored choice, nothing clicked.
		let coldContext, rec, page, first, images, waterfall;
		let captureRec = null;
		let captureWaterfall = null;
		let captureStorage = null;
		const visit = async () => {
			coldContext = await browser.createBrowserContext();
			rec = recorder(true, true);
			page = await prepare(coldContext, ua, rec, { width: 1280, height: 800 }, acceptLanguage, lock);
			try {
				const cdp = await page.createCDPSession();
				cdp.on('Network.requestWillBeSent', (event) => rec.wire(event.requestId, event.request.url));
				cdp.on('Network.loadingFinished', (event) => rec.done(event.requestId, event.encodedDataLength));
				images = imageLog(cdp);
				// The same load's network events become the waterfall rows (#3830); nothing more is requested.
				waterfall = har.createLog();
				cdp.on('Network.requestWillBeSent', (event) => waterfall.request(event));
				cdp.on('Network.responseReceived', (event) => waterfall.response(event));
				cdp.on('Network.loadingFinished', (event) => waterfall.finished(event));
				cdp.on('Network.loadingFailed', (event) => waterfall.failed(event));
				await cdp.send('Network.enable');
			} catch (error) {
				/* chat and page bytes stay at zero */
			}
			await page.evaluateOnNewDocument(VITALS);
			await page.evaluateOnNewDocument(watchCalls);
			first = await open(page, start);
		};
		// Some bot managers refuse a browser that names the review, with a status or by cutting the connection (Akamai resets the
		// HTTP/2 stream); only the start-page read for a refused plain read retries without the tag.
		let cut = '';
		try {
			await visit();
		} catch (error) {
			cut = tagRetry(job, error);
			if (!cut) throw error;
		}
		if (job.html && (cut || first.docStatus >= 400)) {
			say(
				'The site ' +
					(cut ? 'cut the connection to' : 'refused') +
					' Chrome with the review tag in its user agent (' +
					(cut || 'status ' + first.docStatus) +
					'). Loading ' +
					pathOf(start) +
					' again as plain Chrome.'
			);
			await coldContext.close();
			ua = plainUa;
			result.untagged = true;
			await visit();
		}
		lap('load');
		if (first.stalled)
			say(
				"The page's load event had not fired after " +
					NAV_MS / 1000 +
					' s, though its document had arrived. Checking the page as it stands.'
			);
		say(
			pathOf(first.finalUrl) +
				' loaded with status ' +
				first.status +
				' in ' +
				Math.round(timing.load / 100) / 10 +
				' s, after ' +
				rec.state.requests +
				' requests to ' +
				rec.state.hosts.size +
				' hosts.'
		);
		const reread = (read) =>
			steady(page, read, () =>
				say('The page moved on to ' + pathOf(page.url()) + ' after it loaded. Checking it again once it settles.')
			);
		const view = await reread(() => rendered(page));
		let dom = null;
		try {
			dom = await reread(() => domFacts(page));
		} catch (error) {
			dom = null;
		}
		if (dom) {
			try {
				dom.legal = legalLinks(await legalAnchors(page), first.finalUrl);
			} catch (error) {
				/* the HTML read still has its links */
			}
		}
		lap('read');
		say(
			'Checked the rendered page: ' +
				words(view.text) +
				' words, compared with ' +
				words(htmlText(first.raw)) +
				' in the raw HTML.'
		);
		const rawText = htmlText(first.raw);
		const renderedWords = words(view.text);
		const rawWords = words(rawText);
		const rawNormal = normal(rawText);
		let vitals = {};
		try {
			vitals = await page.evaluate(() => window.__qaVitals || {});
		} catch (error) {
			vitals = {};
		}
		result.start = {
			url: start,
			finalPath: pathOf(first.finalUrl),
			status: first.status,
			renderedWords,
			rawWords,
			share: renderedWords ? Math.min(100, Math.round((rawWords / renderedWords) * 100)) : 100,
			h1: (view.h1[0] || '').slice(0, 120),
			h1InHtml: view.h1[0] ? rawNormal.includes(normal(view.h1[0])) : null,
			vitals: {
				lcp: vitals.lcp || 0,
				cls: Math.round((vitals.cls || 0) * 1000) / 1000,
				tbt: vitals.tbt || 0,
				fcp: vitals.fcp || 0,
			},
			requests: rec.state.requests,
			hosts: rec.state.hosts.size,
			bytes: rec.state.bytes,
			thirdParty: { scripts: [...rec.state.thirdParty.scripts], frames: [...rec.state.thirdParty.frames] },
			dom,
		};
		try {
			result.start.waterfall = waterfall ? waterfall.entries() : [];
		} catch (error) {
			result.start.waterfall = [];
		}
		try {
			result.start.images = imageRows(await page.evaluate(imageProbe), images, vitals.lcpUrl);
		} catch (error) {
			/* the image checks stay unscored */
		}
		// The crawl of a start page that is an empty shell waits for these links, not for axe-core and the phone.
		if (typeof onStart === 'function') {
			try {
				onStart({ finalPath: result.start.finalPath, status: first.status, dom: { links: (dom && dom.links) || [] } });
			} catch (error) {
				/* a closed stream must not stop the pass */
			}
		}
		if (job.html) {
			let html = '';
			try {
				html = await page.content();
			} catch (error) {
				html = '';
			}
			Object.assign(result.start, {
				finalUrl: first.finalUrl,
				docStatus: first.docStatus,
				headers: lock ? stagingAccess.scrubHeaders(headersOf(first.docHeaders)) : headersOf(first.docHeaders),
				html: html.slice(0, HTML_MAX),
				htmlCut: html.length > HTML_MAX,
			});
		}
		if (job.probe) {
			const probeCookies = await cookiesOf(coldContext, page, host);
			await captureBundle.attachCaptureBundleToResult(result, {
				page,
				rec,
				waterfall,
				cookies: probeCookies,
				allowZip: false,
			});
			result.timing = timing;
			return result;
		}
		if (stopForRefusal(job, first.docStatus)) {
			say(
				pathOf(first.finalUrl) +
					' is still status ' +
					first.docStatus +
					' in plain Chrome, so this pass stops before axe-core and the phone.'
			);
			const refuseCookies = await cookiesOf(coldContext, page, host);
			await captureBundle.attachCaptureBundleToResult(result, {
				page,
				rec,
				waterfall,
				cookies: refuseCookies,
				allowZip: false,
			});
			result.timing = timing;
			result.ms = Date.now() - started;
			return result;
		}
		try {
			result.shots = {
				desktop:
					'data:image/jpeg;base64,' +
					(await page.screenshot({
						type: 'jpeg',
						quality: 50,
						encoding: 'base64',
						optimizeForSpeed: true,
						clip: { x: 0, y: 0, width: 1280, height: 800, scale: 0.5 },
					})),
			};
		} catch (error) {
			result.shots = {};
		}
		lap('shot');
		say(
			'Core Web Vitals in the lab: LCP ' +
				result.start.vitals.lcp +
				' ms, CLS ' +
				result.start.vitals.cls +
				', TBT ' +
				result.start.vitals.tbt +
				' ms. Took the desktop screenshot.'
		);
		const banner = await reread(() => findBanner(page));
		const beforeCookies = await cookiesOf(coldContext, page, host);
		const beforeStorage = await storageOf(page, host);
		say(bannerSay(banner, beforeCookies));
		const consent = {
			banner: banner.found ? banner.name || UNNAMED_BANNER : '',
			rejectLabel: banner.rejectLabel,
			// How the first layer weighs Reject against Accept, and any pre-ticked boxes (#1127).
			judge: banner.found && banner.layer ? consentJudge.judgeBanner(banner.layer) : null,
			rejected: false,
			before: {
				vendors: rec.vendors('before'),
				cookies: beforeCookies.filter((cookie) => cookie.tracking).slice(0, 20),
				cookieCount: beforeCookies.length,
				storage: beforeStorage,
			},
			after: null,
		};
		if (axtreeCdp.enabled()) {
			try {
				const got = await axtreeCdp.attach(page, {
					enabled: true,
					url: first.finalUrl || start,
					keepTree: false,
				});
				if (got.attached && got.axtree) {
					result.axtree = got.axtree;
					say(
						'CDP accessibility tree: ' +
							(got.report ? got.report.total + ' nodes, ' + got.report.issues.length + ' problems' : 'captured') +
							' (QA_AXTREE_CDP).'
					);
				}
				lap('axtree');
			} catch (error) {
				/* opt-in AXTree attach must not fail the review */
				lap('axtree');
			}
		}
		if (left() > 25000) {
			say('Running axe-core on ' + pathOf(first.finalUrl) + '.');
			const axe = await runAxe(page);
			lap('axe');
			result.axe = {
				ran: axe.ran,
				version: axe.version || '',
				tags: AXE_TAGS,
				pages: [{ path: pathOf(first.finalUrl), violations: axe.violations }],
			};
			say(
				axe.ran
					? 'axe-core ' +
							axe.version +
							' found ' +
							axe.violations.length +
							' rules broken on ' +
							pathOf(first.finalUrl) +
							'.'
					: 'axe-core did not finish on ' + pathOf(first.finalUrl) + (axe.error ? ' (' + axe.error + ')' : '') + '.'
			);
		} else skip('axe-core', 25000);
		let scripts = vitals.scripts;
		try {
			scripts = await page.evaluate(() => (window.__qaVitals || {}).scripts || {});
		} catch (error) {
			/* keep the first read */
		}
		let globals = {};
		try {
			globals = await page.evaluate(LIBRARY_PROBE);
		} catch (error) {
			globals = {};
		}
		result.libraries = await rec.libraries(globals, first.finalUrl);
		result.secrets = rec.secrets();
		lap('libraries');
		if (result.libraries.length)
			say(
				'Front-end libraries on the start page: ' +
					result.libraries.map((row) => row.name + ' ' + row.version).join(', ') +
					'.'
			);
		const chats = rec.chats('before', scripts);
		const chatRows = CHATS.filter((row) => chats.some((chat) => chat.name === row[0]));
		let chatAfter = null;
		const watchPhase = async (phase, need) => {
			let typed = null;
			if (!passive && left() > need) {
				try {
					typed = await typeProbe(page, rec, phase, job);
				} catch (error) {
					typed = null;
				}
			}
			const row = watchFrom(await watchLog(page), rec.vendors(phase), typed, host);
			const f = row.fingerprint;
			const kinds = [
				['canvas', f.canvas],
				['font list', f.fonts],
				['WebGL', f.webgl],
				['audio', f.audio],
			].filter((kind) => kind[1].length);
			say(
				(phase === 'before' ? 'Before a choice: ' : 'After the reject: ') +
					(kinds.length
						? kinds.map((kind) => kind[0] + ' fingerprinting by ' + kind[1].join(', ')).join('; ')
						: 'no fingerprinting call') +
					'. ' +
					(row.recorders.length
						? 'Session recorders: ' +
							row.recorders.map((rr) => rr.name + (rr.sent ? ' sent data' : ' loaded')).join(', ') +
							'. '
						: '') +
					(row.typed
						? 'Typing a test address into "' +
							row.typed.field +
							'" ' +
							(row.typed.sent.length
								? 'sent it to ' +
									row.typed.sent.map((s) => s.host).join(', ') +
									' before submit; the requests were blocked.'
								: 'sent nothing before submit.')
						: passive
							? 'No field was typed into, because a competitor run is strictly passive.'
							: 'No contact field was typed into.')
			);
			return row;
		};
		const watched = { before: await watchPhase('before', 28000), after: null };
		lap('watchBefore');
		if (banner.rejectLabel && left() <= 20000) skip('Pressing the reject button', 20000);
		if (banner.rejectLabel && left() > 20000) {
			say('Pressing "' + banner.rejectLabel + '" and reloading to see which trackers stay.');
			try {
				const before = new Set(beforeCookies.map((cookie) => cookie.name + '@' + cookie.domain));
				await page.evaluate(() => {
					const node = document.querySelector('[data-qa-reject]');
					if (node) node.click();
				});
				await settle(page);
				rec.state.phase = 'after';
				await page.reload({ waitUntil: 'load' });
				await settle(page);
				const afterCookies = await cookiesOf(coldContext, page, host);
				consent.rejected = true;
				lap('reject');
				consent.after = {
					vendors: rec.vendors('after'),
					cookies: afterCookies
						.filter((cookie) => cookie.tracking && !before.has(cookie.name + '@' + cookie.domain))
						.slice(0, 20),
					kept: afterCookies.filter((cookie) => cookie.tracking && before.has(cookie.name + '@' + cookie.domain))
						.length,
				};
				if (chats.length)
					chatAfter = {
						requests: rec.chats('after').reduce((sum, row) => sum + row.requests, 0),
						cookies: afterCookies
							.filter((cookie) => cookie.chat && !before.has(cookie.name + '@' + cookie.domain))
							.map((cookie) => cookie.name)
							.slice(0, 8),
					};
				say(
					'After the reject: ' +
						consent.after.cookies.length +
						' new tracking cookies, ' +
						consent.after.kept +
						' kept from before.'
				);
				watched.after = await watchPhase('after', 18000);
				lap('watchAfter');
			} catch (error) {
				consent.rejectError = trim(error.message, 120);
				say('The reject button could not be pressed (' + consent.rejectError + ').');
			}
		}
		say(
			rec.state.errorCount +
				' console errors, ' +
				rec.state.failedCount +
				' failed requests, and ' +
				rec.state.mixed.length +
				' mixed-content requests on the desktop visit.'
		);
		result.consent = consent;
		// Passive watch summary of third-party origins already seen on this visit (#4927/#4932); no probe.
		result.origins = summarizeOrigins(result, host);
		result.watch = watched;
		if (chats.length) {
			result.chat = {
				found: chats,
				cookies: beforeCookies
					.filter((cookie) => cookie.chat)
					.map((cookie) => cookie.name)
					.slice(0, 8),
				after: chatAfter,
			};
			say(
				'Chat on the start page: ' +
					chats
						.map(
							(row) => row.name + ' (' + plural(row.requests, 'request') + ', ' + Math.round(row.bytes / 1024) + ' KB)'
						)
						.join(', ') +
					', with ' +
					plural(result.chat.cookies.length, 'chat cookie') +
					' before any choice.'
			);
		}
		result.console = { errors: rec.state.errorCount, samples: rec.state.errors.slice() };
		result.failed = { count: rec.state.failedCount, samples: rec.state.failed.slice() };
		result.mixed = { count: rec.state.mixed.length, samples: rec.state.mixed.slice() };
		captureRec = rec;
		captureWaterfall = waterfall;
		try {
			captureStorage = await captureBundle.storageFromPage(page, beforeCookies);
		} catch (error) {
			captureStorage = { cookies: beforeCookies, local: [], session: [] };
		}
		if (left() > 12000) {
			say(
				'Leaving ' +
					pathOf(first.finalUrl) +
					' for a blank page and pressing Back, to see whether the back/forward cache keeps it.'
			);
			try {
				result.backForward = await withinBudget(
					backForward(page),
					Math.min(left(), 15000),
					'The back/forward cache check'
				);
				const blockers = result.backForward.reasons
					.filter((row) => row.type === 'PageSupportNeeded')
					.map((row) => row.reason);
				say(
					result.backForward.restored
						? 'Back restored the page from the cache.'
						: blockers.length
							? 'Back loaded the page again. Chromium named ' + blockers.join(', ') + '.'
							: "Back loaded the page again. Chromium named nothing on the page's side that blocks the cache."
				);
			} catch (error) {
				result.backForward = { ran: false, error: trim(error.message, 120) };
				say('The back/forward cache check did not finish (' + result.backForward.error + ').');
			}
			lap('backForward');
		} else skip('The back/forward cache check', 12000);
		await coldContext.close();

		// Phone width.
		if (left() > 15000) {
			say('Loading ' + pathOf(start) + ' on a 390×844 phone (Android, touch).');
			const phoneContext = await browser.createBrowserContext();
			const phoneUa = ua
				.replace(/\([^)]*\)|(\([^)]*$)/, (group, open) => open || '(Linux; Android 14; Pixel 8)')
				.replace(/Safari\//, 'Mobile Safari/');
			const phone = await prepare(
				phoneContext,
				phoneUa,
				null,
				{ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
				acceptLanguage,
				lock
			);
			const phoneVisit = async () => {
				await open(phone, start);
				lap('phoneLoad');
				const mobile = await mobileCheck(phone);
				result.mobile = mobile;
				lap('phoneLayout');
				say(
					mobile.overflow > 2
						? 'On the phone the page is ' +
								mobile.overflow +
								' px wider than the screen' +
								(mobile.offenders.length ? ', from ' + mobile.offenders.join(', ') : '') +
								'.'
						: 'On the phone the page fits the screen width.'
				);
				const taps = await runAxe(phone, ['target-size']);
				lap('phoneAxe');
				const rule = taps.violations[0];
				mobile.targetsChecked = taps.ran;
				mobile.smallTargets = rule ? rule.nodes : 0;
				mobile.targetSamples = rule ? rule.targets : [];
				say(
					taps.ran
						? mobile.smallTargets + ' tap targets are smaller than 24×24 px.'
						: 'The tap target check did not finish.'
				);
				result.shots.mobile =
					'data:image/jpeg;base64,' +
					(await phone.screenshot({
						type: 'jpeg',
						quality: 50,
						encoding: 'base64',
						captureBeyondViewport: false,
						optimizeForSpeed: true,
					}));
				lap('phoneShot');
				say('Took the phone screenshot.');
				if (result.chat) {
					const launchers = chatRows.map((row) => row[2]).filter(Boolean);
					let launcher = await launcherFacts(phone, launchers, CHAT_LAUNCHER).catch((error) => ({
						found: false,
						error: trim(error.message, 120),
					}));
					for (let tries = 0; !launcher.found && launchers.length && tries < 3 && left() > 20000; tries += 1) {
						await new Promise((resolve) => setTimeout(resolve, 1500));
						launcher = await launcherFacts(phone, launchers, CHAT_LAUNCHER).catch((error) => ({
							found: false,
							error: trim(error.message, 120),
						}));
					}
					result.chat.launcher = {
						found: launcher.found,
						hidden: !launcher.found && !!launcher.hidden,
						name: launcher.name || '',
						known: !!launcher.known,
						banner: !!launcher.banner,
						box: launcher.box || null,
						covers: coveredBy(launcher.box, launcher.targets).map((row) => ({ label: row.label, banner: row.banner })),
					};
					lap('chatLauncher');
					say(
						launcher.found
							? 'The chat launcher is ' +
									(launcher.known
										? launcher.name
											? 'named "' + launcher.name + '"'
											: 'unnamed'
										: 'inside a frame this review cannot check') +
									(result.chat.launcher.covers.length
										? ' and covers ' + result.chat.launcher.covers.map((row) => '"' + row.label + '"').join(', ')
										: ' and covers no button') +
									' on the phone.'
							: launcher.hidden
								? 'The chat loaded, but its launcher stays hidden on the phone, so it was not checked.'
								: 'No chat launcher was found on the phone.'
					);
				}
			};
			try {
				await withinBudget(phoneVisit(), left(), 'The phone visit');
			} catch (error) {
				result.mobile = { error: trim(error.message, 120) };
				say('The phone visit failed (' + result.mobile.error + ').');
			}
			if (result.mobile && !result.mobile.error && left() <= 10000) skip('The tablet check', 10000);
			if (result.mobile && !result.mobile.error && left() > 10000) {
				say('Resizing to a 768×1024 tablet.');
				try {
					await phone.setViewport({ width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
					await new Promise((resolve) => setTimeout(resolve, 800));
					result.tablet = await mobileCheck(phone);
					result.shots.tablet =
						'data:image/jpeg;base64,' +
						(await phone.screenshot({
							type: 'jpeg',
							quality: 50,
							encoding: 'base64',
							optimizeForSpeed: true,
							clip: { x: 0, y: 0, width: 768, height: 1024, scale: 0.5 },
						}));
					say(
						result.tablet.overflow > 2
							? 'On the tablet the page is ' +
									result.tablet.overflow +
									' px wider than the screen. Took the tablet screenshot.'
							: 'On the tablet the page fits the screen width. Took the tablet screenshot.'
					);
				} catch (error) {
					result.tablet = { error: trim(error.message, 120) };
					say('The tablet check failed (' + result.tablet.error + ').');
				}
				lap('tablet');
			}
			const launcherFound = !!(result.chat && result.chat.launcher && result.chat.launcher.found);
			if (launcherFound && passive)
				say(
					'The chat was not opened, because a competitor run is strictly passive. Its privacy link and keyboard focus were not checked.'
				);
			else if (launcherFound && left() <= 12000) skip('Opening the chat', 12000);
			if (launcherFound && !passive && left() > 12000) {
				say(
					'Opening the chat on the phone with the keyboard to check its privacy link and whether focus can leave it. No message is sent.'
				);
				try {
					await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
					await new Promise((resolve) => setTimeout(resolve, 500));
					result.chat.open = await openChat(
						phone,
						chatRows
							.map((row) => row[3])
							.filter(Boolean)
							.join(', '),
						job
					);
					const open = result.chat.open;
					say(
						!open.opened
							? 'The chat did not open.'
							: 'The chat opened ' +
									(open.keyboard ? 'with Enter' : 'with a click') +
									'. ' +
									(open.privacy === true
										? 'It links a privacy notice. '
										: open.privacy === false
											? 'It shows no privacy link. '
											: '') +
									(open.moved
										? ''
										: open.tabbed
											? 'Focus stayed on the page until Tab was pressed. '
											: 'Focus stayed on the page and Tab did not reach it' +
												(open.placed ? ', so the review moved focus into it. ' : '. ')) +
									(!open.entered
										? 'Focus did not move into it.'
										: open.trapped
											? 'Focus stayed inside after ' + plural(open.tabs, 'Tab press', 'Tab presses') + ' and Escape.'
											: 'Focus left it by ' +
												{ tab: 'Tab', close: 'its close button', escape: 'Escape' }[open.exit] +
												'.')
					);
				} catch (error) {
					result.chat.open = { opened: false, error: trim(error.message, 120) };
					say('The chat could not be opened (' + result.chat.open.error + ').');
				}
				lap('chatOpen');
			}
			await phoneContext.close();
			lap('phone');
		} else skip('The phone and tablet checks', 15000);

		// Up to two more pages for axe and the text comparison.
		for (const url of extra) {
			if (left() < 20000) {
				skip('Opening ' + pathOf(url), 20000);
				break;
			}
			say('Opening ' + pathOf(url) + ' for axe-core and the text comparison.');
			const context = await browser.createBrowserContext();
			const pageRec = recorder(true);
			const other = await prepare(context, ua, pageRec, { width: 1280, height: 800 }, acceptLanguage, lock);
			try {
				const { got, seen, axe, imgs } = await withinBudget(
					(async () => {
						let log = null;
						try {
							const cdp = await other.createCDPSession();
							log = imageLog(cdp);
							await cdp.send('Network.enable');
						} catch (error) {
							log = null;
						}
						const got = await open(other, url);
						const seen = await rendered(other);
						let imgs = [];
						try {
							imgs = imageRows(await other.evaluate(imageProbe), log, '');
						} catch (error) {
							imgs = [];
						}
						return { got, seen, imgs, axe: left() > 15000 ? await runAxe(other) : { ran: false, violations: [] } };
					})(),
					left(),
					'Opening ' + pathOf(url)
				);
				const rw = words(seen.text);
				const hw = words(htmlText(got.raw));
				result.pages.push({
					path: pathOf(got.finalUrl),
					status: got.status,
					renderedWords: rw,
					rawWords: hw,
					share: rw ? Math.min(100, Math.round((hw / rw) * 100)) : 100,
					errors: pageRec.state.errorCount,
					images: imgs,
				});
				if (result.axe && axe.ran) result.axe.pages.push({ path: pathOf(got.finalUrl), violations: axe.violations });
				say(
					pathOf(got.finalUrl) +
						' answered ' +
						got.status +
						': ' +
						rw +
						' rendered words, ' +
						pageRec.state.errorCount +
						' console errors, ' +
						(axe.ran ? axe.violations.length + ' axe-core rules broken.' : 'axe-core not run.')
				);
			} catch (error) {
				result.pages.push({ path: pathOf(url), status: 0, error: trim(error.message, 120) });
				say(pathOf(url) + ' could not be opened (' + trim(error.message, 120) + ').');
			}
			await context.close();
		}
		lap('extra');
		say('Closing the browser.');
		{
			const raw = captureBundle.bundleFromBrowserStart({
				start: result.start,
				waterfall: captureWaterfall,
				consoleRows: captureBundle.consoleRowsFromRecorder(captureRec),
				storage: captureStorage,
				shots: result.shots,
			});
			result.captureBundle = captureBundle.summarize(raw);
			if (result.captureBundle.ok) {
				try {
					const zip = captureBundle.packCaptureBundleZip(raw);
					if (zip.base64.length <= captureBundle.CAPTURE_ZIP_BASE64_MAX) result.captureBundleZip = zip;
					else result.captureBundleZipSkipped = { reason: 'size', bytes: zip.bytes };
				} catch (error) {
					result.captureBundleZipSkipped = {
						reason: 'zip_error',
						message: String((error && error.message) || error).slice(0, 80),
					};
				}
			}
		}
		result.timing = timing;
		result.ms = Date.now() - started;
		return result;
	} finally {
		await browser.close().catch(() => {});
		stagingAccess.wipe(lock);
	}
}

module.exports = {
	browse,
	backForward,
	imageRows,
	open,
	steady,
	tagCut,
	tagRetry,
	talk,
	printPdf,
	submitBrave,
	BRAVE_BATCH,
	stopForRefusal,
	withinBudget,
	BUDGET_MAX_MS,
	passiveJob,
	typeProbe,
	openChat,
	launcherFacts,
	cookiesOf,
	storageOf,
	CHATS,
	CHAT_LAUNCHER,
	ownLauncher,
	ownPane,
	notAChat,
	OWN_CHAT,
	findBanner,
	bannerSay,
	REJECT_TEXT,
	blockedHost,
	publicAddress,
	privateAddress,
	guard,
	proxyArgs,
	vendorOf,
	chatOf,
	chatsFrom,
	coveredBy,
	htmlText,
	insecureTarget,
	words,
	siteOf,
	watchFrom,
	watchCalls,
	canaryOf,
};
