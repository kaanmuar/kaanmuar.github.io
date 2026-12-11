/**
 * Deploy-host parity smoke (#5073): baseline URL, share permalinks, and brief view filters
 * must normalize the same on production, staging, and custom preview hosts.
 *
 *   node --test tests/unit/url-review-staging-parity-smoke.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const parity = require('../../functions/url-review-staging-parity');
const core = require('../../functions/url-review-core');
const share = require('../../functions/url-review-share');
const brief = require('../../functions/url-review-agency-outcome-brief');
const briefView = require('../../functions/url-review-agency-outcome-brief-view');
const staging = require('../../functions/url-review-staging');

const resolveBaseline = (raw) => parity.resolveBaselineUrl(raw, core.preformatUrl);

const DEPLOY_HOSTS = [
	{ label: 'production', origin: 'https://carlosandmunoz.com' },
	{ label: 'staging', origin: 'https://staging.carlosandmunoz.com' },
	{ label: 'custom-host', origin: 'https://preview.agency-client.test' },
];

const BASELINE_EQUIV = [
	['WWW.Example.COM/pricing', 'https://www.example.com/pricing'],
	['example.com/pricing/', 'https://example.com/pricing'],
	['https://www.example.com/pricing/', 'https://www.example.com/pricing'],
	['https://www.example.com/', 'https://www.example.com/'],
	['HTTPS://Shop.Example.COM/catalog/?ref=1', 'https://shop.example.com/catalog?ref=1'],
];

function searchOf(url) {
	return new URL(url).search;
}

const attested = { staging: true, stagingAttest: true, stagingAttestVersion: staging.ATTEST_VERSION };
const intakeBody = (extra) =>
	Object.assign(
		{
			termsAccepted: true,
			termsVersion: core.TERMS_VERSION,
			name: 'Ana Ruiz',
			email: 'ana@example.com',
			reasonCode: 'release',
			frameworks: ['Playwright'],
			pages: 100,
			depth: 6,
		},
		attested,
		extra
	);

test.describe('resolveBaselineUrl deploy parity', () => {
	for (const [raw, expected] of BASELINE_EQUIV) {
		test(`normalizes ${raw}`, () => {
			const out = resolveBaseline(raw);
			assert.equal(out.ok, true);
			assert.equal(out.url, expected);
		});
	}

	test('intake baseline is independent of staging origin host', () => {
		const expected = 'https://www.prod.example.com/pricing';
		for (const origin of ['https://staging.example.com', 'https://preview.agency-client.test']) {
			const out = core.validateIntake(
				intakeBody({
					url: origin + '/',
					baselineUrl: 'WWW.prod.example.com/pricing/',
				})
			);
			assert.equal(out.errors.length, 0, origin);
			assert.equal(out.value.baselineUrl, expected, origin);
		}
	});
});

test.describe('permalink builders', () => {
	const reportId = 'abc123def4567890abcdef1234567890';
	const token = 'tok.en.v1';

	test('share and brief permalinks use the same query across deploy hosts', () => {
		const shareQueries = DEPLOY_HOSTS.map(({ origin }) =>
			searchOf(share.sharePagePath(origin + '/qa-review.html', reportId, token))
		);
		const briefQueries = DEPLOY_HOSTS.map(({ origin }) =>
			searchOf(brief.briefPagePath(origin + '/agency-outcome-brief.html', reportId, token))
		);
		for (let i = 1; i < DEPLOY_HOSTS.length; i++) {
			assert.equal(shareQueries[i], shareQueries[0], DEPLOY_HOSTS[i].label);
			assert.equal(briefQueries[i], briefQueries[0], DEPLOY_HOSTS[i].label);
		}
		assert.match(shareQueries[0], /share=abc123def4567890abcdef1234567890/);
		assert.match(briefQueries[0], /token=tok/);
	});
});

test.describe('brief filter query params', () => {
	const presentSections = ['gsc', 'gap', 'passive', 'fixes'];
	const presentChips = ['proof', 'probe', 'demote'];
	const viewState = {
		sections: { gsc: true, gap: false, passive: true, fixes: true },
		chips: { proof: true, probe: false, demote: true },
	};

	test('serialize/parse round-trip is host-agnostic', () => {
		const q = briefView.serializeBriefViewQuery(viewState, presentSections, presentChips);
		assert.equal(q.get('sections'), 'gsc,passive,fixes');
		assert.equal(q.get('chips'), 'proof,demote');
		const parsed = briefView.parseBriefViewSearch('?' + q.toString(), presentSections, presentChips);
		assert.equal(parsed.sections.gap, false);
		assert.equal(parsed.chips.probe, false);
	});

	test('filtered share URLs differ only by origin across deploy hosts', () => {
		const searches = DEPLOY_HOSTS.map(({ origin }) => {
			const root = brief.briefPagePath(origin + '/agency-outcome-brief.html', 'abc123', 'tok.en');
			const linked = briefView.appendViewToShareUrl(root, viewState, presentSections, presentChips);
			return searchOf(linked);
		});
		for (let i = 1; i < searches.length; i++) {
			assert.equal(searches[i], searches[0], DEPLOY_HOSTS[i].label);
		}
		assert.match(searches[0], /sections=gsc%2Cpassive%2Cfixes/);
		assert.match(searches[0], /chips=proof%2Cdemote/);
	});
});