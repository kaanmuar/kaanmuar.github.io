/**
 * PulsoLoto W7 — minimal offline shell (index + core CSS/JS).
 */
'use strict';

const CACHE = 'pl-shell-v2';
const SHELL = [
	'/index.html',
	'/css/app.css',
	'/css/motions.css',
	'/css/tokens.css',
	'/js/pulse-engine.js',
	'/js/age-gate.js',
	'/js/auth.js',
	'/js/firebase-adapter.js',
	'/js/sync.js',
	'/js/geo.js',
	'/js/plans.js',
	'/js/payments.js',
	'/js/alerts.js',
	'/js/incidence.js',
	'/js/hub.js',
	'/js/ocr-stub.js',
	'/js/match-stub.js',
	'/js/app.js',
	'/js/sentry-stub.js',
	'/manifest.webmanifest',
];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(SHELL.map((p) => new URL(p, self.location).href)))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;
	const url = new URL(event.request.url);
	if (url.origin !== self.location.origin) return;
	const path = url.pathname;
	const isShell = SHELL.some((entry) => path === entry || path.endsWith(entry.replace(/^\//, '')));
	if (!isShell) return;
	event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
