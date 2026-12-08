'use strict';
// #4846: scripts/claude.sh must strip Cursor proxy env before exec.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SH = path.join(__dirname, '../../scripts/claude.sh');
const INSTALL = path.join(__dirname, '../../scripts/install-claude-noproxy.sh');

test('claude.sh and install script exist and are executable docs', () => {
	assert.ok(fs.existsSync(SH));
	assert.ok(fs.existsSync(INSTALL));
	const body = fs.readFileSync(SH, 'utf8');
	assert.match(body, /NO_PROXY='\*'/);
	assert.match(body, /unset HTTP_PROXY/);
	assert.match(body, /#4846/);
});

test('claude.sh --version runs without ERR_PROXY_TUNNEL when proxy env is set', () => {
	if (!fs.existsSync('/opt/homebrew/bin/claude') && !fs.existsSync('/usr/local/bin/claude')) {
		return; // CI without Claude Code installed
	}
	const env = Object.assign({}, process.env, {
		HTTP_PROXY: 'http://127.0.0.1:9',
		HTTPS_PROXY: 'http://127.0.0.1:9',
		ALL_PROXY: 'http://127.0.0.1:9',
		http_proxy: 'http://127.0.0.1:9',
		https_proxy: 'http://127.0.0.1:9',
		all_proxy: 'http://127.0.0.1:9',
	});
	const r = spawnSync(SH, ['--version'], { encoding: 'utf8', env, timeout: 30000 });
	assert.equal(r.status, 0, r.stderr || r.stdout);
	assert.match(r.stdout + r.stderr, /Claude Code|claude/i);
	assert.doesNotMatch(r.stdout + r.stderr, /ERR_PROXY_TUNNEL/);
});
