/* Report an issue (#4877): shared form for QA-lab and Jarvis. Builds a structured packet AIs can triage. */
(function () {
	const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
	const FIREBASE = {
		apiKey: 'AIzaSyA2-6WkecV3GoAK4qlsdGtH3jisjk3bK0w',
		authDomain: 'carlosm-interactive-cv.firebaseapp.com',
		projectId: 'carlosm-interactive-cv',
		appId: '1:976558418058:web:1dc19bcd40915ea233e573',
	};
	function copy() {
		return (
			window.IssueReportCopy || {
				lang: 'en',
				t: (key, vars) => {
					const en = {
						title: 'Report an issue',
						closeAria: 'Close',
						lead: 'Tell us what broke. We attach diagnostics by default so Jarvis or Cursor can fix it. Passwords are never collected.',
						summary: 'What broke',
						expected: 'What you expected',
						category: 'Area',
						detail: 'More detail (optional)',
						email: 'Email (optional if signed in)',
						diagnostics: 'Attach diagnostics (console, page, account id, review id). Kept 90 days.',
						cancel: 'Cancel',
						send: 'Send report',
						sending: 'Sending…',
						botLoad: 'The bot check did not load. Try again in a minute.',
						jarvisReady: 'Jarvis is not ready.',
						botFail: 'The bot check did not pass.',
						botFailRetry: 'The bot check did not pass. Wait for it, then send again.',
						filed: 'Filed{issue}.',
						agentFix: 'Jarvis asked Cursor to fix it.',
						sendFail: 'Could not send.',
						reportBtn: 'Report an issue',
						reportLink: 'Report this issue',
						catReview: 'Review run',
						catAccount: 'Sign-in / account',
						catPayment: 'Payment',
						catReport: 'Report / export',
						catJarvis: 'Jarvis',
						catOther: 'Other',
					};
					const text = en[key] != null ? en[key] : key;
					return String(text).replace(/\{(\w+)\}/g, (m, name) => (vars && vars[name] != null ? String(vars[name]) : m));
				},
				categories: () => [
					['review', 'Review run'],
					['account', 'Sign-in / account'],
					['payment', 'Payment'],
					['report', 'Report / export'],
					['jarvis', 'Jarvis'],
					['other', 'Other'],
				],
			}
		);
	}

	const consoleRing = [];
	const networkRing = [];
	function pushRing(list, line, max) {
		list.push(String(line).slice(0, 400));
		if (list.length > max) list.splice(0, list.length - max);
	}
	['error', 'warn'].forEach((level) => {
		const orig = console[level];
		console[level] = function () {
			try {
				pushRing(consoleRing, level + ': ' + Array.prototype.slice.call(arguments).map(String).join(' '), 40);
			} catch (e) {}
			return orig.apply(console, arguments);
		};
	});
	if (typeof PerformanceObserver === 'function') {
		try {
			const obs = new PerformanceObserver((list) => {
				list.getEntries().forEach((entry) => {
					if (
						entry &&
						entry.name &&
						(entry.name.indexOf('/review/') !== -1 || entry.name.indexOf('cloudfunctions') !== -1)
					) {
						pushRing(networkRing, entry.name + ' ' + Math.round(entry.duration) + 'ms', 20);
					}
				});
			});
			obs.observe({ type: 'resource', buffered: true });
		} catch (e) {}
	}

	let modal = null;
	let turnstileId = null;
	let turnstileToken = '';
	let submitMode = 'callable'; // callable | jarvis
	let jarvisCall = null;
	let contextFn = () => ({});
	let prefill = {};

	function sitekey() {
		if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return '1x00000000000000000000AA';
		return '0x4AAAAAAFoMHSvmRtt1Z3Lz';
	}

	function ensureModal() {
		if (modal) return modal;
		const c = copy();
		const t = c.t;
		const cats = typeof c.categories === 'function' ? c.categories() : [];
		modal = document.createElement('div');
		modal.id = 'issue-report-overlay';
		modal.className = 'issue-report-overlay';
		modal.hidden = true;
		modal.setAttribute('lang', c.lang || 'en');
		modal.setAttribute('translate', 'no');
		modal.innerHTML =
			'<div class="issue-report-modal" role="dialog" aria-modal="true" aria-labelledby="issue-report-title">' +
			'<header><h2 id="issue-report-title">' +
			t('title') +
			'</h2>' +
			'<button type="button" class="issue-report-close" data-issue-close aria-label="' +
			t('closeAria') +
			'">✕</button></header>' +
			'<p class="issue-report-lead">' +
			t('lead') +
			'</p>' +
			'<form id="issue-report-form">' +
			'<label for="issue-summary">' +
			t('summary') +
			'</label>' +
			'<input id="issue-summary" name="summary" required minlength="8" maxlength="200" autocomplete="off">' +
			'<label for="issue-expected">' +
			t('expected') +
			'</label>' +
			'<input id="issue-expected" name="expected" maxlength="400" autocomplete="off">' +
			'<label for="issue-category">' +
			t('category') +
			'</label>' +
			'<select id="issue-category" name="category">' +
			cats.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('') +
			'</select>' +
			'<label for="issue-detail">' +
			t('detail') +
			'</label>' +
			'<textarea id="issue-detail" name="detail" rows="4" maxlength="4000"></textarea>' +
			'<label for="issue-email">' +
			t('email') +
			'</label>' +
			'<input id="issue-email" name="email" type="email" maxlength="120" autocomplete="email">' +
			'<label class="issue-report-check"><input id="issue-diagnostics" type="checkbox" checked> ' +
			t('diagnostics') +
			'</label>' +
			'<div id="issue-turnstile" class="issue-report-turnstile" hidden></div>' +
			'<p class="issue-report-status" id="issue-report-status" role="status"></p>' +
			'<div class="issue-report-actions">' +
			'<button type="button" class="btn btn-ghost" data-issue-close>' +
			t('cancel') +
			'</button>' +
			'<button type="submit" class="btn btn-primary" id="issue-report-send">' +
			t('send') +
			'</button>' +
			'</div></form></div>';
		document.body.appendChild(modal);
		if (!document.getElementById('issue-report-style')) {
			const style = document.createElement('style');
			style.id = 'issue-report-style';
			style.textContent =
				'.issue-report-overlay{position:fixed;inset:0;z-index:120;background:rgba(12,17,24,.72);display:flex;align-items:flex-start;justify-content:center;padding:24px 12px;overflow:auto}' +
				'.issue-report-overlay[hidden]{display:none!important}' +
				'.issue-report-modal{width:min(440px,100%);background:var(--bg,#fff);color:var(--text,#0c1118);border:1px solid var(--line,#d5dbe3);border-radius:12px;padding:18px 18px 14px;box-shadow:0 18px 48px rgba(8,14,18,.35)}' +
				'.issue-report-modal header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}' +
				'.issue-report-modal h2{margin:0;font-size:1.15rem}' +
				'.issue-report-close{border:0;background:transparent;color:inherit;font-size:1.1rem;cursor:pointer;line-height:1;padding:6px}' +
				'.issue-report-lead{margin:0 0 12px;font-size:.92rem;opacity:.85}' +
				'#issue-report-form label{display:block;margin:10px 0 4px;font-size:.85rem}' +
				'#issue-report-form input,#issue-report-form select,#issue-report-form textarea{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid var(--line,#c9d1db);border-radius:8px;background:var(--panel,#fff);color:inherit;font:inherit}' +
				'.issue-report-check{display:flex!important;align-items:flex-start;gap:8px;font-size:.85rem!important}' +
				'.issue-report-check input{width:auto!important;margin-top:3px}' +
				'.issue-report-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}' +
				'.issue-report-status{min-height:1.2em;margin:8px 0 0;font-size:.9rem}' +
				'.issue-report-status.is-bad{color:var(--red,#b42318)}' +
				'.issue-report-status.is-ok{color:var(--green,#067647)}' +
				'.issue-report-turnstile{margin-top:10px;min-height:0}' +
				'.issue-report-turnstile.is-visible{min-height:65px}';
			document.head.appendChild(style);
		}
		modal.addEventListener('click', (e) => {
			if (e.target === modal || e.target.closest('[data-issue-close]')) close();
		});
		modal.querySelector('#issue-report-form').addEventListener('submit', onSubmit);
		return modal;
	}

	function setStatus(text, bad) {
		const el = document.getElementById('issue-report-status');
		if (!el) return;
		el.textContent = text || '';
		el.classList.toggle('is-bad', !!bad);
		el.classList.toggle('is-ok', !!text && !bad);
	}

	function close() {
		if (!modal) return;
		modal.hidden = true;
		setStatus('');
	}

	function open(opts) {
		prefill = opts || {};
		ensureModal();
		const form = modal.querySelector('#issue-report-form');
		form.summary.value = prefill.summary || '';
		form.expected.value = prefill.expected || '';
		form.detail.value = prefill.detail || '';
		form.email.value = prefill.email || contextFn().email || '';
		form.category.value = prefill.category || contextFn().category || (submitMode === 'jarvis' ? 'jarvis' : 'review');
		document.getElementById('issue-diagnostics').checked = prefill.diagnostics !== false;
		const box = document.getElementById('issue-turnstile');
		box.hidden = submitMode !== 'callable';
		modal.hidden = false;
		form.summary.focus();
		if (submitMode === 'callable') renderTurnstile();
	}

	function loadTurnstile() {
		if (window.turnstile) return Promise.resolve(window.turnstile);
		return new Promise((resolve, reject) => {
			const script = document.createElement('script');
			script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
			script.async = true;
			script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile missing')));
			script.onerror = () => reject(new Error('Turnstile failed to load'));
			document.head.appendChild(script);
		});
	}

	async function renderTurnstile() {
		const box = document.getElementById('issue-turnstile');
		if (!box) return;
		turnstileToken = '';
		box.classList.remove('is-visible');
		try {
			const api = await loadTurnstile();
			if (turnstileId != null) {
				try {
					api.remove(turnstileId);
				} catch (e) {}
				turnstileId = null;
			}
			// Keep the host in layout while minting so Siteverify can pass (#3745, #5214).
			box.hidden = false;
			turnstileId = api.render(box, {
				sitekey: sitekey(),
				action: 'issue',
				size: 'flexible',
				appearance: 'interaction-only',
				callback: (token) => {
					turnstileToken = token || '';
					box.classList.remove('is-visible');
				},
				'expired-callback': () => {
					turnstileToken = '';
				},
				'error-callback': () => {
					turnstileToken = '';
				},
				'before-interactive-callback': () => {
					box.classList.add('is-visible');
				},
				'after-interactive-callback': () => {
					box.classList.remove('is-visible');
				},
			});
		} catch (error) {
			setStatus(copy().t('botLoad'), true);
		}
	}

	async function waitToken() {
		if (turnstileToken) return turnstileToken;
		// Do not re-render an existing widget: that wipes an in-flight interaction-only challenge (#5214).
		if (turnstileId == null) await renderTurnstile();
		return new Promise((resolve) => {
			const started = Date.now();
			const tick = () => {
				if (turnstileToken) return resolve(turnstileToken);
				if (Date.now() - started > 30000) return resolve('');
				setTimeout(tick, 200);
			};
			tick();
		});
	}

	let functionsReady = null;
	function firebaseFunctions() {
		if (!functionsReady) {
			// Always use the named app (#5247). getApp() with no name needs [DEFAULT], but
			// qa-review-auth may already have registered only "review-sign-in".
			functionsReady = Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-functions.js')]).then(
				([app, calls]) => {
					let instance;
					try {
						instance = app.getApp('issue-report');
					} catch (e) {
						instance = app.initializeApp(FIREBASE, 'issue-report');
					}
					return { httpsCallable: calls.httpsCallable, functions: calls.getFunctions(instance) };
				}
			);
		}
		return functionsReady;
	}

	function buildPayload(form) {
		const ctx = Object.assign({}, contextFn(), prefill);
		const attach = document.getElementById('issue-diagnostics').checked;
		return {
			kind: 'issue',
			surface: ctx.surface || (submitMode === 'jarvis' ? 'jarvis' : 'qa-lab'),
			category: form.category.value,
			summary: form.summary.value.trim(),
			expected: form.expected.value.trim(),
			detail: form.detail.value.trim(),
			email: form.email.value.trim(),
			name: ctx.name || '',
			uid: ctx.uid || '',
			provider: ctx.provider || '',
			signedIn: !!ctx.signedIn,
			pageUrl: ctx.pageUrl || location.href.split('#')[0],
			route: ctx.route || location.hash || location.pathname,
			lang: ctx.lang || document.documentElement.lang || 'en',
			deviceId: ctx.deviceId || '',
			build: ctx.build || '',
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
			ua: navigator.userAgent || '',
			viewport: [window.innerWidth || 0, window.innerHeight || 0],
			reviewId: ctx.reviewId || '',
			reportId: ctx.reportId || '',
			runId: ctx.runId || '',
			lastError: ctx.lastError || prefill.lastError || '',
			diagnostics: attach,
			console: attach ? consoleRing.slice(-40) : [],
			network: attach ? networkRing.slice(-20) : [],
		};
	}

	async function onSubmit(ev) {
		ev.preventDefault();
		const form = ev.target;
		const send = document.getElementById('issue-report-send');
		send.disabled = true;
		const t = copy().t;
		setStatus(t('sending'));
		const payload = buildPayload(form);
		try {
			let out;
			if (submitMode === 'jarvis') {
				if (typeof jarvisCall !== 'function') throw new Error(t('jarvisReady'));
				out = await jarvisCall('report-issue', payload);
			} else {
				const token = await waitToken();
				if (!token && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
					throw Object.assign(new Error(t('botFail')), { captcha: true });
				}
				const fb = await firebaseFunctions();
				const sendFn = fb.httpsCallable(fb.functions, 'submitGuardedForm');
				const res = await sendFn(Object.assign({}, payload, { token: token || 'dev' }));
				out = (res && res.data) || res;
			}
			const issue = out && out.githubIssue ? ' #' + out.githubIssue : '';
			const agent = out && out.agent ? ' ' + t('agentFix') : '';
			setStatus(t('filed', { issue: issue }) + agent, false);
			form.summary.value = '';
			form.detail.value = '';
			setTimeout(close, 1600);
		} catch (error) {
			const denied = String((error && error.code) || '').indexOf('permission-denied') !== -1;
			const msg =
				(error && error.captcha) || denied
					? t('botFailRetry')
					: String((error && error.message) || error || t('sendFail')).slice(0, 180);
			setStatus(msg, true);
		} finally {
			send.disabled = false;
			if (submitMode === 'callable' && window.turnstile && turnstileId != null) {
				try {
					window.turnstile.reset(turnstileId);
				} catch (e) {}
				turnstileToken = '';
			}
		}
	}

	function addEntryButtons() {
		const t = copy().t;
		const lang = copy().lang || 'en';
		const actions = document.querySelector('.sign-in-actions');
		if (actions && !actions.querySelector('[data-issue-report]')) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.className = 'btn btn-ghost';
			btn.setAttribute('data-issue-report', '1');
			btn.setAttribute('lang', lang);
			btn.setAttribute('translate', 'no');
			btn.textContent = t('reportBtn');
			btn.addEventListener('click', () => open({ category: 'account' }));
			actions.appendChild(btn);
		}
		const status = document.getElementById('form-status');
		if (status && !document.getElementById('issue-report-status-link')) {
			const link = document.createElement('button');
			link.type = 'button';
			link.id = 'issue-report-status-link';
			link.className = 'sign-in-link';
			link.hidden = true;
			link.setAttribute('lang', lang);
			link.setAttribute('translate', 'no');
			link.textContent = t('reportLink');
			link.style.marginLeft = '8px';
			link.addEventListener('click', () =>
				open({
					category: 'review',
					summary: (status.textContent || '').slice(0, 200),
					lastError: status.textContent || '',
				})
			);
			status.insertAdjacentElement('afterend', link);
			const sync = () => {
				link.hidden = !(status.classList.contains('bad') && (status.textContent || '').trim());
			};
			const obs = new MutationObserver(sync);
			obs.observe(status, { attributes: true, childList: true, characterData: true, subtree: true });
		}
	}

	function installQaLab(opts) {
		submitMode = 'callable';
		contextFn = typeof (opts && opts.getContext) === 'function' ? opts.getContext : () => ({ surface: 'qa-lab' });
		if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addEntryButtons);
		else addEntryButtons();
	}

	function installJarvis(opts) {
		submitMode = 'jarvis';
		jarvisCall = opts && opts.call;
		contextFn =
			typeof (opts && opts.getContext) === 'function'
				? opts.getContext
				: () => ({ surface: 'jarvis', category: 'jarvis', signedIn: true, provider: 'admin' });
	}

	window.IssueReport = {
		open,
		close,
		installQaLab,
		installJarvis,
		_rings: { console: consoleRing, network: networkRing },
	};
})();
