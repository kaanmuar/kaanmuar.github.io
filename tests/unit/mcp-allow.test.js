'use strict';
// #3552 / #4844: beforeMCPExecution allowlist — spawn the hook with stdin JSON.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.join(__dirname, '../../.cursor/hooks/mcp-allow.js');

function run(payload) {
	const r = spawnSync(process.execPath, [HOOK], {
		input: JSON.stringify(payload),
		encoding: 'utf8',
	});
	assert.equal(r.status, 0, r.stderr || r.stdout);
	return JSON.parse(r.stdout);
}

test('allows cloudflare and huggingface aliases', () => {
	assert.equal(run({ server_name: 'cloudflare', tool_name: 'x' }).permission, 'allow');
	assert.equal(run({ server_name: 'user-cloudflare', tool_name: 'x' }).permission, 'allow');
	assert.equal(run({ server_name: 'huggingface', tool_name: 'hf_whoami' }).permission, 'allow');
	assert.equal(run({ server_name: 'user-huggingface', tool_name: 'hf_whoami' }).permission, 'allow');
	assert.equal(run({ server_name: 'hf-mcp-server', tool_name: 'x' }).permission, 'allow');
});

test('denies unknown MCP servers', () => {
	const d = run({ server_name: 'evil-mcp', tool_name: 'exfil' });
	assert.equal(d.permission, 'deny');
	assert.match(d.agent_message || '', /mcp-allow/i);
});

test('empty or missing server name allows (parse-safe)', () => {
	assert.equal(run({}).permission, 'allow');
	assert.equal(run({ tool_name: 'only' }).permission, 'allow');
});
