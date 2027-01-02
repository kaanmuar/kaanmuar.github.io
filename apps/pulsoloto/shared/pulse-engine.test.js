'use strict';
const assert = require('assert');
const { generateCombo, verifyCombo, normalizePulse } = require('./pulse-engine');

function run() {
	assert.throws(() => normalizePulse(10), /PPM/);
	assert.strictEqual(normalizePulse(72.4), 72);

	const a = generateCombo({ ppm: 72, at: '2024-05-24T14:35:22', salt: 'test' });
	const b = generateCombo({ ppm: 72, at: '2024-05-24T14:35:22', salt: 'test' });
	assert.strictEqual(a.hash, b.hash);
	assert.deepStrictEqual(a.main, b.main);
	assert.strictEqual(a.bonus, b.bonus);
	assert.strictEqual(a.main.length, 5);
	assert.ok(verifyCombo(a, { ppm: 72, at: '2024-05-24T14:35:22', salt: 'test' }));

	const c = generateCombo({ ppm: 73, at: '2024-05-24T14:35:22', salt: 'test' });
	assert.notStrictEqual(a.hash, c.hash);

	// sealed shape
	assert.strictEqual(a.sealed, true);
	assert.strictEqual(a.algo, 'sha256');
	console.log('pulse-engine.test.js OK', a.main.join(' '), '+', a.bonus);
}

run();
