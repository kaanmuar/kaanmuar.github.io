'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const enrich = require('../../functions/outreach-enrich');
const scenarios = require('../../functions/url-review-scenarios');

test('verticalForSector maps saas and agency; unknown stays empty', () => {
	assert.equal(enrich.verticalForSector('saas'), 'saas');
	assert.equal(enrich.verticalForSector('agency'), 'b2b-lead-gen');
	assert.equal(enrich.verticalForSector('hotel'), '');
	assert.equal(enrich.verticalForSector('plumber'), '');
});

test('topicsAround keeps findings lane when fail/risk exist', () => {
	const t = enrich.topicsAround({
		sector: 'saas',
		findings: [{ key: 'a11y-labels', verdict: 'fail', title: 'No label' }],
	});
	assert.equal(t.lane, 'findings');
	assert.deepEqual(t.findingIds, ['a11y-labels']);
});

test('topicsAround extracts stack cues and sector fallbacks when clean', () => {
	const stack = enrich.topicsAround({
		sector: 'saas',
		html: 'We use Stripe checkout and React for our SPA',
		findings: [{ verdict: 'pass', title: 'HTTPS works' }],
	});
	assert.equal(stack.lane, 'topic');
	assert.ok(stack.topics.includes('checkout'));
	assert.ok(stack.topics.includes('spa'));
	assert.equal(stack.vertical, 'saas');

	const hotel = enrich.topicsAround({ sector: 'hotel', findings: [] });
	assert.equal(hotel.lane, 'topic');
	assert.ok(hotel.topics.includes('booking') || hotel.topics.includes('edge-cases'));

	const fashion = enrich.topicsAround({
		sector: 'fashion',
		html: 'Shopify store with size guide and add to bag',
		findings: [],
	});
	assert.equal(fashion.lane, 'topic');
	assert.ok(fashion.topics.includes('checkout'));

	const aesthetics = enrich.topicsAround({
		sector: 'aesthetics',
		html: 'Medical spa laser consultations — book online',
		findings: [],
	});
	assert.ok(aesthetics.topics.includes('booking'));
});

test('websiteMatch needs two signals; pickWebsite ranks them', () => {
	assert.equal(
		enrich.websiteMatch({ host: 'apexlabs.io', title: 'Apex Labs', text: 'Software in Denver' }, { name: 'Apex Labs' })
			.ok,
		false,
		'name alone is not enough'
	);
	const hit = enrich.websiteMatch(
		{ host: 'apexlabs.io', title: 'Apex Labs', text: 'Denver HQ — Apex Labs builds APIs' },
		{ name: 'Apex Labs', city: 'Denver' }
	);
	assert.equal(hit.ok, true);
	assert.ok(hit.reasons.includes('name') && hit.reasons.includes('city'));

	const picked = enrich.pickWebsite(
		[
			{ host: 'wrong.com', title: 'Wrong Co', text: 'Paris' },
			{ host: 'apexlabs.io', title: 'Apex Labs', text: 'Denver — founded by Jane Doe' },
		],
		{ name: 'Apex Labs', city: 'Denver', founder: 'Jane Doe' }
	);
	assert.equal(picked.host, 'apexlabs.io');
	assert.ok(picked.score >= 2);
});

test('visualLandingUrl uses live host path or outreach-new query hooks', () => {
	assert.equal(enrich.visualLandingUrl('www.Acme.io', { liveId: 'abc' }), 'https://qalabreview.com/acme.io');
	const u = enrich.visualLandingUrl('acme.io', { topic: 'checkout', stack: 'saas', scenarioId: 'cold-a11y-labels' });
	assert.match(u, /^https:\/\/qalabreview\.com\/acme\.io\?/);
	assert.match(u, /utm_campaign=outreach-new/);
	assert.match(u, /topic=checkout/);
	assert.match(u, /stack=saas/);
	assert.match(u, /scenario=cold-a11y-labels/);
});

