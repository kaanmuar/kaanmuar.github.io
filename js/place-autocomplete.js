/*
 * Homepage Place Autocomplete (New) → resolve website → soft preview (#5190).
 * Suggestions are ephemeral in the DOM; the server returns only placeId labels until resolve, then a public URL.
 */
(function () {
	'use strict';

	const DEBOUNCE_MS = 220;
	const MIN_CHARS = 2;

	function endpoint() {
		if (window.QAReviewRun && QAReviewRun.endpoint) return QAReviewRun.endpoint();
		return '';
	}

	function hexSession() {
		if (window.crypto && crypto.getRandomValues) {
			const buf = new Uint8Array(16);
			crypto.getRandomValues(buf);
			return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
		}
		return String(Date.now()) + Math.random().toString(16).slice(2);
	}

	function proof() {
		const hp = document.getElementById('hp-note');
		return Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, {
			company: hp ? hp.value : '',
			lang: document.documentElement.lang || 'en',
		});
	}

	function attach(inputId, listId) {
		const input = document.getElementById(inputId);
		const list = document.getElementById(listId);
		if (!input || !list) return;
		let session = '';
		let timer = 0;
		let pick = '';
		let placeId = '';
		let active = -1;

		function hide() {
			list.hidden = true;
			list.innerHTML = '';
			active = -1;
		}

		function show(items) {
			if (!items.length) {
				hide();
				return;
			}
			list.innerHTML = items
				.map(
					(row, i) =>
						'<li role="option" data-place-id="' +
						esc(row.placeId) +
						'" data-label="' +
						esc(row.label) +
						'"' +
						(i === active ? ' aria-selected="true"' : '') +
						'>' +
						esc(row.label) +
						'</li>'
				)
				.join('');
			list.hidden = false;
			list.setAttribute('aria-label', 'Suggested businesses');
		}

		function esc(text) {
			return String(text || '')
				.replace(/&/g, '&amp;')
				.replace(/</g, '&lt;')
				.replace(/"/g, '&quot;');
		}

		async function query(text) {
			const base = endpoint();
			if (!base || text.length < MIN_CHARS) {
				hide();
				return;
			}
			if (!session) session = hexSession();
			const res = await fetch(base + '/review/places/autocomplete', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(Object.assign(proof(), { input: text, sessionToken: session })),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				hide();
				return;
			}
			show(body.suggestions || []);
		}

		async function resolveSelection(id, label) {
			const base = endpoint();
			if (!base || !id) return null;
			const res = await fetch(base + '/review/places/resolve', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(Object.assign(proof(), { placeId: id, sessionToken: session })),
			});
			const body = await res.json().catch(() => ({}));
			session = '';
			if (!res.ok) throw new Error(body.error || 'Could not read that business website.');
			try {
				const url = new URL(body.url);
				input.value = url.host + url.pathname.replace(/\/$/, '') + (url.search || '');
			} catch (error) {
				input.value = body.host || '';
			}
			pick = label || '';
			placeId = body.placeId || id;
			input.dataset.mapsPlaceId = placeId;
			hide();
			input.dispatchEvent(new Event('input', { bubbles: true }));
			return body;
		}

		input.addEventListener('input', () => {
			delete input.dataset.mapsPlaceId;
			placeId = '';
			pick = '';
			const text = input.value.trim();
			clearTimeout(timer);
			if (text.length < MIN_CHARS) {
				hide();
				return;
			}
			timer = setTimeout(() => query(text), DEBOUNCE_MS);
		});

		input.addEventListener('keydown', (event) => {
			const items = list.querySelectorAll('li');
			if (list.hidden || !items.length) return;
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				active = Math.min(active + 1, items.length - 1);
				show(
					Array.from(items).map((node) => ({
						placeId: node.getAttribute('data-place-id'),
						label: node.getAttribute('data-label'),
					}))
				);
			} else if (event.key === 'ArrowUp') {
				event.preventDefault();
				active = Math.max(active - 1, 0);
				show(
					Array.from(items).map((node) => ({
						placeId: node.getAttribute('data-place-id'),
						label: node.getAttribute('data-label'),
					}))
				);
			} else if (event.key === 'Enter' && active >= 0) {
				event.preventDefault();
				const node = items[active];
				resolveSelection(node.getAttribute('data-place-id'), node.getAttribute('data-label')).catch(() => {});
			} else if (event.key === 'Escape') hide();
		});

		list.addEventListener('mousedown', (event) => {
			const node = event.target.closest('li');
			if (!node) return;
			event.preventDefault();
			resolveSelection(node.getAttribute('data-place-id'), node.getAttribute('data-label')).catch(() => {});
		});

		document.addEventListener('click', (event) => {
			if (!list.contains(event.target) && event.target !== input) hide();
		});

		input.addEventListener('blur', () => setTimeout(hide, 180));
	}

	window.PlaceAutocomplete = { attach, mapsPlaceIdOf: (input) => (input && input.dataset.mapsPlaceId) || '' };
	attach('stage-url', 'stage-place-suggest');
	attach('url', 'url-place-suggest');
})();