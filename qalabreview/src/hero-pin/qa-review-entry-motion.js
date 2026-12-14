/* Entry soft-gate motion (#4442 / #5157): rotating localized pitches + fixed 2-line lede.
   3D stays on existing Three.js hero (Gemini option A + feature tabs). Additive. */
(function (global) {
	'use strict';

	const INTERVAL_MS = 5200;
	const FADE_MS = 900;
	const LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];

	const TOGGLE = {
		en: ['Read more', 'Read less'],
		es: ['Leer más', 'Leer menos'],
		pt: ['Ler mais', 'Ler menos'],
		de: ['Mehr lesen', 'Weniger'],
		fr: ['Lire la suite', 'Réduire'],
		it: ['Leggi di più', 'Mostra meno'],
	};

	/* Fallback EN bank (24). Prefer global.QAReviewEntryPhrases.BY_LANG when present. */
	const PHRASES_EN = [
		{
			brand: 'QA-lab URL Review',
			lines: ['Find the leaks,', 'breaks and blocks', 'before customers', 'or regulators do.'],
			em: 1,
			lede: 'Deeper than most checkers: phishing and malware lists, hacked-site signs, lookalike domains, and every host your pages load. Fixed-price fixes, then a free re-review.',
		},
		{
			brand: 'Safe · Fast · Clear',
			lines: ['See the cracks', 'before the breach', 'makes the news.'],
			em: 1,
			lede: 'Web Risk, PageSpeed, and host lookalikes on the first public page — soft preview scores and the top finding with no account.',
		},
		{
			brand: 'One address to begin',
			lines: ['Paste a URL.', 'Watch the lab', 'try the page.'],
			em: 2,
			lede: 'Lab Tries runs while you wait. Soft preview gifts real scores and the top finding. Sign in only when you unlock a full site audit.',
		},
		{
			brand: 'Fix · then re-review',
			lines: ['We find it.', 'We can fix it', 'at a fixed price.'],
			em: 0,
			lede: 'Fixed-price remediation, then a free re-review so the report stays honest. If the first run cannot finish, we keep trying and email your report.',
		},
		{
			brand: 'Unlock when ready',
			lines: ['Scores first.', 'Full audit when', 'you need the seal.'],
			em: 0,
			lede: 'Sign in only to unlock print, share, export, and the full site audit — not to start the soft preview.',
		},
		{
			brand: 'GEO · AI ready',
			lines: ['Make pages legible', 'to humans, bots,', 'and LLMs.'],
			em: 2,
			lede: 'Check GEO signals, llms.txt, WebMCP, and IndexNow crawl health beside classic SEO — so AI search and crawlers can actually read you.',
		},
		{
			brand: 'AX tree · a11y',
			lines: ['Beyond color checks.', 'Inspect the real', 'accessibility tree.'],
			em: 2,
			lede: 'axe-core plus live AX-tree roles, focus order, and keyboard traps — findings you can re-test after every fix.',
		},
		{
			brand: 'Carbon · lighter pages',
			lines: ['Faster pages.', 'Lighter footprint.', 'Verified badge.'],
			em: 1,
			lede: 'Measure transfer weight and CO₂ per view, then show a carbon estimate clients can trust in the live report.',
		},
		{
			brand: 'Cyber watch',
			lines: ['Keep watching', 'after the report', 'is shared.'],
			em: 0,
			lede: 'Site watch and cyber watch lanes catch SSL drift, threat-list hits, and lookalikes — without enterprise bloat.',
		},
		{
			brand: 'Delisting help',
			lines: ['Listed by mistake?', 'We help clear', 'the threat ledgers.'],
			em: 0,
			lede: 'When phishing or malware lists snag a clean site, get evidence-ready notes and a path toward delisting help.',
		},
		{
			brand: 'Live Reports',
			lines: ['Real sites.', 'Real analyses.', 'Open any report.'],
			em: 1,
			lede: 'Browse live public reviews across sectors, share a link, and show clients what the same lab finds on their stack.',
		},
		{
			brand: '20 frameworks',
			lines: ['One URL in.', 'Tests out', 'in frameworks you know.'],
			em: 2,
			lede: 'Proposed cases land in Playwright, Cypress, Selenium, and more — ranked selectors, not brittle CSS guesswork.',
		},
		{
			brand: 'IndexNow · crawl',
			lines: ['Catch crawl blocks', 'and IndexNow misses', 'before launch day.'],
			em: 1,
			lede: 'Robots, canonicals, sitemaps, and IndexNow pings — so new pages hit search on schedule after a fix.',
		},
		{
			brand: 'Fix desk',
			lines: ['Findings to patches,', 'not eighty-page', 'PDF dumps.'],
			em: 0,
			lede: 'Developer-ready fix packs: headers, meta, and DOM patches you can drop in — then re-review free.',
		},
		{
			brand: 'Book 15 minutes',
			lines: ['Need a human', 'on the findings?', 'Book a short call.'],
			em: 2,
			lede: 'Agenda a 15-minute intro when soft scores are not enough — same product language, six locales.',
		},
		{
			brand: 'Headers · edge',
			lines: ['Harden CSP, HSTS,', 'and TLS posture', 'in one pass.'],
			em: 0,
			lede: 'Public-header scans plus concrete snippets for Nginx, Cloudflare, or your edge — before auditors ask.',
		},
		{
			brand: 'Soft preview',
			lines: ['Paste.', 'Preview scores.', 'Unlock when ready.'],
			em: 1,
			lede: 'No account to start. Soft preview shows real scores and the top finding; sign in only for the full seal.',
		},
		{
			brand: 'Evidence ready',
			lines: ['Proof for owners,', 'auditors, and', 'the next board ask.'],
			em: 0,
			lede: 'Evidence-minded outputs — control maps, owner-proof notes, and shareable report links without theatre.',
		},
		{
			brand: 'Lookalikes · hosts',
			lines: ['Every host you load', 'and the twins', 'that impersonate you.'],
			em: 2,
			lede: 'Lookalike domains, linked hosts, and spam blocklists — mapped so brand abuse cannot hide in the graph.',
		},
		{
			brand: 'Was it targeted?',
			lines: ['Attack sources', 'and exploit feeds', 'on the same run.'],
			em: 1,
			lede: 'Optional attack-source checks compare the site to public exploit and threat feeds — kept in your report, never a Live Report.',
		},
		{
			brand: 'Consent · privacy',
			lines: ['Prove consent paths', 'and privacy headers', 'before the complaint.'],
			em: 1,
			lede: 'Consent proof smells and public privacy headers — so the review matches what regulators actually open.',
		},
		{
			brand: 'Agency handoff',
			lines: ['Client-ready QA', 'from a single', 'public link.'],
			em: 0,
			lede: 'Soft scores, live report links, carbon badge, and booking — built for agencies that pitch with evidence.',
		},
		{
			brand: 'Staging safe',
			lines: ['Probe staging', 'without treating it', 'like production fame.'],
			em: 1,
			lede: 'Mark staging or pre-prod so the lab stays careful — still real checks, without accidental Live Report fame.',
		},
		{
			brand: 'Paste · Patch · Ship',
			lines: ['Paste the URL.', 'Patch what breaks.', 'Ship with proof.'],
			em: 1,
			lede: 'Instant soft scores, deep AX and security traces, fix packs, and a free re-review when the work is done.',
		},
	];

	function resolveLang(doc) {
		const d = doc || global.document;
		const htmlLang = String((d && d.documentElement && d.documentElement.lang) || '')
			.slice(0, 2)
			.toLowerCase();
		if (LANGS.includes(htmlLang)) return htmlLang;
		const path = String((d && d.location && d.location.pathname) || '');
		const m = path.match(/qa-review-([a-z]{2})/i);
		if (m && LANGS.includes(m[1].toLowerCase())) return m[1].toLowerCase();
		return 'en';
	}

	function bankFor(lang) {
		const pack = global.QAReviewEntryPhrases;
		if (pack && pack.BY_LANG && Array.isArray(pack.BY_LANG[lang]) && pack.BY_LANG[lang].length) {
			return pack.BY_LANG[lang];
		}
		if (pack && pack.BY_LANG && Array.isArray(pack.BY_LANG.en)) return pack.BY_LANG.en;
		return PHRASES_EN;
	}

	function toggleFor(lang) {
		const pack = global.QAReviewEntryPhrases;
		if (pack && pack.TOGGLE && pack.TOGGLE[lang]) return pack.TOGGLE[lang];
		return TOGGLE[lang] || TOGGLE.en;
	}

	function shuffle(arr) {
		const a = arr.slice();
		for (let i = a.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			const t = a[i];
			a[i] = a[j];
			a[j] = t;
		}
		return a;
	}

	function reduceMotion() {
		return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	}

	function linesHtml(p) {
		return p.lines
			.map(function (line, i) {
				const cls = i === p.em ? ' class="display-em"' : '';
				return '<span' + cls + '>' + line + '</span>';
			})
			.join('');
	}

	function wrapLede(ledeEl, lang) {
		if (!ledeEl || ledeEl.closest('.lede-slot')) return ledeEl.closest('.lede-slot');
		const labels = toggleFor(lang);
		const slot = document.createElement('div');
		slot.className = 'lede-slot';
		const surface = document.createElement('div');
		surface.className = 'lede-surface';
		const text = document.createElement('p');
		text.className = 'lede lede-text';
		text.textContent = ledeEl.textContent;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'lede-toggle';
		btn.dataset.moreLabel = labels[0];
		btn.dataset.lessLabel = labels[1];
		btn.textContent = labels[0];
		btn.setAttribute('aria-expanded', 'false');
		surface.appendChild(text);
		surface.appendChild(btn);
		slot.appendChild(surface);
		ledeEl.replaceWith(slot);

		function measure() {
			const was = slot.classList.contains('is-expanded');
			if (was) slot.classList.remove('is-expanded');
			const overflow = text.scrollHeight > text.clientHeight + 1;
			slot.classList.toggle('has-overflow', overflow);
			btn.hidden = !overflow;
			if (was && overflow) slot.classList.add('is-expanded');
			btn.setAttribute('aria-expanded', slot.classList.contains('is-expanded') ? 'true' : 'false');
			btn.textContent = slot.classList.contains('is-expanded') ? btn.dataset.lessLabel : btn.dataset.moreLabel;
		}

		btn.addEventListener('click', function (e) {
			e.stopPropagation();
			const open = slot.classList.toggle('is-expanded');
			btn.setAttribute('aria-expanded', open ? 'true' : 'false');
			btn.textContent = open ? btn.dataset.lessLabel : btn.dataset.moreLabel;
		});

		document.addEventListener('click', function (e) {
			if (!slot.contains(e.target) && slot.classList.contains('is-expanded')) {
				slot.classList.remove('is-expanded');
				btn.setAttribute('aria-expanded', 'false');
				btn.textContent = btn.dataset.moreLabel;
			}
		});

		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && slot.classList.contains('is-expanded')) {
				slot.classList.remove('is-expanded');
				btn.setAttribute('aria-expanded', 'false');
				btn.textContent = btn.dataset.moreLabel;
			}
		});

		if (typeof ResizeObserver === 'function') {
			new ResizeObserver(measure).observe(slot);
		}
		if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
		global.setTimeout(measure, 0);
		slot._measure = measure;
		slot._text = text;
		return slot;
	}

	function boot(root) {
		const doc = root || document;
		const stage = doc.querySelector('section.stage');
		const title = doc.getElementById('studio-title');
		const eyebrow = stage && stage.querySelector('.stage-copy .eyebrow');
		let lede = stage && stage.querySelector('.stage-copy .lede');
		if (!stage || !title) return null;

		const lang = resolveLang(doc);
		stage.classList.add('entry-motion');
		stage.dataset.entryLang = lang;

		const source = bankFor(lang);
		let order = shuffle(
			source.map(function (_, i) {
				return i;
			})
		);
		let cursor = 0;

		const ledeSlot = wrapLede(lede, lang);
		const ledeText = (ledeSlot && ledeSlot._text) || (stage && stage.querySelector('.lede-text'));

		let dots = stage.querySelector('.entry-phrase-dots');
		if (!dots) {
			dots = document.createElement('div');
			dots.className = 'entry-phrase-dots';
			dots.setAttribute('role', 'tablist');
			dots.setAttribute('aria-label', 'Hero phrases');
			title.insertAdjacentElement('afterend', dots);
		}
		dots.innerHTML = '';
		/* Cap visible dots; many phrases → scrub via timer / random, not 24 dots. */
		const DOT_CAP = Math.min(8, source.length);
		for (let i = 0; i < DOT_CAP; i++) {
			const btn = document.createElement('button');
			btn.type = 'button';
			btn.setAttribute('role', 'tab');
			btn.setAttribute('aria-label', 'Phrase set ' + (i + 1));
			btn.addEventListener('click', function () {
				cursor = i % order.length;
				paint(true);
				arm();
			});
			dots.appendChild(btn);
		}

		let timer = null;
		let busy = false;

		function syncDots() {
			const on = cursor % DOT_CAP;
			Array.prototype.forEach.call(dots.children, function (dot, i) {
				dot.classList.toggle('on', i === on);
				dot.setAttribute('aria-selected', i === on ? 'true' : 'false');
			});
		}

		function currentPhrase() {
			return source[order[cursor % order.length]];
		}

		function applyChrome(p) {
			if (eyebrow) eyebrow.textContent = p.brand;
			if (ledeText) {
				ledeText.textContent = p.lede;
				if (ledeSlot) {
					ledeSlot.classList.remove('is-expanded');
					if (ledeSlot._measure) ledeSlot._measure();
				}
			}
		}

		function paint(animate) {
			if (busy && animate) return;
			const p = currentPhrase();
			syncDots();

			if (!animate || reduceMotion()) {
				title.innerHTML = linesHtml(p);
				title.classList.remove('is-out');
				title.classList.add('is-in');
				if (eyebrow) eyebrow.classList.remove('entry-fade');
				if (ledeSlot) ledeSlot.classList.remove('entry-fade');
				applyChrome(p);
				return;
			}

			busy = true;
			if (eyebrow) eyebrow.classList.add('entry-fade');
			if (ledeSlot) ledeSlot.classList.add('entry-fade');
			title.classList.remove('is-in');
			title.classList.add('is-out');

			global.setTimeout(function () {
				title.innerHTML = linesHtml(p);
				applyChrome(p);
				title.classList.remove('is-out');
				void title.offsetWidth;
				title.classList.add('is-in');
				if (eyebrow) eyebrow.classList.remove('entry-fade');
				if (ledeSlot) ledeSlot.classList.remove('entry-fade');
				busy = false;
			}, FADE_MS);
		}

		function next() {
			cursor = (cursor + 1) % order.length;
			if (cursor === 0)
				order = shuffle(
					source.map(function (_, i) {
						return i;
					})
				);
			paint(true);
		}

		function arm() {
			global.clearInterval(timer);
			if (reduceMotion()) return;
			timer = global.setInterval(next, INTERVAL_MS);
		}

		title.classList.add('entry-phrase');
		/* Start on a random phrase so reloads feel fresh. */
		cursor = Math.floor(Math.random() * order.length);
		paint(false);
		arm();

		const api = {
			lang: lang,
			phrases: source,
			paint: function (i, animate) {
				if (typeof i === 'number') cursor = i % order.length;
				paint(!!animate);
			},
			next: next,
			stop: function () {
				global.clearInterval(timer);
			},
			destroy: function () {
				global.clearInterval(timer);
			},
		};
		stage._entryMotion = api;
		return api;
	}

	const api = {
		PHRASES: PHRASES_EN,
		PHRASES_EN: PHRASES_EN,
		INTERVAL_MS: INTERVAL_MS,
		FADE_MS: FADE_MS,
		LANGS: LANGS,
		resolveLang: resolveLang,
		boot: boot,
	};
	global.QAReviewEntryMotion = api;

	function docReady(d) {
		return d && (d.readyState === 'interactive' || d.readyState === 'complete');
	}

	if (docReady(global.document)) boot();
	else
		global.document.addEventListener('DOMContentLoaded', function () {
			boot();
		});

	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
