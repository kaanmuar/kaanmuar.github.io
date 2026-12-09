'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const geoAgent = require('../../functions/url-review-geo-agent');
const { english } = require('../../functions/url-review-findings-en');

function collect(input) {
	const rows = [];
	const report = geoAgent.findings(input, (area, verdict, severity, key, title, evidence, fix, meta) =>
		rows.push({ area, verdict, severity, key, title: english(title), evidence: english(evidence), fix: fix ? english(fix) : '', meta })
	);
	return { rows, report };
}

const LLMS_FULL_GAPS = '# Acme\n\nNo summary here.\n\n## Products\n\n- [Widgets](https://acme.test/widgets)\n';

test('findings flags llms.txt gaps with a fix and keeps the agent-readiness rows', () => {
	const { rows, report } = collect({
		pages: [{ html: '<html><body>plain page</body></html>' }],
		extras: {
			llms: { status: 200, body: LLMS_FULL_GAPS, html: false },
			aiCatalog: { status: 404, body: '' },
			agentMarkdown: { status: 200, contentType: 'text/html', body: '<html></html>' },
		},
	});
	const llms = rows.find((row) => row.key === 'geo-llms');
	assert.equal(llms.verdict, 'risk');
	assert.match(llms.title, /lacks a > summary line/);
	assert.match(llms.fix, /llmstxt\.org/);
	assert.deepEqual(report.llms.gaps, ['summary']);
	assert.equal(rows.find((row) => row.key === 'geo-ai-catalog').verdict, 'risk');
	assert.equal(rows.find((row) => row.key === 'geo-agent-markdown').verdict, 'risk');
	assert.equal(rows.find((row) => row.key === 'geo-webmcp').verdict, 'pass');
});

test('findings passes a complete llms.txt and a markdown-serving start page', () => {
	const complete = '# Acme\n\n> Widgets for teams.\n\n## Products\n\n- [Widgets](https://acme.test/widgets): the range\n';
	const { rows } = collect({
		pages: [{ html: '<script>document.modelContext.registerTool({})</script>' }],
		extras: {
			llms: { status: 200, body: complete, html: false },
			llmsFull: { status: 200, html: false },
			aiCatalog: { status: 200, body: '{"resources":[]}' },
			agentMarkdown: { status: 200, contentType: 'text/markdown', body: '# Acme' },
		},
	});
	assert.equal(rows.find((row) => row.key === 'geo-llms').verdict, 'pass');
	assert.equal(rows.find((row) => row.key === 'geo-ai-catalog').verdict, 'pass');
	assert.equal(rows.find((row) => row.key === 'geo-agent-markdown').verdict, 'pass');
	assert.equal(rows.find((row) => row.key === 'geo-webmcp').verdict, 'pass');
	assert.match(rows.find((row) => row.key === 'geo-webmcp').title, /declared/);
});
