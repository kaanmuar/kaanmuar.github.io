(function (global) {
	'use strict';

	const KEY = 'pl.kill.v1';
	const DEFAULT_MESSAGE =
		'Incidencia en curso: la generación de semillas está suspendida temporalmente. Vuelve pronto.';

	function loadKill() {
		try {
			const raw = localStorage.getItem(KEY);
			if (!raw) return { on: false, message: DEFAULT_MESSAGE, updatedAt: null };
			const k = JSON.parse(raw);
			return {
				on: !!k.on,
				message: k.message || DEFAULT_MESSAGE,
				updatedAt: k.updatedAt || null,
			};
		} catch {
			return { on: false, message: DEFAULT_MESSAGE, updatedAt: null };
		}
	}

	function saveKill(data) {
		localStorage.setItem(
			KEY,
			JSON.stringify({
				on: !!data.on,
				message: data.message || DEFAULT_MESSAGE,
				updatedAt: data.updatedAt || new Date().toISOString(),
			})
		);
	}

	const PulsoIncidence = {
		get() {
			return loadKill();
		},
		set(patch) {
			const cur = loadKill();
			const next = {
				...cur,
				...patch,
				updatedAt: new Date().toISOString(),
			};
			saveKill(next);
			return next;
		},
		isKillOn() {
			return loadKill().on;
		},
		bannerMessage() {
			return loadKill().message;
		},
		blocksGenerate() {
			return loadKill().on;
		},
	};

	global.PulsoIncidence = PulsoIncidence;
})(typeof window !== 'undefined' ? window : global);
