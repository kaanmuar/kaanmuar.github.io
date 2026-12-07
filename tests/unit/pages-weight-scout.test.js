'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scout = require('../../functions/pages-weight-scout');

const MB = 1048576;
const NOW = Date.parse('2026-12-06T12:00:00Z');
const report = (mb, extra) =>
	Object.assign(
		{
			at: '2026-12-06T11:00:00Z',
			bytes: mb * MB,
			files: 16000,
			warnBytes: 850 * MB,
			gateBytes: 980 * MB,
			capBytes: 1024 * MB,
			groups: [
				{ group: 'media/social-posts/*/feed', bytes: 300 * MB, files: 6000 },
				{ group: 'media/clips', bytes: 40 * MB, files: 10 },
			],
			largest: [{ file: 'media/clips/a.mp4', bytes: 20 * MB }],
		},
		extra
	);

test('a light Pages artifact is ok and names its size and heaviest group', () => {
	const v = scout.diagnose({ report: report(605.6), now: NOW });
	assert.equal(v.level, 'ok');
	assert.equal(v.ok, true);
	assert.equal(v.facts.pct, 59);
	assert.match(v.why, /^Pages 605\.6 MB of 1 GiB \(59%\); heaviest media\/social-posts\/\*\/feed 300\.0 MB$/);
	assert.deepEqual(v.problems, []);
});

test('past the warning, over the gate, and short runway each say the fix', () => {
	const warn = scout.diagnose({ report: report(900), now: NOW });
	assert.equal(warn.level, 'warn');
	assert.match(warn.why, /feed JPGs back the social hub/);
	const over = scout.diagnose({ report: report(990), now: NOW });
	assert.equal(over.level, 'over');
	assert.match(over.why, /over the 980\.0 MB gate, so Pages will not deploy/);
	const runway = scout.diagnose({
		report: report(800),
		prior: { bytes: 700 * MB, at: '2026-12-05T11:00:00Z' },
		now: NOW,
	});
	assert.equal(runway.facts.perDay, 100 * MB);
	assert.equal(runway.facts.daysToGate, 1);
	assert.equal(runway.level, 'warn');
	assert.match(runway.why, /\+100\.0 MB\/day, ~1 days to the gate/);
});

test('a stale or missing report and a failed Pages run are problems', () => {
	const stale = scout.diagnose({ report: report(600, { at: '2026-12-01T00:00:00Z' }), now: NOW });
	assert.equal(stale.level, 'stale');
	assert.match(stale.why, /report is 5 days old/);
	const missing = scout.diagnose({ report: null, pagesRun: { conclusion: 'failure', html_url: 'u' }, now: NOW });
	assert.equal(missing.level, 'missing');
	assert.match(missing.problems[0], /newest Pages run on main failed \(u\)/);
});

test('fixFor sends render kinds and video to the Release, feed stays', () => {
	assert.match(
		scout.fixFor('media/social-posts/*/carousel'),
		/add carousel to MEDIA_SKIP.*social-release\.js.*git rm --cached/
	);
	assert.match(scout.fixFor('media/clips'), /batch Release \(CLIP_BASE\)/);
	assert.match(scout.fixFor('media/social-posts/*/feed'), /back the social hub/);
	assert.match(scout.fixFor('assets/big'), /move assets\/big to a GitHub Release/);
});

test('run files one issue with the playbook, and skips when one is open', async () => {
	const filed = [];
	const githubGet = (open) => async (path) =>
		path.includes('/issues')
			? open
				? [{ number: 7, title: 'Pages weight: 900 MB' }]
				: [{ number: 8, title: 'Other' }]
			: { workflow_runs: [{ conclusion: 'success' }] };
	const fileIssue = async (issue) => {
		filed.push(issue);
		return { number: 9 };
	};
	const out = await scout.run({ githubGet: githubGet(false), fileIssue, report: report(900), now: NOW });
	assert.equal(out.acted, 'filed issue #9');
	assert.equal(filed.length, 1);
	assert.match(filed[0].title, /^Pages weight: 900\.0 MB of 1 GiB — offload media\/social-posts\/\*\/feed$/);
	assert.deepEqual(filed[0].labels, ['bug', 'area:ops']);
	assert.match(filed[0].body, /## How to fix[\s\S]*Do not re-run Pages for size/);
	const again = await scout.run({ githubGet: githubGet(true), fileIssue, report: report(900), now: NOW });
	assert.equal(again.acted, 'issue #7 open');
	assert.equal(filed.length, 1);
	const calm = await scout.run({ githubGet: githubGet(false), fileIssue, report: report(600), now: NOW });
	assert.equal(calm.acted, null);
	assert.equal(calm.stats.level, 'ok');
});
