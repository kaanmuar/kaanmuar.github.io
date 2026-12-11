'use strict';

/* Secret and key shapes in public content (#4747). Passive only: it reads the HTML of the pages the review already
   fetched and the script files the browser already downloaded. Nothing is requested for it.
   The patterns are written clean-room, informed by the rule set of gitleaks (Zachary Rice, MIT). Every pattern is
   bounded, with no nested quantifiers, so hostile text cannot make a scan slow.
   A hit keeps only the key type, where it was seen and at most its last 4 characters. The matched value itself is
   never stored, logged or quoted.
   Keys that are public by design (Stripe publishable, Google/Firebase web apiKey, Sentry DSN) are listed as
   information, never as a leak. */

const { say, some } = require('./url-review-findings-en');

const MAX_TEXT = 3 * 1024 * 1024;
const MAX_HITS = 20;
const TAIL = 4;
const NEAR = 300;

// level: 'leak' (a credential that grants access) or 'public' (meant to ship to browsers).
// kind: the translated noun for the finding. brand: a proper noun, left untranslated.
// tail: false when the end of the match is a fixed header, not part of the secret.
// near: a word that must appear within NEAR characters, for shapes too generic to stand alone.
const RULES = [
	{
		type: 'aws-access-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'AWS',
		re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
	},
	{
		type: 'stripe-secret',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'Stripe',
		re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,247}\b/g,
	},
	{
		type: 'openai-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'OpenAI',
		// The lookbehind keeps a match from starting inside a longer token, so recheck sees no polynomial backtracking.
		re: /(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,200}T3BlbkFJ[A-Za-z0-9_-]{16,200}/g,
	},
	{
		type: 'anthropic-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'Anthropic',
		re: /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,120}/g,
	},
	{
		type: 'private-key',
		level: 'leak',
		severity: 'critical',
		kind: 'privateKey',
		brand: 'PEM',
		tail: false,
		re: /-----BEGIN (?:[A-Z0-9]{1,12} ){0,3}PRIVATE KEY(?: BLOCK)?-----(?:\s|\\[nr]){0,8}[A-Za-z0-9+/=]{64}/g,
	},
	{
		type: 'gcp-service-account',
		level: 'leak',
		severity: 'critical',
		kind: 'serviceAccount',
		brand: 'Google Cloud',
		tail: false,
		re: /\\?"type\\?"\s{0,4}:\s{0,4}\\?"service_account\\?"/g,
	},
	{
		type: 'google-oauth-secret',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'Google OAuth',
		re: /\bGOCSPX-[A-Za-z0-9_-]{28}\b/g,
	},
	{
		type: 'slack-token',
		level: 'leak',
		severity: 'critical',
		kind: 'token',
		brand: 'Slack',
		re: /\bxox[abposr]-[0-9]{10,13}-[0-9A-Za-z-]{10,200}/g,
	},
	{
		type: 'slack-webhook',
		level: 'leak',
		severity: 'high',
		kind: 'webhook',
		brand: 'Slack',
		re: /hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9+/_-]{30,120}/g,
	},
	{
		type: 'twilio-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'Twilio',
		near: /twilio/i,
		re: /\bSK[0-9a-f]{32}\b/g,
	},
	{
		type: 'sendgrid-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'SendGrid',
		re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g,
	},
	{
		type: 'github-token',
		level: 'leak',
		severity: 'critical',
		kind: 'token',
		brand: 'GitHub',
		re: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g,
	},
	{
		type: 'gitlab-token',
		level: 'leak',
		severity: 'critical',
		kind: 'token',
		brand: 'GitLab',
		re: /\bglpat-[A-Za-z0-9_-]{20}\b/g,
	},
	{
		type: 'mailgun-key',
		level: 'leak',
		severity: 'critical',
		kind: 'key',
		brand: 'Mailgun',
		near: /mailgun/i,
		re: /\bkey-[0-9a-f]{32}\b/g,
	},
	{
		type: 'shopify-token',
		level: 'leak',
		severity: 'critical',
		kind: 'token',
		brand: 'Shopify',
		re: /\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}\b/g,
	},
	{
		type: 'npm-token',
		level: 'leak',
		severity: 'critical',
		kind: 'token',
		brand: 'npm',
		re: /\bnpm_[A-Za-z0-9]{36}\b/g,
	},
	{
		type: 'jwt',
		level: 'leak',
		severity: 'critical',
		kind: 'adminToken',
		brand: 'JWT',
		check: jwtAdmin,
		// Lookbehind instead of \b: a match cannot start inside a longer token, which keeps the scan linear (recheck).
		re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,1000}\.eyJ[A-Za-z0-9_-]{8,4000}\.[A-Za-z0-9_-]{16,1000}/g,
	},
	{
		type: 'stripe-publishable',
		level: 'public',
		severity: 'info',
		brand: 'Stripe pk_live',
		re: /\bpk_live_[0-9A-Za-z]{20,247}\b/g,
	},
	{
		type: 'google-api-key',
		level: 'public',
		severity: 'info',
		brand: 'Google AIza (Firebase web, Maps)',
		re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
	},
	{
		type: 'sentry-dsn',
		level: 'public',
		severity: 'info',
		brand: 'Sentry DSN',
		re: /https:\/\/[0-9a-f]{32}@[0-9a-z.-]{0,80}sentry\.io\/\d{1,12}/g,
	},
];

