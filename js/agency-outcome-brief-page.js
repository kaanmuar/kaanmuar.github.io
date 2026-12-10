// Agency outcome brief page — copy client summary + export telemetry (#5051).
(function () {
	'use strict';

	const DEFAULT_LABEL = 'Copy client summary';

	function wire() {
		const btn = document.getElementById('agency-brief-copy');
		const ta = document.getElementById('agency-client-summary');
		if (!btn || !ta || btn.dataset.wired) return;
		btn.dataset.wired = '1';
		btn.addEventListener('click', () => {
			const text =
				window.AgencyOutcomeBriefView && AgencyOutcomeBriefView.filteredSummaryText
					? AgencyOutcomeBriefView.filteredSummaryText()
					: ta.dataset.fullSummary || ta.value;
			const done = (ok) => {
				btn.textContent = ok ? 'Copied' : 'Copy failed';
				setTimeout(() => {
					btn.textContent = DEFAULT_LABEL;
				}, 2500);
			};
			const fallback = () => {
				try {
					ta.removeAttribute('readonly');
					ta.focus();
					ta.select();
					const ok = document.execCommand('copy');
					ta.setAttribute('readonly', '');
					done(!!ok);
				} catch (error) {
					done(false);
				}
			};
			if (navigator.clipboard && window.isSecureContext) {
				navigator.clipboard.writeText(text).then(() => done(true)).catch(fallback);
			} else {
				fallback();
			}
			if (window.ProductEvents) ProductEvents.firstValueAction('export');
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_agency_brief', 'URL Review', 'copy_summary');
		});
	}

	window.AgencyOutcomeBriefPage = { wire };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();
})();