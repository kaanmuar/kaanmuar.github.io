'use strict';
// Portable storageState vault for the Mac engagement agent (#4523).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Vault = require('../../scripts/engagement-browser/session-vault');

test('writes and offline-validates auth cookies without launching Chrome (#4523)', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qalab-vault-'));
	const expires = Math.floor(Date.now() / 1000) + 86400;
	Vault.write(root, 'linkedin', {
		savedAt: new Date().toISOString(),
		network: 'linkedin',
		cookies: [
			{
				name: 'li_at',
				value: 'tok',
				domain: '.linkedin.com',
				path: '/',
				expires,
				httpOnly: true,
				secure: true,
				sameSite: 'None',
			},
		],
		origins: [],
	});
	Vault.write(root, 'x', {
		savedAt: new Date().toISOString(),
		network: 'x',
		cookies: [
			{
				name: 'auth_token',
				value: 'tok',
				domain: '.x.com',
				path: '/',
				expires: expires - 90000,
				httpOnly: true,
				secure: true,
				sameSite: 'None',
			},
		],
		origins: [],
	});
	assert.equal(Vault.status(root, 'linkedin').valid, true);
	assert.equal(Vault.status(root, 'x').valid, false);
	assert.equal(Vault.status(root, 'x').reason, 'expired');
	assert.equal(Vault.status(root, 'reddit').reason, 'no_file');
	const list = Vault.cookiesFor(root, 'linkedin');
	assert.equal(list.length, 1);
	assert.equal(list[0].name, 'li_at');
	assert.equal(list[0].path, '/');
	fs.rmSync(root, { recursive: true, force: true });
});

test('filters storageState slices by network hosts (#4523)', () => {
	const slice = Vault.filterState(
		{
			cookies: [
				{ name: 'li_at', value: '1', domain: '.linkedin.com' },
				{ name: 'auth_token', value: '2', domain: '.x.com' },
			],
			origins: [{ origin: 'https://www.linkedin.com', localStorage: [] }],
		},
		'linkedin'
	);
	assert.equal(slice.cookies.length, 1);
	assert.equal(slice.origins.length, 1);
});
