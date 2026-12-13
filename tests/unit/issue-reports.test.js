const test = require('node:test');
const assert = require('node:assert/strict');
const reports = require('../../functions/issue-reports');

test('normalize redacts emails, tokens and query strings from the public pack', () => {
	const { privatePack, publicPack } = reports.normalize(
		{
			summary: 'Review failed for me',
			expected: 'A report',
			category: 'review',
			surface: 'qa-lab',
			email: 'user@example.com',
			uid: 'abc123456789',
			provider: 'google',
			pageUrl: 'https://carlosandmunoz.com/qa-review.html?token=secret-value&x=1',
			lastError: 'Bearer ya29.abc failed for user@example.com',
			console: ['fetch https://api.example/x?key=abc → 500'],
			diagnostics: true,
		},
		{ ip: '1.2.3.4' }
	);
	assert.equal(privatePack.user.email, 'user@example.com');
	assert.match(publicPack.page.url, /\?…|\?\[redacted\]/);
	assert.doesNotMatch(publicPack.page.url, /secret-value/);
	assert.match(publicPack.context.lastError, /\[redacted\]/);
	assert.match(publicPack.context.lastError, /\[email\]/);
	assert.equal(publicPack.user.uidSuffix, '456789');
	assert.equal(publicPack.diagnostics.consent, true);
	assert.match(publicPack.diagnostics.console[0], /\?…|\[redacted\]/);
	assert.equal(privatePack.ip, '1.2.3.4');
});

test('validate requires a short summary and a plausible email when given', () => {
	assert.equal(reports.validate({ summary: 'too' }).ok, false);
	assert.equal(reports.validate({ summary: 'Long enough', email: 'bad' }).ok, false);
	assert.equal(reports.validate({ summary: 'Long enough', email: 'a@b.co', category: 'review' }).ok, true);
});

test('triage auto-fixes known review and jarvis classes only', () => {
	const review = reports.triage({
		category: 'review',
		summary: 'The run failed with a timeout',
		context: { lastError: 'timeout' },
	});
	assert.equal(review.classId, 'review_run_failed');
	assert.equal(review.autoFix, true);

	const other = reports.triage({ category: 'payment', summary: 'Card declined oddly' });
	assert.equal(other.classId, 'needs_human');
	assert.equal(other.autoFix, false);
});

