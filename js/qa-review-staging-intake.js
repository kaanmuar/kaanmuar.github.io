/**
 * Staging / pre-prod review intake (#4695): attestation + optional one-shot access on POST /review.
 * Must stay aligned with functions/url-review-staging.js (ATTEST_VERSION, CAPS).
 */
(function (root) {
	'use strict';

	const ATTEST_VERSION = '2026-12-07';
	const CAPS = { pages: 40, depth: 3 };

	function read(doc) {
		const d = doc || (typeof document !== 'undefined' ? document : null);
		if (!d) return { staging: false, attest: false, authKind: 'none', baselineUrl: '', basic: { username: '', password: '' }, cf: { clientId: '', clientSecret: '' } };
		const staging = d.getElementById('staging-mode') && d.getElementById('staging-mode').checked === true;
		const picked = d.querySelector('input[name="stagingAuthKind"]:checked');
		return {
			staging,
			attest: !!(d.getElementById('staging-attest') && d.getElementById('staging-attest').checked),
			authKind: picked ? picked.value : 'none',
			basic: {
				username: (d.getElementById('staging-basic-user') || { value: '' }).value,
				password: (d.getElementById('staging-basic-pass') || { value: '' }).value,
			},
			cf: {
				clientId: (d.getElementById('staging-cf-id') || { value: '' }).value,
				clientSecret: (d.getElementById('staging-cf-secret') || { value: '' }).value,
			},
			baselineUrl: (d.getElementById('staging-baseline-url') || { value: '' }).value,
		};
	}

	function extras(state) {
		if (!state || !state.staging) return {};
		const out = {
			staging: true,
			stagingAttest: state.attest === true,
			stagingAttestVersion: ATTEST_VERSION,
		};
		const kind = state.authKind;
		if (kind === 'basic') {
			const username = String((state.basic && state.basic.username) || '');
			const password = String((state.basic && state.basic.password) || '');
			if (username || password) out.stagingAuth = { kind: 'basic', username, password };
		} else if (kind === 'cf-access') {
			const clientId = String((state.cf && state.cf.clientId) || '').trim();
			const clientSecret = String((state.cf && state.cf.clientSecret) || '').trim();
			if (clientId || clientSecret) out.stagingAuth = { kind: 'cf-access', clientId, clientSecret };
		}
		const baselineUrl = String((state && state.baselineUrl) || '').trim();
		if (baselineUrl) out.baselineUrl = baselineUrl;
		return out;
	}

	function clientErrors(state, say) {
		const errors = [];
		if (!state || !state.staging) return errors;
		if (!state.attest) errors.push({ field: 'stagingAttest', message: say('stagingAttestNeeded') });
		return errors;
	}

	function clampScope(pages, depth) {
		return {
			pages: Math.min(Number(pages) || CAPS.pages, CAPS.pages),
			depth: Math.min(Number(depth) || CAPS.depth, CAPS.depth),
		};
	}

	const api = { ATTEST_VERSION, CAPS, read, extras, clientErrors, clampScope };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewStagingIntake = api;
})(typeof window !== 'undefined' ? window : globalThis);