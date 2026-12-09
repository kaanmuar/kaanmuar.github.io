'use strict';
/* Scheduled monitoring (#1135, related #534): a signed-in owner asks for a daily or weekly re-review of one site, and
   gets one mail only when the new run is worse than the last one. Skeleton MVP: no payment; entitlement() is the one
   place pricing and credits plug in later (pricing TBD).

   url_review_watches/<id>, id = first 32 hex of sha256(email:host):
   { uid, email, host, cadence: 'daily'|'weekly', lang, enabled, alertEmail, alertCategories, alertMinVerdict,
     lastRunAt, lastReportId, nextRunAt, lastAlertAt, lastAlertReportId, retryAfter, failCount, leaseUntil,
     disabledReason, createdAt, updatedAt }
   alertCategories (secrets|takeover|tls|payment|score) and alertMinVerdict (risk|fail) gate which delta reasons mail (#4831).
   `uid` is the sign-in provider uid and can be '' for email-link sessions, so the owner key is `email` (the same key
   the account export and delete use). In the MVP alertEmail is always the signed-in address: a watch never mails a
   third party.

   The tick (index.js watchReviews) is a dry run until WATCH_LIVE=1: it picks due rows and reports them, with no crawl.
   Live, it reuses the review intake the past-report re-run uses and saves each run as a url_reviews row linked to the
   previous one (watchOf). The mail follows the existing watch-mail gate (CONTINUOUS_WATCH_MAIL_SEND=on). Everything
   here is pure or takes its I/O through `deps`, so the tests need no Firestore. */
const crypto = require('crypto');
const watchFindings = require('./url-review-watch-findings');

const COLLECTION = 'url_review_watches';
const CADENCES = ['daily', 'weekly'];
const LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
const HOUR = 3600000;
const INTERVAL_MS = { daily: 24 * HOUR, weekly: 7 * 24 * HOUR };
// A tick that runs a little early still counts, so a watch is not pushed a whole tick later every cycle.
const SLACK_MS = HOUR;
const LEASE_MS = 20 * 60000;
const RETRY_MS = 6 * HOUR;
const MAX_FAILS = 5;
const MAX_PER_OWNER = 3;
// Scores wobble by a point or two between runs; mail only for a real drop.
const MIN_DROP = 3;
const MIN_AREA_DROP = 10;
// Per-watch alert rules (#4831): which finding groups + score drops may mail, and the worst verdict that counts.
const ALERT_CATEGORIES = ['secrets', 'takeover', 'tls', 'payment', 'score'];
const ALERT_MIN_VERDICTS = ['risk', 'fail'];
const VERDICT_RANK = { risk: 1, fail: 2 };

const emailOf = (value) => {
	const e = String(value || '')
		.trim()
		.toLowerCase();
	return /^[^\s@/]+@[^\s@/][^\s@/.]*\.[^\s@/]+$/.test(e) && e.length <= 200 ? e : '';
};

