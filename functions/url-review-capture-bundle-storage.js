'use strict';

/** Object storage for oversized capture_bundle.zip (#5014, parent #4991). Same bucket/token pattern as comparison PDFs. */
const crypto = require('crypto');

const BUCKET = 'carlosm-interactive-cv.firebasestorage.app';
const PREFIX = 'url-review-capture-bundles/';

function cleanReportId(value) {
	const id = String(value || '')
		.replace(/[^a-f0-9]/gi, '')
		.slice(0, 32)
		.toLowerCase();
	return id || 'run';
}

function objectPath(reportId, token) {
	const id = cleanReportId(reportId);
	const tok = String(token || crypto.randomUUID())
		.replace(/[^a-f0-9-]/gi, '')
		.slice(0, 64);
	return PREFIX + id + '/' + tok + '.zip';
}

function downloadUrl(bucket, path, token) {
	return (
		'https://firebasestorage.googleapis.com/v0/b/' +
		bucket +
		'/o/' +
		encodeURIComponent(path) +
		'?alt=media&token=' +
		token
	);
}

/** Stable ref shape stored on browser results when inline base64 would exceed budget. */
function captureBundleZipRef({ bucket, path, bytes, entries, url }) {
	const n = Number(bytes);
	return {
		v: 1,
		bucket: String(bucket || BUCKET),
		path: String(path || ''),
		bytes: Number.isFinite(n) && n >= 0 ? n : 0,
		entries: Array.isArray(entries) ? entries.slice(0, 32) : [],
		url: String(url || ''),
	};
}

async function saveCaptureBundleZip(buffer, options) {
	const opts = options || {};
	if (!buffer || !buffer.length) throw new Error('empty zip');
	const token = opts.token || crypto.randomUUID();
	const path = opts.path || objectPath(opts.reportId, token);
	const bucket = opts.bucket || BUCKET;
	const storage = opts.storage;
	if (!storage || typeof storage.bucket !== 'function') return null;
	const file = storage.bucket(bucket).file(path);
	await file.save(buffer, {
		resumable: false,
		contentType: 'application/zip',
		metadata: {
			cacheControl: 'private, max-age=86400',
			metadata: { firebaseStorageDownloadTokens: token },
		},
	});
	return captureBundleZipRef({
		bucket,
		path,
		bytes: buffer.length,
		entries: opts.entries,
		url: downloadUrl(bucket, path, token),
	});
}

function storageFromFirebase() {
	try {
		return require('firebase-admin/storage').getStorage();
	} catch (error) {
		return null;
	}
}

module.exports = {
	BUCKET,
	PREFIX,
	cleanReportId,
	objectPath,
	downloadUrl,
	captureBundleZipRef,
	saveCaptureBundleZip,
	storageFromFirebase,
};