'use strict';

/**
 * Read-only audit helpers for GCP API key HTTP referrer / application restrictions (#3971, #4887).
 * Does not call gcloud or mutate keys.
 */

const DEFAULT_PROJECT = 'carlosm-interactive-cv';

const ROLES = {
	browser: {
		id: 'browser',
		displayName: 'Browser key (auto created by Firebase)',
		kind: 'http-referrer',
	},
	gemini: {
		id: 'gemini',
		displayName: 'Gemini API Key',
		kind: 'server-api',
		apiServices: ['generativelanguage.googleapis.com'],
	},
	android: {
		id: 'android',
		displayName: 'Android key (auto created by Firebase)',
		kind: 'android-app',
	},
};

/** Expected Browser-key HTTP referrers after #3971 (also printed by the audit script). */
const EXPECTED_BROWSER_REFERRERS = [
	'https://carlosandmunoz.com/*',
	'https://www.carlosandmunoz.com/*',
	'https://qalabreview.com/*',
	'https://www.qalabreview.com/*',
	'https://carlosm-interactive-cv.web.app/*',
	'https://carlosm-interactive-cv.firebaseapp.com/*',
	'http://localhost:8765/*',
	'http://localhost:8768/*',
	'http://localhost:8642/*',
	'http://127.0.0.1:8765/*',
	'http://127.0.0.1:8768/*',
	'http://127.0.0.1:8642/*',
	'http://localhost/*',
	'http://127.0.0.1/*',
];

function normalizeReferrer(pattern) {
	let p = String(pattern || '').trim();
	if (!p) return '';
	if (!p.includes('://') && !p.startsWith('*.')) {
		p = 'https://' + p;
	}
	if (!p.endsWith('/*') && !p.endsWith('*')) {
		p = p.replace(/\/$/, '') + '/*';
	}
	return p.toLowerCase();
}

function referrerPrefix(pattern) {
	const n = normalizeReferrer(pattern);
	if (n.endsWith('/*')) return n.slice(0, -1);
	if (n.endsWith('*')) return n.slice(0, -1);
	return n.endsWith('/') ? n : n + '/';
}

/** True when an allowed GCP referrer pattern covers a required origin path. */
function patternAllows(allowed, required) {
	const a = normalizeReferrer(allowed);
	const r = normalizeReferrer(required);
	if (a === r) return true;
	const ap = referrerPrefix(a);
	const rp = referrerPrefix(r);
	return rp.startsWith(ap);
}

function extractReferrers(restrictions) {
	const list = restrictions && restrictions.browserKeyRestrictions && restrictions.browserKeyRestrictions.allowedReferrers;
	return Array.isArray(list) ? list.map((x) => String(x).trim()).filter(Boolean) : [];
}

function apiServices(restrictions) {
	const targets = (restrictions && restrictions.apiTargets) || [];
	return targets.map((t) => String((t && t.service) || '').trim()).filter(Boolean);
}

function findKeyByRole(keys, role) {
	const list = Array.isArray(keys) ? keys : [];
	return list.find((k) => String(k.displayName || '').trim() === role.displayName) || null;
}

function missingReferrers(expected, allowed) {
	const have = allowed.slice();
	return expected.filter((need) => !have.some((a) => patternAllows(a, need)));
}

function extraReferrers(expected, allowed) {
	return allowed.filter((a) => !expected.some((need) => patternAllows(a, need)));
}

function auditBrowserKey(key, expected = EXPECTED_BROWSER_REFERRERS) {
	const allowed = extractReferrers(key && key.restrictions);
	const missing = missingReferrers(expected, allowed);
	const extra = extraReferrers(expected, allowed);
	return {
		role: ROLES.browser.id,
		displayName: ROLES.browser.displayName,
		uid: key && key.uid,
		ok: allowed.length > 0 && missing.length === 0,
		allowedReferrers: allowed,
		missing,
		extra,
		note: allowed.length === 0 ? 'No HTTP referrer restriction (browserKeyRestrictions unset).' : '',
	};
}

function auditGeminiKey(key, role = ROLES.gemini) {
	const services = apiServices(key && key.restrictions);
	const referrers = extractReferrers(key && key.restrictions);
	const want = role.apiServices || [];
	const missingApi = want.filter((s) => !services.includes(s));
	const extraApi = services.filter((s) => !want.includes(s));
	const ok = missingApi.length === 0 && referrers.length === 0;
	return {
		role: role.id,
		displayName: role.displayName,
		uid: key && key.uid,
		ok,
		apiServices: services,
		missingApi,
		extraApi,
		allowedReferrers: referrers,
		note:
			referrers.length > 0
				? 'HTTP referrer restriction is set; Gemini is server-only in this project and callers use Secret Manager from Cloud Functions.'
				: 'Server key: API-restricted only (no HTTP referrer). Do not add browser referrers without moving callers off this key.',
	};
}

