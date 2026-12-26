/**
 * PulsoLoto pulse → hash → numbers (deterministic, auditable).
 * Entertainment only — no wagering, no claimed edge.
 */
'use strict';

const crypto = require('crypto');

const DEFAULTS = Object.freeze({
	mainCount: 5,
	mainMax: 45,
	bonusCount: 1,
	bonusMax: 16,
	algo: 'sha256',
	version: 1,
});

function normalizePulse(ppm) {
	const n = Number(ppm);
	if (!Number.isFinite(n) || n < 30 || n > 220) {
		throw new Error('PPM inválido (30–220)');
	}
	return Math.round(n);
}

function buildPayload({ ppm, at = null, salt = 'pulsoloto-v1', lotteryId = 'CO-GENERIC' }) {
	const pulse = normalizePulse(ppm);
	const ts = at == null ? '' : String(at);
	return `v${DEFAULTS.version}|${lotteryId}|ppm:${pulse}|at:${ts}|salt:${salt}`;
}

function hashPayload(payload, algo = DEFAULTS.algo) {
	return crypto.createHash(algo).update(payload, 'utf8').digest('hex');
}

/** Map hex digest → unique ints in [1, max] */
function mapDigestToBalls(digest, count, max) {
	const out = [];
	const used = new Set();
	let i = 0;
	while (out.length < count) {
		if (i + 8 > digest.length) {
			// extend deterministically
			digest += crypto
				.createHash('sha256')
				.update(digest + String(i))
				.digest('hex');
		}
		const slice = digest.slice(i, i + 8);
		const n = (parseInt(slice, 16) % max) + 1;
		i += 8;
		if (used.has(n)) continue;
		used.add(n);
		out.push(n);
	}
	return out.sort((a, b) => a - b);
}

/**
 * @param {{ ppm: number, at?: string|number|null, salt?: string, lotteryId?: string, mainCount?: number, mainMax?: number, bonusCount?: number, bonusMax?: number }} opts
 */
function generateCombo(opts) {
	const cfg = { ...DEFAULTS, ...opts };
	const payload = buildPayload(opts);
	const hash = hashPayload(payload, cfg.algo);
	const main = mapDigestToBalls(hash, cfg.mainCount, cfg.mainMax).map((n) => String(n).padStart(2, '0'));
	const bonusPool = mapDigestToBalls(hash.slice(16) + hash.slice(0, 16), cfg.bonusCount, cfg.bonusMax);
	const bonus = bonusPool.map((n) => String(n).padStart(2, '0'));
	return {
		version: cfg.version,
		algo: cfg.algo,
		payload,
		hash,
		ppm: normalizePulse(opts.ppm),
		main,
		bonus: bonus[0],
		lotteryId: opts.lotteryId || 'CO-GENERIC',
		sealed: true,
	};
}

function verifyCombo(combo, opts) {
	const again = generateCombo({ ...opts, ppm: combo.ppm });
	return again.hash === combo.hash && again.main.join(',') === combo.main.join(',') && again.bonus === combo.bonus;
}

module.exports = {
	DEFAULTS,
	normalizePulse,
	buildPayload,
	hashPayload,
	generateCombo,
	verifyCombo,
};
