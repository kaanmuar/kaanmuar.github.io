// Agency outcome brief — one-click HTML export + read-only share link (#5015).
(function () {
	'use strict';

	const BRIEF_PAGE = 'agency-outcome-brief.html';

	function endpoint() {
		return window.QAReviewSections && QAReviewSections.endpoint ? QAReviewSections.endpoint() : '';
	}

	function ensureButton() {
		const menu = document.getElementById('export-menu');
		if (!menu || menu.querySelector('[data-agency-brief]')) return;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.id = 'agency-outcome-brief';
		btn.setAttribute('data-agency-brief', '1');
		btn.textContent = 'Agency outcome brief';
		const anchor = document.getElementById('print-report');
		if (anchor && anchor.parentNode === menu) menu.insertBefore(btn, anchor);
		else menu.appendChild(btn);
	}

	function download(name, text) {
		const blob = new Blob([text], { type: 'text/html;charset=utf-8' });
		const href = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = href;
		link.download = name;
		link.click();
		URL.revokeObjectURL(href);
	}

	function signedIn() {
		return !!(window.ReviewAuth && ReviewAuth.signedIn && ReviewAuth.signedIn());
	}

	async function post(path, body) {
		const res = await fetch(endpoint() + path, {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, body || {})),
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			const error = new Error(data.error || 'The outcome brief did not save.');
			error.status = res.status;
			throw error;
		}
		return data;
	}

	function wire() {
		ensureButton();
		const btn = document.getElementById('agency-outcome-brief');
		if (!btn || btn.dataset.wired) return;
		btn.dataset.wired = '1';
		btn.addEventListener('click', async () => {
			const current = window.__qaReviewCurrent;
			if (!current || !current.report || !current.report.id) return;
			if (!signedIn()) {
				if (window.setStatus) setStatus('Sign in to export the agency outcome brief.', true);
				return;
			}
			btn.disabled = true;
			try {
				const data = await post('/account/report/agency-brief', {
					id: current.report.id,
					mintShare: true,
					briefPage: location.origin + '/' + BRIEF_PAGE,
				});
				if (data.html) download(data.filename || 'agency-outcome-brief.html', data.html);
				if (data.shareUrl) {
					try {
						await navigator.clipboard.writeText(data.shareUrl);
					} catch (error) {
						/* download still succeeded */
					}
					const share = document.getElementById('share-link');
					if (share) share.textContent = data.shareUrl;
				}
				if (window.ProductEvents) ProductEvents.firstValueAction('export');
				if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_agency_brief', 'URL Review', 'export');
				if (window.setStatus) {
					setStatus(
						data.shareUrl
							? 'Brief downloaded. Read-only client link copied to the clipboard.'
							: 'Brief downloaded.',
						false
					);
				}
			} catch (error) {
				if (window.setStatus) setStatus(error && error.message ? error.message : 'The outcome brief failed.', true);
			} finally {
				btn.disabled = false;
			}
		});
	}

	function onRender(payload) {
		const btn = document.getElementById('agency-outcome-brief');
		if (!btn) return;
		const report = payload && payload.report;
		const show =
			!payload.sample &&
			!payload.shared &&
			report &&
			report.id &&
			signedIn() &&
			!report.preview &&
			(payload.paid === true || payload.paid);
		btn.hidden = !show;
	}

	window.QAReviewAgencyBrief = { wire, onRender };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();