function bareOf(host) {
	return String(host || '')
		.trim()
		.toLowerCase()
		.replace(/^https?:\/\//, '')
		.replace(/^www\./, '')
		.split(/[/?#]/)[0]
		.split(':')[0];
}

// A public hostname only: at least one dot, letters in the last label (so no IP literal), no localhost.
function validHost(bare) {
	return (
		bare.length <= 253 &&
		/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(bare) &&
		!/\.(?:local|localhost|internal|lan|home|test|invalid)$/.test(bare)
	);
}

function idOf(email, host) {
	return crypto
		.createHash('sha256')
		.update(emailOf(email) + ':' + bareOf(host))
		.digest('hex')
		.slice(0, 32);
}

const msOf = (value) =>
	value && typeof value.toDate === 'function' ? value.toDate().getTime() : Date.parse(value || '') || 0;

/** Normalize alert category list from body; empty/missing means all categories (current default). */
function cleanAlertCategories(raw) {
	if (raw == null || raw === '') return ALERT_CATEGORIES.slice();
	const list = Array.isArray(raw)
		? raw
		: String(raw)
				.split(/[,|]/)
				.map((s) => s.trim().toLowerCase())
				.filter(Boolean);
	const out = [...new Set(list.filter((c) => ALERT_CATEGORIES.includes(c)))];
	return out.length ? out : null;
}

function cleanAlertMinVerdict(raw) {
	if (raw == null || raw === '') return 'risk';
	const v = String(raw).toLowerCase();
	return ALERT_MIN_VERDICTS.includes(v) ? v : null;
}

/** What the account API accepts for one watch. `owner` is the signed-in session: { email, uid }. */
function clean(body, owner) {
	const b = body || {};
	const email = emailOf(owner && owner.email);
	if (!email) return { ok: false, error: 'Sign in to watch a site.' };
	const host = bareOf(b.host);
	if (!validHost(host)) return { ok: false, error: 'Give the site as a public host name, like example.com.' };
	const cadence = b.cadence == null || b.cadence === '' ? 'weekly' : String(b.cadence).toLowerCase();
	if (!CADENCES.includes(cadence)) return { ok: false, error: 'Cadence is daily or weekly.' };
	const out = {
		ok: true,
		id: idOf(email, host),
		email,
		uid: String((owner && owner.uid) || ''),
		host,
		cadence,
		lang: LANGS.includes(b.lang) ? b.lang : 'en',
		enabled: b.enabled !== false && b.enabled !== 'false',
	};
	// Omit when the client did not send rules so upsert keeps the prior row (#4831).
	if (Object.prototype.hasOwnProperty.call(b, 'alertCategories')) {
		const alertCategories = cleanAlertCategories(b.alertCategories);
		if (!alertCategories) return { ok: false, error: 'Alert categories are secrets, takeover, tls, payment or score.' };
		out.alertCategories = alertCategories;
	}
	if (Object.prototype.hasOwnProperty.call(b, 'alertMinVerdict')) {
		const alertMinVerdict = cleanAlertMinVerdict(b.alertMinVerdict);
		if (!alertMinVerdict) return { ok: false, error: 'Alert minimum is risk or fail.' };
		out.alertMinVerdict = alertMinVerdict;
	}
	return out;
}

const PILOT_MS = 30 * 24 * HOUR;
const PILOT_STATUSES = ['waitlisted', 'invited', 'active_30d', 'completed', 'expired'];
const PILOT_DEFAULT_CAP = 10;

/** Read concierge pilot fields from url_review_accounts (#4802). Expired pilots fall back to free. */
function accountWatch(account, now) {
	const a = account || {};
	const at = Number(now) || Date.now();
	const expires = msOf(a.watchPilotExpiresAt);
	const active = a.watchPilot === true && (!expires || expires > at);
	const limit = Number(a.watchSiteLimit);
	return {
		pilot: active,
		cap: active && limit > 0 ? Math.floor(limit) : 0,
		expiresAt: active && expires ? new Date(expires).toISOString() : '',
		cadenceAllow: CADENCES.includes(a.watchCadenceAllow) ? a.watchCadenceAllow : '',
	};
}

/**
 * Pricing stub + concierge pilot (#4802). `rows` are the owner's watches. Optional `account` is the
 * url_review_accounts doc (watchPilot / watchSiteLimit). Env WATCH_MAX_PER_OWNER still overrides the free floor.
 */
function entitlement(rows, host, env, account, now) {
	const e = env || {};
	const pilot = accountWatch(account, now);
	const freeCap = Number(e.WATCH_MAX_PER_OWNER) > 0 ? Number(e.WATCH_MAX_PER_OWNER) : MAX_PER_OWNER;
	const cap = pilot.pilot && pilot.cap > 0 ? pilot.cap : freeCap;
	const active = (rows || []).filter((row) => row.enabled === true && row.host !== host).length;
	const plan = pilot.pilot ? 'pilot' : 'mvp-free';
	if (active >= cap)
		return {
			ok: false,
			plan,
			cap,
			pilot: pilot.pilot,
			pilotExpiresAt: pilot.expiresAt,
			why: 'You can watch up to ' + cap + ' sites for now.',
			priceTbd: !pilot.pilot,
		};
	return {
		ok: true,
		plan,
		cap,
		pilot: pilot.pilot,
		pilotExpiresAt: pilot.expiresAt,
		priceTbd: !pilot.pilot,
	};
}

/** Desk / admin body to start or end a 30-day watch pilot (no Stripe). */
function cleanPilotActivate(body) {
	const b = body || {};
	const email = emailOf(b.email);
	if (!email) return { ok: false, error: 'That address is missing.' };
	if (b.on === false)
		return { ok: true, email, on: false, watchSiteLimit: 0, cadenceAllow: '', days: 0 };
	const cap = b.watchSiteLimit == null || b.watchSiteLimit === '' ? PILOT_DEFAULT_CAP : Number(b.watchSiteLimit);
	if (!(cap >= 4 && cap <= 50 && Math.floor(cap) === cap))
		return { ok: false, error: 'Pilot site limit is a whole number from 4 to 50.' };
	const cadence = b.cadenceAllow == null || b.cadenceAllow === '' ? 'daily' : String(b.cadenceAllow).toLowerCase();
	if (!CADENCES.includes(cadence)) return { ok: false, error: 'Cadence is daily or weekly.' };
	const days = b.days == null || b.days === '' ? 30 : Number(b.days);
	if (!(days >= 7 && days <= 90)) return { ok: false, error: 'Pilot length is 7 to 90 days.' };
	return { ok: true, email, on: true, watchSiteLimit: cap, cadenceAllow: cadence, days: Math.floor(days) };
}

/** Suggested cap, cadence, and length when the desk activates a pilot from a list row (#4852). */
function pilotDeskActivateDefaults(row) {
	const r = row || {};
	let cap = Number(r.cap);
	if (!(cap >= 4 && cap <= 50 && Math.floor(cap) === cap)) {
		const requested = Number(r.requestedCap);
		if (requested >= 4 && requested <= 50 && Math.floor(requested) === requested) cap = requested;
		else if (r.requestedTier === 'starter') cap = TIER_CAPS.starter;
		else if (r.requestedTier === 'growth') cap = TIER_CAPS.growth;
		else cap = PILOT_DEFAULT_CAP;
	}
	const cadence = CADENCES.includes(r.cadenceAllow)
		? r.cadenceAllow
		: CADENCES.includes(r.cadencePref)
			? r.cadencePref
			: 'daily';
	return { watchSiteLimit: cap, cadenceAllow: cadence, days: 30 };
}

/** Account + interest patches when the desk activates or ends a pilot. `clear` lists fields to delete. */
function pilotActivatePatch(input, now) {
	const at = Number(now) || Date.now();
	const iso = new Date(at).toISOString();
	if (!input || !input.on) {
		return {
			account: { watchPilot: false },
			clear: ['watchSiteLimit', 'watchCadenceAllow', 'watchPilotExpiresAt', 'watchPilotStartedAt'],
			interest: { pilotStatus: 'expired', pilotEndedAt: iso, updatedAt: iso },
			expiresAt: '',
		};
	}
	const expiresAt = new Date(at + input.days * 24 * HOUR).toISOString();
	return {
		account: {
			watchPilot: true,
			watchSiteLimit: input.watchSiteLimit,
			watchCadenceAllow: input.cadenceAllow,
			watchPilotStartedAt: iso,
			watchPilotExpiresAt: expiresAt,
		},
		clear: [],
		interest: {
			pilotStatus: 'active_30d',
			pilotStartedAt: iso,
			pilotExpiresAt: expiresAt,
			updatedAt: iso,
		},
		expiresAt,
	};
}

/* Waitlist for bigger watch tiers (#4795). The free cap stays MAX_PER_OWNER; owners who hit it can say which preview
   tier they would want. No billing, no payment data: one row per owner, url_review_watch_interest/<id>, id = first 32 hex
   of sha256(email). Caps here are the preview "Est." sizes, 0 is a custom (Agency) size. */
const INTEREST_COLLECTION = 'url_review_watch_interest';
const TIER_CAPS = { starter: 5, growth: 20, agency: 0 };
const ALERT_PREFS = ['email', 'slack-later'];

/** What the interest endpoint accepts. `owner` is the signed-in session: { email, uid }. */
function cleanInterest(body, owner) {
	const b = body || {};
	const email = emailOf(owner && owner.email);
	if (!email) return { ok: false, error: 'Sign in to join the waitlist.' };
	const tier = String(b.requestedTier || '').toLowerCase();
	if (!Object.prototype.hasOwnProperty.call(TIER_CAPS, tier))
		return { ok: false, error: 'Pick Starter, Growth or Agency.' };
	const cap = b.requestedCap == null || b.requestedCap === '' ? TIER_CAPS[tier] : Number(b.requestedCap);
	if (cap !== TIER_CAPS[tier]) return { ok: false, error: 'That site count does not match the tier.' };
	const cadence = b.cadencePref == null || b.cadencePref === '' ? 'weekly' : String(b.cadencePref).toLowerCase();
	if (!CADENCES.includes(cadence)) return { ok: false, error: 'Cadence is daily or weekly.' };
	const alert = b.alertPref == null || b.alertPref === '' ? 'email' : String(b.alertPref).toLowerCase();
	if (!ALERT_PREFS.includes(alert)) return { ok: false, error: 'Alerts are email or Slack later.' };
	return {
		ok: true,
		id: crypto.createHash('sha256').update(email).digest('hex').slice(0, 32),
		email,
		requestedTier: tier,
		requestedCap: cap,
		cadencePref: cadence,
		alertPref: alert,
		lang: LANGS.includes(b.lang) ? b.lang : '',
	};
}

/** The next interest doc; a repeat request updates the row and keeps its first createdAt / pilot fields. */
function interestRow(existing, input, now) {
	const at = new Date(now).toISOString();
	const prior = existing || {};
	const status = PILOT_STATUSES.includes(prior.pilotStatus) ? prior.pilotStatus : 'waitlisted';
	return {
		email: input.email,
		requestedTier: input.requestedTier,
		requestedCap: input.requestedCap,
		cadencePref: input.cadencePref,
		alertPref: input.alertPref,
		lang: LANGS.includes(input.lang) ? input.lang : LANGS.includes(prior.lang) ? prior.lang : '',
		pilotStatus: status === 'expired' || status === 'completed' ? 'waitlisted' : status,
		createdAt: prior.createdAt || at,
		updatedAt: at,
		pilotStartedAt: prior.pilotStartedAt || '',
		pilotExpiresAt: prior.pilotExpiresAt || '',
		pilotInvitedAt: prior.pilotInvitedAt || '',
		notes: prior.notes || '',
	};
}

/** Mark waitlist as invited after the offer mail goes out. */
function interestInvitedPatch(now) {
	const at = new Date(now).toISOString();
	return { pilotStatus: 'invited', pilotInvitedAt: at, updatedAt: at };
}

/* Desk list + expiry reminders for the concierge pilot (#4813). Pure: callers read Firestore and pass plain rows. */
const DAY_MS = 24 * HOUR;
const PILOT_STATUS_ORDER = { active_30d: 0, invited: 1, waitlisted: 2, expired: 3, completed: 4 };

/**
 * Merge waitlist interest rows with url_review_accounts docs that have watchPilot set into one desk list, keyed by
 * email. `status` follows the interest row, except an account pilot whose expiry has passed reads `expired`.
 * Active pilots come first, soonest expiry first, then invited, then waitlisted (oldest first).
 */
function pilotDeskRows(interest, accounts, now) {
	const at = Number(now) || Date.now();
	const byEmail = new Map();
	const slot = (email) => {
		if (!byEmail.has(email)) byEmail.set(email, { email });
		return byEmail.get(email);
	};
	(interest || []).forEach((i) => {
		const email = emailOf(i && i.email);
		if (!email) return;
		Object.assign(slot(email), {
			status: PILOT_STATUSES.includes(i.pilotStatus) ? i.pilotStatus : 'waitlisted',
			requestedTier: i.requestedTier || '',
			requestedCap: Number(i.requestedCap) || 0,
			cadencePref: i.cadencePref || '',
			lang: LANGS.includes(i.lang) ? i.lang : '',
			createdAt: i.createdAt || '',
			pilotStartedAt: i.pilotStartedAt || '',
			pilotExpiresAt: i.pilotExpiresAt || '',
			pilotInvitedAt: i.pilotInvitedAt || '',
			reminders: Array.isArray(i.pilotReminders) ? i.pilotReminders.map(String) : [],
		});
	});
	(accounts || []).forEach((a) => {
		const email = emailOf((a && (a.email || a.id)) || '');
		if (!email || !a || a.watchPilot !== true) return;
		const row = slot(email);
		const expires = msOf(a.watchPilotExpiresAt);
		const live = !expires || expires > at;
		Object.assign(row, {
			accountPilot: true,
			cap: Number(a.watchSiteLimit) > 0 ? Math.floor(Number(a.watchSiteLimit)) : 0,
			cadenceAllow: CADENCES.includes(a.watchCadenceAllow) ? a.watchCadenceAllow : '',
			pilotStartedAt: a.watchPilotStartedAt ? new Date(msOf(a.watchPilotStartedAt)).toISOString() : row.pilotStartedAt || '',
			pilotExpiresAt: expires ? new Date(expires).toISOString() : row.pilotExpiresAt || '',
			note: String(a.watchPilotNote || ''),
			status: live ? 'active_30d' : 'expired',
		});
	});
	return Array.from(byEmail.values())
		.map((row) => {
			const expires = msOf(row.pilotExpiresAt);
			const active = row.status === 'active_30d' && row.accountPilot === true && (!expires || expires > at);
			return Object.assign(
				{
					requestedTier: '',
					requestedCap: 0,
					cadencePref: '',
					lang: '',
					cap: 0,
					cadenceAllow: '',
					createdAt: '',
					pilotStartedAt: '',
					pilotExpiresAt: '',
					pilotInvitedAt: '',
					note: '',
					reminders: [],
					accountPilot: false,
				},
				row,
				{
					pilot: active,
					daysLeft: expires && active ? Math.max(0, Math.ceil((expires - at) / DAY_MS)) : null,
				}
			);
		})
		.sort((a, b) => {
			const order = (PILOT_STATUS_ORDER[a.status] || 0) - (PILOT_STATUS_ORDER[b.status] || 0);
			if (order) return order;
			if (a.status === 'active_30d') return (msOf(a.pilotExpiresAt) || Infinity) - (msOf(b.pilotExpiresAt) || Infinity);
			return msOf(a.createdAt) - msOf(b.createdAt) || a.email.localeCompare(b.email);
		});
}

/** Dedupe key stored on the interest row and used as the mail window: `<days>@<expiresAt>`. A new expiry re-arms it. */
function pilotReminderKey(days, expiresAt) {
	return days + '@' + (new Date(msOf(expiresAt) || 0).toISOString());
}

/**
 * Active pilots that should get an expiry reminder now. `rows` come from pilotDeskRows. `opts.windows` lists the
 * reminder points in days (default [7]; pass [7, 1] for T-1 too). A row gets only its tightest window it has reached,
 * so a missed T-7 does not stack on T-1. Skips pilots with no expiry, expired ones, ones started under 24h ago (a
 * short pilot would otherwise be reminded the moment it opens), and keys already in row.reminders.
 */
function pilotsNeedingReminder(rows, now, opts) {
	const at = Number(now) || Date.now();
	const windows = ((opts && opts.windows) || [7])
		.map(Number)
		.filter((d) => d > 0)
		.sort((a, b) => a - b);
	const out = [];
	(rows || []).forEach((row) => {
		if (!row || !row.pilot || !emailOf(row.email)) return;
		const expires = msOf(row.pilotExpiresAt);
		if (!expires || expires <= at) return;
		const started = msOf(row.pilotStartedAt);
		if (started && at - started < DAY_MS) return;
		const left = expires - at;
		const days = windows.find((d) => left <= d * DAY_MS);
		if (!days) return;
		const key = pilotReminderKey(days, row.pilotExpiresAt);
		if ((row.reminders || []).includes(key)) return;
		out.push({
			email: emailOf(row.email),
			days,
			key,
			expiresAt: new Date(expires).toISOString(),
			daysLeft: Math.max(1, Math.ceil(left / DAY_MS)),
			cap: row.cap || 0,
			lang: LANGS.includes(row.lang) ? row.lang : 'en',
		});
	});
	return out;
}

/** The interest id used by cleanInterest / the desk activate route: first 32 hex of sha256(email). */
function interestIdOf(email) {
	return crypto.createHash('sha256').update(emailOf(email)).digest('hex').slice(0, 32);
}

/** The next doc to write for a set request; keeps the run history when the row already exists. */
function upsert(existing, input, now) {
	const at = new Date(now).toISOString();
	const row = existing || {};
	const turnedOn = input.enabled && row.enabled !== true;
	return Object.assign({}, row, {
		uid: input.uid || row.uid || '',
		email: input.email,
		alertEmail: input.email,
		host: input.host,
		cadence: input.cadence,
		lang: input.lang || row.lang || 'en',
		enabled: input.enabled,
		alertCategories: Array.isArray(input.alertCategories)
			? input.alertCategories.slice()
			: Array.isArray(row.alertCategories)
				? row.alertCategories.slice()
				: ALERT_CATEGORIES.slice(),
		alertMinVerdict:
			input.alertMinVerdict != null && ALERT_MIN_VERDICTS.includes(input.alertMinVerdict)
				? input.alertMinVerdict
				: ALERT_MIN_VERDICTS.includes(row.alertMinVerdict)
					? row.alertMinVerdict
					: 'risk',
		lastRunAt: row.lastRunAt || '',
		lastReportId: row.lastReportId || '',
		// A new or re-enabled watch is due on the next tick; the first run is the baseline and mails nothing.
		nextRunAt: turnedOn || !row.nextRunAt ? at : row.nextRunAt,
		failCount: turnedOn ? 0 : row.failCount || 0,
		retryAfter: turnedOn ? '' : row.retryAfter || '',
		disabledReason: input.enabled ? '' : 'owner',
		createdAt: row.createdAt || at,
		updatedAt: at,
	});
}

/** The row as the account API shows it: no uid, no lease. */
function publicWatch(row) {
	const r = row || {};
	const cats = Array.isArray(r.alertCategories)
		? r.alertCategories.filter((c) => ALERT_CATEGORIES.includes(c))
		: ALERT_CATEGORIES.slice();
	return {
		id: r.id || idOf(r.email, r.host),
		host: r.host || '',
		cadence: r.cadence || 'weekly',
		enabled: r.enabled === true,
		alertEmail: r.alertEmail || '',
		alertCategories: cats.length ? cats : ALERT_CATEGORIES.slice(),
		alertMinVerdict: ALERT_MIN_VERDICTS.includes(r.alertMinVerdict) ? r.alertMinVerdict : 'risk',
		lastRunAt: r.lastRunAt || '',
		lastReportId: r.lastReportId || '',
		nextRunAt: r.nextRunAt || '',
		lastAlertAt: r.lastAlertAt || '',
		disabledReason: r.disabledReason || '',
	};
}

function isDue(row, now) {
	const r = row || {};
	const at = Number(now) || Date.now();
	if (r.enabled !== true || !CADENCES.includes(r.cadence) || !validHost(bareOf(r.host)) || !emailOf(r.alertEmail))
		return false;
	if (msOf(r.leaseUntil) > at) return false;
	if (msOf(r.retryAfter) > at) return false;
	const last = msOf(r.lastRunAt);
	if (!last) return true;
	return at - last >= INTERVAL_MS[r.cadence] - SLACK_MS;
}

/** Due rows, never-run first, then the longest wait; at most `limit`. */
function dueWatches(rows, now, limit) {
	const at = Number(now) || Date.now();
	return (rows || [])
		.filter((row) => isDue(row, at))
		.sort((a, b) => msOf(a.lastRunAt) - msOf(b.lastRunAt) || String(a.id).localeCompare(String(b.id)))
		.slice(0, Math.max(0, limit == null ? 5 : limit));
}

/**
 * Drop reasons the owner silenced via alertCategories / alertMinVerdict (#4831). Missing rules keep today's
 * behavior (all categories, risk+). Score-shaped reasons (drop / area / fresh) need the `score` category.
 */
function filterAlertReasons(reasons, opts) {
	const o = opts || {};
	const cats = Array.isArray(o.alertCategories)
		? o.alertCategories.filter((c) => ALERT_CATEGORIES.includes(c))
		: ALERT_CATEGORIES.slice();
	const allow = new Set(cats.length ? cats : ALERT_CATEGORIES);
	const minV = ALERT_MIN_VERDICTS.includes(o.alertMinVerdict) ? o.alertMinVerdict : 'risk';
	const minRank = VERDICT_RANK[minV] || 1;
	return (reasons || []).filter((reason) => {
		if (!reason) return false;
		if (reason.code === 'drop' || reason.code === 'area' || reason.code === 'fresh') return allow.has('score');
		if (reason.code === 'payment') return allow.has('payment');
		if (reason.code === 'key') {
			if (!allow.has(reason.group)) return false;
			return (VERDICT_RANK[reason.verdict] || 0) >= minRank;
		}
		return true;
	});
}

/**
 * Whether a compareRuns result is bad enough to mail: the overall score fell by MIN_DROP or more, an area fell by
 * MIN_AREA_DROP or more, or a finding is newly failing or risky. A null comparison (first run, or a report with
 * no score) never alerts. With opts.before / opts.after (the two stored reports) it also names high-value findings
 * (new secrets, subdomain takeover, TLS regressions) and flags a changed payment-script inventory (#4811).
 * opts.alertCategories / opts.alertMinVerdict (or opts.row) apply the per-watch digest rules (#4831).
 */
function deltaGate(cmp, opts) {
	const o = opts || {};
	const row = o.row || {};
	const minDrop = Number(o.minDrop) > 0 ? Number(o.minDrop) : MIN_DROP;
	const minArea = Number(o.minAreaDrop) > 0 ? Number(o.minAreaDrop) : MIN_AREA_DROP;
	if (!cmp) return { alert: false, reasons: [] };
	const reasons = [];
	if (cmp.before - cmp.now >= minDrop) reasons.push({ code: 'drop', before: cmp.before, now: cmp.now });
	Object.keys(cmp.areas || {}).forEach((area) => {
		const areaRow = cmp.areas[area];
		if (areaRow && areaRow.before - areaRow.now >= minArea)
			reasons.push({ code: 'area', area, before: areaRow.before, now: areaRow.now });
	});
	// Finding-level reasons (#4811) need the two stored reports: o.before (prior run) and o.after (this run).
	const named = o.before && o.after ? watchFindings.findingReasons(o.before, o.after) : [];
	const claimed = new Set(named.filter((r) => r.code === 'key').map((r) => r.title));
	if (named.some((r) => r.code === 'payment')) {
		const item = ((o.after.insights || {}).findings || []).find((f) => f && f.key === watchFindings.PAYMENT_KEY);
		if (item && item.title) claimed.add(String(item.title));
	}
	named.forEach((reason) => reasons.push(reason));
	if (cmp.freshCount > 0) {
		const titles = cmp.fresh || [];
		const left = titles.filter((title) => !claimed.has(title));
		const count = cmp.freshCount - (titles.length - left.length);
		if (count > 0) reasons.push({ code: 'fresh', count, titles: left });
	}
	const filtered = filterAlertReasons(reasons, {
		alertCategories: o.alertCategories != null ? o.alertCategories : row.alertCategories,
		alertMinVerdict: o.alertMinVerdict != null ? o.alertMinVerdict : row.alertMinVerdict,
	});
	return { alert: filtered.length > 0, reasons: filtered };
}

function ranPatch(row, record, now, extra) {
	const at = new Date(now).toISOString();
	return Object.assign(
		{
			lastRunAt: at,
			lastReportId: record.id,
			nextRunAt: new Date(now + INTERVAL_MS[row.cadence]).toISOString(),
			failCount: 0,
			retryAfter: '',
			leaseUntil: '',
			updatedAt: at,
		},
		extra || {}
	);
}

function failedPatch(row, error, now) {
	const fails = (Number(row.failCount) || 0) + 1;
	const at = new Date(now).toISOString();
	const patch = {
		failCount: fails,
		retryAfter: new Date(now + RETRY_MS).toISOString(),
		lastError: String(error || 'review failed').slice(0, 160),
		leaseUntil: '',
		updatedAt: at,
	};
	if (fails >= MAX_FAILS) Object.assign(patch, { enabled: false, disabledReason: 'failing' });
	return patch;
}

/**
 * One watch, end to end. deps:
 *   review(host, row)          -> a finished url_reviews-shaped record (status, id, report, lang, ...)
 *   loadPrior(id)              -> the stored record for lastReportId, or null
 *   save(record)               -> persists the new record
 *   sendAlert({row, record, prior, cmp, gate}) -> { sent: boolean, why?: string }
 *   compare(prior, report)     -> compareRuns
 *   now()                      -> ms
 * Returns { outcome, patch }: outcome is baseline | quiet | alerted | held | failed.
 */
async function runWatch(row, deps) {
	const now = deps.now ? deps.now() : Date.now();
	let record;
	try {
		record = await deps.review(row.host, row);
	} catch (error) {
		return { outcome: 'failed', patch: failedPatch(row, error && error.message, now) };
	}
	if (!record || record.status !== 'complete' || !record.report)
		return { outcome: 'failed', patch: failedPatch(row, 'review did not complete', now) };

	record.watchOf = row.lastReportId || '';
	record.watchSubId = row.id;
	await deps.save(record);

	const prior = row.lastReportId ? await deps.loadPrior(row.lastReportId) : null;
	if (!prior || !prior.report) return { outcome: 'baseline', patch: ranPatch(row, record, now), record };

	const cmp = deps.compare(prior.report, record.report);
	const gate = deltaGate(cmp, { before: prior.report, after: record.report, row });
	if (!gate.alert) return { outcome: 'quiet', patch: ranPatch(row, record, now), record, cmp, gate };

	let sent = { sent: false, why: 'no-sender' };
	try {
		sent = await deps.sendAlert({ row, record, prior, cmp, gate });
	} catch (error) {
		sent = { sent: false, why: String((error && error.message) || error).slice(0, 80) };
	}
	const at = new Date(now).toISOString();
	return {
		outcome: sent.sent ? 'alerted' : 'held',
		patch: ranPatch(
			row,
			record,
			now,
			sent.sent ? { lastAlertAt: at, lastAlertReportId: record.id } : { heldAlertWhy: sent.why || '' }
		),
		record,
		cmp,
		gate,
	};
}

/**
 * One scheduled tick over the watch rows. dryRun lists what is due and touches nothing. deps adds:
 *   claim(row)                 -> true when this tick holds the lease
 *   finish(row, patch)         -> writes the patch
 *   room()                     -> false when the tick is out of time
 * opts: { live, limit, now }
 */
async function tick(rows, deps, opts) {
	const o = opts || {};
	const now = o.now || Date.now();
	const due = dueWatches(rows, now, o.limit);
	if (!o.live) {
		return {
			live: false,
			due: due.length,
			notes: due.map((row) => 'dry-run: would re-review ' + row.host + ' (' + row.cadence + ')'),
		};
	}
	const notes = [];
	let ran = 0;
	for (const row of due) {
		if (deps.room && !deps.room()) break;
		if (!(await deps.claim(row))) continue;
		const result = await runWatch(row, deps);
		await deps.finish(row, result.patch);
		ran += 1;
		notes.push(row.host + ' ' + result.outcome);
	}
	return { live: true, due: due.length, ran, notes };
}

module.exports = {
	COLLECTION,
	CADENCES,
	INTERVAL_MS,
	SLACK_MS,
	LEASE_MS,
	RETRY_MS,
	MAX_FAILS,
	MAX_PER_OWNER,
	MIN_DROP,
	MIN_AREA_DROP,
	ALERT_CATEGORIES,
	ALERT_MIN_VERDICTS,
	PILOT_MS,
	PILOT_STATUSES,
	PILOT_DEFAULT_CAP,
	emailOf,
	bareOf,
	validHost,
	idOf,
	clean,
	cleanAlertCategories,
	cleanAlertMinVerdict,
	accountWatch,
	entitlement,
	cleanPilotActivate,
	pilotDeskActivateDefaults,
	pilotActivatePatch,
	INTEREST_COLLECTION,
	TIER_CAPS,
	ALERT_PREFS,
	cleanInterest,
	interestRow,
	interestInvitedPatch,
	pilotDeskRows,
	pilotReminderKey,
	pilotsNeedingReminder,
	interestIdOf,
	upsert,
	publicWatch,
	isDue,
	dueWatches,
	filterAlertReasons,
	deltaGate,
	runWatch,
	tick,
};
