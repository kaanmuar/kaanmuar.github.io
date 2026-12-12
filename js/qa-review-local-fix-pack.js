/* Ephemeral Local Fix Pack UI (#5188): copy JSON-LD, llms.txt stub, and Maps UTM website URL from report.localFixPack. */
(function (root) {
	'use strict';

	function jsonLdScript(pack) {
		if (!pack || !pack.jsonLd) return '';
		return (
			'<script type="application/ld+json">\n' +
			JSON.stringify(pack.jsonLd, null, 2) +
			'\n</script>\n'
		);
	}

	function mount(host, report, rc, paid) {
		if (!host || !report || !report.localFixPack) {
			host.innerHTML = '';
			host.hidden = true;
			return;
		}
		host.hidden = false;
		const pack = report.localFixPack;
		const blocks = [
			{ key: 'json', label: rc.t('localFixJson'), text: jsonLdScript(pack) },
			{ key: 'llms', label: rc.t('localFixLlms'), text: pack.llmsTxt || '' },
			{ key: 'url', label: rc.t('localFixUrl'), text: pack.utmWebsiteUrl || '' },
		].filter((row) => row.text);
		const notes = (pack.notes || []).map((line) => '<li>' + escape(line) + '</li>').join('');
		host.innerHTML =
			'<p class="muted" data-note>' +
			escape(rc.t('localFixLead')) +
			'</p>' +
			(notes ? '<ul class="local-fix-notes">' + notes + '</ul>' : '') +
			blocks
				.map(
					(row) =>
						'<div class="local-fix-block"><header><strong>' +
						escape(row.label) +
						'</strong><button type="button" class="local-fix-copy" data-local-fix-copy="' +
						row.key +
						'"' +
						(!paid ? ' disabled' : '') +
						'>' +
						escape(rc.t('localFixCopy')) +
						'</button></header>' +
						'<pre class="code-peek notranslate" translate="no" data-local-fix-body="' +
						row.key +
						'">' +
						escape(row.text) +
						'</pre></div>'
				)
				.join('');
	}

	function escape(text) {
		return String(text || '')
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	async function onCopy(event, rc) {
		const button = event.target.closest('[data-local-fix-copy]');
		if (!button) return;
		const key = button.getAttribute('data-local-fix-copy');
		const pre = button.closest('.local-fix-block') && button.closest('.local-fix-block').querySelector('[data-local-fix-body="' + key + '"]');
		if (!pre) return;
		try {
			await navigator.clipboard.writeText(pre.textContent || '');
			button.textContent = rc.t('localFixCopied');
		} catch (error) {
			button.textContent = rc.t('localFixCopyFailed');
		}
	}

	root.ReviewLocalFixPack = { mount, jsonLdScript, onCopy };
})(typeof self !== 'undefined' ? self : this);