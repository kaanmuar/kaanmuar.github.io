#!/usr/bin/env node
// #5072 unit tests for auto-handoff helpers (no bridge required).
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.PREFLIGHT_STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-handoff-'));
const ah = require('./auto-handoff');
const cb = require('./circuit-breaker');
const st = require('./shell-truncate');

const red = ah.redact('token=abc123456789 and sk-abcdefghijklmnopqrstuvwxyz');
assert.ok(!red.includes('abc123456789'));
assert.ok(!red.includes('sk-abcdefghijklmnopqrstuvwxyz'));
assert.ok(/redacted/i.test(red));

const metaCwd = process.env.PREFLIGHT_STATE;
const handoff = ah.writeHandoffFile(
	'test-chat-id',
	{ transcript_path: __filename, workspace_roots: [metaCwd] },
	{
		branch: 'feat/5072-auto-handoff',
		tickets: ['5072'],
		prs: [],
		files: ['.cursor/hooks/lib/auto-handoff.js'],
		dirty: '## feat/5072-auto-handoff',
	}
);
assert.ok(fs.existsSync(handoff.filePath));
assert.ok(handoff.body.includes('#5072'));
assert.ok(!handoff.body.includes('sk-abcdefghijklmnopqrstuvwxyz'));

ah.mapSet('src1', { successorId: 'dst1', handoffPath: handoff.filePath });
assert.equal(ah.mapGet('src1').successorId, 'dst1');

// Circuit: soft then hard
let last = null;
for (let i = 0; i < 5; i++) {
	last = cb.check('c1', 'Shell', { command: 'npm test -- --runInBand' });
}
assert.equal(last.permission, 'deny');
assert.ok(/CIRCUIT_BREAKER/.test(last.agent_message));
assert.ok(/cb:once/.test(last.user_message));

// One more identical run after grantOnce
cb.grantOnce('c1');
last = cb.check('c1', 'Shell', { command: 'npm test -- --runInBand' });
assert.equal(last.permission, 'allow');
assert.ok(/CIRCUIT_ONCE/.test(last.agent_message));
// Next identical denies again
last = cb.check('c1', 'Shell', { command: 'npm test -- --runInBand' });
assert.equal(last.permission, 'deny');

// Poll exempt
assert.equal(cb.check('c2', 'Shell', { command: 'git status -sb' }), null);

const wrapped = st.maybeWrap('Shell', { command: 'npm test' }, 'c3');
assert.ok(wrapped.command.includes('run-capped.sh'));

console.log('auto-handoff tests ok');
