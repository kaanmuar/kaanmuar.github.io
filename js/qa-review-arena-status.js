/* Shared stage-status merge for Live Arena skins (#4839 / Claude CLI honesty). */
(function (root) {
	'use strict';
	const RANK = { idle: 0, wip: 1, skip: 2, done: 3, risk: 4, fail: 5 };
	function mergeStatus(prev, next) {
		const a = RANK[prev] != null ? RANK[prev] : 0;
		const b = RANK[next] != null ? RANK[next] : 0;
		// fail/risk stick; done does not erase them; wip does not revive after done/skip/risk/fail
		if (a >= RANK.risk && b < a) return prev;
		if (a === RANK.done && (next === 'wip' || next === 'idle')) return prev;
		if (a === RANK.skip && (next === 'wip' || next === 'idle' || next === 'done')) return prev;
		return next || prev || 'idle';
	}
	function applyPass(prev) {
		// pass may only confirm idle/wip — never clear fail/risk/skip/done
		if (!prev || prev === 'idle' || prev === 'wip') return 'done';
		return prev;
	}
	function moodFromStages(stages) {
		let worst = 'idle';
		Object.keys(stages || {}).forEach(function (id) {
			worst = mergeStatus(worst, stages[id]);
		});
		if (worst === 'fail') return 'fail';
		if (worst === 'risk') return 'fail';
		if (worst === 'done' || worst === 'skip') return 'cheer';
		return 'work';
	}
	root.ReviewArenaStatus = { RANK: RANK, mergeStatus: mergeStatus, applyPass: applyPass, moodFromStages: moodFromStages };
})(typeof window !== 'undefined' ? window : globalThis);
