'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '../../scripts/commit-live-reports.sh');
const BATCH_FILE = 'data/live-reports-social-batch.json';

// A small repo with a bare remote; node, python3 and gh are stubs, so only the staging and the push run.
function run(mode, before, after) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-commit-'));
	const repo = path.join(dir, 'repo');
	const bin = path.join(dir, 'bin');
	const env = Object.assign({}, process.env, {
		PATH: bin + path.delimiter + process.env.PATH,
		GITHUB_OUTPUT: path.join(dir, 'out'),
	});
	for (const k of Object.keys(env)) if (/^GIT_/.test(k)) delete env[k];
	const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' });
	const write = (files) => {
		for (const [name, text] of Object.entries(files)) {
			const file = path.join(repo, name);
			if (text === null) fs.rmSync(file);
			else {
				fs.mkdirSync(path.dirname(file), { recursive: true });
				fs.writeFileSync(file, text);
			}
		}
	};
	try {
		fs.mkdirSync(bin);
		fs.mkdirSync(repo);
		for (const name of ['node', 'python3', 'gh'])
			fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
		execFileSync('git', ['init', '-q', '--bare', path.join(dir, 'remote')], { env });
		git('init', '-q');
		git('config', 'user.name', 't');
		git('config', 'user.email', 't@example.com');
		git('remote', 'add', 'origin', path.join(dir, 'remote'));
		write(Object.assign({ 'style.css': 'a', 'qa-review.html': '1' }, before));
		write({ 'scripts/social-hub/guard-hub-lang.sh': '#!/bin/sh\nexit 0\n' });
		fs.chmodSync(path.join(repo, 'scripts/social-hub/guard-hub-lang.sh'), 0o755);
		git('add', '-A');
		git('commit', '-q', '-m', 'main');
		write(after);
		execFileSync('bash', [SCRIPT, mode, 'auto-2026-12-30', '90', '0'], { cwd: repo, env, stdio: 'pipe' });
		return git('show', '--name-status', '--format=', 'HEAD').trim().split('\n').sort();
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

const INDEX = 'assets/live-reports/index.json';
const STATE = 'scripts/auto-live-reports.state.json';

test('a batch without posts commits its reports and state with its pages', () => {
	const changed = run('cards', { [INDEX]: '1', [STATE]: '1' }, { [INDEX]: '2', [STATE]: '2', 'qa-review.html': '2' });
	assert.deepEqual(changed, ['M\t' + INDEX, 'M\tqa-review.html', 'M\t' + STATE]);
});

test('a social batch file that was removed is removed on main too', () => {
	for (const mode of ['cards', 'social'])
		assert.deepEqual(run(mode, { [BATCH_FILE]: '1', [STATE]: '1' }, { [BATCH_FILE]: null, [STATE]: '2' }), [
			'D\t' + BATCH_FILE,
			'M\t' + STATE,
		]);
});
