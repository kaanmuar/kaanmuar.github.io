'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../../functions/url-review-capture-bundle-storage');
const bundle = require('../../functions/url-review-capture-bundle');

test('objectPath namespaces zips under report id', () => {
	const path = storage.objectPath('AbCd12ef', 'a1b2c3d4');
	assert.match(path, /^url-review-capture-bundles\/abcd12ef\/a1b2c3d4\.zip$/);
	assert.equal(storage.cleanReportId(''), 'run');
});

test('captureBundleZipRef shape is stable', () => {
	const ref = storage.captureBundleZipRef({
		bucket: storage.BUCKET,
		path: 'url-review-capture-bundles/run/x.zip',
		bytes: 1200,
		entries: ['bundle.json'],
		url: 'https://example.test/dl',
	});
	assert.deepEqual(ref, {
		v: 1,
		bucket: storage.BUCKET,
		path: 'url-review-capture-bundles/run/x.zip',
		bytes: 1200,
		entries: ['bundle.json'],
		url: 'https://example.test/dl',
	});
});

test('saveCaptureBundleZip writes via injected storage', async () => {
	const saves = [];
	const fakeStorage = {
		bucket(name) {
			return {
				file(path) {
					return {
						async save(buf, meta) {
							saves.push({ name, path, buf, meta });
						},
					};
				},
			};
		},
	};
	const ref = await storage.saveCaptureBundleZip(Buffer.from('PK\x03\x04zip'), {
		storage: fakeStorage,
		reportId: 'a1b2c3d4e5f6',
		token: 'abc123def456',
		entries: ['bundle.json'],
	});
	assert.equal(saves.length, 1);
	assert.equal(saves[0].path, 'url-review-capture-bundles/a1b2c3d4e5f6/abc123def456.zip');
	assert.equal(saves[0].meta.contentType, 'application/zip');
	assert.equal(ref.v, 1);
	assert.ok(ref.url.includes(encodeURIComponent(saves[0].path)));
});

test('attachCaptureBundleZipToResult uploads when base64 exceeds budget', async () => {
	const raw = bundle.bundleFromBrowserStart({
		start: { url: 'https://acme.test/', html: '<html></html>', finalPath: '/' },
		storage: bundle.emptyBundle().storage,
	});
	const fatB64 = 'a'.repeat(bundle.CAPTURE_ZIP_BASE64_MAX + 1);
	const result = {};
	await bundle.attachCaptureBundleZipToResult(result, raw, {
		packCaptureBundleZip: () => ({
			bytes: 900000,
			base64: fatB64,
			entries: ['bundle.json'],
			buffer: Buffer.from('zip-bytes'),
		}),
		saveCaptureBundleZip: async (buf, opts) =>
			storage.captureBundleZipRef({
				bucket: storage.BUCKET,
				path: 'url-review-capture-bundles/run/mock.zip',
				bytes: buf.length,
				entries: opts.entries,
				url: 'https://example.test/bundle.zip',
			}),
	});
	assert.ok(result.captureBundleZipRef);
	assert.equal(result.captureBundleZipRef.url, 'https://example.test/bundle.zip');
	assert.equal(result.captureBundleZip.base64, undefined);
	assert.equal(result.captureBundleZipSkipped, undefined);
});

test('attachCaptureBundleZipToResult keeps inline zip under budget', async () => {
	const raw = bundle.bundleFromBrowserStart({
		start: { url: 'https://acme.test/', html: '<html></html>', finalPath: '/' },
		storage: bundle.emptyBundle().storage,
	});
	const result = {};
	await bundle.attachCaptureBundleZipToResult(result, raw, {
		saveCaptureBundleZip: async () => {
			throw new Error('should not upload');
		},
	});
	assert.ok(result.captureBundleZip.base64);
	assert.equal(result.captureBundleZipRef, undefined);
});