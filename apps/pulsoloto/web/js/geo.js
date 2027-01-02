(function (global) {
	'use strict';

	const KEY = 'pl.geo.v1';
	const BOGOTA_TZ = 'America/Bogota';

	function load() {
		try {
			return JSON.parse(localStorage.getItem(KEY) || 'null');
		} catch {
			return null;
		}
	}

	function save(rec) {
		localStorage.setItem(KEY, JSON.stringify(rec));
	}

	function detectedTimezone() {
		try {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
		} catch {
			return '';
		}
	}

	function isColombia() {
		const stored = load();
		if (stored && stored.country === 'CO') return true;
		return detectedTimezone() === BOGOTA_TZ;
	}

	function needsWarning() {
		if (isColombia()) return false;
		const stored = load();
		return !(stored && stored.confirmedNonCo === true);
	}

	function confirmNonColombia() {
		const stored = load() || {};
		save({
			...stored,
			country: stored.country && stored.country !== 'CO' ? stored.country : 'XX',
			confirmedNonCo: true,
			at: new Date().toISOString(),
			tz: detectedTimezone(),
		});
		return { ok: true };
	}

	function setCountryOverride(country) {
		save({
			country: String(country || '').toUpperCase(),
			confirmedNonCo: false,
			at: new Date().toISOString(),
			tz: detectedTimezone(),
		});
	}

	function clear() {
		localStorage.removeItem(KEY);
	}

	global.PulsoGeo = {
		load,
		save,
		isColombia,
		needsWarning,
		confirmNonColombia,
		setCountryOverride,
		detectedTimezone,
		clear,
		BOGOTA_TZ,
	};
})(typeof window !== 'undefined' ? window : globalThis);
