const test = require('node:test');
const assert = require('node:assert/strict');
const hsts = require('../../functions/url-review-fix-diff-hsts');

const FIXKIT_HEADERS = {
	headers: [{ name: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains', missing: true }],
};

test('pickHstsGitTarget prefers medium confidence for platform fingerprints', () => {
	const vercel = hsts.pickHstsGitTarget({ hosting: 'Vercel', ...FIXKIT_HEADERS });
	assert.equal(vercel.path, 'vercel.json');
	assert.equal(vercel.confidence, 'medium');

	const nginx = hsts.pickHstsGitTarget({ hosting: 'nginx', ...FIXKIT_HEADERS });
	assert.equal(nginx.path, 'nginx/site.conf');
	assert.equal(nginx.confidence, 'low');
	assert.match(nginx.rationale, /spoofable/i);
});

test('pickHstsGitTarget chooses middleware.ts for Vercel + Next hint (#4868)', () => {
	const target = hsts.pickHstsGitTarget(
		{ hosting: 'Vercel', helmet: '// helmet\n', ...FIXKIT_HEADERS },
		{ technologies: [{ name: 'Next.js' }] }
	);
	assert.equal(target.path, 'middleware.ts');
});

test('buildHstsFixDiff never labels server-derived hosting as certain', () => {
	const built = hsts.buildHstsFixDiff({ hosting: 'Apache', ...FIXKIT_HEADERS });
	assert.equal(built.target.confidence, 'low');
	assert.doesNotMatch(built.confidenceNote, /certain|verified repo/i);
});

test('middleware.ts HSTS snippet escapes backslashes and quotes (#4870 CodeQL)', () => {
	const fixkit = {
		headers: [{ name: 'Strict-Transport-Security', value: "max-age=1; o'b\\trail", missing: true }],
	};
	const text = hsts.hstsAfterText(fixkit, { path: 'middleware.ts' });
	assert.match(text, /o\\'b\\\\trail/);
});