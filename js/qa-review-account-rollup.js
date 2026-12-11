/* Account page: Team/Pro portfolio rollup (#4853). POST /account/agency/rollup — watched hosts or recent paid reports. */
(function () {
	const csvBtn = document.getElementById('agency-rollup-csv');
	const pdfBtn = document.getElementById('agency-rollup-pdf');
	const scopeEl = document.getElementById('agency-rollup-scope');
	const msgEl = document.getElementById('agency-rollup-msg');
	const block = document.getElementById('agency-rollup-block');
	if (!csvBtn || !pdfBtn || !window.account) return;

	function say(text, bad) {
		if (!msgEl) return;
		msgEl.textContent = text || '';
		msgEl.classList.toggle('bad', !!bad);
	}

	function triggerDownload(blob, filename) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = filename || 'download';
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}

	function rollupBody(format) {
		const body = { format };
		if (scopeEl && scopeEl.value === 'recent') body.scope = 'recent';
		return body;
	}

	async function readError(response, fallback) {
		try {
			const data = await response.json();
			return data.error || fallback;
		} catch (error) {
			return fallback;
		}
	}

	async function download(format) {
		const busy = format === 'pdf' ? 'Building the portfolio PDF…' : 'Building the portfolio CSV…';
		say(busy, false);
		csvBtn.disabled = true;
		pdfBtn.disabled = true;
		try {
			const response = await window.account('/account/agency/rollup', rollupBody(format));
			if (window.signedOut && window.signedOut(response)) return;
			if (!response.ok) {
				say(await readError(response, 'The portfolio summary did not download. Try again in a moment.'), true);
				return;
			}
			const data = await response.json();
			if (format === 'csv') {
				const csv = data.csv || '';
				const name = data.csvFilename || 'qa-lab-multi-site-summary.csv';
				triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), name);
			} else if (data.pdf) {
				const bytes = Uint8Array.from(atob(data.pdf), (ch) => ch.charCodeAt(0));
				triggerDownload(new Blob([bytes], { type: 'application/pdf' }), data.filename || 'qa-lab-multi-site-summary.pdf');
			} else {
				say(data.error || 'The PDF is not ready. Download the CSV or try again in a moment.', true);
				return;
			}
			const sites = typeof data.sites === 'number' ? data.sites : null;
			say(sites != null ? 'Downloaded: ' + sites + ' site' + (sites === 1 ? '' : 's') + '.' : 'Downloaded.', false);
			if (window.SiteAnalytics) {
				SiteAnalytics.trackEvent('qa_review_account_rollup', 'URL Review', format);
			}
		} catch (error) {
			say('The portfolio summary did not download. Try again in a moment.', true);
		} finally {
			csvBtn.disabled = false;
			pdfBtn.disabled = false;
		}
	}

	function paint(data) {
		const on = !!(data && data.agency);
		if (block) block.hidden = !on;
		if (!on) say('', false);
	}

	csvBtn.addEventListener('click', () => download('csv'));
	pdfBtn.addEventListener('click', () => download('pdf'));

	window.QAReviewAccountRollup = { paint };
	if (window.__agencyRollupLast) paint(window.__agencyRollupLast);
})();