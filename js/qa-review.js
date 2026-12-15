(function () {
	const TERMS_KEY = 'qa-review-terms';
	const DEVICE_KEY = 'qa-review-device';
	const SHOWN_KEY = 'qa-review-shown';
	const REOPEN_FREE_MS = 7 * 24 * 60 * 60 * 1000;
	const SAMPLE_URL = 'assets/qa-review-sample.json';
	// scripts/build-sample-langs.js writes assets/qa-review-sample.<lang>.json for each of these.
	const SAMPLE_LANGS = ['es', 'pt', 'de', 'fr', 'it'];
	const TERMS_VERSION = '2026-11-19a';
	const PAGE_CHOICES = [20, 40, 60, 80, 100, 150, 200];
	const DEPTH_CHOICES = [2, 3, 4, 5, 6, 7, 8, 9, 10];
	const PAGE_CENTS = { 20: 0, 40: 500, 60: 900, 80: 1200, 100: 1500, 150: 2000, 200: 2500 };
	const DEPTH_CENTS = { 2: 0, 3: 400, 4: 700, 5: 1000, 6: 1300, 7: 1600, 8: 1900, 9: 2200, 10: 2500 };
	const PAGE_LANG_CHOICES = ['', 'en', 'es', 'pt', 'de', 'fr', 'it'];
	const REASON_FOCUS = ['tech', 'a11y', 'security', 'performance', 'teaching', 'allowed'];
	const PRICE = 19;
	const EXTRA_PRICE = 5;
	const COMPARE_USD = 9;
	const RUN_PAID_KEY = 'qa-review-run-paid';
	// Soft unlock pay-first (#4650): resume terms → OAuth → crawl after checkout.
	const SOFT_UNLOCK_KEY = 'qa-review-soft-unlock';
	const FIXLIST_USD = 5;
	const LOCAL_FIXPACK_USD = 9;
	const DEEP_USD = 19;
	const FIXLIST_KEY = 'qa-review-fixlist';
	const LOCAL_FIXPACK_KEY = 'qa-review-local-fixpack';
	const openedAt = Date.now();
	const SITE_COUNTRY = {
		uk: 'GB',
		gb: 'GB',
		eu: 'EU',
		de: 'DE',
		fr: 'FR',
		es: 'ES',
		it: 'IT',
		nl: 'NL',
		pt: 'PT',
		ie: 'IE',
		be: 'BE',
		at: 'AT',
		se: 'SE',
		pl: 'PL',
		co: 'CO',
		mx: 'MX',
		br: 'BR',
		ar: 'AR',
		cl: 'CL',
		pe: 'PE',
		ca: 'CA',
		au: 'AU',
		nz: 'NZ',
		in: 'IN',
		jp: 'JP',
		us: 'US',
		za: 'ZA',
	};
	const MARK = 'QA-lab URL Review · Carlos Muñoz · https://carlosandmunoz.com · Preview copy · Not a certification';
	const PAID_LINE = 'This report was generated with QA-lab URL Review by Carlos Muñoz (https://carlosandmunoz.com).';
	const DEFAULT_MARK = 'assets/qa-review-mark.svg?v=20261027a';
	const QA_BYLINE = 'Report by QA-lab';
	const FRAMEWORK_GROUPS = [
		[
			'Browser',
			['Playwright', 'Cypress', 'Robot', 'Selenium', 'WebdriverIO', 'CodeceptJS', 'Selenide', 'TestNG', 'Watir'],
		],
		['Behavior-driven', ['Cucumber', 'Behave', 'Reqnroll']],
		['JavaScript runners', ['Jest', 'Vitest', 'Mocha']],
		['Mobile', ['Appium', 'Maestro']],
		['Load and performance', ['JMeter', 'Gatling', 'k6']],
	];
	const FRAMEWORKS = FRAMEWORK_GROUPS.reduce((all, group) => all.concat(group[1]), []);
	const DEFAULT_FRAMEWORKS = FRAMEWORKS.slice();
	const FRAMEWORK_LOGOS = {
		Playwright: 'playwright.svg',
		Cypress: 'cypress.svg',
		Robot: 'robot.svg',
		Selenium: 'selenium.svg',
		WebdriverIO: 'webdriverio.svg',
		CodeceptJS: 'codeceptjs.svg',
		Selenide: 'selenide.svg',
		TestNG: 'testng.svg',
		Watir: 'watir.png',
		Cucumber: 'cucumber.svg',
		Behave: 'behave.png',
		Reqnroll: 'reqnroll.png',
		Jest: 'jest.svg',
		Vitest: 'vitest.svg',
		Mocha: 'mocha.svg',
		Appium: 'appium.svg',
		Maestro: 'maestro.png',
		JMeter: 'jmeter.svg',
		Gatling: 'gatling.svg',
		k6: 'k6.svg',
	};
	const TOOLS = ['axe-core', 'Lighthouse', 'BrowserStack', 'Applitools', 'Percy', 'Provar', 'Copado'];
	// Full Stack flat SKUs (#3482): under à-la-carte Starter $34 / Complete $149.
	const FULL_STACK = {
		starter: { id: 'starter', usd: 29, frameworks: ['Playwright', 'k6'], tools: ['axe-core', 'Lighthouse'] },
		complete: { id: 'complete', usd: 99, frameworks: FRAMEWORKS.slice(), tools: TOOLS.slice() },
	};
	let selectedBundleId = '';
	const PRODUCT_NAMES = FRAMEWORKS.concat(TOOLS, [
		'Robot Framework',
		'Selenium WebDriver',
		'Jira',
		'Xray',
		'Zephyr',
		'TestRail',
		'Azure Test Plans',
		'Mantis',
		'PayPal',
	]);
	const PRODUCT_PATTERN = new RegExp(
		'\\b(?:' +
			PRODUCT_NAMES.slice()
				.sort((a, b) => b.length - a.length)
				.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
				.join('|') +
			')\\b',
		'g'
	);
	// Each id needs a reason.<id> label in every language of js/qa-review-report-copy.js.
	const REASONS = [
		'own',
		'client',
		'redesign',
		'release',
		'tech',
		'a11y',
		'security',
		'performance',
		'teaching',
		'allowed',
		'verify',
		'credentials',
		'other',
	];
	const gate = document.getElementById('gate');
	const app = document.getElementById('review-app');
	const termsForm = document.getElementById('terms-form');
	const accept = document.getElementById('accept');
	const reviewForm = document.getElementById('review-form');
	const status = document.getElementById('form-status');
	const reviewBtn = document.getElementById('review-btn');
	const stopBtn = document.getElementById('stop-btn');
	const shareOpen = document.getElementById('share-open');
	const payBox = document.getElementById('pay');
	const runPay = document.getElementById('run-pay');
	const dash = document.getElementById('dash-overlay');
	const reasonBox = document.getElementById('reason');
	const urlInput = document.getElementById('url');
	let current = null;
	let liveId = '';
	let layer = 'All';
	let activeRun = '';
	let compareTarget = null;
	// How this browser's next run is billed, from the server's /standing: { billing: "run" | "scope", free, percent, pass, lastPlan,
	// plans }, where pass is the signed-in address's open pass (plan, runsLeft, paidUntil, its limits) or null; null while unknown.
	// softLeft / softCap: soft-gate free preview remaining (#3478).
	let standing = null;
	let standingKey = null;
	let pricing = false;
	let softLeft = null;
	let softCap = 5;
	const TURNSTILE_SITEKEY = /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
		? '1x00000000000000000000AA'
		: '0x4AAAAAAFoMHSvmRtt1Z3Lz';
	let turnstileReady = null;
	let softTurnstileId = null;
	let softTurnstileMode = null;
	let softTurnstileAction = null;
	const COMPARE_KEY = 'qa-review-compare';
	const fileUses = {};

	function loadTurnstile() {
		if (!turnstileReady) {
			turnstileReady = new Promise((resolve, reject) => {
				if (window.turnstile) return resolve(window.turnstile);
				const script = document.createElement('script');
				script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
				script.async = true;
				script.onload = () =>
					window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not start'));
				script.onerror = () => reject(new Error('Turnstile did not load'));
				document.head.appendChild(script);
			}).catch((error) => {
				turnstileReady = null;
				throw error;
			});
		}
		return turnstileReady;
	}

	async function mintTurnstileToken(opts) {
		const options = opts || {};
		const action = options.action || 'soft-preview';
		const visible = !!options.visible;
		// Local API skips Siteverify; production needs a token when TURNSTILE_SECRET_KEY is bound.
		if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return '';
		const api = await loadTurnstile();
		const box = document.getElementById('soft-turnstile');
		// A stale cached page without the mount returns no token and looks like a failed bot check (#3745).
		if (!box) throw new Error('The bot check did not load. Reload the page and try again.');
		// Turnstile does not mint a token from display:none. interaction-only hides itself; always shows the checkbox.
		const mode = visible ? 'always' : 'interaction-only';
		box.hidden = false;
		box.setAttribute('aria-hidden', visible ? 'false' : 'true');
		box.classList.toggle('is-visible', !!visible);
		if (softTurnstileId != null && (softTurnstileMode !== mode || softTurnstileAction !== action)) {
			try {
				api.remove(softTurnstileId);
			} catch (error) {
				/* already gone */
			}
			softTurnstileId = null;
		}
		softTurnstileMode = mode;
		softTurnstileAction = action;
		return new Promise((resolve, reject) => {
			let settled = false;
			const finish = (token, error) => {
				if (settled) return;
				settled = true;
				clearInterval(timer);
				if (error) reject(error);
				else resolve(token);
			};
			const started = Date.now();
			const timer = setInterval(() => {
				try {
					const token = api.getResponse(softTurnstileId);
					if (token) return finish(token);
				} catch (error) {
					/* still warming */
				}
				if (Date.now() - started > 20000) finish('', new Error('The bot check timed out.'));
			}, 200);
			if (softTurnstileId == null) {
				softTurnstileId = api.render(box, {
					sitekey: TURNSTILE_SITEKEY,
					action: action,
					appearance: mode,
					size: visible ? 'normal' : 'flexible',
					callback: (token) => {
						if (token) finish(token);
					},
					'expired-callback': () => {
						/* wait for a fresh token */
					},
					'error-callback': () => {
						/* keep polling until the timeout */
					},
				});
			} else {
				try {
					api.reset(softTurnstileId);
				} catch (error) {
					softTurnstileId = null;
					softTurnstileMode = null;
					softTurnstileAction = null;
					clearInterval(timer);
					mintTurnstileToken({ action, visible }).then(resolve, reject);
				}
			}
		});
	}

	function softTurnstileToken(visible) {
		return mintTurnstileToken({ action: 'soft-preview', visible });
	}

	function endpoint() {
		const host = location.hostname;
		if (host === '127.0.0.1' || host === 'localhost') return 'http://127.0.0.1:8768';
		return 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/reviewUrl';
	}

	// reviewUrl delivers a stream only when the run ends; reviewRun sends each log line as it is written.
	function runEndpoint() {
		const host = location.hostname;
		if (host === '127.0.0.1' || host === 'localhost') return 'http://127.0.0.1:8768';
		return 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/reviewRun';
	}

	// Set from ?qatest= on the pay page; a matching key keeps the run out of Live Reports.
	function testKey() {
		try {
			return localStorage.getItem('qa-review-test-key') || '';
		} catch (error) {
			return '';
		}
	}

	function deviceId() {
		let id = '';
		try {
			id = localStorage.getItem(DEVICE_KEY) || '';
		} catch (error) {
			id = '';
		}
		if (!/^[a-f0-9]{16}$/.test(id)) {
			const bytes = crypto.getRandomValues(new Uint8Array(8));
			id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
			try {
				localStorage.setItem(DEVICE_KEY, id);
			} catch (error) {
				/* the request still sends this id */
			}
		}
		return id;
	}

	function hexId() {
		const bytes = crypto.getRandomValues(new Uint8Array(8));
		return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	}

	function fields() {
		return [...app.querySelectorAll('input, textarea, select, button')].filter((el) => el.id !== 'stop-btn');
	}

	function signedIn() {
		return !!(window.ReviewAuth && ReviewAuth.signedIn());
	}

	// Soft gate (#3478): Review stays pressable while signed out and soft-runs the pasted URL.
	// softUnlockUrl: pending Unlock → full crawl after terms + OAuth (#48A).
	let softUnlockUrl = '';
	if (window.ReviewAuth) {
		ReviewAuth.onChange((on) => {
			const name = document.getElementById('name');
			if (on && name && !name.value.trim() && ReviewAuth.who().name) name.value = ReviewAuth.who().name;
			if (on && softUnlockUrl) continueSoftUnlock();
		});
	}

	let termsOk = false;
	let gateReturn = null;
	let behindGate = [];
	let afterTerms = null;
	try {
		termsOk = sessionStorage.getItem(TERMS_KEY) === TERMS_VERSION;
	} catch (error) {
		termsOk = false;
	}

	function enableApp() {
		fields().forEach((el) => {
			// Scope stays locked until terms (#5315); paintUnpaidGates keeps unpaid locks after that.
			if (!termsOk && (el.id === 'scope-pages' || el.id === 'scope-depth')) return;
			el.disabled = false;
		});
		reasonBox.disabled = true;
		syncSection();
		syncStaging();
		stopBtn.disabled = true;
		reviewBtn.disabled = false;
		paintUnpaidGates();
	}

	// #5301: unpaid first round keeps only 20 pages × 2 links; unpaid second round locks every scope choice.
	function paintUnpaidGates() {
		const pages = document.getElementById('scope-pages');
		const depth = document.getElementById('scope-depth');
		if (!pages || !depth) return;
		const includedPages = (standing && standing.includedPages) || 20;
		const includedDepth = (standing && standing.includedDepth) || 2;
		const lockAbove = !!(standing && standing.lockAboveIncluded);
		const lockAll = !!(standing && standing.lockAllScope);
		[...pages.options].forEach((opt) => {
			const n = Number(opt.value);
			opt.disabled = lockAll || (lockAbove && n > includedPages);
		});
		[...depth.options].forEach((opt) => {
			const n = Number(opt.value);
			opt.disabled = lockAll || (lockAbove && n > includedDepth);
		});
		if (lockAll || (lockAbove && Number(pages.value) > includedPages)) pages.value = String(includedPages);
		if (lockAll || (lockAbove && Number(depth.value) > includedDepth)) depth.value = String(includedDepth);
		pages.disabled = !termsOk || lockAll;
		depth.disabled = !termsOk || lockAll;
	}

	// The terms are asked for when an address is sent or someone signs in; what asked goes on once they are accepted.
	// hosts: the address about to be reviewed, or every competitor of a comparison.
	function askTerms(then, hosts) {
		afterTerms = then;
		const waiting = document.getElementById('gate-waiting');
		const list = []
			.concat(hosts || [])
			.filter(Boolean)
			.map((host) => host.replace(/^https?:\/\//i, ''));
		waiting.hidden = !list.length;
		waiting.textContent =
			list.length > 1
				? rc.t('gateMany', { hosts: list.join(', ') })
				: list.length
					? waiting.dataset.text.replace('{host}', list[0])
					: '';
		gateReturn = document.activeElement;
		behindGate = [...document.body.children].filter(
			(el) => el !== gate && !el.inert && !el.matches('script, .cookie-note')
		);
		behindGate.forEach((el) => {
			el.inert = true;
		});
		gate.hidden = false;
		gate.classList.remove('is-leaving');
		document.body.classList.add('gate-open');
		gate.scrollTop = 0;
		gate.querySelector('.gate-card').focus({ preventScroll: true });
	}

	function closeGate() {
		gate.hidden = true;
		gate.classList.remove('is-leaving');
		document.body.classList.remove('gate-open');
		behindGate.forEach((el) => {
			el.inert = false;
		});
		behindGate = [];
		if (gateReturn && gateReturn.isConnected) gateReturn.focus({ preventScroll: true });
		gateReturn = null;
	}

	function dismissGate() {
		if (gate.hidden) return;
		compareTarget = null;
		afterTerms = null;
		closeGate();
	}

	function acceptTerms() {
		termsOk = true;
		try {
			sessionStorage.setItem(TERMS_KEY, TERMS_VERSION);
		} catch (error) {
			/* this page still knows they were accepted */
		}
		paintUnpaidGates();
		const then = afterTerms;
		afterTerms = null;
		closeGate();
		if (then) then();
	}

	window.ReviewTerms = {
		ensure: (then) => {
			if (termsOk) then();
			else askTerms(then, '');
		},
	};

	document.getElementById('gate-close').addEventListener('click', dismissGate);
	gate.addEventListener('click', (event) => {
		if (event.target === gate) dismissGate();
	});
	document.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') dismissGate();
	});

	function fwSummaryText(names) {
		const list = names || selectedFrameworks();
		if (!list.length)
			return window.QAReviewReportCopy
				? QAReviewReportCopy.word('fieldError', 'frameworksNeeded')
				: 'Choose frameworks';
		return list.slice(0, 3).join(', ') + (list.length > 3 ? ' +' + (list.length - 3) : '');
	}

	function paintFwToggle() {
		const text = document.getElementById('fw-dd-text');
		if (text) text.textContent = fwSummaryText();
		FRAMEWORK_GROUPS.forEach((group, index) => {
			const master = document.getElementById('fw-section-' + index);
			if (!master) return;
			const boxes = [...document.querySelectorAll('#fw-picker input[name="fw"][data-group="' + index + '"]')];
			const on = boxes.filter((box) => box.checked).length;
			master.checked = on === boxes.length && boxes.length > 0;
			master.indeterminate = on > 0 && on < boxes.length;
		});
	}

	function setFwPanel(open) {
		const toggle = document.getElementById('fw-dd-toggle');
		const panel = document.getElementById('fw-dd-panel');
		const picker = document.getElementById('fw-picker');
		const cases = document.getElementById('req-cases');
		if (!toggle || !panel || !picker) return;
		panel.hidden = !open;
		toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
		picker.classList.toggle('is-open', !!open);
		if (cases) cases.classList.toggle('fw-picking', !!open);
	}

	function paintFrameworks() {
		const box = document.getElementById('fw-picker');
		box.classList.remove('fws');
		box.classList.add('fw-dd');
		const groupsHtml = FRAMEWORK_GROUPS.map(
			(group, index) =>
				'<div class="fw-group" role="group" aria-label="' +
				group[0] +
				'"><label class="fw-group-name fw-section"><input type="checkbox" class="fw-section-toggle" id="fw-section-' +
				index +
				'" data-group="' +
				index +
				'" disabled> <span>' +
				group[0] +
				'</span></label><div class="fw-line">' +
				group[1]
					.map(
						(name) =>
							'<label><input type="checkbox" name="fw" value="' +
							name +
							'" data-group="' +
							index +
							'"' +
							(DEFAULT_FRAMEWORKS.includes(name) ? ' checked' : '') +
							' disabled>' +
							fwLogo(name) +
							'<span translate="no">' +
							name +
							'</span></label>'
					)
					.join('') +
				'</div></div>'
		).join('');
		box.innerHTML =
			'<button type="button" class="fw-dd-toggle brand-select" id="fw-dd-toggle" aria-expanded="false" aria-controls="fw-dd-panel" disabled>' +
			'<span class="fw-dd-text" id="fw-dd-text"></span></button>' +
			'<div class="fw-dd-panel fws" id="fw-dd-panel" hidden role="group" aria-label="Proposed cases for">' +
			groupsHtml +
			'</div>';
		paintFwToggle();
		if (!box.dataset.bound) {
			box.dataset.bound = '1';
			box.addEventListener('click', (event) => {
				const toggle = event.target.closest('#fw-dd-toggle');
				if (!toggle) return;
				event.preventDefault();
				if (toggle.disabled) return;
				setFwPanel(toggle.getAttribute('aria-expanded') !== 'true');
			});
			box.addEventListener('change', (event) => {
				const target = event.target;
				if (!target) return;
				if (target.classList.contains('fw-section-toggle')) {
					const index = target.getAttribute('data-group');
					document.querySelectorAll('#fw-picker input[name="fw"][data-group="' + index + '"]').forEach((input) => {
						input.checked = target.checked;
					});
					clearBundleIfMismatch();
				}
				if (target.name === 'fw' || target.classList.contains('fw-section-toggle')) paintFwToggle();
			});
			document.addEventListener('click', (event) => {
				if (!box.classList.contains('is-open')) return;
				if (box.contains(event.target)) return;
				setFwPanel(false);
			});
			document.addEventListener('keydown', (event) => {
				if (event.key === 'Escape' && box.classList.contains('is-open')) setFwPanel(false);
			});
			const cases = document.getElementById('req-cases');
			if (cases && !cases.dataset.fwCloseBound) {
				cases.dataset.fwCloseBound = '1';
				cases.addEventListener('toggle', () => {
					if (!cases.open) setFwPanel(false);
				});
			}
		}
		const bundles = document.getElementById('full-stack-picker');
		if (!bundles || bundles.dataset.bound) return;
		bundles.dataset.bound = '1';
		bundles.addEventListener('click', (event) => {
			const btn = event.target.closest('[data-bundle]');
			if (!btn) return;
			applyBundle(btn.getAttribute('data-bundle'));
		});
	}

	function applyBundle(id) {
		const bundle = FULL_STACK[id];
		if (!bundle) return;
		selectedBundleId = bundle.id;
		document.querySelectorAll('#fw-picker input[name="fw"]').forEach((box) => {
			box.checked = bundle.frameworks.indexOf(box.value) !== -1;
			box.disabled = false;
		});
		document.querySelectorAll('#tools input[name="tool"]').forEach((box) => {
			box.checked = bundle.tools.indexOf(box.value) !== -1;
		});
		document.querySelectorAll('#full-stack-picker [data-bundle]').forEach((btn) => {
			btn.classList.toggle('btn-primary', btn.getAttribute('data-bundle') === bundle.id);
			btn.classList.toggle('btn-ghost', btn.getAttribute('data-bundle') !== bundle.id);
		});
		paintFwToggle();
		setFwPanel(false);
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_bundle', 'URL Review', bundle.id);
	}

	function clearBundleIfMismatch() {
		if (!selectedBundleId) return;
		const bundle = FULL_STACK[selectedBundleId];
		if (!bundle) {
			selectedBundleId = '';
			return;
		}
		const fw = selectedFrameworks().slice().sort().join(',');
		const tools = selectedTools().slice().sort().join(',');
		if (fw !== bundle.frameworks.slice().sort().join(',') || tools !== bundle.tools.slice().sort().join(',')) {
			selectedBundleId = '';
			document.querySelectorAll('#full-stack-picker [data-bundle]').forEach((btn) => {
				btn.classList.add('btn-ghost');
				btn.classList.remove('btn-primary');
			});
		}
	}

	function paintScope() {
		const copy = window.QAReviewReportCopy;
		const pageSelect =
			'<select id="scope-pages" name="pages" class="scope-select" disabled aria-label="' +
			esc(copy.t('scopePagesLabel')) +
			'">' +
			PAGE_CHOICES.map(
				(count) => '<option value="' + count + '"' + (count === 20 ? ' selected' : '') + '>' + count + '</option>'
			).join('') +
			'</select>';
		const depthSelect =
			'<select id="scope-depth" name="depth" class="scope-select" disabled aria-label="' +
			esc(copy.t('scopeDepthLabel')) +
			'">' +
			DEPTH_CHOICES.map(
				(count) => '<option value="' + count + '"' + (count === 2 ? ' selected' : '') + '>' + count + '</option>'
			).join('') +
			'</select>';
		const langSelect =
			'<select id="scope-lang" name="pageLang" class="scope-select" disabled aria-label="' +
			esc(copy.t('scopeLangLabel')) +
			'">' +
			PAGE_LANG_CHOICES.map((code) => {
				const label = code ? pageLangName(code) : copy.t('scopeSiteDefault');
				const attrs = !copy.english && code ? ' lang="' + copy.lang + '" translate="no"' : '';
				return (
					'<option value="' +
					esc(code) +
					'"' +
					(code === '' ? ' selected' : '') +
					attrs +
					'>' +
					esc(label) +
					'</option>'
				);
			}).join('') +
			'</select>';
		document.getElementById('page-picker').innerHTML = pageSelect;
		document.getElementById('depth-picker').innerHTML = depthSelect;
		document.getElementById('lang-picker').innerHTML = langSelect;
	}

	function stagingCaps() {
		return window.QAReviewStagingIntake ? QAReviewStagingIntake.CAPS : { pages: 40, depth: 3 };
	}

	function paintStagingIntake() {
		const mount = document.getElementById('staging-mount');
		const copy = window.QAReviewReportCopy;
		if (!mount || !copy || mount.dataset.built) return;
		mount.dataset.built = '1';
		const caps = stagingCaps();
		const kindRow = (value, label) =>
			'<label class="check"><input type="radio" name="stagingAuthKind" value="' +
			value +
			'"' +
			(value === 'none' ? ' checked' : '') +
			' disabled> ' +
			esc(label) +
			'</label>';
		mount.innerHTML =
			'<label class="check" id="staging-mode-row"><input id="staging-mode" name="stagingMode" type="checkbox" disabled> ' +
			esc(copy.t('stagingMode')) +
			'</label>' +
			'<p class="scope-note muted" id="staging-mode-note" hidden>' +
			esc(copy.t('stagingModeNote')) +
			'</p>' +
			'<div id="staging-panel" hidden>' +
			'<p class="scope-note muted" id="staging-caps-note">' +
			esc(copy.t('stagingCaps', { pages: caps.pages, depth: caps.depth })) +
			'</p>' +
			'<label class="check"><input id="staging-attest" name="stagingAttest" type="checkbox" disabled> ' +
			esc(copy.t('stagingAttest')) +
			'</label>' +
			'<fieldset class="scope" id="staging-auth"><legend>' +
			esc(copy.t('stagingAuthLegend')) +
			'</legend>' +
			kindRow('none', copy.t('stagingAuthNone')) +
			kindRow('basic', copy.t('stagingAuthBasic')) +
			kindRow('cf-access', copy.t('stagingAuthCf')) +
			'<div class="staging-auth-fields" id="staging-basic-fields" hidden>' +
			'<label for="staging-basic-user">' +
			esc(copy.t('stagingBasicUser')) +
			'</label><input id="staging-basic-user" name="stagingBasicUser" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" disabled>' +
			'<label for="staging-basic-pass">' +
			esc(copy.t('stagingBasicPass')) +
			'</label><input id="staging-basic-pass" name="stagingBasicPass" type="password" autocomplete="off" disabled>' +
			'</div>' +
			'<div class="staging-auth-fields" id="staging-cf-fields" hidden>' +
			'<label for="staging-cf-id">' +
			esc(copy.t('stagingCfId')) +
			'</label><input id="staging-cf-id" name="stagingCfId" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" disabled>' +
			'<label for="staging-cf-secret">' +
			esc(copy.t('stagingCfSecret')) +
			'</label><input id="staging-cf-secret" name="stagingCfSecret" type="password" autocomplete="off" disabled>' +
			'</div></fieldset>' +
			'<p class="scope-note muted">' +
			esc(copy.t('stagingSecretNote')) +
			'</p>' +
			'<p class="scope-note muted" id="staging-cyber-muted">' +
			esc(copy.t('stagingCyberNote')) +
			'</p>' +
			'<label for="staging-baseline-url">' +
			esc(copy.t('stagingBaselineLabel')) +
			'</label>' +
			'<input id="staging-baseline-url" name="baselineUrl" type="url" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://www.example.com/…" disabled>' +
			'<p class="scope-note muted">' +
			esc(copy.t('stagingBaselineNote')) +
			'</p>' +
			'<p class="field-error" id="baselineUrl-error" data-field="baselineUrl"></p>' +
			'<p class="field-error" id="stagingAttest-error" data-field="stagingAttest"></p>' +
			'<p class="field-error" id="stagingAuth-error" data-field="stagingAuth"></p>' +
			'</div>';
		mount.addEventListener('change', (event) => {
			if (!event.target) return;
			if (event.target.id === 'staging-mode' || event.target.name === 'stagingAuthKind') syncStaging();
			if (event.target.id === 'staging-mode' && window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_staging', 'URL Review', event.target.checked ? 'on' : 'off');
		});
		syncStaging();
	}

	function syncStaging() {
		const mode = document.getElementById('staging-mode');
		const panel = document.getElementById('staging-panel');
		const modeNote = document.getElementById('staging-mode-note');
		if (!mode || !panel) return;
		const on = mode.checked === true;
		panel.hidden = !on;
		if (modeNote) modeNote.hidden = !on;
		const cyber = document.getElementById('cyber-sources');
		const cyberNote = document.getElementById('cyber-note');
		const stagingCyber = document.getElementById('staging-cyber-muted');
		if (cyber && on) {
			cyber.checked = false;
			cyber.disabled = true;
		} else if (cyber && !on && signedIn()) cyber.disabled = false;
		if (cyberNote) cyberNote.hidden = on;
		if (stagingCyber) stagingCyber.hidden = !on;
		if (on && window.QAReviewStagingIntake) {
			const caps = QAReviewStagingIntake.CAPS;
			const pages = reviewForm.querySelector('select[name="pages"]');
			const depth = reviewForm.querySelector('select[name="depth"]');
			const clamped = QAReviewStagingIntake.clampScope(selectedPages(), selectedDepth());
			if (pages && Number(pages.value) > caps.pages) pages.value = String(clamped.pages);
			if (depth && Number(depth.value) > caps.depth) depth.value = String(clamped.depth);
		}
		const kind = (reviewForm.querySelector('input[name="stagingAuthKind"]:checked') || { value: 'none' }).value;
		const basic = document.getElementById('staging-basic-fields');
		const cf = document.getElementById('staging-cf-fields');
		if (basic) basic.hidden = kind !== 'basic' || !on;
		if (cf) cf.hidden = kind !== 'cf-access' || !on;
	}

	function stagingIntakeBody() {
		if (!window.QAReviewStagingIntake) return {};
		return QAReviewStagingIntake.extras(QAReviewStagingIntake.read(document));
	}

	function selectedPages() {
		const picked = reviewForm.querySelector('select[name="pages"]');
		return picked ? Number(picked.value) : 20;
	}

	function selectedDepth() {
		const picked = reviewForm.querySelector('select[name="depth"]');
		return picked ? Number(picked.value) : 2;
	}

	function selectedPageLang() {
		const picked = reviewForm.querySelector('select[name="pageLang"]');
		return picked ? picked.value : '';
	}

	const PAGE_LANG_LABEL = { en: 'English', es: 'Spanish', pt: 'Portuguese', de: 'German', fr: 'French', it: 'Italian' };
	let sectionTouched = false;

	function urlPath() {
		const raw = urlInput.value
			.trim()
			.replace(/^https?:\/\//i, '')
			.replace(/^\/+/, '');
		const slash = raw.indexOf('/');
		if (slash === -1) return '';
		return raw
			.slice(slash)
			.replace(/[?#].*$/, '')
			.replace(/\/+$/, '');
	}

	function syncSection() {
		const box = document.getElementById('stay-section');
		const note = document.getElementById('section-note');
		if (!box) return;
		const path = urlPath();
		if (!path) sectionTouched = false;
		else if (!sectionTouched) box.checked = true;
		box.disabled = !path;
		if (!path) box.checked = false;
		const copy = window.QAReviewReportCopy;
		if (note) note.textContent = copy.t(!path ? 'sectionNone' : box.checked ? 'sectionStay' : 'sectionLeave', { path });
	}

	function pageLangName(lang) {
		const copy = window.QAReviewReportCopy;
		if (copy.english || typeof Intl.DisplayNames !== 'function') return PAGE_LANG_LABEL[lang] || lang;
		return new Intl.DisplayNames([copy.lang], { type: 'language' }).of(lang) || lang;
	}

	function scopeSummary() {
		const copy = window.QAReviewReportCopy;
		const lang = selectedPageLang();
		const parts = [
			copy.t('scopePages', { n: selectedPages() }),
			copy.t('scopeDepth', { n: selectedDepth() }),
			lang ? pageLangName(lang) : copy.t('scopeSite'),
		];
		if (document.getElementById('stay-section').checked) parts.push(copy.t('scopeSection'));
		if (document.getElementById('staging-mode') && document.getElementById('staging-mode').checked)
			parts.push(copy.t('scopeStaging'));
		return parts.join(', ');
	}

	function paintReasons() {
		const copy = window.QAReviewReportCopy;
		const box = document.getElementById('reasons');
		const legend = box.querySelector('legend');
		const select = document.createElement('select');
		select.id = 'reason-code';
		select.name = 'reasonCode';
		select.classList.add('scope-select', 'brand-select');
		select.disabled = true;
		select.setAttribute('aria-label', legend ? legend.textContent : copy.word('fieldError', 'reasonPick'));
		const blank = document.createElement('option');
		blank.value = '';
		blank.textContent = copy.word('fieldError', 'reasonPick');
		select.appendChild(blank);
		REASONS.forEach((id) => {
			const option = document.createElement('option');
			option.value = id;
			option.textContent = copy.word('reason', id);
			if (!copy.english) {
				option.lang = copy.lang;
				option.setAttribute('translate', 'no');
			}
			select.appendChild(option);
		});
		box.innerHTML = '';
		if (legend) box.appendChild(legend);
		box.appendChild(select);
		box.classList.add('reasons-select');
	}

	paintFrameworks();
	paintScope();
	paintStagingIntake();
	paintReasons();
	protectNames(document.body);
	const termsAll = document.getElementById('terms-all');
	const termBoxes = () => [...termsForm.querySelectorAll('input[type="checkbox"][name^="t"]')];
	function paintTermGroups() {
		termsForm.querySelectorAll('.term-group').forEach((group) => {
			const boxes = [...group.querySelectorAll('input[type="checkbox"][name^="t"]')];
			const done = boxes.filter((box) => box.checked).length;
			group.classList.toggle('done', done === boxes.length);
			group.querySelector('.tg-count').textContent = done + '/' + boxes.length;
		});
		const boxes = termBoxes();
		termsForm.style.setProperty(
			'--progress',
			boxes.length ? boxes.filter((box) => box.checked).length / boxes.length : 0
		);
	}
	termsForm.addEventListener('change', (event) => {
		const boxes = termBoxes();
		if (termsAll && event.target === termsAll)
			boxes.forEach((box) => {
				box.checked = termsAll.checked;
			});
		else if (termsAll) termsAll.checked = boxes.length > 0 && boxes.every((box) => box.checked);
		accept.disabled = boxes.some((box) => !box.checked);
		paintTermGroups();
		// On a phone Accept sits below the cards; once everything is ticked it comes into view.
		if (!accept.disabled)
			accept.scrollIntoView({
				block: 'nearest',
				behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
			});
	});
	paintTermGroups();
	termsForm.addEventListener('submit', (event) => {
		event.preventDefault();
		if (accept.disabled) return;
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_terms', 'URL Review', 'accepted');
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
			acceptTerms();
			return;
		}
		gate.classList.add('is-leaving');
		setTimeout(acceptTerms, 340);
	});
	enableApp();

	function syncReasonExtras() {
		const code = reasonCode();
		const copy = window.QAReviewReportCopy;
		const other = code === 'other';
		reasonBox.disabled = !other;
		reasonBox.required = other;
		if (!other) clearField('reason');
		document.getElementById('client-box').hidden = code !== 'client';
		document.getElementById('verify-note').hidden = code !== 'verify';
		document.getElementById('credential-note').hidden = code !== 'credentials';
		const redesignBox = document.getElementById('redesign-box');
		if (redesignBox) redesignBox.hidden = code !== 'redesign';
		if (code !== 'redesign') clearField('redesignUrl');
		const releaseBox = document.getElementById('release-box');
		if (releaseBox) releaseBox.hidden = code !== 'release';
		if (code !== 'release') clearField('releaseLabel');
		const focusNote = document.getElementById('focus-note');
		const focusText = document.getElementById('focus-note-text');
		if (focusNote && focusText) {
			const focus = REASON_FOCUS.indexOf(code) !== -1 ? code : '';
			focusNote.hidden = !focus;
			focusText.textContent = focus ? copy.word('reasonNote', focus) : '';
		}
		if (code && window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_reason', 'URL Review', code);
	}
	document.getElementById('reasons').addEventListener('change', syncReasonExtras);
	function dropFixedErrors() {
		const shown = [...reviewForm.querySelectorAll('.field-error[data-local]')];
		if (!shown.length) return;
		const still = new Set(clientErrors().map((item) => item.field));
		shown.forEach((error) => {
			if (!still.has(error.dataset.field)) clearField(error.dataset.field);
		});
	}
	function paintSteps() {
		dropFixedErrors();
		const code = reasonCode();
		const names = selectedFrameworks();
		document.getElementById('own-note').hidden = code !== 'own' || !!document.getElementById('email-error').textContent;
		const done = {
			you: signedIn() && !!document.getElementById('name').value.trim(),
			why: !!code && (code !== 'other' || !!reasonBox.value.trim()),
			page:
				window.QAReviewBatch && QAReviewBatch.mode() === 'many'
					? !QAReviewBatch.parseList(QAReviewBatch.listText()).error
					: !!urlInput.value.trim(),
			cases: names.length > 0,
			scope: !!selectedPages() && !!selectedDepth(),
		};
		const missing = [];
		reviewForm.querySelectorAll('.req-group').forEach((group, i) => {
			const flagged = [...group.querySelectorAll('.field-error')].some(
				(error) => error.textContent.trim() && !error.closest('[hidden]')
			);
			const ok = !!done[group.dataset.step] && !flagged;
			group.classList.toggle('done', ok);
			group.querySelector('.tg-count').textContent = ok ? '✓' : String(i + 1);
			if (!ok) missing.push(group);
		});
		paintNeeds(missing);
		const meta = reviewForm.querySelector('#req-cases .rg-meta');
		if (meta) meta.textContent = names.slice(0, 3).join(', ') + (names.length > 3 ? ' +' + (names.length - 3) : '');
		paintFwToggle();
		const scopeMeta = reviewForm.querySelector('#req-scope .rg-meta');
		if (scopeMeta) scopeMeta.textContent = scopeSummary();
	}
	// The steps still open before Review, each a button to its step, labelled with the step's own title.
	function paintNeeds(groups) {
		const box = document.getElementById('review-needs');
		if (!box || !window.QAReviewReportCopy) return;
		box.hidden = !groups.length;
		if (!groups.length) return;
		const parts = QAReviewReportCopy.t('reviewNeeds').split('{steps}');
		box.textContent = parts[0];
		groups.forEach((group) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.dataset.step = group.dataset.step;
			button.textContent =
				Array.from(group.parentNode.querySelectorAll('.req-group')).indexOf(group) +
				1 +
				' ' +
				group.querySelector('.tg-title').textContent;
			box.appendChild(button);
		});
		box.appendChild(document.createTextNode(parts[1] || ''));
	}

	function goToStep(step) {
		const group = reviewForm.querySelector('.req-group[data-step="' + step + '"]');
		if (!group) return;
		group.open = true;
		if (step === 'you' && !signedIn() && window.ReviewAuth) {
			ReviewAuth.focus();
			return;
		}
		const target = [...group.querySelectorAll('input:not([type=hidden]), textarea, select')].find(
			(el) =>
				!el.disabled &&
				!el.readOnly &&
				el.offsetParent &&
				!(el.type === 'radio' && reviewForm.querySelector('input[name="' + el.name + '"]:checked')) &&
				!(el.type !== 'radio' && el.type !== 'checkbox' && el.value.trim())
		);
		group.scrollIntoView({
			block: 'start',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
		});
		if (target) target.focus({ preventScroll: true });
	}

	const needsBox = document.getElementById('review-needs');
	if (needsBox)
		needsBox.addEventListener('click', (event) => {
			const button = event.target.closest('button[data-step]');
			if (button) goToStep(button.dataset.step);
		});

	reviewForm.addEventListener('input', paintSteps);
	reviewForm.addEventListener('change', paintSteps);
	reviewForm.addEventListener('invalid', (event) => openStepOf(event.target), true);
	if (window.ReviewAuth) ReviewAuth.onChange(paintSteps);
	document.addEventListener('qa-review-mode', () => {
		paintSteps();
		paintSoftRunLabels();
	});
	paintSteps();
	const followUpBox = document.getElementById('follow-up');
	if (followUpBox)
		followUpBox.addEventListener('change', () => {
			if (window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_follow_up', 'URL Review', followUpBox.checked ? 'on' : 'off');
		});
	reviewForm.addEventListener('change', (event) => {
		const target = event.target;
		if (target && target.id === 'stay-section') {
			sectionTouched = true;
			syncSection();
		}
		if (target && target.id === 'cyber-sources' && window.SiteAnalytics)
			SiteAnalytics.trackEvent('qa_review_cyber_sources', 'URL Review', target.checked ? 'on' : 'off');
		if (target && (target.name === 'fw' || target.name === 'tool')) clearBundleIfMismatch();
		if (!target || !window.SiteAnalytics) return;
		if (target.name === 'fw')
			SiteAnalytics.trackEvent('qa_review_frameworks', 'URL Review', String(selectedFrameworks().length));
		if (target.name === 'tool') SiteAnalytics.trackEvent('qa_review_tools', 'URL Review', target.value);
		if (target.name === 'pages' || target.name === 'depth' || target.name === 'pageLang' || target.name === 'section')
			SiteAnalytics.trackEvent('qa_review_scope', 'URL Review', scopeSummary());
	});
	function countryForHost(value) {
		const host = String(value || '')
			.replace(/^\s*https?:\/\//i, '')
			.split('/')[0]
			.split(':')[0]
			.replace(/^www\./, '')
			.toLowerCase();
		const tld = host.split('.').pop();
		return SITE_COUNTRY[tld] || '';
	}
	function syncLegal() {
		const code = countryForHost(urlInput.value);
		const link = document.getElementById('legal-site');
		if (link) link.href = 'qa-review-legal.html' + (code ? '?site=' + code : '');
	}
	urlInput.addEventListener('input', () => {
		const next = urlInput.value.replace(/^\s*https?:\/\//i, '').replace(/^\/+/, '');
		if (next !== urlInput.value) urlInput.value = next;
		syncLegal();
		syncSection();
	});
	// Outreach links on qalabreview.com open the free review with the prospect's site already typed in.
	const prefill = String(new URLSearchParams(location.search).get('url') || '')
		.trim()
		.replace(/^https?:\/\//i, '');
	if (/^[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/i.test(prefill) && !urlInput.value) {
		urlInput.value = prefill;
		urlInput.dispatchEvent(new Event('input'));
	}

	// Soft gate (#3478): hero URL + Run starts the anonymous 1-page preview; OAuth/terms wait for unlock.
	const stageStart = document.getElementById('stage-start');
	const stageUrl = document.getElementById('stage-url');
	const stageError = document.getElementById('stage-url-error');
	function stageInvalid(message) {
		stageError.textContent = message;
		document.getElementById('stage-url-field').classList.toggle('invalid', !!message);
	}
	if (stageUrl && urlInput.value) stageUrl.value = urlInput.value;
	if (stageUrl) {
		stageUrl.addEventListener('input', () => {
			const next = stageUrl.value.replace(/^\s*https?:\/\//i, '').replace(/^\/+/, '');
			if (next !== stageUrl.value) stageUrl.value = next;
			stageInvalid('');
		});
		urlInput.addEventListener('input', () => {
			if (stageUrl.value !== urlInput.value) stageUrl.value = urlInput.value;
		});
	}

	function softPreviewBody(url, runId, turnstileToken) {
		const landing =
			window.QaConsent && QaConsent.landing ? QaConsent.landing() : { query: location.search || '', referrerHost: '' };
		// Preserve buy-click arm/agency even if consent landing stripped them (#4652).
		try {
			const kept = new URLSearchParams(String((landing && landing.query) || '').replace(/^\?/, ''));
			const live = buyClickParams();
			if (live.arm && !kept.get('arm')) kept.set('arm', live.arm);
			if (live.agency && !kept.get('agency')) kept.set('agency', live.agency);
			if (live.agencyName && !kept.get('agencyName')) kept.set('agencyName', live.agencyName);
			const q = kept.toString();
			landing.query = q ? '?' + q : '';
		} catch (error) {
			/* keep consent landing as-is */
		}
		const mapsPlaceId =
			(window.PlaceAutocomplete && PlaceAutocomplete.mapsPlaceIdOf(stageUrl)) ||
			(window.PlaceAutocomplete && PlaceAutocomplete.mapsPlaceIdOf(urlInput)) ||
			'';
		return JSON.stringify(
			Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, {
				url,
				deviceId: deviceId(),
				runId,
				openedAt: openedAt,
				company: (document.getElementById('hp-note') || { value: '' }).value,
				lang: document.documentElement.lang || 'en',
				pageLang: selectedPageLang(),
				landing,
				turnstileToken: turnstileToken || '',
				...(mapsPlaceId ? { mapsPlaceId, placeId: mapsPlaceId } : {}),
			})
		);
	}

	function paintSoftRunLabels() {
		const label = softLeft == null ? 'Run' : 'Run · ' + softLeft + ' left';
		if (reviewBtn && !activeRun) {
			const base = reviewBtn.getAttribute('data-soft-label') || 'Review';
			// Free previews never pay for a bulk review, so their count would read as runs the batch can use.
			const bulk = window.QAReviewBatch && QAReviewBatch.mode() === 'many';
			reviewBtn.textContent = softLeft == null || bulk ? base : 'Run · ' + softLeft + ' left';
			if (!reviewBtn.getAttribute('data-soft-label')) reviewBtn.setAttribute('data-soft-label', base);
		}
		const heroBtn = stageStart && stageStart.querySelector('button[type="submit"]');
		if (heroBtn && !activeRun) heroBtn.textContent = label;
	}

	function openSoftQuota(body) {
		const box = document.getElementById('soft-quota');
		if (!box) {
			setStatus((body && body.error) || "You've used today's free previews. Sign in for more.", true);
			return;
		}
		const detail = document.getElementById('soft-quota-detail');
		if (detail) detail.textContent = (body && body.error) || "You've used today's free previews. Sign in for more.";
		const signed = !!(body && (body.softSignedIn || body.signIn === false));
		const sign = document.getElementById('soft-quota-signin');
		if (sign) sign.hidden = signed;
		box.hidden = false;
		document.body.classList.add('gate-open');
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('soft_quota_hit', 'URL Review', signed ? 'signed-in' : 'anon');
		if (window.ProductEvents) ProductEvents.paywallViewed('soft_quota');
	}

	function closeSoftQuota() {
		const box = document.getElementById('soft-quota');
		if (box) box.hidden = true;
		document.body.classList.remove('gate-open');
	}
	const softQuotaClose = document.getElementById('soft-quota-close');
	const softQuotaSignin = document.getElementById('soft-quota-signin');
	if (softQuotaClose) softQuotaClose.addEventListener('click', closeSoftQuota);
	if (softQuotaSignin)
		softQuotaSignin.addEventListener('click', () => {
			closeSoftQuota();
			if (window.ReviewAuth) ReviewAuth.focus();
			document.getElementById('intake').scrollIntoView({ block: 'start', behavior: 'smooth' });
		});

	async function runSoftPreview(rawUrl, opts) {
		if (activeRun) return;
		const options = opts || {};
		const runId = hexId();
		activeRun = runId;
		reviewBtn.disabled = true;
		stopBtn.disabled = true;
		const runLog = document.getElementById('run-log');
		runLog.innerHTML = '';
		runLog.classList.add('is-live');
		if (window.ReviewProgress) ReviewProgress.start({ host: rawUrl, pages: 1 });
		setStatus('Previewing the pasted page…', false);
		appendLog('Soft preview: reading only the pasted URL.');
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('soft_run', 'URL Review', signedIn() ? 'signed-in' : 'anon');
		try {
			let token = '';
			try {
				token = await softTurnstileToken(!!options.visibleTurnstile);
			} catch (error) {
				token = '';
			}
			const res = await fetch(runEndpoint() + '/review/preview', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: softPreviewBody(rawUrl, runId, token),
			});
			if (!res.ok) {
				const errBody = await res.json().catch(() => ({}));
				if (errBody.code === 'soft-quota') {
					softLeft = 0;
					softCap = Number(errBody.softCap) || softCap;
					paintSoftRunLabels();
					openSoftQuota(errBody);
					throw Object.assign(new Error(errBody.error || 'Soft preview quota reached.'), { softQuota: true });
				}
				if (errBody.code === 'soft-turnstile' && !options.visibleTurnstile) {
					activeRun = '';
					reviewBtn.disabled = false;
					stopBtn.disabled = true;
					runLog.classList.remove('is-live');
					if (window.ReviewProgress) ReviewProgress.reset();
					return runSoftPreview(rawUrl, { visibleTurnstile: true });
				}
				throw Object.assign(new Error(errBody.error || rc.word('fieldError', 'reviewFailed')), { body: errBody });
			}
			stopBtn.disabled = false;
			const payload = await readStream(res);
			if (!payload || !payload.report) throw new Error(rc.word('fieldError', 'noReport'));
			layer = 'All';
			payload.softPreview = true;
			payload.paid = false;
			if (payload.softLeft != null) softLeft = Number(payload.softLeft);
			if (payload.softCap != null) softCap = Number(payload.softCap);
			paintSoftRunLabels();
			trackBuy('soft_preview_shown', payload.report && payload.report.host);
			if (payload.experimentArm) payload.experimentArm = payload.experimentArm;
			render(payload);
			if (payload.report.id) {
				try {
					const params = new URLSearchParams(location.search || '');
					params.set('report', payload.report.id);
					const meta = buyClickParams();
					if (meta.arm) params.set('arm', meta.arm);
					if (meta.agency) params.set('agency', meta.agency);
					if (meta.agencyName) params.set('agencyName', meta.agencyName);
					const next = location.pathname + '?' + params.toString();
					if (location.pathname + location.search !== next) history.replaceState(null, '', next);
				} catch (error) {
					/* share link still works from the Share control */
				}
			}
			const stopped = payload.report.status === 'stopped';
			if (window.ReviewProgress) ReviewProgress.finish(stopped ? 'stopped' : 'ready');
			setStatus(
				stopped
					? 'Preview stopped. Scores below use what was analyzed before the stop.'
					: 'Preview ready: scores and the top finding stay readable. Unlock for a full site audit.',
				false
			);
			dash.scrollTop = 0;
		} catch (error) {
			if (window.ReviewProgress) ReviewProgress.reset();
			if (!error.softQuota && window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_error', 'URL Review', 'soft-preview');
			if (!error.softQuota)
				setStatus(
					error.message ||
						(window.QAReviewReportCopy
							? QAReviewReportCopy.word('fieldError', 'reviewFailed')
							: 'The preview failed. Try another public URL.'),
					true
				);
		} finally {
			activeRun = '';
			reviewBtn.disabled = false;
			stopBtn.disabled = true;
			runLog.classList.remove('is-live');
			paintSteps();
			paintSoftRunLabels();
		}
	}

	if (stageStart)
		stageStart.addEventListener('submit', (event) => {
			event.preventDefault();
			const value = stageUrl.value
				.trim()
				.replace(/^https?:\/\//i, '')
				.replace(/^\/+/, '');
			if (!value || /\s/.test(value)) {
				stageInvalid(
					window.QAReviewReportCopy
						? QAReviewReportCopy.word('fieldError', 'urlNeeded')
						: 'Enter a public page after https://.'
				);
				stageUrl.focus();
				return;
			}
			stageInvalid('');
			urlInput.value = value;
			urlInput.dispatchEvent(new Event('input', { bubbles: true }));
			if (window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_hero_start', 'URL Review', signedIn() ? 'signed-in' : 'signed-out');
			runSoftPreview(value);
		});

	// Hub / social / hound soft-gate parity (#3533, #4599): ?url=&from=hub|social|hound&lid= auto-runs once.
	(function softFromHub() {
		const params = new URLSearchParams(location.search);
		const from = params.get('from');
		if (from !== 'hub' && from !== 'social' && from !== 'hound') return;
		if (params.get('report') || params.get('live') || params.get('sample') === '1') return;
		const value = ((stageUrl && stageUrl.value) || urlInput.value || '')
			.trim()
			.replace(/^https?:\/\//i, '')
			.replace(/^\/+/, '');
		if (!value || /\s/.test(value) || !/^[a-z0-9.-]+\.[a-z]{2,}(\/[\w./-]*)?$/i.test(value)) return;
		const lid = (params.get('lid') || '').trim();
		if (window.SiteAnalytics) {
			SiteAnalytics.trackEvent('qa_review_hub_soft', 'URL Review', from + (lid ? ':lid' : ''));
			if (lid) SiteAnalytics.trackEvent('hound_preview_opened', 'Hound', lid.slice(0, 36));
		}
		runSoftPreview(value);
	})();

	document.getElementById('theme-toggle').addEventListener('click', () => {
		if (window.SiteTheme && SiteTheme.toggle) SiteTheme.toggle();
	});

	(function serviceFactsToggleAll() {
		const box = document.getElementById('service-facts');
		const btn = document.getElementById('sf-toggle-all');
		if (!box || !btn) return;
		const topics = () => [...box.querySelectorAll('details.sf-topic')];
		const paint = () => {
			const all = topics();
			const open = all.length > 0 && all.every((el) => el.open);
			const src = open ? btn.getAttribute('data-collapse') : btn.getAttribute('data-expand');
			const lang = btn.getAttribute('data-l10n-as') || document.documentElement.lang || 'en';
			const local = (window.SiteGlossary && SiteGlossary.line && SiteGlossary.line(src, lang)) || src;
			btn.textContent = local;
			if (btn.hasAttribute('data-l10n-src')) btn.setAttribute('data-l10n-src', src);
			btn.setAttribute('aria-expanded', open ? 'true' : 'false');
		};
		btn.addEventListener('click', () => {
			const all = topics();
			const open = !(all.length > 0 && all.every((el) => el.open));
			all.forEach((el) => {
				el.open = open;
			});
			paint();
		});
		box.addEventListener(
			'toggle',
			(event) => {
				if (event.target && event.target.classList && event.target.classList.contains('sf-topic')) paint();
			},
			true
		);
		paint();
	})();

	function selectedFrameworks() {
		return [...reviewForm.querySelectorAll('input[name="fw"]:checked')].map((box) => box.value);
	}

	function reviewCents(list, tools) {
		const count = (list || selectedFrameworks()).length + (tools || selectedTools()).length;
		return count ? PRICE * 100 + EXTRA_PRICE * 100 * (count - 1) : 0;
	}

	function reviewUsd(list, tools) {
		return reviewCents(list, tools) / 100;
	}

	function formatUsd(list) {
		const cents = typeof list === 'number' ? Math.round(list * 100) : reviewCents(list);
		const dollars = cents / 100;
		return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
	}

	function payPage() {
		const lang = ((location.pathname.split('/').pop() || '').match(/^qa-review-(es|pt|de|fr|it)\.html$/) || [])[1];
		return lang ? 'qa-review-pay-' + lang + '.html' : 'qa-review-pay.html';
	}

	function payQuery(purpose, extra) {
		const params = new URLSearchParams();
		params.set('purpose', purpose);
		if (purpose === 'report' && current && current.report) {
			params.set('reportId', current.report.id);
			params.set(
				'frameworks',
				(current.frameworks && current.frameworks.length ? current.frameworks : selectedFrameworks()).join(',')
			);
			params.set('tools', selectedTools().join(','));
			if (selectedBundleId) params.set('bundle', selectedBundleId);
		}
		if (purpose === 'new-run') {
			extra = extra || {};
			const list = extra.frameworks && extra.frameworks.length ? extra.frameworks : selectedFrameworks();
			const tools = extra.tools || selectedTools();
			params.set('frameworks', list.join(','));
			params.set('tools', tools.join(','));
			params.set('pages', String(extra.pages || selectedPages()));
			params.set('depth', String(extra.depth || selectedDepth()));
			if (extra.billing) params.set('billing', extra.billing);
			if (extra.pass) params.set('pass', extra.pass);
			if (extra.compareWith) params.set('compareWith', extra.compareWith);
			if (extra.compareWith && extra.competitors > 1) params.set('competitors', String(extra.competitors));
			if (extra.bundle || selectedBundleId) params.set('bundle', extra.bundle || selectedBundleId);
		}
		const coupon = window.ReviewDeal ? ReviewDeal.code() : '';
		if (coupon && (purpose === 'report' || (purpose === 'new-run' && !(extra && extra.pass))))
			params.set('coupon', coupon);
		return payPage() + '?' + params.toString();
	}

	function showDeal(hostId, priceId, body) {
		const shown = !!(window.ReviewDeal && ReviewDeal.render(document.getElementById(hostId), body || {}));
		document.getElementById(priceId).hidden = shown;
		if (shown && window.SiteAnalytics)
			SiteAnalytics.trackEvent('qa_review_deal_shown', 'URL Review', (body && body.discountSource) || 'return');
	}

	function reasonCode() {
		const picked = reviewForm.querySelector('select[name="reasonCode"], input[name="reasonCode"]:checked');
		return picked ? picked.value : '';
	}

	function setReasonCode(code) {
		const select = reviewForm.querySelector('select[name="reasonCode"]');
		if (select) {
			select.value = code || '';
			select.dispatchEvent(new Event('change', { bubbles: true }));
			return;
		}
		const radio = reviewForm.querySelector('input[name="reasonCode"][value="' + code + '"]');
		if (radio) {
			radio.checked = true;
			radio.dispatchEvent(new Event('change', { bubbles: true }));
		}
	}

	function setStatus(text, bad) {
		status.textContent = text;
		status.classList.toggle('bad', !!bad);
	}

	function fieldInput(name) {
		return document.getElementById(
			{
				clientName: 'client-name',
				clientEmail: 'client-email',
				clientUrl: 'client-url',
				redesignUrl: 'redesign-url',
				releaseLabel: 'release-label',
				stagingAttest: 'staging-attest',
				stagingAuth: 'staging-auth',
				baselineUrl: 'staging-baseline-url',
			}[name] || name
		);
	}

	function clearField(name) {
		const error = document.getElementById(name + '-error');
		if (error) {
			error.textContent = '';
			delete error.dataset.local;
		}
		const input = fieldInput(name);
		if (input) input.classList.remove('invalid');
		if (name === 'url') document.getElementById('url-field').classList.remove('invalid');
		if (name === 'clientUrl') document.getElementById('client-url-field').classList.remove('invalid');
		if (name === 'redesignUrl') {
			const field = document.getElementById('redesign-url-field');
			if (field) field.classList.remove('invalid');
		}
		if (name === 'reason') {
			document.getElementById('reasons').classList.remove('invalid');
			const reasonSelect = document.getElementById('reason-code');
			if (reasonSelect) reasonSelect.classList.remove('invalid');
		}
		if (name === 'frameworks') document.getElementById('fw-picker').classList.remove('invalid');
		if (name === 'stagingAttest' || name === 'stagingAuth') {
			const panel = document.getElementById('staging-panel');
			if (panel) panel.classList.remove('invalid');
		}
	}

	function markFields(errors) {
		[
			'name',
			'email',
			'reason',
			'url',
			'frameworks',
			'clientName',
			'clientEmail',
			'clientUrl',
			'redesignUrl',
			'releaseLabel',
			'stagingAttest',
			'stagingAuth',
			'baselineUrl',
		].forEach(clearField);
		(errors || []).forEach((item) => {
			const error = document.getElementById(item.field + '-error');
			if (error && !error.textContent) {
				error.textContent = item.message;
				error.dataset.field = item.field;
				if (item.local) error.dataset.local = '';
			}
			const input = fieldInput(item.field);
			if (input) input.classList.add('invalid');
			if (item.field === 'url') document.getElementById('url-field').classList.add('invalid');
			if (item.field === 'clientUrl') document.getElementById('client-url-field').classList.add('invalid');
			if (item.field === 'redesignUrl') {
				const field = document.getElementById('redesign-url-field');
				if (field) field.classList.add('invalid');
			}
			if (item.field === 'reason') {
				document.getElementById('reasons').classList.add('invalid');
				const reasonSelect = document.getElementById('reason-code');
				if (reasonSelect) reasonSelect.classList.add('invalid');
			}
			if (item.field === 'frameworks') document.getElementById('fw-picker').classList.add('invalid');
			if (item.field === 'stagingAttest' || item.field === 'stagingAuth' || item.field === 'baselineUrl') {
				const panel = document.getElementById('staging-panel');
				if (panel) panel.classList.add('invalid');
			}
			openStepOf(error);
		});
		paintSteps();
	}

	function openStepOf(el) {
		const group = el && el.closest('.req-group');
		if (group && !group.open) group.open = true;
	}

	function clientErrors() {
		const errors = [];
		const name = document.getElementById('name').value.trim();
		const email = document.getElementById('email').value.trim();
		const code = reasonCode();
		const reason = reasonBox.value.trim();
		const host = urlInput.value.trim();
		const say = (id) => window.QAReviewReportCopy.word('fieldError', id);
		if (name.length < 2 || !/\p{L}/u.test(name)) errors.push({ field: 'name', message: say('nameNeeded') });
		if (!/^[a-z0-9._%+\-]+@[a-z0-9](?:[a-z0-9.\-]*[a-z0-9])?\.[a-z]{2,}$/i.test(email) || email.includes('..'))
			errors.push({ field: 'email', message: say('emailNeeded') });
		if (!REASONS.includes(code)) errors.push({ field: 'reason', message: say('reasonPick') });
		if (code === 'other' && reason.length < 8) errors.push({ field: 'reason', message: say('reasonWrite') });
		if (code === 'client') {
			const clientName = document.getElementById('client-name').value.trim();
			const clientEmail = document.getElementById('client-email').value.trim();
			const clientHost = document.getElementById('client-url').value.trim();
			if (clientName.length < 2 || !/\p{L}/u.test(clientName))
				errors.push({ field: 'clientName', message: say('clientNameNeeded') });
			if (
				!/^[a-z0-9._%+\-]+@[a-z0-9](?:[a-z0-9.\-]*[a-z0-9])?\.[a-z]{2,}$/i.test(clientEmail) ||
				clientEmail.includes('..')
			)
				errors.push({ field: 'clientEmail', message: say('clientEmailNeeded') });
			if (!clientHost || /\s/.test(clientHost)) errors.push({ field: 'clientUrl', message: say('clientUrlNeeded') });
		}
		if (code === 'redesign') {
			const redesignHost = (document.getElementById('redesign-url') || { value: '' }).value.trim();
			if (redesignHost && /\s/.test(redesignHost))
				errors.push({ field: 'redesignUrl', message: say('redesignUrlNeeded') });
		}
		if (code === 'own' && ownMailMismatch(email, host)) errors.push({ field: 'email', message: say('ownMailDomain') });
		if (!host || /\s/.test(host)) errors.push({ field: 'url', message: say('urlNeeded') });
		if (!selectedFrameworks().length) errors.push({ field: 'frameworks', message: say('frameworksNeeded') });
		if (window.QAReviewStagingIntake)
			QAReviewStagingIntake.clientErrors(QAReviewStagingIntake.read(document), say).forEach((item) =>
				errors.push(item)
			);
		return errors.map((item) => Object.assign(item, { local: true }));
	}

	function ownMailMismatch(email, host) {
		if (email.indexOf('@') === -1 || !host) return false;
		const mailHost = email.split('@')[1].replace(/^www\./, '');
		const siteHost = host.replace(/^www\./, '').split('/')[0];
		const mailRoot = mailHost.split('.').slice(-2).join('.');
		const siteRoot = siteHost.split('.').slice(-2).join('.');
		return !!(mailRoot && siteRoot && mailRoot.toLowerCase() !== siteRoot.toLowerCase());
	}

	function fwLogo(name) {
		const file = FRAMEWORK_LOGOS[name];
		return file
			? '<img class="fw-logo" src="assets/frameworks/' +
					file +
					'?v=20261021" alt="" width="16" height="16" decoding="async">'
			: '';
	}

	function fwName(name) {
		return '<span class="fw-name" translate="no">' + fwLogo(name) + esc(name) + '</span>';
	}

	function protectNames(root) {
		if (!root) return;
		const nodes = [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			if (!node.parentElement || node.parentElement.closest('script, style, textarea, pre, code, [translate="no"]'))
				continue;
			PRODUCT_PATTERN.lastIndex = 0;
			if (PRODUCT_PATTERN.test(node.nodeValue)) nodes.push(node);
		}
		nodes.forEach((node) => {
			const text = node.nodeValue;
			const parts = document.createDocumentFragment();
			let last = 0;
			let match;
			PRODUCT_PATTERN.lastIndex = 0;
			while ((match = PRODUCT_PATTERN.exec(text))) {
				parts.append(text.slice(last, match.index));
				const span = document.createElement('span');
				span.setAttribute('translate', 'no');
				span.className = 'notranslate';
				span.textContent = match[0];
				parts.append(span);
				last = match.index + match[0].length;
			}
			parts.append(text.slice(last));
			node.replaceWith(parts);
		});
	}

	function esc(value) {
		return String(value == null ? '' : value).replace(
			/[&<>"']/g,
			(ch) =>
				({
					'&': '&amp;',
					'<': '&lt;',
					'>': '&gt;',
					'"': '&quot;',
					"'": '&#39;',
				})[ch]
		);
	}

	// host: the competitor a line belongs to when several run at once; their lines skip the single progress bar.
	function appendLog(text, host) {
		const list = document.getElementById('run-log');
		// Like a terminal: keep following new lines unless the reader has scrolled up.
		const following = list.scrollHeight - list.scrollTop - list.clientHeight < 32;
		const item = document.createElement('li');
		const time = document.createElement('time');
		time.textContent = new Date().toLocaleTimeString();
		const shown = window.ReviewProgress ? ReviewProgress.translate(text) : text;
		if (shown !== text) {
			item.lang = document.documentElement.lang;
			item.setAttribute('translate', 'no');
		}
		item.appendChild(time);
		if (host) {
			const site = document.createElement('b');
			site.className = 'log-host';
			site.setAttribute('translate', 'no');
			site.textContent = host + ' ';
			item.appendChild(site);
		}
		item.appendChild(document.createTextNode(shown));
		list.appendChild(item);
		if (following) list.scrollTop = list.scrollHeight;
		// Compare runs go in parallel, so their host-tagged lines would tangle one meter; a bulk batch runs one at a time.
		if (window.ReviewProgress && (!host || batchPool)) ReviewProgress.line(text);
	}

	function seenBefore(id) {
		return (sessionStorage.getItem(SHOWN_KEY) || '').split(',').filter(Boolean).indexOf(id) !== -1;
	}

	// Same rule as reopenFree in functions/url-review-offers.js: the blurred copy opens again at no charge for 7 days.
	function reopenFree(payload) {
		const until = Date.parse(payload.reopenUntil || '');
		const ran = Date.parse((payload.report && payload.report.fetchedAt) || '');
		return until > Date.now() || Date.now() - ran < REOPEN_FREE_MS;
	}

	function remember(id) {
		const ids = (sessionStorage.getItem(SHOWN_KEY) || '').split(',').filter(Boolean);
		if (ids.indexOf(id) === -1) ids.push(id);
		sessionStorage.setItem(SHOWN_KEY, ids.join(','));
	}

	// Headings, controls, scores and the notes that explain the blur stay readable on an unpaid report.
	// .finding-teaser is the top gap shared links keep in the clear (#3477); .case-sample is the whole top case.
	const FADE_CLEAR =
		'h1, h2, h3, h4, th, button, label, input, select, textarea, script, style, svg, time, .filters, .fade-line, #kpis, #paid-line, #compare-ask, #rivals > p, .rivals-kind, .rivals-pick, .rivals-add, #case-note, #alarm-note, #tool-note, #unlock-offer, .case-sample, .case-verified, .finding-teaser, #report-index';
	// A bought fix list opens the scores and findings; the cases, signals and fix kit stay blurred.
	const FIX_OPEN =
		'#exec, #health, #fix-first, #browser-pass, #previews, #geo, #analytics, #seo, #site-graph, #security, #findings';

	function applyCopyMode(paid) {
		document.body.classList.toggle('preview-copy', !paid);
		document.body.classList.toggle('paid-copy', !!paid);
		const report = document.getElementById('report');
		if (paid) thawSections(report);
		else fadeSections(report);
	}

	// Where the readable opening of a line ends. The page blurs from here and the TXT and JSON files cut here.
	function fadeCut(raw) {
		// A locked preview from the server starts each hidden word with U+2060.
		const hidden = raw.indexOf('\u2060');
		if (hidden !== -1) return hidden;
		if (raw.trim().split(/\s+/).length < 4) return raw.length;
		const mark = raw.search(/[.!?](\s|$)/);
		let cut = mark === -1 ? Math.max(28, Math.floor(raw.length * 0.36)) : mark + 1;
		if (cut > raw.length - 12) cut = Math.max(16, Math.floor(raw.length * 0.42));
		return Math.min(cut, raw.length);
	}

	function clipText(text) {
		const raw = String(text || '');
		const cut = fadeCut(raw);
		return cut >= raw.length ? raw : raw.slice(0, cut).trimEnd() + ' …';
	}

	function clipDeep(value) {
		if (typeof value === 'string') return clipText(value);
		if (Array.isArray(value)) return value.map(clipDeep);
		if (value && typeof value === 'object') {
			const out = {};
			Object.keys(value).forEach((key) => {
				out[key] = clipDeep(value[key]);
			});
			return out;
		}
		return value;
	}

	function fadeSections(root, force) {
		if (!root || (!force && !document.body.classList.contains('preview-copy'))) return;
		const nodes = [];
		const fixOpen = document.body.classList.contains('fix-open');
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			const hidden = node.nodeValue.indexOf('\u2060') !== -1;
			if (
				!node.parentElement ||
				node.parentElement.closest(hidden ? '.fade-line, script, style, textarea' : FADE_CLEAR)
			)
				continue;
			if (fixOpen && node.parentElement.closest(FIX_OPEN)) continue;
			if (fadeCut(node.nodeValue) < node.nodeValue.length) nodes.push(node);
		}
		nodes.forEach((node) => {
			const box = document.createElement('template');
			box.innerHTML = fadeText(node.nodeValue, false);
			node.replaceWith(box.content);
		});
	}

	function thawSections(root) {
		if (!root) return;
		root.querySelectorAll('.fade-line').forEach((line) => line.replaceWith(document.createTextNode(line.textContent)));
		root.normalize();
	}

	function cveLinks(text) {
		return esc(text).replace(
			/\bCVE-\d{4}-\d{4,7}\b/g,
			(id) =>
				'<a class="notranslate" translate="no" href="https://www.cve.org/CVERecord?id=' +
				id +
				'" target="_blank" rel="noopener noreferrer">' +
				id +
				'</a>'
		);
	}
	function fadeText(text, paid) {
		const raw = String(text || '');
		if (paid) return cveLinks(raw);
		const cut = fadeCut(raw);
		if (cut >= raw.length) return cveLinks(raw);
		const parts = raw.slice(cut).split(/(\s+)/);
		let seen = 0;
		const total = parts.filter((part) => /\S/.test(part)).length || 1;
		const faded = parts
			.map((part) => {
				if (!/\S/.test(part)) return esc(part);
				seen += 1;
				const blur = (0.35 + (seen / total) * 7.6).toFixed(2);
				return '<span class="case-fade" style="--fade:' + blur + 'px">' + esc(part) + '</span>';
			})
			.join('');
		return '<span class="fade-line">' + cveLinks(raw.slice(0, cut)) + faded + '</span>';
	}

	function addonPaid(name, id) {
		return !!(
			current &&
			current.report &&
			current.report.id === id &&
			Array.isArray(current.addons) &&
			current.addons.indexOf(name) !== -1
		);
	}

	function savedPaid(key, id) {
		try {
			const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
			return !!(saved && saved.paid && saved.reportId === id);
		} catch (error) {
			return false;
		}
	}

	function fixListOpen(id) {
		if (!current || !current.report || current.report.id !== id) return false;
		return current.paid === true || current.free === true || addonPaid('fixlist', id) || savedPaid(FIXLIST_KEY, id);
	}

	function localFixPackOpen(id) {
		if (!current || !current.report || current.report.id !== id) return false;
		return (
			current.paid === true ||
			current.free === true ||
			addonPaid('local-fixpack', id) ||
			savedPaid(LOCAL_FIXPACK_KEY, id)
		);
	}

	function alertsOpen(id) {
		if (addonPaid('alerts', id)) return true;
		try {
			const saved = JSON.parse(sessionStorage.getItem('qa-review-alerts') || 'null');
			return !!(saved && saved.paid && saved.reportId === id);
		} catch (error) {
			return false;
		}
	}

	function credentialOpen(id) {
		if (addonPaid('credentials', id)) return true;
		try {
			const saved = JSON.parse(sessionStorage.getItem('qa-review-credential') || 'null');
			return !!(saved && saved.paid && saved.reportId === id);
		} catch (error) {
			return false;
		}
	}

	let toolChoice = null;

	function selectedTools() {
		const boxes = document.querySelectorAll('#tools input[name="tool"]');
		if (boxes.length) return [...boxes].filter((box) => box.checked).map((box) => box.value);
		if (toolChoice) return [...toolChoice];
		return ((current && current.report && current.report.tools) || [])
			.map((item) => item.name)
			.filter((name) => TOOLS.includes(name));
	}

	function paintTools(report, opts) {
		const block = document.getElementById('tool-block');
		const list = document.getElementById('tools');
		if (!block || !list) return;
		const tools = (report.tools || []).filter((item) => TOOLS.includes(item.name));
		block.hidden = tools.length === 0;
		// Soft preview must not tick tools into the Unlock crawl form (#3478).
		if (opts && opts.softPreview) toolChoice = new Set();
		list.innerHTML = tools
			.map((item) => {
				const on = !toolChoice || toolChoice.has(item.name);
				return (
					'<li><label><input type="checkbox" name="tool" value="' +
					esc(item.name) +
					'"' +
					(on ? ' checked' : '') +
					'> <strong>' +
					esc(item.name) +
					'</strong></label><p class="muted">' +
					esc(item.why) +
					'</p></li>'
				);
			})
			.join('');
		list.onchange = () => {
			toolChoice = new Set(selectedTools());
			paintTags();
		};
		paintTags();
	}

	// A staging review carries its STAGING / PRE-PROD mark above the report, in print as well (#4713).
	function paintStagingMark(report) {
		const reportRoot = document.getElementById('report');
		if (reportRoot) {
			if (report && report.staging) reportRoot.dataset.staging = '1';
			else delete reportRoot.dataset.staging;
		}
		const modal = dash && dash.querySelector('.dash-modal');
		if (!modal) return;
		let mark = modal.querySelector('.staging-mark');
		const origin = report && report.staging && report.staging.origin;
		if (!origin) {
			if (mark) mark.remove();
			return;
		}
		if (!mark) {
			mark = document.createElement('p');
			mark.className = 'staging-mark';
			mark.setAttribute('role', 'note');
			mark.setAttribute('translate', 'no');
			mark.style.cssText =
				'margin:0 0 12px;padding:6px 12px;border:2px solid #b3261e;border-radius:6px;color:#b3261e;font-weight:700;letter-spacing:.12em;text-align:center';
			const toolbar = modal.querySelector('.report-toolbar');
			modal.insertBefore(mark, toolbar ? toolbar.nextSibling : modal.firstChild);
		}
		mark.textContent = 'STAGING / PRE-PROD · ' + origin;
	}

	function paintStagingParity(report) {
		const modal = dash && dash.querySelector('.dash-modal');
		if (!modal) return;
		let box = modal.querySelector('.staging-parity');
		const parity = report && report.stagingParity;
		if (!parity || !parity.baselineUrl) {
			if (box) box.remove();
			return;
		}
		if (!box) {
			box = document.createElement('section');
			box.className = 'staging-parity';
			box.setAttribute('role', 'note');
			box.style.cssText =
				'margin:0 0 14px;padding:10px 12px;border:1px solid #5c5c5c;border-radius:8px;font-size:.92rem';
			const mark = modal.querySelector('.staging-mark');
			modal.insertBefore(box, mark ? mark.nextSibling : modal.querySelector('.report-toolbar'));
		}
		const rows = parity.regressions || [];
		const title = rc.t(parity.ok ? 'stagingParityOk' : 'stagingParityDiff', { baseline: parity.baselineUrl });
		const list =
			rows.length === 0
				? '<p class="muted">' + esc(rc.t('stagingParityNone')) + '</p>'
				: '<ul>' +
					rows.map((item) => '<li><strong>' + esc(item.kind) + '</strong> ' + esc(item.detail) + '</li>').join('') +
					'</ul>';
		box.innerHTML = '<h3 style="margin:0 0 6px;font-size:.95rem">' + esc(title) + '</h3>' + list;
	}

	function paintAlarm(report, open) {
		const box = slot('alarm');
		const list = slot('alarm-list');
		const alerts = report.alerts || [];
		if (!box || !list) return;
		box.hidden = alerts.length === 0;
		slot('alarm-note').textContent = alerts.length ? rc.t(open ? 'alarmNoteOpen' : 'alarmNote') : '';
		const opener = slot('alarm-open');
		if (opener) opener.hidden = open || alerts.length === 0;
		list.innerHTML = alerts
			.map(
				(item) =>
					'<li><span class="alarm-kicker">' +
					(LINE_LEVEL[item.level] ? lineFace(LINE_LEVEL[item.level], 16) : '') +
					esc(rc.word('alertLevel', item.level, item.level)) +
					' · ' +
					esc(item.id) +
					'</span><strong>' +
					fadeText(item.title, open) +
					'</strong><p>' +
					fadeText(item.detail, open) +
					'</p></li>'
			)
			.join('');
	}

	function paintMentions(report) {
		const list = slot('mentions');
		if (!list) return;
		const mentions = report.mentions || [];
		list.innerHTML = mentions.length
			? mentions
					.map(
						(item) =>
							'<li><span class="mention-tone">' +
							esc(rc.word('mentionTone', item.tone || 'Mention')) +
							'</span> <a href="' +
							esc(item.href) +
							'" target="_blank" rel="noopener noreferrer">' +
							esc(item.title) +
							'</a></li>'
					)
					.join('')
			: '<li class="muted">' + esc(rc.t('mentionsNone')) + '</li>';
	}

	// The walkthrough call (#1971): book.html with this report, in the page language.
	function paintCall(report, sample) {
		const box = document.getElementById('report-call');
		if (!box) return;
		box.hidden = Boolean(sample) || !report || !report.id;
		if (box.hidden) return;
		const query = new URLSearchParams({
			type: 'walkthrough',
			lang: String(document.documentElement.lang || 'en').slice(0, 2),
			review: report.id,
			utm_source: 'qa-review',
			utm_campaign: 'report',
		});
		if (report.host) query.set('host', report.host);
		document.getElementById('report-call-link').href = 'book.html?' + query.toString();
	}

	function paintCredential(payload) {
		const box = document.getElementById('credential-run');
		if (!box) return;
		const report = payload.report || {};
		const asked = payload.reasonCode === 'credentials';
		box.hidden = !asked;
		if (!asked) return;
		const free = payload.free === true;
		const open = free || credentialOpen(report.id);
		document.getElementById('credential-run-copy').textContent = free
			? 'The signed-in run is included for this address. This page still does not take the password. Ask for the run at qa@carlosandmunoz.com when you are ready to share the login through a channel QA-lab names.'
			: open
				? 'Payment for the signed-in run is confirmed on this browser. This page still does not take the password. Ask for the run at qa@carlosandmunoz.com when you are ready to share the login through a channel QA-lab names.'
				: 'This page does not take the password. The signed-in run waits until it is paid. The amount is shown then.';
		document.getElementById('credential-open').hidden = open;
	}

	function paintVisuals(report, paid) {
		const pages = report.pages || [];
		const obs = report.observed || {};
		const headers = obs.headers || {};
		const sig = obs.signals || {};
		const maxMs = Math.max.apply(null, pages.map((page) => page.ms || 0).concat([1]));
		const times =
			pages
				.slice(0, slotRoot ? pages.length : 10)
				.map((page) => {
					const width = Math.max(4, Math.round(((page.ms || 0) / maxMs) * 100));
					const label = String(page.path || '/').slice(0, 28);
					return (
						'<div class="meter"><span>' +
						esc(label) +
						'</span><div class="track"><i style="width:' +
						width +
						'%"></i></div><span>' +
						esc(page.ms || 0) +
						' ms</span></div>'
					);
				})
				.join('') || '<p class="muted">' + esc(rc.t('visNoTimes')) + '</p>';
		const checks = [
			['https', 'HTTPS', true],
			['hsts', 'HSTS', !!headers.hsts],
			['csp', 'CSP', !!headers.csp],
			['nosniff', 'nosniff', !!headers.nosniff],
			[
				'frame',
				rc.t('markFrame'),
				(!!headers.frame && !/allow-from/i.test(headers.frame)) || /frame-ancestors/i.test(headers.csp || ''),
			],
			['referrer', rc.t('markReferrer'), !!headers.referrer],
			['lang', rc.t('markLang'), !!obs.lang],
			['viewport', 'Viewport', !!sig.viewport],
		];
		const ticks = checks
			.map(
				([mark, label, on]) =>
					'<div class="tick ' +
					(on ? 'on' : 'off') +
					'" data-mark="' +
					mark +
					'"><b>' +
					esc(rc.t(on ? 'visPresent' : 'visMissing')) +
					'</b>' +
					esc(label) +
					'</div>'
			)
			.join('');
		const groups = {};
		(report.technologies || []).forEach((item) => {
			const name = item.group || 'Other';
			groups[name] = (groups[name] || 0) + 1;
		});
		const groupEntries = Object.entries(groups);
		const groupMax = Math.max.apply(null, groupEntries.map((pair) => pair[1]).concat([1]));
		const groupBars = groupEntries.length
			? groupEntries
					.map(
						([name, count]) =>
							'<div class="meter"><span>' +
							esc(rc.word('techGroup', name, name)) +
							'</span><div class="track"><i style="width:' +
							Math.round((count / groupMax) * 100) +
							'%"></i></div><span>' +
							count +
							'</span></div>'
					)
					.join('')
			: '<p class="muted">' + esc(rc.t('visNoTech')) + '</p>';
		const ranked = ((report.insights && report.insights.findings) || [])
			.filter((item) => item.rank && item.fix)
			.slice(0, 3)
			.map((item) => [said(item, 'title'), said(item, 'fix'), true]);
		const advice = ranked.slice();
		const tip = (key, vars) => [rc.t(key), rc.t(key + 'Body', vars), false, key];
		if (!ranked.length && !headers.hsts) advice.push(tip('adHsts'));
		if (!ranked.length && !headers.csp) advice.push(tip('adCsp'));
		if (!ranked.length && (obs.missingAlt || 0) > 0) advice.push(tip('adAlt', { n: obs.missingAlt }));
		if (!ranked.length && !obs.lang) advice.push(tip('adLang'));
		if (!ranked.length && (obs.scripts || 0) > 12) advice.push(tip('adScripts', { n: obs.scripts }));
		if (!ranked.length && (obs.ms || 0) > 800) advice.push(tip('adFirst', { ms: obs.ms }));
		if (!advice.length) advice.push(tip('adPlan'));
		advice.push(tip('adSnap'));
		const adviceHtml = advice
			.slice(0, slotRoot ? advice.length : 4)
			.map(
				([title, body, finding, key]) =>
					'<article' +
					(key === 'adSnap' ? ' data-advice="snapshot"' : '') +
					'><strong>' +
					esc(title) +
					'</strong><span>' +
					(finding ? fadeText(body, paid) : esc(body)) +
					'</span></article>'
			)
			.join('');
		slot('report-visuals').innerHTML =
			'<article class="card" data-card="speed"><h2>' +
			esc(rc.t('visTimes')) +
			'</h2><p class="muted" data-note>' +
			esc(rc.t('visTimesNote')) +
			'</p>' +
			times +
			'</article>' +
			'<article class="card" data-card="marks"><h2>' +
			esc(rc.t('visMarks')) +
			'</h2><div class="ticks">' +
			ticks +
			'</div></article>' +
			'<article class="card" data-card="tech"><h2>' +
			esc(rc.t('visTech')) +
			'</h2>' +
			groupBars +
			'</article>' +
			'<article class="card" data-card="practices"><h2>' +
			esc(rc.t('visAdvice')) +
			'</h2><div class="advice">' +
			adviceHtml +
			'</div></article>';
		const when = report.fetchedAt ? new Date(report.fetchedAt).toLocaleString(rc.lang) : '';
		const brand = current && current.branding;
		const coverLogo = brand && brand.logoDataUrl ? brand.logoDataUrl : DEFAULT_MARK;
		const coverKicker =
			brand && brand.companyName
				? esc(brand.companyName) + ' <span class="muted">· ' + esc(QA_BYLINE) + '</span>'
				: 'QA-lab URL Review';
		slot('report-cover').innerHTML =
			'<div><img class="cover-logo" src="' +
			esc(coverLogo) +
			'" alt=""><p class="report-kicker">' +
			coverKicker +
			'</p><h2>' +
			(report.host ? esc(report.host).replace(/\./g, '.<wbr>') : esc(rc.t('dashTitle'))) +
			'</h2><p class="muted">' +
			esc(when) +
			'</p>' +
			(report.signature ? '<p class="sign-line">' + esc(report.signature.mark) + '</p>' : '') +
			'</div>' +
			'<div><p class="report-kicker">' +
			esc(rc.t('coverCases', { n: (report.counts && report.counts.cases) || 0 })) +
			'</p><p>' +
			esc(rc.t(report.status === 'stopped' ? 'coverStatementStopped' : 'coverStatement')) +
			'</p></div>';
		if (!slotRoot) document.getElementById('print-mark').textContent = '';
		if (!slotRoot) applyLiveBrand(brand);
	}

	// Agency live white-label (#3494): toolbar logo + paid-line match the PDF co-brand defaults.
	// Soft-preview prospect brand (#4651) may use logoUrl (favicon) when no data URL is stored.
	function applyLiveBrand(brand) {
		const logo = dash.querySelector('.report-toolbar .logo');
		if (logo) {
			logo.src = brand && brand.logoDataUrl ? brand.logoDataUrl : brand && brand.logoUrl ? brand.logoUrl : DEFAULT_MARK;
			logo.alt = brand && brand.companyName ? brand.companyName : '';
			logo.onerror = () => {
				if (logo.src !== DEFAULT_MARK) logo.src = DEFAULT_MARK;
			};
		}
		const paidLine = document.getElementById('paid-line');
		if (paidLine) {
			paidLine.textContent =
				brand && brand.companyName
					? brand.prospect
						? 'Prepared for ' + brand.companyName + ' · ' + QA_BYLINE + ' URL Review'
						: brand.companyName + ' · ' + QA_BYLINE + ' URL Review'
					: PAID_LINE;
		}
		paintClientSeesToggle(brand);
	}

	function paintClientSeesToggle(brand) {
		let row = document.getElementById('client-sees-toggle');
		if (
			!(
				brand &&
				brand.companyName &&
				current &&
				(current.softPreview || (current.report && current.report.softPreview))
			)
		) {
			if (row) row.hidden = true;
			return;
		}
		if (!row) {
			row = document.createElement('label');
			row.id = 'client-sees-toggle';
			row.className = 'client-sees-toggle';
			row.innerHTML = '<input type="checkbox" id="client-sees-check"> <span>Your client sees this</span>';
			const toolbar = dash.querySelector('.report-toolbar');
			if (toolbar) toolbar.appendChild(row);
			else return;
			row.querySelector('input').addEventListener('change', (event) => {
				dash.classList.toggle('client-sees', !!event.target.checked);
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent('buy_click_client_sees', 'URL Review', event.target.checked ? 'on' : 'off');
			});
		}
		row.hidden = false;
	}

	function buyClickParams() {
		try {
			const params = new URLSearchParams(location.search || '');
			return {
				arm: String(params.get('arm') || params.get('utm_campaign') || '')
					.replace(/[^A-Za-z0-9._~-]/g, '')
					.slice(0, 40),
				agency: String(params.get('agency') || '')
					.toLowerCase()
					.replace(/^https?:\/\//, '')
					.replace(/^www\./, '')
					.split('/')[0]
					.replace(/[^a-z0-9.-]/g, '')
					.slice(0, 80),
				agencyName: String(params.get('agencyName') || '')
					.replace(/[^\p{L}\p{N} .,&'-]/gu, '')
					.trim()
					.slice(0, 80),
			};
		} catch (error) {
			return { arm: '', agency: '', agencyName: '' };
		}
	}

	function trackBuy(eventName, label) {
		const meta = buyClickParams();
		const tag = [meta.arm || 'control', label || ''].filter(Boolean).join(':');
		if (window.SiteAnalytics) SiteAnalytics.trackEvent(eventName, 'URL Review', tag.slice(0, 100));
	}

	const cc = window.QAReviewCompareCopy;
	const rc = window.QAReviewReportCopy;
	const fc = window.QAReviewFindingsCopy || { translated: false, line: (message, fallback) => fallback };
	// Reports saved before axe titles carried an id are read by the finding key.
	const axeTitle = (item) => (/^ax-/.test(item.key || '') ? { id: 'ax-title.' + item.key.slice(3) } : null);
	const said = (item, part) =>
		fc.line((item.msg && item.msg[part]) || (part === 'title' ? axeTitle(item) : null), item[part]);
	// A title still in the server's English is marked so the browser can translate it.
	const titleLang = (item) => (said(item, 'title') === item.title ? ' translate="yes" lang="en"' : '');
	const VERDICT_LABEL = {
		fail: cc.verdict('fail'),
		risk: cc.verdict('risk'),
		pass: cc.verdict('pass'),
		person: cc.verdict('person'),
	};
	const historyKit = window.QAReviewHistory;
	const AREA_NOTE = {};
	['SEO', 'GEO', 'Analytics', 'Security', 'Accessibility', 'Performance'].forEach((name) => {
		AREA_NOTE[name] = cc.areaNote(name);
	});
	// Faces (#3826): built by scripts/faces/build.mjs; the page theme picks one of the pair.
	const FACE_V = '20261119';
	const FACE_AREA = {
		SEO: 'seo',
		GEO: 'ai',
		Analytics: 'analytics',
		Security: 'sec',
		Accessibility: 'a11y',
		Performance: 'perf',
	};
	const faceImgs = (id, size) =>
		['', '-light']
			.map(
				(theme) =>
					'<img class="face face' +
					(theme || '-dark') +
					'" src="assets/faces/badge/' +
					id +
					theme +
					'.svg?v=' +
					FACE_V +
					'" alt="" width="' +
					size +
					'" height="' +
					size +
					'" loading="lazy" decoding="async">'
			)
			.join('');
	const areaFace = (area) => (FACE_AREA[area] ? faceImgs(FACE_AREA[area], 14) : '');
	// Line-light faces (#3826 cyber kinds; #4970 non-cyber lanes). Synced in functions/url-review-desk.js; tests/unit/check-faces.test.js.
	const LINE_KIND = {
		'known-exploit-software': 'exploit',
		'c2-indicator': 'malware',
		'phishing-host': 'phishing',
		'malware-host': 'malware',
		'hacked-spam': 'hack',
		cloaking: 'hack',
		'exposed-secret': 'exposed',
		lookalike: 'lookalike',
		'mail-blocklist': 'spam',
		'outdated-cms': 'exploit',
		'breach-news': 'history',
		'cert-anomaly': 'lookalike',
		'ransomware-news': 'ransomware',
		'attack-trend': 'cybermap',
		'ddos-context': 'ddos',
		seo: 'seo',
		geo: 'geo',
		perf: 'perf',
		forms: 'forms',
		privacy: 'privacy',
		media: 'media',
	};
	const LINE_LEVEL = { critical: 'lvl-critical', high: 'lvl-high', watch: 'lvl-watch', info: 'lvl-info' };
	const lineFace = (id, size) =>
		'<img class="face face-line" src="assets/faces/line/' +
		id +
		'.svg?v=' +
		FACE_V +
		'" alt="" width="' +
		size +
		'" height="' +
		size +
		'" loading="lazy" decoding="async">';
	let findingFilter = { area: 'All', verdict: 'open' };

	// The section painters draw into the report on this page, or, while slotRoot is set, into one column
	// of the many-URL comparison (js/qa-review-multi.js), where each section is a [data-slot] cell.
	let slotRoot = null;

	function slot(id, root) {
		const at = root || slotRoot;
		return at ? at.querySelector('[data-slot="' + id + '"]') : document.getElementById(id);
	}

	// A list longer than its cap shows the first items, then a button that opens the rest in place. Print keeps the cap.
	// A note in a comparison column stops at two, so a large site's column stays as short as the others.
	function moreList(items, sep, cap) {
		const max = cap || 6;
		const shown = items.slice(0, max).map(esc).join(sep);
		if (items.length <= max) return shown;
		return (
			shown +
			'<span class="list-rest" hidden>' +
			sep +
			items.slice(max).map(esc).join(sep) +
			'</span><span class="list-dots"> …</span> ' +
			'<button type="button" class="list-more no-print" aria-expanded="false" data-n="' +
			items.length +
			'">' +
			esc(rc.t('listAll', { n: items.length })) +
			'</button>'
		);
	}
	function listLine(key, items, cap) {
		return esc(rc.t(key, { list: '{list}' })).replace('{list}', () => moreList(items, ', ', slotRoot ? 2 : cap));
	}
	document.addEventListener('click', (event) => {
		const button = event.target.closest && event.target.closest('.list-more');
		if (!button) return;
		const open = button.getAttribute('aria-expanded') !== 'true';
		button.setAttribute('aria-expanded', String(open));
		button.parentElement.querySelectorAll(':scope > .list-rest').forEach((rest) => {
			rest.hidden = !open;
		});
		button.parentElement.querySelectorAll(':scope > .list-dots').forEach((dots) => {
			dots.hidden = open;
		});
		button.textContent = open ? rc.t('listFewer') : rc.t('listAll', { n: button.dataset.n });
	});

	function inSlot(root, paint) {
		const before = { root: slotRoot, current };
		slotRoot = root;
		if (root) current = root.payload;
		try {
			paint();
		} finally {
			slotRoot = before.root;
			current = before.current;
		}
	}

	function foundCount(limits) {
		const count = Number(limits && limits.pagesFound) || 0;
		return count ? count + (limits.pagesFoundPartial ? '+' : '') : '';
	}

	function gradeOf(score) {
		if (score >= 90) return 'A';
		if (score >= 80) return 'B';
		if (score >= 70) return 'C';
		if (score >= 55) return 'D';
		return 'F';
	}

	function scoreColor(score) {
		if (score >= 80) return 'var(--green)';
		if (score >= 55) return 'var(--amber)';
		return 'var(--red)';
	}

	const CONFIDENCE_TIERS = ['confirmed', 'likely', 'heuristic'];

	function confidenceBadge(verdict, confidence) {
		if ((verdict !== 'fail' && verdict !== 'risk') || CONFIDENCE_TIERS.indexOf(confidence) === -1) return '';
		const label = rc.word('confidence', confidence);
		return (
			'<span class="badge conf conf-' +
			esc(confidence) +
			'" title="' +
			esc(rc.t('confidenceTip', { tier: label })) +
			'">' +
			esc(label) +
			'</span>'
		);
	}

	function verdictBadge(verdict, severity, confidence) {
		if (!verdict) return '<span class="badge">' + esc(rc.t('caseProposed')) + '</span>';
		return (
			'<span class="badge v-' +
			esc(verdict) +
			'">' +
			esc(VERDICT_LABEL[verdict] || verdict) +
			'</span>' +
			(severity && severity !== 'info' ? '<span class="badge">' + esc(rc.word('severity', severity)) + '</span>' : '') +
			confidenceBadge(verdict, confidence)
		);
	}

	function domainFeedbackSets() {
		return {
			muted: new Set((current && current.mutedRules) || []),
			wontFix: new Set((current && current.wontFixRules) || []),
		};
	}

	function findingMuted(item) {
		const key = item && item.key;
		return !!(key && domainFeedbackSets().muted.has(key));
	}

	function feedbackBtn(type, label, on) {
		return (
			'<button type="button" class="btn btn-ghost' +
			(on ? ' on' : '') +
			'" data-feedback="' +
			esc(type) +
			'">' +
			esc(label) +
			'</button>'
		);
	}

	function feedbackRow(item) {
		if (item.verdict !== 'fail' && item.verdict !== 'risk') return '';
		const sets = domainFeedbackSets();
		const rule = item.key || '';
		return (
			'<p class="meta-line finding-feedback" data-rule="' +
			esc(rule) +
			'"><span>' +
			esc(rc.t('fbAsk')) +
			'</span> ' +
			feedbackBtn('false_positive', rc.t('fbFalse'), false) +
			' ' +
			feedbackBtn('helpful', rc.t('fbHelpful'), false) +
			' ' +
			feedbackBtn('wont_fix', rc.t('fbWontFix'), sets.wontFix.has(rule)) +
			' ' +
			feedbackBtn('mute', rc.t('fbMute'), sets.muted.has(rule)) +
			'<span class="fb-msg" role="status"></span></p>'
		);
	}

	function refreshFindingViews() {
		if (!current || !current.report || !current.report.insights) return;
		const open = fixListOpen(current.report.id);
		const readable = current.paid || open;
		paintFixQueue(current.report.insights);
		paintFixFirst(current.report.insights, readable);
		paintFindings(current.report.insights, readable);
	}

	function rememberDomainFeedback(ruleId, type) {
		if (!current || !ruleId) return;
		if (type === 'mute') {
			current.mutedRules = current.mutedRules || [];
			if (current.mutedRules.indexOf(ruleId) === -1) current.mutedRules.push(ruleId);
		}
		if (type === 'wont_fix') {
			current.wontFixRules = current.wontFixRules || [];
			if (current.wontFixRules.indexOf(ruleId) === -1) current.wontFixRules.push(ruleId);
		}
	}

	async function sendFindingFeedback(button) {
		const row = button.closest('.finding-feedback');
		const msg = row && row.querySelector('.fb-msg');
		const report = current && current.report;
		if (!row || !msg || !report || !report.id) return;
		if (!window.ReviewAuth || !ReviewAuth.signedIn()) {
			msg.textContent = rc.t('fbSignIn');
			if (window.ReviewAuth) ReviewAuth.focus();
			return;
		}
		row.querySelectorAll('button').forEach((node) => {
			node.disabled = true;
		});
		try {
			const res = await fetch(endpoint() + '/finding-feedback', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(
					Object.assign(
						{
							reportId: report.id,
							ruleId: row.getAttribute('data-rule'),
							feedbackType: button.getAttribute('data-feedback'),
							lang: document.documentElement.lang,
						},
						ReviewAuth.proof()
					)
				),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error || rc.t('csatError'));
			row.querySelectorAll('button').forEach((node) => {
				node.classList.toggle('on', node === button);
			});
			msg.textContent = rc.t('fbThanks');
			const ruleId = row.getAttribute('data-rule');
			const feedbackType = button.getAttribute('data-feedback');
			rememberDomainFeedback(ruleId, feedbackType);
			if (feedbackType === 'mute') refreshFindingViews();
			if (window.ProductEvents)
				ProductEvents.findingFeedback(ruleId, feedbackType, {
					reportId: report.id,
				});
		} catch (error) {
			msg.textContent = error.message || rc.t('csatError');
		}
		row.querySelectorAll('button').forEach((node) => {
			node.disabled = false;
		});
	}

	function setInsightsVisible(on) {
		if (slotRoot) return;
		document.querySelectorAll('[data-insight]').forEach((node) => {
			node.hidden = !on;
		});
	}

	// The server writes the summary in English; a translated page rebuilds the warnings, the score sentence and "Fix first".
	// A warning without a line here stays English, and "Fix first" is left out when the top finding's title has none.
	function healthSummary(ins) {
		const raw = String(ins.summary || '');
		const score = ins.score;
		const said = raw.match(/^(.*?)(\S+) scores \d+ out of 100 /);
		if (rc.english || !score || !said) return raw;
		const totals = score.totals || {};
		const warned = said[1] && fc.warnings ? fc.warnings(ins.warningMsgs, said[1]) : null;
		const top =
			/ Fix first: /.test(raw) && fc.fixFirst
				? fc.fixFirst((ins.findings || []).find((item) => item.rank === 1))
				: null;
		return (
			(warned ? warned + ' ' : said[1]) +
			rc.t('summary', {
				host: said[2],
				overall: score.overall || 0,
				grade: score.grade || gradeOf(score.overall || 0),
				fail: totals.fail || 0,
				risk: totals.risk || 0,
				pass: totals.pass || 0,
			}) +
			(top ? ' ' + top : '')
		);
	}

	// Paid/unlocked owned reports only — never soft preview or anonymous share (#3483 D3).
	function runHistory(report, paid) {
		if (!paid || !report || !report.history) return null;
		if ((current && current.softPreview) || report.softPreview || report.preview) return null;
		return report.history;
	}

	function deltaBadge(history) {
		if (!history) return '';
		const change = history.now - history.before;
		const cls = change > 0 ? 'up' : change < 0 ? 'down' : '';
		const signed = (change > 0 ? '+' : '') + change;
		return (
			'<span class="delta-badge" title="' +
			esc(rc.t('delta')) +
			'">' +
			'<span class="delta ' +
			cls +
			'">' +
			signed +
			'</span>' +
			'<span class="delta-count">' +
			esc(rc.t('deltaFixed', { n: history.fixedCount || 0 })) +
			'</span>' +
			'<span class="delta-count">' +
			esc(rc.t('deltaNew', { n: history.freshCount || 0 })) +
			'</span></span>'
		);
	}

	function outcomesHealthStrip(ins) {
		const pack = ins && ins.outcomes;
		if (!Array.isArray(pack) || !pack.length) return '';
		const chips = pack
			.map((row) => {
				if (!row || !row.label) return '';
				const open = Number(row.open) || 0;
				const cta = row.primaryCta && row.primaryCta.text ? String(row.primaryCta.text) : '';
				const tip = cta ? ' title="' + esc(cta) + '"' : '';
				return (
					'<span class="vchip o-outcome"' +
					tip +
					'><b>' +
					open +
					'</b>' +
					esc(row.label) +
					' · ' +
					esc(rc.t('outcomesOpen', { n: open })) +
					'</span>'
				);
			})
			.filter(Boolean)
			.join('');
		if (!chips) return '';
		return (
			'<div class="verdict-chips outcome-strip" aria-label="' + esc(rc.t('outcomesTitle')) + '">' + chips + '</div>'
		);
	}

	function paintHealth(ins, paid) {
		const score = ins.score || {};
		const value = score.overall || 0;
		const circumference = 2 * Math.PI * 80;
		const totals = score.totals || {};
		const areas = score.areas || {};
		const column = slotRoot;
		const history = runHistory(current && current.report, paid);
		slot('health').innerHTML =
			'<article class="card"><div class="health">' +
			'<div class="ring" role="img" aria-label="' +
			esc(rc.t('ring', { n: value, g: score.grade || gradeOf(value) })) +
			'">' +
			'<svg viewBox="0 0 196 196"><circle class="ring-track" cx="98" cy="98" r="80"></circle><circle class="ring-value" cx="98" cy="98" r="80" stroke="' +
			scoreColor(value) +
			'" stroke-dasharray="' +
			circumference.toFixed(1) +
			'" stroke-dashoffset="' +
			(circumference * (1 - value / 100)).toFixed(1) +
			'"></circle></svg>' +
			'<b>' +
			value +
			'<small>' +
			esc(rc.t('grade', { g: score.grade || gradeOf(value) })) +
			'</small></b></div>' +
			'<div><p class="health-summary">' +
			deltaBadge(history) +
			esc(healthSummary(ins)).replace(/\.(?=[^\s.])/g, '.<wbr>') +
			'</p>' +
			'<div class="verdict-chips">' +
			['fail', 'risk', 'pass', 'person']
				.map(
					(key) =>
						'<span class="vchip v-' + key + '"><b>' + (totals[key] || 0) + '</b>' + esc(VERDICT_LABEL[key]) + '</span>'
				)
				.join('') +
			'</div>' +
			'<div class="verdict-chips" aria-label="' +
			esc(rc.t('sevAria')) +
			'">' +
			['critical', 'high', 'medium', 'low']
				.map(
					(key) =>
						'<span class="vchip s-' +
						((score.severities || {})[key] ? key : 'low') +
						'"><b>' +
						((score.severities || {})[key] || 0) +
						'</b>' +
						esc(cc.severity(key)) +
						'</span>'
				)
				.join('') +
			'</div>' +
			outcomesHealthStrip(ins) +
			'<p class="meta-line" data-note>' +
			esc(rc.t('measured', { person: VERDICT_LABEL.person })) +
			'</p></div></div>' +
			'<div class="areas">' +
			Object.keys(AREA_NOTE)
				.map((name) => {
					const area = areas[name] || { score: 0, grade: 'F', fail: 0, risk: 0, pass: 0 };
					const past = history && history.areas && history.areas[name];
					const moved = past ? area.score - past.before : 0;
					return (
						'<button type="button" class="area" data-area="' +
						esc(name) +
						'"><div class="area-score"><span><b>' +
						area.score +
						'</b> ' +
						esc(cc.area(name)) +
						(moved
							? ' <span class="delta ' +
								(moved > 0 ? 'up' : 'down') +
								'" title="' +
								esc(rc.t('delta')) +
								'">' +
								(moved > 0 ? '+' : '') +
								moved +
								'</span>'
							: '') +
						'</span><span class="grade grade-' +
						esc(area.grade) +
						'">' +
						esc(area.grade) +
						'</span></div>' +
						'<div class="bar"><i style="width:' +
						area.score +
						'%;background:' +
						scoreColor(area.score) +
						'"></i></div>' +
						'<small>' +
						esc(cc.t('areaCounts', { fail: area.fail, risk: area.risk, pass: area.pass })) +
						' — ' +
						esc(AREA_NOTE[name]) +
						'</small></button>'
					);
				})
				.join('') +
			'</div></article>';
		slot('health')
			.querySelectorAll('.area')
			.forEach((button) => {
				button.addEventListener('click', () => {
					// The comparison filters the findings of every column at once (js/qa-review-multi.js).
					if (column) {
						slot('findings', column).dispatchEvent(
							new CustomEvent('findingfilter', {
								bubbles: true,
								detail: { area: button.getAttribute('data-area'), verdict: 'all' },
							})
						);
						return;
					}
					findingFilter = { area: button.getAttribute('data-area'), verdict: 'all' };
					paintFindings(current.report.insights, fixListOpen(current.report.id));
					const target = document.getElementById('findings');
					const panel = target.closest('.fold-panel');
					if (panel && panel.hidden) {
						const item = folds.find((one) => one.panel === panel);
						if (item) setFold(item, true);
					}
					target.scrollIntoView({ behavior: 'smooth', block: 'start' });
				});
			});
	}

	function historyAreaChips(model) {
		if (!model || !model.areas.length) return '';
		return (
			'<p class="history-areas"><span class="meta-line">' +
			esc(rc.t('historyAreas')) +
			'</span>' +
			model.areas
				.map(
					(row) =>
						'<span class="history-area ' +
						row.tone +
						'"><span>' +
						esc(cc.area(row.name)) +
						'</span> <b>' +
						row.before +
						' → ' +
						row.now +
						'</b> <span class="delta ' +
						(row.tone === 'flat' ? '' : row.tone) +
						'">' +
						esc(historyKit.signed(row.delta)) +
						'</span></span>'
				)
				.join('') +
			'</p>'
		);
	}

	function fixVerifyList(items, count) {
		return items && items.length
			? '<ul>' +
					items
						.slice(0, 5)
						.map((item) => '<li>' + esc(item.title || item.key || '') + '</li>')
						.join('') +
					'</ul>' +
					(count > 5 ? '<p class="meta-line">' + esc(rc.t('historyMore', { n: count - 5 })) + '</p>' : '')
			: '<p class="muted">' + esc(rc.t('none')) + '</p>';
	}

	function fixVerifyBlock(history) {
		const pack = history && history.fixVerify;
		const counts = pack && pack.counts;
		if (!counts) return '';
		const total = counts.resolved + counts.persisted + counts.regressed + counts.neu;
		if (!total) return '';
		const summary = String(pack.clientSummary || '');
		return (
			'<section class="fix-verify" aria-labelledby="fix-verify-title"><h3 id="fix-verify-title">' +
			esc(rc.t('fixVerifyTitle')) +
			'</h3><p class="meta-line">' +
			esc(
				rc.t('fixVerifyCounts', {
					resolved: counts.resolved,
					persisted: counts.persisted,
					regressed: counts.regressed,
					neu: counts.neu,
				})
			) +
			'</p><p class="no-print"><button type="button" class="btn btn-ghost" data-fix-verify-copy>' +
			esc(rc.t('fixVerifyCopy')) +
			'</button> <span class="meta-line" data-fix-verify-note hidden></span></p>' +
			'<pre class="fix-verify-summary" hidden aria-hidden="true">' +
			esc(summary) +
			'</pre>' +
			'<div class="exec-cols history-cols fix-verify-cols"><div><h4>' +
			esc(rc.t('fixVerifyResolvedTitle')) +
			'</h4>' +
			fixVerifyList(pack.resolved, counts.resolved) +
			'</div><div><h4>' +
			esc(rc.t('fixVerifyPersistedTitle')) +
			'</h4>' +
			fixVerifyList(pack.persisted, counts.persisted) +
			'</div><div><h4>' +
			esc(rc.t('fixVerifyRegressedTitle')) +
			'</h4>' +
			fixVerifyList(pack.regressed, counts.regressed) +
			'</div><div><h4>' +
			esc(rc.t('fixVerifyNewTitle')) +
			'</h4>' +
			fixVerifyList(pack.neu, counts.neu) +
			'</div></div></section>'
		);
	}

	function historyBlock(history) {
		const model = historyKit.summarize(history);
		if (!model) return '';
		const when = history.previousAt
			? new Date(history.previousAt).toLocaleDateString(rc.lang)
			: rc.t('historyLastReview');
		const list = (rows, more) =>
			rows.length
				? '<ul>' +
					rows
						.slice(0, 5)
						.map((title) => '<li>' + esc(title) + '</li>')
						.join('') +
					'</ul>' +
					(more > 5 ? '<p class="meta-line">' + esc(rc.t('historyMore', { n: more - 5 })) + '</p>' : '')
				: '<p class="muted">' + esc(rc.t('none')) + '</p>';
		return (
			'<div class="history"><p><strong>' +
			esc(rc.t('historySince', { date: when })) +
			'</strong> ' +
			esc(rc.t('historyScore', { before: model.before, now: model.now })) +
			' <span class="delta ' +
			(model.tone === 'flat' ? '' : model.tone) +
			'">' +
			esc(historyKit.signed(model.delta)) +
			'</span>. ' +
			esc(rc.t('historyCounts', { fixed: model.fixed, fresh: model.fresh, still: model.still })) +
			'</p>' +
			historyAreaChips(model) +
			'<div class="exec-cols history-cols"><div><h3>' +
			esc(rc.t('historyFixedTitle')) +
			'</h3>' +
			list(history.fixed || [], model.fixed) +
			'</div><div><h3>' +
			esc(rc.t('historyNewTitle')) +
			'</h3>' +
			list(history.fresh || [], model.fresh) +
			'</div></div>' +
			fixVerifyBlock(history) +
			'</div>'
		);
	}

	const strong = (text) => '<strong>' + esc(text) + '</strong>';

	function paintCompare(report, sample) {
		const ask = document.getElementById('compare-ask');
		const result = document.getElementById('compare-result');
		if (!ask || !result) return;
		const cmp = report.compare;
		const made = !cmp && !sample && Array.isArray(report.comparisons) ? report.comparisons : [];
		document.getElementById('compare-error').textContent = '';
		ask.hidden = !!cmp || sample;
		result.hidden = !cmp && !sample && !made.length;
		// The card carries its own copy in each language; machine translation would garble it.
		if (!cc.english) {
			result.setAttribute('translate', 'no');
			result.setAttribute('lang', cc.lang);
		}
		if (!cmp) {
			result.innerHTML = sample
				? '<p class="muted">' + esc(cc.t('sample')) + '</p>'
				: made.length
					? cmpMade(made, report.id)
					: '';
			const stored = savedCompare();
			fillCompareBoxes(stored && stored.id === report.id ? [stored.url].concat(stored.queue || []) : []);
			return;
		}
		const areas = (cmp.areas || []).map((row) => {
			const lead = row.own == null || row.rival == null ? null : row.own - row.rival;
			return Object.assign({ lead, level: lead != null && Math.abs(lead) < 5 }, row);
		});
		const kpis = cmp.kpis || [];
		const dominance =
			cmp.dominance ||
			areas.reduce(
				(out, row) => {
					if (row.lead != null) out[row.level ? 'tie' : row.lead > 0 ? 'own' : 'rival']++;
					return out;
				},
				{ own: 0, rival: 0, tie: 0 }
			);
		const names = { own: cmp.ownHost, rival: cmp.rivalHost };
		const cell = (score) =>
			score == null
				? '<td class="muted">–</td>'
				: '<td><b style="color:' + scoreColor(score) + '">' + score + '</b></td>';
		const leadCell = (own, rival) => {
			if (own == null || rival == null) return '<td class="muted">–</td>';
			const gap = own - rival;
			return (
				'<td><span class="delta ' +
				(gap > 0 ? 'up' : gap < 0 ? 'down' : '') +
				'">' +
				(gap > 0 ? '+' : '') +
				gap +
				'</span></td>'
			);
		};
		const rows = [{ area: cc.t('overall'), own: cmp.overall.own, rival: cmp.overall.rival }]
			.concat(areas.map((row) => Object.assign({}, row, { area: cc.area(row.area) })))
			.map(
				(row) =>
					'<tr><th scope="row">' +
					esc(row.area) +
					'</th>' +
					cell(row.own) +
					cell(row.rival) +
					leadCell(row.own, row.rival) +
					'</tr>'
			)
			.join('');
		const list = (items, total) =>
			items.length
				? '<ul>' +
					items
						.map(
							(item) =>
								'<li><strong' +
								titleLang(item) +
								'>' +
								esc(said(item, 'title')) +
								'</strong> <span class="meta-line">' +
								esc(cc.area(item.area)) +
								' · ' +
								esc(cc.severity(item.severity)) +
								'</span></li>'
						)
						.join('') +
					'</ul>' +
					(total > items.length
						? '<p class="meta-line">' + esc(cc.t('more', { n: total - items.length })) + '</p>'
						: '')
				: '<p class="muted">' + esc(cc.t('none')) + '</p>';
		const when = cmp.ownAt ? new Date(cmp.ownAt).toLocaleDateString(cc.lang) : '';
		const decided = dominance.own + dominance.rival + dominance.tie;
		const ahead = dominance.own === dominance.rival ? '' : dominance.own > dominance.rival ? 'own' : 'rival';
		const ownName = cmp.ownId
			? '<a href="?report=' + encodeURIComponent(cmp.ownId) + '">' + strong(cmp.ownHost) + '</a>'
			: strong(cmp.ownHost);
		result.innerHTML =
			'<p>' +
			cc.t('intro', {
				own: ownName,
				when: when ? esc(cc.t('introWhen', { date: when })) : '',
				rival: strong(cmp.rivalHost),
			}) +
			' ' +
			esc(cc.t('shared', { n: cmp.shared })) +
			'</p>' +
			cmpScoreboard(cmp, names, dominance, decided, ahead) +
			(kpis.length
				? '<h3 class="cmp-h">' +
					esc(cc.t('headToHead')) +
					'</h3><div class="cmp-kpis">' +
					kpis.map((kpi) => cmpKpi(kpi, names)).join('') +
					'</div>'
				: '') +
			'<h3 class="cmp-h">' +
			esc(cc.t('sixAreas')) +
			'</h3><div class="cmp-two">' +
			cmpRadar(areas, names) +
			cmpLeads(areas, names) +
			'</div>' +
			cmpSkyline(areas, names) +
			'<div class="compare-scroll"><table class="compare-table"><thead><tr><th scope="col">' +
			esc(cc.t('area')) +
			'</th><th scope="col">' +
			esc(cmp.ownHost) +
			'</th><th scope="col">' +
			esc(cmp.rivalHost) +
			'</th><th scope="col">' +
			esc(cc.t('yourLead')) +
			'</th></tr></thead><tbody>' +
			rows +
			'</tbody></table></div>' +
			cmpEdges(cmp, areas, kpis, names) +
			(cmp.verdicts || cmp.severities
				? '<h3 class="cmp-h">' + esc(cc.t('problemMix')) + '</h3>' + cmpMix(cmp, names)
				: '') +
			'<div class="exec-cols history-cols"><div><h3>' +
			esc(cc.t('onlyHas', { site: cmp.ownHost })) +
			'</h3>' +
			list(cmp.ownOnly || [], cmp.ownOnlyCount) +
			'</div><div><h3>' +
			esc(cc.t('onlyHas', { site: cmp.rivalHost })) +
			'</h3>' +
			list(cmp.rivalOnly || [], cmp.rivalOnlyCount) +
			'</div></div>' +
			(cmp.market ? cmpMarket(cmp.market, names) : '') +
			cmpTrail(cmp.trail, names) +
			'<p class="meta-line">' +
			esc(cc.t('passive', { rival: cmp.rivalHost })) +
			(cmp.passive ? ' ' + esc(cc.t('passiveMore')) : '') +
			' ' +
			esc(cc.t('verdictNote')) +
			'</p>';
	}

	const CMP_SIDES = ['own', 'rival'];

	// The newest five comparisons from this review, with the review itself first, open as one report.
	function cmpMade(made, baseId) {
		const ids = [baseId].concat(made.slice(0, 5).map((line) => line.id));
		const all =
			'<p class="cmp-all"><button class="btn" type="button" data-multi-save="' +
			esc(ids.join(',')) +
			'">' +
			esc(cc.t('openAll')) +
			'</button> <span class="muted multi-save-status" role="status"></span></p>';
		return (
			'<h3 class="cmp-h">' +
			esc(cc.t('made')) +
			'</h3>' +
			all +
			'<ul class="cmp-made">' +
			made
				.map(
					(line) =>
						'<li><a href="?report=' +
						encodeURIComponent(line.id) +
						'">' +
						esc(line.rivalHost) +
						'</a> <span class="meta-line">' +
						esc(
							[
								line.ownHost +
									' ' +
									(line.own == null ? '–' : line.own) +
									' ' +
									cc.t('vs') +
									' ' +
									line.rivalHost +
									' ' +
									(line.rival == null ? '–' : line.rival),
								line.at ? new Date(line.at).toLocaleDateString(cc.lang) : '',
							]
								.filter(Boolean)
								.join(' · ')
						) +
						'</span></li>'
				)
				.join('') +
			'</ul>'
		);
	}

	function cmpSplit(parts, label) {
		const total = parts.reduce((sum, part) => sum + part.value, 0);
		if (!total) return '';
		return (
			'<div class="cmp-split" role="img" aria-label="' +
			esc(label) +
			'">' +
			parts
				.filter((part) => part.value)
				.map(
					(part) =>
						'<i class="' +
						part.cls +
						'" style="flex:' +
						part.value +
						'" title="' +
						esc(part.title) +
						'"><span>' +
						esc(part.text) +
						'</span></i>'
				)
				.join('') +
			'</div>'
		);
	}

	function cmpRing(value, cls, host) {
		const circumference = 2 * Math.PI * 44;
		const score = value || 0;
		return (
			'<div class="cmp-ring ' +
			cls +
			'"><svg viewBox="0 0 100 100" role="img" aria-label="' +
			esc(cc.t('ring', { site: host, n: score })) +
			'"><circle class="ring-track" cx="50" cy="50" r="44"></circle><circle class="ring-value" cx="50" cy="50" r="44" stroke="' +
			scoreColor(score) +
			'" stroke-dasharray="' +
			circumference.toFixed(1) +
			'" stroke-dashoffset="' +
			(circumference * (1 - score / 100)).toFixed(1) +
			'"></circle></svg>' +
			'<b>' +
			score +
			'<small>' +
			esc(cc.t('grade', { g: gradeOf(score) })) +
			'</small></b><p>' +
			esc(host) +
			'</p></div>'
		);
	}

	function cmpScoreboard(cmp, names, dominance, decided, ahead) {
		const gap = (cmp.overall.own || 0) - (cmp.overall.rival || 0);
		return (
			'<div class="cmp-board">' +
			cmpRing(cmp.overall.own, 'cmp-own', names.own) +
			'<div class="cmp-vs"><span>' +
			esc(cc.t('vs')) +
			'</span><b class="delta ' +
			(gap > 0 ? 'up' : gap < 0 ? 'down' : '') +
			'">' +
			(gap > 0 ? '+' : '') +
			gap +
			'</b><small>' +
			esc(cc.t('leadSmall')) +
			'</small></div>' +
			cmpRing(cmp.overall.rival, 'cmp-rival', names.rival) +
			'</div>' +
			(decided
				? '<p class="cmp-verdict">' +
					(ahead
						? cc.t('wins', { site: strong(names[ahead]), n: dominance[ahead], total: decided })
						: esc(cc.t('sameWins'))) +
					'. ' +
					esc(
						cc.t('tally', {
							own: names.own,
							a: dominance.own,
							rival: names.rival,
							b: dominance.rival,
							c: dominance.tie,
						})
					) +
					'</p>' +
					cmpSplit(
						[
							{
								value: dominance.own,
								cls: 'cmp-own',
								text: dominance.own,
								title: cc.t('winsTitle', { site: names.own, n: dominance.own }),
							},
							{
								value: dominance.tie,
								cls: 'cmp-tie',
								text: dominance.tie,
								title: cc.t('levelTitle', { n: dominance.tie }),
							},
							{
								value: dominance.rival,
								cls: 'cmp-rival',
								text: dominance.rival,
								title: cc.t('winsTitle', { site: names.rival, n: dominance.rival }),
							},
						],
						cc.t('indicators', {
							own: names.own,
							a: dominance.own,
							c: dominance.tie,
							rival: names.rival,
							b: dominance.rival,
						})
					)
				: '')
		);
	}

	function cmpValue(kpi, value) {
		if (value == null) return '–';
		if (kpi.unit === 'ms') return value >= 1000 ? (value / 1000).toFixed(1) + ' s' : Math.round(value) + ' ms';
		if (kpi.unit === 'bytes')
			return value >= 1048576 ? (value / 1048576).toFixed(1) + ' MB' : Math.round(value / 1024) + ' KB';
		if (kpi.unit === '%') return value + '%';
		if (kpi.key === 'cls') return value.toFixed(2);
		return Number(value).toLocaleString(cc.lang);
	}

	function cmpKpi(kpi, names) {
		const top = Math.max(kpi.own || 0, kpi.rival || 0) || 1;
		const side = (key) =>
			'<div class="cmp-kpi-row' +
			(kpi.winner === key ? ' won' : '') +
			'"><span>' +
			esc(names[key]) +
			'</span><b>' +
			esc(cmpValue(kpi, kpi[key])) +
			'</b></div>' +
			'<div class="cmp-bar"><i class="cmp-' +
			key +
			'" style="width:' +
			(kpi[key] == null ? 0 : Math.max(2, (kpi[key] / top) * 100)).toFixed(1) +
			'%"></i></div>';
		const verdict = esc(
			kpi.winner === 'tie' ? cc.t('level') : kpi.winner ? cc.t('ahead', { site: names[kpi.winner] }) : cc.t('notBoth')
		);
		return (
			'<div class="cmp-kpi ' +
			(kpi.winner ? 'w-' + kpi.winner : '') +
			'"><p class="cmp-kpi-label">' +
			esc(cc.kpi(kpi)) +
			'<small>' +
			esc(cc.t(kpi.better === 'low' ? 'lower' : 'higher')) +
			'</small></p>' +
			side('own') +
			side('rival') +
			'<p class="cmp-kpi-win">' +
			verdict +
			'</p></div>'
		);
	}

	function cmpRadar(areas, names) {
		const size = 300,
			mid = 150,
			radius = 105;
		const point = (index, value) => {
			const angle = ((-90 + (index * 360) / areas.length) * Math.PI) / 180;
			return [mid + (Math.cos(angle) * radius * value) / 100, mid + (Math.sin(angle) * radius * value) / 100];
		};
		const rings = [25, 50, 75, 100]
			.map(
				(level) =>
					'<polygon class="cmp-grid" points="' +
					areas
						.map((row, index) =>
							point(index, level)
								.map((n) => n.toFixed(1))
								.join(',')
						)
						.join(' ') +
					'"></polygon>'
			)
			.join('');
		const spokes = areas
			.map((row, index) => {
				const [x, y] = point(index, 100);
				return (
					'<line class="cmp-grid" x1="' +
					mid +
					'" y1="' +
					mid +
					'" x2="' +
					x.toFixed(1) +
					'" y2="' +
					y.toFixed(1) +
					'"></line>'
				);
			})
			.join('');
		const labels = areas
			.map((row, index) => {
				const [x, y] = point(index, 122);
				return (
					'<text x="' +
					x.toFixed(1) +
					'" y="' +
					(y + 4).toFixed(1) +
					'" text-anchor="' +
					(Math.abs(x - mid) < 8 ? 'middle' : x > mid ? 'start' : 'end') +
					'">' +
					esc(cc.area(row.area)) +
					'</text>'
				);
			})
			.join('');
		const shape = (key) =>
			'<polygon class="cmp-shape cmp-' +
			key +
			'" points="' +
			areas
				.map((row, index) =>
					point(index, row[key] || 0)
						.map((n) => n.toFixed(1))
						.join(',')
				)
				.join(' ') +
			'"></polygon>' +
			areas
				.map((row, index) => {
					const [x, y] = point(index, row[key] || 0);
					return (
						'<circle class="cmp-dot cmp-' +
						key +
						'" cx="' +
						x.toFixed(1) +
						'" cy="' +
						y.toFixed(1) +
						'" r="3"></circle>'
					);
				})
				.join('');
		const label = cc.t('radar', {
			rows: areas
				.map(
					(row) =>
						cc.area(row.area) +
						' ' +
						names.own +
						' ' +
						(row.own == null ? cc.t('noScore') : row.own) +
						', ' +
						names.rival +
						' ' +
						(row.rival == null ? cc.t('noScore') : row.rival)
				)
				.join('; '),
		});
		return (
			'<figure class="cmp-fig"><svg class="cmp-radar" viewBox="-70 -12 ' +
			(size + 140) +
			' ' +
			(size + 24) +
			'" role="img" aria-label="' +
			esc(label) +
			'">' +
			rings +
			spokes +
			shape('rival') +
			shape('own') +
			labels +
			'</svg>' +
			'<figcaption><span class="cmp-key cmp-own"></span>' +
			esc(names.own) +
			' <span class="cmp-key cmp-rival"></span>' +
			esc(names.rival) +
			' · ' +
			esc(cc.t('radarCaption')) +
			'</figcaption></figure>'
		);
	}

	function cmpLeads(areas, names) {
		const top = Math.max(10, ...areas.map((row) => Math.abs(row.lead || 0)));
		return (
			'<figure class="cmp-fig cmp-leads"><p class="cmp-leads-head"><span>' +
			esc(cc.t('ahead', { site: names.rival })) +
			'</span><span>' +
			esc(cc.t('ahead', { site: names.own })) +
			'</span></p>' +
			areas
				.map((row) => {
					const width = row.lead == null ? 0 : (Math.abs(row.lead) / top) * 50;
					const tag = row.lead == null ? '–' : row.level ? cc.t('level') : (row.lead > 0 ? '+' : '') + row.lead;
					return (
						'<div class="cmp-lead"><span>' +
						esc(cc.area(row.area)) +
						'</span><div class="cmp-lead-track"><i class="' +
						(row.lead > 0 ? 'cmp-own' : 'cmp-rival') +
						(row.level ? ' level' : '') +
						'" style="' +
						(row.lead > 0 ? 'left:50%' : 'right:50%') +
						';width:' +
						width.toFixed(1) +
						'%"></i></div><b class="' +
						(row.level ? 'muted' : row.lead > 0 ? 'delta up' : 'delta down') +
						'">' +
						esc(tag) +
						'</b></div>'
					);
				})
				.join('') +
			'<figcaption>' +
			esc(cc.t('leadsCaption')) +
			'</figcaption></figure>'
		);
	}

	function cmpSkyline(areas, names) {
		const bar = 20,
			gap = 4,
			group = 34,
			depth = 9,
			lift = 6,
			scale = 1.3,
			floor = 160,
			left = 14;
		let x = left,
			body = '',
			labels = '';
		const column = (x0, value, key) => {
			const h = (value || 0) * scale;
			const y = floor - h;
			return (
				'<g class="cmp-col cmp-' +
				key +
				'"><polygon class="cmp-col-side" points="' +
				[
					[x0 + bar, y],
					[x0 + bar + depth, y - lift],
					[x0 + bar + depth, floor - lift],
					[x0 + bar, floor],
				]
					.map((p) => p.join(','))
					.join(' ') +
				'"></polygon>' +
				'<rect class="cmp-col-front" x="' +
				x0 +
				'" y="' +
				y +
				'" width="' +
				bar +
				'" height="' +
				h +
				'"></rect>' +
				'<polygon class="cmp-col-top" points="' +
				[
					[x0, y],
					[x0 + depth, y - lift],
					[x0 + bar + depth, y - lift],
					[x0 + bar, y],
				]
					.map((p) => p.join(','))
					.join(' ') +
				'"></polygon>' +
				'<text x="' +
				(x0 + bar / 2 + depth / 2) +
				'" y="' +
				(y - lift - 4) +
				'" text-anchor="middle">' +
				(value == null ? '–' : value) +
				'</text></g>'
			);
		};
		areas.forEach((row) => {
			body += column(x, row.own, 'own') + column(x + bar + gap, row.rival, 'rival');
			labels +=
				'<text class="cmp-col-label" x="' +
				(x + bar + gap / 2) +
				'" y="' +
				(floor + 18) +
				'" text-anchor="middle">' +
				esc(cc.area(row.area)) +
				'</text>';
			x += bar * 2 + gap + group;
		});
		const width = x - group + depth + left;
		const ground =
			'<polygon class="cmp-floor" points="' +
			[
				[left - 6, floor],
				[left - 6 + depth, floor - lift],
				[width + 2, floor - lift],
				[width + 2 - depth, floor],
			]
				.map((p) => p.join(','))
				.join(' ') +
			'"></polygon>';
		return (
			'<figure class="cmp-fig cmp-sky"><div class="compare-scroll"><svg viewBox="0 0 ' +
			(width + 6) +
			' ' +
			(floor + 26) +
			'" role="img" aria-label="' +
			esc(cc.t('sky', { own: names.own, rival: names.rival })) +
			'">' +
			ground +
			body +
			labels +
			'</svg></div>' +
			'<figcaption><span class="cmp-key cmp-own"></span>' +
			esc(names.own) +
			' <span class="cmp-key cmp-rival"></span>' +
			esc(names.rival) +
			' · ' +
			esc(cc.t('skyCaption')) +
			'</figcaption></figure>'
		);
	}

	function cmpEdges(cmp, areas, kpis, names) {
		const line = (row, value) =>
			'<li><strong>' +
			esc(row.key ? cc.kpi(row) : cc.area(row.area)) +
			'</strong> ' +
			'<span class="meta-line">' +
			esc(value(row.own)) +
			' ' +
			esc(cc.t('vs')) +
			' ' +
			esc(value(row.rival)) +
			'</span></li>';
		const areaValue = (score) => (score == null ? '–' : String(score));
		const pick = (side) =>
			areas
				.filter((row) => row.lead != null && !row.level && row.lead > 0 === (side === 'own'))
				.sort((a, b) => Math.abs(b.lead) - Math.abs(a.lead))
				.map((row) => line(row, areaValue))
				.concat(
					kpis
						.filter((row) => row.key !== 'overall' && row.winner === side)
						.map((row) => line(row, (value) => cmpValue(row, value)))
				);
		const level = areas
			.filter((row) => row.level)
			.map((row) => line(row, areaValue))
			.concat(
				kpis
					.filter((row) => row.key !== 'overall' && row.winner === 'tie')
					.map((row) => line(row, (value) => cmpValue(row, value)))
			);
		const shared = (cmp.sharedList || []).map(
			(item) =>
				'<li><span' +
				titleLang(item) +
				'>' +
				esc(said(item, 'title')) +
				'</span> <span class="meta-line">' +
				esc(cc.t('bothHave')) +
				' · ' +
				esc(cc.area(item.area)) +
				' · ' +
				esc(cc.severity(item.severity)) +
				'</span></li>'
		);
		const box = (title, items, cls) =>
			'<div class="cmp-edge ' +
			cls +
			'"><h3>' +
			esc(title) +
			'</h3>' +
			(items.length
				? '<ul>' +
					items.slice(0, 8).join('') +
					'</ul>' +
					(items.length > 8 ? '<p class="meta-line">' + esc(cc.t('more', { n: items.length - 8 })) + '</p>' : '')
				: '<p class="muted">' + esc(cc.t('none')) + '</p>') +
			'</div>';
		return (
			'<h3 class="cmp-h">' +
			esc(cc.t('edges')) +
			'</h3><div class="exec-cols cmp-edges">' +
			box(cc.t('advantages'), pick('own'), 'cmp-own') +
			box(cc.t('common'), level.concat(shared), 'cmp-tie') +
			box(cc.t('whereAhead', { site: names.rival }), pick('rival'), 'cmp-rival') +
			'</div>'
		);
	}

	function cmpMix(cmp, names) {
		const verdicts = cmp.verdicts
			? CMP_SIDES.map((key) => {
					const row = cmp.verdicts[key] || {};
					return (
						'<div class="cmp-mix-row"><span>' +
						esc(names[key]) +
						'</span>' +
						cmpSplit(
							['fail', 'risk', 'pass', 'person'].map((name) => ({
								value: row[name] || 0,
								cls: 'mix-' + name,
								text: row[name] || 0,
								title: (row[name] || 0) + ' ' + cc.verdict(name),
							})),
							cc.t('checks', {
								site: names[key],
								list: ['fail', 'risk', 'pass', 'person']
									.map((name) => (row[name] || 0) + ' ' + cc.verdict(name))
									.join(', '),
							})
						) +
						'</div>'
					);
				}).join('')
			: '';
		const top = cmp.severities
			? Math.max(
					1,
					...CMP_SIDES.map((key) =>
						['critical', 'high', 'medium', 'low'].reduce(
							(sum, name) => sum + ((cmp.severities[key] || {})[name] || 0),
							0
						)
					)
				)
			: 1;
		const severities = cmp.severities
			? CMP_SIDES.map((key) => {
					const row = cmp.severities[key] || {};
					const total = ['critical', 'high', 'medium', 'low'].reduce((sum, name) => sum + (row[name] || 0), 0);
					return (
						'<div class="cmp-mix-row"><span>' +
						esc(names[key]) +
						'</span><div class="cmp-sev" style="width:' +
						Math.max(4, (total / top) * 100).toFixed(1) +
						'%">' +
						cmpSplit(
							['critical', 'high', 'medium', 'low'].map((name) => ({
								value: row[name] || 0,
								cls: 'sev-' + name,
								text: row[name] || 0,
								title: (row[name] || 0) + ' ' + cc.severity(name),
							})),
							cc.t('problems', {
								site: names[key],
								list: ['critical', 'high', 'medium', 'low']
									.map((name) => (row[name] || 0) + ' ' + cc.severity(name))
									.join(', '),
							})
						) +
						'</div><b>' +
						total +
						'</b></div>'
					);
				}).join('')
			: '';
		const key = (cls, text) => '<span class="cmp-key ' + cls + '"></span>' + esc(text);
		return (
			'<div class="cmp-two">' +
			(verdicts
				? '<figure class="cmp-fig"><figcaption>' +
					esc(cc.t('byVerdict')) +
					' ' +
					['fail', 'risk', 'pass', 'person'].map((name) => key('mix-' + name, cc.legend(name))).join(' ') +
					'</figcaption>' +
					verdicts +
					'</figure>'
				: '') +
			(severities
				? '<figure class="cmp-fig"><figcaption>' +
					esc(cc.t('bySeverity')) +
					' ' +
					['critical', 'high', 'medium', 'low'].map((name) => key('sev-' + name, cc.severity(name))).join(' ') +
					'</figcaption>' +
					severities +
					'</figure>'
				: '') +
			'</div>'
		);
	}

	function cmpSpark(ranks, cls) {
		if (!ranks || ranks.length < 2) return '';
		const values = ranks.map((row) => row.rank);
		const best = Math.min(...values),
			worst = Math.max(...values);
		const span = worst - best || 1;
		const points = values
			.map(
				(value, index) =>
					((index / (values.length - 1)) * 150 + 5).toFixed(1) + ',' + (6 + ((value - best) / span) * 28).toFixed(1)
			)
			.join(' ');
		return (
			'<svg class="cmp-spark ' +
			cls +
			'" viewBox="0 0 160 40" role="img" aria-label="' +
			esc(
				cc.t('spark', {
					n: ranks.length,
					a: '#' + values[0].toLocaleString(cc.lang),
					b: '#' + values[values.length - 1].toLocaleString(cc.lang),
				})
			) +
			'"><polyline points="' +
			points +
			'"></polyline></svg>'
		);
	}

	function cmpSignal(signal) {
		if (signal.points == null) return cc.t('notRead');
		if (signal.key === 'rank')
			return signal.value ? '#' + Number(signal.value).toLocaleString(cc.lang) : cc.t('outsideTop');
		if (signal.key === 'chrome') return cc.t(signal.value ? 'yes' : 'no');
		if (signal.key === 'age') return cc.t('years', { n: signal.value });
		return Number(signal.value).toLocaleString(cc.lang);
	}

	function cmpMarket(market, names) {
		const gauge = (side, key) => {
			const score = side.score == null ? 0 : side.score;
			const places = (n) => esc(cc.t('places', { n: n.toLocaleString(cc.lang) }));
			const trend =
				side.change == null
					? ''
					: side.change > 0
						? '<span class="delta up">▲ ' + places(side.change) + '</span>'
						: side.change < 0
							? '<span class="delta down">▼ ' + places(-side.change) + '</span>'
							: '<span class="delta">' + esc(cc.t('steady')) + '</span>';
			return (
				'<div class="cmp-presence cmp-' +
				key +
				'"><svg viewBox="0 0 120 70" role="img" aria-label="' +
				esc(
					cc.t('presence', {
						site: names[key],
						value: side.score == null ? cc.t('presenceNotRead') : cc.t('outOf', { n: side.score }),
					})
				) +
				'"><path class="ring-track" d="M10 62 A50 50 0 0 1 110 62" pathLength="100"></path><path class="cmp-arc" d="M10 62 A50 50 0 0 1 110 62" pathLength="100" stroke-dasharray="' +
				score +
				' 100"></path><text x="60" y="58" text-anchor="middle">' +
				(side.score == null ? '–' : side.score) +
				'</text></svg>' +
				'<p><strong>' +
				esc(names[key]) +
				'</strong></p><p class="cmp-rank">' +
				(side.rank
					? '#' + side.rank.toLocaleString(cc.lang) + ' <small>' + esc(cc.t('onTranco')) + '</small>'
					: '<small>' + esc(cc.t('outsideTranco')) + '</small>') +
				'</p>' +
				cmpSpark(side.ranks, 'cmp-' + key) +
				'<p>' +
				trend +
				'</p></div>'
			);
		};
		const leader = market.share == null || market.share === 50 ? '' : market.share > 50 ? 'own' : 'rival';
		const rows = (market.own.signals || [])
			.map((signal, index) => {
				const other = (market.rival.signals || [])[index] || {};
				const bar = (value, key) =>
					'<div class="cmp-bar"><i class="cmp-' + key + '" style="width:' + (value || 0) + '%"></i></div>';
				return (
					'<tr><th scope="row">' +
					esc(cc.signal(signal)) +
					'<small>' +
					esc(cc.t('weight', { n: signal.weight })) +
					'</small></th><td>' +
					esc(cmpSignal(signal)) +
					bar(signal.points, 'own') +
					'</td><td>' +
					esc(cmpSignal(other)) +
					bar(other.points, 'rival') +
					'</td></tr>'
				);
			})
			.join('');
		return (
			'<h3 class="cmp-h">' +
			esc(cc.t('market')) +
			'</h3>' +
			(leader
				? '<p class="cmp-verdict">' +
					cc.t('holds', { site: strong(names[leader]), n: leader === 'own' ? market.share : 100 - market.share }) +
					'</p>'
				: '') +
			(market.share == null
				? ''
				: cmpSplit(
						[
							{
								value: market.share,
								cls: 'cmp-own',
								text: market.share + '%',
								title: names.own + ' ' + market.share + '%',
							},
							{
								value: 100 - market.share,
								cls: 'cmp-rival',
								text: 100 - market.share + '%',
								title: names.rival + ' ' + (100 - market.share) + '%',
							},
						],
						cc.t('share', { own: names.own, a: market.share, rival: names.rival, b: 100 - market.share })
					)) +
			'<div class="cmp-two">' +
			gauge(market.own, 'own') +
			gauge(market.rival, 'rival') +
			'</div>' +
			'<div class="compare-scroll"><table class="compare-table cmp-signals"><thead><tr><th scope="col">' +
			esc(cc.t('signal')) +
			'</th><th scope="col">' +
			esc(names.own) +
			'</th><th scope="col">' +
			esc(names.rival) +
			'</th></tr></thead><tbody>' +
			rows +
			'</tbody></table></div>' +
			'<p class="meta-line">' +
			esc(cc.t('marketNote')) +
			'</p>'
		);
	}

	function cmpTrail(trail, names) {
		const own = (trail && trail.own) || [];
		const rival = (trail && trail.rival) || [];
		if (own.length + rival.length < 3) return '';
		const dates = own
			.concat(rival)
			.map((row) => Date.parse(row.at))
			.filter((at) => !isNaN(at));
		const first = Math.min(...dates),
			last = Math.max(...dates);
		const width = 520,
			height = 170,
			pad = 30;
		const x = (at) =>
			pad + (last === first ? (width - pad * 2) / 2 : ((Date.parse(at) - first) / (last - first)) * (width - pad * 2));
		const y = (score) => 12 + ((100 - score) / 100) * (height - 40);
		const grid = [0, 50, 100]
			.map(
				(score) =>
					'<line class="cmp-grid" x1="' +
					pad +
					'" x2="' +
					(width - pad) +
					'" y1="' +
					y(score) +
					'" y2="' +
					y(score) +
					'"></line><text class="cmp-axis" x="' +
					(pad - 6) +
					'" y="' +
					(y(score) + 4) +
					'" text-anchor="end">' +
					score +
					'</text>'
			)
			.join('');
		const line = (rows, key) =>
			rows.length
				? '<g class="cmp-' +
					key +
					'"><polyline class="cmp-line" points="' +
					rows.map((row) => x(row.at).toFixed(1) + ',' + y(row.overall).toFixed(1)).join(' ') +
					'"></polyline>' +
					rows
						.map(
							(row) =>
								'<circle class="cmp-dot" cx="' +
								x(row.at).toFixed(1) +
								'" cy="' +
								y(row.overall).toFixed(1) +
								'" r="3.5"><title>' +
								esc(
									cc.t('point', {
										site: names[key],
										n: row.overall,
										date: new Date(row.at).toLocaleDateString(cc.lang),
									})
								) +
								'</title></circle>'
						)
						.join('') +
					'</g>'
				: '';
		const label = (at, anchor) =>
			'<text class="cmp-axis" x="' +
			x(new Date(at).toISOString()).toFixed(1) +
			'" y="' +
			(height - 6) +
			'" text-anchor="' +
			anchor +
			'">' +
			esc(new Date(at).toLocaleDateString(cc.lang)) +
			'</text>';
		const move = (rows) => (rows.length > 1 ? rows[rows.length - 1].overall - rows[0].overall : null);
		const note = (rows, key) => {
			const moved = move(rows);
			return (
				esc(names[key]) +
				': ' +
				(rows.length
					? esc(cc.t('reviews', { n: rows.length })) +
						(moved == null
							? ''
							: ', <span class="delta ' +
								(moved > 0 ? 'up' : moved < 0 ? 'down' : '') +
								'">' +
								(moved > 0 ? '+' : '') +
								moved +
								'</span> ' +
								esc(cc.t('sinceFirst')))
					: esc(cc.t('noEarlier')))
			);
		};
		return (
			'<h3 class="cmp-h">' +
			esc(cc.t('history')) +
			'</h3><figure class="cmp-fig cmp-trail"><div class="compare-scroll"><svg viewBox="0 0 ' +
			width +
			' ' +
			height +
			'" role="img" aria-label="' +
			esc(cc.t('historyLabel', { own: names.own, rival: names.rival })) +
			'">' +
			grid +
			line(own, 'own') +
			line(rival, 'rival') +
			(last !== first ? label(first, 'start') + label(last, 'end') : label(first, 'middle')) +
			'</svg></div>' +
			'<figcaption>' +
			note(own, 'own') +
			' · ' +
			note(rival, 'rival') +
			'</figcaption></figure>'
		);
	}

	function savedCompare() {
		try {
			return JSON.parse(sessionStorage.getItem(COMPARE_KEY) || 'null');
		} catch (error) {
			return null;
		}
	}

	// The first competitor box is always shown; the other four open one at a time.
	const COMPARE_IDS = ['compare-url', 'compare-url-2', 'compare-url-3', 'compare-url-4', 'compare-url-5'];
	const compareInputs = () => COMPARE_IDS.map((id) => document.getElementById(id));
	const compareMore = () => [...document.querySelectorAll('[data-compare-more]')];
	const typedHost = (value) =>
		String(value || '')
			.trim()
			.replace(/^\s*https?:\/\//i, '')
			.replace(/^\/+/, '');
	const siteKey = (value) =>
		typedHost(value)
			.toLowerCase()
			.split(/[/?#:]/)[0]
			.replace(/\.$/, '')
			.replace(/^www\./, '');

	function syncCompareAdd() {
		const left = compareMore().filter((row) => row.hidden).length;
		document.getElementById('compare-add').hidden = !left;
		document.getElementById('compare-add-left').textContent = rc.t('left', { n: left });
		paintCompareTags();
	}

	function compareUrls() {
		return compareInputs()
			.filter((input) => !input.closest('[data-compare-more][hidden]'))
			.map((input) => input.value.trim())
			.filter(Boolean);
	}

	function fillCompareBoxes(urls) {
		const list = urls.map(typedHost).slice(0, COMPARE_IDS.length);
		compareInputs().forEach((input, index) => {
			input.value = list[index] || '';
		});
		compareMore().forEach((row, index) => {
			row.hidden = index + 1 >= list.length;
		});
		syncCompareAdd();
	}

	// Adds sites after the ones already typed, skipping any already there. Answers how many were added.
	function addCompareHosts(hosts) {
		const typed = compareUrls();
		const seen = new Set(typed.map(siteKey));
		const fresh = hosts.filter((host) => !seen.has(siteKey(host)) && seen.add(siteKey(host)));
		const room = COMPARE_IDS.length - typed.length;
		fillCompareBoxes(typed.concat(fresh.slice(0, room)));
		return { added: Math.min(fresh.length, room), full: fresh.length > room };
	}

	// only: the sites to compare instead of the boxes, as when a natural competitor's Compare is pressed.
	async function startCompare(only) {
		const report = current && current.report;
		const error = document.getElementById('compare-error');
		error.textContent = '';
		if (!report || current.sample) return;
		const own = siteKey(report.host);
		const urls = [];
		for (const url of Array.isArray(only) ? only : compareUrls()) {
			if (/\s/.test(url)) {
				error.textContent = cc.t('runSpace', { url });
				return;
			}
			if (siteKey(url) === own) {
				error.textContent = cc.t('runOwn', { url });
				return;
			}
			if (!urls.some((seen) => siteKey(seen) === siteKey(url))) urls.push(url);
		}
		if (!urls.length) {
			error.textContent = cc.t('runEmpty');
			return;
		}
		if (activeRun) {
			error.textContent = cc.t('runBusy');
			return;
		}
		if (pricing) return;
		// The request form sits behind the report, so an empty Name takes the account's name, or its email, and a
		// name still missing is said here before the report closes.
		const name = document.getElementById('name');
		if (!name.value.trim() && window.ReviewAuth && ReviewAuth.signedIn())
			name.value = ReviewAuth.who().name || ReviewAuth.who().email;
		if (clientErrors().some((item) => item.field === 'name')) {
			error.textContent = rc.t('compareName');
			return;
		}
		const stored = savedCompare();
		const kept = stored && stored.id === report.id ? stored : null;
		const limits = report.limits || {};
		compareTarget = {
			id: report.id,
			url: urls[0],
			queue: urls.slice(1),
			total: urls.length,
			report,
			frameworks: kept
				? kept.frameworks
				: current.frameworks && current.frameworks.length
					? current.frameworks
					: selectedFrameworks(),
			tools: kept ? kept.tools : selectedTools(),
			pages: kept ? kept.pages : limits.maxPages || selectedPages(),
			depth: kept ? kept.depth : limits.maxDepth || selectedDepth(),
			done: kept && kept.paid ? kept.done || [] : [],
			paid: false,
		};
		// Competitors already paid for go straight on; otherwise the server's total is shown before anything starts.
		if (!(kept && kept.paid)) {
			const target = compareTarget;
			const answer = await confirmCompare(target, urls);
			if (answer === false) {
				compareTarget = null;
				return;
			}
			if (answer) target.confirmed = true;
			compareTarget = target;
		}
		try {
			sessionStorage.setItem(COMPARE_KEY, JSON.stringify(compareTarget));
		} catch (storageError) {
			/* only a payment round trip needs it */
		}
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_compare', 'URL Review', report.host || '');
		closeDashboard();
		// requestSubmit would stop on the empty required address of a report opened from a link.
		reviewForm.dispatchEvent(new Event('submit', { cancelable: true }));
	}

	function compareDone(compare, tail) {
		const failed = compare.failed || [];
		const host = (compare.report && compare.report.host) || cc.t('runYourSite');
		return [cc.t('runDone', { host }), failed.length ? cc.t('runNotDone', { list: failed.join(', ') }) : '', tail]
			.filter(Boolean)
			.join(' ');
	}

	// compare.done: the competitor reviews that finished. Two or more open with the report as one
	// comparison, so every competitor is side by side and not only the last one.
	// The base report is drawn again behind the comparison and stays in the address, so closing the comparison
	// goes back to it and not to the competitor that finished last. reasons: why each failed competitor stopped.
	async function openCompared(compare, reasons) {
		const ids = [compare.id].concat(compare.done || []);
		if (ids.length < 3 || !window.QAReviewMulti) return;
		const id = await QAReviewMulti.save(ids, 'review', null);
		if (!id) {
			setStatus(
				compareDone(
					compare,
					cc.t('runOpenAll', { host: (compare.report && compare.report.host) || cc.t('runYourSite') })
				),
				true
			);
			return;
		}
		history.pushState(
			null,
			'',
			location.pathname + '?report=' + encodeURIComponent(compare.id) + '&comparison=' + encodeURIComponent(id)
		);
		await reopenFixList(compare.id);
		QAReviewMulti.load(id, {
			failed: (compare.failed || []).map((host) => ({ host, note: (reasons || {})[host] || '' })),
		});
	}

	function compareStep(compare) {
		const total = compare.total || 1;
		return total > 1 ? cc.t('runStep', { n: total - (compare.queue || []).length, total }) : '';
	}

	// Natural competitors (functions/url-review-rivals.js): the reader picks any or many, and each one with
	// a public review is set next to this report, in full once it is paid and under the frost before.
	// field: the kind of competition picked ("" is the site's own field, "topic" a typed topic).
	const rivals = { id: '', data: null, picked: new Set(), open: false, field: '', topic: '', asked: '' };

	function paintRivals(report, sample) {
		const box = document.getElementById('rivals');
		if (!box) return;
		rivals.id = report && !sample && report.status !== 'stopped' && report.insights ? report.id : '';
		rivals.field = '';
		rivals.topic = '';
		box.hidden = !rivals.id;
		if (!rivals.id) return;
		loadRivals(report);
	}

	function loadRivals(report) {
		const box = document.getElementById('rivals');
		const asked = [rivals.id, rivals.field, rivals.topic].join('|');
		rivals.asked = asked;
		rivals.data = null;
		rivals.picked.clear();
		box.innerHTML = rivalsHead(report) + '<p class="meta-line" role="status">' + esc(cc.t('rivalsLooking')) + '</p>';
		wireRivalsKind(report);
		fetch(endpoint() + '/review/rivals', {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(
				Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, {
					id: rivals.id,
					field: rivals.field,
					topic: rivals.field === 'topic' ? rivals.topic : '',
				})
			),
		})
			.then((res) =>
				res.json().then((body) => {
					if (!res.ok) throw new Error(body.error || cc.t('rivalsFailed'));
					return body;
				})
			)
			.then((body) => {
				if (rivals.asked !== asked) return;
				rivals.data = body.rivals || { list: [] };
				// A picked field shows all it found; the site's own field shows the ones already reviewed.
				rivals.data.list.filter((row) => rivals.field || row.ready).forEach((row) => rivals.picked.add(row.host));
				drawRivals(report);
			})
			.catch((error) => {
				if (rivals.asked !== asked) return;
				if (!rivals.field) {
					box.hidden = true;
					return;
				}
				rivals.data = { list: [], error: error.message };
				drawRivals(report);
			});
	}

	function rivalsFieldName() {
		return rivals.field === 'topic' ? rivals.topic : rivals.field ? cc.kind(rivals.field) : '';
	}

	function rivalsHead(report) {
		const intro = rivals.field
			? cc.t('rivalsFieldIntro', { field: strong(rivalsFieldName()), site: strong(report.host) })
			: cc.t('rivalsIntro', { site: strong(report.host) });
		const topic = rivals.field === 'topic';
		const options = ['<option value="">' + esc(cc.t('kindSame', { site: report.host })) + '</option>']
			.concat(
				cc
					.kinds()
					.map(
						(id) =>
							'<option value="' +
							id +
							'"' +
							(rivals.field === id ? ' selected' : '') +
							'>' +
							esc(cc.kind(id)) +
							'</option>'
					)
			)
			.concat('<option value="topic"' + (topic ? ' selected' : '') + '>' + esc(cc.t('kindTopic')) + '</option>');
		return (
			'<h3 class="cmp-h">' +
			esc(cc.t('rivalsTitle')) +
			'</h3>' +
			'<div class="rivals-kind no-print"><label for="rivals-kind">' +
			esc(cc.t('kindLabel')) +
			'</label><select id="rivals-kind">' +
			options.join('') +
			'</select>' +
			'<input id="rivals-topic" type="text" maxlength="60" autocomplete="off" aria-label="' +
			esc(cc.t('kindTopic')) +
			'" placeholder="' +
			esc(cc.t('kindTopicPh')) +
			'" value="' +
			esc(rivals.topic) +
			'"' +
			(topic ? '' : ' hidden') +
			'>' +
			'<button class="btn btn-ghost" id="rivals-topic-go" type="button"' +
			(topic ? '' : ' hidden') +
			'>' +
			esc(cc.t('kindSearch')) +
			'</button></div>' +
			'<p class="meta-line">' +
			intro +
			'</p>'
		);
	}

	function wireRivalsKind(report) {
		const select = document.getElementById('rivals-kind');
		const topic = document.getElementById('rivals-topic');
		const go = document.getElementById('rivals-topic-go');
		const search = () => {
			const value = topic.value.replace(/\s+/g, ' ').trim();
			if (value.length < 2) return topic.focus();
			rivals.field = 'topic';
			rivals.topic = value;
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_rivals_kind', 'URL Review', 'topic');
			loadRivals(report);
		};
		select.addEventListener('change', () => {
			if (select.value === 'topic') {
				topic.hidden = false;
				go.hidden = false;
				topic.focus();
				return;
			}
			rivals.field = select.value;
			rivals.topic = '';
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_rivals_kind', 'URL Review', select.value || 'same');
			loadRivals(report);
		});
		go.addEventListener('click', search);
		topic.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter') return;
			event.preventDefault();
			search();
		});
	}

	function drawRivals(report) {
		const box = document.getElementById('rivals');
		const list = (rivals.data && rivals.data.list) || [];
		if (!list.length) {
			const why =
				rivals.data && rivals.data.error ? rivals.data.error : cc.t(rivals.field ? 'rivalsFieldNone' : 'rivalsNone');
			box.innerHTML = rivalsHead(report) + '<p class="muted" role="status">' + esc(why) + '</p>';
			wireRivalsKind(report);
			return;
		}
		const picked = list.filter((row) => rivals.picked.has(row.host));
		const options = list
			.map((row) => {
				const facts = [row.rank ? '#' + row.rank.toLocaleString(cc.lang) : '', row.ready ? '' : cc.t('rivalsNotYet')]
					.filter(Boolean)
					.join(' · ');
				return (
					'<label class="rival-option"><input type="checkbox" value="' +
					esc(row.host) +
					'"' +
					(rivals.picked.has(row.host) ? ' checked' : '') +
					'> <span translate="no">' +
					esc(row.host) +
					'</span>' +
					(facts ? '<small>' + esc(facts) + '</small>' : '') +
					'</label>'
				);
			})
			.join('');
		box.innerHTML =
			rivalsHead(report) +
			'<details class="rivals-pick"' +
			(rivals.open ? ' open' : '') +
			'><summary>' +
			esc(picked.length ? cc.t('rivalsPick', { n: picked.length }) : cc.t('rivalsChoose')) +
			'</summary>' +
			'<div class="rivals-options" role="group" aria-label="' +
			esc(cc.t('rivalsChoose')) +
			'">' +
			options +
			'</div></details>' +
			(report.compare
				? ''
				: '<p class="rivals-add no-print"><button class="btn btn-ghost" id="rivals-add" type="button"' +
					(picked.length ? '' : ' disabled') +
					'>' +
					esc(cc.t('rivalsAdd')) +
					'</button> <span class="meta-line" id="rivals-added" role="status"></span></p>') +
			(picked.length
				? rivalsTable(report, picked, !!rivals.data.paid)
				: '<p class="muted">' + esc(cc.t('rivalsPickOne')) + '</p>');
		wireRivalsKind(report);
		box.querySelector('.rivals-pick').addEventListener('toggle', (event) => {
			rivals.open = event.target.open;
		});
		const add = document.getElementById('rivals-add');
		if (add)
			add.addEventListener('click', () => {
				if (document.getElementById('compare-ask').hidden) paintCompare(report, false);
				const done = addCompareHosts(picked.map((row) => row.host));
				document.getElementById('rivals-added').textContent = [
					done.added ? cc.t('rivalsAdded', { n: done.added }) : '',
					done.full ? cc.t('rivalsBoxesFull') : '',
				]
					.filter(Boolean)
					.join(' ');
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent('qa_review_rivals_add', 'URL Review', rivals.field || 'same');
			});
		box.querySelectorAll('.rivals-options input').forEach((input) =>
			input.addEventListener('change', () => {
				if (input.checked) rivals.picked.add(input.value);
				else rivals.picked.delete(input.value);
				drawRivals(report);
			})
		);
		box.querySelectorAll('[data-rival-full]').forEach((button) =>
			button.addEventListener('click', () => {
				const row = list.find((item) => item.host === button.getAttribute('data-rival-full'));
				if (!row || !row.compare) return;
				paintCompare(Object.assign({}, report, { compare: row.compare }), false);
				document.getElementById('compare-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
			})
		);
		box
			.querySelectorAll('[data-rival-run]')
			.forEach((button) =>
				button.addEventListener('click', () => startCompare([button.getAttribute('data-rival-run')]))
			);
	}

	// One column per site. On a preview the competitors' cells hold placeholders under the frost:
	// the server sends no competitor score until the report is paid.
	// Each row's leader gets the check the head-to-head uses; open problems lead when fewest.
	function rivalsTable(report, picked, paid) {
		const score = report.insights.score || {};
		const ownArea = (name) => {
			const area = (score.areas || {})[name];
			return area && typeof area.score === 'number' ? area.score : null;
		};
		const kpi = (cmp, key) => (cmp.kpis || []).find((item) => item.key === key) || {};
		const areaOf = (cmp, name) => (cmp.areas || []).find((item) => item.area === name) || {};
		const read = (row, pick) => (paid && row.compare ? pick(row.compare) : null);
		const open = score.totals ? (score.totals.fail || 0) + (score.totals.risk || 0) : null;
		const rows = [[cc.t('overall'), score.overall, (row) => read(row, (cmp) => cmp.overall.rival), 'high']]
			.concat(
				['SEO', 'GEO', 'Analytics', 'Security', 'Accessibility', 'Performance'].map((name) => [
					cc.area(name),
					ownArea(name),
					(row) => read(row, (cmp) => areaOf(cmp, name).rival),
					'high',
				])
			)
			.concat([
				[cc.t('rivalsOpen'), open, (row) => read(row, (cmp) => kpi(cmp, 'open').rival), 'low'],
				[
					cc.t('rivalsWon'),
					null,
					(row) => read(row, (cmp) => (cmp.dominance ? cmp.dominance.own + '–' + cmp.dominance.rival : null)),
					'',
				],
				[cc.t('rivalsRank'), null, (row) => (row.rank ? '#' + row.rank.toLocaleString(cc.lang) : null), ''],
			]);
		const td = (value, best, own, toned) => {
			const cls = [own ? 'rival-own' : '', value != null && value === best ? 'won' : '', value == null ? 'muted' : '']
				.filter(Boolean)
				.join(' ');
			const body =
				value == null
					? '–'
					: toned
						? '<b style="color:' + scoreColor(value) + '">' + value + '</b>'
						: '<span>' + esc(String(value)) + '</span>';
			return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + body + '</td>';
		};
		const frost = '<td class="rival-frost" aria-hidden="true">00</td>';
		const body = rows
			.map(([label, own, pick, lead], index) => {
				const values = picked.map(pick);
				const numbers = [own].concat(values).filter((value) => typeof value === 'number');
				const best =
					paid && lead && numbers.length > 1 ? (lead === 'high' ? Math.max : Math.min).apply(null, numbers) : null;
				const toned = index < 7;
				return (
					'<tr><th scope="row">' +
					esc(label) +
					'</th>' +
					td(own, best, true, toned) +
					picked
						.map((row, i) => (!paid && index < rows.length - 1 ? frost : td(values[i], best, false, toned)))
						.join('') +
					'</tr>'
				);
			})
			.join('');
		const actions = paid
			? '<tr class="rival-actions"><th></th><td class="rival-own"></td>' +
				picked
					.map(
						(row) =>
							'<td>' +
							(row.compare
								? '<button class="btn btn-ghost" type="button" data-rival-full="' +
									esc(row.host) +
									'">' +
									esc(cc.t('rivalsFull')) +
									'</button>'
								: '<button class="btn btn-ghost" type="button" data-rival-run="' +
									esc(row.host) +
									'">' +
									esc(cc.t('rivalsRun')) +
									'</button>') +
							'</td>'
					)
					.join('') +
				'</tr>'
			: '';
		return (
			'<div class="compare-scroll' +
			(paid ? '' : ' rivals-locked') +
			'"><table class="compare-table rivals-table"><thead><tr><th scope="col">' +
			esc(cc.t('rivalsMetric')) +
			'</th><th scope="col" class="rival-own" translate="no">' +
			esc(report.host) +
			'</th>' +
			picked.map((row) => '<th scope="col" class="rival-col" translate="no">' + esc(row.host) + '</th>').join('') +
			'</tr></thead><tbody>' +
			body +
			actions +
			'</tbody></table></div>' +
			(paid ? '' : '<p class="meta-line">' + esc(cc.t('rivalsLocked')) + '</p>')
		);
	}

	function showComparing(compare) {
		const own = (compare.report && compare.report.host) || cc.t('runYourSite');
		const many = (compare.queue || []).length + 1;
		document.getElementById('compare-run-text').textContent =
			many > 1
				? cc.t('runComparingMany', { own, n: many, at: COMPARE_AT_ONCE })
				: cc.t('runComparingOne', { own, rival: compare.url, step: compareStep(compare) });
		document.getElementById('compare-running-text').textContent =
			many > 1
				? cc.t('runRunningMany', { n: many })
				: cc.t('runRunningOne', { rival: compare.url, step: compareStep(compare) });
		const run = document.getElementById('compare-run');
		run.hidden = false;
		document.getElementById('compare-running').hidden = false;
		document.getElementById('compare-stop').disabled = true;
		lockCompare(true);
		// The report closes onto the top of the page, so the progress is brought into view and read out.
		run.tabIndex = -1;
		run.scrollIntoView({ block: 'center' });
		run.focus({ preventScroll: true });
	}

	function hideComparing() {
		document.getElementById('compare-run').hidden = true;
		document.getElementById('compare-running').hidden = true;
		document.getElementById('compare-run-text').textContent = '';
		document.getElementById('compare-running-text').textContent = '';
		paintCompareRows(null);
		lockCompare(false);
	}

	const COMPARE_AT_ONCE = 3;
	let comparePool = null;
	let batchPool = null;

	function batchCopy(key, vars) {
		return window.QAReviewBatchCopy ? QAReviewBatchCopy.t(key, vars) : key;
	}

	async function batchPost(path, body) {
		const res = await fetch(endpoint() + path, {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, body || {})),
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			const error = new Error(data.error || batchCopy('fixList'));
			error.body = data;
			error.status = res.status;
			throw error;
		}
		return data;
	}

	// Bulk many-URL run (#3737): signed-in, pass credits for every URL, sequential, persist + email on finish.
	async function startBulkBatch() {
		const bc = window.QAReviewBatch;
		if (!bc) return;
		if (!signedIn()) {
			setStatus(batchCopy('signIn'), true);
			if (window.ReviewAuth) ReviewAuth.focus();
			return;
		}
		const parsed = bc.parseList(bc.listText(), { leadUrl: bc.leadUrl(), max: bc.batchMax() });
		if (parsed.error) {
			const msg =
				(parsed.problems || []).map(bc.problemText).join(' ') ||
				batchCopy(parsed.code || 'fixList', { max: bc.batchMax() });
			setStatus(msg, true);
			document.getElementById('batch-error').textContent = msg;
			return;
		}
		// Every row's run is checked against these fields; one missing would fail all of them (#3975).
		const fieldErrors = clientErrors().filter((item) => item.field !== 'url' && item.field !== 'email');
		// "The site is mine" is checked per row against the mail domain, so check every host here (#3979).
		const email = document.getElementById('email').value.trim();
		const foreign =
			reasonCode() === 'own'
				? parsed.urls.filter((row) => ownMailMismatch(email, row.host)).map((row) => row.host)
				: [];
		if (foreign.length) {
			fieldErrors.push({
				field: 'email',
				message: window.QAReviewReportCopy.word('fieldError', 'ownMailDomain') + ' ' + foreign.join(', '),
			});
		}
		markFields(fieldErrors);
		if (fieldErrors.length) {
			setStatus(fieldErrors[0].message, true);
			document.getElementById('batch-error').textContent = fieldErrors[0].message;
			const first = document.getElementById(fieldErrors[0].field + '-error');
			if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
			return;
		}
		document.getElementById('batch-error').textContent = '';
		if (!standing) await loadStanding();
		// A free-runs address runs every review free, so its batch needs no pass (#3972).
		const free = !!(standing && standing.free);
		const pass = passOn();
		const left = pass && pass.runsLeft != null ? pass.runsLeft : 0;
		if (!free && (!pass || left < parsed.urls.length)) {
			const msg =
				left <= 0 ? batchCopy('needCreditsNone') : batchCopy('needCredits', { need: parsed.urls.length, left });
			setStatus(msg, true);
			// The status line sits by the button, far below the list; say it where the list is too (#3932).
			const listError = document.getElementById('batch-error');
			listError.textContent = msg;
			listError.scrollIntoView({ block: 'center', behavior: 'smooth' });
			return;
		}
		if (!termsOk) {
			askTerms(
				() => startBulkBatch(),
				parsed.urls.map((row) => row.url)
			);
			return;
		}
		if (activeRun) {
			setStatus(batchCopy('busy'), true);
			return;
		}
		setStatus(batchCopy('starting'), false);
		// Show state at once (#3932): the panel, the meter, and a held button, before the server answers.
		activeRun = 'batch';
		reviewBtn.disabled = true;
		bc.paintStarting(parsed.urls);
		// Run sits far below the list; bring the panel that tracks every row on screen.
		document.getElementById('batch-panel').scrollIntoView({ block: 'center', behavior: 'smooth' });
		document.getElementById('run-log').innerHTML = '';
		if (window.ReviewProgress) ReviewProgress.start({ host: parsed.urls[0].host, pages: selectedPages() });
		appendLog(batchCopy('starting'));
		let batch;
		try {
			const started = await batchPost('/account/batch/start', {
				text: bc.listText(),
				leadUrl: bc.leadUrl(),
				leadFromReport: bc.leadFromReport(),
				leadReportId: current && current.report ? current.report.id : '',
				frameworks: selectedFrameworks(),
				tools: selectedTools(),
				pages: selectedPages(),
				depth: selectedDepth(),
				lang: document.documentElement.lang || 'en',
				name: document.getElementById('name').value,
			});
			batch = started.batch;
			if (bc.setLimits) bc.setLimits({ batchMax: started.batchMax || batch.batchMax, agency: started.agency });
		} catch (error) {
			const body = error.body || {};
			activeRun = '';
			reviewBtn.disabled = false;
			if (window.ReviewProgress) ReviewProgress.reset();
			const panel = document.getElementById('batch-panel');
			if (panel) panel.hidden = true;
			setStatus(body.error || error.message || batchCopy('needCreditsNone'), true);
			return;
		}
		bc.remember(batch);
		history.replaceState(null, '', location.pathname + '?batch=' + encodeURIComponent(batch.id) + location.hash);
		await runBulkBatch(batch);
	}

	async function runBulkBatch(batch) {
		const bc = window.QAReviewBatch;
		const pool = { batch, stopping: false };
		batchPool = pool;
		activeRun = 'batch';
		reviewBtn.disabled = true;
		stopBtn.disabled = false;
		const stopBatchBtn = document.getElementById('batch-stop');
		if (stopBatchBtn) stopBatchBtn.hidden = false;
		const runLog = document.getElementById('run-log');
		runLog.classList.add('is-live');
		// The meter keeps running from startBulkBatch and is restarted per row in runBulkRow.
		if (bc) bc.paintPanel(batch);
		try {
			for (let index = 0; index < batch.rows.length; index += 1) {
				if (pool.stopping) break;
				const row = batch.rows[index];
				if (row.state !== 'waiting') continue;
				try {
					await runBulkRow(pool, index);
				} catch (error) {
					if (error.body && error.body.signIn) {
						if (window.ReviewProgress) ReviewProgress.reset();
						ReviewAuth.expire(error.message);
						ReviewAuth.focus();
						setStatus(error.message, true);
						break;
					}
					if (error.paymentRequired) {
						if (window.ReviewProgress) ReviewProgress.reset();
						setStatus(batchCopy('needCreditsNone'), true);
						break;
					}
					if (formError(error)) {
						if (window.ReviewProgress) ReviewProgress.reset();
						markFields(error.fields.filter((item) => item.field !== 'url'));
						pool.refused = error.message;
						appendLog(error.message);
						try {
							pool.batch = await batchPost('/account/batch/stop', { id: pool.batch.id });
						} catch (stopError) {
							/* the rows left waiting reopen with the batch */
						}
						break;
					}
					throw error;
				}
				if (bc) bc.paintPanel(pool.batch);
			}
		} finally {
			runLog.classList.remove('is-live');
			activeRun = '';
			batchPool = null;
			reviewBtn.disabled = false;
			stopBtn.disabled = true;
			loadStanding();
			if (bc) bc.paintPanel(pool.batch);
			const finalStatus = document.getElementById('batch-panel-status');
			if (pool.refused) {
				// "Stopped" alone reads as a hang; say why next to the rows (#3979).
				if (finalStatus) finalStatus.textContent += ' ' + pool.refused;
				setStatus(pool.refused, true);
			} else if (finalStatus && pool.batch.status !== 'running') setStatus(finalStatus.textContent, false);
			if (pool.leadPayload && !pool.stopping) {
				layer = 'All';
				render(pool.leadPayload);
				dash.scrollTop = 0;
			}
		}
	}

	const BATCH_ROW_TRIES = 3;

	// A field of the form (not the row's URL) was refused: every row would fail the same way, so the batch stops.
	function formError(error) {
		return !!(error && error.fields && error.fields.some((item) => item.field !== 'url'));
	}

	async function runBulkRow(pool, index) {
		const batch = pool.batch;
		const row = batch.rows[index];
		let lastError = null;
		for (let tryN = 1; tryN <= BATCH_ROW_TRIES; tryN += 1) {
			if (pool.stopping) return;
			const runId = hexId();
			activeRun = runId;
			row.state = 'running';
			// Paint and start the meter before the server round-trip, so the row never looks idle (#3932).
			if (window.QAReviewBatch) QAReviewBatch.paintPanel(pool.batch);
			const progressText =
				tryN > 1
					? batchCopy('retryingHost', { host: row.host, n: tryN, max: BATCH_ROW_TRIES })
					: batchCopy('running', { n: index + 1, total: batch.rows.length, host: row.host });
			setStatus(progressText, false);
			if (window.ReviewProgress) ReviewProgress.start({ host: row.host, pages: batch.pages || selectedPages() });
			appendLog(progressText);
			try {
				await batchPost('/account/batch/row', {
					id: batch.id,
					index,
					state: 'running',
					note: tryN > 1 ? batchCopy('retrying', { n: tryN, max: BATCH_ROW_TRIES }) : '',
				});
			} catch (error) {
				/* paint continues; server catches up on done */
			}
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_start', 'URL Review', 'batch');
			fetch(endpoint() + '/place', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ runId: runId }),
			}).catch(() => {});
			const bulkReviewBody = async (opts) => {
				const body = JSON.parse(await reviewPayload(null, row.url, runId, opts));
				body.frameworks = batch.frameworks && batch.frameworks.length ? batch.frameworks : body.frameworks;
				body.tools = batch.tools && batch.tools.length ? batch.tools : body.tools;
				if (batch.pages) body.pages = batch.pages;
				if (batch.depth) body.depth = batch.depth;
				if (body.reasonCode === 'compare') body.reasonCode = 'allowed';
				return JSON.stringify(body);
			};
			try {
				const res = await requestReview(bulkReviewBody);
				const payload = await readStream(res, row.url);
				if (!payload || !payload.report) throw new Error(rc.word('fieldError', 'noReport'));
				const stopped = payload.report.status === 'stopped';
				const overall =
					payload.report.insights && payload.report.insights.score ? payload.report.insights.score.overall : null;
				const patch = {
					id: batch.id,
					index,
					state: pool.stopping || stopped ? 'stopped' : 'done',
					reviewId: payload.report.id || '',
					overall: typeof overall === 'number' ? overall : null,
					note: stopped ? 'Stopped.' : '',
				};
				const updated = await batchPost('/account/batch/row', patch);
				pool.batch = updated;
				if (window.ReviewProgress) ReviewProgress.finish(stopped || pool.stopping ? 'stopped' : 'ready');
				if (window.QAReviewBatch) QAReviewBatch.paintPanel(updated);
				if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_done', 'URL Review', payload.report.host);
				// The report modal covers the batch panel, so the lead report opens once every row has run (#3932).
				if (!pool.stopping && index === 0) pool.leadPayload = payload;
				return;
			} catch (error) {
				lastError = error;
				if (error.body && error.body.signIn) throw error;
				if (error.paymentRequired) throw error;
				if (formError(error)) throw error;
				if (pool.stopping) return;
				if (tryN < BATCH_ROW_TRIES) continue;
			}
		}
		const error = lastError || new Error(rc.word('fieldError', 'reviewFailed'));
		const field = (error.fields || []).find((item) => item.field === 'url');
		const note = ((field && field.message) || error.message || rc.word('fieldError', 'reviewFailed')).replace(
			/([^.!?])\s*$/,
			'$1.'
		);
		const rescue = !!(error.body && error.body.code === 'inconclusive');
		if (window.ReviewProgress) ReviewProgress.fail();
		try {
			pool.batch = await batchPost('/account/batch/row', {
				id: batch.id,
				index,
				state: rescue ? 'rescue' : 'failed',
				note: (rescue ? batchCopy('rescueNote') + ' ' : '') + note.slice(0, 200),
			});
		} catch (updateError) {
			row.state = rescue ? 'rescue' : 'failed';
			row.note = note;
		}
		if (rescue) showInconclusive(error.body);
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_blocked', 'URL Review', note);
	}

	async function stopBulkBatch() {
		if (!batchPool) return;
		batchPool.stopping = true;
		setStatus(batchCopy('stopping'), false);
		try {
			const updated = await batchPost('/account/batch/stop', { id: batchPool.batch.id });
			batchPool.batch = updated;
			if (window.QAReviewBatch) QAReviewBatch.paintPanel(updated);
		} catch (error) {
			/* local stop flag still skips waiting rows */
		}
		if (activeRun && activeRun !== 'batch') {
			try {
				await fetch(endpoint() + '/stop', {
					method: 'POST',
					credentials: 'include',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, { runId: activeRun })),
				});
			} catch (error) {
				/* stop is best-effort */
			}
		}
	}

	async function openSavedBatch(id) {
		if (!id || !signedIn()) return;
		try {
			const batch = await batchPost('/account/batch/open', { id });
			if (window.QAReviewBatch) {
				QAReviewBatch.remember(batch);
				QAReviewBatch.setMode('many');
				QAReviewBatch.paintPanel(batch);
			}
			if (batch.status === 'running') {
				document.getElementById('run-log').innerHTML = '';
				await runBulkBatch(batch);
			}
		} catch (error) {
			setStatus(error.message || batchCopy('fixList'), true);
		}
	}

	async function downloadBatchAgencyRollup() {
		const panel = document.getElementById('batch-panel');
		const id =
			(location.search.match(/[?&]batch=([A-Za-z0-9]+)/) || [])[1] ||
			(window.QAReviewBatch && QAReviewBatch.rememberedId());
		if (!id) return;
		setStatus(batchCopy('agencyRollupBusy'), false);
		try {
			const batch = await batchPost('/account/batch/open', { id });
			const reportIds = batch.doneIds || [];
			const hosts = batch.doneHosts || (batch.rows || []).filter((row) => row.state === 'done').map((row) => row.host);
			if (!reportIds.length) return;
			const body = await batchPost('/account/agency/rollup', {
				scope: 'batch',
				format: 'csv',
				reportIds,
				hosts,
			});
			const csv = body.csv || '';
			const name = body.csvFilename || 'qa-lab-multi-site-summary.csv';
			triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), name);
			setStatus(batchCopy('agencyRollupHint'), false);
		} catch (error) {
			setStatus(error.message || batchCopy('agencyRollupHint'), true);
		}
		if (panel) panel.hidden = false;
	}

	async function saveBatchComparison() {
		const panel = document.getElementById('batch-panel');
		const id =
			(location.search.match(/[?&]batch=([A-Za-z0-9]+)/) || [])[1] ||
			(window.QAReviewBatch && QAReviewBatch.rememberedId());
		if (!id || !window.QAReviewMulti) return;
		setStatus(batchCopy('savingCompare'), false);
		try {
			const batch = await batchPost('/account/batch/open', { id });
			const ids = batch.doneIds || [];
			if (ids.length < 2) return;
			const comparisonId = await QAReviewMulti.save(ids, 'review', null);
			if (!comparisonId) {
				setStatus(batchCopy('saveCompareHint'), true);
				return;
			}
			history.pushState(
				null,
				'',
				location.pathname + '?report=' + encodeURIComponent(ids[0]) + '&comparison=' + encodeURIComponent(comparisonId)
			);
			await reopenFixList(ids[0]);
			QAReviewMulti.load(comparisonId);
		} catch (error) {
			setStatus(error.message || batchCopy('saveCompareHint'), true);
		}
		if (panel) panel.hidden = false;
	}

	function paintCompareRows(pool) {
		let list = document.getElementById('compare-rows');
		if (!list && !pool) return;
		if (!list) {
			list = document.createElement('ol');
			list.id = 'compare-rows';
			list.className = 'compare-rows';
			list.setAttribute('aria-live', 'polite');
			document.getElementById('compare-run').after(list);
		}
		list.hidden = !pool;
		if (!pool) return;
		list.innerHTML = pool.rows
			.map(
				(row) =>
					'<li data-state="' +
					row.state +
					'"><b translate="no">' +
					esc(row.url) +
					'</b> <span>' +
					esc(cc.rowState(row.state)) +
					(row.note ? ' · ' + esc(row.note) : '') +
					'</span></li>'
			)
			.join('');
		const ready = pool.rows.filter((row) => row.state === 'done').length;
		document.getElementById('compare-running-text').textContent = cc.t('runPool', { ready, total: pool.rows.length });
	}

	// The competitors of one comparison run side by side, up to three at a time, each its own review of the
	// same base report. When all have ended, the finished ones open with the report as one comparison.
	async function runComparePool(compare, confirmed) {
		const rows = [compare.url]
			.concat(compare.queue || [])
			.map((url) => ({ url, state: 'waiting', runId: '', note: '', payload: null }));
		const pool = { rows, stopping: false, payment: null, signIn: null };
		comparePool = pool;
		activeRun = 'compare';
		showComparing(compare);
		paintCompareRows(pool);
		reviewBtn.disabled = true;
		stopBtn.disabled = false;
		document.getElementById('compare-stop').disabled = false;
		const runLog = document.getElementById('run-log');
		runLog.innerHTML = '';
		runLog.classList.add('is-live');
		if (window.ReviewProgress) ReviewProgress.reset();
		setStatus(cc.t('runReviewing', { n: rows.length, at: COMPARE_AT_ONCE }), false);
		let next = 0;
		const worker = async () => {
			while (next < rows.length && !pool.stopping && !pool.payment && !pool.signIn)
				await runCompareRow(compare, pool, rows[next++]);
		};
		try {
			await Promise.all(Array.from({ length: Math.min(COMPARE_AT_ONCE, rows.length) }, worker));
		} finally {
			runLog.classList.remove('is-live');
			activeRun = '';
			comparePool = null;
			hideComparing();
			reviewBtn.disabled = false;
			stopBtn.disabled = true;
		}
		endComparePool(compare, pool, confirmed);
	}

	async function runCompareRow(compare, pool, row) {
		row.runId = hexId();
		row.state = 'running';
		paintCompareRows(pool);
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_start', 'URL Review', 'compare');
		fetch(endpoint() + '/place', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ runId: row.runId }),
		}).catch(() => {});
		try {
			const res = await requestReview((opts) => reviewPayload(compare, row.url, row.runId, opts));
			const payload = await readStream(res, row.url);
			if (!payload || !payload.report) throw new Error(rc.word('fieldError', 'noReport'));
			payload.reasonCode = 'compare';
			row.payload = payload;
			row.state = payload.report.status === 'stopped' ? 'stopped' : 'done';
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_done', 'URL Review', payload.report.host);
		} catch (error) {
			if (error.body && error.body.signIn) {
				pool.signIn = pool.signIn || error;
				row.state = 'waiting';
			} else if (error.paymentRequired && error.body && error.body.purpose === 'new-run') {
				pool.payment = pool.payment || error.body;
				row.state = 'payment';
			} else {
				const field = (error.fields || []).find((item) => item.field === 'url');
				row.state = 'failed';
				row.note = ((field && field.message) || error.message || rc.word('fieldError', 'reviewFailed')).replace(
					/([^.!?])\s*$/,
					'$1.'
				);
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent('qa_review_blocked', 'URL Review', (error.body && error.body.error) || row.note);
			}
		}
		paintCompareRows(pool);
	}

	function endComparePool(compare, pool, confirmed) {
		const rows = pool.rows;
		const ran = Object.assign({}, compare, {
			done: (compare.done || []).concat(rows.filter((row) => row.state === 'done').map((row) => row.payload.report.id)),
			failed: (compare.failed || []).concat(rows.filter((row) => row.state === 'failed').map((row) => row.url)),
		});
		const pending = rows.filter((row) => row.state === 'waiting' || row.state === 'payment').map((row) => row.url);
		const last = rows.filter((row) => row.payload).pop();
		// Two or more finished open as one comparison over the base report; one alone is drawn as its pair.
		if (last && ran.done.length < 2) {
			layer = 'All';
			render(last.payload);
			loadStanding();
			dash.scrollTop = 0;
		}
		if (pool.signIn) {
			ReviewAuth.expire(pool.signIn.message);
			ReviewAuth.focus();
			setStatus(pool.signIn.message, true);
			return;
		}
		if (pool.payment && pending.length) {
			// The ones already finished are kept in done and open with the rest once those are paid and run.
			const rest = Object.assign({}, ran, {
				url: pending[0],
				queue: pending.slice(1),
				total: pending.length,
				paid: false,
			});
			try {
				sessionStorage.setItem(COMPARE_KEY, JSON.stringify(rest));
			} catch (storageError) {
				/* only a payment round trip needs it */
			}
			const due = Object.assign({}, pool.payment, {
				compareWith: compare.id,
				competitors: confirmed ? pending.length : 1,
			});
			if (confirmed) location.href = payQuery('new-run', due);
			else openRunPay(due);
			setStatus(cc.t('runPayRest'), true);
			return;
		}
		try {
			sessionStorage.removeItem(COMPARE_KEY);
		} catch (storageError) {
			/* nothing was kept */
		}
		const notStarted =
			pool.stopping && pending.length ? cc.t('runNotStarted', { n: pending.length, list: pending.join(', ') }) : '';
		if (ran.done.length) {
			setStatus(compareDone(ran, notStarted), !!ran.failed.length);
			openCompared(
				ran,
				Object.fromEntries(rows.filter((row) => row.state === 'failed').map((row) => [row.url, row.note]))
			);
			return;
		}
		const why = rows
			.filter((row) => row.note)
			.map((row) => row.url + ': ' + row.note)
			.join(' ');
		if (
			!last &&
			reopenCompare(
				Object.assign({}, compare, { url: rows[0].url, queue: rows.slice(1).map((row) => row.url) }),
				(cc.t('runNoneFinished') + ' ' + why).trim()
			)
		) {
			setStatus(cc.t('runReopened'), true);
			return;
		}
		setStatus(compareDone(ran, notStarted), true);
	}

	function lockCompare(locked) {
		document.querySelectorAll('#compare-go, #compare-add, .compare-remove').forEach((button) => {
			button.disabled = locked;
		});
		compareInputs().forEach((input) => {
			input.disabled = locked;
		});
	}

	function backToReport() {
		if (!current) return;
		dash.classList.add('open');
		document.body.style.overflow = 'hidden';
		document.getElementById('compare').scrollIntoView({ block: 'start' });
	}

	function reopenCompare(compare, message) {
		if (!current || !current.report || current.report.id !== compare.id) return false;
		hideComparing();
		dash.classList.add('open');
		document.body.style.overflow = 'hidden';
		fillCompareBoxes([compare.url].concat(compare.queue || []));
		const input = document.getElementById('compare-url');
		document.getElementById('compare-error').textContent = message;
		document.getElementById('compare').scrollIntoView({ block: 'start' });
		input.focus({ preventScroll: true });
		input.select();
		return true;
	}

	function paintSoftLocalCategory(payload) {
		const execHost = slot('exec');
		const prior = document.getElementById('soft-local-category');
		if (prior) prior.remove();
		const soft = payload && (payload.softPreview || (payload.report && payload.report.softPreview));
		const panel = soft && payload.localCategoryPanel;
		if (!execHost || !soft || !panel || (!panel.maps && !panel.site)) return;
		const block = document.createElement('div');
		block.id = 'soft-local-category';
		block.className = 'soft-local-category no-print';
		const note = document.createElement('p');
		note.className = 'soft-local-category-note meta-line';
		note.textContent = panel.aligned ? rc.t('softLocalCategoryMatch') : rc.t('softLocalCategoryMismatch');
		const group = document.createElement('div');
		group.className = 'soft-local-category-toggle';
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', rc.t('softLocalCategoryTitle'));
		const mapsBtn = document.createElement('button');
		mapsBtn.type = 'button';
		mapsBtn.className = 'soft-local-category-btn is-active';
		mapsBtn.setAttribute('aria-pressed', 'true');
		mapsBtn.textContent = rc.t('softLocalCategoryMaps', { label: panel.maps || '—' });
		const siteBtn = document.createElement('button');
		siteBtn.type = 'button';
		siteBtn.className = 'soft-local-category-btn';
		siteBtn.setAttribute('aria-pressed', 'false');
		siteBtn.textContent = rc.t('softLocalCategorySite', { label: panel.site || '—' });
		const setView = (which) => {
			const mapsOn = which === 'maps';
			mapsBtn.classList.toggle('is-active', mapsOn);
			siteBtn.classList.toggle('is-active', !mapsOn);
			mapsBtn.setAttribute('aria-pressed', String(mapsOn));
			siteBtn.setAttribute('aria-pressed', String(!mapsOn));
		};
		mapsBtn.onclick = () => setView('maps');
		siteBtn.onclick = () => setView('site');
		const title = document.createElement('p');
		title.className = 'soft-local-category-title';
		title.textContent = rc.t('softLocalCategoryTitle');
		group.append(mapsBtn, siteBtn);
		block.append(title, group, note);
		execHost.insertBefore(block, execHost.firstChild);
	}

	function paintExec(report, ins, paid) {
		const host = slot('exec');
		if (!host) return;
		const score = ins.score || {};
		const ranked = (ins.findings || []).filter((item) => item.rank);
		const risks = ranked.slice(0, 3);
		const quick = ranked.filter((item) => item.effort === 'minutes' && risks.indexOf(item) === -1).slice(0, 3);
		const solid = Object.keys(AREA_NOTE).filter((name) => {
			const area = (score.areas || {})[name];
			return area && (area.grade === 'A' || area.grade === 'B');
		});
		const launcher = ins.chat && ins.chat.launcher;
		const solidNote = (name) =>
			name === 'Accessibility' && !(launcher && !launcher.hidden)
				? AREA_NOTE[name]
						.split(', ')
						.filter((part) => part !== cc.areaNote('chatItem'))
						.join(', ')
				: AREA_NOTE[name];
		const sev = score.severities || {};
		const read = (report.limits && report.limits.pagesRead) || (report.pages || []).length;
		const found = foundCount(report.limits);
		const list = (rows) =>
			rows.length
				? '<ul>' +
					rows
						.map(
							(item) =>
								'<li><strong>' +
								esc(said(item, 'title')) +
								'</strong> <span class="meta-line">' +
								esc(cc.area(item.area)) +
								'</span></li>'
						)
						.join('') +
					'</ul>'
				: '<p class="muted">' + esc(rc.t('noneFound')) + '</p>';
		const value = score.overall || 0;
		const letter = score.grade || gradeOf(value);
		host.innerHTML =
			historyBlock(runHistory(report, paid)) +
			'<div class="exec-head"><span class="grade grade-' +
			esc(letter) +
			'">' +
			esc(letter) +
			'</span><p>' +
			esc(healthSummary(ins) || rc.t('outOf', { n: value })).replace(/\.(?=[^\s.])/g, '.<wbr>') +
			'</p></div>' +
			'<p class="meta-line">' +
			esc(
				rc.t('sevLine', {
					critical: sev.critical || 0,
					high: sev.high || 0,
					medium: sev.medium || 0,
					low: sev.low || 0,
				})
			) +
			' · ' +
			esc(rc.t(found ? 'readOf' : 'read', { n: read, found: found })) +
			(report.browser && report.browser.ok ? ' · ' + esc(rc.t('headless')) : '') +
			'</p>' +
			'<div class="exec-cols"><div><h3>' +
			esc(rc.t('risks')) +
			'</h3>' +
			list(risks) +
			'</div><div><h3>' +
			esc(rc.t('quick')) +
			'</h3>' +
			list(quick) +
			'</div><div><h3>' +
			esc(rc.t('solid')) +
			'</h3>' +
			(solid.length
				? '<ul>' +
					solid
						.map(
							(name) =>
								'<li><strong>' +
								esc(cc.area(name)) +
								'</strong> <span class="meta-line">' +
								esc(solidNote(name)) +
								'</span></li>'
						)
						.join('') +
					'</ul>'
				: '<p class="muted">' + esc(rc.t('noSolid')) + '</p>') +
			'</div></div>' +
			(slotRoot
				? ''
				: '<p class="no-print"><button class="btn btn-ghost" id="print-exec" type="button">' +
					esc(rc.t('printSummary')) +
					'</button></p>');
		if (!slotRoot)
			document.getElementById('print-exec').addEventListener('click', () => {
				const sheet = () => {
					document.body.classList.add('printing-exec');
					window.print();
				};
				if (current && current.report && fixListOpen(current.report.id)) {
					sheet();
					return;
				}
				spend('print', () => {
					if (!current.paid) setStatus('The print sheet does not include the report. The attempt is recorded.', false);
					sheet();
				});
			});
	}

	// The few findings to fix first, in plain words with the ways to get each one fixed (#4696).
	function paintFixQueue(ins) {
		const node = slot('fix-queue');
		const ff = window.QAReviewFixFirst;
		if (!node || !ff) return;
		const lang = String(document.documentElement.lang || 'en')
			.slice(0, 2)
			.toLowerCase();
		const words = ff.book(lang);
		const findings = (ins.findings || []).filter((item) => !findingMuted(item));
		const top = ff.queue(findings);
		if (!top.length) {
			node.innerHTML = '<p class="muted">' + esc(rc.t('fixNone')) + '</p>';
			return;
		}
		const rest = ff.openCount(findings) - top.length;
		const fix = window.QAReviewFix;
		node.innerHTML =
			'<p class="muted" data-note>' +
			esc(ff.fill(words.lede, { n: top.length })) +
			'</p><ol class="fix-list fix-queue-list">' +
			top
				.map(
					(item, index) =>
						'<li data-queue-id="' +
						esc(item.id) +
						'"><span class="fix-rank">' +
						(index + 1) +
						'</span><div>' +
						verdictBadge(item.verdict, item.severity) +
						'<span class="badge">' +
						areaFace(item.area) +
						esc(cc.area(item.area)) +
						'</span><strong>' +
						esc(said(item, 'title')) +
						'</strong><p class="fix-queue-why"><span class="fix-queue-label">' +
						esc(words.why) +
						'</span> ' +
						esc(ff.impact(item, lang)) +
						'</p><p class="meta-line">' +
						esc(ff.effort(item, lang)) +
						(item.count > 1 ? ' · ' + esc(rc.t('places', { n: item.count })) : '') +
						'</p>' +
						'<div class="fix-queue-actions">' +
						(window.QAReviewAsk && QAReviewAsk.cardLink ? QAReviewAsk.cardLink(item.id) : '') +
						(fix ? fix.cardLinks(item) : '') +
						(fix && fix.packageLink ? fix.packageLink(item) : '') +
						'</div></div></li>'
				)
				.join('') +
			'</ol>' +
			(rest > 0 ? '<p class="meta-line">' + esc(ff.fill(words.more, { n: rest })) + '</p>' : '');
	}

	function paintFixFirst(ins, paid) {
		const top = (ins.findings || [])
			.filter((item) => item.rank && !findingMuted(item))
			.slice(0, slotRoot ? undefined : 10);
		slot('fix-first').innerHTML = top.length
			? '<p class="muted" data-note>' +
				esc(rc.t('fixIntro')) +
				'</p><ol class="fix-list">' +
				top
					.map(
						(item) =>
							'<li' +
							(item.teaser ? ' class="finding-teaser"' : '') +
							'><span class="fix-rank">' +
							item.rank +
							'</span><div>' +
							verdictBadge(item.verdict, item.severity, item.confidence) +
							'<span class="badge">' +
							areaFace(item.area) +
							esc(cc.area(item.area)) +
							'</span>' +
							'<strong>' +
							esc(said(item, 'title')) +
							'</strong>' +
							'<p class="meta-line">' +
							fadeText(said(item, 'evidence'), paid || item.teaser) +
							'</p>' +
							(item.fix ? '<p class="fix-line">' + fadeText(said(item, 'fix'), paid || item.teaser) + '</p>' : '') +
							'<p class="meta-line">' +
							esc(rc.t('effort', { effort: rc.word('effortWord', item.effort) })) +
							(item.count > 1 ? ' · ' + esc(rc.t('places', { n: item.count })) : '') +
							'</p></div></li>'
					)
					.join('') +
				'</ol>'
			: '<p class="muted">' + esc(rc.t('fixNone')) + '</p>';
	}

	function cut(text, max) {
		const raw = String(text || '');
		return raw.length > max ? raw.slice(0, max - 1).replace(/\s+\S*$/, '') + ' …' : raw;
	}

	function paintPreviews(ins) {
		const g = (ins.previews && ins.previews.google) || {};
		const s = (ins.previews && ins.previews.social) || {};
		const icon = g.icon
			? '<img src="' + esc(g.icon) + '" alt="" referrerpolicy="no-referrer" loading="lazy" data-fallback="dot">'
			: '<span class="serp-dot"></span>';
		const notes = [];
		if (g.titleCut) notes.push(rc.t('titleCut'));
		if (!g.description) notes.push(rc.t('noDescription'));
		else if (g.descriptionCut) notes.push(rc.t('descriptionCut'));
		if (!g.icon) notes.push(rc.t('noFavicon'));
		const shareNotes = [];
		if (!s.image) shareNotes.push(rc.t('noOgImage'));
		if (s.fallback) shareNotes.push(rc.t('ogFallback'));
		if (!s.card) shareNotes.push(rc.t('noTwitterCard'));
		slot('previews').innerHTML =
			'<div><div class="serp notranslate" translate="no"><div class="serp-site">' +
			icon +
			'<div>' +
			esc(g.site || '') +
			'<small>https://' +
			esc(g.url || '') +
			'</small></div></div>' +
			'<h3>' +
			esc(cut(g.title || rc.t('noTitle'), 62)) +
			'</h3><p>' +
			esc(cut(g.description || rc.t('googlePicks'), 160)) +
			'</p></div>' +
			'<p class="preview-note">' +
			esc(notes.join(' ') || rc.t('serpFits')) +
			'</p></div>' +
			'<div><div class="share notranslate" translate="no"><div class="share-img">' +
			(s.image
				? '<img src="' + esc(s.image) + '" alt="" referrerpolicy="no-referrer" loading="lazy" data-fallback="image">'
				: '<span>' + esc(rc.t('noOgImageBox')) + '</span>') +
			'</div>' +
			'<div class="share-body"><small>' +
			esc(s.host || '') +
			'</small><strong>' +
			esc(cut(s.title || rc.t('noTitle'), 90)) +
			'</strong><p>' +
			esc(s.description || '') +
			'</p></div></div>' +
			'<p class="preview-note">' +
			esc(shareNotes.join(' ') || rc.t('shareFits')) +
			'</p></div>';
		slot('previews')
			.querySelectorAll('img[data-fallback]')
			.forEach((img) => {
				img.addEventListener(
					'error',
					() => {
						const stand = document.createElement('span');
						if (img.getAttribute('data-fallback') === 'dot') stand.className = 'serp-dot';
						else stand.textContent = rc.t('ogNotLoaded');
						img.replaceWith(stand);
					},
					{ once: true }
				);
			});
	}

	function gaugeHtml(label, value, good, poor, max, text) {
		const state = value <= good ? 'pass' : value <= poor ? 'risk' : 'fail';
		const at = Math.min(100, (value / max) * 100);
		return (
			'<div class="gauge ' +
			state +
			'"><div class="gauge-top"><b>' +
			esc(label) +
			'</b><span>' +
			esc(text) +
			'</span></div>' +
			'<div class="gauge-bar" role="img" aria-label="' +
			esc(label + ' ' + text + ', ' + rc.word('gaugeState', state)) +
			'">' +
			'<i style="width:' +
			((good / max) * 100).toFixed(1) +
			'%"></i><i style="width:' +
			(((poor - good) / max) * 100).toFixed(1) +
			'%"></i><i></i><u style="left:' +
			at.toFixed(1) +
			'%"></u></div></div>'
		);
	}

	function speedBlock(psi) {
		if (!psi || !psi.ok) return '';
		const field = psi.field;
		const lighthouse = rc.t('lighthouse', { score: psi.score });
		if (!field) return '<p class="meta-line">' + esc(rc.t('psiNoField')) + ' ' + esc(lighthouse) + '</p>';
		const rows = [];
		if (field.lcp)
			rows.push(
				gaugeHtml('Largest Contentful Paint', field.lcp.p75, 2500, 4000, 6000, (field.lcp.p75 / 1000).toFixed(1) + ' s')
			);
		if (field.inp)
			rows.push(gaugeHtml('Interaction to Next Paint', field.inp.p75, 200, 500, 800, field.inp.p75 + ' ms'));
		if (field.cls)
			rows.push(gaugeHtml('Cumulative Layout Shift', field.cls.p75, 0.1, 0.25, 0.5, String(field.cls.p75)));
		return (
			'<h3 class="speed-title">' +
			esc(rc.t('realVisitors')) +
			'</h3><div class="gauges">' +
			rows.join('') +
			'</div>' +
			'<p class="meta-line">' +
			esc(rc.t(field.scope === 'page' ? 'fieldPage' : 'fieldSite')) +
			' ' +
			esc(lighthouse) +
			'</p>'
		);
	}

	function paintBrowser(report) {
		const host = slot('browser-pass');
		if (!host) return;
		const b = report.browser;
		const speed = speedBlock(report.pagespeed);
		const carbon = carbonLine(report.insights && report.insights.carbon);
		const talk = report.chatTalk;
		if (!b || !b.ok) {
			host.innerHTML =
				speed +
				carbon +
				'<p class="muted">' +
				esc(b && b.error ? rc.t('noBrowserError', { error: b.error }) : rc.t('noBrowser')) +
				'</p>' +
				talkHtml(talk);
			return;
		}
		const start = b.start || {};
		const vit = start.vitals || {};
		const consent = b.consent || {};
		const before = consent.before || { vendors: [], cookies: [] };
		const after = consent.rejected ? consent.after : null;
		const hits = (rows) => (rows || []).reduce((sum, row) => sum + (row.hits || 0), 0);
		const beforeBad = hits(before.vendors) + (before.cookies || []).length;
		const afterBad = after ? hits(after.vendors) + (after.cookies || []).length : 0;
		const pings = (rows) => (rows || []).reduce((sum, row) => sum + (row.denied || 0), 0);
		const quiet = (rows, none) => (pings(rows) ? rc.t('quiet', { n: pings(rows) }) : none);
		const axePages = (b.axe && b.axe.ran && b.axe.pages) || [];
		const rules = new Map();
		axePages.forEach((page) =>
			(page.violations || []).forEach((rule) => {
				const row = rules.get(rule.id) || {
					id: rule.id,
					impact: rule.impact,
					help: rule.help,
					helpUrl: rule.helpUrl,
					nodes: 0,
					pages: 0,
				};
				row.nodes += rule.nodes;
				row.pages += 1;
				rules.set(rule.id, row);
			})
		);
		const mobile = b.mobile || {};
		const tablet = b.tablet || {};
		const errors = (b.console && b.console.errors) || 0;
		const failed = (b.failed && b.failed.count) || 0;
		const watch = b.watch || {};
		const watchAfter = consent.rejected ? watch.after : null;
		const printers = (row) =>
			row
				? [
						...new Set(
							[].concat(...['canvas', 'fonts', 'webgl', 'audio'].map((key) => (row.fingerprint || {})[key] || []))
						),
					]
				: [];
		const recording = (row) => (row ? (row.recorders || []).filter((rr) => rr.sent).map((rr) => rr.name) : []);
		const typedTo = (row) => (row && row.typed ? row.typed.sent.map((s) => s.host) : []);
		const spied = watch.before
			? printers(watch.before).filter((h) => (watch.before.guards || []).indexOf(h) === -1).length +
				recording(watch.before).length +
				typedTo(watch.before).length +
				typedTo(watchAfter).length
			: 0;
		const watchText = watch.before
			? [
					printers(watch.before).length ? rc.t('fpScripts', { n: printers(watch.before).length }) : '',
					recording(watch.before).length ? rc.t('recorders', { n: recording(watch.before).length }) : '',
					typedTo(watch.before).length || typedTo(watchAfter).length ? rc.t('typingSent') : '',
				]
					.filter(Boolean)
					.join(' · ') || rc.t('noneSeen')
			: rc.t('notChecked');
		const tiles = [
			[
				rc.t('tileBefore'),
				beforeBad ? (consent.banner ? 'fail' : 'risk') : 'pass',
				beforeBad ? rc.t('signals', { n: beforeBad }) : quiet(before.vendors, rc.t('nothingTracked')),
			],
			[
				rc.t('tileAfter'),
				after ? (afterBad ? 'fail' : 'pass') : 'unknown',
				after
					? afterBad
						? rc.t('stillTracked', { n: afterBad })
						: quiet(after.vendors, rc.t('trackingStopped'))
					: rc.t(consent.banner ? 'rejectNotFound' : 'noBanner'),
			],
			[
				rc.t('tileWatch'),
				!watch.before
					? 'unknown'
					: spied
						? consent.banner
							? 'fail'
							: 'risk'
						: printers(watch.before).length
							? 'risk'
							: 'pass',
				watchText,
			],
			[
				'axe-core',
				axePages.length ? (rules.size ? 'fail' : 'pass') : 'unknown',
				axePages.length ? rc.t('axeFail', { rules: rules.size, n: axePages.length }) : rc.t('didNotRun'),
			],
			[
				rc.t('tilePhone'),
				mobile.width ? (mobile.overflow > 2 ? 'fail' : 'pass') : 'unknown',
				mobile.width
					? mobile.overflow > 2
						? rc.t('tooWide', { n: mobile.overflow })
						: rc.t('fits', { n: mobile.width })
					: rc.t('notChecked'),
			],
			[
				rc.t('tileFirstPaint'),
				vit.fcp ? (vit.fcp > 3000 ? 'fail' : vit.fcp > 1800 ? 'risk' : 'pass') : 'unknown',
				vit.fcp ? rc.t('labSeconds', { s: (vit.fcp / 1000).toFixed(1) }) : rc.t('notMeasured'),
			],
			[
				rc.t('tileTablet'),
				tablet.width ? (tablet.overflow > 2 ? 'fail' : 'pass') : 'unknown',
				tablet.width
					? tablet.overflow > 2
						? rc.t('tooWide', { n: tablet.overflow })
						: rc.t('fits', { n: tablet.width })
					: rc.t('notChecked'),
			],
			[
				rc.t('tileText'),
				start.renderedWords > 150 ? (start.share < 40 ? 'risk' : 'pass') : 'unknown',
				rc.t('htmlShare', { n: start.share == null ? 100 : start.share }),
			],
			[rc.t('tileErrors'), errors || failed ? 'risk' : 'pass', rc.t('loadErrors', { scripts: errors, files: failed })],
		];
		const cell = (row) => {
			if (!row) return '—';
			const parts = [];
			if (row.hits) parts.push(rc.t('requests', { n: row.hits }));
			if (row.denied) parts.push(rc.t('pings', { n: row.denied }));
			if (row.loads && !parts.length) parts.push(rc.t('loadedNothing'));
			return parts.join(' · ') || '—';
		};
		const names = [];
		(before.vendors || []).concat(after ? after.vendors || [] : []).forEach((row) => {
			if (names.indexOf(row.name) === -1) names.push(row.name);
		});
		const find = (rows, name) => (rows || []).find((row) => row.name === name);
		const cookieList = (rows) =>
			(rows || []).length
				? moreList(
						rows.map((row) => row.name + (row.third ? ' (' + row.domain + ')' : '')),
						', '
					)
				: esc(rc.t('none'));
		const consentRows =
			names
				.map(
					(name) =>
						'<tr><td><strong>' +
						esc(name) +
						'</strong></td><td>' +
						esc(cell(find(before.vendors, name))) +
						'</td><td>' +
						(after ? esc(cell(find(after.vendors, name))) : '—') +
						'</td></tr>'
				)
				.join('') +
			'<tr><td><strong>' +
			esc(rc.t('trackingCookies')) +
			'</strong></td><td class="notranslate" translate="no">' +
			cookieList(before.cookies) +
			'</td><td class="notranslate" translate="no">' +
			(after
				? cookieList(after.cookies) + (after.kept ? ' · ' + esc(rc.t('keptBefore', { n: after.kept })) : '')
				: '—') +
			'</td></tr>' +
			(watch.before
				? [
						[rc.t('fingerprinting'), (row) => printers(row).join(', ') || rc.t('none')],
						[
							rc.t('sessionRecording'),
							(row) =>
								(row.recorders || [])
									.map((rr) => (rr.sent ? rr.name : rc.t('loadedOnly', { name: rr.name })))
									.join(' · ') || rc.t('none'),
						],
						[
							rc.t('typedBefore'),
							(row) =>
								!row.typed
									? rc.t('noContactField')
									: row.typed.sent.length
										? row.typed.sent.map((s) => s.host).join(', ')
										: rc.t('sentNowhere'),
						],
					]
						.map(
							([label, text]) =>
								'<tr><td><strong>' +
								esc(label) +
								'</strong></td><td class="notranslate" translate="no">' +
								esc(text(watch.before)) +
								'</td><td class="notranslate" translate="no">' +
								(watchAfter ? esc(text(watchAfter)) : '—') +
								'</td></tr>'
						)
						.join('')
				: '');
		const bannerLine = consent.banner
			? esc(
					consent.banner === 'A cookie banner'
						? rc.t('bannerGenericShowing')
						: rc.t('bannerShowing', { banner: consent.banner })
				) +
				' ' +
				esc(
					after
						? rc.t('bannerRejected', { label: consent.rejectLabel })
						: consent.banner === 'Sourcepoint'
							? rc.t('bannerFrame')
							: rc.t('bannerNoReject')
				)
			: esc(rc.t('noBannerFirst'));
		const order = { critical: 4, serious: 3, moderate: 2, minor: 1 };
		const axeRows = [...rules.values()]
			.sort((x, y) => order[y.impact] - order[x.impact] || y.nodes - x.nodes)
			.slice(0, slotRoot ? undefined : 10)
			.map(
				(rule) =>
					'<tr data-impact="' +
					esc(rule.impact) +
					'"><td>' +
					esc(rule.help) +
					' <a class="notranslate" translate="no" href="' +
					esc(rule.helpUrl) +
					'" target="_blank" rel="noopener noreferrer">' +
					esc(rule.id) +
					'</a></td><td>' +
					esc(rc.word('impact', rule.impact)) +
					'</td><td>' +
					rule.nodes +
					'</td><td>' +
					rule.pages +
					'</td></tr>'
			)
			.join('');
		const gauge = gaugeHtml;
		const gauges = start.status
			? '<div class="gauges">' +
				gauge('Largest Contentful Paint', vit.lcp || 0, 2500, 4000, 6000, ((vit.lcp || 0) / 1000).toFixed(1) + ' s') +
				gauge('Cumulative Layout Shift', vit.cls || 0, 0.1, 0.25, 0.5, String(vit.cls || 0)) +
				gauge('Total Blocking Time', vit.tbt || 0, 200, 600, 1200, (vit.tbt || 0) + ' ms') +
				'</div><p class="meta-line" data-note>' +
				esc(rc.t('labNote')) +
				'</p>'
			: '';
		const shots = b.shots || {};
		const shotCount = ['desktop', 'tablet', 'mobile'].filter((key) => shots[key]).length;
		const chatCard = chatHtml(report.insights && report.insights.chat) + talkHtml(talk);
		const textRows = [
			{ path: start.finalPath || '/', share: start.share, words: start.renderedWords, raw: start.rawWords },
		].concat(
			(b.pages || [])
				.filter((page) => !page.error)
				.map((page) => ({ path: page.path, share: page.share, words: page.renderedWords, raw: page.rawWords }))
		);
		host.innerHTML =
			'<div class="checks-grid" style="margin-bottom:12px">' +
			tiles
				.map(
					([label, state, text]) =>
						'<div class="check-tile ' + state + '"><b>' + esc(label) + '</b>' + esc(text) + '</div>'
				)
				.join('') +
			'</div>' +
			speed +
			(gauges && report.pagespeed && report.pagespeed.field
				? '<h3 class="speed-title">' + esc(rc.t('oneLab')) + '</h3>'
				: '') +
			gauges +
			(shots.desktop || shots.mobile
				? '<div class="shots' +
					(shotCount === 3 ? ' shots-3' : '') +
					'">' +
					(shots.desktop
						? '<figure><img src="' +
							esc(shots.desktop) +
							'" alt="' +
							esc(rc.t('altDesktop')) +
							'" width="640" height="400" loading="lazy"><figcaption>' +
							esc(rc.t('capDesktop')) +
							'</figcaption></figure>'
						: '<div></div>') +
					(shots.tablet
						? '<figure><img src="' +
							esc(shots.tablet) +
							'" alt="' +
							esc(rc.t('altTablet')) +
							'" width="384" height="512" loading="lazy"><figcaption>' +
							esc(rc.t('capTablet')) +
							'</figcaption></figure>'
						: '') +
					(shots.mobile
						? '<figure><img src="' +
							esc(shots.mobile) +
							'" alt="' +
							esc(rc.t('altPhone')) +
							'" width="390" height="844" loading="lazy"><figcaption>' +
							esc(rc.t('capPhone')) +
							'</figcaption></figure>'
						: '') +
					'</div>'
				: '') +
			'<div class="split"><article class="card" data-part="tracking"><h3>' +
			esc(rc.t('trackingTitle')) +
			'</h3><p class="muted">' +
			bannerLine +
			' <span data-note>' +
			esc(rc.t('pingsNote')) +
			'</span></p>' +
			'<table class="mini-table"><thead><tr><th>' +
			esc(rc.t('thTool')) +
			'</th><th>' +
			esc(rc.t('tileBefore')) +
			'</th><th>' +
			esc(rc.t('tileAfter')) +
			'</th></tr></thead><tbody>' +
			consentRows +
			'</tbody></table></article>' +
			'<article class="card" data-part="text"><h3>' +
			esc(rc.t('textTitle')) +
			'</h3><p class="muted" data-note>' +
			esc(rc.t('textNote')) +
			'</p>' +
			'<table class="mini-table"><thead><tr><th>' +
			esc(rc.t('thPage')) +
			'</th><th>' +
			esc(rc.t('thInHtml')) +
			'</th><th>' +
			esc(rc.t('thWords')) +
			'</th></tr></thead><tbody>' +
			textRows
				.map(
					(row) =>
						'<tr><td class="notranslate" translate="no">' +
						esc(row.path) +
						'</td><td>' +
						(row.share == null ? '—' : row.share + '%') +
						'</td><td>' +
						(row.words || 0) +
						'</td></tr>'
				)
				.join('') +
			'</tbody></table></article></div>' +
			chatCard +
			'<article class="card" data-part="axe" style="margin-top:12px"><h3>' +
			esc(rc.t('axeTitle')) +
			'</h3>' +
			(axePages.length
				? (axeRows
						? '<table class="mini-table"><thead><tr><th>' +
							esc(rc.t('thRule')) +
							'</th><th>' +
							esc(rc.t('thImpact')) +
							'</th><th>' +
							esc(rc.t('thElements')) +
							'</th><th>' +
							esc(rc.t('thPages')) +
							'</th></tr></thead><tbody>' +
							axeRows +
							'</tbody></table>'
						: '<p class="muted">' + esc(rc.t('axeClean', { n: axePages.length })) + '</p>') +
					'<p class="meta-line notranslate" translate="no">' +
					esc(axePages.map((page) => page.path).join(' · ')) +
					'</p>'
				: '<p class="muted">' + esc(rc.t('axeTimeout')) + '</p>') +
			'</article>' +
			'<p class="meta-line">' +
			esc(
				[
					rc.t('browserFoot', {
						engine: b.engine || 'Chromium',
						s: Math.round((b.ms || 0) / 1000),
						requests: start.requests || 0,
						hosts: start.hosts || 0,
					}),
					rc.t(after ? 'footClick' : 'footNoClick'),
					talk && talk.turns && talk.turns.length ? rc.t('footChat') : '',
					watch.before && watch.before.typed ? rc.t('footTyped') : '',
					rc.t('footLab'),
				]
					.filter(Boolean)
					.join(' ')
			) +
			'</p>' +
			carbon;
	}

	function chatHtml(chat) {
		if (!chat) return '';
		const st = chat.states || {};
		const badge = (state) =>
			VERDICT_LABEL[state] ? verdictBadge(state) : '<span class="badge">' + esc(rc.t('notChecked')) + '</span>';
		const names = (rows) =>
			rows.length
				? '<span class="notranslate" translate="no">' + esc(rows.join(', ')) + '</span>'
				: esc(rc.t('noCookie'));
		const hidden = !!(chat.launcher && chat.launcher.hidden);
		const launcher = hidden ? null : chat.launcher;
		const rows = [
			[
				rc.t('tileBefore'),
				st.consent,
				names(chat.cookies) +
					(!chat.cookies.length && st.consent === 'risk'
						? ' · ' + esc(rc.t('requestsBefore', { n: chat.requests }))
						: '') +
					(chat.banner ? '' : ' · ' + esc(rc.t('noBannerAsked'))),
			],
			[
				rc.t('tileAfter'),
				chat.rejected ? st.reject : '',
				chat.rejected
					? names(chat.rejected.cookies) + ' · ' + esc(rc.t('chatRequests', { n: chat.rejected.requests }))
					: esc(rc.t(chat.banner ? 'rejectNotPressed' : 'noBanner')),
			],
			[
				rc.t('rowWeight'),
				st.weight,
				esc(rc.t('weightLine', { kb: chat.kb, ms: chat.ms, requests: rc.t('chatRequests', { n: chat.requests }) })),
			],
			[
				rc.t('rowLauncher'),
				launcher ? st.cover : '',
				esc(
					launcher
						? launcher.covers
							? rc.t('covers', { n: launcher.covers })
							: rc.t('coversNone')
						: rc.t(hidden ? 'hiddenPhone' : 'notFound')
				),
			],
			[
				rc.t('rowName'),
				launcher && launcher.known ? st.name : '',
				esc(
					launcher && launcher.known
						? launcher.name
							? rc.t('announced', { name: launcher.name })
							: rc.t('noName')
						: rc.t('notChecked')
				),
			],
			[
				rc.t('rowKeyboard'),
				chat.opened
					? st.trap === 'fail' || st.focus === 'risk'
						? st.trap === 'fail'
							? 'fail'
							: 'risk'
						: st.trap
					: '',
				esc(
					chat.opened
						? st.trap === 'fail'
							? rc.t('trapped')
							: st.focus === 'risk'
								? rc.t('focusStays')
								: st.trap === 'pass'
									? rc.t('focusMoves')
									: VERDICT_LABEL.person
						: rc.t('notOpened')
				),
			],
		];
		return (
			'<article class="card" style="margin-top:12px"><h3>' +
			esc(rc.t('chatTitle')) +
			'</h3><p class="muted"><span class="notranslate" translate="no">' +
			esc(chat.vendors.map((row) => row.name).join(', ')) +
			'</span>' +
			(chat.vendors.some((row) => row.ai) ? ' · ' + esc(rc.t('aiBot')) : '') +
			'. ' +
			esc(rc.t('chatNote')) +
			'</p>' +
			'<table class="mini-table"><thead><tr><th>' +
			esc(rc.t('thCheck')) +
			'</th><th>' +
			esc(rc.t('thResult')) +
			'</th><th>' +
			esc(rc.t('thSaw')) +
			'</th></tr></thead><tbody>' +
			rows
				.map(
					([label, state, text]) =>
						'<tr><td><strong>' + esc(label) + '</strong></td><td>' + badge(state) + '</td><td>' + text + '</td></tr>'
				)
				.join('') +
			'</tbody></table></article>'
		);
	}

	function talkHtml(talk) {
		if (!talk) return '';
		const turns = talk.turns || [];
		const proof = rc.word('talkProof', talk.proof, '');
		const head =
			'<article class="card talk-card" style="margin-top:12px"><h3>' +
			esc(rc.t('talkTitle')) +
			'</h3><p class="muted">' +
			(talk.vendor
				? '<span class="notranslate" translate="no">' +
					esc(talk.vendor) +
					'</span>' +
					(talk.ai ? ' · ' + esc(rc.t('aiBot')) : '') +
					'. '
				: '') +
			esc(talk.note || '') +
			(proof ? ' ' + esc(proof) : '') +
			(turns.length ? ' ' + esc(rc.t('talkPrivate')) : '') +
			(talk.status === 'needs-proof'
				? ' <a href="qa-review-account.html#verify">' + esc(rc.t('verifySite')) + '</a>.'
				: '') +
			'</p>';
		if (!turns.length) return head + '</article>';
		const rows = (talk.checks || [])
			.map(
				(check) =>
					'<tr><td><strong>' +
					esc(check.label) +
					'</strong></td><td>' +
					verdictBadge(check.verdict) +
					'</td><td>' +
					esc(check.evidence) +
					'</td></tr>'
			)
			.join('');
		const log = turns
			.map(
				(turn) =>
					'<li><p><strong>' +
					esc(rc.t('talkReview')) +
					'</strong> <span class="notranslate" translate="no">' +
					esc(turn.sent) +
					'</span></p><p><strong>' +
					esc(turn.reply ? rc.t('talkChatAfter', { s: (turn.ms / 1000).toFixed(1) }) : rc.t('talkChat')) +
					'</strong> ' +
					(turn.reply
						? '<span class="notranslate" translate="no">' + esc(turn.reply) + '</span>'
						: esc(rc.t('noReply'))) +
					'</p></li>'
			)
			.join('');
		return (
			head +
			(rows
				? '<table class="mini-table"><thead><tr><th>' +
					esc(rc.t('thCheck')) +
					'</th><th>' +
					esc(rc.t('thResult')) +
					'</th><th>' +
					esc(rc.t('thSaid')) +
					'</th></tr></thead><tbody>' +
					rows +
					'</tbody></table>'
				: '') +
			'<details class="talk-log"><summary>' +
			esc(rc.t('transcript', { n: turns.length })) +
			'</summary><ol>' +
			log +
			'</ol></details>' +
			'<p class="meta-line">' +
			esc(rc.t('talkScript')) +
			'</p></article>'
		);
	}

	function carbonLine(c) {
		if (!c || !c.grams) return '';
		const size = c.bytes >= 1e6 ? (c.bytes / 1e6).toFixed(1) + ' MB' : Math.round(c.bytes / 1e3) + ' KB';
		return (
			'<p class="meta-line">' +
			esc(
				rc.t('carbon', {
					grams: c.grams.toFixed(2),
					rating: c.rating,
					size: size,
					where: rc.t(c.source === 'lighthouse' ? 'carbonLighthouse' : 'carbonCold'),
				})
			) +
			'</p>'
		);
	}

	function hasGscInsights(ins) {
		const extras = (ins && ins.extras) || {};
		if (extras.gsc) return true;
		return ((ins && ins.findings) || []).some((row) => row && /^seo-gsc-/.test(row.key || ''));
	}

	function geoGscConnectCard(ins) {
		if (hasGscInsights(ins)) return '';
		return (
			'<article class="card" data-part="gsc-connect" style="margin-top:12px"><h3>' +
			esc(rc.t('geoGscTitle')) +
			'</h3><p class="muted" data-note>' +
			esc(rc.t('geoGscBody')) +
			' <a href="qa-review-account.html#gsc">' +
			esc(rc.t('geoGscCta')) +
			'</a>.</p></article>'
		);
	}

	function geoWatchNoteCard(report) {
		if (report && report.watchOf) return '';
		return (
			'<p class="meta-line" data-note style="margin-top:12px">' +
			esc(rc.t('geoWatchNote')) +
			' <a href="qa-review-account.html#gsc">' +
			esc(rc.t('geoWatchCta')) +
			'</a>.</p>'
		);
	}

	function cannibalMapRows(ins) {
		const map = (ins && ins.cannibalMap) || null;
		if (!map) return { rows: [], total: 0 };
		if (Array.isArray(map.rows) && map.rows.length) {
			return { rows: map.rows.slice(0, 20), total: map.queries || map.rows.length };
		}
		const byQuery = map.byQuery || (ins.seo && ins.seo.cannibalMap && ins.seo.cannibalMap.byQuery) || null;
		if (!byQuery) return { rows: [], total: map.queries || 0 };
		const keys = Object.keys(byQuery).slice(0, 20);
		return {
			rows: keys.map((query) => ({
				query,
				owner: byQuery[query].owner,
				rivals: byQuery[query].rivals || [],
			})),
			total: map.queries || Object.keys(byQuery).length,
		};
	}

	function gscInsightsPanel(ins) {
		if (!hasGscInsights(ins)) return '';
		const decay = (ins.findings || []).find((row) => row && row.key === 'seo-gsc-decay');
		const cannibalFinding = (ins.findings || []).find((row) => row && row.key === 'seo-gsc-cannibal');
		const cannibal = cannibalMapRows(ins);
		const rows = cannibal.rows;
		const more = cannibal.total > rows.length ? cannibal.total - rows.length : 0;
		const decayState = !decay
			? 'unknown'
			: decay.verdict === 'pass'
				? 'pass'
				: decay.verdict === 'fail'
					? 'fail'
					: 'risk';
		let cannibalBody = '';
		if (rows.length) {
			cannibalBody =
				'<table class="mini-table"><thead><tr><th>' +
				esc(rc.t('thGscQuery')) +
				'</th><th>' +
				esc(rc.t('thGscOwner')) +
				'</th><th>' +
				esc(rc.t('thGscRivals')) +
				'</th></tr></thead><tbody>' +
				rows
					.map(
						(row) =>
							'<tr><td class="notranslate" translate="no">' +
							esc(row.query) +
							'</td><td class="notranslate" translate="no">' +
							esc(row.owner || '—') +
							'</td><td class="notranslate" translate="no">' +
							esc((row.rivals || []).join(', ') || '—') +
							'</td></tr>'
					)
					.join('') +
				'</tbody></table>' +
				(more ? '<p class="meta-line">' + esc(rc.t('gscCannibalMore', { n: more })) + '</p>' : '') +
				'<p class="muted" data-note>' +
				esc(rc.t('gscCannibalNote')) +
				'</p>';
		} else {
			cannibalBody = '<p class="muted">' + esc(rc.t('gscCannibalNone')) + '</p>';
		}
		return (
			'<article class="card" data-part="gsc-insights" style="margin-top:12px"><h3>' +
			esc(rc.t('gscPanelTitle')) +
			'</h3>' +
			(decay
				? '<div class="checks-grid" style="margin-bottom:12px"><div class="check-tile ' +
					decayState +
					'"><b>' +
					esc(rc.t('gscDecayHeading')) +
					'</b>' +
					esc(said(decay, 'title')) +
					'</div></div>'
				: '') +
			'<h4 style="margin:0 0 8px;font-size:14px">' +
			esc(rc.t('gscCannibalHeading')) +
			'</h4>' +
			cannibalBody +
			(cannibalFinding && cannibalFinding.fix && cannibalFinding.verdict !== 'pass'
				? '<p class="fix-line">' + esc(said(cannibalFinding, 'fix')) + '</p>'
				: '') +
			'</article>'
		);
	}

	function paintGeo(ins, report) {
		const geo = ins.geo || {};
		const view = geo.aiView || {};
		const roles = [
			['answers', rc.t('roleAnswers')],
			['search', rc.t('roleSearch')],
			['training', rc.t('roleTraining')],
		];
		const bots = roles
			.map(([role, label]) => {
				const list = (geo.crawlers || []).filter((bot) => bot.role === role);
				if (!list.length) return '';
				return (
					'<div class="bot-role" data-role="' +
					role +
					'"><p class="bot-group">' +
					esc(label) +
					'</p>' +
					list
						.map(
							(bot) =>
								'<div class="bot' +
								(bot.allowed ? '' : ' no') +
								'"><i aria-hidden="true">' +
								(bot.allowed ? '✓' : '✕') +
								'</i><div><span class="notranslate" translate="no">' +
								esc(bot.token) +
								'</span><span class="bot-product"> — ' +
								esc(bot.product) +
								'</span>' +
								'<small>' +
								esc(
									bot.allowed
										? bot.blockedPages
											? rc.t('botClosed', { n: bot.blockedPages })
											: rc.t('botAllowed')
										: bot.rule
											? rc.t('botBlockedBy', { rule: bot.rule })
											: rc.t('botBlocked')
								) +
								'</small></div></div>'
						)
						.join('') +
					'</div>'
				);
			})
			.join('');
		const llms = geo.llms || {};
		const entity = geo.entity;
		const facts = [
			[
				'llms.txt',
				llms.ok && llms.complete ? 'pass' : 'risk',
				llms.ok
					? rc.t(llms.complete ? 'llmsSections' : 'llmsIncomplete', { n: llms.sections || 0 })
					: rc.t('notPublished'),
			],
			[
				rc.t('factEntity'),
				entity ? 'pass' : 'risk',
				entity
					? entity.sameAs && entity.sameAs.length
						? rc.t('profiles', { type: entity.type, n: entity.sameAs.length })
						: entity.type
					: rc.t('none'),
			],
			[
				rc.t('factNoJs'),
				view.chars >= 900 ? 'pass' : view.chars >= 300 ? 'risk' : 'fail',
				rc.t('chars', { n: view.chars || 0 }),
			],
			[
				rc.t('factQa'),
				geo.questionHeadings || (geo.schemaTypes || []).indexOf('FAQPage') !== -1 ? 'pass' : 'risk',
				rc.t('questionHeadings', { n: geo.questionHeadings || 0 }),
			],
		];
		const outlineHtml = (view.outline || []).length
			? '<ul class="ai-outline">' +
				view.outline
					.map((item) => '<li class="l' + item.level + '">H' + item.level + ' · ' + esc(item.text) + '</li>')
					.join('') +
				'</ul>'
			: '<p class="muted">' + esc(rc.t('noHeadings')) + '</p>';
		slot('geo').innerHTML =
			'<div class="checks-grid" data-part="facts" style="margin-bottom:12px">' +
			facts
				.map(
					([label, state, text]) =>
						'<div class="check-tile ' + state + '"><b>' + esc(label) + '</b>' + esc(text) + '</div>'
				)
				.join('') +
			'</div>' +
			'<div class="split"><article class="card"><div data-part="excerpt"><h3>' +
			esc(rc.t('aiTextTitle')) +
			'</h3><p class="muted" data-note>' +
			esc(rc.t(view.appShell ? 'aiTextShell' : 'aiTextNote')) +
			'</p>' +
			'<div class="ai-view notranslate" translate="no">' +
			esc(view.text || rc.t('noReadable')) +
			(view.chars > (view.text || '').length ? ' …' : '') +
			'</div>' +
			'<p class="meta-line">' +
			esc(rc.t('wordsChars', { words: view.words || 0, chars: view.chars || 0 })) +
			'</p></div><div data-part="headings"><h3>' +
			esc(rc.t('headingsTitle')) +
			'</h3>' +
			outlineHtml +
			'</div></article>' +
			'<article class="card" data-part="crawlers"><h3>' +
			esc(rc.t('whoTitle')) +
			'</h3><p class="muted" data-note>' +
			esc(rc.t(geo.robotsFound ? 'robotsFound' : 'robotsNone')) +
			'</p>' +
			bots +
			'</article></div>' +
			geoGscConnectCard(ins) +
			geoWatchNoteCard(report);
	}

	function paintAnalytics(ins) {
		const a = ins.analytics || {};
		const total =
			((ins.seo && ins.seo.indexability) || []).filter((row) => row.status >= 200 && row.status < 300).length || 1;
		const rows = (a.tags || [])
			.map(
				(tag) =>
					'<tr><td><strong>' +
					esc(tag.name) +
					'</strong>' +
					(tag.cookieless ? ' <span class="badge v-pass">' + esc(rc.t('cookieless')) + '</span>' : '') +
					'</td><td class="notranslate" translate="no">' +
					esc((tag.ids || []).join(', ') || '—') +
					'</td><td>' +
					esc(rc.t('pagesOf', { n: tag.pages, total: total })) +
					'</td></tr>'
			)
			.join('');
		const consent = a.consentTools && a.consentTools.length ? a.consentTools.join(', ') : rc.t('consentNone');
		const regions = (a.consentMode && a.consentMode.regions) || [];
		const storage = a.consentMode && (a.consentMode.analytics || 'unset');
		const mode = a.consentMode
			? (regions.length
					? rc.t('modeRegions', { n: regions.length, value: storage })
					: rc.t('modeValue', { value: storage })) +
				' · ' +
				rc.t(a.consentMode.v2 ? 'v2Present' : 'v2Missing')
			: rc.t('noDefault');
		const utm = a.utm
			? a.utm.kept
				? rc.t('utmKept')
				: rc.t('utmStripped', { path: a.utm.finalPath })
			: rc.t('notTested');
		slot('analytics').innerHTML =
			'<div class="checks-grid" style="margin-bottom:12px">' +
			'<div class="check-tile ' +
			((a.tags || []).length ? 'pass' : 'risk') +
			'"><b>' +
			esc(rc.t('tileTools')) +
			'</b>' +
			esc(rc.t('toolsFound', { n: (a.tags || []).length })) +
			'</div>' +
			'<div class="check-tile ' +
			(a.consentTools && a.consentTools.length
				? 'pass'
				: (a.tags || []).some((tag) => !tag.cookieless)
					? 'risk'
					: 'unknown') +
			'"><b>' +
			esc(rc.t('tileConsentTool')) +
			'</b>' +
			esc(consent) +
			'</div>' +
			'<div class="check-tile ' +
			(a.consentMode
				? (a.consentMode.analytics === 'denied' || regions.length) && a.consentMode.v2
					? 'pass'
					: 'risk'
				: 'unknown') +
			'"><b>Consent Mode</b>' +
			esc(mode) +
			'</div>' +
			'<div class="check-tile ' +
			(a.utm ? (a.utm.kept ? 'pass' : 'fail') : 'unknown') +
			'"><b>' +
			esc(rc.t('tileUtm')) +
			'</b>' +
			esc(utm) +
			'</div></div>' +
			'<article class="card">' +
			(rows
				? '<table class="mini-table"><thead><tr><th>' +
					esc(rc.t('thTool')) +
					'</th><th>' +
					esc(rc.t('thIds')) +
					'</th><th>' +
					esc(rc.t('thPagesWith')) +
					'</th></tr></thead><tbody>' +
					rows +
					'</tbody></table>'
				: '<p class="muted">' + esc(rc.t('noTags')) + '</p>') +
			((a.untagged || []).length ? '<p class="meta-line">' + listLine('untagged', a.untagged, 8) + '</p>' : '') +
			'</article>';
	}

	function paintSeo(ins) {
		const seo = ins.seo || {};
		const rows = seo.indexability || [];
		const map = seo.sitemap || {};
		const blocked = rows.filter((row) => !row.indexable);
		const dup = (seo.duplicates && seo.duplicates.titles) || [];
		slot('seo').innerHTML =
			'<div class="stat-row"><div class="stat"><b>' +
			(rows.length ? (seo.indexable || 0) + ' / ' + rows.length : '—') +
			'</b><span>' +
			esc(rc.t('statIndexable')) +
			'</span></div>' +
			'<div class="stat"><b>' +
			(map.found ? map.count : '—') +
			'</b><span>' +
			esc(rc.t('statSitemap')) +
			'</span></div>' +
			'<div class="stat"><b>' +
			(map.found ? (map.notListed || []).length : '—') +
			'</b><span>' +
			esc(rc.t('statNotListed')) +
			'</span></div>' +
			'<div class="stat"><b>' +
			dup.length +
			'</b><span>' +
			esc(rc.t('statShared')) +
			'</span></div></div>' +
			'<article class="card">' +
			(blocked.length
				? '<table class="mini-table"><thead><tr><th>' +
					esc(rc.t('thNotIndexable')) +
					'</th><th>' +
					esc(rc.t('thWhy')) +
					'</th></tr></thead><tbody>' +
					blocked
						.slice(0, 30)
						.map(
							(row) =>
								'<tr><td class="notranslate" translate="no">' +
								esc(row.path) +
								'</td><td>' +
								esc(fc.line(row.reasonMsg, row.reason)) +
								'</td></tr>'
						)
						.join('') +
					'</tbody></table>'
				: '<p class="muted">' + esc(rc.t(rows.length ? 'allIndexable' : 'noneIndexChecked')) + '</p>') +
			((map.listedNotIndexable || []).length
				? '<p class="meta-line">' + listLine('listedNotIndexable', map.listedNotIndexable) + '</p>'
				: '') +
			((map.notLinked || []).length ? '<p class="meta-line">' + listLine('notLinked', map.notLinked) + '</p>' : '') +
			((seo.schemaTypes || []).length
				? '<p class="meta-line">' + esc(rc.t('schemaTypes', { list: seo.schemaTypes.join(', ') })) + '</p>'
				: '') +
			'</article>' +
			gscInsightsPanel(ins);
	}

	function paintGraph(ins) {
		const host = slot('site-graph');
		const graph = ins.graph || { nodes: [], edges: [] };
		const nodes = graph.nodes || [];
		if (nodes.length < 2) {
			host.innerHTML = '<p class="muted">' + esc(rc.t('graphOne')) + '</p>';
			return;
		}
		const parent = nodes.map((node, index) => {
			if (index === 0) return -1;
			const found = nodes.findIndex((other) => other.path === node.from);
			return found === -1 || found === index ? 0 : found;
		});
		const children = nodes.map(() => []);
		parent.forEach((p, index) => {
			if (p >= 0) children[p].push(index);
		});
		const leaves = nodes.map(() => 0);
		const countLeaves = (index) => {
			leaves[index] = children[index].length ? children[index].reduce((sum, child) => sum + countLeaves(child), 0) : 1;
			return leaves[index];
		};
		countLeaves(0);
		const maxDepth = Math.max.apply(null, nodes.map((node) => node.depth || 0).concat([1]));
		const ring = 270 / maxDepth;
		const pos = nodes.map(() => ({ x: 320, y: 320, a: 0 }));
		const place = (index, start, end) => {
			const mid = (start + end) / 2;
			const r = (nodes[index].depth || 0) * ring;
			pos[index] = { x: 320 + r * Math.cos(mid), y: 320 + r * Math.sin(mid), a: mid };
			let cursor = start;
			children[index].forEach((child) => {
				const span = (end - start) * (leaves[child] / leaves[index]);
				place(child, cursor, cursor + span);
				cursor += span;
			});
		};
		place(0, -Math.PI / 2, Math.PI * 1.5);
		const color = (node, index) => {
			if (index === 0) return 'var(--text)';
			if (!node.status || node.status >= 400) return 'var(--red)';
			if (node.ms > 1800) return 'var(--amber)';
			return 'var(--green)';
		};
		const tree = new Set(parent.map((p, index) => p + '>' + index));
		const extra = (graph.edges || [])
			.filter((edge) => !tree.has(edge.s + '>' + edge.t) && !tree.has(edge.t + '>' + edge.s))
			.slice(0, 400);
		const line = (a, b, cls) =>
			'<line x1="' +
			pos[a].x.toFixed(1) +
			'" y1="' +
			pos[a].y.toFixed(1) +
			'" x2="' +
			pos[b].x.toFixed(1) +
			'" y2="' +
			pos[b].y.toFixed(1) +
			'" ' +
			cls +
			'></line>';
		const svg =
			'<svg viewBox="0 0 640 640" role="img" aria-label="' +
			esc(rc.t('graphAria', { n: nodes.length })) +
			'">' +
			extra.map((edge) => line(edge.s, edge.t, 'stroke="var(--line)" stroke-width="0.6" opacity="0.7"')).join('') +
			parent
				.map((p, index) => (p >= 0 ? line(p, index, 'stroke="var(--muted)" stroke-width="1.1" opacity="0.55"') : ''))
				.join('') +
			nodes
				.map((node, index) => {
					const r = index === 0 ? 11 : 4.5 + Math.min(6, (node.inbound || 0) / 2);
					return (
						'<circle tabindex="0" data-i="' +
						index +
						'" cx="' +
						pos[index].x.toFixed(1) +
						'" cy="' +
						pos[index].y.toFixed(1) +
						'" r="' +
						r.toFixed(1) +
						'" fill="' +
						color(node, index) +
						'"><title>' +
						esc(node.path) +
						' · ' +
						esc(node.status || rc.t('noAnswer')) +
						' · ' +
						esc(node.ms) +
						' ms · ' +
						esc(rc.t('linksIn', { n: node.inbound || 0 })) +
						'</title></circle>'
					);
				})
				.join('') +
			(nodes.length <= 40
				? nodes
						.map((node, index) => {
							if (index === 0) return '';
							const label = String(node.path).replace(/\?.*$/, '').split('/').filter(Boolean).pop() || node.path;
							const anchor = Math.cos(pos[index].a) >= 0 ? 'start' : 'end';
							const dx = anchor === 'start' ? 9 : -9;
							return (
								'<text x="' +
								(pos[index].x + dx).toFixed(1) +
								'" y="' +
								(pos[index].y + 3).toFixed(1) +
								'" text-anchor="' +
								anchor +
								'">' +
								esc(cut(label, 22)) +
								'</text>'
							);
						})
						.join('')
				: '') +
			'</svg>';
		host.innerHTML =
			'<div class="graph-legend"><span style="--c:var(--text)">' +
			esc(rc.t('legendStart')) +
			'</span><span style="--c:var(--green)">' +
			esc(rc.t('legendAnswered')) +
			'</span><span style="--c:var(--amber)">' +
			esc(rc.t('legendSlow')) +
			'</span><span style="--c:var(--red)">' +
			esc(rc.t('legendError')) +
			'</span><span>' +
			esc(rc.t('legendSize')) +
			'</span></div>' +
			'<div class="graph-wrap notranslate" translate="no">' +
			svg +
			'</div><p class="graph-detail"' +
			(slotRoot ? '' : ' id="graph-detail"') +
			'>' +
			esc(rc.t('selectDot')) +
			'</p>';
		const detail = host.querySelector('.graph-detail');
		const show = (event) => {
			const circle = event.target.closest('circle');
			if (!circle) return;
			const node = nodes[Number(circle.getAttribute('data-i'))];
			detail.textContent =
				rc.t('graphDetail', {
					path: node.path,
					status: node.status || rc.t('statusNone'),
					ms: node.ms,
					links: rc.t('linksIn', { n: node.inbound || 0 }),
				}) +
				(node.from ? rc.t('graphFrom', { from: node.from }) : '') +
				(node.title ? rc.t('graphTitle', { title: node.title }) : '');
		};
		host.querySelector('svg').addEventListener('click', show);
		host.querySelector('svg').addEventListener('focusin', show);
	}

	function paintSecurity(ins) {
		const sec = ins.security || {};
		const domain = sec.domain;
		const domainMark = '\u0000';
		const meta =
			(sec.tls
				? '<p class="meta-line">' +
					esc(
						rc.t('tls', { date: sec.tls.validTo, days: rc.t('days', { n: sec.tls.daysLeft }) }) +
							(sec.tls.issuer ? rc.t('tlsIssuer', { issuer: sec.tls.issuer }) : '')
					) +
					'.</p>'
				: '') +
			(domain
				? '<p class="meta-line">' +
					esc(
						rc.t('domainLine', {
							domain: domainMark,
							registrar: domain.registrar ? rc.t('domainWith', { registrar: domain.registrar }) : '',
							until: domain.expires
								? rc.t('domainUntil', { date: domain.expires, days: rc.t('days', { n: domain.daysLeft }) })
								: '',
							lock: domain.locked == null ? '' : rc.t(domain.locked ? 'domainLocked' : 'domainUnlocked'),
						})
					).replace(domainMark, () => '<span class="notranslate" translate="no">' + esc(domain.domain) + '</span>') +
					'</p>'
				: '') +
			(sec.bimi
				? '<p class="meta-line">' +
					esc(
						rc.t(sec.bimi.record ? 'bimiOn' : sec.bimi.eligible ? 'bimiOffEligible' : 'bimiOff') +
							' ' +
							rc.t('notScored')
					) +
					'</p>'
				: '');
		if (slotRoot) {
			slot('security').innerHTML =
				(sec.headers || []).length || (sec.pages || []).length || meta ? securityColumn(sec, meta) : '';
			return;
		}
		slot('security').innerHTML =
			'<div class="checks-grid">' +
			(sec.headers || [])
				.map(
					(item) =>
						'<div class="check-tile ' +
						esc(item.state) +
						'"><b>' +
						esc(item.person ? VERDICT_LABEL.person : rc.word('secState', item.state)) +
						'</b><span class="notranslate" translate="no">' +
						esc(item.label) +
						'</span></div>'
				)
				.join('') +
			'</div>' +
			meta +
			securityMatrix(sec.pages || []);
	}

	function targetedRegion(code) {
		const cc = String(code || '')
			.trim()
			.toUpperCase();
		if (!cc) return '';
		try {
			if (typeof Intl === 'object' && Intl.DisplayNames) {
				const label = new Intl.DisplayNames([rc.lang || 'en'], { type: 'region' }).of(cc);
				if (label && label !== cc) return label + ' (' + cc + ')';
			}
		} catch (e) {}
		return cc;
	}

	function cleanTargetedText(raw) {
		const banned = new RegExp(['spam' + 'haus', 'phish' + 'stats', 'url' + 'haus', 'barra' + 'cuda'].join('|'), 'gi');
		return String(raw == null ? '' : raw).replace(banned, 'Threat list');
	}

	function ownerNoticeClientOfferOn(paid, payload) {
		if (paid !== true || !payload || payload.sample) return false;
		if (payload.ownerNoticeClientOffer === true) return true;
		if (payload.ownerNoticeClientOffer === false) return false;
		return payload.reasonCode === 'client' || payload.reasonCode === 'agency-ci' || !!payload.agencyHost;
	}

	function ownerNoticeOfferOn(report, paid, payload) {
		if (ownerNoticeClientOfferOn(paid, payload)) return false;
		if (paid !== true || !report || report.preview || report.live || (payload && payload.sample)) return false;
		if (payload && payload.ownerNoticeOffer === true) return true;
		if (payload && payload.ownerNoticeOffer === false) return false;
		return ((report.insights && report.insights.findings) || []).some(
			(row) =>
				row &&
				/^sec-(kev|osv|drop|feodo|breach-news|cert-anomaly|targeted)$/.test(String(row.key || '')) &&
				row.severity === 'critical' &&
				row.verdict !== 'pass'
		);
	}

	function ownerNoticeOfferKind(paid, payload) {
		if (ownerNoticeClientOfferOn(paid, payload)) return 'client';
		if (ownerNoticeOfferOn(payload && payload.report, paid, payload)) return 'attack';
		return '';
	}

	async function sendAttackOwnerNotice(reportId, button, noteEl, kind) {
		if (!reportId || !window.ReviewAuth || !ReviewAuth.signedIn()) return;
		const prev = button.disabled;
		button.disabled = true;
		if (noteEl) noteEl.textContent = rc.t('targetedOwnerNoticeBusy');
		const client = kind === 'client';
		try {
			const res = await fetch(endpoint() + '/review/owner-notice', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(
					Object.assign(ReviewAuth.proof(), {
						id: reportId,
						send: true,
						attackOffer: client ? false : true,
						clientOwnerNotice: client,
					})
				),
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error || rc.t('targetedOwnerNoticeFail'));
			if (current) {
				if (client) current.clientOwnerNoticeSentAt = new Date().toISOString();
				else current.attackOwnerNoticeSentAt = new Date().toISOString();
			}
			if (noteEl) {
				noteEl.hidden = false;
				noteEl.textContent = rc.t('targetedOwnerNoticeSent');
			}
			button.hidden = true;
		} catch (error) {
			button.disabled = prev;
			if (noteEl) {
				noteEl.hidden = false;
				noteEl.textContent = String((error && error.message) || rc.t('targetedOwnerNoticeFail'));
			}
		}
	}

	const ATTACK_FINDING_KEYS = [
		'sec-kev',
		'sec-osv',
		'sec-drop',
		'sec-feodo',
		'sec-breach-news',
		'sec-cert-anomaly',
		'sec-targeted',
	];

	function attackSourceFindings(report) {
		return (
			report && report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : []
		).filter((row) => row && ATTACK_FINDING_KEYS.indexOf(String(row.key || '')) !== -1);
	}

	// The Deep check (#3946): offered on a paid report, run once after it is bought, shown inside the Threat picture.
	let deepRunFor = '';

	function deepBlock(report, paid, payload) {
		const src = payload || current || {};
		const result = src.deep && typeof src.deep === 'object' && src.deep.checkedAt ? src.deep : null;
		const bought = (src.addons || []).indexOf('deep') !== -1;
		if (result) {
			const hits = (Array.isArray(result.findings) ? result.findings : []).filter(
				(row) => row && row.verdict !== 'pass'
			);
			const read = (Array.isArray(result.sourcesRead) ? result.sourcesRead : []).map(cleanTargetedText).filter(Boolean);
			const skipped = (Array.isArray(result.sourcesSkipped) ? result.sourcesSkipped : [])
				.map(cleanTargetedText)
				.filter(Boolean);
			return (
				'<div class="targeted-deep" id="targeted-deep"><h3>' +
				esc(rc.t('deepTitle')) +
				'</h3>' +
				(hits.length
					? '<div class="targeted-list">' +
						hits
							.map(
								(row) =>
									'<article class="targeted-item"><h3>' +
									esc(cleanTargetedText(fc.line(row.msg && row.msg.title, row.title))) +
									'</h3><p>' +
									esc(cleanTargetedText(fc.line(row.msg && row.msg.evidence, row.evidence))) +
									'</p></article>'
							)
							.join('') +
						'</div>'
					: '<p class="muted">' + esc(rc.t('deepClear')) + '</p>') +
				'<div class="targeted-foot">' +
				(read.length ? '<span>' + esc(rc.t('targetedSources', { list: read.join(', ') })) + '</span>' : '') +
				(skipped.length ? '<span>' + esc(rc.t('targetedSkipped', { list: skipped.join(', ') })) + '</span>' : '') +
				'</div></div>'
			);
		}
		if (bought) {
			return (
				'<div class="targeted-deep" id="targeted-deep"><h3>' +
				esc(rc.t('deepTitle')) +
				'</h3><p class="meta-line" id="targeted-deep-status">' +
				esc(rc.t('deepRunning')) +
				'</p></div>'
			);
		}
		// Offered only while the server says it can run the check (a CertSpotter key is set); the server refuses the sale otherwise.
		if (!report || !report.id || src.deepAvailable !== true) return '';
		return (
			'<div class="targeted-deep no-print" id="targeted-deep"><h3>' +
			esc(rc.t('deepTitle')) +
			'</h3><p class="meta-line">' +
			esc(rc.t('deepOfferHint', { usd: DEEP_USD })) +
			'</p><a class="btn btn-ghost" data-act="deep-offer" href="' +
			esc(payPage() + '?purpose=deep&reportId=' + encodeURIComponent(report.id)) +
			'">' +
			esc(rc.t('deepOfferBtn', { usd: DEEP_USD })) +
			'</a></div>'
		);
	}

	async function runDeepCheck(report, paid, payload) {
		const id = report && report.id;
		if (!id || deepRunFor === id || !window.ReviewAuth || !ReviewAuth.signedIn()) return;
		deepRunFor = id;
		try {
			const data = await batchPost('/account/deep/run', { id });
			if (current) current.deep = data.deep;
			paintTargeted(report, paid, Object.assign({}, payload || {}, { deep: data.deep }));
		} catch (error) {
			deepRunFor = '';
			const status = document.getElementById('targeted-deep-status');
			if (status) status.textContent = rc.t('deepFailed');
		}
	}

	function triggerDownload(blob, filename) {
		const link = document.createElement('a');
		link.href = URL.createObjectURL(blob);
		link.download = filename;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	}

	async function downloadEvidencePdf() {
		const button = document.getElementById('targeted-evidence-pdf');
		if (!button || !current || !current.paid || !current.report) return;
		button.disabled = true;
		const busy = rc.t('evidencePdfBusy');
		const prior = button.textContent;
		button.textContent = busy;
		try {
			const data = await batchPost('/account/evidence/pdf', {
				id: current.report.id || current.id,
				variant: (document.getElementById('targeted-evidence-variant') || {}).value || 'all',
				audience: (document.getElementById('targeted-evidence-audience') || {}).value || 'technical',
			});
			if (!data.pdf) {
				setStatus(rc.t('evidencePdfFailed'), true);
				return;
			}
			triggerDownload(
				new Blob([Uint8Array.from(atob(data.pdf), (ch) => ch.charCodeAt(0))], { type: 'application/pdf' }),
				data.filename || 'qa-lab-attack-evidence.pdf'
			);
			// Auditor JSON pack (#4697) next to the PDF when the server returns it.
			if (data.manifest && typeof data.manifest === 'object') {
				triggerDownload(
					new Blob([JSON.stringify(data.manifest, null, 2)], { type: 'application/json' }),
					data.manifestFilename || 'qa-lab-attack-evidence.json'
				);
			}
			if (data.sarif && typeof data.sarif === 'object') {
				triggerDownload(
					new Blob([JSON.stringify(data.sarif, null, 2)], { type: 'application/sarif+json' }),
					data.sarifFilename || 'qa-lab-attack-evidence.sarif.json'
				);
			}
			setStatus(rc.t('evidencePdfDone'), false);
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_evidence_pdf', 'URL Review', 'pdf');
		} catch (error) {
			setStatus(error && error.message ? error.message : rc.t('evidencePdfFailed'), true);
		} finally {
			button.disabled = false;
			button.textContent = prior;
		}
	}

	// Scope note for the active probes (#4823, #4820): passive checks need no proof; CORS, open-redirect and AI chatbot probes
	// need ownership. Shown when one of those findings exists, the run was gated or proven, or proof metadata is on the report.
	// Never a pentest/protection claim.
	const ACTIVE_PROBE_KEY = /^(sec-cors|sec-open-redirect|talk-ai-)/;

	function probeScopeState(report) {
		if (!report || report.softPreview || report.preview) return null;
		const findings = report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
		const hasActiveFindings = findings.some((row) => row && ACTIVE_PROBE_KEY.test(String(row.key || '')));
		const proof = report.ownerProof && report.ownerProof.kind ? report.ownerProof : null;
		const gated = !!(report.chatTalk && report.chatTalk.status === 'needs-proof');
		if (!hasActiveFindings && !proof && !gated) return null;
		return { proof: proof, gated: gated && !proof, hasActiveFindings: hasActiveFindings };
	}

	function probeScopeProofWhen(proof, report) {
		if (!proof) return '';
		const raw = proof.at || (proof.checked && report && report.fetchedAt ? report.fetchedAt : '');
		if (!raw) return '';
		const when = new Date(raw);
		if (isNaN(when)) return '';
		const stamp = when.toLocaleString(rc.lang, {
			timeZone: 'UTC',
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
		});
		let status = '';
		if (proof.kind === 'site') {
			status = proof.checked
				? rc.t('probeScopeProofLive', {
						how: rc.t(proof.how === 'meta' ? 'probeScopeHowMeta' : 'probeScopeHowDns'),
					})
				: rc.t('probeScopeProofOnFile');
		} else if (proof.kind === 'own') status = rc.t('probeScopeProofOwn');
		else if (proof.kind === 'credentials') status = rc.t('probeScopeProofCredentials');
		return status ? rc.t('probeScopeProofWhen', { status: status, when: stamp }) : '';
	}

	function probeScopeChips(state) {
		const chips = ['<span class="vchip v-pass">' + esc(rc.t('probeScopeChipPassive')) + '</span>'];
		if (state.proof && state.proof.kind === 'site') {
			chips.push(
				'<span class="vchip ' +
					(state.hasActiveFindings ? 'v-pass' : 'v-person') +
					'">' +
					esc(rc.t(state.hasActiveFindings ? 'probeScopeChipActiveRan' : 'probeScopeChipActiveAllowed')) +
					'</span>'
			);
		} else if (state.proof) {
			chips.push('<span class="vchip v-risk">' + esc(rc.t('probeScopeChipActivePartial')) + '</span>');
		} else if (state.gated) {
			chips.push('<span class="vchip s-medium">' + esc(rc.t('probeScopeChipActiveSkipped')) + '</span>');
		} else if (state.hasActiveFindings) {
			chips.push('<span class="vchip v-pass">' + esc(rc.t('probeScopeChipActiveRan')) + '</span>');
		}
		return (
			'<div class="verdict-chips probe-scope-chips" aria-label="' +
			esc(rc.t('probeScopeAria')) +
			'">' +
			chips.join('') +
			'</div>'
		);
	}

	function paintProbeScope(report) {
		const anchor = document.getElementById('security');
		if (!anchor) return;
		let box = document.getElementById('probe-scope');
		const state = slotRoot ? null : probeScopeState(report);
		if (!state) {
			if (box) box.remove();
			return;
		}
		if (!box) {
			box = document.createElement('section');
			box.id = 'probe-scope';
			box.className = 'probe-scope';
			anchor.insertAdjacentElement('afterend', box);
		}
		let status = '';
		if (state.proof) {
			const host = state.proof.host || (report && report.host) || '';
			status =
				state.proof.kind === 'site'
					? rc.t('probeScopeSite', { host: host })
					: rc.t('probeScopeLimited', {
							host: host,
							how: rc.t(state.proof.kind === 'own' ? 'probeScopeHowOwn' : 'probeScopeHowCredentials'),
						});
		} else if (state.gated) status = rc.t('probeScopeNone');
		const whenLine = probeScopeProofWhen(state.proof, report);
		box.innerHTML =
			probeScopeChips(state) +
			'<p class="meta-line">' +
			esc(rc.t('probeScopeNote') + (status ? ' ' + status : '')) +
			'</p>' +
			(whenLine ? '<p class="meta-line probe-scope-when">' + esc(whenLine) + '</p>' : '');
	}

	function paintTargeted(report, paid, payload) {
		if (slotRoot) return;
		const head = document.getElementById('targeted-head');
		const box = document.getElementById('targeted');
		if (!head || !box) return;
		const t = report && report.targeted;
		const clientOffer = ownerNoticeClientOfferOn(paid, payload || current);
		const show = Boolean(
			paid === true && !report.preview && !report.live && !(current && current.sample) && t && typeof t === 'object'
		);
		const showClientOnly = clientOffer && !show;
		head.hidden = !show;
		box.hidden = !show && !showClientOnly;
		if (!show && !showClientOnly) {
			box.innerHTML = '';
			return;
		}
		if (showClientOnly) {
			const sentOnly = (payload && payload.clientOwnerNoticeSentAt) || (current && current.clientOwnerNoticeSentAt);
			box.innerHTML =
				'<div class="targeted-owner-offer">' +
				(sentOnly
					? '<p class="meta-line targeted-owner-status">' + esc(rc.t('targetedOwnerNoticeSent')) + '</p>'
					: '<p class="meta-line">' +
						esc(rc.t('clientOwnerNoticeHint')) +
						'</p>' +
						'<button type="button" class="btn btn-ghost targeted-owner-btn" data-act="owner-notice-offer">' +
						esc(rc.t('targetedOwnerNoticeBtn')) +
						'</button>' +
						'<p class="meta-line targeted-owner-status" hidden></p>') +
				'</div>';
			const offerBtnOnly = box.querySelector('[data-act="owner-notice-offer"]');
			const offerNoteOnly = box.querySelector('.targeted-owner-status');
			if (offerBtnOnly && report && report.id) {
				offerBtnOnly.addEventListener('click', () =>
					sendAttackOwnerNotice(report.id, offerBtnOnly, offerNoteOnly, 'client')
				);
			}
			return;
		}
		const statusKey = ['clear', 'info', 'watch', 'high', 'critical'].includes(t.status)
			? t.status
			: ['info', 'watch', 'high', 'critical'].includes(t.level)
				? t.level
				: 'clear';
		const statusLabel = rc.word('targetedStatus', statusKey, statusKey);
		const hosting =
			(t.hosting && typeof t.hosting === 'object' && t.hosting) ||
			(t.host && typeof t.host === 'object' && t.host) ||
			{};
		const metaParts = [];
		if (hosting.ip) {
			metaParts.push(
				'<span>' +
					esc(rc.t('targetedHostIp', { ip: '\u0000' })).replace(
						'\u0000',
						() => '<strong class="notranslate" translate="no">' + esc(hosting.ip) + '</strong>'
					) +
					'</span>'
			);
		}
		if (hosting.country) {
			const region = targetedRegion(hosting.country);
			metaParts.push(
				'<span>' +
					esc(rc.t('targetedHostCountry', { country: '\u0000' })).replace(
						'\u0000',
						() => '<strong>' + esc(region) + '</strong>'
					) +
					'</span>'
			);
		}
		const asnNum = String(hosting.asn || '').replace(/^AS/i, '');
		if (asnNum) {
			metaParts.push(
				'<span>' +
					esc(rc.t('targetedHostAsn', { asn: asnNum })) +
					(hosting.asName ? ' · <span class="notranslate" translate="no">' + esc(hosting.asName) + '</span>' : '') +
					'</span>'
			);
		}
		const mentions = (t.context && Number(t.context.cyberMentions15m)) || Number(t.mentions15m) || 0;
		if (mentions > 0 && hosting.country) {
			metaParts.push(
				'<span>' + esc(rc.t('targetedMentions', { n: mentions, country: targetedRegion(hosting.country) })) + '</span>'
			);
		}
		const items = Array.isArray(t.items) ? t.items : [];
		const listHtml = items.length
			? '<div class="targeted-list">' +
				items
					.map((item) => {
						const lvl = ['critical', 'high', 'watch', 'info'].includes(item.level) ? item.level : 'info';
						const kindFace = LINE_KIND[item.kind] ? lineFace(LINE_KIND[item.kind], 16) : '';
						const lvlText = rc.word('severity', lvl, lvl);
						const kindText = rc.word('targetedKind', item.kind, item.kind || '');
						const roleText = item.role ? rc.word('targetedRole', item.role, item.role) : '';
						const confText = item.confidence ? rc.word('targetedConf', item.confidence, item.confidence) : '';
						const src = cleanTargetedText(item.source || '');
						const ref = String(item.source_ref || item.refUrl || '').trim();
						const srcHtml = /^https?:\/\//i.test(ref)
							? '<a class="notranslate" translate="no" href="' +
								esc(ref) +
								'" target="_blank" rel="noopener noreferrer">' +
								esc(src || rc.t('targetedRef')) +
								'</a>'
							: '<span class="notranslate" translate="no">' + esc(src) + '</span>';
						const firstRaw = item.first_seen || item.firstSeen || '';
						const lastRaw = item.last_seen || item.lastSeen || '';
						const first = firstRaw ? String(firstRaw).slice(0, 10) : '';
						const last = lastRaw ? String(lastRaw).slice(0, 10) : '';
						const dates = first || last ? rc.t('targetedDates', { first: first || last, last: last || first }) : '';
						return (
							'<article class="targeted-item lvl-' +
							esc(lvl) +
							'">' +
							'<div class="targeted-chips">' +
							'<span class="targeted-badge is-' +
							esc(lvl) +
							'">' +
							lineFace(LINE_LEVEL[lvl], 16) +
							esc(lvlText) +
							'</span>' +
							(kindText ? '<span class="badge">' + kindFace + esc(kindText) + '</span>' : '') +
							(roleText ? '<span class="badge">' + esc(roleText) + '</span>' : '') +
							(confText ? '<span class="badge">' + esc(confText) + '</span>' : '') +
							'</div>' +
							(item.subject
								? '<h3 class="notranslate" translate="no">' + esc(cleanTargetedText(item.subject)) + '</h3>'
								: '') +
							(item.evidence ? '<p>' + cveLinks(cleanTargetedText(item.evidence)) + '</p>' : '') +
							'<p class="meta-line">' +
							srcHtml +
							(dates ? ' · ' + esc(dates) : '') +
							'</p>' +
							'</article>'
						);
					})
					.join('') +
				'</div>'
			: '<p class="muted">' + esc(rc.t('targetedEmpty')) + '</p>';
		const foot = [];
		const read = (Array.isArray(t.sourcesRead) ? t.sourcesRead : []).map(cleanTargetedText).filter(Boolean);
		const skipped = (Array.isArray(t.sourcesSkipped) ? t.sourcesSkipped : [])
			.map((s) => cleanTargetedText(typeof s === 'string' ? s : s && s.source))
			.filter(Boolean);
		const attr = (Array.isArray(t.attributions) ? t.attributions : []).map(cleanTargetedText).filter(Boolean);
		if (read.length) foot.push('<span>' + esc(rc.t('targetedSources', { list: read.join(', ') })) + '</span>');
		if (skipped.length) foot.push('<span>' + esc(rc.t('targetedSkipped', { list: skipped.join(', ') })) + '</span>');
		if (attr.length) foot.push('<span>' + esc(rc.t('targetedAttr', { list: attr.join(' · ') })) + '</span>');
		const offerKind = ownerNoticeOfferKind(paid, Object.assign({}, payload || current, { report: report }));
		const sentAt = clientOffer
			? (payload && payload.clientOwnerNoticeSentAt) || (current && current.clientOwnerNoticeSentAt)
			: (payload && payload.attackOwnerNoticeSentAt) || (current && current.attackOwnerNoticeSentAt);
		const offerHtml = offerKind
			? '<div class="targeted-owner-offer">' +
				(sentAt
					? '<p class="meta-line targeted-owner-status">' + esc(rc.t('targetedOwnerNoticeSent')) + '</p>'
					: '<p class="meta-line">' +
						esc(rc.t(offerKind === 'client' ? 'clientOwnerNoticeHint' : 'targetedOwnerNoticeHint')) +
						'</p>' +
						'<button type="button" class="btn btn-ghost targeted-owner-btn" data-act="owner-notice-offer">' +
						esc(rc.t('targetedOwnerNoticeBtn')) +
						'</button>' +
						'<p class="meta-line targeted-owner-status" hidden></p>') +
				'</div>'
			: '';
		const attackKeys = attackSourceFindings(report)
			.filter((row) => row.verdict !== 'pass')
			.map((row) => row.key);
		const playbooksHtml =
			window.QaReviewPlaybooks && typeof QaReviewPlaybooks.reportHtml === 'function'
				? QaReviewPlaybooks.reportHtml(attackKeys, rc.lang || 'en', esc)
				: '';
		const pdfBtn = attackSourceFindings(report).length
			? '<p class="no-print targeted-pdf-row"><label>' +
				esc(rc.t('evidenceVariant')) +
				' <select id="targeted-evidence-variant"><option value="all">' +
				esc(rc.t('evidenceVariantAll')) +
				'</option><option value="nis2">NIS2</option><option value="gdpr">GDPR</option>' +
				'<option value="pci">PCI DSS</option><option value="insurance">Cyber insurance</option>' +
				'<option value="artex">ARTEX / FBI FLASH</option>' +
				'<option value="owasp">OWASP Top 10:2025</option></select></label> <label>' +
				esc(rc.t('evidenceAudience')) +
				' <select id="targeted-evidence-audience"><option value="technical">' +
				esc(rc.t('evidenceAudienceTechnical')) +
				'</option><option value="executive">' +
				esc(rc.t('evidenceAudienceExecutive')) +
				'</option></select></label> <button type="button" class="btn btn-ghost" id="targeted-evidence-pdf">' +
				esc(rc.t('evidencePdf')) +
				'</button></p>'
			: '';
		box.innerHTML =
			'<div class="targeted-head">' +
			'<span class="targeted-badge is-' +
			esc(statusKey) +
			'">' +
			esc(statusLabel) +
			'</span>' +
			'<span class="meta-line">' +
			esc(rc.t('targetedPrivateNote')) +
			'</span>' +
			'</div>' +
			(metaParts.length ? '<div class="targeted-meta">' + metaParts.join('') + '</div>' : '') +
			listHtml +
			(foot.length ? '<div class="targeted-foot">' + foot.join('') + '</div>' : '') +
			playbooksHtml +
			offerHtml +
			pdfBtn +
			deepBlock(report, paid, payload);
		const offerBtn = box.querySelector('[data-act="owner-notice-offer"]');
		const offerNote = box.querySelector('.targeted-owner-status');
		if (offerBtn && report && report.id) {
			offerBtn.addEventListener('click', () => sendAttackOwnerNotice(report.id, offerBtn, offerNote, offerKind));
		}
		const deepSrc = payload || current || {};
		if ((deepSrc.addons || []).indexOf('deep') !== -1 && !(deepSrc.deep && deepSrc.deep.checkedAt))
			runDeepCheck(report, paid, payload);
		const evidenceBtn = document.getElementById('targeted-evidence-pdf');
		if (evidenceBtn && !evidenceBtn.dataset.wired) {
			evidenceBtn.dataset.wired = '1';
			evidenceBtn.addEventListener('click', () => downloadEvidencePdf());
		}
	}

	function headerCols() {
		return [
			['hsts', 'HSTS'],
			['csp', 'CSP'],
			['frame', rc.t('colFraming')],
			['nosniff', 'nosniff'],
			['referrer', rc.t('colReferrer')],
			['permissions', rc.t('colPermissions')],
		];
	}

	// The checks in the order the review writes them, so a check one site lacks keeps its row in that column.
	const CHECK_ORDER = [
		'HTTPS redirect',
		'HSTS',
		'Content-Security-Policy',
		'Frame protection',
		'X-Content-Type-Options',
		'Referrer-Policy',
		'Permissions-Policy',
		'Cross-Origin-Opener-Policy',
		'TLS certificate',
		'security.txt',
		'SPF',
		'DMARC',
		'CAA',
		'Safe Browsing',
		'Domain expiry',
		'MTA-STS',
		'TLS-RPT',
		'Front-end libraries',
		'Privacy notice',
		'Imprint',
		'Accessibility statement',
	];
	// The header checks the coverage rows at the top of a comparison column already show, page by page.
	const COVERED_CHECKS = [
		'HSTS',
		'Content-Security-Policy',
		'Frame protection',
		'X-Content-Type-Options',
		'Referrer-Policy',
		'Permissions-Policy',
	];
	const CHECK_MARK = { pass: '✓', risk: '!', fail: '✗', unknown: '–' };

	// A comparison column: how many pages send each header, the pages that drop one the start page sends, then every
	// check, each in the same rows and order for every site so they read across the columns.
	function securityColumn(sec, meta) {
		const rows = sec.pages || [];
		const n = rows.length;
		const start = rows[0] || {};
		const cols = headerCols();
		const unknown = rc.word('secState', 'unknown');
		const line = (key, label, state, text, share) =>
			'<li class="' +
			state +
			'" data-header="' +
			key +
			'"' +
			(share == null ? '' : ' style="--cov:' + share + '%"') +
			'><span>' +
			esc(label) +
			'</span><b title="' +
			esc(text) +
			'">' +
			esc(text) +
			'</b></li>';
		const cover = cols
			.map(([key, label]) => {
				if (!n) return line(key, label, 'unknown', unknown);
				const k = rows.filter((row) => row[key]).length;
				const [state, text] =
					k === n
						? ['pass', '✓ ' + rc.t('covAll', { n })]
						: !k
							? ['fail', '✗ ' + rc.t('covNone')]
							: k === 1 && start[key]
								? ['risk', '✗ ' + rc.t('covStart')]
								: ['risk', '✗ ' + rc.t('covSome', { k, n })];
				return line(key, label, state, text, Math.round((k / n) * 100));
			})
			.join('');
		const loose = rows.reduce((sum, row) => sum + (row.looseCookies || 0), 0);
		const [jarState, jarText] = !n
			? ['unknown', unknown]
			: loose
				? ['risk', '✗ ' + rc.t('withoutSecure', { n: loose })]
				: rows.some((row) => row.cookies)
					? ['pass', '✓ ' + rc.t('covSecure')]
					: ['unknown', rc.t('covNoCookies')];
		const differ = rows
			.slice(1)
			.map((row) => ({ row, miss: cols.filter(([key]) => start[key] && !row[key]).map(([, label]) => label) }))
			.filter((page) => page.miss.length)
			.sort((a, b) => b.miss.length - a.miss.length);
		const item = ({ row, miss }) =>
			'<li title="' +
			esc(row.path) +
			'"><span class="notranslate" translate="no">' +
			esc(String(row.path).replace(/[?#].*$/, '')) +
			'</span><small>' +
			esc(miss.join(' · ')) +
			'</small></li>';
		const diff =
			n < 2
				? '<div></div>'
				: !differ.length
					? '<p class="sec-diff">' + esc(rc.t(cols.some(([key]) => start[key]) ? 'diffNone' : 'diffNoStart')) + '</p>'
					: '<div class="sec-diff"><h4>' +
						esc(rc.t('diffTitle')) +
						'</h4><ol>' +
						differ.map(item).join('') +
						'</ol></div>';
		const tiles = new Map((sec.headers || []).map((tile) => [tile.label, tile]));
		const checks = CHECK_ORDER.concat([...tiles.keys()].filter((label) => !CHECK_ORDER.includes(label)))
			.filter((label) => !COVERED_CHECKS.includes(label))
			.map((label) => {
				const tile = tiles.get(label) || { state: 'unknown' };
				const word = tile.person ? VERDICT_LABEL.person : rc.word('secState', tile.state);
				return (
					'<li class="' +
					esc(tile.state) +
					'" data-check="' +
					esc(label.toLowerCase().replace(/[^a-z0-9]+/g, '-')) +
					'"><span class="notranslate" translate="no" title="' +
					esc(label) +
					'">' +
					esc(label) +
					'</span><b role="img" aria-label="' +
					esc(word) +
					'" title="' +
					esc(word) +
					'">' +
					(tile.person ? '?' : CHECK_MARK[tile.state] || '–') +
					'</b></li>'
				);
			})
			.join('');
		return (
			'<div class="sec-cover"><h3>' +
			esc(rc.t('matrixTitle')) +
			'</h3><p class="muted" data-note>' +
			esc(rc.t('matrixNote')) +
			'</p><ul class="sec-cov">' +
			cover +
			line('cookies', rc.t('thCookies'), jarState, jarText) +
			'</ul></div>' +
			diff +
			'<ul class="sec-checks">' +
			checks +
			'</ul><div class="sec-meta">' +
			meta +
			'</div>'
		);
	}

	function securityMatrix(rows) {
		if (rows.length < 2) return '';
		const cols = headerCols();
		const mark = (on) =>
			on
				? '<td class="ok" aria-label="' + esc(rc.t('sent')) + '">✓</td>'
				: '<td class="no" aria-label="' + esc(rc.t('missing')) + '">✗</td>';
		return (
			'<h3>' +
			esc(rc.t('matrixTitle')) +
			'</h3><p class="muted">' +
			esc(rc.t('matrixNote')) +
			'</p>' +
			'<div class="table-scroll"><table class="mini-table sec-matrix"><thead><tr><th>' +
			esc(rc.t('thPage')) +
			'</th>' +
			cols.map(([, label]) => '<th>' + esc(label) + '</th>').join('') +
			'<th>' +
			esc(rc.t('thCookies')) +
			'</th></tr></thead><tbody>' +
			rows
				.map(
					(row) =>
						'<tr><td class="notranslate" translate="no">' +
						esc(row.path) +
						'</td>' +
						cols.map(([key]) => mark(row[key])).join('') +
						'<td>' +
						(row.cookies
							? row.cookies + (row.looseCookies ? ', ' + esc(rc.t('withoutSecure', { n: row.looseCookies })) : '')
							: '—') +
						'</td></tr>'
				)
				.join('') +
			'</tbody></table></div>'
		);
	}

	const VERDICT_RANK = { fail: 0, risk: 1, person: 2, pass: 3 };
	const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

	// A comparison column lists every finding under its area, in the order of the health card, worst first;
	// the comparison's one filter bar hides what it leaves out, so all columns filter together.
	function paintFindingGroups(ins, paid) {
		const rank = (table, key) => (key in table ? table[key] : 9);
		const all = (ins.findings || [])
			.slice()
			.sort(
				(a, b) =>
					rank(VERDICT_RANK, a.verdict) - rank(VERDICT_RANK, b.verdict) ||
					rank(SEVERITY_RANK, a.severity) - rank(SEVERITY_RANK, b.severity)
			);
		slot('findings').innerHTML = Object.keys(AREA_NOTE)
			.map((name) => {
				const items = all.filter((item) => item.area === name);
				return (
					'<section class="finding-group is-folded" data-group="' +
					esc(name) +
					'"><h3 class="group-head"><button type="button" class="group-toggle" aria-expanded="false"><span>' +
					esc(cc.area(name)) +
					'</span> <span class="group-count">' +
					items.length +
					'</span></button></h3>' +
					items
						.map(
							(item) =>
								'<details class="finding' +
								(item.teaser ? ' finding-teaser' : '') +
								'" data-verdict="' +
								esc(item.verdict || '') +
								'" data-severity="' +
								esc(item.severity || '') +
								'"><summary><span class="id">' +
								esc(item.id) +
								'</span>' +
								verdictBadge(item.verdict, item.severity, item.confidence) +
								'<strong>' +
								esc(said(item, 'title')) +
								'</strong></summary><p class="muted">' +
								fadeText(said(item, 'evidence'), paid || item.teaser) +
								'</p>' +
								(paid && !item.teaser ? consentProofBlock(item) : '') +
								(item.fix ? '<p class="fix-line">' + fadeText(said(item, 'fix'), paid || item.teaser) + '</p>' : '') +
								((item.pages || []).length
									? '<p class="meta-line notranslate" translate="no">' + moreList(item.pages, ' · ') + '</p>'
									: '') +
								((item.cases || []).length
									? '<p class="meta-line">' + esc(rc.t('testCases', { list: item.cases.join(', ') })) + '</p>'
									: '') +
								'</details>'
						)
						.join('') +
					'</section>'
				);
			})
			.join('');
	}

	function consentProofBlock(item) {
		const kit = window.QAReviewConsentProof;
		if (!kit) return '';
		let proof = item.consentProof;
		if (!proof && current && current.report && current.report.browser && current.report.browser.consent) {
			proof = kit.forFinding(item.key, current.report.browser.consent);
		}
		return proof ? kit.html(proof, { t: rc.t.bind(rc), esc }) : '';
	}

	// Minimal false-positive flag on a readable open finding (#4693; the review flow lands with #4694).
	function findingFeedback(item, readable) {
		if (!window.ProductEvents || !(readable || item.teaser)) return '';
		return item.verdict === 'fail' || item.verdict === 'risk' ? ProductEvents.feedbackButton(item) : '';
	}

	function paintFindings(ins, paid) {
		if (slotRoot) return paintFindingGroups(ins, paid);
		const all = ins.findings || [];
		const areas = ['All'].concat(Object.keys(AREA_NOTE));
		const verdicts = [
			['open', rc.t('fOpen')],
			['all', rc.t('fAll')],
			['fail', VERDICT_LABEL.fail],
			['risk', VERDICT_LABEL.risk],
			['pass', VERDICT_LABEL.pass],
			['person', VERDICT_LABEL.person],
		];
		const bar = slot('finding-filters');
		const filter = findingFilter;
		bar.innerHTML =
			areas
				.map(
					(name) =>
						'<button type="button" data-area="' +
						esc(name) +
						'"' +
						(filter.area === name ? ' class="on"' : '') +
						'>' +
						esc(name === 'All' ? rc.t('allAreas') : cc.area(name)) +
						'</button>'
				)
				.join('') +
			'<span style="width:12px;display:inline-block"></span>' +
			verdicts
				.map(
					([key, label]) =>
						'<button type="button" data-verdict="' +
						key +
						'"' +
						(filter.verdict === key ? ' class="on"' : '') +
						'>' +
						esc(label) +
						'</button>'
				)
				.join('');
		bar.onclick = (event) => {
			const button = event.target.closest('button');
			if (!button) return;
			if (button.hasAttribute('data-area')) {
				const next = button.getAttribute('data-area');
				if (window.ProductEvents && next !== filter.area) ProductEvents.categoryTabSwitched('finding_area', next);
				filter.area = next;
			}
			if (button.hasAttribute('data-verdict')) {
				const next = button.getAttribute('data-verdict');
				if (window.ProductEvents && next !== filter.verdict) ProductEvents.categoryTabSwitched('finding_verdict', next);
				filter.verdict = next;
			}
			paintFindings(ins, paid);
		};
		const shown = all.filter(
			(item) =>
				!findingMuted(item) &&
				(filter.area === 'All' || item.area === filter.area) &&
				(filter.verdict === 'all' ||
					(filter.verdict === 'open'
						? item.verdict === 'fail' || item.verdict === 'risk'
						: item.verdict === filter.verdict))
		);
		slot('findings').innerHTML = shown.length
			? shown
					.map(
						(item) =>
							'<div class="finding' +
							(item.teaser ? ' finding-teaser' : '') +
							'"><div><span class="id">' +
							esc(item.id) +
							'</span>' +
							verdictBadge(item.verdict, item.severity, item.confidence) +
							'<span class="badge">' +
							areaFace(item.area) +
							esc(cc.area(item.area)) +
							'</span></div>' +
							'<strong>' +
							esc(said(item, 'title')) +
							'</strong><p class="muted">' +
							fadeText(said(item, 'evidence'), paid || item.teaser) +
							'</p>' +
							(paid && !item.teaser ? consentProofBlock(item) : '') +
							(item.fix ? '<p class="fix-line">' + fadeText(said(item, 'fix'), paid || item.teaser) + '</p>' : '') +
							((item.pages || []).length
								? '<p class="meta-line notranslate" translate="no">' + moreList(item.pages, ' · ') + '</p>'
								: '') +
							((item.cases || []).length
								? '<p class="meta-line">' + esc(rc.t('testCases', { list: item.cases.join(', ') })) + '</p>'
								: '') +
							(!slotRoot && window.QAReviewAsk && QAReviewAsk.cardLink ? QAReviewAsk.cardLink(item.id) : '') +
							(!slotRoot && window.QAReviewFix ? QAReviewFix.cardLinks(item) : '') +
							(paid && current && current.report && current.report.insights === ins && !item.teaser
								? feedbackRow(item)
								: '') +
							'</div>'
					)
					.join('')
			: '<p class="muted">' + esc(rc.t('noMatch')) + '</p>';
		slot('findings').onclick = (event) => {
			const button = event.target.closest('button[data-feedback]');
			if (button) sendFindingFeedback(button);
		};
	}

	function dnsLabel(row) {
		if (row.type === 'CAA') return 'CAA';
		if (/^_dmarc\./.test(row.name)) return 'DMARC';
		if (/^_smtp\._tls\./.test(row.name)) return 'TLS-RPT';
		if (/^_mta-sts\./.test(row.name)) return 'MTA-STS';
		return 'SPF';
	}

	// The customer trust grade (#3958): the A+ to F letter, the rows that cost points (largest first) and the helmet setup.
	function trustGradeCard(ins, kit, paid) {
		const trust = ins.trust;
		if (!trust || !trust.grade) return '';
		const byKey = {};
		(ins.findings || []).forEach((item) => {
			if (!byKey[item.key]) byKey[item.key] = item;
		});
		const rows = (trust.rows || [])
			.slice(0, 5)
			.map((row) => {
				const item = byKey[row.key];
				if (!item) return '';
				return (
					'<li><strong>' +
					esc(said(item, 'title')) +
					'</strong> <span class="muted">' +
					esc(rc.t('trustPoints', { n: row.points })) +
					'</span></li>'
				);
			})
			.filter(Boolean);
		const good = /^A/.test(trust.grade);
		return (
			'<div class="fixkit-list" data-trust-grade="' +
			esc(trust.grade) +
			'"><article data-kit="trust-grade"><strong>' +
			esc(rc.t('trustTitle')) +
			'</strong><span class="trust-letter notranslate" translate="no" style="font-size:2.4em;line-height:1.1;font-weight:700;color:' +
			(good ? '#1f8a5b' : '#b4561c') +
			'">' +
			esc(trust.grade) +
			'</span><span class="muted">' +
			esc(rc.t('trustScore', { n: trust.score })) +
			(trust.capped ? ' ' + esc(rc.t('trustCapped')) : '') +
			'</span></article><article data-kit="trust-fix"><strong>' +
			esc(rc.t('trustFixFirst')) +
			'</strong>' +
			(rows.length
				? '<ol class="trust-rows" style="margin:4px 0 0;padding-left:1.2em">' + rows.join('') + '</ol>'
				: '<span class="muted">' + esc(rc.t('trustNone')) + '</span>') +
			'</article></div>' +
			(kit.helmet
				? '<p class="muted" data-note>' +
					esc(rc.t('trustHelmet')) +
					'</p><div class="code-peek notranslate" translate="no" data-trust-helmet>' +
					fadeText(kit.helmet, paid) +
					'</div>'
				: '')
		);
	}

	function paintFixKit(ins, paid) {
		const kit = ins.fixkit || {};
		const missing = (kit.headers || []).filter((item) => item.missing);
		const outlines = [
			kit.privacyNotice ? 'privacy' : '',
			kit.imprint ? 'imprint' : '',
			kit.accessibilityStatement ? 'accessibility' : '',
		]
			.filter(Boolean)
			.map((key) => rc.word('legal', key));
		const listed = outlines.join(', ').replace(/, ([^,]*)$/, (match, last) => ' ' + rc.t('and') + ' ' + last);
		// A comparison column keeps a tile for every file, so the tiles of the columns line up. A locked column's
		// kit leaves out the optional files, so it cannot say they are not needed.
		const optional = (kind, title, body, none) =>
			body ? [kind, title, body] : slotRoot ? [kind, title, rc.t(paid ? none : 'kitLocked'), true] : null;
		const items = [
			[
				'headers',
				rc.t('kitHeaders'),
				missing.length
					? rc.t('kitHeadersMissing', { n: missing.length, hosting: kit.hosting || rc.t('hostingDefault') })
					: rc.t('kitHeadersAll'),
			],
			['csp', 'Content-Security-Policy', rc.t('kitCsp', { n: ((kit.csp || '').match(/https:\/\//g) || []).length })],
			['jsonld', rc.t('kitSchema'), rc.t(kit.jsonLd ? 'kitSchemaDraft' : 'kitSchemaHas')],
			['llms', 'llms.txt', rc.t(kit.llmsTxt ? 'kitLlmsDraft' : 'kitLlmsHas')],
			['securitytxt', 'security.txt', rc.t(kit.securityTxt ? 'kitSecDraft' : 'kitSecHas')],
			[
				'dns',
				rc.t('kitDns'),
				(kit.dns || []).length
					? rc.t('kitDnsAdd', { n: kit.dns.length, list: kit.dns.map(dnsLabel).join(', ') })
					: rc.t('kitDnsNone'),
			],
			optional('mtasts', rc.t('kitMta'), kit.mtaSts ? rc.t('kitMtaBody') : '', 'kitNotNeeded'),
			optional(
				'libs',
				rc.t('kitLibs'),
				(kit.libraries || []).length
					? kit.libraries
							.map((row) =>
								row.ended
									? rc.t('libEnded', { lib: row.name + ' ' + row.version })
									: row.name + ' ' + row.version + ' → ' + row.fixed
							)
							.join(', ') + '.'
					: '',
				'kitNoLibs'
			),
			optional(
				'legal',
				rc.t('kitLegal'),
				outlines.length ? rc.t('kitLegalBody', { list: listed }) : '',
				'kitNotNeeded'
			),
			optional('chat', rc.t('kitChat'), kit.chatSnippet ? rc.t('kitChatBody') : '', 'kitNotNeeded'),
			['actions', 'GitHub Actions', rc.t('kitActionsBody')],
		].filter(Boolean);
		const peek = 'Content-Security-Policy-Report-Only: ' + (kit.csp || '');
		const trustCard = slotRoot ? '' : trustGradeCard(ins, kit, paid);
		const folderMark = '\u0000';
		const hostingMark = '\u0001';
		slot('fixkit').innerHTML =
			'<p><span data-note>' +
			esc(rc.t('kitIntro', { folder: folderMark })).replace(
				folderMark,
				() => '<span class="notranslate" translate="no">fix-kit/</span>'
			) +
			'</span>' +
			(kit.hosting
				? ' ' +
					esc(rc.t('kitHosting', { hosting: hostingMark })).replace(
						hostingMark,
						() => '<strong>' + esc(kit.hosting) + '</strong>'
					)
				: '') +
			'</p>' +
			trustCard +
			'<div class="fixkit-list">' +
			items
				.map(
					([kind, title, body, none]) =>
						'<article data-kit="' +
						kind +
						'"' +
						(none ? ' class="is-none"' : '') +
						'><strong>' +
						esc(title) +
						'</strong><span class="muted"' +
						(slotRoot ? ' title="' + esc(body) + '"' : '') +
						'>' +
						esc(body) +
						'</span></article>'
				)
				.join('') +
			'</div>' +
			'<div class="code-peek notranslate" translate="no">' +
			fadeText(peek, paid) +
			'</div>';
	}

	function paintInsights(report, paid, fixed) {
		const ins = report.insights;
		const open = fixed === undefined ? paid : fixed;
		setInsightsVisible(!!ins);
		if (!ins) return;
		paintExec(report, ins, paid);
		paintFixQueue(ins);
		paintHealth(ins, paid);
		paintFixFirst(ins, open);
		paintBrowser(report);
		paintPreviews(ins);
		paintGeo(ins, report);
		paintAnalytics(ins);
		paintSeo(ins);
		paintGraph(ins);
		paintSecurity(ins);
		paintFindings(ins, open);
		paintFixKit(ins, paid);
		paintLocalFixPack(report, localFixPackOpen(report.id));
	}

	function paintLocalFixPack(report, paid) {
		const heading = document.getElementById('local-fix-heading');
		const host = document.getElementById('local-fix-pack');
		if (!host || !window.ReviewLocalFixPack) return;
		const show = !!(report && report.localFixPack);
		if (heading) heading.hidden = !show;
		if (!show) {
			host.hidden = true;
			host.innerHTML = '';
			return;
		}
		host.hidden = false;
		ReviewLocalFixPack.mount(host, report, rc, paid);
	}

	document.addEventListener('qa-review-fix-packages', () => {
		if (!slotRoot && current && current.report && current.report.insights) paintFixQueue(current.report.insights);
	});

	const folds = [];

	function fold(heading, nodes) {
		if (!heading || !nodes.length) return;
		const n = folds.length + 1;
		const panel = document.createElement('div');
		panel.className = 'fold-panel';
		panel.id = 'fold-panel-' + n;
		panel.setAttribute('role', 'region');
		nodes[0].parentNode.insertBefore(panel, nodes[0]);
		nodes.forEach((node) => panel.appendChild(node));
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'fold-toggle';
		button.id = 'fold-toggle-' + n;
		button.setAttribute('aria-expanded', 'true');
		button.setAttribute('aria-controls', panel.id);
		const label = document.createElement('span');
		while (heading.firstChild) label.appendChild(heading.firstChild);
		if (heading.dataset.line)
			label.insertAdjacentHTML(
				'afterbegin',
				'<span class="fold-face" aria-hidden="true">' + lineFace(heading.dataset.line, 22) + '</span>'
			);
		else if (heading.dataset.face)
			label.insertAdjacentHTML(
				'afterbegin',
				'<span class="fold-face" aria-hidden="true">' + faceImgs(heading.dataset.face, 22) + '</span>'
			);
		const icon = document.createElement('span');
		icon.className = 'fold-icon';
		icon.setAttribute('aria-hidden', 'true');
		button.append(label, icon);
		heading.appendChild(button);
		heading.classList.add('fold-head');
		if (!heading.id) heading.id = 'report-section-' + n;
		panel.setAttribute('aria-labelledby', button.id);
		button.addEventListener('click', () => setFold(folds[n - 1], panel.hidden));
		folds.push({ button, panel, group: heading.dataset.indexGroup || heading.id });
	}

	let unlockGate = null;
	let stickyUnlock = null;

	function setFold(item, open) {
		item.panel.hidden = !open;
		item.button.setAttribute('aria-expanded', String(open));
		paintFoldAll();
		if (open && unlockGate && current && current.report) unlockGate.onFoldExpanded(current.report.id);
	}

	function paintFoldAll() {
		const all = document.getElementById('fold-all');
		if (!all) return;
		const anyOpen = folds.some((item) => !item.panel.hidden);
		all.textContent = rc.t(anyOpen ? 'collapseAll' : 'expandAll');
		all.setAttribute('aria-expanded', String(anyOpen));
	}

	function followingUntilHeading(start) {
		const nodes = [];
		let node = start.nextElementSibling;
		while (node && node.tagName !== 'H2') {
			nodes.push(node);
			node = node.nextElementSibling;
		}
		return nodes;
	}

	function setupFolds() {
		const report = document.getElementById('report');
		const visuals = document.getElementById('report-visuals');
		if (!report || !visuals) return;
		const glance = document.createElement('h2');
		glance.textContent = rc.t('glance');
		glance.dataset.indexGroup = 'glance';
		report.insertBefore(glance, visuals);
		const direct = [...report.children].filter((node) => node.tagName === 'H2');
		fold(glance, [visuals]);
		report.querySelectorAll('.split > .card > h2').forEach((heading) => fold(heading, followingUntilHeading(heading)));
		['tool-block', 'credential-run', 'mentions-block'].forEach((id) => {
			const heading = document.querySelector('#' + id + ' > h2');
			if (heading) fold(heading, followingUntilHeading(heading));
		});
		const alarmHead = document.querySelector('#alarm .alarm-head');
		if (alarmHead) {
			const rest = [];
			for (let node = alarmHead.nextElementSibling; node; node = node.nextElementSibling) rest.push(node);
			fold(alarmHead.querySelector('h2'), rest);
		}
		direct.filter((heading) => heading !== glance).forEach((heading) => fold(heading, followingUntilHeading(heading)));
		const bar = document.createElement('div');
		bar.className = 'fold-bar no-print';
		const all = document.createElement('button');
		all.type = 'button';
		all.id = 'fold-all';
		all.className = 'btn btn-ghost';
		all.setAttribute('aria-controls', folds.map((item) => item.panel.id).join(' '));
		all.addEventListener('click', () => {
			const open = !folds.some((item) => !item.panel.hidden);
			folds.forEach((item) => setFold(item, open));
		});
		bar.appendChild(all);
		report.insertBefore(bar, report.querySelector('h2[data-insight]') || glance);
		paintFoldAll();
	}

	setupFolds();

	const reportIndex = document.getElementById('report-index');
	const reportTop = document.getElementById('report-top');

	function scrollBehavior() {
		return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
	}

	// The sticky toolbar wraps to more rows on narrower screens and in a paid report, so the headings' scroll margin reads its height.
	function measureBar() {
		const bar = dash.querySelector('.report-toolbar');
		if (bar)
			dash.style.setProperty(
				'--report-bar',
				bar.offsetHeight +
					parseFloat(getComputedStyle(dash).paddingTop) +
					(parseFloat(getComputedStyle(bar).top) || 0) +
					'px'
			);
	}

	// On phones Close is pinned over the toolbar (#2796), so the brand keeps clear of it; its width depends on the language (#2940).
	const dashClose = document.getElementById('dash-close');
	const dashBar = dash.querySelector('.report-toolbar');
	if (dashClose && dashBar && window.ResizeObserver) {
		const roomForClose = new ResizeObserver(() => {
			const pinned = getComputedStyle(dashClose).position === 'fixed';
			const room = pinned
				? Math.ceil(dashBar.getBoundingClientRect().right - dashClose.getBoundingClientRect().left)
				: 0;
			dash.style.setProperty('--close-room', Math.max(0, room) + 'px');
			paintCloseBar();
		});
		roomForClose.observe(dashClose);
		roomForClose.observe(dashBar);
	}

	// On phones the report below the toolbar scrolls under a solid bar behind the pinned Close; it shows once that content reaches it (#2968).
	function paintCloseBar() {
		if (!dashBar) return;
		const bar = getComputedStyle(dash, '::before');
		const next = dashBar.getBoundingClientRect().bottom + parseFloat(getComputedStyle(dashBar).marginBottom);
		dash.classList.toggle('bar-on', bar.content !== 'none' && next < parseFloat(bar.height));
	}

	const TAKEOVER = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
	let stopKeeping = () => {};

	// Content above a section can still change size during a smooth scroll and push its heading away, so once the scroll
	// ends the heading is put back in place (at most twice) unless the reader has taken over the scroll. A busy main thread
	// holds scroll events back for longer than any quiet spell, so where scrollend exists only it marks the end (#2938).
	// Back to top and the next jump also end it: a screen reader's click comes with no pointer or key event (#2888).
	function keepInPlace(heading) {
		stopKeeping();
		const ends = 'onscrollend' in window;
		const start = dash.scrollTop;
		let timer = 0;
		let tries = 2;
		const off = () => heading.getBoundingClientRect().top - parseFloat(getComputedStyle(heading).scrollMarginTop);
		const stop = () => {
			clearTimeout(timer);
			TAKEOVER.forEach((type) => dash.removeEventListener(type, stop));
			dash.removeEventListener('scroll', onScroll);
			dash.removeEventListener('scrollend', settle);
			if (stopKeeping === stop) stopKeeping = () => {};
		};
		stopKeeping = stop;
		const settle = () => {
			clearTimeout(timer);
			if (Math.abs(off()) <= 2 || !tries--) return stop();
			heading.scrollIntoView({ block: 'start' });
			timer = setTimeout(stop, 500);
		};
		const onScroll = () => {
			clearTimeout(timer);
			if (!ends) timer = setTimeout(settle, 160);
		};
		TAKEOVER.forEach((type) => dash.addEventListener(type, stop, { passive: true }));
		dash.addEventListener('scroll', onScroll, { passive: true });
		if (ends) dash.addEventListener('scrollend', settle);
		timer = setTimeout(() => {
			if (!ends || dash.scrollTop === start) settle();
		}, 160);
	}

	function jumpTo(item) {
		if (item.panel.hidden) setFold(item, true);
		measureBar();
		const heading = item.button.parentElement;
		item.button.focus({ preventScroll: true });
		heading.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
		keepInPlace(heading);
	}

	function paintTop() {
		if (reportTop && reportIndex)
			reportTop.hidden =
				!dash.classList.contains('open') || reportIndex.hidden || reportIndex.getBoundingClientRect().bottom > 0;
	}

	const sectionName = (item) => item.button.firstChild.textContent.trim();

	// Lists the groups of sections this report shows; it reads layout, so it runs once render() has opened the overlay.
	function paintIndex() {
		if (!reportIndex) return;
		const shown = folds
			.filter((item) => item.button.getClientRects().length > 0)
			.sort((a, b) => (a.button.compareDocumentPosition(b.button) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
		const groups = new Map();
		shown.forEach((item) => {
			if (!groups.has(item.group)) groups.set(item.group, []);
			groups.get(item.group).push(item);
		});
		document.getElementById('report-index-list').replaceChildren(
			...[...groups].map(([key, items]) => {
				const link = document.createElement('a');
				link.href = '#' + items[0].button.parentElement.id;
				link.textContent = rc.word('indexGroups', key, sectionName(items[0]));
				link.title = items.map(sectionName).join(' · ');
				link.dataset.indexGroup = key;
				link.addEventListener('click', (event) => {
					event.preventDefault();
					items.forEach((item) => {
						if (item.panel.hidden) setFold(item, true);
					});
					jumpTo(items[0]);
				});
				const row = document.createElement('li');
				row.appendChild(link);
				return row;
			})
		);
		reportIndex.hidden = !shown.length;
		measureBar();
		paintTop();
		paintCloseBar();
	}

	let framed = false;
	dash.addEventListener(
		'scroll',
		() => {
			if (framed) return;
			framed = true;
			requestAnimationFrame(() => {
				framed = false;
				paintTop();
				paintCloseBar();
			});
		},
		{ passive: true }
	);

	if (reportIndex && reportTop) {
		reportTop.title = rc.t('backTop');
		reportTop.addEventListener('click', () => {
			stopKeeping();
			const first = reportIndex.querySelector('a');
			if (first) first.focus({ preventScroll: true });
			dash.scrollTo({ top: 0, behavior: scrollBehavior() });
		});
	}

	const reportRoot = document.getElementById('report');
	if (reportRoot)
		new MutationObserver(() => fadeSections(reportRoot)).observe(reportRoot, { childList: true, subtree: true });

	// Older reports were saved without counts, so the figures fall back to the lists themselves.
	function pagesCount(report) {
		return (
			(report.counts && report.counts.pages) ||
			(report.limits && report.limits.pagesRead) ||
			(report.pages || []).length
		);
	}

	function paintFacts(report) {
		const counts = report.counts || { byLayer: {} };
		const score = report.insights && report.insights.score;
		slot('kpis').innerHTML = (
			score
				? [
						[score.overall + '/100', rc.t('kpiHealth')],
						[score.totals.fail, rc.t('kpiFail')],
						[score.totals.risk, rc.t('kpiRisk')],
						[pagesCount(report), rc.t('kpiPages')],
					]
				: [
						[pagesCount(report), rc.t('kpiPages')],
						[counts.technologies || (report.technologies || []).length, rc.t('kpiTech')],
						[counts.cases || (report.cases || []).length, rc.t('kpiCases')],
						[(report.observed && report.observed.ms) + ' ms', rc.t('kpiFirst')],
					]
		)
			.map(([value, label]) => '<div class="kpi"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>')
			.join('');
		const layers = Object.entries(counts.byLayer || {});
		const max = Math.max.apply(null, layers.map((pair) => pair[1]).concat([1]));
		slot('layers').innerHTML = layers.length
			? layers
					.map(
						([name, count]) =>
							'<div class="bar-row"><span>' +
							esc(layerName(name)) +
							'</span><div class="bar"><i style="width:' +
							Math.round((count / max) * 100) +
							'%"></i></div><span>' +
							count +
							'</span></div>'
					)
					.join('')
			: '<p class="muted">' + esc(rc.t('factsNoLayers')) + '</p>';
		const tech = slot('tech');
		const technologies = report.technologies || [];
		tech.innerHTML = technologies.length
			? technologies
					.map(
						(item) =>
							'<span class="pill"><b>' +
							esc(item.name) +
							'</b> ' +
							esc(rc.word('techGroup', item.group, item.group)) +
							'</span>'
					)
					.join('')
			: '<span class="muted">' + esc(rc.t('factsNoTech')) + '</span>';
		const obs = report.observed || {};
		const limits = report.limits || {};
		const asked =
			'pageLang' in limits
				? [
						limits.pageLang ? rc.t('askedLang', { lang: pageLangName(limits.pageLang) }) : rc.t('askedOwn'),
						limits.section ? rc.t('askedSection', { section: limits.section }) : '',
					]
						.filter(Boolean)
						.join(' ') + ' '
				: '';
		const facts = rc.t('observedLine', {
			lang: obs.lang || rc.t('observedLangUnset'),
			h1: (obs.h1 || []).length,
			forms: obs.forms || 0,
			images: obs.images || 0,
			noAlt: obs.missingAlt || 0,
			scripts: obs.scripts || 0,
			bytes: obs.bytes || 0,
		});
		const timedOut = rc.t('observedTimedOut', {
			read: limits.pagesRead || (report.pages || []).length,
			max: limits.maxPages || '?',
		});
		slot('observed').innerHTML =
			'<p><b>' +
			esc(obs.title || rc.t('observedNoTitle')) +
			'</b></p><p class="muted">' +
			esc(obs.description || rc.t('observedNoDescription')) +
			'</p><p>' +
			esc(facts) +
			'</p><p class="muted">' +
			esc(asked) +
			esc(limits.robotsNote || '') +
			'</p>' +
			(limits.timedOut
				? '<p class="muted">' +
					esc(timedOut).replace('{email}', '<a href="mailto:qa@carlosandmunoz.com">qa@carlosandmunoz.com</a>') +
					'</p>'
				: '');
		const pages = report.pages || [];
		const found = foundCount(limits);
		const foundNote = slot('pages-found');
		if (foundNote) {
			const read = limits.pagesRead || pages.length;
			foundNote.hidden = !found;
			foundNote.textContent = found
				? rc.t('pagesFound', { n: Number(limits.pagesFound), count: found, host: report.host || rc.t('theSite') }) +
					' ' +
					(limits.maxPages
						? rc.t('pagesFoundReadCap', { read, max: limits.maxPages, depth: limits.maxDepth || '?' })
						: rc.t('pagesFoundRead', { read }))
				: '';
		}
		slot('pages').innerHTML = pages.length
			? pages
					.map(
						(page) =>
							'<tr><td>' +
							esc(page.path) +
							'</td><td>' +
							esc(page.status || page.error || '—') +
							'</td><td>' +
							esc(page.ms) +
							'</td><td>' +
							esc(page.title) +
							'</td></tr>'
					)
					.join('')
			: '<tr><td colspan="4">' + esc(rc.t('factsNoPages')) + '</td></tr>';
		const savedLog = report.log || [];
		slot('report-log').innerHTML = savedLog.length
			? savedLog.map((line) => '<li><time>' + esc(line.at || '') + '</time>' + esc(line.text || '') + '</li>').join('')
			: '<li>' + esc(rc.t('factsNoLog')) + '</li>';
		return layers;
	}

	function layerName(name) {
		return rc.word('caseLayer', name, name);
	}

	// The layers of the cases of every report, in CASE_LAYERS order and then by name, so every column of a
	// comparison lists the same groups in the same order.
	function caseGroups(reports) {
		const seen = new Set();
		reports.forEach((report) =>
			((report && report.cases) || []).forEach((item) => {
				if (item && item.layer) seen.add(item.layer);
			})
		);
		return CASE_LAYERS.filter((name) => seen.has(name)).concat(
			[...seen].filter((name) => CASE_LAYERS.indexOf(name) === -1).sort()
		);
	}

	const CASE_RANK = {
		priority: { P1: 0, P2: 1, P3: 2 },
		verdict: { fail: 0, risk: 1, person: 2, pass: 3 },
		severity: { critical: 0, high: 1, medium: 2, low: 3, info: 4 },
	};
	function byCaseRank(a, b) {
		for (const key of ['priority', 'verdict', 'severity']) {
			const diff = (CASE_RANK[key][a[key]] ?? 9) - (CASE_RANK[key][b[key]] ?? 9);
			if (diff) return diff;
		}
		return (a.n || 0) - (b.n || 0);
	}

	// Selectors and addresses in the evidence: a URL, a token opening with . or #, or one holding > [ or :nth-.
	const CODE_TOKEN = /^(>|https?:\/\/\S+|[.#][A-Za-z_]\S*|\S*[\w)\]](>|\[)\S*|\S*:nth-\S*)$/;
	function codeText(text) {
		return String(text)
			.split(/(\s+)/)
			.map((part) => (CODE_TOKEN.test(part) ? '<code>' + esc(part) + '</code>' : esc(part)))
			.join('');
	}

	function columnCase(item, paid) {
		const prio = item.priority
			? '<span class="prio prio-' + esc(item.priority) + '">' + esc(item.priority) + '</span>'
			: '';
		const why = String(fc.line(item.msg && item.msg.why, item.why) || '');
		return (
			'<li class="case" data-id="' +
			esc(item.id) +
			'"><div class="cases-chips">' +
			prio +
			'<span class="id">' +
			esc(item.id) +
			'</span><span class="tag">' +
			(item.verdict ? verdictBadge(item.verdict, item.severity) : esc(rc.t('caseProposed'))) +
			'</span></div>' +
			'<strong>' +
			fadeText(fc.line(item.msg && item.msg.title, item.title), paid) +
			'</strong>' +
			(why
				? '<p class="muted cases-why">' +
					(paid ? codeText(why) : fadeText(why, false)) +
					'</p>' +
					(why.length > 110
						? '<button class="cases-more no-print" type="button" aria-expanded="false">' +
							esc(rc.t('caseMore')) +
							'</button>'
						: '')
				: '') +
			'</li>'
		);
	}

	// A comparison column: a line of counts, then the cases folded into one group per layer, in the order that
	// every column shares, so a layer a site has no case in still holds its place.
	function paintColumnCases(report, paid, groups) {
		const cases = report.cases || [];
		const box = slot('cases');
		if (!cases.length) {
			box.innerHTML = '<p class="muted">No proposed case was saved.</p>';
			return;
		}
		const count = (key, value) => cases.filter((item) => item[key] === value).length;
		const prios = ['P1', 'P2', 'P3']
			.filter((level) => count('priority', level))
			.map(
				(level) =>
					'<span class="cases-tally"><span class="prio prio-' +
					level +
					'">' +
					level +
					'</span> ' +
					count('priority', level) +
					'</span>'
			);
		const verdicts = ['fail', 'risk']
			.filter((verdict) => count('verdict', verdict))
			.map(
				(verdict) =>
					'<span class="cases-tally"><span class="badge v-' +
					verdict +
					'">' +
					esc(VERDICT_LABEL[verdict]) +
					'</span>' +
					count('verdict', verdict) +
					'</span>'
			);
		box.innerHTML =
			'<p class="cases-sum"><span class="cases-total"><b>' +
			cases.length +
			'</b> ' +
			esc(rc.t('kpiCases')) +
			'</span>' +
			prios.concat(verdicts).join('') +
			'</p>' +
			(groups || caseGroups([report]))
				.map((name) => {
					const items = cases.filter((item) => item.layer === name).sort(byCaseRank);
					return (
						'<section class="cases-group' +
						(items.length ? '' : ' is-none') +
						'" data-group="' +
						esc(name) +
						'"><h3><button class="cases-toggle" type="button" aria-expanded="false"' +
						(items.length ? '' : ' disabled') +
						'>' +
						'<span class="cases-name">' +
						esc(layerName(name)) +
						'</span><span class="cases-n">' +
						items.length +
						'</span></button></h3>' +
						(items.length
							? '<ol class="cases-list" hidden>' + items.map((item) => columnCase(item, paid)).join('') + '</ol>'
							: '') +
						'</section>'
					);
				})
				.join('');
	}

	// One column of the many-URL comparison: every section of one report, drawn by the painters above.
	function paintColumn(payload, root) {
		const report = payload.report;
		const paid = !!payload.paid;
		root.payload = payload;
		inSlot(root, () => {
			paintVisuals(report, paid);
			paintInsights(report, paid);
			paintFacts(report);
			paintAlarm(report, paid);
			paintMentions(report);
			paintColumnCases(report, paid, payload.caseGroups);
		});
		(root.cells ? root.cells() : [root]).forEach((cell) => {
			if (!paid) fadeSections(cell, true);
			protectNames(cell);
		});
	}

	window.QAReviewSections = { paint: paintColumn, caseGroups, esc, scoreColor, gradeOf, fade: fadeText, endpoint };

	// First value and paywall funnel events (#4693); each is sent once per report or session by ProductEvents.
	function noteProductFirstValue(action) {
		if (window.ProductEvents) ProductEvents.firstValueAction(action);
	}

	function noteProductEvents(payload, report) {
		if (!window.ProductEvents || payload.sample) return;
		const soft = !!(payload.softPreview || report.softPreview);
		noteProductFirstValue(soft ? 'soft_preview' : 'report_viewed');
		if (!payload.paid) {
			ProductEvents.paywallViewed(
				soft ? 'soft_preview' : report.preview ? 'frost_preview' : 'unpaid_report',
				report.id
			);
		}
	}

	function render(payload) {
		const report = payload.report;
		if (!report) return;
		const sample = !!payload.sample;
		if (
			!payload.shared &&
			!sample &&
			!payload.paid &&
			!report.preview &&
			seenBefore(report.id) &&
			liveId !== report.id &&
			!reopenFree(payload)
		) {
			openPay({
				id: report.id,
				priceUsd: reportUsd(payload),
				frameworks: payload.frameworks || [],
				addons: payload.addons || [],
			});
			return;
		}
		current = payload;
		window.__qaReviewCurrent = payload;
		document.body.classList.toggle('share-readonly', !!payload.shared);
		liveId = report.id;
		noteProductEvents(payload, report);
		if (!sample) remember(report.id);
		if (window.QAReviewAsk) QAReviewAsk.show(payload);
		if (window.QAReviewRun) QAReviewRun.show(payload);
		if (window.QAReviewFix) QAReviewFix.show(payload, { title: (item) => said(item, 'title') });
		const fixed = !sample && fixListOpen(report.id);
		document.body.classList.toggle('fix-open', fixed && !payload.paid);
		applyCopyMode(!!payload.paid);
		if (!sample) shareOpen.disabled = false;
		dash.classList.toggle('is-sample', sample);
		const sampleNote = document.getElementById('sample-note');
		sampleNote.hidden = !sample;
		if (sample) {
			const when = new Date(report.fetchedAt);
			sampleNote.textContent = isNaN(when)
				? rc.t('sampleNoteUndated', { host: report.host })
				: rc.t('sampleNote', {
						host: report.host,
						date: when.toLocaleDateString(rc.lang, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }),
					});
		}
		dash.classList.add('open');
		document.body.style.overflow = 'hidden';
		const state = report.status === 'stopped' ? 'Stopped' : 'Complete';
		const paid = !!payload.paid || !!payload.shared;
		paintStagingMark(report);
		paintStagingParity(report);
		paintVisuals(report, paid);
		paintInsights(report, paid, fixed);
		paintSoftLocalCategory(payload);
		if (window.QAReviewPrediction) {
			QAReviewPrediction.onReport({ report: report, paid: paid, ins: report.insights, sample: sample });
		}
		paintTargeted(report, paid, payload);
		paintProbeScope(report);
		const offer = document.getElementById('unlock-offer');
		paintOffer(offer, !paid && !sample);
		if (payload.softPreview || report.softPreview) payBox.hidden = true;
		// Soft preview uses Unlock, not the paid reopen quote (#3478).
		if (!paid && !sample && !payload.softPreview && !(report && report.softPreview)) {
			claimFreeIfReady(payload).then((opened) => {
				if (opened || current !== payload) return;
				loadFullQuote().then((quote) => {
					if (quote && current === payload) paintOffer(offer, true);
				});
			});
		}
		paintCompare(report, sample);
		paintRivals(report, sample);
		document.getElementById('report-statement').textContent = '';
		const layers = paintFacts(report);
		paintAlarm(report, paid || alertsOpen(report.id));
		paintMentions(report);
		paintCredential(payload);
		paintCall(report, sample);
		// StatusCard glass fold heads on unpaid/preview (#4430 / #4422).
		if (window.QAReviewStatusCard) {
			QAReviewStatusCard.sync({
				unpaid: !paid && !sample,
				report: report,
				folds: folds,
				setFold: setFold,
			});
		}
		if (window.QAReviewCollapsedReport) {
			QAReviewCollapsedReport.sync({
				unpaid: !paid && !sample,
				folds: folds,
				paintFoldAll: paintFoldAll,
			});
		}
		if (stickyUnlock) {
			stickyUnlock.sync({
				unpaid: !paid && !sample && !payload.free,
				sample: sample,
			});
		}
		const names = ['All'].concat(layers.map((pair) => pair[0]));
		document.getElementById('layer-filters').innerHTML = names
			.map(
				(name) =>
					'<button type="button" data-layer="' +
					esc(name) +
					'"' +
					(name === layer ? ' class="on"' : '') +
					'>' +
					esc(name === 'All' ? rc.t('allAreas') : layerName(name)) +
					'</button>'
			)
			.join('');
		document.getElementById('layer-filters').onclick = (event) => {
			const button = event.target.closest('button');
			if (!button) return;
			const next = button.getAttribute('data-layer');
			if (window.ProductEvents && next !== layer) ProductEvents.categoryTabSwitched('case_layer', next);
			layer = next;
			render(current);
		};
		const picked = new Set(payload.frameworks || selectedFrameworks());
		const shown = (report.cases || []).filter(
			(item) => (layer === 'All' || item.layer === layer) && item.fw.some((fw) => picked.has(fw))
		);
		const urgent = ['P1', 'P2'].map((level) => shown.filter((item) => item.priority === level).length);
		const ranked = shown.some((item) => item.priority)
			? ' ' + rc.t('caseRanked', { p1: urgent[0], p2: urgent[1], host: report.host || rc.t('theSite') })
			: '';
		document.getElementById('case-note').textContent =
			rc.t(paid ? 'caseNotePaid' : 'caseNote', { n: shown.length }) + ranked;
		const extras = [];
		(report.cases || []).forEach((item) => {
			(item.also || []).forEach((name) => {
				if (name && extras.indexOf(name) === -1) extras.push(name);
			});
		});
		const listed = new Set(TOOLS.concat(FRAMEWORKS));
		const specialist = document.getElementById('specialist-tools');
		const otherTools = extras.filter((name) => !listed.has(name));
		if (specialist) {
			specialist.hidden = otherTools.length === 0;
			specialist.textContent = otherTools.length ? rc.t('specialistTools', { list: otherTools.join(', ') }) : '';
		}
		paintTools(report, { softPreview: !!(payload.softPreview || report.softPreview) });
		// Cases are stored best-first, so an unpaid report shows the first one in full; a server preview marks the one it kept whole.
		const top = paid ? null : (report.cases || [])[0];
		const sampleCase = top && (!report.preview || top.sample) ? top : null;
		document.getElementById('cases').innerHTML =
			shown
				.map((item) => {
					const extra = (item.also || []).filter(Boolean);
					const tools = item.fw
						.filter((fw) => picked.has(fw))
						.map(fwName)
						.concat(extra.map(fwName))
						.join('');
					const prio = item.priority
						? '<span class="prio prio-' +
							esc(item.priority) +
							'" title="' +
							esc(rc.t('caseRisk', { risk: item.risk })) +
							'">' +
							esc(item.priority) +
							'</span>'
						: '';
					const firstPages = item.pages && item.pages.slice(0, 6).join(', ');
					const where =
						(item.pages || []).length > 1
							? '<p class="muted case-pages">' +
								esc(
									rc.t('casePages', {
										list:
											item.pages.length > 6
												? rc.t('casePagesMore', { list: firstPages, more: item.pages.length - 6 })
												: firstPages,
									})
								) +
								'</p>'
							: '';
					const verified =
						report.verifiedPass && report.verifiedPass.exitCode === 0 && report.verifiedPass.caseId === item.id;
					const verifiedBadge = verified
						? '<span class="case-verified" title="' +
							esc(rc.t('caseVerifiedHint')) +
							'">' +
							esc(rc.t('caseVerified')) +
							'</span>'
						: '';
					const head =
						'<div>' +
						prio +
						'<span class="id">' +
						esc(item.id) +
						'</span> ' +
						esc(layerName(item.layer)) +
						'<span class="tag">' +
						(item.verdict ? verdictBadge(item.verdict, item.severity) : esc(rc.t('caseProposed'))) +
						'</span>' +
						verifiedBadge +
						'</div>';
					const title = fc.line(item.msg && item.msg.title, item.title);
					const why = fc.line(item.msg && item.msg.why, item.why);
					if (item === sampleCase) {
						return (
							'<article class="case case-sample' +
							(verified ? ' is-verified' : '') +
							'">' +
							head +
							'<p class="case-sample-label">' +
							esc(rc.t('caseSample')) +
							'</p><strong>' +
							esc(title) +
							'</strong>' +
							sampleBody(report, item, why, payload.frameworks || selectedFrameworks()) +
							where +
							'<p class="muted fw-line">' +
							tools +
							'</p></article>'
						);
					}
					return (
						'<article class="case' +
						(verified ? ' is-verified' : '') +
						'">' +
						head +
						'<strong>' +
						fadeText(title, paid) +
						'</strong><p class="muted">' +
						fadeText(why, paid) +
						'</p>' +
						where +
						'<p class="muted fw-line">' +
						tools +
						'</p></article>'
					);
				})
				.join('') || '<p class="muted">' + esc(rc.t('casesNone')) + '</p>';
		paintWatch(report, paid);
		paintCsat(report, sample);
		const link = location.origin + location.pathname + '?report=' + encodeURIComponent(report.id);
		document.getElementById('share-link').textContent = payload.shared ? location.href : link;
		protectNames(dash);
		paintIndex();
		if (window.QAReviewShare) QAReviewShare.onRender(payload);
		if (window.QAReviewAgencyBrief) QAReviewAgencyBrief.onRender(payload);
	}

	// Post-report CSAT on the live dashboard for the signed-in asker (#3556).
	function paintCsat(report, sample) {
		const box = document.getElementById('report-csat');
		if (!box) return;
		if (sample || !report || !report.id) {
			box.hidden = true;
			box.innerHTML = '';
			return;
		}
		const key = 'qa-review-csat:' + report.id;
		try {
			if (sessionStorage.getItem(key) === '1') {
				box.hidden = false;
				box.innerHTML = '<h2 id="report-csat-title">' + esc(rc.t('csatThanks')) + '</h2>';
				return;
			}
		} catch (error) {
			/* paint the form */
		}
		const pick = (name, values) =>
			values
				.map(
					(n) =>
						'<label><input type="radio" name="' + name + '" value="' + n + '" required><span>' + n + '</span></label>'
				)
				.join('');
		box.hidden = false;
		box.innerHTML =
			'<h2 id="report-csat-title">' +
			esc(rc.t('csatTitle')) +
			'</h2>' +
			'<p class="csat-lead">' +
			esc(rc.t('csatLead')) +
			'</p>' +
			'<form id="report-csat-form">' +
			'<fieldset><legend>' +
			esc(rc.t('csatStars')) +
			'</legend><div class="csat-picks">' +
			pick('rating', [1, 2, 3, 4, 5]) +
			'</div></fieldset>' +
			'<fieldset><legend>' +
			esc(rc.t('csatNps')) +
			'</legend><div class="csat-picks">' +
			pick('nps', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) +
			'</div></fieldset>' +
			'<label for="report-csat-comment">' +
			esc(rc.t('csatComment')) +
			'</label>' +
			'<textarea id="report-csat-comment" name="comment" maxlength="2000"></textarea>' +
			'<label class="csat-quote"><input type="checkbox" name="quote" value="on">' +
			esc(rc.t('csatQuote')) +
			'</label>' +
			'<button type="submit" class="btn btn-primary">' +
			esc(rc.t('csatSubmit')) +
			'</button>' +
			'<p class="csat-msg" id="report-csat-msg" role="status"></p></form>';
		const form = document.getElementById('report-csat-form');
		const msg = document.getElementById('report-csat-msg');
		form.onsubmit = async (event) => {
			event.preventDefault();
			if (!window.ReviewAuth || !ReviewAuth.signedIn()) {
				msg.textContent = rc.t('csatSignIn');
				msg.classList.add('bad');
				if (window.ReviewAuth) ReviewAuth.focus();
				return;
			}
			const data = new FormData(form);
			const rating = Number(data.get('rating'));
			const nps = Number(data.get('nps'));
			if (!(rating >= 1 && rating <= 5) || !(nps >= 0 && nps <= 10)) {
				msg.textContent = rc.t('csatBad');
				msg.classList.add('bad');
				return;
			}
			msg.textContent = '';
			msg.classList.remove('bad');
			try {
				const res = await fetch(endpoint() + '/csat/session', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(
						Object.assign(
							{
								reportId: report.id,
								rating,
								nps,
								comment: String(data.get('comment') || '').trim(),
								quote: data.get('quote') === 'on',
								lang: document.documentElement.lang,
							},
							ReviewAuth.proof()
						)
					),
				});
				const body = await res.json().catch(() => ({}));
				if (!res.ok) throw new Error(body.error || rc.t('csatError'));
				try {
					sessionStorage.setItem(key, '1');
				} catch (storageError) {
					/* thanks still shows */
				}
				const low = !!body.low;
				box.innerHTML =
					'<h2 id="report-csat-title">' +
					esc(rc.t('csatThanks')) +
					'</h2>' +
					(low
						? '<p class="csat-lead">' +
							esc(rc.t('csatThanksLow')) +
							'</p><div class="csat-actions">' +
							(body.bookUrl
								? '<a class="btn btn-primary" href="' + esc(body.bookUrl) + '">' + esc(rc.t('csatBook')) + '</a>'
								: '') +
							(body.rerunUrl
								? '<a class="btn btn-ghost" href="' + esc(body.rerunUrl) + '">' + esc(rc.t('csatRerun')) + '</a>'
								: '') +
							'</div>'
						: '');
			} catch (error) {
				msg.textContent = error.message || rc.t('csatError');
				msg.classList.add('bad');
			}
		};
	}

	function watchLaneFromUrl() {
		const hash = location.hash || '';
		if (hash === '#watch') return 'all';
		const fromHash = hash.match(/^#watch=([a-z]+)$/);
		if (fromHash) return fromHash[1];
		const q = new URLSearchParams(location.search).get('watch');
		return q && /^[a-z]+$/.test(q) ? q : 'all';
	}

	function syncWatchLaneFilter(box) {
		const filters = box.querySelector('.watch-lane-filters');
		if (!filters) return;
		const lane = watchLaneFromUrl();
		const safe = lane === 'all' || filters.querySelector('[data-watch-lane="' + lane + '"]') ? lane : 'all';
		box.querySelectorAll('.watch-case:not(.watch-pin)').forEach((card) => {
			card.hidden = safe !== 'all' && card.dataset.kind !== safe;
		});
		filters.querySelectorAll('[data-watch-lane]').forEach((btn) => {
			const on = btn.getAttribute('data-watch-lane') === safe;
			btn.classList.toggle('on', on);
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		});
	}

	function wireWatchLaneFilter(box) {
		const filters = box.querySelector('.watch-lane-filters');
		if (!filters) return;
		syncWatchLaneFilter(box);
		if (filters.dataset.wired) return;
		filters.dataset.wired = '1';
		filters.onclick = (event) => {
			const btn = event.target.closest('[data-watch-lane]');
			if (!btn) return;
			const pick = btn.getAttribute('data-watch-lane');
			const nextHash = pick === 'all' ? '#watch' : '#watch=' + pick;
			if (location.hash !== nextHash) history.replaceState(null, '', location.pathname + location.search + nextHash);
			syncWatchLaneFilter(box);
		};
		if (!window.__qaWatchLaneHash) {
			window.__qaWatchLaneHash = true;
			window.addEventListener('hashchange', () => {
				const host = document.getElementById('watch-cases');
				if (host && !host.hidden) syncWatchLaneFilter(host);
			});
		}
	}

	// The Cases card's watch subsection (#3391): retests for the newer checks, fix regressions and their scripts.
	function paintWatch(report, paid) {
		const box = document.getElementById('watch-cases');
		if (!box) return;
		const markup = window.QAReviewWatch
			? QAReviewWatch.html(report, {
					lang: document.documentElement.lang,
					paid,
					fade: (text) => fadeText(text, paid),
					line: (msg, fallback) => fc.line(msg, fallback),
				})
			: '';
		box.innerHTML = markup;
		box.hidden = !markup;
		wireWatchLaneFilter(box);
		const button = document.getElementById('watch-download');
		if (!button) return;
		button.onclick = () => {
			const files = QAReviewWatch.files(report, {
				lang: document.documentElement.lang,
				scripts: window.QAReviewScripts,
			});
			if (!files.length || !window.QAReviewScripts) return;
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_watch_scripts', 'URL Review', String(files.length));
			download(
				'qa-lab-watch-' + (report.id || 'report') + '.zip',
				QAReviewScripts.zip(files, 'qa-lab-watch-' + (report.id || 'report')),
				'application/zip'
			);
		};
	}

	function reviewBody(compare, url, runId, turnstileToken) {
		return JSON.stringify(
			Object.assign(
				ReviewAuth.proof(),
				{
					termsAccepted: true,
					termsVersion: TERMS_VERSION,
					name: document.getElementById('name').value,
					email: document.getElementById('email').value,
					reasonCode: compare ? 'compare' : reasonCode(),
					reason: reasonBox.value,
					clientName: document.getElementById('client-name').value,
					clientEmail: document.getElementById('client-email').value,
					clientUrl: document.getElementById('client-url').value,
					redesignUrl: (document.getElementById('redesign-url') || { value: '' }).value,
					releaseLabel: (document.getElementById('release-label') || { value: '' }).value,
					url,
					compareWith: compare ? compare.id : '',
					frameworks: compare ? compare.frameworks : selectedFrameworks(),
					tools: compare ? compare.tools : selectedTools(),
					pages: compare ? compare.pages : selectedPages(),
					depth: compare ? compare.depth : selectedDepth(),
					pageLang: selectedPageLang(),
					section: document.getElementById('stay-section').checked === true,
					deviceId: deviceId(),
					runId: runId,
					openedAt: openedAt,
					company: (document.getElementById('hp-note') || { value: '' }).value,
					lang: document.documentElement.lang || 'en',
					coupon: window.ReviewDeal ? ReviewDeal.code() : '',
					followUp: document.getElementById('follow-up').checked === true,
					unlisted: document.getElementById('no-publish').checked === true,
					landing: window.QaConsent && QaConsent.landing ? QaConsent.landing() : null,
					testKey: testKey(),
					turnstileToken: turnstileToken || '',
				},
				stagingIntakeBody(),
				{
					targeted:
						stagingIntakeBody().staging === true
							? false
							: (document.getElementById('cyber-sources') || { checked: true }).checked !== false,
				}
			)
		);
	}

	async function reviewPayload(compare, url, runId, opts) {
		const options = opts || {};
		let token = '';
		try {
			token = await mintTurnstileToken({ action: 'review', visible: !!options.visibleTurnstile });
		} catch (error) {
			token = '';
		}
		return reviewBody(compare, url, runId, token);
	}

	function reviewTurnstileError(errBody) {
		const error = new Error(rc.field(errBody.error) || rc.word('fieldError', 'reviewFailed'));
		error.fields =
			errBody.fields && errBody.fields.map((item) => Object.assign({}, item, { message: rc.field(item.message) }));
		error.paymentRequired = !!errBody.paymentRequired;
		error.body = errBody;
		return error;
	}

	async function requestReview(bodyForOpts) {
		let options = {};
		let res = await fetch(runEndpoint() + '/review', {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: await bodyForOpts(options),
		});
		if (!res.ok) {
			const errBody = await res.json().catch(() => ({}));
			if (errBody.code === 'review-turnstile' && !options.visibleTurnstile) {
				options = { visibleTurnstile: true };
				res = await fetch(runEndpoint() + '/review', {
					method: 'POST',
					credentials: 'include',
					headers: { 'content-type': 'application/json' },
					body: await bodyForOpts(options),
				});
				if (!res.ok) {
					const retryBody = await res.json().catch(() => ({}));
					throw reviewTurnstileError(retryBody);
				}
			} else {
				throw reviewTurnstileError(errBody);
			}
		}
		return res;
	}

	async function readStream(res, host) {
		const type = res.headers.get('content-type') || '';
		if (type.indexOf('application/json') !== -1 || !res.ok) {
			const body = await res.json();
			const error = new Error(rc.field(body.error) || rc.word('fieldError', 'reviewFailed'));
			error.fields =
				body.fields && body.fields.map((item) => Object.assign({}, item, { message: rc.field(item.message) }));
			error.paymentRequired = !!body.paymentRequired;
			error.body = body;
			throw error;
		}
		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		let buf = '';
		let donePayload = null;
		while (true) {
			const chunk = await reader.read();
			if (chunk.done) break;
			buf += decoder.decode(chunk.value, { stream: true });
			const parts = buf.split('\n');
			buf = parts.pop();
			parts.forEach((part) => {
				if (!part.trim()) return;
				const msg = JSON.parse(part);
				if (msg.type === 'log') appendLog(msg.text, host);
				if (msg.type === 'error')
					throw Object.assign(new Error(rc.field(msg.error) || rc.word('fieldError', 'reviewFailed')), { body: msg });
				if (msg.type === 'done') donePayload = msg;
			});
		}
		return donePayload;
	}

	// Soft gate (#3478 / #43A+#45A): single-URL Review soft-runs for everyone (bypass intake HTML5 checks);
	// compare stays gated and uses the normal submit path; full crawl waits on Unlock.
	reviewBtn.addEventListener('click', (event) => {
		if (activeRun) return;
		if (!compareTarget) {
			event.preventDefault();
			reviewForm.dispatchEvent(new Event('submit', { cancelable: true }));
		}
	});

	reviewForm.addEventListener('submit', async (event) => {
		event.preventDefault();
		if (activeRun) return;
		if (!compareTarget && window.QAReviewBatch && QAReviewBatch.mode() === 'many') {
			await startBulkBatch();
			return;
		}
		if (!compareTarget) {
			const value = urlInput.value
				.trim()
				.replace(/^https?:\/\//i, '')
				.replace(/^\/+/, '');
			if (!value || /\s/.test(value)) {
				setStatus(
					window.QAReviewReportCopy
						? QAReviewReportCopy.word('fieldError', 'urlNeeded')
						: 'Enter a public page after https://.',
					true
				);
				urlInput.focus();
				return;
			}
			if (stageUrl && stageUrl.value !== value) stageUrl.value = value;
			await runSoftPreview(value);
			return;
		}
		if (!signedIn()) {
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_sign_in_needed', 'URL Review', 'compare');
			setStatus(rc.t('signInToRun'), true);
			if (window.ReviewAuth) ReviewAuth.focus();
			return;
		}
		if (!termsOk) {
			askTerms(
				() => reviewForm.dispatchEvent(new Event('submit', { cancelable: true })),
				[compareTarget.url].concat(compareTarget.queue || [])
			);
			return;
		}
		const compare = compareTarget;
		compareTarget = null;
		if (!compare) {
			try {
				sessionStorage.removeItem(COMPARE_KEY);
			} catch (error) {
				/* nothing was kept */
			}
		}
		const errors = compare ? clientErrors().filter((item) => item.field === 'name') : clientErrors();
		markFields(errors);
		if (errors.length) {
			if (compare) compareTarget = compare;
			if (!compare || !reopenCompare(compare, rc.t('compareName'))) setStatus(errors[0].message, true);
			return;
		}
		let confirmed = !!(compare && compare.confirmed);
		if (!compare) {
			if (pricing) return;
			const answer = await confirmRun();
			if (answer === false) {
				setStatus('Nothing was started or charged.', false);
				return;
			}
			confirmed = answer === true;
			if (activeRun) return;
		}
		if (compare && (compare.queue || []).length) {
			await runComparePool(compare, confirmed);
			return;
		}
		const runId = hexId();
		activeRun = runId;
		if (compare) showComparing(compare);
		reviewBtn.disabled = true;
		stopBtn.disabled = true;
		const runLog = document.getElementById('run-log');
		runLog.innerHTML = '';
		runLog.classList.add('is-live');
		if (window.ReviewProgress)
			ReviewProgress.start({
				host: compare ? compare.url : urlInput.value,
				pages: compare ? compare.pages : selectedPages(),
			});
		setStatus('Checking the email domain, then analyzing the public page…', false);
		appendLog('Checking the fields, the email domain, and that this is a browser.');
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_start', 'URL Review', reasonCode());
		// The run record reads country, region, and city from here; only reviewUrl gets those headers.
		fetch(endpoint() + '/place', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ runId: runId }),
		}).catch(() => {});
		try {
			const res = await requestReview((opts) =>
				reviewPayload(compare, compare ? compare.url : urlInput.value, runId, opts)
			);
			stopBtn.disabled = false;
			document.getElementById('compare-stop').disabled = false;
			const payload = await readStream(res);
			if (!payload || !payload.report) throw new Error(rc.word('fieldError', 'noReport'));
			layer = 'All';
			payload.reasonCode = compare ? 'compare' : reasonCode();
			if (compare) {
				try {
					sessionStorage.removeItem(COMPARE_KEY);
				} catch (storageError) {
					/* nothing was kept */
				}
			}
			if (window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_done', 'URL Review', payload.report && payload.report.host);
			if (!compare) {
				try {
					sessionStorage.removeItem(RUN_PAID_KEY);
				} catch (storageError) {
					/* nothing was kept */
				}
			}
			render(payload);
			loadStanding();
			const stopped = payload.report.status === 'stopped';
			if (window.ReviewProgress) ReviewProgress.finish(stopped ? 'stopped' : 'ready');
			if (payload.campaignOnce && window.SiteAnalytics)
				SiteAnalytics.trackEvent('blow_push_free_claim', 'URL Review', payload.report.id || 'claim');
			setStatus(
				stopped
					? 'Stopped. The report uses the pages analyzed before the stop.'
					: payload.campaignOnce
						? 'Your free report is open — view now; print, export or share once. Reopening later stays frosted until paid.'
						: 'Report ready. Cases are proposed, not run.',
				false
			);
			dash.scrollTop = 0;
			// The last competitor of a comparison paid for partway: it opens with the ones that finished before.
			if (compare && (compare.done || []).length) {
				const ran = Object.assign({}, compare, { done: compare.done.concat(stopped ? [] : [payload.report.id]) });
				setStatus(compareDone(ran, ''), false);
				openCompared(ran);
			}
		} catch (error) {
			const rivalField = compare && (error.fields || []).find((item) => item.field === 'url');
			if (error.fields) markFields(compare ? error.fields.filter((item) => item.field !== 'url') : error.fields);
			if (window.ReviewProgress) {
				if (error.paymentRequired || (error.body && error.body.signIn) || error.fields) ReviewProgress.reset();
				else ReviewProgress.fail();
			}
			if (error.body && error.body.signIn) {
				if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_sign_in_needed', 'URL Review', 'server');
				ReviewAuth.expire(error.message);
				ReviewAuth.focus();
				setStatus(error.message, true);
			} else if (error.paymentRequired && error.body && error.body.purpose === 'new-run') {
				// A total already confirmed in the popup goes on to payment; one paid checkout covers every competitor it showed.
				const due = compare
					? Object.assign({}, error.body, { compareWith: compare.id, competitors: confirmed ? compare.total || 1 : 1 })
					: error.body;
				if (confirmed) location.href = payQuery('new-run', due);
				else openRunPay(due);
				setStatus(compare ? cc.t('runPay') : 'Another review waits on payment.', true);
			} else if (error.paymentRequired) {
				openPay(error.body || {});
				setStatus('Opening this report again waits on payment.', true);
			} else if (!compare && error.body && error.body.code === 'inconclusive') {
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent('qa_review_inconclusive', 'URL Review', error.body.error || '');
				setStatus(rc.t('inconStatus', { hours: promiseHours(error.body) }), true);
				showInconclusive(error.body);
			} else {
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent(
						'qa_review_blocked',
						'URL Review',
						(error.body && error.body.error) || error.message || ''
					);
				const reason = (rivalField && rivalField.message) || error.message || rc.word('fieldError', 'reviewFailed');
				if (compare && (compare.done || []).length) {
					const ran = Object.assign({}, compare, { failed: (compare.failed || []).concat(compare.url) });
					setStatus(compareDone(ran, ''), true);
					openCompared(ran, { [compare.url]: reason.replace(/([^.!?])\s*$/, '$1.') });
				} else if (
					compare &&
					reopenCompare(
						compare,
						cc.t('runOneFailed', { url: compare.url, reason: reason.replace(/([^.!?])\s*$/, '$1.') })
					)
				) {
					setStatus(cc.t('runReopenedOne', { url: compare.url }), true);
				} else {
					setStatus(reason, true);
				}
			}
		} finally {
			runLog.classList.remove('is-live');
			activeRun = '';
			if (compare) hideComparing();
			reviewBtn.disabled = false;
			stopBtn.disabled = true;
		}
	});

	stopBtn.addEventListener('click', async () => {
		if (!activeRun) return;
		stopBtn.disabled = true;
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_stop', 'URL Review', 'stop');
		appendLog('Stop requested.');
		if (batchPool) {
			await stopBulkBatch();
			return;
		}
		setStatus('Stopping the review…', false);
		if (comparePool) comparePool.stopping = true;
		const runIds = comparePool
			? comparePool.rows.filter((row) => row.state === 'running').map((row) => row.runId)
			: [activeRun];
		try {
			const answers = await Promise.all(
				runIds.map((runId) =>
					fetch(endpoint() + '/stop', {
						method: 'POST',
						credentials: 'include',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(Object.assign(ReviewAuth.proof(), { runId })),
					})
				)
			);
			const res = answers.find((answer) => !answer.ok);
			if (res) {
				const body = await res.json().catch(() => ({}));
				setStatus(body.error || 'The stop was refused.', true);
				stopBtn.disabled = false;
				document.getElementById('compare-stop').disabled = false;
			}
		} catch (error) {
			setStatus('Stop was requested. Waiting for the pages already open.', true);
		}
	});

	// Server quotes for the full report, by query; a failed quote is kept as null so a re-render does not ask again.
	const fullQuotes = {};

	function hasFixList(id) {
		return addonPaid('fixlist', id) || savedPaid(FIXLIST_KEY, id);
	}

	function fullQuoteKey() {
		return current && current.report ? payQuery('report').split('?')[1] : '';
	}

	// The full report's price: the server quote once it is in; before that, the list price less a bought fix list.
	function reportUsd(payload) {
		const src = payload || current || {};
		const id = src.report ? src.report.id : src.id;
		const quote = src === current ? fullQuotes[fullQuoteKey()] : null;
		if (quote) return quote.usd;
		if (selectedBundleId && FULL_STACK[selectedBundleId]) {
			const credit = id && ((src.addons || []).indexOf('fixlist') !== -1 || hasFixList(id)) ? FIXLIST_USD : 0;
			return FULL_STACK[selectedBundleId].usd - credit;
		}
		const list = src.frameworks && src.frameworks.length ? src.frameworks : selectedFrameworks();
		const credit = id && ((src.addons || []).indexOf('fixlist') !== -1 || hasFixList(id)) ? FIXLIST_USD : 0;
		return reviewUsd(list, src === current ? selectedTools() : []) - credit;
	}

	async function loadFullQuote() {
		const key = fullQuoteKey();
		if (!key) return null;
		if (key in fullQuotes) return fullQuotes[key];
		fullQuotes[key] = null;
		try {
			const res = await fetch(endpoint() + '/checkout/quote?' + key + '&deviceId=' + encodeURIComponent(deviceId()));
			const body = await res.json();
			if (res.ok && body.usd > 0) fullQuotes[key] = body;
		} catch (error) {
			/* the list price stays on the page */
		}
		return fullQuotes[key];
	}

	// Soft unlock (#3478 / #48A): terms + OAuth, then today's POST /review on the same URL (new report id, #49A).
	function prepareUnlockIntake(rawUrl) {
		const value = String(rawUrl || '')
			.replace(/^https?:\/\//i, '')
			.replace(/^\/+/, '');
		if (value) {
			urlInput.value = value;
			urlInput.dispatchEvent(new Event('input', { bubbles: true }));
			if (stageUrl) stageUrl.value = value;
		}
		const who = window.ReviewAuth && ReviewAuth.signedIn() ? ReviewAuth.who() : { name: '', email: '' };
		const name = document.getElementById('name');
		if (name && !name.value.trim()) name.value = who.name || who.email || '';
		const email = document.getElementById('email');
		if (email && !email.value.trim()) email.value = who.email || '';
		if (!reasonCode()) setReasonCode('teaching');
		if (!selectedFrameworks().length) {
			const playwright = reviewForm.querySelector('input[name="fw"][value="Playwright"]');
			if (playwright) playwright.checked = true;
		}
		paintSteps();
	}

	function beginSoftUnlock(rawUrl) {
		softUnlockUrl = String(rawUrl || '')
			.replace(/^https?:\/\//i, '')
			.replace(/^\/+/, '');
		if (!softUnlockUrl) {
			setStatus('Paste a public URL before unlocking.', true);
			return;
		}
		// Buy-click (#4650): pay Starter $29 before terms/OAuth, then resume crawl.
		selectedBundleId = 'starter';
		prepareUnlockIntake(softUnlockUrl);
		const starter = FULL_STACK.starter;
		reviewForm.querySelectorAll('input[name="fw"]').forEach((el) => {
			el.checked = starter.frameworks.indexOf(el.value) !== -1;
		});
		reviewForm.querySelectorAll('input[name="tool"]').forEach((el) => {
			el.checked = starter.tools.indexOf(el.value) !== -1;
		});
		const meta = buyClickParams();
		const reportId = (current && current.report && current.report.id) || '';
		try {
			sessionStorage.setItem(
				SOFT_UNLOCK_KEY,
				JSON.stringify({
					url: softUnlockUrl,
					reportId,
					arm: meta.arm || 'pay-first',
					agency: meta.agency || '',
					agencyName: meta.agencyName || '',
					at: Date.now(),
				})
			);
			sessionStorage.setItem(
				RUN_PAID_KEY,
				JSON.stringify({
					frameworks: starter.frameworks.slice(),
					tools: starter.tools.slice(),
					pages: selectedPages(),
					depth: selectedDepth(),
					paid: false,
					softUnlock: true,
					bundle: 'starter',
				})
			);
		} catch (error) {
			/* pay page still works; resume may need a second click */
		}
		trackBuy('buy_click', reportId || softUnlockUrl);
		const extra = {
			frameworks: starter.frameworks.slice(),
			tools: starter.tools.slice(),
			pages: selectedPages(),
			depth: selectedDepth(),
			bundle: 'starter',
		};
		const href = payQuery('new-run', extra);
		const join = href.indexOf('?') === -1 ? '?' : '&';
		location.href =
			href +
			join +
			'softUnlock=1' +
			(reportId ? '&reportId=' + encodeURIComponent(reportId) : '') +
			(meta.arm ? '&arm=' + encodeURIComponent(meta.arm) : '&arm=pay-first') +
			(meta.agency ? '&agency=' + encodeURIComponent(meta.agency) : '') +
			'&url=' +
			encodeURIComponent(softUnlockUrl);
	}

	function continueSoftUnlock() {
		if (!softUnlockUrl) return;
		if (!termsOk) {
			askTerms(() => continueSoftUnlock(), softUnlockUrl);
			return;
		}
		if (!signedIn()) {
			setStatus('Sign in to finish unlocking your paid full audit.', true);
			if (window.ReviewAuth) ReviewAuth.focus();
			document.getElementById('intake').scrollIntoView({ block: 'start', behavior: 'smooth' });
			return;
		}
		const target = softUnlockUrl;
		softUnlockUrl = '';
		try {
			sessionStorage.removeItem(SOFT_UNLOCK_KEY);
		} catch (error) {
			/* ignore */
		}
		trackBuy('soft_unlock_ok', target);
		runFullCrawl(target);
	}

	function resumeSoftUnlockAfterPay() {
		let pending = null;
		try {
			pending = JSON.parse(sessionStorage.getItem(SOFT_UNLOCK_KEY) || 'null');
		} catch (error) {
			pending = null;
		}
		if (!pending || !pending.url) return false;
		const ask = {
			frameworks: FULL_STACK.starter.frameworks.slice(),
			tools: FULL_STACK.starter.tools.slice(),
			pages: selectedPages(),
			depth: selectedDepth(),
		};
		if (!paidAhead(ask)) return false;
		selectedBundleId = 'starter';
		softUnlockUrl = String(pending.url || '')
			.replace(/^https?:\/\//i, '')
			.replace(/^\/+/, '');
		if (!softUnlockUrl) return false;
		trackBuy('soft_unlock_resume', softUnlockUrl);
		setStatus('Payment received. Accept the terms and sign in to start the full crawl.', false);
		continueSoftUnlock();
		return true;
	}

	async function runFullCrawl(rawUrl) {
		if (activeRun) return;
		prepareUnlockIntake(rawUrl);
		const errors = clientErrors();
		markFields(errors);
		if (errors.length) {
			softUnlockUrl = rawUrl;
			closeDashboard();
			setStatus(errors[0].message, true);
			goToStep(errors[0].field === 'frameworks' ? 'cases' : errors[0].field === 'url' ? 'page' : 'you');
			return;
		}
		if (pricing) return;
		const answer = await confirmRun();
		if (answer === false) {
			setStatus('Nothing was started or charged.', false);
			return;
		}
		const confirmed = answer === true;
		if (activeRun) return;
		const runId = hexId();
		activeRun = runId;
		reviewBtn.disabled = true;
		stopBtn.disabled = true;
		const runLog = document.getElementById('run-log');
		runLog.innerHTML = '';
		runLog.classList.add('is-live');
		if (window.ReviewProgress) ReviewProgress.start({ host: rawUrl, pages: selectedPages() });
		setStatus('Unlocking: starting the full site audit…', false);
		appendLog('Full crawl queued after soft unlock.');
		if (window.SiteAnalytics) {
			SiteAnalytics.trackEvent('full_crawl_queued', 'URL Review', rawUrl);
			SiteAnalytics.trackEvent('qa_review_start', 'URL Review', reasonCode());
		}
		fetch(endpoint() + '/place', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ runId: runId }),
		}).catch(() => {});
		try {
			const res = await requestReview((opts) => reviewPayload(null, rawUrl, runId, opts));
			stopBtn.disabled = false;
			const payload = await readStream(res);
			if (!payload || !payload.report) throw new Error(rc.word('fieldError', 'noReport'));
			layer = 'All';
			payload.reasonCode = reasonCode();
			if (window.SiteAnalytics)
				SiteAnalytics.trackEvent('qa_review_done', 'URL Review', payload.report && payload.report.host);
			try {
				sessionStorage.removeItem(RUN_PAID_KEY);
			} catch (storageError) {
				/* nothing was kept */
			}
			render(payload);
			if (payload.report.id) {
				try {
					const next = location.pathname + '?report=' + encodeURIComponent(payload.report.id);
					if (location.pathname + location.search !== next) history.replaceState(null, '', next);
				} catch (error) {
					/* share still works from the Share control */
				}
			}
			loadStanding();
			const stopped = payload.report.status === 'stopped';
			if (window.ReviewProgress) ReviewProgress.finish(stopped ? 'stopped' : 'ready');
			if (payload.campaignOnce && window.SiteAnalytics)
				SiteAnalytics.trackEvent('blow_push_free_claim', 'URL Review', payload.report.id || 'claim');
			setStatus(
				stopped
					? 'Stopped. The report uses the pages analyzed before the stop.'
					: payload.campaignOnce
						? 'Your free report is open — view now; print, export or share once. Reopening later stays frosted until paid.'
						: 'Full audit ready. Cases are proposed, not run.',
				false
			);
			dash.scrollTop = 0;
		} catch (error) {
			if (error.fields) markFields(error.fields);
			if (window.ReviewProgress) {
				if (error.paymentRequired || (error.body && error.body.signIn) || error.fields) ReviewProgress.reset();
				else ReviewProgress.fail();
			}
			if (error.body && error.body.signIn) {
				softUnlockUrl = rawUrl;
				if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_sign_in_needed', 'URL Review', 'unlock');
				ReviewAuth.expire(error.message);
				ReviewAuth.focus();
				setStatus(error.message, true);
			} else if (error.paymentRequired && error.body && error.body.purpose === 'new-run') {
				if (confirmed) location.href = payQuery('new-run', error.body);
				else {
					openRunPay(error.body);
					setStatus('Another review waits on payment.', true);
				}
			} else if (error.paymentRequired) {
				openPay(error.body || {});
				setStatus('Opening this report again waits on payment.', true);
			} else if (error.body && error.body.code === 'inconclusive') {
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent('qa_review_inconclusive', 'URL Review', error.body.error || '');
				setStatus(rc.t('inconStatus', { hours: promiseHours(error.body) }), true);
				showInconclusive(error.body);
			} else {
				if (window.SiteAnalytics)
					SiteAnalytics.trackEvent(
						'qa_review_blocked',
						'URL Review',
						(error.body && error.body.error) || error.message || ''
					);
				setStatus(error.message || rc.word('fieldError', 'reviewFailed'), true);
			}
		} finally {
			activeRun = '';
			reviewBtn.disabled = false;
			stopBtn.disabled = true;
			runLog.classList.remove('is-live');
			paintSteps();
			paintSoftRunLabels();
		}
	}

	function reportTreatedAsLocal(report) {
		return ((report && report.insights && report.insights.findings) || []).some(
			(row) => row && String(row.key || '').indexOf('local-') === 0
		);
	}

	// #5231: first-view grant is only on the run's done stream. Re-open from Your Reviews stays frosted.
	async function claimFreeIfReady() {
		return false;
	}

	// Soft-gate unlock (#3478 / #29B), or the two paid ways to read an unpaid stored report.
	function paintOffer(host, show) {
		if (!host) return;
		const report = current && current.report;
		host.hidden = !show || !report;
		if (host.hidden) {
			host.textContent = '';
			return;
		}
		if (!rc.english) {
			host.setAttribute('lang', rc.lang);
			host.setAttribute('translate', 'no');
		}
		if ((current.softPreview || report.softPreview) && host.id === 'unlock-offer') {
			const brandName = (current.branding && current.branding.companyName) || buyClickParams().agencyName || '';
			const forLine = brandName ? 'Prepared for ' + esc(brandName) + '. ' : '';
			const signedIn = !!(window.ReviewAuth && ReviewAuth.signedIn && ReviewAuth.signedIn());
			host.innerHTML =
				'<div class="offer-row">' +
				'<button type="button" class="offer offer-full" data-offer="soft-unlock" id="soft-unlock-btn">' +
				'<b>Unlock full report · $29</b>' +
				'<span>' +
				forLine +
				'Full crawl + every fix + white-label report you can send a client. Agencies bill this at $300–$800. Bill at $400, cost $29.</span></button></div>' +
				(signedIn
					? '<p class="offer-secondary"><a href="#intake" data-offer="team-upsell">White-label for all clients → Team</a></p>'
					: '<p class="offer-secondary"><button type="button" class="linkish" data-offer="free-sign-in" id="free-sign-in-btn">' +
						esc(rc.t('offerFreeSignIn')) +
						'</button> — ' +
						esc(rc.t('offerFreeSignInBody')) +
						'</p>');
			const unlock = host.querySelector('[data-offer="soft-unlock"]');
			if (unlock)
				unlock.onclick = () => {
					const raw = (urlInput.value || report.requestedUrl || report.url || report.host || '')
						.replace(/^https?:\/\//i, '')
						.replace(/^\/+/, '');
					trackBuy('soft_unlock_start', report.host || raw);
					beginSoftUnlock(raw || report.host || '');
				};
			const freeGo = host.querySelector('[data-offer="free-sign-in"]');
			if (freeGo)
				freeGo.onclick = () => {
					setStatus(rc.t('offerFreeSignInStatus'), false);
					if (window.ReviewAuth) ReviewAuth.focus();
				};
			return;
		}
		if (current.campaignFree && host.id === 'unlock-offer') {
			host.innerHTML =
				'<div class="offer-row">' +
				'<button type="button" class="offer offer-full" data-offer="free-sign-in" id="free-sign-in-btn">' +
				'<b>' +
				esc(rc.t('offerFreeSignIn')) +
				'</b><span>' +
				esc(rc.t('offerFreeSignInBody')) +
				'</span></button></div>';
			const go = host.querySelector('[data-offer="free-sign-in"]');
			if (go)
				go.onclick = () => {
					setStatus(rc.t('offerFreeSignInStatus'), false);
					if (window.ReviewAuth) ReviewAuth.focus();
				};
			return;
		}
		const fixed = hasFixList(report.id);
		if (fixed) {
			host.innerHTML =
				'<p class="offer-note">' +
				esc(rc.t('offerFixOpen')) +
				'</p><div class="offer-row"><a class="offer offer-full" data-offer="report" href="' +
				esc(payQuery('report')) +
				'"><b>' +
				esc(rc.t('offerFull', { usd: formatUsd(reportUsd(current)) })) +
				'</b><span>' +
				esc(rc.t('offerFullBody') + ' ' + rc.t('offerCredit')) +
				'</span></a></div>';
			return;
		}
		const isLocal = reportTreatedAsLocal(report);
		const packOpen = isLocal && localFixPackOpen(report.id);
		const fullLine = rc.t('offerFullLine') + (isLocal && !packOpen ? ' ' + rc.t('offerLocalFixPackIncluded') : '');
		let html =
			'<div class="offer-row"><a class="offer offer-full" data-offer="fixlist" href="' +
			esc(payPage() + '?purpose=fixlist&reportId=' + encodeURIComponent(report.id)) +
			'"><b>' +
			esc(rc.t('offerFix', { usd: FIXLIST_USD })) +
			'</b><span>' +
			esc(rc.t('offerFixBody')) +
			'</span></a></div><p class="offer-secondary"><a data-offer="report" href="' +
			esc(payQuery('report')) +
			'">' +
			esc(fullLine) +
			'</a></p>';
		if (isLocal && !packOpen) {
			html +=
				'<div class="offer-row"><a class="offer" data-offer="local-fixpack" href="' +
				esc(payPage() + '?purpose=local-fixpack&reportId=' + encodeURIComponent(report.id)) +
				'"><b>' +
				esc(rc.t('offerLocalFixPack', { usd: LOCAL_FIXPACK_USD })) +
				'</b><span>' +
				esc(rc.t('offerLocalFixPackBody')) +
				'</span></a></div>';
		}
		if (isLocal) {
			html +=
				'<p class="offer-secondary offer-local-compare"><a href="#compare" data-offer="compare">' +
				esc(rc.t('offerLocalCompareLead')) +
				'</a> ' +
				esc(rc.t('offerLocalCompareNote')) +
				'</p>';
		}
		host.innerHTML = html;
	}

	function openPay(body) {
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_pay_open', 'URL Review', 'report');
		if (window.ProductEvents)
			ProductEvents.paywallViewed('pay_sheet', (body && body.id) || (current && current.report && current.report.id));
		const list = (body && body.frameworks) || (current && current.frameworks) || selectedFrameworks();
		const tools = body && body.frameworks && body.frameworks.length ? body.tools || [] : selectedTools();
		const usd = (body && body.priceUsd) || reviewUsd(list, tools);
		const selections = list.length + tools.length;
		const credit = body && body.creditUsd > 0 ? ' The 5 USD fix list bought on this report is already taken off.' : '';
		document.getElementById('pay-title').textContent = rc.t('offerTitle');
		document.getElementById('pay-price').innerHTML = formatUsd(usd) + '<span>USD</span>';
		document.getElementById('pay-detail').textContent =
			'The full report is ' +
			formatUsd(usd) +
			' USD for ' +
			selections +
			(selections === 1 ? ' selection' : ' selections') +
			': 19 USD for the first framework or tool, and 5 USD for each one after it.' +
			credit +
			' It opens every case and layer, the signals, the exports, and the scripts, on the account that ran it. A paid copy keeps one line: this report was generated with QA-lab URL Review by Carlos Muñoz (https://carlosandmunoz.com).';
		document.getElementById('pay-btn').href = payQuery('report');
		showDeal('pay-deal', 'pay-price', body);
		paintOffer(document.getElementById('pay-options'), !!(current && current.report && !current.paid));
		payBox.hidden = false;
		const note = document.getElementById('pay-note');
		note.textContent = (body && body.error) || 'The full report of this review is ' + formatUsd(usd) + ' USD.';
		note.classList.remove('bad');
		if (body && (body.paymentRequired || body.quoted)) return;
		loadFullQuote().then((quote) => {
			if (quote && !payBox.hidden) openPay(Object.assign({}, quote, { priceUsd: quote.usd, quoted: true }));
		});
	}

	function openReportPay() {
		if (!current || !current.report) return;
		openPay({
			id: current.report.id,
			priceUsd: reportUsd(current),
			frameworks: current.frameworks || [],
			addons: current.addons || [],
		});
	}

	if (window.QAReviewUnlockGate) {
		unlockGate = QAReviewUnlockGate.mount({
			getCurrent: () => current,
			openReportPay,
			fileUses,
			blurredSpend: (kind, action) => {
				if (!current) return;
				if (kind === 'print' || kind === 'print-key') {
					setStatus(
						'That free print was used. This print sheet is the frosted preview — unlock to print the full report.',
						false
					);
					document.body.classList.add('capture-hold');
					action();
					return;
				}
				const wasPaid = !!current.paid;
				current.paid = false;
				try {
					setStatus(
						'That free export or share was used. This copy is the frosted preview — unlock for the full file.',
						false
					);
					action();
				} finally {
					current.paid = wasPaid;
				}
			},
		});
	}
	if (window.QAReviewStickyUnlock) {
		stickyUnlock = QAReviewStickyUnlock.mount({
			getCurrent: () => current,
			dashEl: dash,
			payEl: payBox,
			openSheet: (source) => unlockGate && unlockGate.openSheet(source),
			priceUsd: () => reportUsd(current),
			formatUsd,
			title: (price) => 'Unlock full lab report — ' + price + ' USD',
		});
	}

	document.addEventListener('click', (event) => {
		const offer = event.target.closest && event.target.closest('a[data-offer]');
		if (!offer || !current || !current.report) return;
		if (window.SiteAnalytics)
			SiteAnalytics.trackEvent('qa_review_offer', 'URL Review', offer.getAttribute('data-offer'));
		const which = offer.getAttribute('data-offer');
		if (which !== 'fixlist' && which !== 'local-fixpack') return;
		try {
			sessionStorage.setItem(
				which === 'fixlist' ? FIXLIST_KEY : LOCAL_FIXPACK_KEY,
				JSON.stringify({
					reportId: current.report.id,
					paid: false,
					report: current.report,
					frameworks: current.frameworks || [],
					addons: current.addons || [],
					reasonCode: current.reasonCode || '',
				})
			);
		} catch (error) {
			/* the review page reopens the report from the server after payment */
		}
	});

	function openRunPay(body) {
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_pay_open', 'URL Review', 'new-run');
		const list = body && body.frameworks && body.frameworks.length ? body.frameworks : selectedFrameworks();
		const pages = body && body.pages ? body.pages : selectedPages();
		const depth = body && body.depth ? body.depth : selectedDepth();
		const billing =
			body && (body.billing === 'scope' || body.billing === 'compare' || body.billing === 'pass')
				? body.billing
				: 'run';
		const tools = billing === 'scope' ? [] : (body && body.tools) || selectedTools();
		const usd = (body && body.priceUsd) || (billing === 'compare' ? COMPARE_USD : reviewUsd(list, tools));
		document.getElementById('run-pay-title').textContent = 'This review is ' + formatUsd(usd) + ' USD';
		document.getElementById('run-pay-price').innerHTML = formatUsd(usd) + '<span>USD</span>';
		document.getElementById('run-pay-detail').textContent =
			billing === 'pass'
				? "This run uses one of your pass runs. The amount is only for the options over your plan: 5 USD for each framework or tool past it, and the wider or deeper steps past the plan's."
				: billing === 'compare'
					? 'A comparison is ' +
						COMPARE_USD +
						' USD for each competitor, whatever the frameworks or the size of your review. The competitor gets the public, passive checks only.'
					: billing === 'scope'
						? pages +
							' pages and ' +
							depth +
							' links deep. The included first review is 20 pages and 2 links deep. This amount is for the wider review.'
						: pages +
							' pages, ' +
							depth +
							' links deep, and ' +
							(list.length + tools.length) +
							' selections. The first framework or tool is 19 USD and each one after it is 5 USD. The size of the review is added to that.';
		document.getElementById('go-pay').href = payQuery('new-run', body || {});
		showDeal('run-pay-deal', 'run-pay-price', body);
		runPay.hidden = false;
	}

	async function loadStanding() {
		try {
			const res = await fetch(endpoint() + '/standing', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, { deviceId: deviceId() })),
			});
			const body = await res.json();
			standing =
				res.ok && (body.billing === 'run' || body.billing === 'scope')
					? {
							billing: body.billing,
							free: body.free === true,
							percent: Number(body.percent) || 0,
							pass: body.pass && body.pass.plan ? body.pass : null,
							lastPlan: body.lastPlan || '',
							plans: Array.isArray(body.plans) ? body.plans : [],
							batchMax: Number(body.batchMax) || 6,
							agency: body.agency === true,
							includedPages: Number(body.includedPages) || 20,
							includedDepth: Number(body.includedDepth) || 2,
							lockAboveIncluded: body.lockAboveIncluded === true,
							lockAllScope: body.lockAllScope === true,
						}
					: null;
			if (res.ok && body.softLeft != null) softLeft = Number(body.softLeft);
			if (res.ok && body.softCap != null) softCap = Number(body.softCap);
			if (res.ok && window.QAReviewBatch && QAReviewBatch.setLimits) {
				QAReviewBatch.setLimits({
					batchMax: Number(body.batchMax) || 6,
					agency: body.agency === true,
				});
			}
		} catch (error) {
			standing = null;
		}
		paintUnpaidGates();
		paintTags();
		paintSoftRunLabels();
	}

	// Asked once on load and again when the sign-in changes, never on a click.
	function refreshStanding() {
		const key = window.ReviewAuth ? ReviewAuth.proof().session || '' : '';
		if (key === standingKey) return;
		standingKey = key;
		loadStanding();
	}

	function money(usd) {
		return '$' + formatUsd(Math.round(Number(usd) * 100) / 100);
	}

	// say: the copy key read out with the tag, as the visible "+$5" means nothing to a screen reader.
	function setTag(host, usd, say) {
		let tag = host ? host.querySelector(':scope > .price-tag') : null;
		if (!host) return null;
		if (!usd) {
			if (tag) tag.remove();
			return null;
		}
		if (!tag) {
			tag = document.createElement('span');
			tag.className = 'price-tag';
			if (!rc.english) {
				tag.setAttribute('lang', rc.lang);
				tag.setAttribute('translate', 'no');
			}
			host.appendChild(tag);
		}
		tag.innerHTML =
			'<span aria-hidden="true">+' +
			money(usd) +
			'</span><span class="price-say"> ' +
			esc(rc.t(say || 'priceSay', { usd: formatUsd(usd) })) +
			'</span>';
		return tag;
	}

	// The open pass with a run left, so the next run goes on it; null otherwise.
	function passOn() {
		return standing && !standing.free && standing.pass && standing.pass.runsLeft > 0 ? standing.pass : null;
	}

	// What a run asks for beyond a plan, as the server prices it: 5 USD for each framework or tool past the plan's
	// allowance (a plan with tools counts frameworks only), and the page and depth steps past the plan's.
	function passExtrasCents(plan, ask) {
		const counted = plan.tools ? ask.frameworks.length : ask.frameworks.length + ask.tools.length;
		return (
			Math.max(0, counted - plan.frameworks) * EXTRA_PRICE * 100 +
			Math.max(0, (PAGE_CENTS[ask.pages] || 0) - (PAGE_CENTS[plan.pages] || 0)) +
			Math.max(0, (DEPTH_CENTS[ask.depth] || 0) - (DEPTH_CENTS[plan.depth] || 0))
		);
	}

	// A ticked option shows what it adds. On a paid run the first ticked framework or tool, in page order, is 19 USD
	// and each one after it 5 USD, so the tags add up to the framework part; a first run pays only for a wider or
	// deeper read, so only those choices are tagged; on a pass only what is past the plan is tagged; a free account
	// and an unknown standing show none.
	function paintTags() {
		const paid = !!standing && !standing.free;
		const pass = passOn();
		const items = [...reviewForm.querySelectorAll('input[name="fw"]')].concat([
			...document.querySelectorAll('#tools input[name="tool"]'),
		]);
		let n = 0;
		items.forEach((box) => {
			const on = paid && box.checked && (pass ? !(pass.tools && box.name === 'tool') : standing.billing === 'run');
			if (on) n += 1;
			setTag(
				box.closest('label'),
				!on ? 0 : pass ? (n > pass.frameworks ? EXTRA_PRICE : 0) : n === 1 ? PRICE : EXTRA_PRICE
			);
		});
		['pages', 'depth'].forEach((name) => {
			const select = reviewForm.querySelector('select[name="' + name + '"]');
			if (!select) return;
			const steps = name === 'pages' ? PAGE_CENTS : DEPTH_CENTS;
			const included = pass ? steps[name === 'pages' ? pass.pages : pass.depth] || 0 : 0;
			setTag(
				select.closest('.scope-pick') || select.parentElement,
				paid ? Math.max(0, (steps[select.value] || 0) - included) / 100 : 0
			);
		});
		paintCompareTags();
	}

	function paintCompareTags() {
		const paid = !!standing && !standing.free && !passOn();
		compareInputs().forEach((input) => {
			const field = input.closest('.compare-field');
			const tag = setTag(field, paid && !field.hidden && input.value.trim() ? COMPARE_USD : 0, 'competitorSay');
			if (tag) {
				tag.id = input.id + '-price';
				input.setAttribute('aria-describedby', tag.id);
			} else {
				input.removeAttribute('aria-describedby');
			}
		});
	}

	reviewForm.addEventListener('change', (event) => {
		if (event.target && ['fw', 'pages', 'depth'].indexOf(event.target.name) !== -1) paintTags();
	});
	compareInputs().forEach((input) => input.addEventListener('input', paintCompareTags));
	if (window.ReviewAuth) ReviewAuth.onChange(refreshStanding);
	else refreshStanding();
	window.addEventListener('qa-review-pass-changed', loadStanding);

	const totalBox = document.getElementById('run-total');
	let totalReturn = null;
	let totalBehind = [];
	let totalAnswer = null;

	function totalLine(label, usd, cls, off) {
		return (
			'<li' +
			(cls ? ' class="' + cls + '"' : '') +
			'><span>' +
			esc(label) +
			'</span><b>' +
			(off ? '−' : '') +
			money(usd) +
			'</b></li>'
		);
	}

	// The list total, the return or code discount when there is one, and what is paid, all from the server's quote.
	function sumLines(quote) {
		const list = Number(quote.listUsd) || quote.usd;
		const out = [totalLine(rc.t('totalList'), list, 'total-list')];
		if (quote.percent && list > quote.usd) {
			out.push(
				totalLine(
					rc.t(quote.discountSource === 'coupon' ? 'totalCoupon' : 'totalReturn', {
						percent: quote.percent,
						code: quote.coupon || '',
					}),
					Math.round((list - quote.usd) * 100) / 100,
					'total-off',
					true
				)
			);
		}
		out.push(totalLine(rc.t('totalDue'), quote.usd, 'total-due'));
		return out;
	}

	function closeTotal(go) {
		if (totalBox.hidden) return;
		totalBox.hidden = true;
		totalBehind.forEach((el) => {
			el.inert = false;
		});
		totalBehind = [];
		document.body.classList.remove('gate-open');
		if (totalReturn && totalReturn.isConnected) totalReturn.focus({ preventScroll: true });
		totalReturn = null;
		const answer = totalAnswer;
		totalAnswer = null;
		if (answer) answer(go);
	}

	// Answers true for Pay and run, false for Cancel, Escape or a click outside. `offer` is { plan, up } from passOffer.
	function showTotal(title, lines, offer) {
		const card = totalBox.querySelector('.pay-card');
		if (!rc.english) {
			card.setAttribute('lang', rc.lang);
			card.setAttribute('translate', 'no');
		}
		document.getElementById('run-total-eyebrow').textContent = rc.t('totalEyebrow');
		document.getElementById('run-total-title').textContent = title;
		document.getElementById('run-total-lines').innerHTML = lines.join('');
		document.getElementById('run-total-saved').textContent = rc.t('totalSaved');
		document.getElementById('run-total-cancel').textContent = rc.t('totalCancel');
		document.getElementById('run-total-pay').textContent = rc.t('totalPay');
		const offerBox = document.getElementById('run-total-offer');
		offerBox.hidden = !offer;
		if (offer) {
			const plan = offer.plan;
			document.getElementById('run-total-offer-text').textContent = rc.t(offer.up ? 'passOfferUp' : 'passOffer', {
				runs: plan.runs,
				usd: formatUsd(plan.usd),
				plan: plan.name,
			});
			const go = document.getElementById('run-total-offer-go');
			go.textContent = rc.t('passOfferGo', { plan: plan.name });
			go.dataset.plan = plan.id;
		}
		totalReturn = document.activeElement;
		totalBehind = [...document.body.children].filter(
			(el) => el !== totalBox && !el.inert && !el.matches('script, .cookie-note')
		);
		totalBehind.forEach((el) => {
			el.inert = true;
		});
		totalBox.hidden = false;
		document.body.classList.add('gate-open');
		document.getElementById('run-total-pay').focus();
		return new Promise((resolve) => {
			totalAnswer = resolve;
		});
	}

	document.getElementById('run-total-cancel').addEventListener('click', () => closeTotal(false));
	// A pass belongs to the signed-in address, so the offer asks for the sign-in before the pay page.
	document.getElementById('run-total-offer-go').addEventListener('click', (event) => {
		const plan = event.currentTarget.dataset.plan || '';
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_pass_offer', 'URL Review', plan);
		if (!signedIn()) {
			closeTotal(false);
			if (window.ReviewAuth) ReviewAuth.focus();
			setTimeout(() => setStatus(rc.t('passSignIn'), true), 0);
			return;
		}
		location.href = payPage() + '?purpose=pass&plan=' + encodeURIComponent(plan);
	});
	document.getElementById('run-total-pay').addEventListener('click', () => closeTotal(true));
	totalBox.addEventListener('click', (event) => {
		if (event.target === totalBox) closeTotal(false);
	});
	totalBox.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeTotal(false);
			return;
		}
		if (event.key !== 'Tab') return;
		const offerGo = document.getElementById('run-total-offer');
		const stops = (offerGo.hidden ? [] : [document.getElementById('run-total-offer-go')]).concat([
			document.getElementById('run-total-cancel'),
			document.getElementById('run-total-pay'),
		]);
		event.preventDefault();
		stops[(stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
	});

	const inconBox = document.getElementById('inconclusive');
	let inconBehind = [];
	// The same deadline as PROMISE_DEADLINE_H in functions/url-review-promise.js (a unit test holds them together);
	// the stream's inconclusive line also sends it as `hours`.
	const PROMISE_HOURS = 48;
	const promiseHours = (body) => Number(body && body.hours) || PROMISE_HOURS;
	document.querySelectorAll('[data-promise-hours]').forEach((node) => {
		node.textContent = String(PROMISE_HOURS);
	});

	// A failure the server could not settle now: it promised the report by email and sent a code for the trouble.
	function showInconclusive(body) {
		const card = inconBox.querySelector('.pay-card');
		if (!rc.english) {
			card.setAttribute('lang', rc.lang);
			card.setAttribute('translate', 'no');
		}
		const email = String(body.email || '');
		const code = String(body.coupon || '');
		const percent = Number(body.percent) || 0;
		const hours = promiseHours(body);
		document.getElementById('incon-eyebrow').textContent = rc.t('inconEyebrow');
		document.getElementById('incon-title').textContent = rc.t('inconTitle');
		document.getElementById('incon-lead').textContent = rc.t('inconLead');
		const mail = document.getElementById('incon-mail');
		if (email) {
			const parts = rc.t('inconMail', { hours }).split('{email}');
			mail.replaceChildren(
				parts[0],
				Object.assign(document.createElement('b'), { textContent: email }),
				parts[1] || ''
			);
		} else {
			mail.textContent = rc.t('inconMailNone', { hours });
		}
		inconBox.querySelector('.incon-deal').hidden = !code;
		document.getElementById('incon-percent').textContent = new Intl.NumberFormat(rc.lang, { style: 'percent' }).format(
			percent / 100
		);
		document.getElementById('incon-code-note').textContent = rc.t('inconCode', { percent });
		document.getElementById('incon-code').textContent = code;
		document.getElementById('incon-copy').textContent = rc.t('inconCopy');
		const kept = !!code && !!window.ReviewDeal && ReviewDeal.keep(code);
		const applied = document.getElementById('incon-applied');
		applied.hidden = !kept;
		applied.textContent = kept ? rc.t('inconApplied') : '';
		document.getElementById('incon-note').textContent = '';
		document.getElementById('incon-close').textContent = rc.t('inconClose');
		document.getElementById('incon-x').setAttribute('aria-label', rc.t('inconClose'));
		inconBehind = [...document.body.children].filter(
			(el) => el !== inconBox && !el.inert && !el.matches('script, .cookie-note')
		);
		inconBehind.forEach((el) => {
			el.inert = true;
		});
		inconBox.hidden = false;
		document.body.classList.add('gate-open');
		document.getElementById(code ? 'incon-copy' : 'incon-close').focus();
		if (code && window.SiteAnalytics)
			SiteAnalytics.trackEvent('qa_review_apology_shown', 'URL Review', String(percent));
	}

	function closeInconclusive() {
		if (inconBox.hidden) return;
		inconBox.hidden = true;
		inconBehind.forEach((el) => {
			el.inert = false;
		});
		inconBehind = [];
		document.body.classList.remove('gate-open');
		reviewBtn.focus({ preventScroll: true });
	}

	document.getElementById('incon-close').addEventListener('click', closeInconclusive);
	document.getElementById('incon-x').addEventListener('click', closeInconclusive);
	document.getElementById('incon-copy').addEventListener('click', async () => {
		const code = document.getElementById('incon-code');
		const note = document.getElementById('incon-note');
		try {
			await navigator.clipboard.writeText(code.textContent);
			note.textContent = rc.t('inconCopied');
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_apology_copy', 'URL Review', 'copied');
		} catch (error) {
			window.getSelection().selectAllChildren(code);
			note.textContent = rc.t('inconCopyFailed');
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_apology_copy', 'URL Review', 'selected');
		}
	});
	document.addEventListener('click', (event) => {
		if (window.ReviewLocalFixPack) ReviewLocalFixPack.onCopy(event, rc);
	});
	document.addEventListener('click', async (event) => {
		const button = event.target.closest && event.target.closest('[data-fix-verify-copy]');
		if (!button) return;
		const section = button.closest('.fix-verify');
		const pre = section && section.querySelector('.fix-verify-summary');
		const note = section && section.querySelector('[data-fix-verify-note]');
		if (!pre || !note) return;
		try {
			await navigator.clipboard.writeText(pre.textContent || '');
			note.hidden = false;
			note.textContent = rc.t('fixVerifyCopied');
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_fix_verify_copy', 'URL Review', 'copied');
		} catch (error) {
			note.hidden = false;
			note.textContent = rc.t('fixVerifyCopyFailed');
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_fix_verify_copy', 'URL Review', 'failed');
		}
	});
	inconBox.addEventListener('click', (event) => {
		if (event.target === inconBox) closeInconclusive();
	});
	inconBox.addEventListener('keydown', (event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeInconclusive();
			return;
		}
		if (event.key !== 'Tab') return;
		const stops = ['incon-x', 'incon-copy', 'incon-close']
			.map((id) => document.getElementById(id))
			.filter((el) => el.offsetParent !== null);
		event.preventDefault();
		stops[(stops.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
	});

	async function quoteFor(ask) {
		const params = new URLSearchParams();
		params.set('frameworks', ask.frameworks.join(','));
		params.set('tools', ask.tools.join(','));
		params.set('pages', String(ask.pages));
		params.set('depth', String(ask.depth));
		params.set('deviceId', deviceId());
		if (ask.billing) params.set('billing', ask.billing);
		if (ask.pass) params.set('pass', ask.pass);
		if (ask.bundle || selectedBundleId) params.set('bundle', ask.bundle || selectedBundleId);
		if (ask.compareWith) {
			params.set('compareWith', ask.compareWith);
			params.set('competitors', String(ask.competitors || 1));
		}
		const coupon = window.ReviewDeal ? ReviewDeal.code() : '';
		if (coupon && !ask.pass) params.set('coupon', coupon);
		pricing = true;
		try {
			const res = await fetch(endpoint() + '/checkout/quote?' + params.toString());
			const body = await res.json();
			return res.ok && body.usd > 0 ? body : null;
		} catch (error) {
			return null;
		} finally {
			pricing = false;
		}
	}

	const sameList = (a, b) => (a || []).slice().sort().join('|') === (b || []).slice().sort().join('|');

	// The pay page leaves this after a run is paid, so the run it bought starts without asking again.
	function paidAhead(ask) {
		let paid = null;
		try {
			paid = JSON.parse(sessionStorage.getItem(RUN_PAID_KEY) || 'null');
		} catch (error) {
			paid = null;
		}
		return (
			!!paid &&
			paid.paid === true &&
			sameList(paid.frameworks, ask.frameworks) &&
			sameList(paid.tools, ask.tools) &&
			Number(paid.pages) === ask.pages &&
			Number(paid.depth) === ask.depth
		);
	}

	// true: the total was shown and Pay and run pressed; false: cancelled; null: nothing to show (a free run, an
	// unknown standing, a paid-ahead run, or no quote), so the run goes on and the server decides.
	async function confirmRun() {
		if (!standing || standing.free) return null;
		const pages = selectedPages();
		const depth = selectedDepth();
		const pass = passOn();
		if (pass) return confirmPassRun(pass, pages, depth);
		if (standing.billing === 'scope' && !PAGE_CENTS[pages] && !DEPTH_CENTS[depth]) return null;
		const frameworks = selectedFrameworks();
		const tools = standing.billing === 'scope' ? [] : selectedTools();
		if (!frameworks.length || paidAhead({ frameworks, tools, pages, depth })) return null;
		const quote = await quoteFor({ frameworks, tools, pages, depth, billing: standing.billing });
		if (!quote) return null;
		const items =
			quote.billing === 'scope'
				? [totalLine(rc.t('totalIncluded', { n: (quote.frameworks || frameworks).length }), 0)]
				: (quote.discount || []).map((row) => totalLine(row.name, row.usd));
		const scope = [
			totalLine(rc.t('totalPages', { n: quote.pages || pages }), quote.pageUsd || 0),
			totalLine(rc.t('totalDepth', { n: quote.depth || depth }), quote.depthUsd || 0),
		];
		return showTotal(
			rc.t('totalTitle'),
			items.concat(scope, sumLines(quote)),
			passOffer({ frameworks, tools, pages, depth }, quote.usd)
		);
	}

	// A run on a pass shows a total only when it asks for more than the plan, and then charges only that.
	async function confirmPassRun(pass, pages, depth) {
		const ask = { frameworks: selectedFrameworks(), tools: selectedTools(), pages, depth };
		if (!ask.frameworks.length || paidAhead(ask) || !passExtrasCents(pass, ask)) return null;
		const quote = await quoteFor(Object.assign({ pass: pass.plan }, ask));
		if (!quote) return null;
		const items = (quote.discount || []).map((row) => totalLine(row.name, row.usd));
		const scope = [
			totalLine(rc.t('totalPages', { n: quote.pages || pages }), quote.pageUsd || 0),
			totalLine(rc.t('totalDepth', { n: quote.depth || depth }), quote.depthUsd || 0),
		];
		return showTotal(
			rc.t('totalTitle'),
			[totalLine(rc.t('totalPassRun', { n: pass.runsLeft - 1 }), 0, 'total-pass')].concat(items, scope, sumLines(quote))
		);
	}

	// The pass offered beside a paid total: the next plan up once a pass is used up or ended; otherwise the cheapest
	// plan that covers this run, when its runs cost less each than this one does.
	function passOffer(ask, dueUsd) {
		const plans = (standing && standing.plans) || [];
		if (!plans.length || passOn()) return null;
		const last = (standing.pass && standing.pass.plan) || standing.lastPlan;
		if (last) {
			const at = plans.findIndex((plan) => plan.id === last);
			return { plan: plans[Math.min(plans.length - 1, at + 1)], up: true };
		}
		const plan = plans.find((row) => !passExtrasCents(row, ask) && row.usd / row.runs < dueUsd);
		return plan ? { plan, up: false } : null;
	}

	// On a pass each competitor run takes one pass run and adds nothing, so the server decides with no total.
	async function confirmCompare(target, urls) {
		if (!standing || standing.free || !signedIn() || passOn()) return null;
		const quote = await quoteFor({
			frameworks: target.frameworks || [],
			tools: target.tools || [],
			pages: target.pages,
			depth: target.depth,
			compareWith: target.id,
			competitors: urls.length,
		});
		if (!quote) return null;
		const each = Number(quote.eachUsd) || COMPARE_USD;
		const lines = urls.map((url) => totalLine(rc.t('totalCompetitor', { host: typedHost(url) }), each));
		return showTotal(rc.t('totalCompareTitle'), lines.concat(sumLines(quote)));
	}

	// The button that opened the sample: it is disabled while the sample loads, so focus has left it by then.
	let dashOpener = null;

	function closeDashboard() {
		dash.classList.remove('open');
		if (window.QAReviewRun) QAReviewRun.hide();
		document.body.style.overflow = '';
		if (current && current.sample) {
			current = null;
			liveId = '';
			dash.classList.remove('is-sample');
			document.getElementById('sample-note').hidden = true;
		}
	}

	async function openSample(button) {
		if (button) button.disabled = true;
		try {
			const own = SAMPLE_LANGS.indexOf(rc.lang) !== -1 ? SAMPLE_URL.replace(/\.json$/, '.' + rc.lang + '.json') : '';
			let res = own ? await fetch(own, { cache: 'no-cache' }).catch(() => null) : null;
			if (!res || !res.ok) res = await fetch(SAMPLE_URL, { cache: 'no-cache' });
			if (!res.ok) throw new Error('status ' + res.status);
			const body = await res.json();
			dashOpener = button || null;
			render({ report: body.report, frameworks: body.frameworks, paid: false, sample: true });
		} catch (error) {
			if (button) button.textContent = rc.t('sampleOpenFailed');
		} finally {
			if (button) button.disabled = false;
		}
	}

	document.getElementById('sample-open').addEventListener('click', (event) => {
		dismissGate();
		openSample(event.currentTarget);
	});
	document.getElementById('stage-sample-open').addEventListener('click', (event) => openSample(event.currentTarget));
	if (new URLSearchParams(location.search).get('sample') === '1') openSample();

	shareOpen.addEventListener('click', () => {
		if (!current) return;
		dash.classList.add('open');
		document.body.style.overflow = 'hidden';
	});
	document.getElementById('dash-close').addEventListener('click', closeDashboard);
	dash.addEventListener('click', (event) => {
		if (event.target === dash) closeDashboard();
	});
	// The report opens from several places; focus goes into it on open, unless a field or a control in the report already
	// holds it (the sign-in box, the competitor's address), and back on close.
	let dashReturn = null;
	new MutationObserver(() => {
		const open = dash.classList.contains('open');
		if (open && !dashReturn) {
			const before = document.activeElement;
			dashReturn = dashOpener || before || document.body;
			dashOpener = null;
			setTimeout(() => {
				const now = document.activeElement;
				const loose =
					!now || now === document.body || (now === before && now.tagName === 'BUTTON' && !dash.contains(now));
				if (dash.classList.contains('open') && loose) dash.querySelector('.dash-modal').focus({ preventScroll: true });
			}, 0);
		} else if (!open && dashReturn) {
			if (dashReturn.isConnected && dashReturn !== document.body) dashReturn.focus({ preventScroll: true });
			dashReturn = null;
		}
	}).observe(dash, { attributes: true, attributeFilter: ['class'] });
	dash.addEventListener('keydown', (event) => {
		if (event.key !== 'Escape' || event.defaultPrevented || !dash.classList.contains('open')) return;
		if (!event.target.closest('.dash-modal') || event.target.closest('#ask-panel')) return;
		if (document.querySelector('.gate:not([hidden])')) return;
		closeDashboard();
	});
	document.getElementById('pay-close').addEventListener('click', () => {
		payBox.hidden = true;
	});
	document.getElementById('run-pay-close').addEventListener('click', () => {
		runPay.hidden = true;
	});

	function spend(kind, action) {
		if (unlockGate) return unlockGate.spend(kind, action);
		if (!current || !current.report) return;
		if (current.paid) {
			action();
			return;
		}
		const id = current.report.id;
		fileUses[id] = fileUses[id] || {};
		if (fileUses[id][kind]) {
			openReportPay();
			return;
		}
		fileUses[id][kind] = true;
		action();
	}

	document.getElementById('copy-link').addEventListener('click', () => {
		spend('link', async () => {
			const link = document.getElementById('share-link').textContent;
			try {
				await navigator.clipboard.writeText(link);
				setStatus(
					'Link copied. It opens in full only for the account that ran this report, once signed in. Anyone else sees the blurred preview.',
					false
				);
			} catch (error) {
				setStatus('Copy the link from the report window.', true);
			}
		});
	});
	const captureSeen = {};
	function registerCapture(kind) {
		if (!current || !current.report || !current.report.id) return;
		const now = Date.now();
		if (captureSeen[kind] && now - captureSeen[kind] < 4000) return;
		captureSeen[kind] = now;
		fetch(endpoint() + '/review/capture', {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ reportId: current.report.id, kind, deviceId: deviceId() }),
		}).catch(() => {});
	}
	document.getElementById('print-report').addEventListener('click', () => {
		if (window.SiteAnalytics)
			SiteAnalytics.trackEvent('qa_review_print', 'URL Review', current && current.paid ? 'paid' : 'preview');
		spend('print', () => {
			if (!current.paid) setStatus('The print sheet does not include the report. The attempt is recorded.', false);
			window.print();
		});
	});
	// Print paper is light (#5241 / #1637): drop site-look attrs and dark-mode for the sheet, restore after.
	const LOOK_ATTR = /^data-look/;
	let looksBeforePrint = [];
	let darkBeforePrint = false;
	function dropLookForPrint() {
		if (looksBeforePrint.length) return;
		const root = document.documentElement;
		looksBeforePrint = [...root.attributes]
			.filter((attr) => LOOK_ATTR.test(attr.name))
			.map((attr) => [attr.name, attr.value]);
		looksBeforePrint.forEach(([name]) => root.removeAttribute(name));
	}
	function startReportPrint() {
		if (document.documentElement.classList.contains('dark-mode')) {
			darkBeforePrint = true;
			if (window.SiteTheme && SiteTheme.apply) SiteTheme.apply(false, false);
			else document.documentElement.classList.remove('dark-mode');
		}
		// Drop look after theme apply so look reinjection cannot outlive the strip (#5241).
		dropLookForPrint();
	}
	window.addEventListener('beforeprint', () => {
		if (document.body.classList.contains('printing-multi')) return;
		if (document.body.classList.contains('printing-cases')) {
			// Case-script sheets also need light paper (#5255); do not capture-hold the paid report.
			startReportPrint();
			registerCapture('case-print');
			return;
		}
		startReportPrint();
		registerCapture('print');
		const fixSheet =
			document.body.classList.contains('printing-exec') && current && current.report && fixListOpen(current.report.id);
		if (!current || !(current.paid || fixSheet)) document.body.classList.add('capture-hold');
	});
	window.addEventListener('afterprint', () => {
		document.body.classList.remove('capture-hold');
		document.body.classList.remove('printing-cases');
		document.body.classList.remove('printing-exec');
		looksBeforePrint.forEach(([name, value]) => document.documentElement.setAttribute(name, value));
		looksBeforePrint = [];
		if (darkBeforePrint) {
			if (window.SiteTheme && SiteTheme.apply) SiteTheme.apply(true, false);
			else document.documentElement.classList.add('dark-mode');
			darkBeforePrint = false;
		}
	});
	document.addEventListener('keyup', (event) => {
		if (!dash.classList.contains('open')) return;
		if (event.key === 'PrintScreen') {
			registerCapture('printscreen');
			setStatus('A screenshot key was recorded with this review. The page cannot stop the picture.', false);
		}
	});
	document.addEventListener('keydown', (event) => {
		if (!dash.classList.contains('open')) return;
		const shot = event.metaKey && event.shiftKey && (event.key === '3' || event.key === '4' || event.key === '5');
		if (shot) {
			registerCapture('printscreen');
			setStatus('A screenshot key was recorded with this review. The page cannot stop the picture.', false);
		}
		if (
			(event.ctrlKey || event.metaKey) &&
			String(event.key).toLowerCase() === 'p' &&
			!document.body.classList.contains('printing-cases')
		) {
			registerCapture('print');
			if (!current || !current.paid) {
				event.preventDefault();
				document.body.classList.add('capture-hold');
				if (unlockGate && unlockGate.openSheet('print-key')) return;
				setStatus('The print sheet does not include the report. The attempt is recorded.', false);
			}
		}
	});
	document.addEventListener('copy', () => {
		const sel = document.getSelection();
		const report = document.getElementById('report');
		if (!sel || !sel.anchorNode || !report || !report.contains(sel.anchorNode)) return;
		registerCapture('copy');
	});
	function download(filename, text, type) {
		const blob = new Blob([text], { type });
		const href = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = href;
		link.download = filename;
		link.click();
		URL.revokeObjectURL(href);
	}
	function fileBanner() {
		if (current && current.paid) {
			const brand = current.branding;
			return brand && brand.companyName ? brand.companyName + ' · ' + QA_BYLINE + ' URL Review' : PAID_LINE;
		}
		return [MARK, MARK, MARK].join('\n');
	}
	document.getElementById('download-json').addEventListener('click', () => {
		spend('json', () => {
			noteProductFirstValue('export');
			const report = current.paid ? current.report : clipDeep(current.report);
			const body = current.paid ? { attribution: fileBanner(), report: report } : { watermark: MARK, report: report };
			download('url-review-' + current.report.id + '.json', JSON.stringify(body, null, 2), 'application/json');
		});
	});
	document.getElementById('download-text').addEventListener('click', () => {
		spend('text', () => {
			noteProductFirstValue('export');
			const report = current.report;
			const clip = (text) => (current.paid ? String(text || '') : clipText(text));
			const lines = [
				fileBanner(),
				'',
				report.status === 'stopped' ? 'Stopped' : 'Complete',
				report.host,
				report.finalUrl,
				clip(report.statement),
				'',
				'Log',
			];
			(report.log || []).forEach((line) => lines.push((line.at || '') + ' ' + clip(line.text)));
			lines.push(
				'',
				'Pages: ' + pagesCount(report),
				'Technologies: ' + (report.technologies || []).map((item) => item.name).join(', '),
				'',
				'Proposed cases'
			);
			(report.cases || []).forEach((item) => {
				lines.push(item.id + ' [' + item.layer + '] ' + clip(item.title) + ' — ' + clip(item.why));
			});
			if (!current.paid) lines.push('', MARK);
			download('url-review-' + report.id + '.txt', lines.join('\n'), 'text/plain');
		});
	});

	function shareTarget(net, url) {
		const text = 'QA-lab URL Review report';
		const targets = {
			email: 'mailto:?subject=' + encodeURIComponent(text) + '&body=' + encodeURIComponent(url),
			linkedin: 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(url),
			x: 'https://twitter.com/intent/tweet?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text),
			whatsapp: 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url),
			telegram: 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text),
			facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url),
		};
		return targets[net] || targets.email;
	}

	function closeMenus() {
		document.querySelectorAll('.report-toolbar .menu').forEach((menu) => {
			menu.hidden = true;
			document
				.querySelectorAll('.report-toolbar [aria-controls="' + menu.id + '"]')
				.forEach((button) => button.setAttribute('aria-expanded', 'false'));
		});
	}
	function bindMenu(toggleId, menuId) {
		const toggle = document.getElementById(toggleId);
		const menu = document.getElementById(menuId);
		toggle.addEventListener('click', (event) => {
			event.stopPropagation();
			const willOpen = menu.hidden;
			closeMenus();
			menu.hidden = !willOpen;
			toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
		});
	}
	bindMenu('export-toggle', 'export-menu');
	bindMenu('share-toggle', 'share-menu');
	if (unlockGate) unlockGate.bindToolbar();
	document.addEventListener('click', closeMenus);
	document.getElementById('share-row').addEventListener('click', (event) => {
		const button = event.target.closest('[data-net]');
		if (!button || !current) return;
		const net = button.getAttribute('data-net');
		spend('share', () => {
			noteProductFirstValue('share');
			const url = document.getElementById('share-link').textContent || location.href;
			if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_share', 'URL Review', net);
			if (net === 'system' && navigator.share) {
				navigator.share({ title: 'QA-lab URL Review report', url: url }).catch(() => {});
				return;
			}
			const link = document.createElement('a');
			link.href = shareTarget(net === 'system' ? 'email' : net, url);
			link.target = '_blank';
			link.rel = 'noopener';
			link.click();
		});
	});

	// Machine translation of this English page leaves the charts in English and joins words, so a reader
	// whose browser asks for, or translates into, a language with its own page is offered that page.
	const LANG_OFFER = {
		es: ['Esta página también existe en español, sin traducción automática.', 'Abrir en español', 'Cerrar'],
		pt: ['Esta página também existe em português, sem tradução automática.', 'Abrir em português', 'Fechar'],
		de: ['Diese Seite gibt es auch auf Deutsch, ohne maschinelle Übersetzung.', 'Auf Deutsch öffnen', 'Schließen'],
		fr: ['Cette page existe aussi en français, sans traduction automatique.', 'Ouvrir en français', 'Fermer'],
		it: ['Questa pagina esiste anche in italiano, senza traduzione automatica.', 'Apri in italiano', 'Chiudi'],
	};
	const LANG_OFFER_KEY = 'qa-review-lang-offer';

	function offerLanguagePage(pageLangs) {
		const root = document.documentElement;
		const wanted = () => {
			const translated = /\btranslated-(ltr|rtl)\b/.test(root.className)
				? String(root.lang || '')
						.slice(0, 2)
						.toLowerCase()
				: '';
			if (pageLangs.includes(translated)) return translated;
			return (
				(navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language])
					.map((code) =>
						String(code || '')
							.slice(0, 2)
							.toLowerCase()
					)
					.find((code) => pageLangs.includes(code)) || ''
			);
		};
		const closed = () => {
			try {
				return localStorage.getItem(LANG_OFFER_KEY) === 'closed';
			} catch (error) {
				return false;
			}
		};
		const show = () => {
			const code = wanted();
			const bar = document.getElementById('lang-offer');
			if (!code || closed() || (bar && bar.lang === code)) return;
			if (bar) bar.remove();
			const copy = LANG_OFFER[code];
			const params = new URLSearchParams(location.search);
			params.set('lang', code);
			const offer = document.createElement('div');
			offer.id = 'lang-offer';
			offer.className = 'lang-offer notranslate no-print';
			offer.lang = code;
			offer.setAttribute('translate', 'no');
			offer.setAttribute('role', 'region');
			offer.setAttribute('aria-label', copy[1]);
			offer.innerHTML =
				'<span>' +
				esc(copy[0]) +
				'</span> <a class="btn btn-primary" href="qa-review-' +
				code +
				'.html?' +
				esc(params.toString()) +
				esc(location.hash) +
				'">' +
				esc(copy[1]) +
				'</a> <button class="btn btn-ghost" type="button" aria-label="' +
				esc(copy[2]) +
				'">×</button>';
			offer.querySelector('a').addEventListener('click', () => {
				SiteI18n.persist(code);
				if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_lang_offer', 'URL Review', code);
			});
			offer.querySelector('button').addEventListener('click', () => {
				try {
					localStorage.setItem(LANG_OFFER_KEY, 'closed');
				} catch (error) {
					/* shown again next visit */
				}
				offer.remove();
			});
			const head = document.querySelector('.topbar');
			if (head) head.after(offer);
			else document.body.prepend(offer);
		};
		show();
		new MutationObserver(show).observe(root, { attributes: true, attributeFilter: ['class', 'lang'] });
	}

	function mountLanguage() {
		if (!window.SiteI18n) return;
		const PAGE_LANGS = ['es', 'pt', 'de', 'fr', 'it'];
		const here = location.pathname.split('/').pop() || 'qa-review.html';
		const pageLang = (here.match(/^qa-review-(es|pt|de|fr|it)\.html$/) || [])[1] || 'en';
		// A language with its own page is shown as that page's language, never machine-translated over it.
		const shown = (code) => (code === 'en' || PAGE_LANGS.includes(code) ? pageLang : code);
		const syncFlag = (code) => {
			['langFlag', 'langFlagGate'].forEach((id) => {
				const flag = document.getElementById(id);
				if (!flag) return;
				flag.src = SiteI18n.flagUrl(code);
				flag.alt = SiteI18n.displayName(code);
			});
		};
		['', 'Gate'].forEach((suffix) => {
			const wrap = document.getElementById('langWrap' + suffix);
			const toggle = document.getElementById('langToggle' + suffix);
			const menu = document.getElementById('langMenu' + suffix);
			if (!wrap || !toggle || !menu) return;
			const renderMenu = (query) => {
				const list = menu.querySelector('.lang-options-list');
				if (!list) return;
				list.innerHTML = '';
				SiteI18n.orderedLanguages().forEach((meta) => {
					if (!SiteI18n.matchesQuery(meta, query)) return;
					const option = document.createElement('button');
					option.type = 'button';
					option.className = 'lang-option';
					option.lang = meta.code;
					option.innerHTML = '<img src="' + SiteI18n.flagUrl(meta.code) + '" alt=""><span>' + meta.native + '</span>';
					option.onclick = () => {
						if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_language_change', 'URL Review', meta.code);
						const page = PAGE_LANGS.includes(meta.code) ? 'qa-review-' + meta.code + '.html' : 'qa-review.html';
						if (page !== here) {
							SiteI18n.persist(meta.code);
							location.assign(page + '?lang=' + encodeURIComponent(meta.code));
							return;
						}
						SiteI18n.selectLanguage(meta.code);
						document.documentElement.lang = meta.code;
					};
					list.appendChild(option);
				});
			};
			menu.innerHTML =
				'<input class="lang-search" type="search" placeholder="Search language" aria-label="Search language"><div class="lang-options-list"></div>';
			const search = menu.querySelector('.lang-search');
			search.addEventListener('input', () => renderMenu(search.value));
			renderMenu('');
			SiteI18n.bindMenu(wrap, toggle, menu, (open) => wrap.classList.toggle('open', open));
		});
		SiteI18n.resolve().then((lang) => {
			if (pageLang === 'en' && PAGE_LANGS.includes(lang) && !navigator.webdriver) {
				location.replace('qa-review-' + lang + '.html' + location.search + location.hash);
				return;
			}
			if (pageLang === 'en') offerLanguagePage(PAGE_LANGS);
			const code = shown(lang || 'en');
			syncFlag(code);
			document.documentElement.lang = code;
			SiteI18n.loadWidget();
			SiteI18n.applyMachineTranslate(code);
		});
		SiteI18n.follow((lang) => {
			const code = shown(lang || 'en');
			syncFlag(code);
			document.documentElement.lang = code;
			SiteI18n.applyMachineTranslate(code);
		});
	}

	function reviewTour() {
		const copy = (key) => window.QAReviewReportCopy.word('tour', key);
		const step = (selector, key, demoMs) => ({ selector, title: copy(key)[0], body: copy(key)[1], demoMs });
		const steps = [];
		if (!gate.hidden) steps.push(step('#terms-form', 'terms', 1800));
		const counts = document.getElementById('reviews-fact');
		if (counts && !counts.hidden) steps.push(step('ul.facts', 'counts', 1500));
		steps.push(
			step('#sign-in', 'signIn', 1500),
			step('#name', 'name', 1500),
			step('#reasons', 'reasons', 1600),
			step('#url-field', 'url', 1800),
			step('#fw-picker', 'frameworks', 1600),
			step('#req-scope', 'scope', 1800),
			step('#review-btn', 'start', 1500),
			step('#run-log', 'log', 1800),
			step('#stop-btn', 'stop', 1600),
			step('#log-next', 'promise', 1800),
			step('#report-once', 'report', 1800),
			step('#service-facts', 'checks', 2000),
			step('#report-once', 'fix', 2000),
			step('#report-once', 'ask', 1800),
			step('#report-once', 'compare', 1800),
			step('#report-once', 'chatbot', 1800),
			step(".topbar a[href='qa-review-account.html']", 'account', 1600),
			step('#langWrap', 'lang', 1500),
			step('#tour-start-btn', 'again', 1500)
		);
		const labels = {};
		['back', 'close', 'next', 'finish', 'step', 'progress', 'wait'].forEach((key) => {
			labels[key] = copy(key);
		});
		return { name: 'URL review', key: 'hasSeenReviewTour', labels: labels, steps: steps };
	}

	function bootLanguageAndTour() {
		mountLanguage();
		const tourButton = document.getElementById('tour-start-btn');
		if (tourButton)
			tourButton.addEventListener('click', () => {
				if (window.SiteTour) SiteTour.start(reviewTour());
			});
		// No auto-start: on a first visit it scrolled away from the hero's address field and covered the consent buttons on phones.
	}

	bootLanguageAndTour();

	const sharedWith = new URLSearchParams(location.search);
	const shared = sharedWith.get('report');
	const shareSnapshotId = String(sharedWith.get('share') || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const shareSnapshotToken = String(sharedWith.get('token') || '').slice(0, 200);
	// From the account page: ?vs= paints the pair of saved reviews the server built, and ?compare= readies a new competitor.
	function showSharedCompare(body) {
		const card = document.getElementById('compare');
		if (!card || !body.report) return;
		const asked = sharedWith.get('compare');
		if (body.versus) paintCompare(Object.assign({}, body.report, { compare: body.versus }), false);
		else if (asked && !body.report.compare)
			document.getElementById('compare-url').value = asked.replace(/^\s*https?:\/\//i, '');
		else return;
		card.scrollIntoView({ block: 'start' });
		if (!body.versus) document.getElementById('compare-go').focus({ preventScroll: true });
	}
	// An unpaid report from the server: the frosted preview, with the findings in full when a fix list was bought.
	function lockedPayload(body) {
		const report = body.insights ? Object.assign({}, body.preview, { insights: body.insights }) : body.preview;
		return {
			report,
			frameworks: body.frameworks || [],
			paid: false,
			addons: body.addons || [],
			branding: body.branding || null,
		};
	}

	async function reopenFixList(id) {
		try {
			const res = await fetch(endpoint() + '/review/open', {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, { id })),
			});
			const body = await res.json();
			if (res.ok && body.report) render(body);
			else if (body.preview && body.insights) render(lockedPayload(body));
		} catch (error) {
			/* the saved copy stays on the page */
		}
	}

	if (shareSnapshotId && shareSnapshotToken) {
		dismissGate();
		setStatus('Opening the shared snapshot…', false);
		fetch(
			endpoint() +
				'/review/share?id=' +
				encodeURIComponent(shareSnapshotId) +
				'&token=' +
				encodeURIComponent(shareSnapshotToken),
			{ credentials: 'omit' }
		)
			.then((res) => res.json().then((body) => ({ res, body })))
			.then(({ res, body }) => {
				if (!res.ok || !body.report) throw new Error(body.error || 'That shared report was not found.');
				render({
					report: body.report,
					frameworks: [],
					paid: true,
					shared: true,
					expiresAt: body.expiresAt || '',
				});
				setStatus(
					body.expiresAt
						? 'Read-only snapshot for ' +
								(body.report.host || 'this site') +
								'. Link expires ' +
								body.expiresAt.slice(0, 10) +
								' (UTC).'
						: 'Read-only snapshot for ' + (body.report.host || 'this site') + '.',
					false
				);
			})
			.catch((error) => setStatus(error.message, true));
	}

	if (shared) {
		let lockedShared = false;
		const openShared = async () => {
			setStatus('Opening the saved report…', false);
			try {
				const coupon = window.ReviewDeal ? ReviewDeal.code() : '';
				const res = await fetch(endpoint() + '/review/open', {
					method: 'POST',
					credentials: 'include',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(
						Object.assign(window.ReviewAuth ? ReviewAuth.proof() : {}, {
							id: shared,
							coupon,
							vs: sharedWith.get('vs') || '',
						})
					),
				});
				const body = await res.json();
				lockedShared = !!body.locked;
				if (body.locked) {
					if (body.preview)
						render({
							report: body.preview,
							frameworks: body.frameworks || [],
							paid: false,
							campaignFree: !!body.campaignFree,
							branding: body.branding || null,
						});
					setStatus(
						(body.preview
							? 'This report of ' +
								(body.host || 'this site') +
								' is below: scores and the top finding stay readable; the rest sits under the frost. '
							: '') +
							(body.campaignFree
								? body.error ||
									'Sign in or create an account to open your free report — view, download, export and share.'
								: body.error || 'Sign in with the account that ran this report to read it in full.'),
						true
					);
					if (window.ReviewAuth) ReviewAuth.focus();
					return;
				}
				if (res.status === 402 || body.paymentRequired) {
					if (body.preview)
						render(
							Object.assign(lockedPayload(body), {
								campaignFree: !!body.campaignFree,
							})
						);
					if (body.insights) {
						setStatus(
							'The fix list of ' +
								(body.host || 'this site') +
								' is open below. The cases stay under the frost until the full report is paid.',
							false
						);
						return;
					}
					if (body.campaignFree) {
						paintOffer(document.getElementById('unlock-offer'), true);
						setStatus(
							'Sign in or create an account to open your free report — view, download, export and share.',
							true
						);
						if (window.ReviewAuth) ReviewAuth.focus();
						return;
					}
					openPay(body);
					setStatus(
						body.preview
							? 'Your last report of ' +
									(body.host || 'this site') +
									' is below, under the frost. The 7 days of free reopening have ended. Unlock it to read it in full.'
							: 'The 7 days of free reopening for this report have ended. Opening it again asks for payment.',
						true
					);
					return;
				}
				if (!res.ok) throw new Error(body.error || 'That report was not found.');
				render(body);
				showSharedCompare(body);
				const until = new Date(body.reopenUntil || '');
				if (!body.paid && !isNaN(until))
					setStatus(
						'Your report of ' +
							(body.host || (body.report && body.report.host) || 'this site') +
							' is below: scores and the top finding stay readable; the rest sits under the frost. Opening it again is free until ' +
							until.toISOString().slice(0, 10) +
							'. Unlock it to read it in full.',
						false
					);
			} catch (error) {
				setStatus(error.message, true);
			}
		};
		if (window.ReviewAuth)
			ReviewAuth.onChange((on) => {
				if (on && lockedShared) openShared();
			});
		openShared();
	}

	if (window.ReviewAuth)
		ReviewAuth.onChange((on) => {
			if (on && current && current.report && !current.paid) claimFreeIfReady(current);
		});

	const CASE_LAYERS = [
		'Functional',
		'Content',
		'Links',
		'Accessibility',
		'Security',
		'Privacy',
		'SEO',
		'GEO',
		'Performance',
		'Load',
		'Mobile',
		'Internationalization',
		'Resilience',
		'Compatibility',
		'Media',
		'Analytics',
		'Commerce',
		'Forms',
		'Visual',
		'Platform',
		'API',
	];
	const EXPORT_KEY = 'qa-review-case-export';
	const caseExport = document.getElementById('case-export');
	const caseFormats = document.getElementById('case-formats');

	function layerCounts(report) {
		const counts = {};
		((report && report.cases) || []).forEach((item) => {
			if (!item || !item.layer) return;
			counts[item.layer] = (counts[item.layer] || 0) + 1;
		});
		return counts;
	}

	function csvCell(value) {
		let text = value == null ? '' : String(value);
		if (/^[=+\-@]/.test(text)) text = "'" + text;
		if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
		return text;
	}

	function toCsv(headers, rows) {
		return (
			'\uFEFF' +
			[headers]
				.concat(rows)
				.map((row) => row.map(csvCell).join(','))
				.join('\r\n')
		);
	}

	function splitWhy(why) {
		const text = String(why || '');
		const cut = text.indexOf('. ');
		if (cut === -1) return { step: text, expected: 'The page still matches this proposed case.' };
		return { step: text.slice(0, cut + 1), expected: text.slice(cut + 2) };
	}

	// The sample case of an unpaid report: its step, what is expected, and the script for the first chosen framework.
	function sampleBody(report, item, why, frameworks) {
		const parts = splitWhy(why);
		let scripts = [];
		try {
			scripts = window.QAReviewScripts ? QAReviewScripts.snippets(report, item, frameworks) : [];
		} catch (error) {
			scripts = [];
		}
		const one = scripts[0] && scripts[0].code ? scripts[0] : null;
		return (
			'<dl class="case-split"><dt>' +
			esc(rc.t('caseStep')) +
			'</dt><dd>' +
			esc(parts.step) +
			'</dd><dt>' +
			esc(rc.t('caseExpected')) +
			'</dt><dd>' +
			esc(parts.expected) +
			'</dd></dl>' +
			(one
				? '<p class="case-script-fw">' +
					esc(one.framework) +
					'</p><pre class="case-script"><code>' +
					esc(one.code) +
					'</code></pre>'
				: '')
		);
	}

	function pickedCases(report, layers) {
		const want = new Set(layers);
		return ((report && report.cases) || []).filter((item) => want.has(item.layer));
	}

	function signOf(report) {
		return (
			(report && report.signature) || {
				mark: '',
				sha256: '',
				issuer: 'QA-lab URL Review',
				origin: 'https://carlosandmunoz.com',
				alg: 'SHA-256',
			}
		);
	}

	function chosenFrameworks() {
		return current && current.frameworks && current.frameworks.length ? current.frameworks : null;
	}

	function scriptsFor(report, item) {
		if (!window.QAReviewScripts) return [];
		try {
			return QAReviewScripts.snippets(report, item, chosenFrameworks());
		} catch (error) {
			console.error('Script build failed for ' + item.id, error);
			return [];
		}
	}

	function scriptText(scripts) {
		return scripts.map((one) => '[' + one.framework + ']\n' + one.code).join('\n\n');
	}

	function caseRows(report, layers) {
		const sign = signOf(report);
		return pickedCases(report, layers).map((item) => {
			const parts = splitWhy(item.why);
			const fw = item.fw || item.frameworks || [];
			return { item, parts, fw, frameworks: fw.join(', '), scripts: scriptsFor(report, item), sign };
		});
	}

	function exportFile(report, layers, kind) {
		noteProductFirstValue('export');
		const rows = caseRows(report, layers);
		const sign = signOf(report);
		const id = report.id || 'report';
		if (kind === 'scripts') {
			if (!window.QAReviewScripts) return;
			const words = rc.english
				? null
				: {
						lang: document.documentElement.lang,
						summary: report.insights ? healthSummary(report.insights) : '',
						line: said,
					};
			const pack = QAReviewScripts.bundle(report, pickedCases(report, layers), chosenFrameworks(), words);
			download('qa-lab-scripts-' + id + '.zip', QAReviewScripts.zip(pack.files, 'qa-lab-' + id), 'application/zip');
			return;
		}
		if (kind === 'json') {
			download(
				'qa-lab-cases-' + id + '.json',
				JSON.stringify(
					{
						signature: sign,
						host: report.host,
						fetchedAt: report.fetchedAt,
						cases: rows.map((row) => ({
							id: row.item.id,
							layer: row.item.layer,
							verdict: row.item.verdict || 'proposed',
							severity: row.item.severity || '',
							title: row.item.title,
							step: row.parts.step,
							expected: row.parts.expected,
							frameworks: row.fw,
							scripts: row.scripts.reduce((all, one) => {
								all[one.framework] = one.code;
								return all;
							}, {}),
						})),
					},
					null,
					2
				),
				'application/json'
			);
			return;
		}
		if (kind === 'text') {
			const body = [
				sign.issuer + ' · ' + sign.origin,
				sign.mark,
				'SHA-256 ' + sign.sha256,
				report.host + ' · ' + (report.fetchedAt || ''),
				'',
			]
				.concat(
					rows.map((row) =>
						[row.item.id + ' · ' + row.item.layer, row.item.title, row.parts.step, row.parts.expected, row.frameworks]
							.concat(row.scripts.length ? ['', scriptText(row.scripts)] : [])
							.concat([''])
							.join('\n')
					)
				)
				.join('\n');
			download('qa-lab-cases-' + id + '.txt', body, 'text/plain');
			return;
		}
		if (kind === 'pdf') {
			const host = document.getElementById('case-print');
			host.innerHTML =
				'<p class="report-kicker">QA-lab URL Review</p><h1>' +
				esc(report.host || 'Test cases') +
				'</h1><p class="sign-line">' +
				esc(sign.mark) +
				'</p><p>SHA-256 ' +
				esc(sign.sha256) +
				'</p>' +
				rows
					.map(
						(row) =>
							'<article><p class="case"><span class="id">' +
							esc(row.item.id) +
							'</span> ' +
							esc(row.item.layer) +
							'</p><h2>' +
							esc(row.item.title) +
							'</h2><p>' +
							esc(row.parts.step) +
							'</p><p>' +
							esc(row.parts.expected) +
							'</p>' +
							row.scripts
								.map(
									(one) =>
										'<p class="script-name" translate="no">' +
										fwLogo(one.framework) +
										esc(one.framework) +
										'</p><pre translate="no">' +
										esc(one.code) +
										'</pre>'
								)
								.join('') +
							'</article>'
					)
					.join('');
			protectNames(host);
			document.body.classList.add('printing-cases');
			registerCapture('case-print');
			window.print();
			return;
		}
		const scriptCols = FRAMEWORKS.filter((fw) => rows.some((row) => row.scripts.some((one) => one.framework === fw)));
		const table = {
			excel: ['ID', 'Layer', 'Title', 'Step', 'Expected result', 'Frameworks', 'QA-lab mark', 'SHA-256'].concat(
				scriptCols.map((fw) => fw + ' script')
			),
			testrail: [
				'Title',
				'Section',
				'Template',
				'Type',
				'Priority',
				'Steps',
				'Expected Result',
				'References',
				'Automation scripts',
			],
			xray: [
				'Issue Id',
				'Issue Type',
				'Summary',
				'Description',
				'Test Type',
				'Action',
				'Data',
				'Expected Result',
				'Labels',
				'Automation scripts',
			],
			zephyr: [
				'Name',
				'Status',
				'Priority',
				'Objective',
				'Precondition',
				'Folder',
				'Labels',
				'Test Script (Step-by-Step) - Step',
				'Test Script (Step-by-Step) - Expected Result',
				'Automation scripts',
			],
			jira: ['Issue Type', 'Summary', 'Description', 'Priority', 'Labels'],
			azure: [
				'Work Item Type',
				'Title',
				'Test Step',
				'Step Action',
				'Step Expected',
				'Priority',
				'State',
				'Tags',
				'Automation scripts',
			],
			mantis: ['Summary', 'Description', 'Category', 'Severity'],
		}[kind];
		const rank = (item) =>
			item.priority
				? { P1: 0, P2: 1 }[item.priority] == null
					? 2
					: { P1: 0, P2: 1 }[item.priority]
				: item.verdict === 'fail'
					? item.severity === 'critical' || item.severity === 'high'
						? 0
						: 1
					: item.verdict === 'risk'
						? item.severity === 'high'
							? 1
							: 2
						: 2;
		const data = rows.map((row) => {
			const ref = sign.mark + ' ' + sign.sha256;
			const level = rank(row.item);
			const code = scriptText(row.scripts);
			const withCode = (text) => (code ? text + '\n\nAutomation scripts\n' + code : text);
			if (kind === 'excel')
				return [
					row.item.id,
					row.item.layer,
					row.item.title,
					row.parts.step,
					row.parts.expected,
					row.frameworks,
					sign.mark,
					sign.sha256,
				].concat(scriptCols.map((fw) => (row.scripts.find((one) => one.framework === fw) || { code: '' }).code));
			if (kind === 'testrail')
				return [
					row.item.title,
					row.item.layer,
					'Test Case (Text)',
					'Other',
					['High', 'Medium', 'Low'][level],
					row.parts.step,
					row.parts.expected,
					ref,
					code,
				];
			if (kind === 'xray')
				return [
					row.item.id,
					'Test',
					row.item.title,
					row.item.layer,
					'Manual',
					row.parts.step,
					'',
					row.parts.expected,
					ref,
					code,
				];
			if (kind === 'zephyr')
				return [
					row.item.title,
					'Draft',
					['High', 'Normal', 'Low'][level],
					row.parts.expected,
					'Proposed from a public analysis. Not executed.',
					row.item.layer,
					ref,
					row.parts.step,
					row.parts.expected,
					code,
				];
			if (kind === 'jira')
				return [
					'Task',
					row.item.title,
					withCode(
						row.item.id + ' · ' + row.item.layer + '\n' + row.parts.step + '\n' + row.parts.expected + '\n' + ref
					),
					['High', 'Medium', 'Low'][level],
					'QA-lab',
				];
			if (kind === 'azure')
				return [
					'Test Case',
					row.item.title,
					'1',
					row.parts.step,
					row.parts.expected,
					String(level + 1),
					'Design',
					ref,
					code,
				];
			return [
				row.item.title,
				withCode(row.item.id + ' · ' + row.parts.step + '\n' + row.parts.expected + '\n' + ref),
				'General',
				['major', 'minor', 'trivial'][level],
			];
		});
		const ext = kind === 'excel' ? 'csv' : 'csv';
		download('qa-lab-' + kind + '-' + id + '.' + ext, toCsv(table, data), 'text/csv');
	}

	function paintCaseLayers() {
		const counts = layerCounts(current && current.report);
		const host = document.getElementById('case-layers');
		const names = CASE_LAYERS.filter((name) => counts[name]);
		host.innerHTML = names
			.map(
				(name) =>
					'<label><span><input type="checkbox" name="case-layer" value="' +
					esc(name) +
					'" checked> ' +
					esc(layerName(name)) +
					'</span><small>' +
					counts[name] +
					'</small></label>'
			)
			.join('');
		const all = document.getElementById('case-select-all');
		all.checked = names.length > 0;
		all.disabled = !names.length;
		document.getElementById('case-export-error').textContent = names.length
			? ''
			: 'This report has no cases to export.';
		paintCaseCount();
	}

	function paintCaseCount() {
		const layers = new Set(chosenLayers());
		const total = ((current && current.report && current.report.cases) || []).filter((item) =>
			layers.has(item.layer)
		).length;
		const line = document.getElementById('case-export-count');
		line.textContent = total
			? total + (total === 1 ? ' test case in this selection.' : ' test cases in this selection.')
			: 'Choose at least one kind.';
	}

	function openCaseExport() {
		if (!current || !current.report) return;
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_cases', 'URL Review', 'open');
		paintCaseLayers();
		caseExport.hidden = false;
	}

	function chosenLayers() {
		return [...document.querySelectorAll('#case-layers input:checked')].map((box) => box.value);
	}

	document.getElementById('case-select-all').addEventListener('change', () => {
		const on = document.getElementById('case-select-all').checked;
		document.querySelectorAll('#case-layers input').forEach((box) => {
			box.checked = on;
		});
		paintCaseCount();
	});
	document.getElementById('case-layers').addEventListener('change', () => {
		const boxes = [...document.querySelectorAll('#case-layers input')];
		document.getElementById('case-select-all').checked = boxes.length > 0 && boxes.every((box) => box.checked);
		paintCaseCount();
	});
	document.getElementById('alarm-open').addEventListener('click', () => {
		if (!current || !current.report) return;
		const alerts = current.report.alerts || [];
		if (!alerts.length) return;
		if (current.paid === true || current.free === true || alertsOpen(current.report.id)) {
			paintAlarm(current.report, true);
			return;
		}
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_alerts', 'URL Review', String(alerts.length));
		openReportPay();
	});
	document.getElementById('credential-open').addEventListener('click', () => {
		if (!current || !current.report) return;
		if (current.free === true || credentialOpen(current.report.id)) {
			paintCredential(current);
			return;
		}
		try {
			sessionStorage.setItem(
				'qa-review-credential',
				JSON.stringify({
					reportId: current.report.id,
					paid: false,
					report: current.report,
					frameworks: current.frameworks || [],
					reasonCode: 'credentials',
				})
			);
		} catch (error) {
			setStatus('This browser could not keep the report for the payment page.', true);
			return;
		}
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_credentials', 'URL Review', 'open');
		location.href = payPage() + '?purpose=credentials&reportId=' + encodeURIComponent(current.report.id);
	});
	document.getElementById('case-export-open').addEventListener('click', openCaseExport);
	document.getElementById('case-export-close').addEventListener('click', () => {
		caseExport.hidden = true;
	});
	document.getElementById('case-export-go').addEventListener('click', () => {
		const layers = chosenLayers();
		const error = document.getElementById('case-export-error');
		if (!layers.length) {
			error.textContent = 'Choose at least one kind.';
			return;
		}
		const bought = current && Array.isArray(current.addonLayers) ? current.addonLayers : [];
		if (
			current &&
			(current.paid === true || current.free === true || layers.every((name) => bought.indexOf(name) !== -1))
		) {
			caseExport.hidden = true;
			openCaseFormats({ report: current.report, layers });
			return;
		}
		if (window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_cases', 'URL Review', String(layers.length));
		caseExport.hidden = true;
		openReportPay();
	});

	const FORMAT_CHOICES = [
		['scripts', 'Automation scripts', 'A ZIP with one suite per chosen framework, ready to edit and run'],
		['excel', 'Excel', 'A CSV workbook Excel can open'],
		['testrail', 'TestRail', 'CSV for a text test-case import'],
		['xray', 'Xray', 'CSV of Test issues for Jira'],
		['zephyr', 'Zephyr Scale', 'CSV with folder, step, and expected result'],
		['jira', 'Jira', 'CSV of tasks a project can import'],
		['azure', 'Azure Test Plans', 'CSV of test cases'],
		['mantis', 'MantisBT', 'CSV of issues'],
		['json', 'JSON', 'One object, with the signature'],
		['text', 'Text', 'A readable list'],
		['pdf', 'Print or save as PDF', 'Opens the browser print dialog'],
	];

	function openCaseFormats(saved) {
		const sign = signOf(saved.report);
		document.getElementById('case-sign').textContent = sign.mark + '\n' + sign.sha256;
		document.getElementById('case-format-list').innerHTML = FORMAT_CHOICES.map(
			(item) =>
				'<button type="button" data-format="' +
				item[0] +
				'"><b>' +
				item[1] +
				'</b><span>' +
				item[2] +
				'</span></button>'
		).join('');
		caseFormats.hidden = false;
		caseFormats.dataset.layers = (saved.layers || []).join('|');
	}

	document.getElementById('case-format-close').addEventListener('click', () => {
		caseFormats.hidden = true;
	});
	document.getElementById('case-format-list').addEventListener('click', (event) => {
		const button = event.target.closest('button[data-format]');
		if (!button || !current || !current.report) return;
		const layers = (caseFormats.dataset.layers || '').split('|').filter(Boolean);
		exportFile(current.report, layers, button.getAttribute('data-format'));
	});

	const caseFlag = new URLSearchParams(location.search).get('caseExport');
	if (caseFlag === '1') {
		const restore = () => {
			let saved = null;
			try {
				saved = JSON.parse(sessionStorage.getItem(EXPORT_KEY) || 'null');
			} catch (error) {
				saved = null;
			}
			if (!saved || !saved.paid || !saved.report) return;
			liveId = saved.report.id;
			current = { report: saved.report, frameworks: saved.frameworks || [], paid: false };
			render(current);
			openCaseFormats(saved);
		};
		restore();
	}

	function restorePaid(flag, key, mark) {
		if (new URLSearchParams(location.search).get(flag) !== '1') return;
		const apply = () => {
			let saved = null;
			try {
				saved = JSON.parse(sessionStorage.getItem(key) || 'null');
			} catch (error) {
				saved = null;
			}
			if (!saved || !saved.paid || !saved.report) return;
			liveId = saved.report.id;
			current = {
				report: saved.report,
				frameworks: saved.frameworks || [],
				paid: false,
				reasonCode: saved.reasonCode || '',
			};
			render(current);
			if (mark) mark();
		};
		apply();
	}
	restorePaid('alerts', 'qa-review-alerts');
	restorePaid('credentialRun', 'qa-review-credential');
	restorePaid('localFixpack', LOCAL_FIXPACK_KEY, () => {
		if (current && current.report) paintLocalFixPack(current.report, true);
	});
	restorePaid('fixlist', FIXLIST_KEY, () => {
		setStatus(
			'The fix list is paid. Scores and findings are open below; the cases stay blurred until the full report is paid.',
			false
		);
		// A preview carries frosted findings, so the server sends them again now that the fix list is recorded.
		if (current && current.report && current.report.preview) reopenFixList(current.report.id);
	});
	restorePaid('compareRun', COMPARE_KEY, () => {
		const saved = savedCompare();
		const left = saved ? (saved.queue || []).length : 0;
		if (saved)
			setStatus(left ? cc.t('runPaidMore', { url: saved.url, n: left }) : cc.t('runPaid', { url: saved.url }), false);
	});
	document.getElementById('compare-go').addEventListener('click', startCompare);
	document.getElementById('compare-add').addEventListener('click', () => {
		const row = compareMore().find((item) => item.hidden);
		if (!row) return;
		row.hidden = false;
		syncCompareAdd();
		row.querySelector('input').focus();
	});
	compareMore().forEach((row) =>
		row.querySelector('.compare-remove').addEventListener('click', () => {
			const kept = compareInputs()
				.filter((input) => !input.closest('[data-compare-more][hidden]') && !row.contains(input))
				.map((input) => input.value.trim());
			fillCompareBoxes(kept);
			const open = compareMore().filter((item) => !item.hidden);
			(open.length ? open[open.length - 1].querySelector('input') : document.getElementById('compare-add')).focus();
		})
	);
	document.getElementById('compare-back').addEventListener('click', backToReport);
	document.getElementById('compare-stop').addEventListener('click', (event) => {
		if (!activeRun || stopBtn.disabled) return;
		event.currentTarget.disabled = true;
		document.getElementById('compare-running-text').textContent = cc.t('runStopping');
		stopBtn.click();
	});
	if (window.QAReviewBatch) {
		QAReviewBatch.currentReport = () => (current && current.report ? current.report : null);
		const batchStop = document.getElementById('batch-stop');
		if (batchStop)
			batchStop.addEventListener('click', () => {
				if (batchPool) stopBtn.click();
			});
		const batchCompare = document.getElementById('batch-save-compare');
		if (batchCompare) batchCompare.addEventListener('click', saveBatchComparison);
		const batchRollup = document.getElementById('batch-agency-rollup');
		if (batchRollup) batchRollup.addEventListener('click', downloadBatchAgencyRollup);
	}
	const batchParam = new URLSearchParams(location.search).get('batch');
	if (batchParam) {
		const openBatch = () => openSavedBatch(batchParam);
		if (signedIn()) openBatch();
		else if (window.ReviewAuth)
			ReviewAuth.onChange((on) => {
				if (on) openBatch();
			});
	} else if (window.QAReviewBatch && QAReviewBatch.rememberedId() && signedIn()) {
		openSavedBatch(QAReviewBatch.rememberedId());
	}
	compareInputs().forEach((compareInput) => {
		compareInput.addEventListener('input', () => {
			const next = compareInput.value.replace(/^\s*https?:\/\//i, '').replace(/^\/+/, '');
			if (next !== compareInput.value) compareInput.value = next;
		});
		compareInput.addEventListener('keydown', (event) => {
			// Enter on a highlighted suggestion picks it (js/url-suggest.js) instead of starting the run.
			if (event.key !== 'Enter' || event.defaultPrevented || compareInput.hasAttribute('aria-activedescendant')) return;
			event.preventDefault();
			startCompare();
		});
	});

	const WIRE_CLIPS = [
		'assets/wire/scan.mp4',
		'assets/wire/bars.mp4',
		'assets/wire/orbit.mp4',
		'assets/wire/moon.mp4',
		'assets/wire/pulse.mp4',
		'assets/wire/drift.mp4',
		'assets/wire/mesh.mp4',
		'assets/wire/ring.mp4',
	];
	let wireItems = [];
	let wireAt = 0;
	function wireMarkup(items, clipStart) {
		return items
			.map(
				(item, index) =>
					'<a class="wire-item" href="' +
					esc(item.href) +
					'"' +
					(item.lang ? ' lang="' + item.lang + '" translate="no"' : '') +
					' target="_blank" rel="noopener noreferrer"><video class="wire-art" muted loop playsinline autoplay preload="auto" src="' +
					esc(WIRE_CLIPS[(clipStart + index) % WIRE_CLIPS.length]) +
					'"></video><span><strong>' +
					esc(item.title) +
					'</strong><small>' +
					esc(item.meta) +
					'</small></span></a>'
			)
			.join('');
	}
	let wireKey = '';
	function paintWireRows() {
		const rows = wire.querySelectorAll('.wire-row');
		const waiting = [
			{
				href: location.pathname.split('/').pop() || 'qa-review.html',
				title: rc.t('wireWaiting'),
				meta: rc.t('wireNone'),
				lang: rc.english ? '' : rc.lang,
			},
		];
		const source = wireItems.length ? wireItems : waiting;
		wire.classList.toggle('wire-empty', !wireItems.length);
		const key = source.map((item) => item.href + '|' + item.title).join('\n') + '@' + wire.clientWidth;
		if (key === wireKey) return;
		wireKey = key;
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		rows.forEach((row, rowIndex) => {
			const track = row.querySelector('.wire-track');
			const slice = source.filter((item, index) => index % rows.length === rowIndex);
			const shown = slice.length ? slice : source.slice(0, 1);
			track.classList.remove('run');
			track.innerHTML = '<div class="wire-set">' + wireMarkup(shown, rowIndex * 3) + '</div>';
			const set = track.firstChild;
			const unit = set.innerHTML;
			for (let i = 0; i < 12 && set.scrollWidth < row.clientWidth; i++) set.insertAdjacentHTML('beforeend', unit);
			if (!reduced) track.appendChild(set.cloneNode(true)).setAttribute('aria-hidden', 'true');
			track.querySelectorAll('[aria-hidden="true"] a').forEach((link) => {
				link.tabIndex = -1;
			});
			track.querySelectorAll('video').forEach((video) => {
				video.play().catch(() => {});
			});
			if (reduced) return;
			track.style.animationDuration = Math.max(20, set.scrollWidth / 42).toFixed(1) + 's';
			track.getBoundingClientRect();
			track.classList.add('run');
		});
		const lang = window.SiteI18n && SiteI18n.current ? SiteI18n.current() : 'en';
		if (lang && lang !== 'en' && window.SiteI18n && SiteI18n.refreshTranslation) SiteI18n.refreshTranslation();
	}
	async function connectionPlace() {
		const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
		const timer = setTimeout(() => {
			if (controller) controller.abort();
		}, 2200);
		try {
			const response = await fetch('https://ipwho.is/', { signal: controller ? controller.signal : undefined });
			if (!response.ok) return { country: '', city: '' };
			const data = await response.json();
			if (!data || !data.success) return { country: '', city: '' };
			return {
				country: /^[A-Za-z]{2}$/.test(data.country_code || '') ? data.country_code.toUpperCase() : '',
				city: String(data.city || '').slice(0, 40),
			};
		} catch (error) {
			return { country: '', city: '' };
		} finally {
			clearTimeout(timer);
		}
	}
	async function loadWire() {
		const place = await connectionPlace();
		const lang = window.SiteI18n && SiteI18n.current ? SiteI18n.current() : 'en';
		const params = new URLSearchParams();
		if (place.country) params.set('country', place.country);
		if (place.city) params.set('city', place.city);
		params.set('lang', lang || 'en');
		try {
			const response = await fetch(endpoint() + '/news?' + params.toString());
			if (!response.ok) return;
			const body = await response.json();
			if (!body || !Array.isArray(body.items) || !body.items.length) return;
			wireItems = body.items;
			wireAt = Date.now();
			if (body.countryName) wire.setAttribute('aria-label', 'News from ' + body.countryName);
			paintWireRows();
		} catch (error) {
			if (!wireItems.length) paintWireRows();
		}
	}
	const wire = document.querySelector('.wire');
	if (wire) {
		wire.addEventListener('click', (event) => {
			const link = event.target.closest && event.target.closest('a');
			if (!link || !window.SiteAnalytics) return;
			let host = '';
			try {
				host = new URL(link.href).hostname;
			} catch (error) {
				host = '';
			}
			SiteAnalytics.trackEvent('qa_review_news', 'URL Review', host || 'headline');
		});
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		paintWireRows();
		if (!reduced) {
			wire.addEventListener('animationiteration', (event) => {
				if (event.target.classList.contains('wire-track') && Date.now() - wireAt > 3 * 60 * 1000) {
					wireAt = Date.now();
					loadWire();
				}
			});
		}
		let wireResize = 0;
		window.addEventListener('resize', () => {
			clearTimeout(wireResize);
			wireResize = setTimeout(paintWireRows, 250);
		});
		loadWire();
		if (window.SiteI18n && SiteI18n.follow) SiteI18n.follow(() => loadWire());
		if (reduced) window.setInterval(loadWire, 3 * 60 * 1000);
	}

	function liveCount(factId, countId) {
		const fact = document.getElementById(factId);
		const count = document.getElementById(countId);
		if (!fact || !count) return null;
		let shown = 0;
		let frame = 0;
		return function paint(target) {
			if (!target) return;
			fact.hidden = false;
			const lang = window.SiteI18n && SiteI18n.current ? SiteI18n.current() : 'en';
			const format = (value) => Math.round(value).toLocaleString(lang || 'en');
			cancelAnimationFrame(frame);
			if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || target <= shown) {
				shown = target;
				count.textContent = format(target);
				return;
			}
			const from = shown;
			const start = performance.now();
			const duration = from ? 900 : 1600;
			const step = (now) => {
				const t = Math.min(1, (now - start) / duration);
				shown = from + (target - from) * (1 - Math.pow(1 - t, 3));
				count.textContent = format(shown);
				if (t < 1) frame = requestAnimationFrame(step);
				else shown = target;
			};
			frame = requestAnimationFrame(step);
		};
	}
	const paintPages = liveCount('reviewed-fact', 'reviewed-count');
	const paintReviews = liveCount('reviews-fact', 'reviews-count');
	async function loadReviewed() {
		if (document.hidden) return;
		try {
			const response = await fetch(endpoint() + '/stats');
			if (!response.ok) return;
			const body = await response.json();
			if (paintPages) paintPages(Number(body && body.pages) || 0);
			if (paintReviews) paintReviews(Number(body && body.reviews) || 0);
		} catch (error) {
			return;
		}
	}
	if (paintPages || paintReviews) {
		loadReviewed();
		window.setInterval(loadReviewed, 2 * 60 * 1000);
	}

	// After Starter checkout (#4650), resume soft unlock → terms → OAuth → full crawl.
	try {
		const params = new URLSearchParams(location.search || '');
		if (params.get('softUnlock') === '1' || sessionStorage.getItem(SOFT_UNLOCK_KEY)) {
			window.setTimeout(() => resumeSoftUnlockAfterPay(), 400);
		}
	} catch (error) {
		/* ignore */
	}

	// Report an issue (#4877): structured packet for Jarvis / Cursor.
	if (window.IssueReport) {
		IssueReport.installQaLab({
			getContext: () => {
				const who = window.ReviewAuth && ReviewAuth.who ? ReviewAuth.who() : { name: '', email: '' };
				const proof = window.ReviewAuth && ReviewAuth.proof ? ReviewAuth.proof() : {};
				return {
					surface: 'qa-lab',
					category: 'review',
					signedIn: signedIn(),
					name: who.name || (name && name.value) || '',
					email: who.email || (email && email.value) || '',
					uid: '',
					provider: '',
					deviceId: deviceId(),
					pageUrl: location.href.split('#')[0],
					route: location.pathname,
					lang: document.documentElement.lang || 'en',
					reviewId: (proof && proof.session) || '',
					lastError: (status && status.classList.contains('bad') && status.textContent) || '',
				};
			},
		});
	}
})();
