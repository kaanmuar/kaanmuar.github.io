const test = require('node:test');
const assert = require('node:assert/strict');

const nearby = require('../../functions/url-review-nearby');

function jsonFetch(handler) {
	return async (url, init) => {
		const out = await handler(url, init);
		return {
			ok: out.status >= 200 && out.status < 300,
			status: out.status,
			json: async () => out.body,
		};
	};
}

test('nearbyRivals returns up to three hosts and skips the owner (#5190)', async () => {
	const calls = [];
	const fetch = jsonFetch(async (url, init) => {
		calls.push({ url, init });
		if (url.includes('/places/ChIJown')) {
			return { status: 200, body: { location: { latitude: 4.65, longitude: -74.05 }, primaryType: 'restaurant' } };
		}
		if (url.endsWith(':searchNearby')) {
			return {
				status: 200,
				body: {
					places: [
						{ id: 'ChIJown', websiteUri: 'https://www.own.example/' },
						{ id: 'ChIJa', websiteUri: 'https://rival-a.com/menu' },
						{ id: 'ChIJb', websiteUri: 'https://www.rival-b.co' },
						{ id: 'ChIJc', websiteUri: 'https://facebook.com/page' },
						{ id: 'ChIJd', websiteUri: 'https://rival-c.net' },
						{ id: 'ChIJe', websiteUri: 'https://rival-d.org' },
					],
				},
			};
		}
		return { status: 404, body: {} };
	});
	const rows = await nearby.nearbyRivals({
		placeId: 'ChIJown',
		key: 'k-test',
		ownHost: 'own.example',
		fetch,
	});
	assert.equal(rows.length, 3);
	assert.deepEqual(
		rows.map((r) => r.host),
		['rival-a.com', 'rival-b.co', 'rival-c.net']
	);
	assert.equal(calls.length, 2);
	assert.match(calls[1].init.headers['X-Goog-FieldMask'], /^places\.id/);
});

test('resolvePlaceWebsite and autocomplete use minimal field masks', async () => {
	const seen = [];
	const fetch = jsonFetch(async (url, init) => {
		seen.push({ url, mask: init.headers['X-Goog-FieldMask'] });
		if (url.includes('/places/ChIJx')) return { status: 200, body: { id: 'ChIJx', websiteUri: 'https://cafe.example/' } };
		if (url.endsWith(':autocomplete'))
			return {
				status: 200,
				body: {
					suggestions: [
						{ placePrediction: { placeId: 'places/ChIJx', text: { text: 'Cafe Example, Main St' } } },
					],
				},
			};
		return { status: 500, body: {} };
	});
	const auto = await nearby.autocomplete({ input: 'cafe ex', sessionToken: 'sess-1', key: 'k', fetch });
	assert.equal(auto.suggestions[0].placeId, 'ChIJx');
	assert.equal(auto.suggestions[0].label, 'Cafe Example, Main St');
	const site = await nearby.resolvePlaceWebsite('ChIJx', 'k', fetch);
	assert.equal(site.url, 'https://cafe.example/');
	assert.ok(seen.every((row) => !String(row.mask || '').includes('rating')));
	assert.equal(seen.length, 2);
});

test('nearbyRivals returns [] without a key', async () => {
	assert.deepEqual(await nearby.nearbyRivals({ placeId: 'x', key: '', ownHost: 'a.com' }), []);
});

test('isRunPlacePingPath matches singular /place only (#5203)', () => {
	assert.equal(nearby.isRunPlacePingPath('/place'), true);
	assert.equal(nearby.isRunPlacePingPath('/review/places/autocomplete'), false);
	assert.equal(nearby.isRunPlacePingPath('/review/places/resolve'), false);
	assert.equal(nearby.isRunPlacePingPath('/review/places'), false);
});