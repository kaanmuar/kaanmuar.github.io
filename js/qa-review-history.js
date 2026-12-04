/* "Since your last review" card model (#3495): turns report.history (compareRuns, functions/url-review-core.js) into
   rows the report can paint. Pure — no DOM, no copy. Loaded before qa-review.js; also required by unit tests. */
(function (root) {
	'use strict';

	const AREA_ORDER = ['SEO', 'GEO', 'Analytics', 'Security', 'Accessibility', 'Performance'];

	function whole(value) {
		return typeof value === 'number' && Number.isFinite(value) ? value : null;
	}

	function tone(delta) {
		return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
	}

	function areaRows(history, order) {
		const areas = (history && history.areas) || {};
		const names = (order || AREA_ORDER).filter((name) => Object.prototype.hasOwnProperty.call(areas, name));
		Object.keys(areas).forEach((name) => {
			if (!names.includes(name)) names.push(name);
		});
		return names
			.map((name) => {
				const row = areas[name] || {};
				const before = whole(row.before);
				const now = whole(row.now);
				if (before == null || now == null) return null;
				const delta = now - before;
				return { name, before, now, delta, tone: tone(delta) };
			})
			.filter(Boolean);
	}

	function summarize(history, order) {
		if (!history) return null;
		const before = whole(history.before);
		const now = whole(history.now);
		if (before == null || now == null) return null;
		const delta = now - before;
		return {
			before,
			now,
			delta,
			tone: tone(delta),
			fixed: whole(history.fixedCount) || 0,
			fresh: whole(history.freshCount) || 0,
			still: whole(history.still) || 0,
			areas: areaRows(history, order),
		};
	}

	function signed(delta) {
		return (delta > 0 ? '+' : '') + delta;
	}

	const api = { AREA_ORDER, areaRows, summarize, signed };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