test('enrichProspect packages topic cites and landing when no Live Report', () => {
	const pack = enrich.enrichProspect({
		host: 'acme.io',
		sector: 'saas',
		html: 'Next.js SaaS with Stripe billing',
		findings: [],
	});
	assert.equal(pack.ok, true);
	assert.equal(pack.lane, 'topic');
	assert.equal(pack.hasLiveReport, false);
	assert.ok(pack.cites.length);
	assert.equal(pack.cites[0].topic, true);
	assert.match(pack.liveReportUrl, /qalabreview\.com\/acme\.io/);
	assert.ok(pack.scenarioId);
});

test('pickColdScenarioFallback prefers vertical then generic', () => {
	const saas = scenarios.pickColdScenarioFallback('saas');
	assert.ok(saas);
	assert.equal(saas.vertical, 'saas');
	assert.equal(saas.tier, 'cold_safe');
	const generic = scenarios.pickColdScenarioFallback('');
	assert.ok(generic);
	assert.equal(generic.vertical, undefined);
	assert.equal(generic.tier, 'cold_safe');
});

test('evaluateSectorSignals gates fashion/jewelry/aesthetics/optical (#4560)', () => {
	const shop = enrich.evaluateSectorSignals({
		sector: 'fashion',
		html: '<script src="https://cdn.shopify.com/s/files/x.js"></script><a href="/products/dress">Dress</a>',
		url: 'https://brand.com/',
	});
	assert.equal(shop.tier, 'primary');
	assert.ok(shop.matchedSignals.includes('ecom-platform'));

	const brochure = enrich.evaluateSectorSignals({
		sector: 'jewelry',
		html: '<p>Family jeweller since 1920. Visit our boutique.</p>',
		url: 'https://joyas.example/',
	});
	assert.equal(brochure.tier, 'fallback');
	assert.equal(brochure.resolvedLane, 'leads');

	const spa = enrich.evaluateSectorSignals({
		sector: 'aesthetics',
		html: '<a href="/booking">Book</a> powered by Treatwell',
		links: ['https://spa.example/cita'],
	});
	assert.equal(spa.tier, 'primary');
	assert.ok(spa.matchedSignals.length);

	const flyer = enrich.evaluateSectorSignals({
		sector: 'aesthetics',
		html: '<p>Welcome to our clinic.</p>',
	});
	assert.equal(flyer.tier, 'fallback');

	const optical = enrich.evaluateSectorSignals({
		sector: 'optical',
		html: 'Virtual try-on for frames',
		url: 'https://optica.example/eye-exam',
	});
	assert.equal(optical.tier, 'primary');

	const social = enrich.evaluateSectorSignals({
		sector: 'fashion',
		host: 'instagram.com',
		url: 'https://instagram.com/brand',
	});
	assert.equal(social.pass, false);

	assert.equal(enrich.evaluateSectorSignals({ sector: 'hotel', html: '' }).tier, 'primary');
});

test('searchQuery and candidatesFromSearch feed discoverWebsite with two-signal match', async () => {
	assert.match(enrich.searchQuery({ name: 'Apex Labs', city: 'Denver', sector: 'saas' }), /Apex Labs/);
	assert.match(enrich.searchQuery({ name: 'Apex Labs', city: 'Denver' }), /official website/);
	const cands = enrich.candidatesFromSearch([
		{ title: 'Apex Labs — Denver', url: 'https://linkedin.com/company/apex', description: 'Denver SaaS' },
		{ title: 'Apex Labs', url: 'https://apexlabs.io/', description: 'Apex Labs builds APIs in Denver' },
		{ title: 'Other', url: 'https://other.example/', description: 'unrelated' },
	]);
	assert.ok(!cands.some((c) => c.host === 'linkedin.com'), 'social hosts skipped');
	assert.ok(cands.some((c) => c.host === 'apexlabs.io'));

	const found = await enrich.discoverWebsite({ name: 'Apex Labs', city: 'Denver' }, async () => [
		{ title: 'Apex Labs', url: 'https://www.apexlabs.io/about', description: 'HQ in Denver since 2019' },
	]);
	assert.equal(found.host, 'apexlabs.io');
	assert.ok(found.score >= 2);

	const miss = await enrich.discoverWebsite({ name: 'Apex Labs' }, async () => [
		{ title: 'Apex Labs', url: 'https://apexlabs.io/', description: 'Software' },
	]);
	assert.equal(miss, null, 'name alone never unlocks a host');
});
