/* Bulk URL reviews on the review page (#3737): mode accordion, paste/file, lead highlight, batch panel. */
(function () {
	'use strict';

	const BATCH_MAX_FREE = 6;
	const BATCH_MAX_PILOT = 15;
	const BATCH_MAX = BATCH_MAX_FREE;
	let accountBatchMax = BATCH_MAX_FREE;
	let accountAgency = false;
	const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i;
	const BATCH_KEY = 'qa-review-batch';

	function batchMax() {
		return accountBatchMax > 0 ? accountBatchMax : BATCH_MAX_FREE;
	}

	function bc() {
		return (
			window.QAReviewBatchCopy || {
				t: (k) => k,
				paint: () => {},
				max: batchMax(),
			}
		);
	}

	function setLimits(next) {
		const row = next || {};
		if (row.batchMax > 0) accountBatchMax = Math.floor(row.batchMax);
		if (row.agency != null) accountAgency = !!row.agency;
		if (window.QAReviewBatchCopy && QAReviewBatchCopy.setMax) QAReviewBatchCopy.setMax(batchMax());
	}

	function esc(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	function hostKey(value) {
		const raw = String(value || '')
			.trim()
			.replace(/^\s*https?:\/\//i, '')
			.replace(/^\/+/, '');
		return raw
			.toLowerCase()
			.split(/[/?#:]/)[0]
			.replace(/\.$/, '')
			.replace(/^www\./, '');
	}

	function lineUrl(raw) {
		let text = String(raw == null ? '' : raw)
			.replace(/^\uFEFF/, '')
			.trim();
		if (!text || text.charAt(0) === '#') return '';
		if (text.indexOf(',') !== -1 || text.indexOf(';') !== -1) {
			const sep =
				text.indexOf(';') !== -1 && (text.indexOf(',') === -1 || text.indexOf(';') < text.indexOf(',')) ? ';' : ',';
			text = text
				.split(sep)[0]
				.replace(/^["']|["']$/g, '')
				.trim();
		}
		if (!text || /^url$/i.test(text)) return '';
		return text;
	}

	function publicHttps(raw) {
		const input = String(raw || '').trim();
		const withScheme = input.indexOf('://') === -1 ? 'https://' + input : input;
		const parsed = new URL(withScheme);
		if (parsed.protocol !== 'https:') throw new Error('https');
		if (parsed.username || parsed.password) throw new Error('auth');
		if (parsed.port && parsed.port !== '443') throw new Error('port');
		const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
		if (!host || host === 'localhost' || /\.localhost$|\.local$|\.internal$/.test(host)) throw new Error('private');
		if (!HOST_RE.test(host) && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) throw new Error('host');
		parsed.hash = '';
		return parsed;
	}

	function normalizeLine(raw) {
		const text = lineUrl(raw);
		if (!text) return { empty: true };
		if (/\s/.test(text)) return { error: 'space', raw: text };
		try {
			const parsed = publicHttps(text);
			return { url: parsed.toString(), host: parsed.hostname, key: hostKey(parsed.hostname) };
		} catch (error) {
			return { error: 'invalid', raw: text };
		}
	}

	function parseList(text, options) {
		const opts = options || {};
		const max = Number(opts.max) > 0 ? Math.floor(Number(opts.max)) : batchMax();
		const lines = String(text == null ? '' : text).split(/\r\n|\n|\r/);
		const fromFile = [];
		const problems = [];
		lines.forEach((line, index) => {
			const row = normalizeLine(line);
			if (row.empty) return;
			if (row.error) {
				problems.push({ line: index + 1, code: row.error, raw: row.raw, host: row.host || '' });
				return;
			}
			fromFile.push(row);
		});
		const leadRaw = opts.leadUrl ? normalizeLine(opts.leadUrl) : null;
		if (opts.leadUrl && leadRaw && leadRaw.error) {
			problems.push({ line: 0, code: leadRaw.error, raw: leadRaw.raw, lead: true });
		}
		const ordered = [];
		if (leadRaw && leadRaw.url) ordered.push(Object.assign({}, leadRaw, { lead: true }));
		fromFile.forEach((row) => ordered.push(row));
		const seen = new Set();
		const urls = [];
		ordered.forEach((row, index) => {
			if (seen.has(row.key)) {
				problems.push({ line: index + 1, code: 'duplicate', raw: row.url, host: row.host });
				return;
			}
			seen.add(row.key);
			urls.push({ url: row.url, host: row.host, key: row.key, lead: index === 0 });
		});
		if (problems.length) return { error: true, code: 'listInvalid', problems, max };
		if (urls.length < 2) return { error: true, code: 'needTwo', max };
		if (urls.length > max) return { error: true, code: 'tooMany', max, count: urls.length };
		return { urls, max };
	}

	function problemText(row) {
		if (row.code === 'space') return bc().t('space', { n: row.line, url: row.raw });
		if (row.code === 'duplicate') return bc().t('duplicate', { n: row.line, host: row.host || row.raw });
		if (row.code === 'invalid') return bc().t('invalid', { n: row.line || '', url: row.raw });
		return bc().t('fixList');
	}

	function mode() {
		const many = document.getElementById('url-mode-many');
		return many && !many.hidden ? 'many' : 'one';
	}

	function setMode(next) {
		const one = document.getElementById('url-mode-one');
		const many = document.getElementById('url-mode-many');
		const url = document.getElementById('url');
		if (!one || !many) return;
		const bulk = next === 'many';
		one.hidden = bulk;
		many.hidden = !bulk;
		document.querySelectorAll('[data-url-mode]').forEach((btn) => {
			const on = btn.getAttribute('data-url-mode') === (bulk ? 'many' : 'one');
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			btn.classList.toggle('is-on', on);
		});
		if (url) {
			if (bulk) url.removeAttribute('required');
			else url.setAttribute('required', '');
		}
		refreshPreview();
		document.dispatchEvent(new CustomEvent('qa-review-mode', { detail: { mode: bulk ? 'many' : 'one' } }));
	}

	function leadUrl() {
		const box = document.getElementById('batch-lead-report');
		if (!box || !box.checked) return '';
		const report = window.QAReviewBatch && window.QAReviewBatch.currentReport && window.QAReviewBatch.currentReport();
		if (!report || !report.host) return '';
		return report.finalUrl || 'https://' + report.host + '/';
	}

	function refreshPreview() {
		const error = document.getElementById('batch-error');
		const list = document.getElementById('batch-preview');
		const leadNote = document.getElementById('batch-lead-note');
		const leadBox = document.getElementById('batch-lead-report');
		if (!error || !list) return;
		const report = window.QAReviewBatch && window.QAReviewBatch.currentReport && window.QAReviewBatch.currentReport();
		if (leadBox) {
			leadBox.disabled = !report || !report.host;
			if (leadNote) leadNote.textContent = leadBox.disabled ? bc().t('leadReportOff') : '';
		}
		if (mode() !== 'many') {
			error.textContent = '';
			list.innerHTML = '';
			return;
		}
		const text = (document.getElementById('batch-text') || {}).value || '';
		const parsed = parseList(text, { leadUrl: leadUrl() });
		if (parsed.error) {
			error.textContent =
				(parsed.problems || []).map(problemText).join(' ') || bc().t(parsed.code || 'fixList', { max: batchMax() });
			list.innerHTML = '';
			return;
		}
		error.textContent = '';
		list.innerHTML = parsed.urls
			.map(
				(row) =>
					'<li class="' +
					(row.lead ? 'is-lead' : '') +
					'"><span class="batch-host" translate="no">' +
					esc(row.host) +
					'</span>' +
					(row.lead ? '<span class="batch-lead-tag">' + esc(bc().t('leadBadge')) + '</span>' : '') +
					'<span class="batch-url" translate="no">' +
					esc(row.url) +
					'</span><p class="url-hint batch-check" aria-live="polite"></p></li>'
			)
			.join('');
		checkRows(parsed.urls, list);
	}

	// The same address check as the one-URL box (js/url-suggest.js), on every row, with its "Did you mean" fix.
	function checkRows(urls, list) {
		const suggest = window.UrlSuggest;
		if (!suggest) return;
		const hints = list.querySelectorAll('.batch-check');
		urls.forEach((row, index) => {
			const hint = hints[index];
			suggest.verdict(row.host).then((found) => {
				if (!hint || !hint.isConnected) return;
				suggest.paint(hint, found, row.lead && leadUrl() ? null : (fix) => swapHost(row.key, row.host, fix));
			});
		});
	}

	function swapHost(key, host, fix) {
		const text = document.getElementById('batch-text');
		if (!text) return;
		const lines = text.value.split(/\r\n|\n|\r/);
		const at = lines.findIndex((line) => normalizeLine(line).key === key);
		if (at === -1) return;
		const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		lines[at] = lines[at].replace(new RegExp(escaped, 'i'), fix);
		text.value = lines.join('\n');
		text.dispatchEvent(new Event('input', { bubbles: true }));
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_url_suggest', 'URL Review', 'bulk-row-did-you-mean');
	}

	function paintPanel(batch) {
		const panel = document.getElementById('batch-panel');
		if (!panel || !batch) return;
		panel.hidden = false;
		const rows = batch.rows || [];
		const total = rows.length || batch.total || 0;
		const ready = rows.filter((row) => row.state === 'done').length;
		const failed = rows.filter((row) => row.state === 'failed' || row.state === 'stopped').length;
		const title = document.getElementById('batch-panel-title');
		if (title) title.textContent = bc().t('panelTitle');
		const progress = document.getElementById('batch-panel-progress');
		if (progress) progress.textContent = bc().t('progressCount', { done: ready, total });
		const status = document.getElementById('batch-panel-status');
		if (status) {
			const count = bc().t('progressCount', { done: ready, total });
			if (batch.status === 'running') {
				const current = rows.find((row) => row.state === 'running') || rows.find((row) => row.state === 'waiting');
				const n = rows.filter(
					(row) => row.state === 'done' || row.state === 'failed' || row.state === 'stopped' || row.state === 'running'
				).length;
				status.textContent =
					count +
					' · ' +
					bc().t('running', {
						n: Math.max(1, n),
						total,
						host: (current && current.host) || '',
					});
			} else if (batch.status === 'stopped')
				status.textContent = count + ' · ' + bc().t('stopped', { ready }) + ' ' + bc().t('mailed');
			else if (failed) status.textContent = count + ' · ' + bc().t('done', { ready, failed }) + ' ' + bc().t('mailed');
			else status.textContent = count + ' · ' + bc().t('doneAll', { n: ready }) + ' ' + bc().t('mailed');
		}
		const ol = document.getElementById('batch-panel-rows');
		if (ol) {
			ol.innerHTML = rows
				.map((row, index) => {
					const link = row.reviewId
						? '<a class="batch-open" href="?report=' +
							encodeURIComponent(row.reviewId) +
							'">' +
							esc(bc().t('openReport')) +
							'</a>'
						: '';
					const score = typeof row.overall === 'number' ? '<span class="batch-score">' + row.overall + '</span>' : '';
					return (
						'<li data-state="' +
						esc(row.state) +
						'" class="' +
						(row.lead ? 'is-lead' : '') +
						'">' +
						'<span class="batch-row-n">' +
						esc(bc().t('rowIndex', { n: index + 1, total })) +
						'</span>' +
						'<span class="batch-host" translate="no">' +
						esc(row.host) +
						'</span>' +
						(row.lead ? '<span class="batch-lead-tag">' + esc(bc().t('leadBadge')) + '</span>' : '') +
						'<span class="batch-state">' +
						esc(bc().t('rowState.' + row.state) || row.state) +
						'</span>' +
						score +
						link +
						'</li>'
					);
				})
				.join('');
		}
		const compareBtn = document.getElementById('batch-save-compare');
		if (compareBtn) {
			compareBtn.hidden = !(batch.canCompare || (batch.doneIds && batch.doneIds.length >= 2));
			compareBtn.disabled = compareBtn.hidden;
		}
		const rollupBtn = document.getElementById('batch-agency-rollup');
		const doneIds = batch.doneIds || rows.filter((row) => row.state === 'done' && row.reviewId).map((row) => row.reviewId);
		const finished = batch.status === 'done' || batch.status === 'stopped';
		if (rollupBtn) {
			rollupBtn.hidden = !(accountAgency && finished && doneIds.length >= 1);
			rollupBtn.disabled = rollupBtn.hidden;
		}
		const rollupHint = document.getElementById('batch-agency-rollup-hint');
		if (rollupHint) rollupHint.hidden = !rollupBtn || rollupBtn.hidden;
		const stopBtn = document.getElementById('batch-stop');
		if (stopBtn) stopBtn.hidden = batch.status !== 'running';
	}

	// Shown the moment Start is pressed, before the server has saved the batch (#3932): one row per address, all waiting.
	function paintStarting(urls) {
		const rows = (urls || []).map((row, index) => ({
			index,
			url: row.url,
			host: row.host,
			lead: !!row.lead,
			state: 'waiting',
		}));
		paintPanel({ status: 'running', rows });
		const status = document.getElementById('batch-panel-status');
		if (status) status.textContent = bc().t('starting');
		const stopBtn = document.getElementById('batch-stop');
		if (stopBtn) stopBtn.hidden = true;
	}

	function remember(batch) {
		try {
			if (batch && batch.id) sessionStorage.setItem(BATCH_KEY, JSON.stringify({ id: batch.id }));
			else sessionStorage.removeItem(BATCH_KEY);
		} catch (error) {
			/* ignore */
		}
	}

	function rememberedId() {
		try {
			const raw = sessionStorage.getItem(BATCH_KEY);
			const parsed = raw ? JSON.parse(raw) : null;
			return parsed && parsed.id ? String(parsed.id) : '';
		} catch (error) {
			return '';
		}
	}

	// The list comes from the text box or from a file, never both (#3999): typing locks the file picker,
	// and a loaded file locks the text box until the file is removed.
	let fileName = '';

	function lock(el, on) {
		if (!el) return;
		if (on) {
			el.dataset.locked = '1';
			el.disabled = true;
		} else if (el.dataset.locked) {
			delete el.dataset.locked;
			el.disabled = false;
		}
		el.setAttribute('aria-disabled', on ? 'true' : 'false');
	}

	function syncSource() {
		const text = document.getElementById('batch-text');
		const file = document.getElementById('batch-file');
		const clear = document.getElementById('batch-file-clear');
		const note = document.getElementById('batch-source-note');
		if (!text || !file) return;
		const typed = !fileName && text.value.trim() !== '';
		lock(file, typed);
		lock(text, !!fileName);
		if (clear) clear.hidden = !fileName;
		if (note) note.textContent = fileName ? bc().t('fileLocksText', { name: fileName }) : typed ? bc().t('textLocksFile') : '';
	}

	function removeFile() {
		const text = document.getElementById('batch-text');
		const file = document.getElementById('batch-file');
		fileName = '';
		if (file) file.value = '';
		if (text) {
			text.value = '';
			syncSource();
			text.dispatchEvent(new Event('input', { bubbles: true }));
			text.focus();
		} else syncSource();
	}

	function wire() {
		if (!document.getElementById('url-mode')) return;
		bc().paint();
		document.querySelectorAll('[data-url-mode]').forEach((btn) => {
			btn.addEventListener('click', () => setMode(btn.getAttribute('data-url-mode')));
		});
		const text = document.getElementById('batch-text');
		if (text)
			text.addEventListener('input', () => {
				syncSource();
				refreshPreview();
			});
		const lead = document.getElementById('batch-lead-report');
		if (lead) lead.addEventListener('change', refreshPreview);
		const file = document.getElementById('batch-file');
		if (file) {
			file.addEventListener('change', () => {
				const picked = file.files && file.files[0];
				if (!picked) return;
				const reader = new FileReader();
				reader.onload = () => {
					fileName = picked.name;
					if (text) {
						text.value = String(reader.result || '');
						syncSource();
						text.dispatchEvent(new Event('input', { bubbles: true }));
					} else refreshPreview();
				};
				reader.readAsText(picked);
			});
		}
		const clear = document.getElementById('batch-file-clear');
		if (clear) clear.addEventListener('click', removeFile);
		syncSource();
		setMode('one');
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
	else wire();

	window.QAReviewBatch = {
		BATCH_MAX,
		BATCH_MAX_FREE,
		BATCH_MAX_PILOT,
		batchMax,
		setLimits,
		BATCH_KEY,
		mode,
		setMode,
		parseList,
		problemText,
		refreshPreview,
		paintPanel,
		paintStarting,
		remember,
		rememberedId,
		leadUrl,
		listText: () => (document.getElementById('batch-text') || {}).value || '',
		leadFromReport: () => !!(document.getElementById('batch-lead-report') || {}).checked,
		currentReport: null,
	};
})();
