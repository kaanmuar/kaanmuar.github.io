// Read-only share snapshot links (#4830): mint, copy, revoke on a finished report.
(function () {
	'use strict';

	const TTL_KEY = 'qa-review-share-ttl';
	const JTI_KEY = 'qa-review-share-jti:';

	function menu() {
		return document.getElementById('share-menu');
	}

	function ensureUi() {
		const host = menu();
		if (!host || host.querySelector('[data-share-snapshot]')) return host;
		const block = document.createElement('div');
		block.className = 'share-snapshot no-print';
		block.setAttribute('data-share-snapshot', '1');
		block.innerHTML =
			'<p class="menu-label">Share snapshot</p>' +
			'<label class="share-snapshot-ttl">Expires ' +
			'<select id="share-snapshot-ttl" aria-label="Share link expiry">' +
			'<option value="7">in 7 days</option>' +
			'<option value="30">in 30 days</option>' +
			'</select></label>' +
			'<button type="button" id="share-snapshot-mint">Copy read-only link</button>' +
			'<button type="button" id="share-snapshot-revoke" hidden>Revoke link</button>' +
			'<p class="muted share-snapshot-note" id="share-snapshot-note" hidden></p>';
		host.insertBefore(block, host.firstChild);
		try {
			const saved = localStorage.getItem(TTL_KEY);
			if (saved === '30' || saved === '7') {
				const sel = block.querySelector('#share-snapshot-ttl');
				if (sel) sel.value = saved;
			}
		} catch (error) {
			/* ignore */
		}
		return host;
	}

	function signedIn() {
		return !!(window.ReviewAuth && ReviewAuth.signedIn && ReviewAuth.signedIn());
	}

	async function sharePost(path, body) {
		const endpoint = window.QAReviewSections && QAReviewSections.endpoint ? QAReviewSections.endpoint() : '';
		const res = await fetch(endpoint + path, {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, body || {})),
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			const error = new Error(data.error || 'The share link did not save.');
			error.status = res.status;
			throw error;
		}
		return data;
	}

	function note(text, bad) {
		const el = document.getElementById('share-snapshot-note');
		if (!el) return;
		if (!text) {
			el.hidden = true;
			el.textContent = '';
			return;
		}
		el.hidden = false;
		el.textContent = text;
		el.classList.toggle('is-error', !!bad);
	}

	function syncRevoke(reportId) {
		const btn = document.getElementById('share-snapshot-revoke');
		if (!btn) return;
		let jti = '';
		try {
			jti = localStorage.getItem(JTI_KEY + reportId) || '';
		} catch (error) {
			/* ignore */
		}
		btn.hidden = !jti;
		btn.dataset.jti = jti;
	}

	function onRender(payload) {
		const host = ensureUi();
		if (!host) return;
		const block = host.querySelector('[data-share-snapshot]');
		if (!block) return;
		const report = payload && payload.report;
		const sample = !!(payload && payload.sample);
		const shared = !!(payload && payload.shared);
		const show = !sample && !shared && report && report.id && signedIn() && !report.preview;
		block.hidden = !show;
		if (show) syncRevoke(report.id);
		else note('');
	}

	function wire() {
		ensureUi();
		const mint = document.getElementById('share-snapshot-mint');
		const revoke = document.getElementById('share-snapshot-revoke');
		const ttl = document.getElementById('share-snapshot-ttl');
		if (mint && !mint.dataset.wired) {
			mint.dataset.wired = '1';
			mint.addEventListener('click', async () => {
				const current = window.__qaReviewCurrent;
				if (!current || !current.report || !current.report.id) return;
				if (ttl && ttl.value) {
					try {
						localStorage.setItem(TTL_KEY, ttl.value);
					} catch (error) {
						/* ignore */
					}
				}
				note('Creating link…', false);
				mint.disabled = true;
				try {
					const data = await sharePost('/account/report/share', {
						id: current.report.id,
						ttlDays: ttl ? Number(ttl.value) : 7,
					});
					const link = data.shareUrl || '';
					if (link) {
						await navigator.clipboard.writeText(link);
						document.getElementById('share-link').textContent = link;
					}
					try {
						if (data.jti) localStorage.setItem(JTI_KEY + current.report.id, data.jti);
					} catch (error) {
						/* ignore */
					}
					syncRevoke(current.report.id);
					note(
						data.expiresAt
							? 'Read-only link copied. It expires ' + data.expiresAt.slice(0, 10) + ' (UTC).'
							: 'Read-only link copied.',
						false
					);
					if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_share_snapshot', 'URL Review', String(data.ttlDays || 7));
				} catch (error) {
					note(error && error.message ? error.message : 'The share link did not save.', true);
				} finally {
					mint.disabled = false;
				}
			});
		}
		if (revoke && !revoke.dataset.wired) {
			revoke.dataset.wired = '1';
			revoke.addEventListener('click', async () => {
				const current = window.__qaReviewCurrent;
				const jti = revoke.dataset.jti || '';
				if (!current || !current.report || !jti) return;
				note('Revoking…', false);
				revoke.disabled = true;
				try {
					await sharePost('/account/report/share/revoke', { jti });
					try {
						localStorage.removeItem(JTI_KEY + current.report.id);
					} catch (error) {
						/* ignore */
					}
					syncRevoke(current.report.id);
					note('The share link was revoked.', false);
				} catch (error) {
					note(error && error.message ? error.message : 'The share link was not revoked.', true);
				} finally {
					revoke.disabled = false;
				}
			});
		}
	}

	const readonlyStyle = document.createElement('style');
	readonlyStyle.textContent =
		'body.share-readonly .topbar, body.share-readonly #intake, body.share-readonly #run-panel, body.share-readonly .gate, body.share-readonly .report-toolbar, body.share-readonly #share-note { display: none !important; }';
	document.head.appendChild(readonlyStyle);

	window.QAReviewShare = { onRender, wire };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();