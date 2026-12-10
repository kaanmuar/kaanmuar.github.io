'use strict';

/* Viewport shot rollup for capture-bundle evidence (#5056 thin slice / #5037).
   Uses summarize counts today; honors optional screenshot rows when present. */

const { english, say, some } = require('./url-review-findings-en');

/** Order matches url-review-capture-bundle SHOT_META (desktop → mobile → tablet). */
const VIEWPORT_SHOTS = Object.freeze([
	['desktop', 'desktop.jpg', 640, 400],
	['mobile', 'mobile.jpg', 390, 844],
	['tablet', 'tablet.jpg', 384, 512],
]);

function mediaLaneReady(captureSummary) {
	return !!(captureSummary && captureSummary.lanes && captureSummary.lanes.media && captureSummary.lanes.media.ready);
}

function shotLabelFromRow(row) {
	if (!row || typeof row !== 'object') return '';
	const name = typeof row.name === 'string' && row.name ? row.name : '';
	const viewport = typeof row.viewport === 'string' && row.viewport ? row.viewport : '';
	const width = Number.isFinite(row.width) ? row.width : null;
	const height = Number.isFinite(row.height) ? row.height : null;
	if (viewport && width != null && height != null) {
		return english(say('media-bundle.shot', { viewport, width, height }));
	}
	if (name && width != null && height != null) {
		return english(say('media-bundle.shotFile', { name, width, height }));
	}
	if (viewport) return viewport;
	if (name) return name;
	return '';
}

function viewportShotLabels(captureSummary) {
	const rows = captureSummary && captureSummary.screenshots;
	if (Array.isArray(rows) && rows.length) {
		return rows.map(shotLabelFromRow).filter(Boolean);
	}
	const n = (captureSummary && captureSummary.counts && captureSummary.counts.screenshots) || 0;
	if (!n) return [];
	return VIEWPORT_SHOTS.slice(0, n).map(([viewport, , width, height]) =>
		english(say('media-bundle.shot', { viewport, width, height }))
	);
}

function mediaEvidenceSuffix(captureSummary) {
	if (!mediaLaneReady(captureSummary)) return '';
	const labels = viewportShotLabels(captureSummary);
	if (!labels.length) return '';
	return english(say('media-bundle.shots', { list: some(labels, 4) }));
}

module.exports = {
	VIEWPORT_SHOTS,
	mediaLaneReady,
	viewportShotLabels,
	mediaEvidenceSuffix,
};