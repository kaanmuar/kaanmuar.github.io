/**
 * Browser pulse → hash → numbers (Web Crypto SHA-256).
 * Mirrors shared/pulse-engine.js semantics for the PWA.
 */
(function (global) {
	'use strict';

	const DEFAULTS = Object.freeze({
		mainCount: 5,
		mainMax: 45,
		bonusCount: 1,
		bonusMax: 16,
		version: 1,
	});

	function normalizePulse(ppm) {
		const n = Number(ppm);
		if (!Number.isFinite(n) || n < 30 || n > 220) throw new Error('PPM inválido (30–220)');
		return Math.round(n);
	}

	function buildPayload({ ppm, at = null, salt = 'pulsoloto-v1', lotteryId = 'CO-GENERIC' }) {
		const pulse = normalizePulse(ppm);
		const ts = at == null ? '' : String(at);
		return `v${DEFAULTS.version}|${lotteryId}|ppm:${pulse}|at:${ts}|salt:${salt}`;
	}

	async function sha256Hex(text) {
		const data = new TextEncoder().encode(text);
		const buf = await crypto.subtle.digest('SHA-256', data);
		return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
	}

	function mapDigestToBalls(digest, count, max) {
		const out = [];
		const used = new Set();
		let i = 0;
		let dig = digest;
		while (out.length < count) {
			if (i + 8 > dig.length) {
				// sync extend via simple deterministic mix (browser path uses substring cycle)
				dig += dig.slice(0, 32);
			}
			const n = (parseInt(dig.slice(i, i + 8), 16) % max) + 1;
			i += 8;
			if (used.has(n)) continue;
			used.add(n);
			out.push(n);
		}
		return out.sort((a, b) => a - b);
	}

	async function generateCombo(opts) {
		const cfg = { ...DEFAULTS, ...opts };
		const payload = buildPayload(opts);
		const hash = await sha256Hex(payload);
		const main = mapDigestToBalls(hash, cfg.mainCount, cfg.mainMax).map((n) => String(n).padStart(2, '0'));
		const bonusPool = mapDigestToBalls(hash.slice(16) + hash.slice(0, 16), cfg.bonusCount, cfg.bonusMax);
		return {
			version: cfg.version,
			algo: 'sha256',
			payload,
			hash,
			ppm: normalizePulse(opts.ppm),
			main,
			bonus: String(bonusPool[0]).padStart(2, '0'),
			lotteryId: opts.lotteryId || 'CO-GENERIC',
			sealed: true,
			at: opts.at || null,
		};
	}

	global.PulsoEngine = { DEFAULTS, normalizePulse, buildPayload, generateCombo };
})(typeof window !== 'undefined' ? window : globalThis);
