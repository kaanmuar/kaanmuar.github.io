'use strict';
// #4846: scripts/claude.sh must strip Cursor proxy env / escape agent sandbox.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SH = path.join(__dirname, '../../scripts/claude.sh');
const INSTALL = path.join(__dirname, '../../scripts/install-claude-noproxy.sh');
const HEALTH = path.join(__dirname, '../../scripts/claude-health.sh');

test('claude.sh and install script exist and are executable docs', () => {
	assert.ok(fs.existsSync(SH));
	assert.ok(fs.existsSync(INSTALL));
	assert.ok(fs.existsSync(HEALTH));
	const body = fs.readFileSync(SH, 'utf8');
	assert.match(body, /NO_PROXY='\*'/);
	assert.match(body, /unset HTTP_PROXY/);
	assert.match(body, /#4846/);
	assert.match(body, /escape_via_osascript/);
	assert.match(body, /escape_via_launchctl/);
	assert.match(body, /__CURSOR_SANDBOX_ENV_RESTORE/);
	assert.match(body, /CURSOR_SANDBOX/);
	assert.match(body, /CLAUDE_NOPROXY_ESCAPED/);
	assert.match(body, /as_quote/);
	assert.match(body, /do shell script/);
	assert.match(body, /__CLAUDE_EC/);
	assert.match(body, /--strict-mcp-config/);
	assert.match(body, /launchctl asuser/);
	assert.match(fs.readFileSync(HEALTH, 'utf8'), /claude-health/);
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
		// Force the non-escape path so unit tests don't require osascript I/O.
		CLAUDE_NOPROXY_ESCAPED: '1',
	});
	const r = spawnSync(SH, ['--version'], { encoding: 'utf8', env, timeout: 30000 });
	assert.equal(r.status, 0, r.stderr || r.stdout);
	assert.match(r.stdout + r.stderr, /Claude Code|claude/i);
	assert.doesNotMatch(r.stdout + r.stderr, /ERR_PROXY_TUNNEL/);
});

test('claude.sh escapes Cursor sandbox for --version via launchctl/osascript on darwin', () => {
	if (process.platform !== 'darwin') return;
	if (!fs.existsSync('/opt/homebrew/bin/claude') && !fs.existsSync('/usr/local/bin/claude')) {
		return;
	}
	const env = Object.assign({}, process.env, {
		HTTP_PROXY: 'http://127.0.0.1:9',
		HTTPS_PROXY: 'http://127.0.0.1:9',
		ALL_PROXY: 'http://127.0.0.1:9',
		CURSOR_SANDBOX: 'seatbelt',
		__CURSOR_SANDBOX_ENV_RESTORE: '1',
	});
	delete env.CLAUDE_NOPROXY_ESCAPED;
	const r = spawnSync(SH, ['--version'], { encoding: 'utf8', env, timeout: 60000 });
	assert.equal(r.status, 0, r.stderr || r.stdout);
	assert.match(r.stdout + r.stderr, /Claude Code|2\.\d+/i);
	assert.doesNotMatch(r.stdout + r.stderr, /ERR_PROXY_TUNNEL|failed to escape/);
});
