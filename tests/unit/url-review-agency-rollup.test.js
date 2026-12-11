const test = require('node:test');
const assert = require('node:assert/strict');
const rollup = require('../../functions/url-review-agency-rollup');
const agency = require('../../functions/url-review-agency');

const rec = (id, host, overall, at, extra) =>
	Object.assign(
		{
			id,
			paid: true,
			createdAt: at,
			report: {
				host,
				fetchedAt: at,
				insights: {
					score: {
						overall,
						grade: 'B',
						totals: { fail: 4, risk: 2, pass: 30 },
						severities: { critical: 1, high: 2, medium: 3, low: 0 },
					},
				},
			},
		},
		extra
	);

test('summarize reads score, counts and date from a saved report', () => {
	const row = rollup.summarize(rec('r1', 'www.Shop.example.com', 72, '2026-12-01T10:00:00Z'));
	assert.equal(row.host, 'shop.example.com');
	assert.equal(row.score, 72);
	assert.equal(row.fail, 4);
	assert.equal(row.critical, 1);
	assert.equal(row.fetchedAt, '2026-12-01T10:00:00.000Z');
});

test('pick keeps the newest paid report per host and skips unpaid or stopped', () => {
	const rows = rollup.pick([
		rec('old', 'a.example.com', 50, '2026-11-01T00:00:00Z'),
		rec('new', 'a.example.com', 80, '2026-12-01T00:00:00Z'),
		rec('free', 'b.example.com', 10, '2026-12-02T00:00:00Z', { paid: false }),
		rec('stop', 'c.example.com', 10, '2026-12-02T00:00:00Z', { status: 'stopped' }),
	]);
	assert.deepEqual(rows.map((r) => [r.host, r.reportId]), [['a.example.com', 'new']]);
});

test('pick limits to watched hosts and shows a blank row for a watched host with no report', () => {
	const rows = rollup.pick(
		[rec('a', 'a.example.com', 90, '2026-12-01T00:00:00Z'), rec('b', 'b.example.com', 40, '2026-12-01T00:00:00Z')],
		['https://www.a.example.com/', 'z.example.com']
	);
	assert.deepEqual(rows.map((r) => r.host).sort(), ['a.example.com', 'z.example.com']);
	assert.ok(rows.every((r) => r.watched));
	assert.equal(rows.find((r) => r.host === 'z.example.com').score, null);
});

test('pick lists the weakest score first, blank scores last', () => {
	const rows = rollup.pick(
		[rec('a', 'a.example.com', 90, '2026-12-01T00:00:00Z'), rec('b', 'b.example.com', 40, '2026-12-01T00:00:00Z')],
		['z.example.com', 'a.example.com', 'b.example.com']
	);
	assert.deepEqual(rows.map((r) => r.host), ['b.example.com', 'a.example.com', 'z.example.com']);
});

test('csv has a header, CRLF rows, quotes commas and defuses spreadsheet formulas', () => {
	const out = rollup.csv([
		{ host: 'a.example.com', score: 81, grade: 'B', fetchedAt: '2026-12-01T00:00:00Z', fail: 2, watched: true, reportId: 'x,y' },
		{ host: 'b.example.com', score: null, reportId: '=HYPERLINK("http://evil")' },
	]);
	const lines = out.split('\r\n');
	assert.equal(lines[0], rollup.CSV_COLUMNS.join(','));
	assert.equal(lines[1], 'a.example.com,81,B,2026-12-01T00:00:00.000Z,2,,,,,,yes,"x,y"');
	assert.ok(lines[2].endsWith(`no,"'=HYPERLINK(""http://evil"")"`));
	assert.equal(lines[3], '');
});

test('csv of nothing is only the header', () => {
	assert.equal(rollup.csv([]), rollup.CSV_COLUMNS.join(',') + '\r\n');
	assert.equal(rollup.csv(null), rollup.CSV_COLUMNS.join(',') + '\r\n');
});

test('html lists every site with the summary figures', () => {
	const page = rollup.html(
		[
			{ host: 'a.example.com', score: 90, fail: 1, critical: 0, high: 1 },
			{ host: 'b.example.com', score: 50, fail: 5, critical: 2, high: 0 },
		],
		{ generatedAt: '2026-12-07T00:00:00Z' }
	);
	assert.match(page, /^<!doctype html>/);
	assert.match(page, /a\.example\.com/);
	assert.match(page, /<b>70<\/b>average score/);
	assert.match(page, /Lowest score: <strong>b\.example\.com<\/strong> at 50/);
	assert.match(page, /Agency report/);
	assert.match(page, /Report by QA-lab URL Review/);
	assert.match(page, /2026-12-07/);
});

test('html applies pdfBrand and escapes every value', () => {
	const logo = 'data:image/png;base64,AAAA';
	const brand = agency.pdfBrand({ companyName: 'Acme <Web> & Co', logoDataUrl: logo });
	const page = rollup.html([{ host: 'x.example.com', score: 60 }], { brand });
	assert.match(page, /Acme &lt;Web&gt; &amp; Co/);
	assert.ok(page.includes('src="' + logo + '"'));
	assert.doesNotMatch(page, /<Web>/);
	assert.match(page, /Report by QA-lab URL Review/);
});

test('html escapes a hostile host and shows an empty state', () => {
	const bad = rollup.html([{ host: '"><script>x</script>.example.com', score: 1 }]);
	assert.doesNotMatch(bad, /<script>x/);
	assert.match(rollup.html([]), /No paid reports or watched sites yet/);
});

test('filename uses the company name when branded', () => {
	assert.equal(rollup.filename(null, 'csv', Date.parse('2026-12-07T00:00:00Z')), 'qa-lab-multi-site-summary-2026-12-07.csv');
	assert.equal(
		rollup.filename({ companyName: 'Acme Web & Co' }, 'pdf', Date.parse('2026-12-07T00:00:00Z')),
		'acme-web-co-multi-site-summary-2026-12-07.pdf'
	);
});
