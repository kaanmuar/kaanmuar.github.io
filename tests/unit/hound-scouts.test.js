'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '../..');
const H = require(path.join(ROOT, 'scripts/hound-scouts.js'));

describe('hound-scouts (#4581)', () => {
	it('loads a pack with multiple specialized hounds', () => {
		const pack = H.packOf();
		assert.ok((pack.hounds || []).length >= 8);
		assert.ok(pack.hounds.some((h) => h.id === 'hound-hunger-visibility'));
		assert.ok(pack.hounds.some((h) => h.id === 'hound-geo-ghost'));
		assert.ok(pack.hounds.some((h) => h.id === 'hound-linkedin-intent'));
	});

	it('canon maps seeds to SKUs and LinkedIn booleans', () => {
		const canon = H.canonOf();
		assert.equal((canon.seeds || []).length, 20);
		assert.ok((canon.linkedin_booleans || []).length >= 8);
		assert.ok((canon.offers || []).some((o) => o.sku === 'geo_llms'));
	});

	it('scores intent heat with profession + distress + help', () => {
		const now = Date.parse('2026-12-01T17:00:00Z');
		const hot = H.intentHeat(
			{
				text: 'Our organic traffic dropped and ChatGPT does not mention us — any tool or audit you recommend? How do I get more leads?',
				author_title: 'Founder & Head of Growth',
				createdAt: '2026-12-01T12:00:00Z',
				score: 80,
				professions: ['founder', 'growth'],
			},
			H.packOf(),
			H.lexOf(),
			now
		);
		assert.ok(hot.intent_heat_score >= 55, 'expected hot lead, got ' + hot.intent_heat_score);
		assert.ok(hot.distress_quotes.length >= 1);
		assert.ok(hot.components.help > 0);

		const cold = H.intentHeat(
			{ text: 'Nice sunset photo from my trip', author_title: 'Photographer', createdAt: '2026-11-01T12:00:00Z' },
			H.packOf(),
			H.lexOf(),
			now
		);
		assert.ok(cold.intent_heat_score < hot.intent_heat_score);
	});

	it('queues LinkedIn boolean hunts for the Mac agent', () => {
		const li = H.linkedinQueue(H.canonOf(), H.packOf().hounds);
		assert.ok(li.length >= 8);
		assert.equal(li[0].platform, 'linkedin');
		assert.match(li[0].query, /traffic|SEO|ChatGPT|spam/i);
	});

	it('parses RSS items without throwing', () => {
		const xml =
			'<?xml version="1.0"?><rss><channel><item><title>Core Web Vitals fail after chat widget</title>' +
			'<link>https://example.com/a</link><pubDate>Mon, 01 Dec 2026 12:00:00 GMT</pubDate>' +
			'<description>Bounce rate climbed</description></item></channel></rss>';
		const items = H.parseRssItems(xml, 'https://example.com/feed');
		assert.equal(items.length, 1);
		assert.match(items[0].title, /Core Web Vitals/);
	});

	it('scout-learn registers hound and analyzes a run', () => {
		const Learn = require(path.join(ROOT, 'functions/scout-learn.js'));
		assert.ok(Learn.SCOUTS.includes('hound'));
		const prior = Learn.emptyState('hound');
		const analysis = Learn.analyze(
			'hound',
			{ hits: 40, queued: 7, drafts: 3, hounds: 10, linkedin: 10, topHeat: 82 },
			prior,
			Date.now()
		);
		assert.ok(analysis.lessons.some((l) => /queued/i.test(l)));
		assert.ok(analysis.exceptions.some((e) => e.id === 'human-gate-hound'));
	});

	it('pack and lex files stay in sync for query keys', () => {
		const pack = H.packOf();
		const lex = H.lexOf();
		pack.hounds.forEach((h) => {
			if ((h.platforms || []).includes('linkedin') && (h.platforms || []).length === 1) return;
			assert.ok(Array.isArray(lex.queries[h.id]), 'missing lexicon queries for ' + h.id);
		});
	});
});

describe('hound-scouts files present', () => {
	it('ships workflow and pack assets', () => {
		assert.ok(fs.existsSync(path.join(ROOT, '.github/workflows/hound-scouts.yml')));
		assert.ok(fs.existsSync(path.join(ROOT, 'scripts/hound-scouts/pack.json')));
		assert.ok(fs.existsSync(path.join(ROOT, 'scripts/hound-scouts/canon.json')));
		assert.ok(fs.existsSync(path.join(ROOT, 'scripts/hound-scouts/lexicons.json')));
	});

	it('workflow restores/saves learn JSON and wires Firestore credentials (#4714)', () => {
		const flow = fs.readFileSync(path.join(ROOT, '.github/workflows/hound-scouts.yml'), 'utf8');
		assert.match(flow, /FIREBASE_SERVICE_ACCOUNT/);
		assert.match(flow, /scripts\/scout-learn\/hound\.json/);
		assert.match(flow, /hound\.json/);
	});
});
