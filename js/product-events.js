/**
 * Product funnel and quality events for URL Review (#4693).
 * A thin schema layer over SiteAnalytics.event: each event here has a fixed name, a label built from a small
 * allowlist (never a host, URL or e-mail), and it goes out through the same path as every other event, so GA4
 * still waits for the analytics choice (js/qa-review-consent.js) and site_events keeps its existing rules.
 * Names must also appear in SiteAnalytics KINDS (js/site-analytics.js) and in the site_events rule (firestore.rules).
 */
(function (root, factory) {
	const api = factory(root);
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.ProductEvents = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
	'use strict';

	const CATEGORY = 'Product';
	const SESSION_KEY = 'qa-review-product-events';
	const seen = new Set();
	const feedbackListeners = [];

	const FIRST_VALUE_ACTIONS = ['report_viewed', 'soft_preview', 'export', 'share'];
	const PAYWALL_SURFACES = ['soft_preview', 'frost_preview', 'unpaid_report', 'pay_sheet', 'soft_quota'];
	const TAB_GROUPS = ['case_layer', 'finding_area', 'finding_verdict'];
	const FEEDBACK_VERDICTS = ['false_positive', 'wont_fix', 'mute', 'helpful'];
	const VERIFY_INDEXNOW_PATHS = ['desk', 'content_gap'];
	const VERIFY_INDEXNOW_PHASES = ['enqueue', 'approve'];
	const VERIFY_INDEXNOW_STATUS_BUCKETS = ['none', 'ok_2xx', 'throttled_429', 'client_422', 'client_4xx', 'server_5xx', 'other'];
	const VERIFY_INDEXNOW_LATENCY_BUCKETS = ['unknown', 'lt_250ms', 'lt_1s', 'lt_5s', 'gte_5s'];

	function verifyIndexNowLabel(params) {
		const p = params || {};
		if (!VERIFY_INDEXNOW_PATHS.includes(p.path)) return null;
		if (!VERIFY_INDEXNOW_PHASES.includes(p.phase)) return null;
		if (!VERIFY_INDEXNOW_STATUS_BUCKETS.includes(p.status_bucket)) return null;
		if (!VERIFY_INDEXNOW_LATENCY_BUCKETS.includes(p.latency_bucket)) return null;
		return p.path + ':' + p.phase + ':' + p.status_bucket + ':' + p.latency_bucket;
	}

	function slug(value) {
		let s = String(value == null ? '' : value)
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_');
		while (s.startsWith('_')) s = s.slice(1);
		while (s.endsWith('_')) s = s.slice(0, -1);
		return s.slice(0, 32);
	}

	// Each entry turns validated params into the event label, or null when the params are not allowed.
	const SCHEMA = {
		first_value_action: {
			kind: 'click',
			label(p) {
				return FIRST_VALUE_ACTIONS.includes(p.action) ? p.action : null;
			},
		},
		paywall_viewed: {
			kind: 'click',
			label(p) {
				return PAYWALL_SURFACES.includes(p.surface) ? p.surface : null;
			},
		},
		category_tab_switched: {
			kind: 'click',
			label(p) {
				const value = slug(p.tab);
				return TAB_GROUPS.includes(p.group) && value ? p.group + ':' + value : null;
			},
		},
		finding_feedback_submitted: {
			kind: 'click',
			label(p) {
				const finding = slug(p.finding);
				return FEEDBACK_VERDICTS.includes(p.verdict) && finding ? p.verdict + ':' + finding : null;
			},
		},
		fix_diff_verify_indexnow_submitted: { kind: 'run', label: verifyIndexNowLabel },
		fix_diff_verify_indexnow_throttled: { kind: 'run', label: verifyIndexNowLabel },
		fix_diff_verify_indexnow_rejected: { kind: 'run', label: verifyIndexNowLabel },
		fix_diff_verify_indexnow_skipped_unchanged: { kind: 'run', label: verifyIndexNowLabel },
	};

	function names() {
		return Object.keys(SCHEMA);
	}

	function label(name, params) {
		const entry = SCHEMA[name];
		return entry ? entry.label(params || {}) : null;
	}

	function analytics() {
		const site = root.SiteAnalytics;
		return site && typeof site.event === 'function' ? site : null;
	}

	function consented() {
		return !!(root.QaConsent && typeof root.QaConsent.allowed === 'function' && root.QaConsent.allowed());
	}

	// Once per page view; once per browser session as well when the visitor allowed analytics storage.
	function firstTime(key) {
		if (seen.has(key)) return false;
		seen.add(key);
		if (!consented()) return true;
		try {
			const saved = JSON.parse(root.sessionStorage.getItem(SESSION_KEY) || '[]');
			if (saved.includes(key)) return false;
			saved.push(key);
			root.sessionStorage.setItem(SESSION_KEY, JSON.stringify(saved.slice(-40)));
		} catch (error) {
			/* storage is off: the page-view guard still holds */
		}
		return true;
	}

	function emit(name, params) {
		const text = label(name, params);
		const site = analytics();
		if (text == null || !site) return false;
		site.event(name, CATEGORY, text, { product_event: name });
		return true;
	}

	function emitOnce(name, params, dedupeKey) {
		const text = label(name, params);
		if (text == null) return false;
		const key = dedupeKey || name + ':' + text;
		if (seen.has('done:' + key)) return false;
		if (!emit(name, params)) return false;
		seen.add('done:' + key);
		return true;
	}

	function firstValueAction(action) {
		if (label('first_value_action', { action: action }) == null || !analytics()) return false;
		if (!firstTime('first_value_action')) return false;
		return emit('first_value_action', { action: action });
	}

	function paywallViewed(surface, reportId) {
		return emitOnce('paywall_viewed', { surface: surface }, 'paywall_viewed:' + surface + ':' + (reportId || ''));
	}

	function categoryTabSwitched(group, tab) {
		return emit('category_tab_switched', { group: group, tab: tab });
	}

	function onFeedback(fn) {
		if (typeof fn === 'function') feedbackListeners.push(fn);
	}

	// Stub for #4694: records the event and tells listeners; nothing is sent to a server yet.
	function findingFeedback(finding, verdict, meta) {
		const params = { finding: finding, verdict: verdict || 'false_positive' };
		if (label('finding_feedback_submitted', params) == null) return false;
		const sent = emit('finding_feedback_submitted', params);
		const detail = Object.assign({}, meta || {}, { finding: String(finding), verdict: params.verdict });
		feedbackListeners.slice().forEach((fn) => {
			try {
				fn(detail);
			} catch (error) {
				/* a listener must not stop the others */
			}
		});
		if (root.dispatchEvent && typeof root.CustomEvent === 'function') {
			root.dispatchEvent(new root.CustomEvent('product-feedback', { detail: detail }));
		}
		return sent;
	}

	function escapeAttr(value) {
		return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => '&#' + ch.charCodeAt(0) + ';');
	}

	// Markup for the flag control on a readable finding; the click is handled by the document listener below.
	function feedbackButton(item) {
		const key = item && (item.key || item.id);
		if (!key || slug(key) === '') return '';
		return (
			'<p class="finding-feedback-row no-print"><button type="button" class="btn btn-ghost finding-feedback" data-finding-feedback="' +
			escapeAttr(key) +
			'" data-finding-verdict="false_positive">Flag as false positive</button></p>'
		);
	}

	function onFeedbackClick(event) {
		const button = event.target && event.target.closest ? event.target.closest('[data-finding-feedback]') : null;
		if (!button || button.disabled) return;
		const verdict = button.getAttribute('data-finding-verdict') || 'false_positive';
		findingFeedback(button.getAttribute('data-finding-feedback'), verdict);
		button.disabled = true;
		button.textContent = 'Noted, thank you';
	}

	if (root.document && typeof root.document.addEventListener === 'function') {
		root.document.addEventListener('click', onFeedbackClick);
	}

	return {
		CATEGORY: CATEGORY,
		SCHEMA: SCHEMA,
		FIRST_VALUE_ACTIONS: FIRST_VALUE_ACTIONS,
		PAYWALL_SURFACES: PAYWALL_SURFACES,
		TAB_GROUPS: TAB_GROUPS,
		FEEDBACK_VERDICTS: FEEDBACK_VERDICTS,
		names: names,
		label: label,
		emit: emit,
		emitOnce: emitOnce,
		firstValueAction: firstValueAction,
		paywallViewed: paywallViewed,
		categoryTabSwitched: categoryTabSwitched,
		findingFeedback: findingFeedback,
		feedbackButton: feedbackButton,
		onFeedback: onFeedback,
		slug: slug,
	};
});