function auditAndroidKey(key) {
	const apps =
		key &&
		key.restrictions &&
		key.restrictions.androidKeyRestrictions &&
		key.restrictions.androidKeyRestrictions.allowedApplications;
	const list = Array.isArray(apps) ? apps : [];
	return {
		role: ROLES.android.id,
		displayName: ROLES.android.displayName,
		uid: key && key.uid,
		ok: list.length > 0,
		allowedApplications: list,
		note: list.length ? '' : 'Android app restriction missing.',
	};
}

function auditKeyRingBase(keys) {
	const browserKey = findKeyByRole(keys, ROLES.browser);
	const geminiKey = findKeyByRole(keys, ROLES.gemini);
	const androidKey = findKeyByRole(keys, ROLES.android);
	return {
		project: DEFAULT_PROJECT,
		expectedBrowserReferrers: EXPECTED_BROWSER_REFERRERS.slice(),
		browser: browserKey ? auditBrowserKey(browserKey) : { role: 'browser', ok: false, error: 'Browser key not found' },
		gemini: geminiKey ? auditGeminiKey(geminiKey) : { role: 'gemini', ok: false, error: 'Gemini API Key not found' },
		android: androidKey ? auditAndroidKey(androidKey) : { role: 'android', ok: false, error: 'Android key not found' },
	};
}

function auditKeyRing(keys) {
	return finalizeAudit(auditKeyRingBase(keys));
}

function finalizeAudit(report) {
	report.ok = report.browser.ok && report.gemini.ok && report.android.ok;
	return report;
}

function formatReport(report) {
	const lines = [];
	lines.push('GCP API key referrer audit (#3971) — read-only');
	lines.push('Project: ' + (report.project || DEFAULT_PROJECT));
	lines.push('');
	lines.push('Expected Browser-key referrers:');
	for (const r of report.expectedBrowserReferrers || EXPECTED_BROWSER_REFERRERS) lines.push('  - ' + r);
	lines.push('');
	for (const section of ['browser', 'gemini', 'android']) {
		const row = report[section];
		if (!row) continue;
		lines.push(section.toUpperCase() + ': ' + (row.displayName || section) + (row.uid ? ' (' + row.uid + ')' : ''));
		lines.push('  status: ' + (row.ok ? 'OK' : 'FAIL'));
		if (row.error) lines.push('  error: ' + row.error);
		if (row.allowedReferrers && row.allowedReferrers.length) {
			lines.push('  allowedReferrers:');
			for (const r of row.allowedReferrers) lines.push('    - ' + r);
		}
		if (row.missing && row.missing.length) {
			lines.push('  missing:');
			for (const r of row.missing) lines.push('    - ' + r);
		}
		if (row.extra && row.extra.length) {
			lines.push('  extra (review):');
			for (const r of row.extra) lines.push('    - ' + r);
		}
		if (row.apiServices && row.apiServices.length) lines.push('  apiTargets: ' + row.apiServices.join(', '));
		if (row.note) lines.push('  note: ' + row.note);
		lines.push('');
	}
	lines.push('Overall: ' + (report.ok ? 'PASS' : 'FAIL'));
	return lines.join('\n');
}

function manualRestrictionSteps(project = DEFAULT_PROJECT) {
	const lines = [];
	lines.push('## Manual API key restrictions (#3971)');
	lines.push('');
	lines.push(
		'Read-only audit: `node scripts/api-key-referrer-audit.js` (signed-in `gcloud` with API Keys Viewer on project `' +
			project +
			'`).'
	);
	lines.push('');
	lines.push('### Browser key (`Browser key (auto created by Firebase)`)');
	lines.push('1. Cloud Console → APIs & Services → Credentials → that key → **Application restrictions** → **HTTP referrers**.');
	lines.push('2. Add each referrer below (one per line). Keep existing **API restrictions** (Firebase + Identity Toolkit services).');
	lines.push('3. Use **Check existing usage → Skip** only if Google warns about unrelated services that have their own keys.');
	lines.push('4. Smoke: `curl` Identity Toolkit without `Referer` → 403; with `Referer: https://carlosandmunoz.com/` → not 403.');
	lines.push('');
	for (const r of EXPECTED_BROWSER_REFERRERS) lines.push('- `' + r + '`');
	lines.push('');
	lines.push('### Gemini API Key');
	lines.push('- **Do not** add HTTP referrer restrictions: callers are server-side (Cloud Functions / scripts) via Secret Manager.');
	lines.push('- Keep **API restrictions** limited to `generativelanguage.googleapis.com`.');
	lines.push('');
	lines.push('### Android key');
	lines.push('- Keep **Android apps** restriction (Jarvis package + SHA-1). Auth REST uses the separate `Android Auth REST (#3971)` key.');
	lines.push('');
	lines.push('Never delete auto-created Firebase keys. This repo does not apply changes automatically.');
	return lines.join('\n');
}

module.exports = {
	DEFAULT_PROJECT,
	ROLES,
	EXPECTED_BROWSER_REFERRERS,
	normalizeReferrer,
	patternAllows,
	extractReferrers,
	apiServices,
	findKeyByRole,
	missingReferrers,
	extraReferrers,
	auditBrowserKey,
	auditGeminiKey,
	auditAndroidKey,
	auditKeyRing,
	finalizeAudit,
	formatReport,
	manualRestrictionSteps,
};