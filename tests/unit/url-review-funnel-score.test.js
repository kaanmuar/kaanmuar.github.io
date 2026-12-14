const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../functions/url-review-funnel-score');

const f = (key, verdict, severity) => ({ key, verdict, severity, area: 'SEO', title: key + ' title' });

test('leadKey matches owner-notice localLead categories', () => {
	assert.equal(F.leadKey(f('local-status', 'fail', 'high')), 'status_fail');
	assert.equal(F.leadKey(f('local-website', 'fail', 'high')), 'website_fail');
	assert.equal(F.leadKey(f('local-website', 'risk', 'low')), 'website_low');
	assert.equal(F.leadKey(f('local-website', 'risk', 'medium')), 'website_risk');
	assert.equal(F.leadKey(f('local-hours', 'risk', 'medium')), 'hours');
	assert.equal(F.leadKey(f('local-profile', 'person', 'low')), 'profile');
	assert.equal(F.leadKey(f('meta-title', 'fail', 'high')), '');
});

test('topBreak weights website fail above status fail, then nap hours utm profile', () => {
	const bothFail = F.topBreak([f('local-status', 'fail', 'high'), f('local-website', 'fail', 'high')]);
	assert.equal(bothFail.leadKey, 'website_fail');
	assert.equal(
		F.topBreak([f('local-utm', 'risk', 'low'), f('local-hours', 'risk', 'medium'), f('local-nap', 'pass', 'info')]).leadKey,
		'hours'
	);
	const order = F.rankBreaks([
		f('local-profile', 'person', 'low'),
		f('local-nap', 'risk', 'medium'),
		f('local-status', 'fail', 'high'),
	]).map((r) => r.key);
	assert.deepEqual(order, ['local-status', 'local-nap', 'local-profile']);
});

test('instantly one-liners use Gemini outreach copy for categorical lead keys', () => {
	assert.match(F.instantlyOneLiner('website_fail'), /failed to load during our check/);
	assert.match(F.instantlyOneLiner('nap'), /contact or address details/);
	assert.equal(F.instantlyOneLiner(''), '');
	const cited = F.citeInstantly([f('local-website', 'fail', 'high')]);
	assert.equal(cited.leadKey, 'website_fail');
	assert.match(cited.line, /Google Maps listing/);
});

test('scoreFindings and storeFields stay categorical — no Places text', () => {
	const scored = F.scoreFindings([
		f('local-website', 'fail', 'high'),
		{ key: 'local-nap', verdict: 'risk', severity: 'low', title: 'Name mismatch', evidence: 'Maps says Acme Dental' },
	]);
	assert.ok(scored.score > 0);
	assert.equal(scored.top.key, 'local-website');
	const stored = F.storeFields(scored.top ? [{ key: scored.top.key, verdict: 'fail', severity: 'high', title: 'x' }] : []);
	assert.deepEqual(Object.keys(stored).sort(), ['funnelScore', 'topBreakKey']);
	assert.match(String(stored.topBreakKey), /^[a-z_]+$/);
	assert.deepEqual(F.storeFields([]), {});
	assert.equal(F.scoreReport(null).score, 0);
});