/**
 * Before/after browser consent proof for Analytics findings (#4709).
 * Built from report.browser.consent on the server; rendered under each matching finding.
 */
(function (root) {
	'use strict';

	const PROOF_KEYS = new Set([
		'an-consent',
		'an-consent-mode',
		'an-firing',
		'an-reject',
		'an-chat-consent',
		'an-chat-reject',
		'an-banner-choice',
		'an-banner-prechecked',
	]);

	function vendorRow(row) {
		if (!row || !row.name) return null;
		return {
			name: row.name,
			hits: row.hits || 0,
			denied: row.denied || 0,
			loads: row.loads || 0,
		};
	}

	function cookieRow(row) {
		if (!row || !row.name) return null;
		return { name: row.name, domain: row.domain || '', third: !!row.third };
	}

	function slicePhase(phase) {
		if (!phase) return null;
		return {
			vendors: (phase.vendors || []).map(vendorRow).filter(Boolean),
			cookies: (phase.cookies || []).map(cookieRow).filter(Boolean),
			kept: phase.kept || 0,
		};
	}

	function phaseHasSignals(phase) {
		if (!phase) return false;
		return (
			(phase.vendors || []).some((row) => row.hits || row.denied || row.loads) ||
			(phase.cookies || []).length ||
			phase.kept > 0
		);
	}

	function fromConsent(consent) {
		if (!consent || !consent.before) return null;
		const before = slicePhase(consent.before);
		if (!before) return null;
		const after = consent.rejected && consent.after ? slicePhase(consent.after) : null;
		if (!phaseHasSignals(before) && !phaseHasSignals(after)) return null;
		return {
			banner: consent.banner || '',
			rejectLabel: consent.rejectLabel || '',
			rejected: !!consent.rejected,
			before,
			after: consent.rejected ? after : null,
		};
	}

	function forFinding(key, consent) {
		if (!PROOF_KEYS.has(key)) return null;
		return fromConsent(consent);
	}

	function attach(findings, consent) {
		const proof = fromConsent(consent);
		if (!proof) return;
		(findings || []).forEach((item) => {
			if (PROOF_KEYS.has(item.key)) item.consentProof = proof;
		});
	}

	function cell(row, t) {
		if (!row) return '—';
		const parts = [];
		if (row.hits) parts.push(t('requests', { n: row.hits }));
		if (row.denied) parts.push(t('pings', { n: row.denied }));
		if (row.loads && !parts.length) parts.push(t('loadedNothing'));
		return parts.join(' · ') || '—';
	}

	function cookieList(rows, esc, t) {
		if (!(rows || []).length) return esc(t('none'));
		const text = rows
			.map((row) => row.name + (row.third && row.domain ? ' (' + row.domain + ')' : ''))
			.join(', ');
		return esc(text);
	}

	function html(proof, ctx) {
		if (!proof || !ctx) return '';
		const t = ctx.t;
		const esc = ctx.esc;
		if (!t || !esc) return '';
		const before = proof.before || { vendors: [], cookies: [] };
		const after = proof.rejected ? proof.after : null;
		const names = [];
		(before.vendors || []).concat(after ? after.vendors || [] : []).forEach((row) => {
			if (names.indexOf(row.name) === -1) names.push(row.name);
		});
		const find = (rows, name) => (rows || []).find((row) => row.name === name);
		const rows =
			names
				.map(
					(name) =>
						'<tr><td><strong>' +
						esc(name) +
						'</strong></td><td>' +
						esc(cell(find(before.vendors, name), t)) +
						'</td><td>' +
						(after ? esc(cell(find(after.vendors, name), t)) : '—') +
						'</td></tr>'
				)
				.join('') +
			'<tr><td><strong>' +
			esc(t('trackingCookies')) +
			'</strong></td><td class="notranslate" translate="no">' +
			cookieList(before.cookies, esc, t) +
			'</td><td class="notranslate" translate="no">' +
			(after
				? cookieList(after.cookies, esc, t) +
					(after.kept ? ' · ' + esc(t('keptBefore', { n: after.kept })) : '')
				: '—') +
			'</td></tr>';
		const banner =
			proof.banner === 'A cookie banner'
				? t('bannerGenericShowing')
				: proof.banner
					? t('bannerShowing', { banner: proof.banner })
					: t('noBannerFirst');
		const reject =
			after && proof.rejectLabel
				? ' ' + t('bannerRejected', { label: proof.rejectLabel })
				: proof.banner && !after
					? ' ' + t('bannerNoReject')
					: '';
		return (
			'<div class="consent-proof" aria-label="' +
			esc(t('consentProofTitle')) +
			'"><h4 class="consent-proof-title">' +
			esc(t('consentProofTitle')) +
			'</h4><p class="muted consent-proof-note">' +
			esc(banner + reject) +
			' <span data-note>' +
			esc(t('pingsNote')) +
			'</span></p><div class="table-scroll"><table class="mini-table consent-proof-table"><thead><tr><th>' +
			esc(t('thTool')) +
			'</th><th>' +
			esc(t('tileBefore')) +
			'</th><th>' +
			esc(t('tileAfter')) +
			'</th></tr></thead><tbody>' +
			rows +
			'</tbody></table></div></div>'
		);
	}

	const api = { PROOF_KEYS, fromConsent, forFinding, attach, html, cell, cookieList };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewConsentProof = api;
})(typeof window !== 'undefined' ? window : globalThis);