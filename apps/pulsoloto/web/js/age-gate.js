(function (global) {
	'use strict';
	const KEY = 'pl.age.v1';

	function load() {
		try {
			return JSON.parse(localStorage.getItem(KEY) || 'null');
		} catch {
			return null;
		}
	}

	function isVerified() {
		const s = load();
		return !!(s && s.over18 === true && s.consent1581 === true);
	}

	function accept({ dobYear } = {}) {
		const year = Number(dobYear);
		const nowY = new Date().getFullYear();
		if (!year || year > nowY - 18 || year < nowY - 120) {
			return { ok: false, reason: 'under18' };
		}
		const rec = {
			over18: true,
			consent1581: true,
			dobYear: year,
			at: new Date().toISOString(),
			disclaimer: 'entertainment-no-wager',
		};
		localStorage.setItem(KEY, JSON.stringify(rec));
		return { ok: true, rec };
	}

	function rejectMinor() {
		return { ok: false, reason: 'under18' };
	}

	function clear() {
		localStorage.removeItem(KEY);
	}

	global.PulsoAge = { isVerified, accept, rejectMinor, clear, load };
})(typeof window !== 'undefined' ? window : globalThis);
