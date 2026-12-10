// Agency outcome brief — section/chip view filters + URL permalink (#5059).
(function () {
	'use strict';

	const SECTION_KEYS = ['gsc', 'gap', 'passive', 'fixes'];
	const CHIP_KEYS = ['proof', 'probe', 'demote'];
	const COPY_LINK_LABEL = 'Copy link with view';

	function listPresent(keys, attr) {
		const out = [];
		keys.forEach((key) => {
			if (document.querySelector('[' + attr + '="' + key + '"]')) out.push(key);
		});
		return out;
	}

	function allOn(keys) {
		const out = {};
		keys.forEach((key) => {
			out[key] = true;
		});
		return out;
	}

	function parseCsv(param) {
		if (param == null) return null;
		return String(param)
			.split(',')
			.map((part) => part.trim())
			.filter(Boolean);
	}

	function whitelistState(keys, present, param) {
		if (!present.length) return {};
		const csv = parseCsv(param);
		if (csv === null) return allOn(present);
		const allowed = new Set(csv.filter((key) => keys.includes(key)));
		const out = {};
		present.forEach((key) => {
			out[key] = allowed.has(key);
		});
		return out;
	}

	function readState() {
		const params = new URLSearchParams(location.search);
		const secPresent = listPresent(SECTION_KEYS, 'data-brief-section');
		const chipPresent = listPresent(CHIP_KEYS, 'data-brief-chip');
		return {
			sections: whitelistState(SECTION_KEYS, secPresent, params.get('sections')),
			chips: whitelistState(CHIP_KEYS, chipPresent, params.get('chips')),
			secPresent: secPresent,
			chipPresent: chipPresent,
		};
	}

	function serializeState(state) {
		const params = new URLSearchParams();
		const secOn = state.secPresent.filter((key) => state.sections[key] !== false);
		const chipOn = state.chipPresent.filter((key) => state.chips[key] !== false);
		if (secOn.length && secOn.length < state.secPresent.length) {
			params.set('sections', secOn.join(','));
		}
		if (chipOn.length && chipOn.length < state.chipPresent.length) {
			params.set('chips', chipOn.join(','));
		}
		return params;
	}

	function applyState(state) {
		state.secPresent.forEach((key) => {
			document.querySelectorAll('[data-brief-section="' + key + '"]').forEach((node) => {
				node.classList.toggle('brief-view-off', state.sections[key] === false);
			});
		});
		state.chipPresent.forEach((key) => {
			document.querySelectorAll('[data-brief-chip="' + key + '"]').forEach((node) => {
				node.classList.toggle('brief-view-off', state.chips[key] === false);
			});
		});
		document.querySelectorAll('[data-brief-view]').forEach((btn) => {
			const kind = btn.getAttribute('data-brief-view');
			const on =
				btn.getAttribute('data-brief-view-kind') === 'chip'
					? state.chips[kind] !== false
					: state.sections[kind] !== false;
			btn.classList.toggle('is-off', !on);
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		});
	}

	function syncUrl(state) {
		const keep = new URLSearchParams();
		const current = new URLSearchParams(location.search);
		current.forEach((value, key) => {
			if (key === 'share' || key === 'token') keep.set(key, value);
		});
		const view = serializeState(state);
		view.forEach((value, key) => keep.set(key, value));
		const qs = keep.toString();
		const next = location.pathname + (qs ? '?' + qs : '');
		if (location.pathname + location.search !== next) {
			history.replaceState(null, '', next);
		}
	}

	function filteredSummaryText() {
		const ta = document.getElementById('agency-client-summary');
		if (!ta) return '';
		const full = ta.dataset.fullSummary || ta.value || '';
		if (!full) return '';
		const state = readState();
		const hiddenSections = new Set(state.secPresent.filter((key) => state.sections[key] === false));
		const hideChips = state.chipPresent.some((key) => state.chips[key] === false);
		if (!hiddenSections.size && !hideChips) return full;

		const sectionTitles = {
			gsc: 'Search Console cannibalization',
			gap: 'IndexNow content-gap deltas',
			passive: 'Passive security posture',
		};
		const lines = full.split('\n');
		const out = [];
		let skip = false;
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (line === 'Scope & verification') {
				if (hideChips) {
					skip = true;
					continue;
				}
				skip = false;
				out.push(line);
				continue;
			}
			if (line === 'Key findings') {
				skip = false;
				out.push(line);
				continue;
			}
			let matched = false;
			Object.keys(sectionTitles).forEach((key) => {
				if (line === sectionTitles[key]) {
					matched = true;
					skip = hiddenSections.has(key);
					if (!skip) out.push(line);
				}
			});
			if (matched) continue;
			if (skip) continue;
			out.push(line);
		}
		return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
	}

	function wireLinkCopy() {
		const btn = document.getElementById('agency-brief-link');
		if (!btn || btn.dataset.wired) return;
		btn.dataset.wired = '1';
		btn.addEventListener('click', () => {
			const url = location.href;
			const done = (ok) => {
				btn.textContent = ok ? 'Link copied' : 'Copy failed';
				setTimeout(() => {
					btn.textContent = COPY_LINK_LABEL;
				}, 2500);
			};
			const fallback = () => {
				try {
					const tmp = document.createElement('textarea');
					tmp.value = url;
					document.body.appendChild(tmp);
					tmp.select();
					const ok = document.execCommand('copy');
					tmp.remove();
					done(!!ok);
				} catch (error) {
					done(false);
				}
			};
			if (navigator.clipboard && window.isSecureContext) {
				navigator.clipboard.writeText(url).then(() => done(true)).catch(fallback);
			} else {
				fallback();
			}
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_agency_brief', 'URL Review', 'copy_link');
		});
	}

	function wireToggles(state) {
		document.querySelectorAll('[data-brief-view]').forEach((btn) => {
			if (btn.dataset.wired) return;
			btn.dataset.wired = '1';
			btn.addEventListener('click', () => {
				const key = btn.getAttribute('data-brief-view');
				const kind = btn.getAttribute('data-brief-view-kind') === 'chip' ? 'chips' : 'sections';
				const bucket = kind === 'chips' ? state.chips : state.sections;
				const on = bucket[key] !== false;
				bucket[key] = !on;
				applyState(state);
				syncUrl(state);
				if (window.SiteAnalytics) {
					SiteAnalytics.trackEvent('qa_review_agency_brief', 'URL Review', 'view_' + key + (bucket[key] ? '_on' : '_off'));
				}
			});
		});
	}

	function wire() {
		const bar = document.getElementById('agency-brief-view');
		if (!bar) return;
		const ta = document.getElementById('agency-client-summary');
		if (ta && !ta.dataset.fullSummary) ta.dataset.fullSummary = ta.value || '';
		const state = readState();
		applyState(state);
		wireToggles(state);
		wireLinkCopy();
	}

	window.AgencyOutcomeBriefView = { wire, filteredSummaryText, readState, applyState };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();