test('bugBody carries a parseable issue-report fence and no raw email', () => {
	const { publicPack } = reports.normalize({
		summary: 'Sign in blocked on mobile',
		category: 'account',
		surface: 'qa-lab',
		email: 'person@example.com',
		lastError: 'auth/popup-blocked',
	});
	const body = reports.bugBody(publicPack, reports.triage(publicPack));
	assert.match(body, /```issue-report/);
	assert.match(body, /"kind": "user_issue"/);
	assert.doesNotMatch(body, /person@example\.com/);
	assert.match(body, /#4877/);
});

test('submit writes Firestore, opens a board issue, and returns an autofix prompt', async () => {
	const writes = [];
	const db = {
		collection(name) {
			assert.equal(name, 'issue_reports');
			return {
				doc(id) {
					return {
						async set(data, opts) {
							writes.push({ id, data, opts });
						},
					};
				},
			};
		},
	};
	const out = await reports.submit(
		{
			summary: 'Review run failed after crawl',
			category: 'review',
			surface: 'qa-lab',
			email: 'a@b.co',
			lastError: 'crawl timeout',
		},
		{ uid: 'u1' },
		{
			db,
			FieldValue: { serverTimestamp: () => 'SERVER' },
			openIssue: async (issue) => {
				assert.match(issue.title, /User issue \(review\)/);
				assert.ok(issue.labels.includes('bug'));
				assert.ok(issue.labels.includes('area:be'));
				assert.equal(issue.parent, 4877);
				return { number: 9999, html_url: 'https://github.com/kaanmuar/kaanmuar.github.io/issues/9999' };
			},
		}
	);
	assert.equal(out.ok, true);
	assert.equal(out.githubIssue, 9999);
	assert.equal(out.autoFix, true);
	assert.match(out.prompt, /#9999/);
	assert.ok(writes.length >= 2);
	assert.equal(writes[0].data.user.email, 'a@b.co');
	assert.equal(writes[1].data.githubIssue, 9999);
});

test('issue-report.js is wired on QA-lab and Jarvis pages', () => {
	const fs = require('fs');
	const path = require('path');
	const root = path.join(__dirname, '..', '..');
	const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
	assert.match(read('qa-review.html'), /js\/issue-report-copy\.js\?v=/);
	assert.match(read('qa-review.html'), /js\/issue-report\.js\?v=/);
	assert.match(read('qa-review-es.html'), /js\/issue-report-copy\.js\?v=/);
	assert.match(read('admin.html'), /js\/issue-report-copy\.js\?v=/);
	assert.match(read('admin.html'), /js\/issue-report\.js\?v=/);
	assert.match(read('js/qa-review.js'), /IssueReport\.installQaLab/);
	assert.match(read('js/admin-jarvis.js'), /IssueReport\.installJarvis/);
	assert.match(read('android/app/src/main/java/com/carlosandmunoz/jarvis/ui/Main.kt'), /Report an issue/);
});

test('issue-report client uses named Firebase app issue-report (#5247)', () => {
	const fs = require('fs');
	const path = require('path');
	const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'issue-report.js'), 'utf8');
	assert.match(src, /function firebaseFunctions\(\)/);
	assert.match(src, /instance = app\.getApp\('issue-report'\)/);
	assert.doesNotMatch(src, /instance = app\.getApp\(\)/);
});

test('issue-report modal text uses theme --text (#5216)', () => {
	const fs = require('fs');
	const path = require('path');
	const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'issue-report.js'), 'utf8');
	assert.match(src, /color:var\(--text,/);
	assert.doesNotMatch(src, /color:var\(--ink,/);
});

test('issue-report copy has every English key in each page language (#5242)', () => {
	const fs = require('fs');
	const path = require('path');
	const vm = require('node:vm');
	const source = fs
		.readFileSync(path.join(__dirname, '..', '..', 'js', 'issue-report-copy.js'), 'utf8')
		.replace('const book = ', 'window.__COPY = COPY; const book = ');
	const sandbox = {
		window: {},
		document: { documentElement: { lang: 'en' }, querySelectorAll: () => [], getElementById: () => null },
	};
	vm.runInNewContext(source, sandbox);
	const copy = sandbox.window.__COPY;
	const langs = ['es', 'pt', 'de', 'fr', 'it'];
	const enKeys = Object.keys(copy.en).sort();
	for (const lang of langs) {
		assert.deepEqual(Object.keys(copy[lang]).sort(), enKeys, lang + ' keys');
	}
	sandbox.document.documentElement.lang = 'es';
	vm.runInNewContext(source, sandbox);
	assert.equal(sandbox.window.IssueReportCopy.t('title'), 'Reportar un problema');
	assert.equal(sandbox.window.IssueReportCopy.t('catJarvis'), 'Jarvis');
});

test('waitToken polls an existing Turnstile widget instead of re-rendering (#5214)', () => {
	const fs = require('fs');
	const path = require('path');
	const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'issue-report.js'), 'utf8');
	const wait = src.match(/async function waitToken\(\) \{[\s\S]*?\n\t\}/);
	assert.ok(wait, 'waitToken should exist');
	// Re-rendering on Send wiped interaction-only challenges mid-flight; only mint when no widget id.
	assert.match(wait[0], /turnstileId\s*==\s*null/);
	assert.doesNotMatch(wait[0], /if \(turnstileToken\) return turnstileToken;\s*await renderTurnstile\(\);/);
	assert.match(src, /before-interactive-callback/);
});