// Values that are documentation samples or filler, not keys.
const FILLER = /(.)\1{7}|EXAMPLE|PLACEHOLDER|DUMMY|REDACTED/i;

// A JWT counts only when its claims grant admin rights: a Supabase service_role key or an admin role or flag.
// Returns the brand to show, or '' when the token is an ordinary one (a Supabase anon key, a session).
function jwtAdmin(token) {
	const part = String(token).split('.')[1] || '';
	let claims = null;
	try {
		claims = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
	} catch (error) {
		return '';
	}
	if (!claims || typeof claims !== 'object') return '';
	const role = String(claims.role || '').toLowerCase();
	if (role === 'service_role') return 'Supabase service_role';
	const roles = [].concat(claims.roles || [], claims.groups || []).map((value) => String(value).toLowerCase());
	if (
		role === 'admin' ||
		claims.admin === true ||
		claims.is_admin === true ||
		claims.isAdmin === true ||
		roles.some((value) => value === 'admin' || value === 'superuser')
	)
		return 'JWT admin';
	return '';
}

// A script address without query or fragment, which can carry tokens of their own.
function where(raw) {
	const text = String(raw || '');
	try {
		const url = new URL(text);
		return (url.origin + url.pathname).slice(0, 200);
	} catch (error) {
		return text.split(/[?#]/)[0].slice(0, 200);
	}
}

/* One text in, a list of { type, level, severity, kind, brand, where, tail } out. tail is at most the last 4
   characters of the match, or '' when the end is not part of the secret. */
function scan(text, place) {
	const body = String(text || '').slice(0, MAX_TEXT);
	const out = [];
	if (!body) return out;
	const at = where(place);
	for (const rule of RULES) {
		if (rule.near && !rule.near.test(body)) continue;
		rule.re.lastIndex = 0;
		let match;
		while ((match = rule.re.exec(body)) && out.length < MAX_HITS) {
			const value = match[0];
			if (FILLER.test(value)) continue;
			if (rule.near) {
				const around = body.slice(Math.max(0, match.index - NEAR), match.index + value.length + NEAR);
				if (!rule.near.test(around)) continue;
			}
			let brand = rule.brand;
			if (rule.check) {
				brand = rule.check(value);
				if (!brand) continue;
			}
			const tail = rule.tail === false ? '' : value.slice(-TAIL);
			if (out.some((hit) => hit.type === rule.type && hit.tail === tail)) continue;
			out.push({
				type: rule.type,
				level: rule.level,
				severity: rule.severity,
				kind: rule.kind || '',
				brand,
				where: at,
				tail,
			});
		}
		rule.re.lastIndex = 0;
	}
	return out;
}

// Hits from many pages and files, one row per type, tail and place, at most MAX_HITS.
function merge(lists) {
	const out = [];
	(lists || []).forEach((list) =>
		(list || []).forEach((hit) => {
			if (!hit || !hit.type || out.length >= MAX_HITS) return;
			if (out.some((row) => row.type === hit.type && row.tail === hit.tail && row.where === hit.where)) return;
			out.push(hit);
		})
	);
	return out;
}

const RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

function item(hit) {
	const vars = { brand: hit.brand, where: hit.where, tail: hit.tail };
	if (hit.level === 'public') return say('sec-secrets-public.item', vars);
	vars.kind = say('sec-secrets.kind.' + hit.kind);
	return say(hit.tail ? 'sec-secrets.item' : 'sec-secrets.item.noTail', vars);
}

/* input: { read: pages with path and inspect.secrets, browsed: the browser result with secrets }. */
function findings(input, add) {
	const read = input.read || [];
	const pages = read.map((page) =>
		((page.inspect && page.inspect.secrets) || []).map((hit) =>
			Object.assign({}, hit, { where: page.path || hit.where })
		)
	);
	const hits = merge(pages.concat([(input.browsed && input.browsed.secrets) || []]));
	const leaks = hits.filter((hit) => hit.level === 'leak');
	const open = hits.filter((hit) => hit.level === 'public');
	if (leaks.length) {
		const top = leaks.reduce((best, hit) => (RANK[hit.severity] > RANK[best] ? hit.severity : best), 'high');
		add(
			'Security',
			'fail',
			top,
			'sec-secrets',
			say('sec-secrets.title', { n: leaks.length }),
			say('sec-secrets.evidence', { list: some(leaks.map(item), 5) }),
			say('sec-secrets.fix'),
			{ count: leaks.length, effort: 'hours' }
		);
	}
	if (open.length)
		add(
			'Security',
			'pass',
			'info',
			'sec-secrets-public',
			say('sec-secrets-public.title', { n: open.length }),
			say('sec-secrets-public.evidence', { list: some(open.map(item), 5) }),
			'',
			{ count: open.length }
		);
	return { leaks, open };
}

module.exports = { RULES, MAX_HITS, jwtAdmin, where, scan, merge, findings };
