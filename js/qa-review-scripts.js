/**
 * Turns the proposed cases of a URL review into automation scripts, one suite per framework.
 * Every script is a proposal built from a public analysis: review selectors and budgets before a run.
 */
(function (root) {
	'use strict';

	const ORDER = [
		'Playwright',
		'Cypress',
		'Robot',
		'Selenium',
		'WebdriverIO',
		'CodeceptJS',
		'Selenide',
		'TestNG',
		'Watir',
		'Cucumber',
		'Behave',
		'Reqnroll',
		'Jest',
		'Vitest',
		'Mocha',
		'Appium',
		'Maestro',
		'JMeter',
		'Gatling',
		'k6',
	];
	const LOAD_TOOLS = ['JMeter', 'Gatling', 'k6'];
	const MISSING_PATH = '/qa-lab-missing-page-404';
	const PHONE = { width: 390, height: 844 };
	const TABLET = { width: 768, height: 1024 };

	function oneLine(value) {
		return String(value == null ? '' : value)
			.replace(/\s+/g, ' ')
			.trim();
	}

	function q(value) {
		return JSON.stringify(String(value == null ? '' : value));
	}

	// A rule may name several headers when any one of them satisfies it, such as a frame policy sent as X-Frame-Options or CSP frame-ancestors.
	function headerNames(rule) {
		return [].concat(rule.name);
	}

	function headerLabel(rule) {
		return headerNames(rule).join(' or ');
	}

	function xml(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	function splitWhy(why) {
		const text = oneLine(why);
		const cut = text.indexOf('. ');
		if (cut === -1) return { step: text, expected: 'The page still matches this proposed case.' };
		return { step: text.slice(0, cut + 1), expected: text.slice(cut + 2) };
	}

	// Locator ranking (#3832). Clean-room: the idea that a generated test should find an element the way a person or a
	// screen reader would (role and name, then a test id, then a label, then visible text) and fall back to CSS or XPath
	// last. No code from any outside package. Pure: a plain description of one element in, ranked candidates out.
	const LOCATOR_KINDS = ['role', 'testId', 'label', 'text', 'css', 'xpath'];
	const MAX_TEXT_LOCATOR = 80;
	// Roles that take their accessible name from their own text, so the visible text can stand in for a missing name.
	const NAMED_BY_TEXT = ['link', 'button', 'heading', 'tab', 'menuitem', 'option'];
	// Landmarks (and a heading with a level) are useful without an accessible name — count/attr checks use these a lot.
	const LANDMARK_ROLES = ['main', 'navigation', 'banner', 'contentinfo', 'complementary', 'form', 'search', 'region'];
	const HEADING_LEVEL = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
	const IMPLICIT_ROLES = {
		a: (attrs) => (attrs.href ? 'link' : ''),
		button: () => 'button',
		select: () => 'combobox',
		textarea: () => 'textbox',
		img: () => 'img',
		nav: () => 'navigation',
		main: () => 'main',
		h1: () => 'heading',
		h2: () => 'heading',
		h3: () => 'heading',
		h4: () => 'heading',
		h5: () => 'heading',
		h6: () => 'heading',
		input: (attrs) => {
			const type = String(attrs.type || 'text').toLowerCase();
			if (type === 'checkbox' || type === 'radio') return type;
			if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
			return /^(text|email|search|tel|url|password|number|)$/.test(type) ? 'textbox' : '';
		},
	};

	function implicitRole(tag, attrs) {
		const rule = IMPLICIT_ROLES[String(tag || '').toLowerCase()];
		return rule ? rule(attrs || {}) : '';
	}

	// A role candidate needs a name, or a landmark/heading-level that is useful without one (structural count/attr).
	function roleCandidate(role, name, level) {
		if (!role) return null;
		if (name) return level ? { role, name, level } : { role, name };
		if (role === 'heading' && level) return { role, level };
		if (LANDMARK_ROLES.indexOf(role) !== -1) return { role };
		return null;
	}

	// target: { tag, attrs, role, name, testId, label, text, css, xpath, level, matches }. Every field is optional.
	// matches is how many elements each kind finds on the page, when known: 0 drops the kind, more than 1 demotes it
	// below every kind that is unique, so a unique CSS selector beats an ambiguous role. Order inside each group is the
	// fixed LOCATOR_KINDS order, so the result is the same for the same input.
	function rankLocators(target) {
		const t = target || {};
		const text = oneLine(t.text);
		const role = oneLine(t.role) || implicitRole(t.tag, t.attrs);
		const level = Number(t.level) || HEADING_LEVEL[String(t.tag || '').toLowerCase()] || 0;
		const name = oneLine(t.name) || (NAMED_BY_TEXT.indexOf(role) !== -1 ? text : '');
		const found = {
			role: roleCandidate(role, name, level || undefined),
			testId: oneLine(t.testId) ? { value: oneLine(t.testId) } : null,
			label: oneLine(t.label) ? { value: oneLine(t.label) } : null,
			text: text && text.length <= MAX_TEXT_LOCATOR ? { value: text } : null,
			css: oneLine(t.css) ? { value: oneLine(t.css) } : null,
			xpath: oneLine(t.xpath) ? { value: oneLine(t.xpath) } : null,
		};
		const matches = t.matches || {};
		return LOCATOR_KINDS.filter((kind) => found[kind] && matches[kind] !== 0)
			.map((kind, tier) =>
				Object.assign({ kind, ambiguous: matches[kind] > 1, tier }, found[kind], {
					value: found[kind].value !== undefined ? found[kind].value : found[kind].name,
				})
			)
			.sort((a, b) => Number(a.ambiguous) - Number(b.ambiguous) || a.tier - b.tier)
			.map((candidate, index) => ({
				kind: candidate.kind,
				role: candidate.role,
				name: candidate.name,
				level: candidate.level,
				value: candidate.value,
				ambiguous: candidate.ambiguous,
				rank: index,
			}));
	}

	// One candidate as a Playwright locator expression on `page`.
	function playwrightLocator(candidate) {
		switch (candidate.kind) {
			case 'role': {
				const opts = [];
				if (candidate.name) {
					opts.push('name: ' + q(candidate.name));
					opts.push('exact: true');
				}
				if (candidate.level) opts.push('level: ' + Number(candidate.level));
				return 'page.getByRole(' + q(candidate.role) + (opts.length ? ', { ' + opts.join(', ') + ' }' : '') + ')';
			}
			case 'testId':
				return 'page.getByTestId(' + q(candidate.value) + ')';
			case 'label':
				return 'page.getByLabel(' + q(candidate.value) + ', { exact: true })';
			case 'text':
				return 'page.getByText(' + q(candidate.value) + ', { exact: true })';
			case 'xpath':
				return 'page.locator(' + q('xpath=' + candidate.value) + ')';
			default:
				return 'page.locator(' + q(candidate.value) + ')';
		}
	}

	// Escape a value for use inside a double-quoted CSS attribute selector.
	function cssAttrValue(value) {
		return String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	}

	function elementTag(el) {
		return String((el && el.tagName) || '')
			.toLowerCase()
			.replace(/^#/, '');
	}

	function elementAttrs(el) {
		const attrs = {};
		if (!el || typeof el.getAttribute !== 'function') return attrs;
		['href', 'type', 'alt', 'role', 'aria-label', 'aria-level', 'for', 'id', 'data-testid'].forEach((name) => {
			const value = el.getAttribute(name);
			if (value != null && value !== '') attrs[name] = value;
		});
		return attrs;
	}

	function elementRole(el) {
		const attrs = elementAttrs(el);
		return oneLine(attrs.role) || implicitRole(elementTag(el), attrs);
	}

	function elementText(el) {
		return oneLine((el && (el.textContent || el.innerText)) || '');
	}

	// Accessible name as codegen ranking sees it: aria-label, else own text for named-by-text roles.
	function elementName(el, role) {
		const labelled = oneLine(el && typeof el.getAttribute === 'function' ? el.getAttribute('aria-label') : '');
		if (labelled) return labelled;
		if (NAMED_BY_TEXT.indexOf(role) !== -1) return elementText(el);
		return '';
	}

	function elementHeadingLevel(el) {
		const tagLevel = HEADING_LEVEL[elementTag(el)] || 0;
		if (tagLevel) return tagLevel;
		const aria = Number(el && typeof el.getAttribute === 'function' ? el.getAttribute('aria-level') : 0);
		return aria || 0;
	}

	function safeQueryAll(doc, selector) {
		if (!doc || typeof doc.querySelectorAll !== 'function' || !selector) return null;
		try {
			return Array.prototype.slice.call(doc.querySelectorAll(selector));
		} catch (error) {
			return null;
		}
	}

	// How many elements each locator kind would hit on a live (or jsdom-like) document.
	// XPath is not evaluated: untrusted expressions and document.evaluate are unsafe under CSP / in unit hosts.
	// Kinds we cannot query are omitted so rankLocators keeps its default tier for them.
	function countLocatorMatches(doc, target) {
		const t = target || {};
		const matches = {};
		if (!doc || typeof doc.querySelectorAll !== 'function') return matches;

		const css = oneLine(t.css);
		if (css) {
			const found = safeQueryAll(doc, css);
			if (found) matches.css = found.length;
		}

		const testId = oneLine(t.testId);
		if (testId) {
			const found = safeQueryAll(doc, '[data-testid="' + cssAttrValue(testId) + '"]');
			if (found) matches.testId = found.length;
		}

		const all = safeQueryAll(doc, '*') || [];
		const text = oneLine(t.text);
		const role = oneLine(t.role) || implicitRole(t.tag, t.attrs);
		const level = Number(t.level) || HEADING_LEVEL[String(t.tag || '').toLowerCase()] || 0;
		const name = oneLine(t.name) || (NAMED_BY_TEXT.indexOf(role) !== -1 ? text : '');
		const roleHit = roleCandidate(role, name, level || undefined);

		if (roleHit) {
			matches.role = all.filter((el) => {
				const elRole = elementRole(el);
				if (elRole !== role) return false;
				if (role === 'heading' && level && elementHeadingLevel(el) !== level) return false;
				if (name && elementName(el, elRole) !== name) return false;
				return true;
			}).length;
		}

		if (text && text.length <= MAX_TEXT_LOCATOR) {
			matches.text = all.filter((el) => elementText(el) === text).length;
		}

		const label = oneLine(t.label);
		if (label) {
			const byAria = all.filter((el) => oneLine(el.getAttribute && el.getAttribute('aria-label')) === label);
			const labelNodes = all.filter((el) => elementTag(el) === 'label' && elementText(el) === label);
			const byFor = [];
			labelNodes.forEach((node) => {
				const id = oneLine(node.getAttribute && node.getAttribute('for'));
				if (!id || typeof doc.getElementById !== 'function') return;
				const control = doc.getElementById(id);
				if (control) byFor.push(control);
			});
			const seen = [];
			byAria.concat(byFor).forEach((el) => {
				if (seen.indexOf(el) === -1) seen.push(el);
			});
			matches.label = seen.length;
		}

		return matches;
	}

	// Attach match counts from a live document when the target did not already carry them.
	function withMatchCounts(doc, target) {
		const t = target || {};
		if (!doc || t.matches) return t;
		return Object.assign({}, t, { matches: countLocatorMatches(doc, t) });
	}

	// Copy match counts onto a check so every emitter's rankedLocator(check) sees them without a live doc arg.
	function checkWithMatches(check, doc) {
		if (!check || !doc || check.matches) return check;
		const base = check.kind === 'journey' ? journeyTarget(check) : checkTarget(check);
		const counted = withMatchCounts(doc, base);
		return counted.matches ? Object.assign({}, check, { matches: counted.matches }) : check;
	}

	// The element a journey clicks, as the review saw it: a link with its text, and a test id or aria-label when it had one.
	function journeyTarget(check) {
		return {
			tag: 'a',
			attrs: { href: check.target || true },
			name: check.ariaLabel,
			text: check.text,
			testId: check.testId,
			css: check.selector,
			matches: check.matches,
		};
	}

	// The element a count/attr check looks for: fields on the check, else a few CSS shapes we know (h1…h6, main, nav).
	function checkTarget(check) {
		const c = check || {};
		const css = oneLine(c.selector);
		const target = {
			tag: oneLine(c.tag) || undefined,
			attrs: c.attrs,
			role: oneLine(c.role) || undefined,
			name: c.name || c.ariaLabel,
			testId: c.testId,
			label: c.label,
			text: c.text,
			css: css || undefined,
			xpath: c.xpath,
			matches: c.matches,
			level: Number(c.level) || undefined,
		};
		if (!target.role && !target.tag && css) {
			const heading = /^(h[1-6])(?:\b|$|,)/i.exec(css);
			if (heading) target.tag = heading[1].toLowerCase();
			else if (/(?:^|,\s*)main(?:\s|,|$)/i.test(css) || /\[role=["']main["']\]/i.test(css)) target.role = 'main';
			else if (/(?:^|,\s*)nav(?:\s|,|$)/i.test(css) || /\[role=["']navigation["']\]/i.test(css))
				target.role = 'navigation';
		}
		return target;
	}

	// Best Playwright locator for a check, plus a comment naming the next ones to try.
	// Pass a live (or jsdom-like) document as the second arg to demote ambiguous / drop zero-match kinds.
	function rankedLocator(check, doc) {
		const base = check.kind === 'journey' ? journeyTarget(check) : checkTarget(check);
		const ranked = rankLocators(withMatchCounts(doc, base));
		if (!ranked.length) {
			return { locator: 'page.locator(' + q(check.selector) + ')', fallbacks: '' };
		}
		const spare = ranked.slice(1).map(playwrightLocator);
		return {
			locator: playwrightLocator(ranked[0]),
			fallbacks: spare.length ? '// Fallback locators, best first: ' + spare.join(', ') : '',
		};
	}

	// The element a count/attr check looks for: fields on the check, else a few CSS shapes we know (h1…h6, main, nav).
	function cssQ(value) {
		return '"' + String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
	}

	// Landmark HTML tags that stand in for a role when the framework only speaks CSS.
	const LANDMARK_TAG = {
		main: 'main',
		navigation: 'nav',
		banner: 'header',
		contentinfo: 'footer',
		complementary: 'aside',
		form: 'form',
	};

	// One ranked candidate as a CSS selector. Text/XPath cannot be expressed as CSS — return "".
	function cssLocator(candidate) {
		if (!candidate) return '';
		switch (candidate.kind) {
			case 'role': {
				const role = candidate.role;
				const name = candidate.name;
				const level = Number(candidate.level) || 0;
				if (role === 'heading' && level) {
					const h = 'h' + level;
					const aria = '[role="heading"][aria-level="' + level + '"]';
					if (name) {
						return h + '[aria-label=' + cssQ(name) + '], ' + aria + '[aria-label=' + cssQ(name) + ']';
					}
					return h + ', ' + aria;
				}
				const tag = LANDMARK_TAG[role];
				if (name) {
					const named = '[role=' + cssQ(role) + '][aria-label=' + cssQ(name) + ']';
					return tag ? tag + '[aria-label=' + cssQ(name) + '], ' + named : named;
				}
				if (tag) return tag + ', [role=' + cssQ(role) + ']';
				return '[role=' + cssQ(role) + ']';
			}
			case 'testId':
				return '[data-testid=' + cssQ(candidate.value) + ']';
			case 'label':
				return '[aria-label=' + cssQ(candidate.value) + ']';
			case 'text':
			case 'xpath':
				return '';
			default:
				return oneLine(candidate.value) || '';
		}
	}

	// Best Playwright locator for a check, plus a comment naming the next ones to try.
	function rankedCss(check, mark) {
		const prefix = mark == null ? '//' : mark;
		const ranked = rankLocators(check.kind === 'journey' ? journeyTarget(check) : checkTarget(check));
		const seen = {};
		const cssList = [];
		ranked.forEach((candidate) => {
			const css = cssLocator(candidate);
			if (css && !seen[css]) {
				seen[css] = true;
				cssList.push(css);
			}
		});
		if (!cssList.length) {
			return { selector: check.selector || '', fallbacks: '' };
		}
		const spare = cssList.slice(1);
		return {
			selector: cssList[0],
			fallbacks: spare.length ? prefix + ' Fallback locators, best first: ' + spare.join(', ') : '',
		};
	}

	// The lines that find and click a journey link: the best locator, then a comment naming the next ones to try.
	function journeyLocatorLines(check, doc) {
		const found = rankedLocator(Object.assign({}, check, { kind: 'journey' }), doc);
		return {
			lines: [
				'const link = ' + found.locator + '.first();',
				'const label = ((await link.textContent()) || "").replace(/\\s+/g, " ").trim();',
			],
			fallbacks: found.fallbacks,
		};
	}

	function context(report) {
		let start;
		try {
			start = new URL(report.finalUrl || 'https://' + report.host + '/');
		} catch (error) {
			start = new URL('https://example.com/');
		}
		const startPath = start.pathname + start.search;
		const pages = (report.pages || []).filter((page) => page && page.path && page.status >= 200 && page.status < 400);
		const paths = [];
		pages.forEach((page) => {
			const path = String(page.path).split('#')[0] || '/';
			if (paths.indexOf(path) === -1 && paths.length < 20) paths.push(path);
		});
		if (!paths.length) paths.push(startPath);
		const slow = pages.slice().sort((a, b) => (b.ms || 0) - (a.ms || 0))[0];
		const observed = report.observed || {};
		const insights = report.insights || {};
		const geo = insights.geo || {};
		const registered = (insights.security && insights.security.domain) || {};
		const findings = {};
		(insights.findings || []).forEach((finding) => {
			if (finding && finding.id)
				findings[finding.id] = {
					key: finding.key || '',
					evidence: finding.evidence || '',
					title: (finding.msg && finding.msg.title && finding.msg.title.id) || '',
					cases: finding.cases || [],
				};
		});
		return {
			base: start.origin,
			host: start.host,
			startPath,
			paths,
			slowPath: slow ? String(slow.path).split('#')[0] : startPath,
			entityPath: geo.entityPath || '',
			answerPath: geo.answerPath || '',
			datedPath: geo.datedPath || '',
			scripts: Number(observed.scripts) || 0,
			h1: Array.isArray(observed.h1) && observed.h1[0] ? oneLine(observed.h1[0]) : '',
			domain: registered.domain || start.hostname.replace(/^www\./, ''),
			findings,
			libraries: ((report.browser && report.browser.libraries) || []).filter((lib) => lib && lib.name && lib.version),
			label: 'QA-lab URL Review · ' + (report.staging ? 'STAGING / PRE-PROD · ' : '') + (report.host || start.host),
		};
	}

	function count(path, selector, op, n) {
		return { kind: 'count', path, selector, op, n };
	}

	const AI_BLOCK =
		'^user-agent:\\s*(?:OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|Claude-SearchBot|Claude-User|\\*)\\s*$(?:\\s*^user-agent:[^\\n]*$)*\\s*^disallow:\\s*/\\s*$';
	const MAX_AXE_PAGES = 6;
	const MAX_COOKIE_PAGES = 12;
	const MAX_TITLE_PAGES = 20;
	const TRACKER_WAIT_MS = 5000;

	function pathsOf(item, at, max) {
		const all = [at];
		(item.pages || []).forEach((path) => {
			if (typeof path === 'string' && path && all.indexOf(path) === -1) all.push(path);
		});
		return all.slice(0, max);
	}

	// Cases the review backs with axe-core: an AXE-xx case names its rule; FN-05 and A11Y-04 assert one rule each.
	// A translated case (the sample in each page language) keeps only the rule's Deque address.
	function axeRule(item) {
		const named = /breaking ([a-z0-9-]+) \(|with only the ([a-z0-9-]+) rule|\/rules\/axe\/[\d.]+\/([a-z0-9-]+)/.exec(
			String(item.why || '')
		);
		return named ? named[1] || named[2] || named[3] : '';
	}

	function axeCheck(item, at, rules) {
		return { kind: 'axe', paths: pathsOf(item, at, MAX_AXE_PAGES), rules };
	}

	// The case's own pages first, then the other pages the review analyzed.
	function spread(item, at, ctx, max) {
		const all = pathsOf(item, at, max);
		(ctx.paths || []).forEach((path) => {
			if (all.length < max && all.indexOf(path) === -1) all.push(path);
		});
		return all;
	}

	// An in-page probe from PROBES, run on each path with a list of strings.
	function probe(name, paths, args) {
		return { kind: 'probe', probe: name, paths, args };
	}

	// DNS answers read through Google's DNS-over-HTTPS JSON API, so every framework can check a record with its HTTP client.
	function dnsText(name, pattern) {
		return {
			kind: 'text',
			url: 'https://dns.google/resolve?name=' + encodeURIComponent(name) + '&type=TXT',
			pattern,
			match: true,
		};
	}

	// The finding a case was built from: by the id ranking linked, else by key, else by the message the retest case quotes.
	function findingOf(item, ctx, key) {
		const findings = ctx.findings || {};
		if (item.finding && findings[item.finding]) return findings[item.finding];
		const byKey =
			key &&
			Object.keys(findings)
				.map((id) => findings[id])
				.find((finding) => finding.key === key);
		if (byKey) return byKey;
		const quoted = item.msg && item.msg.title && item.msg.title.vars && item.msg.title.vars.title;
		const title = quoted && quoted.id ? String(quoted.id) : '';
		return { key: title.split('.')[0], evidence: '', title, cases: [] };
	}

	// The flawed libraries the review named, as "via version url name" rows. A library seen only as a page global has no file to reread.
	function libraryCheck(item, at, ctx) {
		const evidence = findingOf(item, ctx, 'sec-libraries').evidence;
		const rows = [];
		(ctx.libraries || []).forEach((lib) => {
			if (!lib.url || lib.via === 'global' || evidence.indexOf(lib.name + ' ' + lib.version + ' (') === -1) return;
			const row = lib.via + ' ' + lib.version + ' ' + lib.url + ' ' + lib.name;
			if (rows.indexOf(row) === -1) rows.push(row);
		});
		return rows.length ? probe('library-versions', [at], rows) : { kind: 'manual' };
	}

	// A retest case fails while the finding it came from is still true.
	function retestCheck(item, at, ctx) {
		const finding = findingOf(item, ctx);
		const pages = pathsOf(item, at, MAX_AXE_PAGES);
		switch (finding.key) {
			case 'pf-img-format':
				return probe('image-format', pages, []);
			case 'pf-img-size':
				return probe('image-size', pages, []);
			case 'seo-duplicate-titles':
				return probe('distinct-titles', [at], spread(item, at, ctx, MAX_TITLE_PAGES));
			case 'sec-libraries':
				return libraryCheck(item, at, ctx);
			case 'a11y-statement':
				return probe('accessibility-statement', spread(item, at, ctx, MAX_AXE_PAGES), []);
			case 'sec-spf':
				return dnsText(ctx.domain, 'v=spf1');
			case 'sec-dmarc':
				return dnsText(
					'_dmarc.' + ctx.domain,
					finding.title === 'sec-dmarc.monitor.title' ? 'v=DMARC1\\s*;\\s*p=(quarantine|reject)' : 'v=DMARC1'
				);
			default: {
				const source = (finding.cases || []).find((id) => !/^RT-/.test(id));
				return source ? checkFor(Object.assign({}, item, { id: source }), ctx) : { kind: 'manual' };
			}
		}
	}

	function checkFor(item, ctx) {
		const at = item.path || ctx.startPath;
		if (item.journey && item.journey.selector && item.journey.target)
			return Object.assign({ kind: 'journey' }, item.journey);
		if (item.check && BROWSER_KINDS.indexOf(item.check.kind) !== -1) return Object.assign({}, item.check);
		switch (item.id) {
			case 'FN-01':
				return { kind: 'status', path: at };
			case 'FN-02':
				return { kind: 'title', path: at };
			case 'FN-03':
				return count(at, 'h1', 'eq', 1);
			case 'FN-04':
			case 'I18N-01':
				return { kind: 'attr', path: at, selector: 'html', attr: 'lang' };
			case 'FN-06':
				return { kind: 'statusAll', paths: ctx.paths };
			case 'FN-07':
				return { kind: 'titleAll', paths: ctx.paths };
			case 'CT-01':
				return { kind: 'metaLength', path: at, min: 50, max: 160 };
			case 'CT-02':
				return count(at, 'link[rel="canonical"]', 'eq', 1);
			case 'CT-03':
				return count(at, 'meta[property="og:title"]', 'gte', 1);
			case 'CT-04':
				return count(at, 'script[type="application/ld+json"]', 'gte', 1);
			case 'A11Y-01':
				return count(at, 'img:not([alt])', 'eq', 0);
			case 'A11Y-02':
				return count(at, 'main, [role="main"]', 'gte', 1);
			case 'A11Y-05':
				return count(at, 'iframe:not([title])', 'eq', 0);
			case 'FM-01':
				return count(
					at,
					'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([id]):not([aria-label]):not([aria-labelledby])',
					'eq',
					0
				);
			case 'FM-04':
				return count(at, 'form [required]', 'gte', 1);
			case 'PR-01':
				return count(at, 'a[href*="privacy" i]', 'gte', 1);
			case 'SEC-09':
				return count(at, 'script[src^="http:"], link[href^="http:"], img[src^="http:"], iframe[src^="http:"]', 'eq', 0);
			case 'VIS-01':
				return count(at, 'img:not([width]):not([height])', 'eq', 0);
			case 'MED-01':
				return count(at, 'video track[kind="captions"], video track[kind="subtitles"]', 'gte', 1);
			case 'SEO-02':
				return count(at, 'link[rel="alternate"][hreflang]', 'gte', 1);
			case 'PF-02':
				return count(at, 'script[src]', 'lte', Math.max(ctx.scripts, 1));
			case 'SEC-01':
				return { kind: 'httpsRedirect' };
			case 'SEC-02':
				return { kind: 'headers', path: at, rules: [{ name: 'strict-transport-security' }] };
			case 'SEC-03':
				return { kind: 'headers', path: at, rules: [{ name: 'content-security-policy' }] };
			case 'SEC-04':
				return {
					kind: 'headers',
					path: at,
					rules: [
						{ name: 'x-content-type-options', pattern: 'nosniff' },
						{ name: ['x-frame-options', 'content-security-policy'], pattern: 'deny|sameorigin|frame-ancestors' },
					],
				};
			case 'SEC-05':
				return { kind: 'headers', path: at, rules: [{ name: 'referrer-policy' }] };
			case 'SEC-08':
				return { kind: 'headers', path: at, rules: [{ name: 'permissions-policy' }] };
			case 'RS-03':
				return { kind: 'headers', path: at, rules: [{ name: 'cache-control' }] };
			case 'SEC-07':
				return { kind: 'headerNoDigits', path: at, name: 'server' };
			case 'RS-01':
				return { kind: 'notFound' };
			case 'SEO-03':
				return { kind: 'robotsSitemap' };
			case 'GEO-01':
				return { kind: 'text', path: '/robots.txt', pattern: AI_BLOCK, match: false };
			case 'GEO-02':
				return { kind: 'text', path: '/llms.txt', pattern: '^>\\s*\\S', match: true };
			case 'GEO-03':
				return {
					kind: 'text',
					path: at,
					pattern: '<(?:p|h[1-4]|li|span|a|td)[^>]*>\\s*[^\\s<>{};=][^<>{};=]{40,}<',
					match: true,
				};
			case 'GEO-04':
				return {
					kind: 'text',
					path: ctx.entityPath || at,
					pattern:
						'@type.{1,6}(?:\\w*Organization|Corporation|LocalBusiness|Person|ProfessionalService|NGO|Store|Restaurant)',
					match: true,
				};
			case 'GEO-05':
				return {
					kind: 'text',
					path: ctx.answerPath || at,
					pattern: 'FAQPage|QAPage|<h[2-6][^>]*>(?:\\s*<[^>]+>)*\\s*(?:\\u00bf|[^<]{2,200}\\?\\s*<)',
					match: true,
				};
			case 'GEO-06':
				return {
					kind: 'text',
					path: ctx.datedPath || at,
					pattern: 'datePublished|dateModified|article:published_time|article:modified_time|<time\\b[^>]*datetime',
					match: true,
				};
			case 'PF-01':
				return { kind: 'budget', path: at, ms: 800, bytes: 1500000 };
			case 'PF-03':
				return { kind: 'budget', path: ctx.slowPath, ms: 800, bytes: 1500000 };
			case 'MB-01':
			case 'VIS-02':
				return { kind: 'viewport', path: at, width: PHONE.width, height: PHONE.height };
			case 'MB-02':
				return { kind: 'viewport', path: at, width: TABLET.width, height: TABLET.height };
			case 'LK-01':
				return { kind: 'linksResolve', path: at, max: 20 };
			case 'LD-01':
				return { kind: 'load', path: at, profile: 'baseline' };
			case 'LD-02':
				return { kind: 'load', path: at, profile: 'ramp' };
			case 'LD-03':
				return { kind: 'load', path: at, profile: 'spike' };
			case 'FN-05':
				return axeCheck(item, at, ['button-name']);
			case 'A11Y-04':
				return axeCheck(item, at, ['color-contrast']);
			case 'SEC-06':
				return { kind: 'setCookies', paths: pathsOf(item, at, MAX_COOKIE_PAGES) };
			case 'PR-03':
				return { kind: 'trackers', path: at, wait: TRACKER_WAIT_MS };
			case 'FN-08':
				return probe('distinct-titles', [at], spread(item, at, ctx, MAX_TITLE_PAGES));
			case 'A11Y-06':
				return probe('accessibility-statement', spread(item, at, ctx, MAX_AXE_PAGES), []);
			case 'SEC-10':
				return libraryCheck(item, at, ctx);
			default:
				if (/^AXE-\d+$/.test(item.id) && axeRule(item)) return axeCheck(item, at, [axeRule(item)]);
				if (/^RT-\d+$/.test(item.id)) return retestCheck(item, at, ctx);
				return { kind: 'manual' };
		}
	}

	const BROWSER_KINDS = [
		'status',
		'title',
		'count',
		'attr',
		'statusAll',
		'titleAll',
		'metaLength',
		'headers',
		'headerNoDigits',
		'httpsRedirect',
		'notFound',
		'robotsSitemap',
		'text',
		'budget',
		'viewport',
		'linksResolve',
		'journey',
		'axe',
		'setCookies',
		'trackers',
		'probe',
	];

	const AXE_URL = 'https://cdn.jsdelivr.net/npm/axe-core@4.14.0/axe.min.js';
	// The same names and hosts the review's browser pass counts, so a script fails on what the report saw.
	const SESSION_COOKIE = 'sess|sid$|^sid|auth|token|login|jwt|csrf';
	const TRACKER_HOSTS = [
		'google-analytics\\.com',
		'analytics\\.google\\.com',
		'doubleclick\\.net',
		'googleadservices\\.com',
		'googlesyndication\\.com',
		'googletagservices\\.com',
		'facebook\\.com',
		'facebook\\.net',
		'px\\.ads\\.linkedin\\.com',
		'snap\\.licdn\\.com',
		'analytics\\.tiktok\\.com',
		'clarity\\.ms',
		'bat\\.bing\\.com',
		'hotjar\\.com',
		'hotjar\\.io',
		'ads-twitter\\.com',
		'analytics\\.twitter\\.com',
		'ct\\.pinterest\\.com',
		'alb\\.reddit\\.com',
		'tr\\.snapchat\\.com',
		'mc\\.yandex\\.(?:ru|com)',
		'criteo\\.(?:com|net)',
		'taboola\\.com',
		'outbrain\\.com',
		'quantserve\\.com',
		'hs-analytics\\.net',
		'track\\.hubspot\\.com',
		'hsadspixel\\.net',
		'api\\.segment\\.io',
		'api-js\\.mixpanel\\.com',
		'api2?\\.amplitude\\.com',
		'heapanalytics\\.com',
		'fullstory\\.com',
		'mouseflow\\.com',
		'smartlook\\.(?:com|cloud)',
		'logrocket\\.(?:io|com)',
		'lr-ingest\\.(?:io|com)',
		'inspectlet\\.com',
		'luckyorange\\.(?:com|net)',
		'contentsquare\\.(?:net|com)',
		'omtrdc\\.net',
		'demdex\\.net',
		'siteimproveanalytics\\.(?:com|io)',
	];
	const TRACKING_COOKIE =
		'^(_ga|_gid|_gat|_gcl_|_fbp|_fbc|_uet|_clck|_clsk|_hj|_tt_|_ttp|_pin_|_scid|_rdt_|_ym|li_|_mkto_trk|hubspotutk|__hs|ajs_|mp_|amp_|_derived_epik|_parsely|s_cc$|s_sq$|AMCV_|nmstat$|siteimproveses$)';
	// In-page probes take the window and one argument and resolve to a list of problems. An empty list passes.
	const AXE_PROBE =
		'(win, rules) => win.axe.run(win.document, { runOnly: { type: "rule", values: rules }, resultTypes: ["violations"] }).then((result) => result.violations.map((rule) => rule.id + ": " + rule.nodes.slice(0, 5).map((node) => node.target.join(" ")).join(", ")))';
	const TRACKERS_PROBE =
		'(win, wait) => new Promise((resolve) => setTimeout(resolve, wait)).then(() => {' +
		' const hosts = /(^|\\.)(' +
		TRACKER_HOSTS.join('|') +
		')$/;' +
		' const names = /' +
		TRACKING_COOKIE +
		'/i;' +
		' const requested = win.performance.getEntriesByType("resource").map((entry) => { try { return new URL(entry.name).hostname; } catch (error) { return ""; } }).filter((host) => hosts.test(host));' +
		' const cookies = win.document.cookie.split(";").map((part) => part.split("=")[0].trim()).filter((name) => names.test(name));' +
		' return [...new Set(requested)].map((host) => "request to " + host).concat(cookies.map((name) => "cookie " + name)); })';
	// The images the review's browser pass weighs: rendered, at least 30 KB, read with the Accept header an img request sends.
	const IMAGE_MIN = 30720;
	const IMAGE_ROWS =
		'new Promise((resolve) => { win.scrollTo(0, win.document.body.scrollHeight); setTimeout(resolve, 1500); }).then(() => { win.scrollTo(0, 0); const seen = new Set();' +
		' return Promise.all([...win.document.images].slice(0, 200).map((img) => { const box = img.getBoundingClientRect(); const src = img.currentSrc || img.src;' +
		' if (!/^https?:/.test(src) || !box.width || !box.height || seen.has(src)) return null; seen.add(src);' +
		' return win.fetch(src, { headers: { accept: "image/avif,image/webp,image/*,*/*;q=0.8" } }).then((res) => res.blob().then((blob) => ({ src, type: (res.headers.get("content-type") || blob.type).split(";")[0].trim(), bytes: blob.size, nw: img.naturalWidth, w: Math.round(box.width) }))).catch(() => null);' +
		' })).then((rows) => rows.filter((row) => row && row.bytes >= ' +
		IMAGE_MIN +
		')); })';
	// The words, addresses and overlay hosts functions/url-review-legal.js reads as a link to an accessibility statement.
	const STATEMENT = {
		text: '^(web )?(accessibility|accesibilidad|acessibilidade|barrierefreiheit|accessibilit[ée]|accessibilit[àa])$|(statement|declaraci[oó]n|declara[cç][ãa]o|erkl[äa]rung|d[ée]claration|dichiarazione)\\b.{0,30}(accessib|accesib|acessib|barrierefrei)|(accessib|barrierefrei)(?<=(?:^|\\s)(?:(?!accessib|barrierefrei)\\S)*(?:accessib|barrierefrei))\\S*\\s+(statement|erkl[äa]rung)|accessibilit[ée]\\s*:\\s*(non|partiellement|totalement)\\s+conforme',
		href: '\\/(?=[a-z-]*(accessib|accesib|acessib|barrierefrei))[a-z-]*(\\.[a-z]+)?\\/?$',
		away: '\\/(forums?|blog|news|tags?|categor(y|ies)|topics?|support|help|kb|articles?|docs?|products?|collections?)\\/',
		overlay:
			'(^|\\.)(accessibe\\.com|userway\\.org|audioeye\\.com|equalweb\\.com|userway\\.com|accessiblyapp\\.com|eye-able\\.com)$',
	};
	// Probes for cases without a check kind of their own. Each takes the window and a list of strings.
	const PROBES = {
		'image-format':
			'(win, args) => ' +
			IMAGE_ROWS +
			'.then((rows) => rows.filter((row) => /^image\\/(jpeg|png|gif)$/i.test(row.type)).map((row) => row.src + " is " + row.type + ", " + Math.round(row.bytes / 1024) + " KB"))',
		'image-size':
			'(win, args) => ' +
			IMAGE_ROWS +
			'.then((rows) => rows.filter((row) => row.nw > 2 * row.w).map((row) => row.src + " is " + row.nw + " px wide, shown at " + row.w + " px"))',
		'distinct-titles':
			'(win, paths) => Promise.all(paths.map((path) => win.fetch(path).then((res) => res.text()).then((html) => [path, (new win.DOMParser().parseFromString(html, "text/html").title || "").replace(/\\s+/g, " ").trim()], () => [path, ""])))' +
			'.then((rows) => { const by = new Map(); rows.forEach((row) => { if (row[1]) by.set(row[1], (by.get(row[1]) || []).concat(row[0])); });' +
			' return [...by.entries()].filter((entry) => entry[1].length > 1).map((entry) => "\'" + entry[0] + "\' on " + entry[1].join(", ")); })',
		'library-versions':
			'(win, rows) => Promise.all(rows.map((row) => { const parts = row.split(" "); const via = parts[0], version = parts[1], url = parts[2], label = parts.slice(3).join(" ") + " " + version;' +
			' if (via !== "banner") return [...win.document.scripts].some((script) => script.src === url) || win.performance.getEntriesByName(url).length ? [label + " still loads from " + url] : [];' +
			' const same = new RegExp("(^|[^\\\\d.])" + version.replace(/\\./g, "\\\\.") + "(?![\\\\d.])");' +
			' return win.fetch(url, { cache: "no-store" }).then((res) => res.ok ? res.text() : "").then((text) => same.test(text.slice(0, 3000)) ? [label + " is still served at " + url] : [], () => ["could not read " + url]); }))' +
			'.then((lists) => [].concat(...lists))',
		'accessibility-statement':
			'(win, args) => { const text = new RegExp(' +
			q(STATEMENT.text) +
			', "i"), href = new RegExp(' +
			q(STATEMENT.href) +
			', "i"), away = new RegExp(' +
			q(STATEMENT.away) +
			', "i"), overlay = new RegExp(' +
			q(STATEMENT.overlay) +
			', "i");' +
			' const links = [...win.document.querySelectorAll("a[href]")].filter((link) => /^https?:$/.test(link.protocol) && !overlay.test(link.hostname)).map((link) => { let path = link.pathname; try { path = decodeURIComponent(path); } catch (error) { path = link.pathname; }' +
			' return { path: path.toLowerCase(), words: (link.textContent || "").replace(/\\s+/g, " ").trim() || link.getAttribute("aria-label") || link.getAttribute("title") || "" }; }).filter((link) => !away.test(link.path));' +
			' return links.some((link) => text.test(link.words) || href.test(link.path)) ? [] : ["no link to an accessibility statement"]; }',
	};
	// A Set-Cookie line that lacks Secure, or lacks HttpOnly on a session-like name, as the review's cookie finding reads it.
	const LOOSE_JS =
		'(line) => !/;\\s*secure\\s*(;|$)/i.test(line) || (/' +
		SESSION_COOKIE +
		'/i.test(line.split("=")[0].trim()) && !/;\\s*httponly\\s*(;|$)/i.test(line))';
	const SECURE_RE = ';\\s*secure\\s*(;|$)';
	const HTTPONLY_RE = ';\\s*httponly\\s*(;|$)';

	// The probe as a page function, for runners that pass a function and its argument to the page.
	function pageProbe(probe) {
		return probe.replace(/^\(win, (\w+)\) =>/, '($1) =>').replace(/\bwin\./g, 'window.');
	}

	// A text check reads a page of the site, or an absolute address such as a DNS lookup.
	function urlOf(check, quote) {
		return check.url ? quote(check.url) : 'BASE + ' + quote(check.path);
	}

	function asyncScript(probe) {
		return (
			'const done = arguments[arguments.length - 1]; Promise.resolve((' +
			probe +
			')(window, arguments[0])).then(done, (error) => done([String(error)]));'
		);
	}

	function supports(framework, check) {
		if (framework === 'Appium' || framework === 'Maestro') return check.kind === 'viewport';
		if (LOAD_TOOLS.indexOf(framework) !== -1) return check.kind === 'budget' || check.kind === 'load';
		return BROWSER_KINDS.indexOf(check.kind) !== -1;
	}

	function name(item) {
		return item.id + ' · ' + oneLine(item.title);
	}

	function indent(lines, pad) {
		return lines.map((line) => (line ? pad + line : line)).join('\n');
	}

	const OPS_JS = { eq: 'toBe', gte: 'toBeGreaterThanOrEqual', lte: 'toBeLessThanOrEqual' };
	const OPS_CHAI = { eq: 'equal', gte: 'be.at.least', lte: 'be.at.most' };
	const OPS_PY = { eq: '==', gte: '>=', lte: '<=' };

	function playwright(item, check, parts) {
		const head = ['// ' + parts.step, '// Expected: ' + parts.expected];
		if (check.kind === 'manual') {
			return (
				'test.fixme(' +
				q(name(item)) +
				', async () => {\n' +
				indent(head.concat(['// A person runs this case with access the owner provides.']), '  ') +
				'\n});'
			);
		}
		const body = [];
		const go = (path) => body.push('await page.goto(BASE + ' + q(path) + ');');
		switch (check.kind) {
			case 'status':
				body.push(
					'const res = await request.get(BASE + ' + q(check.path) + ');',
					'expect(res.status()).toBeLessThan(400);'
				);
				break;
			case 'statusAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await request.get(BASE + path);',
					'  expect.soft(res.status(), path).toBeLessThan(400);',
					'}'
				);
				break;
			case 'title':
				go(check.path);
				body.push('await expect(page).toHaveTitle(/\\S/);');
				break;
			case 'titleAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await page.goto(BASE + path);',
					'  expect.soft((await page.title()).trim(), path).not.toBe("");',
					'}'
				);
				break;
			case 'count':
				go(check.path);
				{
					const found = rankedLocator(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'const found = await ' + found.locator + '.count();',
						'expect(found).' + OPS_JS[check.op] + '(' + check.n + ');'
					);
				}
				break;
			case 'attr':
				go(check.path);
				{
					const found = rankedLocator(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'await expect(' + found.locator + ').toHaveAttribute(' + q(check.attr) + ', /\\S/);'
					);
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'const metas = page.locator(\'meta[name="description"]\');',
					'const description = (await metas.count()) ? (await metas.first().getAttribute("content")) || "" : "";',
					'expect(description.length).toBeGreaterThanOrEqual(' + check.min + ');',
					'expect(description.length).toBeLessThanOrEqual(' + check.max + ');'
				);
				break;
			case 'headers':
				body.push('const res = await request.get(BASE + ' + q(check.path) + ');', 'const headers = res.headers();');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? 'expect([' +
									headerNames(rule)
										.map((n) => 'headers[' + q(n) + ']')
										.join(', ') +
									'].join(" ")).toMatch(/' +
									rule.pattern +
									'/i);'
							: 'expect(headers[' + q(rule.name) + ']).toBeTruthy();'
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'const res = await request.get(BASE + ' + q(check.path) + ');',
					'expect(res.headers()[' + q(check.name) + '] || "").not.toMatch(/\\d/);'
				);
				break;
			case 'httpsRedirect':
				body.push(
					'const res = await request.get("http://" + HOST + "/", { maxRedirects: 0 });',
					'expect([301, 302, 307, 308]).toContain(res.status());',
					'expect(res.headers().location || "").toMatch(/^https:\\/\\//);'
				);
				break;
			case 'notFound':
				body.push(
					'const res = await request.get(BASE + ' + q(MISSING_PATH) + ');',
					'expect([404, 410]).toContain(res.status());'
				);
				break;
			case 'robotsSitemap':
				body.push(
					'const res = await request.get(BASE + "/robots.txt");',
					'expect(await res.text()).toMatch(/^sitemap:/im);'
				);
				break;
			case 'text':
				body.push(
					'const res = await request.get(' + urlOf(check, q) + ');',
					'expect(await res.text()).' +
						(check.match ? '' : 'not.') +
						'toMatch(new RegExp(' +
						q(check.pattern) +
						', "im"));'
				);
				break;
			case 'budget':
				body.push(
					'const started = Date.now();',
					'const res = await request.get(BASE + ' + q(check.path) + ');',
					'const body = await res.body();',
					'expect(res.status()).toBeLessThan(400);',
					'expect(Date.now() - started).toBeLessThan(' + check.ms + ');',
					'expect(body.length).toBeLessThan(' + check.bytes + ');'
				);
				break;
			case 'viewport':
				body.push('await page.setViewportSize({ width: ' + check.width + ', height: ' + check.height + ' });');
				go(check.path);
				body.push(
					'const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);',
					'expect(overflow).toBeLessThanOrEqual(1);'
				);
				break;
			case 'journey':
				body.push('await page.setViewportSize({ width: 1280, height: 800 });');
				go(check.path);
				{
					const found = journeyLocatorLines(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						...found.lines,
						'expect(label).toContain(' + q(check.text) + ');',
						'await link.click();'
					);
				}
				body.push(
					'await page.waitForURL((url) => url.pathname === ' + q(check.target) + ');'
				);
				if (check.h1) body.push('expect(await page.evaluate(' + H1_JS + ')).toContain(' + q(check.h1) + ');');
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'const hrefs = await page.$$eval("a[href]", (links) => links.map((link) => (link as HTMLAnchorElement).href.split("#")[0]));',
					'const same = [...new Set(hrefs.filter((href) => href.startsWith(BASE)))].slice(0, ' + check.max + ');',
					'for (const href of same) {',
					'  const res = await request.get(href);',
					'  expect.soft(res.status(), href).toBeLessThan(400);',
					'}'
				);
				break;
			case 'axe':
				body.push(
					'const axe = await (await fetch(' + q(AXE_URL) + ')).text();',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await page.goto(BASE + path);',
					'  await page.evaluate(axe);',
					'  expect.soft(await page.evaluate(' +
						pageProbe(AXE_PROBE) +
						', ' +
						JSON.stringify(check.rules) +
						'), path).toEqual([]);',
					'}'
				);
				break;
			case 'setCookies':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await request.get(BASE + path);',
					'  const cookies = res.headersArray().filter((header) => header.name.toLowerCase() === "set-cookie").map((header) => header.value);',
					'  expect.soft(cookies.filter(' + LOOSE_JS + ').map((line) => line.split("=")[0].trim()), path).toEqual([]);',
					'}'
				);
				break;
			case 'trackers':
				go(check.path);
				body.push('expect(await page.evaluate(' + pageProbe(TRACKERS_PROBE) + ', ' + check.wait + ')).toEqual([]);');
				break;
			case 'probe':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await page.goto(BASE + path);',
					'  expect.soft(await page.evaluate(' +
						pageProbe(PROBES[check.probe]) +
						', ' +
						JSON.stringify(check.args) +
						'), path).toEqual([]);',
					'}'
				);
				break;
			default:
				break;
		}
		return 'test(' + q(name(item)) + ', async ({ page, request }) => {\n' + indent(head.concat(body), '  ') + '\n});';
	}

	function cypress(item, check, parts) {
		const head = ['// ' + parts.step, '// Expected: ' + parts.expected];
		if (check.kind === 'manual') {
			return (
				'it.skip(' +
				q(name(item)) +
				', () => {\n' +
				indent(head.concat(['// A person runs this case with access the owner provides.']), '  ') +
				'\n});'
			);
		}
		const body = [];
		const go = (path) => body.push('cy.visit(BASE + ' + q(path) + ');');
		switch (check.kind) {
			case 'status':
				body.push(
					'cy.request({ url: BASE + ' +
						q(check.path) +
						', failOnStatusCode: false }).its("status").should("be.lessThan", 400);'
				);
				break;
			case 'statusAll':
				body.push(
					JSON.stringify(check.paths) + '.forEach((path) => {',
					'  cy.request({ url: BASE + path, failOnStatusCode: false }).its("status").should("be.lessThan", 400);',
					'});'
				);
				break;
			case 'title':
				go(check.path);
				body.push('cy.title().should("not.be.empty");');
				break;
			case 'titleAll':
				body.push(
					JSON.stringify(check.paths) + '.forEach((path) => {',
					'  cy.visit(BASE + path);',
					'  cy.title().should("not.be.empty");',
					'});'
				);
				break;
			case 'count':
				go(check.path);
				{
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'cy.document().then((doc) => {',
						'  expect(doc.querySelectorAll(' +
							q(found.selector) +
							').length).to.' +
							OPS_CHAI[check.op] +
							'(' +
							check.n +
							');',
						'});'
					);
				}
				break;
			case 'attr':
				go(check.path);
				{
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'cy.get(' + q(found.selector) + ').should("have.attr", ' + q(check.attr) + ').and("match", /\\S/);'
					);
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'cy.document().then((doc) => {',
					'  const description = (doc.querySelector(\'meta[name="description"]\') || {}).content || "";',
					'  expect(description.length).to.be.within(' + check.min + ', ' + check.max + ');',
					'});'
				);
				break;
			case 'headers':
				body.push('cy.request(BASE + ' + q(check.path) + ').then((res) => {');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? '  expect([' +
									headerNames(rule)
										.map((n) => 'res.headers[' + q(n) + ']')
										.join(', ') +
									'].join(" ")).to.match(/' +
									rule.pattern +
									'/i);'
							: '  expect(res.headers).to.have.property(' + q(rule.name) + ');'
					)
				);
				body.push('});');
				break;
			case 'headerNoDigits':
				body.push(
					'cy.request(BASE + ' + q(check.path) + ').then((res) => {',
					'  expect(String(res.headers[' + q(check.name) + '] || "")).not.to.match(/\\d/);',
					'});'
				);
				break;
			case 'httpsRedirect':
				body.push(
					'cy.request({ url: "http://" + HOST + "/", followRedirect: false, failOnStatusCode: false }).then((res) => {',
					'  expect([301, 302, 307, 308]).to.include(res.status);',
					'  expect(String(res.headers.location || "")).to.match(/^https:\\/\\//);',
					'});'
				);
				break;
			case 'notFound':
				body.push(
					'cy.request({ url: BASE + ' +
						q(MISSING_PATH) +
						', failOnStatusCode: false }).its("status").should("be.oneOf", [404, 410]);'
				);
				break;
			case 'robotsSitemap':
				body.push('cy.request(BASE + "/robots.txt").its("body").should("match", /^sitemap:/im);');
				break;
			case 'text':
				if (check.url)
					body.push(
						'cy.request({ url: ' +
							q(check.url) +
							', failOnStatusCode: false }).its("body").then((body) => (typeof body === "string" ? body : JSON.stringify(body)))',
						'  .should("' + (check.match ? 'match' : 'not.match') + '", new RegExp(' + q(check.pattern) + ', "im"));'
					);
				else
					body.push(
						'cy.request({ url: BASE + ' +
							q(check.path) +
							', failOnStatusCode: false }).its("body").should("' +
							(check.match ? 'match' : 'not.match') +
							'", new RegExp(' +
							q(check.pattern) +
							', "im"));'
					);
				break;
			case 'budget':
				body.push(
					'cy.request(BASE + ' + q(check.path) + ').then((res) => {',
					'  expect(res.status).to.be.lessThan(400);',
					'  expect(res.duration).to.be.lessThan(' + check.ms + ');',
					'  expect(String(res.body).length).to.be.lessThan(' + check.bytes + ');',
					'});'
				);
				break;
			case 'viewport':
				body.push('cy.viewport(' + check.width + ', ' + check.height + ');');
				go(check.path);
				body.push(
					'cy.window().then((win) => {',
					'  expect(win.document.documentElement.scrollWidth - win.innerWidth).to.be.at.most(1);',
					'});'
				);
				break;
			case 'journey':
				body.push('cy.viewport(1280, 800);');
				go(check.path);
				body.push(
					'cy.get(' + q(check.selector) + ').first().invoke("text").then((text) => {',
					'  expect(text.replace(/\\s+/g, " ")).to.include(' + q(check.text) + ');',
					'});',
					'cy.get(' + q(check.selector) + ').first().click();',
					'cy.location("pathname").should("eq", ' + q(check.target) + ');'
				);
				if (check.h1)
					body.push(
						'cy.get("h1").first().invoke("text").then((text) => {',
						'  expect(text.replace(/\\s+/g, " ")).to.include(' + q(check.h1) + ');',
						'});'
					);
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'cy.document().then((doc) => {',
					'  const hrefs = [...doc.querySelectorAll("a[href]")].map((link) => link.href.split("#")[0]);',
					'  [...new Set(hrefs.filter((href) => href.startsWith(BASE)))].slice(0, ' +
						check.max +
						').forEach((href) => {',
					'    cy.request({ url: href, failOnStatusCode: false }).its("status").should("be.lessThan", 400);',
					'  });',
					'});'
				);
				break;
			case 'axe':
				body.push(
					'cy.request(' + q(AXE_URL) + ').its("body").then((axe) => {',
					'  ' + JSON.stringify(check.paths) + '.forEach((path) => {',
					'    cy.visit(BASE + path);',
					'    cy.window().then({ timeout: 30000 }, (win) => { win.eval(axe); return (' +
						AXE_PROBE +
						')(win, ' +
						JSON.stringify(check.rules) +
						'); })',
					'      .then((problems) => expect(problems, path).to.deep.equal([]));',
					'  });',
					'});'
				);
				break;
			case 'setCookies':
				body.push(
					JSON.stringify(check.paths) + '.forEach((path) => {',
					'  cy.request({ url: BASE + path, failOnStatusCode: false }).then((res) => {',
					'    const cookies = [].concat(res.headers["set-cookie"] || []);',
					'    expect(cookies.filter(' +
						LOOSE_JS +
						').map((line) => line.split("=")[0].trim()), path).to.deep.equal([]);',
					'  });',
					'});'
				);
				break;
			case 'trackers':
				go(check.path);
				body.push(
					'cy.window().then({ timeout: 30000 }, (win) => (' + TRACKERS_PROBE + ')(win, ' + check.wait + '))',
					'  .then((problems) => expect(problems).to.deep.equal([]));'
				);
				break;
			case 'probe':
				body.push(
					JSON.stringify(check.paths) + '.forEach((path) => {',
					'  cy.visit(BASE + path);',
					'  cy.window().then({ timeout: 60000 }, (win) => (' +
						PROBES[check.probe] +
						')(win, ' +
						JSON.stringify(check.args) +
						'))',
					'    .then((problems) => expect(problems, path).to.deep.equal([]));',
					'});'
				);
				break;
			default:
				break;
		}
		return 'it(' + q(name(item)) + ', () => {\n' + indent(head.concat(body), '  ') + '\n});';
	}

	function pyName(item) {
		return 'test_' + item.id.toLowerCase().replace(/[^a-z0-9]+/g, '_');
	}

	function selenium(item, check, parts) {
		const doc =
			'    """' +
			name(item).replace(/"""/g, "'''").replace(/\\/g, '/') +
			'\n\n    ' +
			parts.step.replace(/"""/g, "'''").replace(/\\/g, '/') +
			'\n    Expected: ' +
			parts.expected.replace(/"""/g, "'''").replace(/\\/g, '/') +
			'\n    """';
		if (check.kind === 'manual') {
			return (
				'@pytest.mark.skip(reason="A person runs this case with access the owner provides.")\ndef ' +
				pyName(item) +
				'():\n' +
				doc +
				'\n'
			);
		}
		const browser =
			[
				'title',
				'titleAll',
				'count',
				'attr',
				'metaLength',
				'viewport',
				'linksResolve',
				'journey',
				'axe',
				'trackers',
				'probe',
			].indexOf(check.kind) !== -1;
		const body = [];
		const go = (path) => body.push('driver.get(BASE + ' + q(path) + ')');
		switch (check.kind) {
			case 'status':
				body.push('res = requests.get(BASE + ' + q(check.path) + ', timeout=30)', 'assert res.status_code < 400');
				break;
			case 'statusAll':
				body.push(
					'for path in ' + JSON.stringify(check.paths) + ':',
					'    assert requests.get(BASE + path, timeout=30).status_code < 400, path'
				);
				break;
			case 'title':
				go(check.path);
				body.push('assert driver.title.strip()');
				break;
			case 'titleAll':
				body.push(
					'for path in ' + JSON.stringify(check.paths) + ':',
					'    driver.get(BASE + path)',
					'    assert driver.title.strip(), path'
				);
				break;
			case 'count':
				go(check.path);
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'found = len(driver.find_elements(By.CSS_SELECTOR, ' + q(found.selector) + '))',
						'assert found ' + OPS_PY[check.op] + ' ' + check.n
					);
				}
				break;
			case 'attr':
				go(check.path);
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'assert (driver.find_element(By.CSS_SELECTOR, ' +
							q(found.selector) +
							').get_attribute(' +
							q(check.attr) +
							') or "").strip()'
					);
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'metas = driver.find_elements(By.CSS_SELECTOR, \'meta[name="description"]\')',
					'description = (metas[0].get_attribute("content") if metas else "") or ""',
					'assert ' + check.min + ' <= len(description) <= ' + check.max
				);
				break;
			case 'headers':
				body.push('res = requests.get(BASE + ' + q(check.path) + ', timeout=30)');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? 'assert re.search(r"' +
									rule.pattern +
									'", " ".join([' +
									headerNames(rule)
										.map((n) => 'res.headers.get(' + q(n) + ', "")')
										.join(', ') +
									']), re.I)'
							: 'assert res.headers.get(' + q(rule.name) + ')'
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'res = requests.get(BASE + ' + q(check.path) + ', timeout=30)',
					'assert not re.search(r"\\d", res.headers.get(' + q(check.name) + ', ""))'
				);
				break;
			case 'httpsRedirect':
				body.push(
					'res = requests.get("http://" + HOST + "/", allow_redirects=False, timeout=30)',
					'assert res.status_code in (301, 302, 307, 308)',
					'assert res.headers.get("location", "").startswith("https://")'
				);
				break;
			case 'notFound':
				body.push('assert requests.get(BASE + ' + q(MISSING_PATH) + ', timeout=30).status_code in (404, 410)');
				break;
			case 'robotsSitemap':
				body.push(
					'text = requests.get(BASE + "/robots.txt", timeout=30).text',
					'assert re.search(r"^sitemap:", text, re.I | re.M)'
				);
				break;
			case 'text':
				body.push(
					'text = requests.get(' + urlOf(check, q) + ', timeout=30).text',
					'assert ' + (check.match ? '' : 'not ') + 're.search(r"' + check.pattern + '", text, re.I | re.M)'
				);
				break;
			case 'budget':
				body.push(
					'started = time.perf_counter()',
					'res = requests.get(BASE + ' + q(check.path) + ', timeout=30)',
					'elapsed_ms = (time.perf_counter() - started) * 1000',
					'assert res.status_code < 400',
					'assert elapsed_ms < ' + check.ms,
					'assert len(res.content) < ' + check.bytes
				);
				break;
			case 'viewport':
				body.push('driver.set_window_size(' + check.width + ', ' + check.height + ')');
				go(check.path);
				body.push(
					'overflow = driver.execute_script("return document.documentElement.scrollWidth - window.innerWidth")',
					'assert overflow <= 1'
				);
				break;
			case 'journey':
				body.push('driver.set_window_size(1280, 800)');
				go(check.path);
				body.push(
					'assert ' + q(check.text) + ' in driver.execute_script(' + q(LABEL_SCRIPT) + ', ' + q(check.selector) + ')',
					'driver.find_element(By.CSS_SELECTOR, ' + q(check.selector) + ').click()',
					'for _ in range(75):',
					'    if driver.execute_script(' + q(PATH_SCRIPT) + ') == ' + q(check.target) + ':',
					'        break',
					'    time.sleep(0.2)',
					'assert driver.execute_script(' + q(PATH_SCRIPT) + ') == ' + q(check.target)
				);
				if (check.h1) body.push('assert ' + q(check.h1) + ' in driver.execute_script(' + q(H1_SCRIPT) + ')');
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'hrefs = sorted({(a.get_attribute("href") or "").split("#")[0] for a in driver.find_elements(By.CSS_SELECTOR, "a[href]")})',
					'for href in [h for h in hrefs if h.startswith(BASE)][:' + check.max + ']:',
					'    assert requests.get(href, timeout=30).status_code < 400, href'
				);
				break;
			case 'axe':
				body.push(
					'axe = requests.get(' + q(AXE_URL) + ', timeout=30).text',
					'problems = []',
					'for path in ' + JSON.stringify(check.paths) + ':',
					'    driver.get(BASE + path)',
					'    driver.execute_script(axe)',
					'    problems += [path + " " + problem for problem in driver.execute_async_script(' +
						q(asyncScript(AXE_PROBE)) +
						', ' +
						JSON.stringify(check.rules) +
						')]',
					'assert not problems, problems'
				);
				break;
			case 'setCookies':
				body.push(
					'loose = []',
					'for path in ' + JSON.stringify(check.paths) + ':',
					'    for line in requests.get(BASE + path, timeout=30).raw.headers.getlist("Set-Cookie"):',
					'        name = line.split("=")[0].strip()',
					'        if not re.search(r"' +
						SECURE_RE +
						'", line, re.I) or (re.search(r"' +
						SESSION_COOKIE +
						'", name, re.I) and not re.search(r"' +
						HTTPONLY_RE +
						'", line, re.I)):',
					'            loose.append(path + " " + name)',
					'assert not loose, loose'
				);
				break;
			case 'trackers':
				go(check.path);
				body.push(
					'problems = driver.execute_async_script(' + q(asyncScript(TRACKERS_PROBE)) + ', ' + check.wait + ')',
					'assert not problems, problems'
				);
				break;
			case 'probe':
				body.push(
					'problems = []',
					'for path in ' + JSON.stringify(check.paths) + ':',
					'    driver.get(BASE + path)',
					'    problems += [path + " " + problem for problem in driver.execute_async_script(' +
						q(asyncScript(PROBES[check.probe])) +
						', ' +
						JSON.stringify(check.args) +
						')]',
					'assert not problems, problems'
				);
				break;
			default:
				break;
		}
		return 'def ' + pyName(item) + '(' + (browser ? 'driver' : '') + '):\n' + doc + '\n' + indent(body, '    ') + '\n';
	}

	function robotText(value) {
		return oneLine(value).replace(/\\/g, '/').replace(/\$\{/g, '\\${').replace(/@\{/g, '\\@{').replace(/&\{/g, '\\&{');
	}

	function robotCode(value) {
		return String(value)
			.replace(/\\/g, '\\\\')
			.replace(/\$\{/g, '\\${')
			.replace(/@\{/g, '\\@{')
			.replace(/&\{/g, '\\&{')
			.replace(/%\{/g, '\\%{')
			.replace(/ {2,}/g, ' ');
	}

	function robot(item, check, parts) {
		const lines = [
			robotText(name(item)),
			'    [Documentation]    ' + robotText(parts.step) + ' Expected: ' + robotText(parts.expected),
		];
		if (check.kind === 'manual') {
			lines.push('    [Tags]    manual', '    Skip    A person runs this case with access the owner provides.');
			return lines.join('\n');
		}
		const open = (path) => lines.push('    Open Browser    ${BASE}' + path + '    ${BROWSER}');
		const close = () => lines.push('    [Teardown]    Close Browser');
		const opRobot = { eq: '==', gte: '>=', lte: '<=' };
		switch (check.kind) {
			case 'status':
				lines.push(
					'    ${resp}=    GET    ${BASE}' + check.path + '    expected_status=any',
					'    Should Be True    ${resp.status_code} < 400'
				);
				break;
			case 'statusAll':
				lines.push(
					'    FOR    ${path}    IN    ' + check.paths.join('    '),
					'        ${resp}=    GET    ${BASE}${path}    expected_status=any',
					'        Should Be True    ${resp.status_code} < 400    ${path}',
					'    END'
				);
				break;
			case 'title':
				open(check.path);
				lines.push('    ${title}=    Get Title', '    Should Not Be Empty    ${title}');
				close();
				break;
			case 'titleAll':
				open(check.paths[0]);
				lines.push(
					'    FOR    ${path}    IN    ' + check.paths.join('    '),
					'        Go To    ${BASE}${path}',
					'        ${title}=    Get Title',
					'        Should Not Be Empty    ${title}    ${path}',
					'    END'
				);
				close();
				break;
			case 'count':
				open(check.path);
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) lines.push('    ' + found.fallbacks);
					lines.push(
						'    ${found}=    Get Element Count    css:' + found.selector,
						'    Should Be True    ${found} ' + opRobot[check.op] + ' ' + check.n
					);
				}
				close();
				break;
			case 'attr':
				open(check.path);
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) lines.push('    ' + found.fallbacks);
					lines.push(
						'    ${value}=    Get Element Attribute    css:' + found.selector + '    ' + check.attr,
						'    Should Not Be Empty    ${value}'
					);
				}
				close();
				break;
			case 'metaLength':
				open(check.path);
				lines.push(
					"    ${description}=    Execute Javascript    return (document.querySelector('meta[name=\"description\"]') || {}).content || ''",
					'    ${length}=    Get Length    ${description}',
					'    Should Be True    ' + check.min + ' <= ${length} <= ' + check.max
				);
				close();
				break;
			case 'headers':
				lines.push('    ${resp}=    GET    ${BASE}' + check.path);
				check.rules.forEach((rule) =>
					lines.push(
						rule.pattern
							? '    ${value}=    Evaluate    ' +
									headerNames(rule)
										.map((n) => "$resp.headers.get('" + n + "', '')")
										.join(" + ' ' + ") +
									'\n    Should Match Regexp    ${value}    (?i)' +
									rule.pattern
							: '    Dictionary Should Contain Key    ${resp.headers}    ' + rule.name
					)
				);
				break;
			case 'headerNoDigits':
				lines.push(
					'    ${resp}=    GET    ${BASE}' + check.path,
					"    ${value}=    Evaluate    $resp.headers.get('" + check.name + "', '')",
					'    Should Not Match Regexp    ${value}    \\\\d'
				);
				break;
			case 'httpsRedirect':
				lines.push(
					'    ${resp}=    GET    http://${HOST}/    allow_redirects=${False}    expected_status=any',
					'    Should Be True    ${resp.status_code} in (301, 302, 307, 308)',
					'    Should Start With    ${resp.headers}[location]    https://'
				);
				break;
			case 'notFound':
				lines.push(
					'    ${resp}=    GET    ${BASE}' + MISSING_PATH + '    expected_status=any',
					'    Should Be True    ${resp.status_code} in (404, 410)'
				);
				break;
			case 'robotsSitemap':
				lines.push(
					'    ${resp}=    GET    ${BASE}/robots.txt',
					'    Should Match Regexp    ${resp.text}    (?im)^sitemap:'
				);
				break;
			case 'text':
				lines.push(
					'    ${resp}=    GET    ' + (check.url || '${BASE}' + check.path) + '    expected_status=any',
					'    Should ' +
						(check.match ? '' : 'Not ') +
						'Match Regexp    ${resp.text}    (?im)' +
						check.pattern.replace(/\\/g, '\\\\')
				);
				break;
			case 'budget':
				lines.push(
					'    ${resp}=    GET    ${BASE}' + check.path,
					'    Should Be True    ${resp.status_code} < 400',
					'    Should Be True    ${resp.elapsed.total_seconds()} < ' + check.ms / 1000,
					'    ${size}=    Get Length    ${resp.content}',
					'    Should Be True    ${size} < ' + check.bytes
				);
				break;
			case 'viewport':
				open(check.path);
				lines.push(
					'    Set Window Size    ' + check.width + '    ' + check.height,
					'    Reload Page',
					'    ${overflow}=    Execute Javascript    return document.documentElement.scrollWidth - window.innerWidth',
					'    Should Be True    ${overflow} <= 1'
				);
				close();
				break;
			case 'journey':
				open(check.path);
				lines.push(
					'    Set Window Size    1280    800',
					"    ${label}=    Execute Javascript    return ((document.querySelector('" +
						check.selector +
						"') || {}).textContent || '').replace(/\\\\s+/g, ' ').trim();",
					'    Should Contain    ${label}    ' + robotText(check.text),
					'    Click Element    css:' + check.selector,
					"    Wait For Condition    return location.pathname === '" + check.target.replace(/'/g, '') + "'"
				);
				if (check.h1)
					lines.push(
						"    ${heading}=    Execute Javascript    return ((document.querySelector('h1') || {}).textContent || '').replace(/\\\\s+/g, ' ').trim();",
						'    Should Contain    ${heading}    ' + robotText(check.h1)
					);
				close();
				break;
			case 'linksResolve':
				open(check.path);
				lines.push(
					"    ${hrefs}=    Execute Javascript    return [...new Set([...document.querySelectorAll('a[href]')].map(a => a.href.split('#')[0]).filter(h => h.startsWith('${BASE}')))].slice(0, " +
						check.max +
						')',
					'    FOR    ${href}    IN    @{hrefs}',
					'        ${resp}=    GET    ${href}    expected_status=any',
					'        Should Be True    ${resp.status_code} < 400    ${href}',
					'    END'
				);
				close();
				break;
			case 'axe':
				lines.push('    ${axe}=    GET    ' + AXE_URL, '    ${rules}=    Create List    ' + check.rules.join('    '));
				open(check.paths[0]);
				lines.push(
					'    Set Selenium Timeout    30 seconds',
					'    FOR    ${path}    IN    ' + check.paths.join('    '),
					'        Go To    ${BASE}${path}',
					'        Execute Javascript    ${axe.text}',
					'        ${problems}=    Execute Async Javascript    ' +
						robotCode(asyncScript(AXE_PROBE)) +
						'    ARGUMENTS    ${rules}',
					'        Should Be Empty    ${problems}    ${path}: ${problems}',
					'    END'
				);
				close();
				break;
			case 'setCookies':
				lines.push(
					'    FOR    ${path}    IN    ' + check.paths.join('    '),
					'        ${resp}=    GET    ${BASE}${path}    expected_status=any',
					"        ${loose}=    Evaluate    [line.split('=')[0].strip() for line in $resp.raw.headers.getlist('Set-Cookie') if not re.search(r'" +
						robotCode(SECURE_RE) +
						"', line, re.I) or (re.search(r'" +
						robotCode(SESSION_COOKIE) +
						"', line.split('=')[0], re.I) and not re.search(r'" +
						robotCode(HTTPONLY_RE) +
						"', line, re.I))]    modules=re",
					'        Should Be Empty    ${loose}    ${path}: ${loose}',
					'    END'
				);
				break;
			case 'trackers':
				open(check.path);
				lines.push(
					'    Set Selenium Timeout    30 seconds',
					'    ${problems}=    Execute Async Javascript    ' +
						robotCode(asyncScript(TRACKERS_PROBE)) +
						'    ARGUMENTS    ${' +
						check.wait +
						'}',
					'    Should Be Empty    ${problems}    ${problems}'
				);
				close();
				break;
			case 'probe':
				lines.push('    ${args}=    Create List' + check.args.map((arg) => '    ' + robotCode(arg)).join(''));
				open(check.paths[0]);
				lines.push(
					'    Set Selenium Timeout    60 seconds',
					'    FOR    ${path}    IN    ' + check.paths.join('    '),
					'        Go To    ${BASE}${path}',
					'        ${problems}=    Execute Async Javascript    ' +
						robotCode(asyncScript(PROBES[check.probe])) +
						'    ARGUMENTS    ${args}',
					'        Should Be Empty    ${problems}    ${path}: ${problems}',
					'    END'
				);
				close();
				break;
			default:
				break;
		}
		return lines.join('\n');
	}

	function webdriverio(item, check, parts) {
		const head = ['// ' + parts.step, '// Expected: ' + parts.expected];
		if (check.kind === 'manual') {
			return (
				'it.skip(' +
				q(name(item)) +
				', async () => {\n' +
				indent(head.concat(['// A person runs this case with access the owner provides.']), '  ') +
				'\n});'
			);
		}
		const body = [];
		const go = (path) => body.push('await browser.url(BASE + ' + q(path) + ');');
		switch (check.kind) {
			case 'status':
				body.push('const res = await fetch(BASE + ' + q(check.path) + ');', 'expect(res.status).toBeLessThan(400);');
				break;
			case 'statusAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await fetch(BASE + path);',
					'  expect(res.status).toBeLessThan(400);',
					'}'
				);
				break;
			case 'title':
				go(check.path);
				body.push('expect((await browser.getTitle()).trim()).not.toBe("");');
				break;
			case 'titleAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await browser.url(BASE + path);',
					'  expect((await browser.getTitle()).trim()).not.toBe("");',
					'}'
				);
				break;
			case 'count':
				go(check.path);
				{
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'const found = await browser.execute((selector) => document.querySelectorAll(selector).length, ' +
							q(found.selector) +
							');',
						'expect(found).' + OPS_JS[check.op] + '(' + check.n + ');'
					);
				}
				break;
			case 'attr':
				go(check.path);
				{
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'const value = await $(' + q(found.selector) + ').getAttribute(' + q(check.attr) + ');',
						'expect((value || "").trim()).not.toBe("");'
					);
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'const description = await browser.execute(() => (document.querySelector(\'meta[name="description"]\') || {}).content || "");',
					'expect(description.length).toBeGreaterThanOrEqual(' + check.min + ');',
					'expect(description.length).toBeLessThanOrEqual(' + check.max + ');'
				);
				break;
			case 'headers':
				body.push('const res = await fetch(BASE + ' + q(check.path) + ');');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? 'expect([' +
									headerNames(rule)
										.map((n) => 'res.headers.get(' + q(n) + ')')
										.join(', ') +
									'].join(" ")).toMatch(/' +
									rule.pattern +
									'/i);'
							: 'expect(res.headers.get(' + q(rule.name) + ')).toBeTruthy();'
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'const res = await fetch(BASE + ' + q(check.path) + ');',
					'expect(res.headers.get(' + q(check.name) + ') || "").not.toMatch(/\\d/);'
				);
				break;
			case 'httpsRedirect':
				body.push(
					'const res = await fetch("http://" + HOST + "/", { redirect: "manual" });',
					'expect([301, 302, 307, 308]).toContain(res.status);',
					'expect(res.headers.get("location") || "").toMatch(/^https:\\/\\//);'
				);
				break;
			case 'notFound':
				body.push(
					'const res = await fetch(BASE + ' + q(MISSING_PATH) + ');',
					'expect([404, 410]).toContain(res.status);'
				);
				break;
			case 'robotsSitemap':
				body.push('const res = await fetch(BASE + "/robots.txt");', 'expect(await res.text()).toMatch(/^sitemap:/im);');
				break;
			case 'text':
				body.push(
					'const res = await fetch(' + urlOf(check, q) + ');',
					'expect(await res.text()).' +
						(check.match ? '' : 'not.') +
						'toMatch(new RegExp(' +
						q(check.pattern) +
						', "im"));'
				);
				break;
			case 'budget':
				body.push(
					'const started = Date.now();',
					'const res = await fetch(BASE + ' + q(check.path) + ');',
					'const body = await res.arrayBuffer();',
					'expect(res.status).toBeLessThan(400);',
					'expect(Date.now() - started).toBeLessThan(' + check.ms + ');',
					'expect(body.byteLength).toBeLessThan(' + check.bytes + ');'
				);
				break;
			case 'viewport':
				body.push('await browser.setWindowSize(' + check.width + ', ' + check.height + ');');
				go(check.path);
				body.push(
					'const overflow = await browser.execute(() => document.documentElement.scrollWidth - window.innerWidth);',
					'expect(overflow).toBeLessThanOrEqual(1);'
				);
				break;
			case 'journey':
				body.push('await browser.setWindowSize(1280, 800);');
				go(check.path);
				body.push(
					'expect(await browser.execute(' +
						LABEL_JS +
						', ' +
						q(check.selector) +
						')).toContain(' +
						q(check.text) +
						');',
					'await $(' + q(check.selector) + ').click();',
					'await browser.waitUntil(async () => (await browser.execute(' +
						PATH_JS +
						')) === ' +
						q(check.target) +
						', { timeout: 15000 });'
				);
				if (check.h1) body.push('expect(await browser.execute(' + H1_JS + ')).toContain(' + q(check.h1) + ');');
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'const hrefs = await browser.execute((base, max) => [...new Set([...document.querySelectorAll("a[href]")].map((link) => link.href.split("#")[0]).filter((href) => href.startsWith(base)))].slice(0, max), BASE, ' +
						check.max +
						');',
					'for (const href of hrefs) {',
					'  const res = await fetch(href);',
					'  expect(res.status).toBeLessThan(400);',
					'}'
				);
				break;
			case 'axe':
				body.push(
					'const axe = await (await fetch(' + q(AXE_URL) + ')).text();',
					'const problems = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await browser.url(BASE + path);',
					'  await browser.execute(axe);',
					'  problems.push(...(await browser.execute(' +
						pageProbe(AXE_PROBE) +
						', ' +
						JSON.stringify(check.rules) +
						')).map((problem) => path + " " + problem));',
					'}',
					'expect(problems).toEqual([]);'
				);
				break;
			case 'setCookies':
				body.push(
					'const loose = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await fetch(BASE + path);',
					'  loose.push(...res.headers.getSetCookie().filter(' +
						LOOSE_JS +
						').map((line) => path + " " + line.split("=")[0].trim()));',
					'}',
					'expect(loose).toEqual([]);'
				);
				break;
			case 'trackers':
				go(check.path);
				body.push('expect(await browser.execute(' + pageProbe(TRACKERS_PROBE) + ', ' + check.wait + ')).toEqual([]);');
				break;
			case 'probe':
				body.push(
					'const problems = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  await browser.url(BASE + path);',
					'  problems.push(...(await browser.execute(' +
						pageProbe(PROBES[check.probe]) +
						', ' +
						JSON.stringify(check.args) +
						')).map((problem) => path + " " + problem));',
					'}',
					'expect(problems).toEqual([]);'
				);
				break;
			default:
				break;
		}
		return 'it(' + q(name(item)) + ', async () => {\n' + indent(head.concat(body), '  ') + '\n});';
	}

	function appium(item, check, parts) {
		const head = ['// ' + parts.step, '// Expected: ' + parts.expected];
		if (check.kind !== 'viewport') {
			return (
				'it.skip(' +
				q(name(item)) +
				', async () => {\n' +
				indent(head.concat(['// This case belongs to a browser suite or to a person, not to a device run.']), '  ') +
				'\n});'
			);
		}
		const device = check.width >= TABLET.width ? 'a tablet emulator or device' : 'a phone emulator or device';
		const body = [
			'// Run on ' + device + ' (about ' + check.width + ' x ' + check.height + ' CSS pixels).',
			'await browser.url(BASE + ' + q(check.path) + ');',
			'const overflow = await browser.execute(() => document.documentElement.scrollWidth - window.innerWidth);',
			'expect(overflow).toBeLessThanOrEqual(1);',
			'const heading = await $("h1");',
			'if (await heading.isExisting()) await expect(heading).toBeDisplayed();',
		];
		return 'it(' + q(name(item)) + ', async () => {\n' + indent(head.concat(body), '  ') + '\n});';
	}

	const PERSON = 'A person runs this case with access the owner provides.';
	const META_JS = '() => (document.querySelector(\'meta[name="description"]\') || {}).content || ""';
	const OVERFLOW_JS = '() => document.documentElement.scrollWidth - window.innerWidth';
	const LINKS_JS =
		'({ base, max }) => [...new Set([...document.querySelectorAll("a[href]")].map((link) => link.href.split("#")[0]).filter((href) => href.startsWith(base)))].slice(0, max)';
	const PATH_JS = '() => location.pathname';
	const H1_JS = '() => ((document.querySelector("h1") || {}).textContent || "").replace(/\\s+/g, " ").trim()';
	const LABEL_JS =
		'(selector) => ((document.querySelector(selector) || {}).textContent || "").replace(/\\s+/g, " ").trim()';
	const PATH_SCRIPT = 'return location.pathname;';
	const H1_SCRIPT = "return ((document.querySelector('h1') || {}).textContent || '').replace(/\\s+/g, ' ').trim();";
	const LABEL_SCRIPT =
		"return ((document.querySelector(arguments[0]) || {}).textContent || '').replace(/\\s+/g, ' ').trim();";
	const META_SCRIPT = "return (document.querySelector('meta[name=\"description\"]') || {}).content || '';";
	const OVERFLOW_SCRIPT = 'return document.documentElement.scrollWidth - window.innerWidth;';

	function linksScript(max) {
		return (
			"return [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href.split('#')[0]).filter((h) => h.startsWith(arguments[0])))].slice(0, " +
			max +
			');'
		);
	}

	const EXPECT = {
		lt: (a, b) => 'expect(' + a + ').toBeLessThan(' + b + ');',
		eq: (a, b) => 'expect(' + a + ').toBe(' + b + ');',
		gte: (a, b) => 'expect(' + a + ').toBeGreaterThanOrEqual(' + b + ');',
		lte: (a, b) => 'expect(' + a + ').toBeLessThanOrEqual(' + b + ');',
		match: (a, re) => 'expect(' + a + ').toMatch(' + re + ');',
		noMatch: (a, re) => 'expect(' + a + ').not.toMatch(' + re + ');',
		oneOf: (list, a) => 'expect(' + list + ').toContain(' + a + ');',
		truthy: (a) => 'expect(' + a + ').toBeTruthy();',
		filled: (a) => 'expect(' + a + ').not.toBe("");',
		none: (a) => 'expect(' + a + ').toEqual([]);',
	};

	const ASSERT = {
		lt: (a, b, why) => 'assert.ok(' + a + ' < ' + b + (why ? ', ' + why : '') + ');',
		eq: (a, b, why) => 'assert.equal(' + a + ', ' + b + (why ? ', ' + why : '') + ');',
		gte: (a, b, why) => 'assert.ok(' + a + ' >= ' + b + (why ? ', ' + why : '') + ');',
		lte: (a, b, why) => 'assert.ok(' + a + ' <= ' + b + (why ? ', ' + why : '') + ');',
		match: (a, re) => 'assert.match(' + a + ', ' + re + ');',
		noMatch: (a, re) => 'assert.doesNotMatch(' + a + ', ' + re + ');',
		oneOf: (list, a) => 'assert.ok(' + list + '.includes(' + a + '), String(' + a + '));',
		truthy: (a, why) => 'assert.ok(' + a + (why ? ', ' + why : '') + ');',
		filled: (a, why) => 'assert.notEqual(' + a + ', ""' + (why ? ', ' + why : '') + ');',
		none: (a) => 'assert.deepEqual(' + a + ', []);',
	};

	const PAGE_DOM = {
		ranked: true,
		go: (url) => 'await page.goto(BASE + ' + url + ');',
		count: (selector) => 'await page.locator(' + q(selector) + ').count()',
		title: '(await page.title()).trim()',
		attr: (selector, attr) =>
			'((await page.locator(' + q(selector) + ').first().getAttribute(' + q(attr) + ')) || "").trim()',
		run: (fn, arg) => 'await page.evaluate(' + fn + (arg ? ', ' + arg : '') + ')',
		inject: (source) => 'await page.evaluate(' + source + ');',
		size: (width, height) => 'await page.setViewportSize({ width: ' + width + ', height: ' + height + ' });',
		click: (selector) => 'await page.locator(' + q(selector) + ').first().click();',
		waitPath: (target) => 'await page.waitForURL((url) => url.pathname === ' + q(target) + ');',
	};

	const CODECEPT_DOM = {
		go: (url) => 'await I.amOnPage(BASE + ' + url + ');',
		count: (selector) =>
			'await I.executeScript((selector) => document.querySelectorAll(selector).length, ' + q(selector) + ')',
		title: '(await I.grabTitle()).trim()',
		attr: (selector, attr) => '((await I.grabAttributeFrom(' + q(selector) + ', ' + q(attr) + ')) || "").trim()',
		run: (fn, arg) => 'await I.executeScript(' + fn + (arg ? ', ' + arg : '') + ')',
		inject: (source) => 'await I.executeScript(' + source + ');',
		size: (width, height) => 'await I.resizeWindow(' + width + ', ' + height + ');',
		click: (selector) => 'await I.click(' + q(selector) + ');',
		waitPath: (target) => 'await I.waitForFunction((path) => location.pathname === path, [' + q(target) + '], 15);',
	};

	function jsBody(check, A, D) {
		const body = [];
		const go = (path) => body.push(D.go(q(path)));
		switch (check.kind) {
			case 'status':
				body.push('const res = await fetch(BASE + ' + q(check.path) + ');', A.lt('res.status', 400));
				break;
			case 'statusAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await fetch(BASE + path);',
					'  ' + A.lt('res.status', 400, 'path'),
					'}'
				);
				break;
			case 'title':
				go(check.path);
				body.push('const title = ' + D.title + ';', A.filled('title'));
				break;
			case 'titleAll':
				body.push(
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  ' + D.go('path'),
					'  ' + A.filled(D.title, 'path'),
					'}'
				);
				break;
			case 'count':
				go(check.path);
				if (D.ranked) {
					const found = rankedLocator(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push('const found = await ' + found.locator + '.count();', A[check.op]('found', check.n));
				} else {
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push('const found = ' + D.count(found.selector) + ';', A[check.op]('found', check.n));
				}
				break;
			case 'attr':
				go(check.path);
				if (D.ranked) {
					const found = rankedLocator(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'const value = ((await ' + found.locator + '.first().getAttribute(' + q(check.attr) + ')) || "").trim();',
						A.filled('value')
					);
				} else {
					const found = rankedCss(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push('const value = ' + D.attr(found.selector, check.attr) + ';', A.filled('value'));
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'const description = ' + D.run(META_JS) + ';',
					A.gte('description.length', check.min),
					A.lte('description.length', check.max)
				);
				break;
			case 'headers':
				body.push('const res = await fetch(BASE + ' + q(check.path) + ');');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? A.match(
									'[' +
										headerNames(rule)
											.map((n) => 'res.headers.get(' + q(n) + ')')
											.join(', ') +
										'].join(" ")',
									'/' + rule.pattern + '/i'
								)
							: A.truthy('res.headers.get(' + q(rule.name) + ')', q(rule.name))
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'const res = await fetch(BASE + ' + q(check.path) + ');',
					A.noMatch('res.headers.get(' + q(check.name) + ') || ""', '/\\d/')
				);
				break;
			case 'httpsRedirect':
				body.push(
					'const res = await fetch("http://" + HOST + "/", { redirect: "manual" });',
					A.oneOf('[301, 302, 307, 308]', 'res.status'),
					A.match('res.headers.get("location") || ""', '/^https:\\/\\//')
				);
				break;
			case 'notFound':
				body.push('const res = await fetch(BASE + ' + q(MISSING_PATH) + ');', A.oneOf('[404, 410]', 'res.status'));
				break;
			case 'robotsSitemap':
				body.push('const res = await fetch(BASE + "/robots.txt");', A.match('await res.text()', '/^sitemap:/im'));
				break;
			case 'text':
				body.push(
					'const res = await fetch(' + urlOf(check, q) + ');',
					(check.match ? A.match : A.noMatch)('await res.text()', 'new RegExp(' + q(check.pattern) + ', "im")')
				);
				break;
			case 'budget':
				body.push(
					'const started = Date.now();',
					'const res = await fetch(BASE + ' + q(check.path) + ');',
					'const body = await res.arrayBuffer();',
					A.lt('res.status', 400),
					A.lt('Date.now() - started', check.ms),
					A.lt('body.byteLength', check.bytes)
				);
				break;
			case 'viewport':
				body.push(D.size(check.width, check.height));
				go(check.path);
				body.push('const overflow = ' + D.run(OVERFLOW_JS) + ';', A.lte('overflow', 1));
				break;
			case 'journey':
				body.push(D.size(1280, 800));
				go(check.path);
				if (D.ranked) {
					const found = journeyLocatorLines(check);
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						...found.lines,
						A.match('label', 'new RegExp(' + q(regexText(check.text)) + ')'),
						'await link.click();',
						D.waitPath(check.target)
					);
				} else
					body.push(
						'const label = ' + D.run(LABEL_JS, q(check.selector)) + ';',
						A.match('label', 'new RegExp(' + q(regexText(check.text)) + ')'),
						D.click(check.selector),
						D.waitPath(check.target)
					);
				if (check.h1)
					body.push(
						'const heading = ' + D.run(H1_JS) + ';',
						A.match('heading', 'new RegExp(' + q(regexText(check.h1)) + ')')
					);
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'const hrefs = ' + D.run(LINKS_JS, '{ base: BASE, max: ' + check.max + ' }') + ';',
					'for (const href of hrefs) {',
					'  const res = await fetch(href);',
					'  ' + A.lt('res.status', 400, 'href'),
					'}'
				);
				break;
			case 'axe':
				body.push(
					'const axe = await (await fetch(' + q(AXE_URL) + ')).text();',
					'const problems = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  ' + D.go('path'),
					'  ' + D.inject('axe'),
					'  problems.push(...(' +
						D.run(pageProbe(AXE_PROBE), JSON.stringify(check.rules)) +
						').map((problem) => path + " " + problem));',
					'}',
					A.none('problems')
				);
				break;
			case 'setCookies':
				body.push(
					'const loose = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  const res = await fetch(BASE + path);',
					'  loose.push(...res.headers.getSetCookie().filter(' +
						LOOSE_JS +
						').map((line) => path + " " + line.split("=")[0].trim()));',
					'}',
					A.none('loose')
				);
				break;
			case 'trackers':
				go(check.path);
				body.push('const problems = ' + D.run(pageProbe(TRACKERS_PROBE), String(check.wait)) + ';', A.none('problems'));
				break;
			case 'probe':
				body.push(
					'const problems = [];',
					'for (const path of ' + JSON.stringify(check.paths) + ') {',
					'  ' + D.go('path'),
					'  problems.push(...(' +
						D.run(pageProbe(PROBES[check.probe]), JSON.stringify(check.args)) +
						').map((problem) => path + " " + problem));',
					'}',
					A.none('problems')
				);
				break;
			default:
				break;
		}
		return body;
	}

	const RUNNERS = {
		Jest: { test: 'test', skip: 'test.skip', args: '', A: EXPECT, D: PAGE_DOM },
		Vitest: { test: 'test', skip: 'test.skip', args: '', A: EXPECT, D: PAGE_DOM },
		Mocha: { test: 'it', skip: 'it.skip', args: '', A: ASSERT, D: PAGE_DOM },
		CodeceptJS: { test: 'Scenario', skip: 'xScenario', args: '{ I }', A: ASSERT, D: CODECEPT_DOM },
	};

	function jsRunner(framework, item, check, parts) {
		const runner = RUNNERS[framework];
		const head = ['// ' + parts.step, '// Expected: ' + parts.expected];
		if (check.kind === 'manual') {
			return runner.skip + '(' + q(name(item)) + ', () => {\n' + indent(head.concat(['// ' + PERSON]), '  ') + '\n});';
		}
		return (
			runner.test +
			'(' +
			q(name(item)) +
			', async (' +
			runner.args +
			') => {\n' +
			indent(head.concat(jsBody(check, runner.A, runner.D)), '  ') +
			'\n});'
		);
	}

	const SELENIDE_DOM = {
		go: (url) => 'open(BASE + ' + url + ');',
		count: (selector) => '$$(' + q(selector) + ').size()',
		title: 'Objects.toString(title(), "").trim()',
		attr: (selector, attr) => 'Objects.toString($(' + q(selector) + ').getAttribute(' + q(attr) + '), "").trim()',
		run: (script, arg) => 'executeJavaScript(' + q(script) + (arg ? ', ' + arg : '') + ')',
		runAsync: (script, arg) => 'executeAsyncJavaScript(' + q(script) + ', ' + arg + ')',
		inject: (source) => 'executeJavaScript(' + source + ');',
		size: (width, height) =>
			'WebDriverRunner.getWebDriver().manage().window().setSize(new Dimension(' + width + ', ' + height + '));',
		reload: 'refresh();',
		click: (selector) => '$(' + q(selector) + ').click();',
	};

	const WEBDRIVER_DOM = {
		go: (url) => 'driver.get(BASE + ' + url + ');',
		count: (selector) => 'driver.findElements(By.cssSelector(' + q(selector) + ')).size()',
		title: 'Objects.toString(driver.getTitle(), "").trim()',
		attr: (selector, attr) =>
			'Objects.toString(driver.findElement(By.cssSelector(' +
			q(selector) +
			')).getAttribute(' +
			q(attr) +
			'), "").trim()',
		run: (script, arg) => '((JavascriptExecutor) driver).executeScript(' + q(script) + (arg ? ', ' + arg : '') + ')',
		runAsync: (script, arg) => '((JavascriptExecutor) driver).executeAsyncScript(' + q(script) + ', ' + arg + ')',
		inject: (source) => '((JavascriptExecutor) driver).executeScript(' + source + ');',
		size: (width, height) => 'driver.manage().window().setSize(new Dimension(' + width + ', ' + height + '));',
		reload: 'driver.navigate().refresh();',
		click: (selector) => 'driver.findElement(By.cssSelector(' + q(selector) + ')).click();',
	};

	function javaBody(check, D) {
		const body = [];
		const go = (path) => body.push(D.go(q(path)));
		const ok = (condition, why) => 'assertTrue(' + condition + ', ' + why + ');';
		const header = (rule) => 'res.headers().firstValue(' + q(rule) + ').orElse("")';
		switch (check.kind) {
			case 'status':
				body.push(
					'HttpResponse<byte[]> res = get(BASE + ' + q(check.path) + ');',
					ok('res.statusCode() < 400', '"status " + res.statusCode()')
				);
				break;
			case 'statusAll':
				body.push(
					'for (String path : List.of(' + check.paths.map(q).join(', ') + ')) {',
					'  ' + ok('get(BASE + path).statusCode() < 400', 'path'),
					'}'
				);
				break;
			case 'title':
				go(check.path);
				body.push(ok('!' + D.title + '.isEmpty()', '"title"'));
				break;
			case 'titleAll':
				body.push(
					'for (String path : List.of(' + check.paths.map(q).join(', ') + ')) {',
					'  ' + D.go('path'),
					'  ' + ok('!' + D.title + '.isEmpty()', 'path'),
					'}'
				);
				break;
			case 'count':
				go(check.path);
				{
					const found = rankedCss(check, '//');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'int found = ' + D.count(found.selector) + ';',
						ok('found ' + OPS_PY[check.op] + ' ' + check.n, '"found " + found')
					);
				}
				break;
			case 'attr':
				go(check.path);
				{
					const found = rankedCss(check, '//');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(ok('!' + D.attr(found.selector, check.attr) + '.isEmpty()', q(found.selector + ' ' + check.attr)));
				}
				break;
			case 'metaLength':
				go(check.path);
				body.push(
					'String description = Objects.toString(' + D.run(META_SCRIPT) + ', "");',
					ok(
						'description.length() >= ' + check.min + ' && description.length() <= ' + check.max,
						'"length " + description.length()'
					)
				);
				break;
			case 'headers':
				body.push('HttpResponse<byte[]> res = get(BASE + ' + q(check.path) + ');');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? ok(
									'Pattern.compile(' +
										q(rule.pattern) +
										', Pattern.CASE_INSENSITIVE).matcher(' +
										headerNames(rule).map(header).join(' + " " + ') +
										').find()',
									q(headerLabel(rule))
								)
							: ok('res.headers().firstValue(' + q(rule.name) + ').isPresent()', q(rule.name))
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'HttpResponse<byte[]> res = get(BASE + ' + q(check.path) + ');',
					ok('!Pattern.compile("\\\\d").matcher(' + header(check.name) + ').find()', q(check.name))
				);
				break;
			case 'httpsRedirect':
				body.push(
					'HttpResponse<byte[]> res = RAW.send(request("http://" + HOST + "/"), HttpResponse.BodyHandlers.ofByteArray());',
					ok('List.of(301, 302, 307, 308).contains(res.statusCode())', '"status " + res.statusCode()'),
					ok(header('location') + '.startsWith("https://")', '"location"')
				);
				break;
			case 'notFound':
				body.push(
					'int status = get(BASE + ' + q(MISSING_PATH) + ').statusCode();',
					ok('status == 404 || status == 410', '"status " + status')
				);
				break;
			case 'robotsSitemap':
				body.push(
					'String robots = new String(get(BASE + "/robots.txt").body(), StandardCharsets.UTF_8);',
					ok(
						'Pattern.compile("^sitemap:", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE).matcher(robots).find()',
						'"sitemap"'
					)
				);
				break;
			case 'text':
				body.push(
					'String text = new String(get(' + urlOf(check, q) + ').body(), StandardCharsets.UTF_8);',
					ok(
						(check.match ? '' : '!') +
							'Pattern.compile(' +
							q(check.pattern) +
							', Pattern.CASE_INSENSITIVE | Pattern.MULTILINE).matcher(text).find()',
						q(check.url || check.path)
					)
				);
				break;
			case 'budget':
				body.push(
					'long started = System.nanoTime();',
					'HttpResponse<byte[]> res = get(BASE + ' + q(check.path) + ');',
					'long elapsedMs = (System.nanoTime() - started) / 1_000_000;',
					ok('res.statusCode() < 400', '"status " + res.statusCode()'),
					ok('elapsedMs < ' + check.ms, 'elapsedMs + " ms"'),
					ok('res.body().length < ' + check.bytes, 'res.body().length + " bytes"')
				);
				break;
			case 'viewport':
				go(check.path);
				body.push(D.size(check.width, check.height), D.reload);
				body.push(
					'long overflow = ((Number) ' + D.run(OVERFLOW_SCRIPT) + ').longValue();',
					ok('overflow <= 1', 'overflow + " px"')
				);
				break;
			case 'journey':
				go(check.path);
				body.push(D.size(1280, 800), D.reload);
				body.push(
					'String label = Objects.toString(' + D.run(LABEL_SCRIPT, q(check.selector)) + ', "");',
					ok('label.contains(' + q(check.text) + ')', 'label'),
					D.click(check.selector),
					'for (int i = 0; i < 75 && !' +
						q(check.target) +
						'.equals(' +
						D.run(PATH_SCRIPT) +
						'); i++) Thread.sleep(200);',
					ok(q(check.target) + '.equals(' + D.run(PATH_SCRIPT) + ')', q(check.target))
				);
				if (check.h1)
					body.push(
						'String heading = Objects.toString(' + D.run(H1_SCRIPT) + ', "");',
						ok('heading.contains(' + q(check.h1) + ')', 'heading')
					);
				break;
			case 'linksResolve':
				go(check.path);
				body.push(
					'List<?> hrefs = (List<?>) ' + D.run(linksScript(check.max), 'BASE') + ';',
					'for (Object href : hrefs) {',
					'  ' + ok('get(String.valueOf(href)).statusCode() < 400', 'String.valueOf(href)'),
					'}'
				);
				break;
			case 'axe':
				body.push(
					'String axe = new String(get(' + q(AXE_URL) + ').body(), StandardCharsets.UTF_8);',
					'List<String> problems = new ArrayList<>();',
					'for (String path : List.of(' + check.paths.map(q).join(', ') + ')) {',
					'  ' + D.go('path'),
					'  ' + D.inject('axe'),
					'  for (Object problem : (List<?>) ' +
						D.runAsync(asyncScript(AXE_PROBE), 'List.of(' + check.rules.map(q).join(', ') + ')') +
						') problems.add(path + " " + problem);',
					'}',
					ok('problems.isEmpty()', 'String.valueOf(problems)')
				);
				break;
			case 'setCookies':
				body.push(
					'List<String> loose = new ArrayList<>();',
					'for (String path : List.of(' + check.paths.map(q).join(', ') + ')) {',
					'  for (String line : get(BASE + path).headers().allValues("set-cookie")) {',
					'    String cookie = line.split("=", 2)[0].trim();',
					'    boolean secure = Pattern.compile(' + q(SECURE_RE) + ', Pattern.CASE_INSENSITIVE).matcher(line).find();',
					'    boolean httpOnly = Pattern.compile(' +
						q(HTTPONLY_RE) +
						', Pattern.CASE_INSENSITIVE).matcher(line).find();',
					'    if (!secure || (!httpOnly && Pattern.compile(' +
						q(SESSION_COOKIE) +
						', Pattern.CASE_INSENSITIVE).matcher(cookie).find())) loose.add(path + " " + cookie);',
					'  }',
					'}',
					ok('loose.isEmpty()', 'String.valueOf(loose)')
				);
				break;
			case 'trackers':
				go(check.path);
				body.push(
					'List<?> problems = (List<?>) ' + D.runAsync(asyncScript(TRACKERS_PROBE), String(check.wait)) + ';',
					ok('problems.isEmpty()', 'String.valueOf(problems)')
				);
				break;
			case 'probe':
				body.push(
					'List<String> problems = new ArrayList<>();',
					'for (String path : List.of(' + check.paths.map(q).join(', ') + ')) {',
					'  ' + D.go('path'),
					'  for (Object problem : (List<?>) ' +
						D.runAsync(asyncScript(PROBES[check.probe]), 'List.of(' + check.args.map(q).join(', ') + ')') +
						') problems.add(path + " " + problem);',
					'}',
					ok('problems.isEmpty()', 'String.valueOf(problems)')
				);
				break;
			default:
				break;
		}
		return body;
	}

	function javaMethod(item) {
		return item.id.toLowerCase().replace(/[^a-z0-9]+/g, '');
	}

	function javaComments(parts) {
		return ['// ' + javaDoc(parts.step), '// Expected: ' + javaDoc(parts.expected)];
	}

	function selenide(item, check, parts) {
		const head = javaComments(parts);
		if (check.kind === 'manual') {
			return [
				'@Test',
				'@Disabled(' + q(PERSON) + ')',
				'@DisplayName(' + q(name(item)) + ')',
				'void ' + javaMethod(item) + '() {',
				indent(head, '  '),
				'}',
			].join('\n');
		}
		return [
			'@Test',
			'@DisplayName(' + q(name(item)) + ')',
			'void ' + javaMethod(item) + '() throws Exception {',
			indent(head.concat(javaBody(check, SELENIDE_DOM)), '  '),
			'}',
		].join('\n');
	}

	function testng(item, check, parts) {
		const head = javaComments(parts);
		if (check.kind === 'manual') {
			return [
				'@Test(enabled = false, description = ' + q(name(item)) + ')',
				'public void ' + javaMethod(item) + '() {',
				indent(head.concat(['// ' + PERSON]), '  '),
				'}',
			].join('\n');
		}
		return [
			'@Test(description = ' + q(name(item)) + ')',
			'public void ' + javaMethod(item) + '() throws Exception {',
			indent(head.concat(javaBody(check, WEBDRIVER_DOM)), '  '),
			'}',
		].join('\n');
	}

	function rb(value) {
		return q(value).replace(/#/g, '\\#');
	}

	function watir(item, check, parts) {
		const head = ['# ' + parts.step, '# Expected: ' + parts.expected];
		if (check.kind === 'manual') {
			return 'it ' + rb(name(item)) + ', skip: ' + rb(PERSON) + ' do\n' + indent(head, '  ') + '\nend';
		}
		const body = [];
		const go = (url) => body.push('@browser.goto(BASE + ' + url + ')');
		const opRuby = { eq: 'eq(', gte: 'be >= ', lte: 'be <= ' };
		switch (check.kind) {
			case 'status':
				body.push('expect(http_get(BASE + ' + rb(check.path) + ').code.to_i).to be < 400');
				break;
			case 'statusAll':
				body.push(
					'[' + check.paths.map(rb).join(', ') + '].each do |path|',
					'  expect(http_get(BASE + path).code.to_i).to be < 400',
					'end'
				);
				break;
			case 'title':
				go(rb(check.path));
				body.push('expect(@browser.title.strip).not_to be_empty');
				break;
			case 'titleAll':
				body.push(
					'[' + check.paths.map(rb).join(', ') + '].each do |path|',
					'  @browser.goto(BASE + path)',
					'  expect(@browser.title.strip).not_to be_empty',
					'end'
				);
				break;
			case 'count':
				go(rb(check.path));
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'found = @browser.elements(css: ' + rb(found.selector) + ').count',
						'expect(found).to ' + opRuby[check.op] + check.n + (check.op === 'eq' ? ')' : '')
					);
				}
				break;
			case 'attr':
				go(rb(check.path));
				{
					const found = rankedCss(check, '#');
					if (found.fallbacks) body.push(found.fallbacks);
					body.push(
						'expect(@browser.element(css: ' +
							rb(found.selector) +
							').attribute_value(' +
							rb(check.attr) +
							').to_s.strip).not_to be_empty'
					);
				}
				break;
			case 'metaLength':
				go(rb(check.path));
				body.push(
					'description = @browser.execute_script(' + rb(META_SCRIPT) + ').to_s',
					'expect(description.length).to be_between(' + check.min + ', ' + check.max + ')'
				);
				break;
			case 'headers':
				body.push('res = http_get(BASE + ' + rb(check.path) + ')');
				check.rules.forEach((rule) =>
					body.push(
						rule.pattern
							? 'expect([' +
									headerNames(rule)
										.map((n) => 'res[' + rb(n) + ']')
										.join(', ') +
									'].join(" ")).to match(/' +
									rule.pattern +
									'/i)'
							: 'expect(res[' + rb(rule.name) + ']).not_to be_nil'
					)
				);
				break;
			case 'headerNoDigits':
				body.push(
					'res = http_get(BASE + ' + rb(check.path) + ')',
					'expect(res[' + rb(check.name) + '].to_s).not_to match(/\\d/)'
				);
				break;
			case 'httpsRedirect':
				body.push(
					'res = http_get_raw("http://" + HOST + "/")',
					'expect([301, 302, 307, 308]).to include(res.code.to_i)',
					'expect(res["location"].to_s).to start_with("https://")'
				);
				break;
			case 'notFound':
				body.push('expect([404, 410]).to include(http_get(BASE + ' + rb(MISSING_PATH) + ').code.to_i)');
				break;
			case 'robotsSitemap':
				body.push('expect(http_get(BASE + "/robots.txt").body.to_s).to match(/^sitemap:/i)');
				break;
			case 'text':
				body.push(
					'expect(http_get(' +
						urlOf(check, rb) +
						').body.to_s).' +
						(check.match ? 'to' : 'not_to') +
						' match(Regexp.new(' +
						rb(check.pattern) +
						', Regexp::IGNORECASE))'
				);
				break;
			case 'budget':
				body.push(
					'started = Process.clock_gettime(Process::CLOCK_MONOTONIC)',
					'res = http_get(BASE + ' + rb(check.path) + ')',
					'elapsed_ms = (Process.clock_gettime(Process::CLOCK_MONOTONIC) - started) * 1000',
					'expect(res.code.to_i).to be < 400',
					'expect(elapsed_ms).to be < ' + check.ms,
					'expect(res.body.to_s.bytesize).to be < ' + check.bytes
				);
				break;
			case 'viewport':
				body.push('@browser.window.resize_to(' + check.width + ', ' + check.height + ')');
				go(rb(check.path));
				body.push('overflow = @browser.execute_script(' + rb(OVERFLOW_SCRIPT) + ')', 'expect(overflow).to be <= 1');
				break;
			case 'journey':
				body.push('@browser.window.resize_to(1280, 800)');
				go(rb(check.path));
				body.push(
					'expect(@browser.execute_script(' +
						rb(LABEL_SCRIPT) +
						', ' +
						rb(check.selector) +
						').to_s).to include(' +
						rb(check.text) +
						')',
					'@browser.element(css: ' + rb(check.selector) + ').click',
					'Watir::Wait.until(timeout: 15) { @browser.execute_script(' +
						rb(PATH_SCRIPT) +
						') == ' +
						rb(check.target) +
						' }'
				);
				if (check.h1)
					body.push('expect(@browser.execute_script(' + rb(H1_SCRIPT) + ').to_s).to include(' + rb(check.h1) + ')');
				break;
			case 'linksResolve':
				go(rb(check.path));
				body.push(
					'hrefs = @browser.execute_script(' + rb(linksScript(check.max)) + ', BASE)',
					'hrefs.each do |href|',
					'  expect(http_get(href).code.to_i).to be < 400',
					'end'
				);
				break;
			case 'axe':
				body.push(
					'axe = http_get(' + rb(AXE_URL) + ').body.to_s',
					'problems = []',
					'[' + check.paths.map(rb).join(', ') + '].each do |path|',
					'  @browser.goto(BASE + path)',
					'  @browser.execute_script(axe)',
					'  problems += @browser.driver.execute_async_script(' +
						rb(asyncScript(AXE_PROBE)) +
						', [' +
						check.rules.map(rb).join(', ') +
						']).map { |problem| "#{path} #{problem}" }',
					'end',
					'expect(problems).to be_empty'
				);
				break;
			case 'setCookies':
				body.push(
					'loose = []',
					'[' + check.paths.map(rb).join(', ') + '].each do |path|',
					'  (http_get(BASE + path).get_fields("set-cookie") || []).each do |line|',
					'    name = line.split("=", 2).first.to_s.strip',
					'    loose << "#{path} #{name}" if line !~ /' +
						SECURE_RE +
						'/i || (name =~ /' +
						SESSION_COOKIE +
						'/i && line !~ /' +
						HTTPONLY_RE +
						'/i)',
					'  end',
					'end',
					'expect(loose).to be_empty'
				);
				break;
			case 'trackers':
				go(rb(check.path));
				body.push(
					'expect(@browser.driver.execute_async_script(' +
						rb(asyncScript(TRACKERS_PROBE)) +
						', ' +
						check.wait +
						')).to be_empty'
				);
				break;
			case 'probe':
				body.push(
					'problems = []',
					'[' + check.paths.map(rb).join(', ') + '].each do |path|',
					'  @browser.goto(BASE + path)',
					'  problems += @browser.driver.execute_async_script(' +
						rb(asyncScript(PROBES[check.probe])) +
						', [' +
						check.args.map(rb).join(', ') +
						']).map { |problem| "#{path} #{problem}" }',
					'end',
					'expect(problems).to be_empty'
				);
				break;
			default:
				break;
		}
		return 'it ' + rb(name(item)) + ' do\n' + indent(head.concat(body), '  ') + '\nend';
	}

	const OPS_WORD = { eq: 'exactly', gte: 'at least', lte: 'at most' };
	const GHERKIN_FW = ['Cucumber', 'Behave', 'Reqnroll'];

	function gq(value) {
		return '"' + oneLine(value).replace(/"/g, "'") + '"';
	}

	function gCell(value) {
		return String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
	}

	function scenario(item, tags, steps, notes) {
		let last = '';
		const lines = steps.map((step) => {
			if (step.charAt(0) === '|') return '    ' + step;
			const word = step.split(' ')[0];
			const text = word === last ? 'And' + step.slice(word.length) : step;
			last = word;
			return '  ' + text;
		});
		return notes
			.map((note) => '# ' + note)
			.concat([['@' + item.id].concat(tags).join(' '), 'Scenario: ' + name(item)], lines)
			.join('\n');
	}

	function gherkin(item, check, parts) {
		const notes = [parts.step, 'Expected: ' + parts.expected];
		const steps = [];
		const open = (path) => steps.push('Given the page ' + gq(path) + ' is open');
		const table = (paths) => ['| path |'].concat(paths.map((path) => '| ' + gCell(path) + ' |'));
		switch (check.kind) {
			case 'status':
				steps.push('Then ' + gq(check.path) + ' answers with a status below 400');
				break;
			case 'statusAll':
				steps.push('Then each of these paths answers with a status below 400:', ...table(check.paths));
				break;
			case 'title':
				open(check.path);
				steps.push('Then the page title is not empty');
				break;
			case 'titleAll':
				steps.push('Then each of these paths has a page title:', ...table(check.paths));
				break;
			case 'count':
				open(check.path);
				{
					const found = rankedCss(check, '#');
					steps.push('Then the count of ' + gq(found.selector) + ' elements is ' + OPS_WORD[check.op] + ' ' + check.n);
				}
				break;
			case 'attr':
				open(check.path);
				{
					const found = rankedCss(check, '#');
					steps.push('Then the ' + gq(found.selector) + ' element has a ' + gq(check.attr) + ' attribute');
				}
				break;
			case 'metaLength':
				open(check.path);
				steps.push('Then the meta description is between ' + check.min + ' and ' + check.max + ' characters long');
				break;
			case 'headers':
				check.rules.forEach((rule) =>
					steps.push(
						rule.pattern
							? 'Then the ' + gq(headerLabel(rule)) + ' header of ' + gq(check.path) + ' matches ' + gq(rule.pattern)
							: 'Then ' + gq(check.path) + ' sends the ' + gq(rule.name) + ' header'
					)
				);
				break;
			case 'headerNoDigits':
				steps.push('Then the ' + gq(check.name) + ' header of ' + gq(check.path) + ' shows no version number');
				break;
			case 'httpsRedirect':
				steps.push('Then plain http redirects to https');
				break;
			case 'notFound':
				steps.push('Then an unknown path answers with 404 or 410');
				break;
			case 'robotsSitemap':
				steps.push('Then robots.txt advertises a sitemap');
				break;
			case 'text':
				steps.push(
					'Then the body of ' +
						gq(check.url || check.path) +
						(check.match ? ' matches ' : ' does not match ') +
						gq(check.pattern)
				);
				break;
			case 'budget':
				steps.push(
					'Then ' + gq(check.path) + ' answers within ' + check.ms + ' ms and under ' + check.bytes + ' bytes'
				);
				break;
			case 'viewport':
				steps.push('Given the viewport is ' + check.width + ' by ' + check.height + ' pixels');
				open(check.path);
				steps.push('Then the page does not scroll sideways');
				break;
			case 'journey':
				steps.push('Given the viewport is 1280 by 800 pixels');
				open(check.path);
				steps.push(
					'When the visitor clicks the ' + gq(check.selector) + ' link labelled ' + gq(check.text),
					'Then the address path becomes ' + gq(check.target)
				);
				if (check.h1) steps.push('Then the first h1 contains ' + gq(check.h1));
				break;
			case 'linksResolve':
				open(check.path);
				steps.push('Then the first ' + check.max + ' same-host links on the page resolve');
				break;
			case 'axe':
				steps.push(
					'Then axe-core finds no ' + gq(check.rules.join(', ')) + ' violation on these paths:',
					...table(check.paths)
				);
				break;
			case 'setCookies':
				steps.push(
					'Then cookies set by these paths are Secure, and HttpOnly when they carry a session:',
					...table(check.paths)
				);
				break;
			case 'trackers':
				open(check.path);
				steps.push(
					'Then no tracker request or tracking cookie appears in the first ' +
						Math.round(check.wait / 1000) +
						' seconds'
				);
				break;
			case 'probe':
				check.paths.forEach((path) =>
					steps.push(
						'Then the ' + gq(check.probe) + ' page check finds no problem on ' + gq(path) + ' with these values:',
						'| value |',
						...check.args.map((arg) => '| ' + gCell(arg) + ' |')
					)
				);
				break;
			default:
				return scenario(
					item,
					['@manual', '@ignore'],
					['Given this case is run by a person with access the owner provides'],
					notes
				);
		}
		return scenario(item, [], steps, notes);
	}

	function regexText(value) {
		return oneLine(value)
			.slice(0, 60)
			.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}

	function maestroFile(item) {
		return 'maestro/' + item.id.toLowerCase() + '.yaml';
	}

	function maestro(item, check, ctx, parts, sign) {
		const mark = oneLine(sign && sign.mark);
		const tablet = check.width >= TABLET.width;
		const shot = item.id.toLowerCase() + '-' + (tablet ? 'tablet' : 'phone');
		const heading = ctx.h1 ? regexText(ctx.h1) + '.*' : '';
		const lines = [
			'# ' + ctx.label + (mark ? ' · ' + mark : ''),
			'# ' + name(item),
			'# ' + parts.step,
			'# Expected: ' + parts.expected,
			'# Run on ' +
				(tablet ? 'a tablet' : 'a phone') +
				' emulator or device with Chrome (about ' +
				check.width +
				' x ' +
				check.height +
				' CSS pixels).',
			'# Maestro drives the device, not the page script: a sideways swipe that leaves the heading in place and the screenshots stand in for the overflow measurement.',
			'appId: com.android.chrome',
			'name: ' + q(name(item)),
			'tags:',
			'  - ' + (tablet ? 'tablet' : 'phone'),
			'  - ' + item.id,
			'---',
			'- launchApp:',
			'    clearState: true',
			'- runFlow:',
			'    when:',
			'      visible: "(Use without an account|Accept & continue)"',
			'    commands:',
			'      - tapOn: "(Use without an account|Accept & continue)"',
			'- runFlow:',
			'    when:',
			'      visible: "No thanks"',
			'    commands:',
			'      - tapOn: "No thanks"',
			'- openLink:',
			'    link: ' + q(ctx.base + check.path),
			'    browser: true',
			'- extendedWaitUntil:',
			'    visible:',
			'      id: "com.android.chrome:id/url_bar"',
			'      text: ' + q('.*' + regexText(ctx.host) + '.*'),
			'    timeout: 30000',
		];
		if (heading) lines.push('- extendedWaitUntil:', '    visible: ' + q(heading), '    timeout: 30000');
		lines.push('- takeScreenshot: ' + shot + '-start', '- swipe:', '    direction: LEFT', '    duration: 400');
		if (heading) lines.push('- assertVisible: ' + q(heading));
		lines.push('- takeScreenshot: ' + shot + '-after-swipe');
		return lines.join('\n') + '\n';
	}

	function fill(template, ctx, line) {
		return template
			.replace(/__LINE__/g, () => line)
			.replace(/__BASE__/g, () => q(ctx.base))
			.replace(/__HOST__/g, () => q(ctx.host))
			.replace(/__MISSING__/g, () => q(MISSING_PATH))
			.replace(/__AXE_URL__/g, () => q(AXE_URL))
			.replace(/__AXE_PAGE__/g, () => pageProbe(AXE_PROBE))
			.replace(/__TRACKERS_PAGE__/g, () => pageProbe(TRACKERS_PROBE))
			.replace(/__LOOSE__/g, () => LOOSE_JS)
			.replace(/__AXE_SCRIPT__/g, () => q(asyncScript(AXE_PROBE)))
			.replace(/__TRACKERS_SCRIPT__/g, () => q(asyncScript(TRACKERS_PROBE)))
			.replace(
				/__PROBES_PAGE__/g,
				() =>
					'{\n' +
					Object.keys(PROBES)
						.map((key) => '  ' + q(key) + ': ' + pageProbe(PROBES[key]))
						.join(',\n') +
					'\n}'
			)
			.replace(
				/__PROBES_SCRIPT__/g,
				() =>
					'{\n' +
					Object.keys(PROBES)
						.map((key) => '    ' + q(key) + ': ' + q(asyncScript(PROBES[key])) + ',')
						.join('\n') +
					'\n}'
			)
			.replace(
				/__PROBES_CS__/g,
				() =>
					'new Dictionary<string, string>\n        {\n' +
					Object.keys(PROBES)
						.map((key) => '            { ' + q(key) + ', ' + q(asyncScript(PROBES[key])) + ' }')
						.join(',\n') +
					'\n        }'
			)
			.replace(/__SESSION__/g, () => q(SESSION_COOKIE));
	}

	const CUCUMBER_STEPS = String.raw`// __LINE__
// Step definitions for qa-lab.feature. Runs with @cucumber/cucumber and the Playwright library on Node 18 or later.
const { Given, Then, BeforeAll, AfterAll, Before, After, setDefaultTimeout } = require("@cucumber/cucumber");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const BASE = __BASE__;
const HOST = __HOST__;
const MISSING = __MISSING__;
const PROBES = __PROBES_PAGE__;

setDefaultTimeout(60 * 1000);
let browser;
BeforeAll(async () => { browser = await chromium.launch(); });
AfterAll(async () => { await browser.close(); });
Before(async function () { this.page = await browser.newPage(); });
After(async function () { await this.page.close(); });

Given(/^this case is run by a person with access the owner provides$/, function () {
  return "skipped";
});

Given(/^the viewport is (\d+) by (\d+) pixels$/, async function (width, height) {
  await this.page.setViewportSize({ width: Number(width), height: Number(height) });
});

Given(/^the page "([^"]*)" is open$/, async function (path) {
  await this.page.goto(BASE + path);
});

Then(/^the page title is not empty$/, async function () {
  assert.notEqual((await this.page.title()).trim(), "");
});

Then(/^the count of "([^"]*)" elements is (exactly|at least|at most) (\d+)$/, async function (selector, op, n) {
  const found = await this.page.locator(selector).count();
  const want = Number(n);
  assert.ok(op === "exactly" ? found === want : op === "at least" ? found >= want : found <= want, selector + ": " + found);
});

Then(/^the "([^"]*)" element has a "([^"]*)" attribute$/, async function (selector, attr) {
  const value = await this.page.locator(selector).first().getAttribute(attr);
  assert.notEqual((value || "").trim(), "", selector + " " + attr);
});

Then(/^the meta description is between (\d+) and (\d+) characters long$/, async function (min, max) {
  const description = await this.page.evaluate(() => (document.querySelector('meta[name="description"]') || {}).content || "");
  assert.ok(description.length >= Number(min) && description.length <= Number(max), "length " + description.length);
});

Then(/^the page does not scroll sideways$/, async function () {
  const overflow = await this.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, overflow + " px");
});

Then(/^the visitor clicks the "([^"]*)" link labelled "([^"]*)"$/, async function (selector, label) {
  const link = this.page.locator(selector).first();
  const text = ((await link.textContent()) || "").replace(/\s+/g, " ").trim();
  assert.ok(text.includes(label), selector + ": " + text);
  await link.click();
});

Then(/^the address path becomes "([^"]*)"$/, async function (path) {
  await this.page.waitForURL((url) => url.pathname === path);
});

Then(/^the first h1 contains "([^"]*)"$/, async function (text) {
  const heading = await this.page.evaluate(() => ((document.querySelector("h1") || {}).textContent || "").replace(/\s+/g, " ").trim());
  assert.ok(heading.includes(text), heading);
});

Then(/^the first (\d+) same-host links on the page resolve$/, async function (max) {
  const hrefs = await this.page.evaluate(({ base, limit }) => [...new Set([...document.querySelectorAll("a[href]")].map((link) => link.href.split("#")[0]).filter((href) => href.startsWith(base)))].slice(0, limit), { base: BASE, limit: Number(max) });
  for (const href of hrefs) assert.ok((await fetch(href)).status < 400, href);
});

Then(/^"([^"]*)" answers with a status below 400$/, async function (path) {
  assert.ok((await fetch(BASE + path)).status < 400, path);
});

Then(/^each of these paths answers with a status below 400:$/, async function (table) {
  for (const row of table.hashes()) assert.ok((await fetch(BASE + row.path)).status < 400, row.path);
});

Then(/^each of these paths has a page title:$/, async function (table) {
  for (const row of table.hashes()) {
    await this.page.goto(BASE + row.path);
    assert.notEqual((await this.page.title()).trim(), "", row.path);
  }
});

Then(/^"([^"]*)" sends the "([^"]*)" header$/, async function (path, header) {
  assert.ok((await fetch(BASE + path)).headers.get(header), header);
});

Then(/^the "([^"]*)" header of "([^"]*)" matches "([^"]*)"$/, async function (header, path, pattern) {
  const res = await fetch(BASE + path);
  assert.match(header.split(" or ").map((name) => res.headers.get(name) || "").join(" "), new RegExp(pattern, "i"));
});

Then(/^the "([^"]*)" header of "([^"]*)" shows no version number$/, async function (header, path) {
  const res = await fetch(BASE + path);
  assert.doesNotMatch(res.headers.get(header) || "", /\d/);
});

Then(/^plain http redirects to https$/, async function () {
  const res = await fetch("http://" + HOST + "/", { redirect: "manual" });
  assert.ok([301, 302, 307, 308].includes(res.status), String(res.status));
  assert.match(res.headers.get("location") || "", /^https:\/\//);
});

Then(/^an unknown path answers with 404 or 410$/, async function () {
  const res = await fetch(BASE + MISSING);
  assert.ok([404, 410].includes(res.status), String(res.status));
});

Then(/^robots\.txt advertises a sitemap$/, async function () {
  const res = await fetch(BASE + "/robots.txt");
  assert.match(await res.text(), /^sitemap:/im);
});

Then(/^the body of "([^"]*)" (matches|does not match) "([^"]*)"$/, async function (path, verb, pattern) {
  const res = await fetch(/^https?:\/\//.test(path) ? path : BASE + path);
  const text = await res.text();
  if (verb === "matches") assert.match(text, new RegExp(pattern, "im"));
  else assert.doesNotMatch(text, new RegExp(pattern, "im"));
});

Then(/^"([^"]*)" answers within (\d+) ms and under (\d+) bytes$/, async function (path, ms, bytes) {
  const started = Date.now();
  const res = await fetch(BASE + path);
  const body = await res.arrayBuffer();
  assert.ok(res.status < 400, String(res.status));
  assert.ok(Date.now() - started < Number(ms), "slower than " + ms + " ms");
  assert.ok(body.byteLength < Number(bytes), body.byteLength + " bytes");
});

Then(/^axe-core finds no "([^"]*)" violation on these paths:$/, async function (rules, table) {
  const axe = await (await fetch(__AXE_URL__)).text();
  const problems = [];
  for (const row of table.hashes()) {
    await this.page.goto(BASE + row.path);
    await this.page.evaluate(axe);
    problems.push(...(await this.page.evaluate(__AXE_PAGE__, rules.split(/,\s*/))).map((problem) => row.path + " " + problem));
  }
  assert.deepEqual(problems, []);
});

Then(/^cookies set by these paths are Secure, and HttpOnly when they carry a session:$/, async function (table) {
  const loose = [];
  for (const row of table.hashes()) {
    const res = await fetch(BASE + row.path);
    loose.push(...res.headers.getSetCookie().filter(__LOOSE__).map((line) => row.path + " " + line.split("=")[0].trim()));
  }
  assert.deepEqual(loose, []);
});

Then(/^no tracker request or tracking cookie appears in the first (\d+) seconds$/, async function (seconds) {
  assert.deepEqual(await this.page.evaluate(__TRACKERS_PAGE__, Number(seconds) * 1000), []);
});

Then(/^the "([^"]*)" page check finds no problem on "([^"]*)" with these values:$/, async function (probe, path, table) {
  await this.page.goto(BASE + path);
  assert.deepEqual(await this.page.evaluate(PROBES[probe], table.hashes().map((row) => row.value)), []);
});
`;

	const BEHAVE_STEPS = String.raw`# __LINE__
# Step definitions for qa_lab.feature. Runs with behave, Selenium, and requests.
import re
import time

import requests
from behave import step, use_step_matcher
from selenium import webdriver
from selenium.webdriver.common.by import By

use_step_matcher("re")

BASE = __BASE__
HOST = __HOST__
MISSING = __MISSING__
AXE_URL = __AXE_URL__
AXE_SCRIPT = __AXE_SCRIPT__
TRACKERS_SCRIPT = __TRACKERS_SCRIPT__
SESSION_COOKIE = __SESSION__
PROBES = __PROBES_SCRIPT__


def driver(context):
    if "driver" not in context.holder:
        options = webdriver.ChromeOptions()
        options.add_argument("--headless=new")
        context.holder["driver"] = webdriver.Chrome(options=options)
    return context.holder["driver"]


@step(r"this case is run by a person with access the owner provides")
def manual(context):
    context.scenario.skip(reason="A person runs this case with access the owner provides.")


@step(r"the viewport is (?P<width>\d+) by (?P<height>\d+) pixels")
def viewport(context, width, height):
    driver(context).set_window_size(int(width), int(height))


@step(r'the page "(?P<path>[^"]*)" is open')
def open_page(context, path):
    driver(context).get(BASE + path)


@step(r"the page title is not empty")
def title_not_empty(context):
    assert driver(context).title.strip()


@step(r'the count of "(?P<selector>[^"]*)" elements is (?P<op>exactly|at least|at most) (?P<n>\d+)')
def element_count(context, selector, op, n):
    found = len(driver(context).find_elements(By.CSS_SELECTOR, selector))
    want = int(n)
    passed = found == want if op == "exactly" else found >= want if op == "at least" else found <= want
    assert passed, f"{selector}: {found}"


@step(r'the "(?P<selector>[^"]*)" element has a "(?P<attr>[^"]*)" attribute')
def has_attribute(context, selector, attr):
    value = driver(context).find_element(By.CSS_SELECTOR, selector).get_attribute(attr) or ""
    assert value.strip(), f"{selector} {attr}"


@step(r"the meta description is between (?P<low>\d+) and (?P<high>\d+) characters long")
def meta_length(context, low, high):
    description = driver(context).execute_script("return (document.querySelector('meta[name=\"description\"]') || {}).content || '';") or ""
    assert int(low) <= len(description) <= int(high), f"length {len(description)}"


@step(r"the page does not scroll sideways")
def no_sideways(context):
    overflow = driver(context).execute_script("return document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 1, f"{overflow} px"


@step(r'the visitor clicks the "(?P<selector>[^"]*)" link labelled "(?P<label>[^"]*)"')
def click_link(context, selector, label):
    text = driver(context).execute_script("return ((document.querySelector(arguments[0]) || {}).textContent || '').replace(/\\s+/g, ' ').trim();", selector) or ""
    assert label in text, f"{selector}: {text}"
    driver(context).find_element(By.CSS_SELECTOR, selector).click()


@step(r'the address path becomes "(?P<path>[^"]*)"')
def path_becomes(context, path):
    for _ in range(75):
        if driver(context).execute_script("return location.pathname") == path:
            return
        time.sleep(0.2)
    assert False, driver(context).current_url


@step(r'the first h1 contains "(?P<text>[^"]*)"')
def h1_contains(context, text):
    heading = driver(context).execute_script("return ((document.querySelector('h1') || {}).textContent || '').replace(/\\s+/g, ' ').trim();") or ""
    assert text in heading, heading


@step(r"the first (?P<limit>\d+) same-host links on the page resolve")
def links_resolve(context, limit):
    hrefs = driver(context).execute_script("return [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href.split('#')[0]).filter((h) => h.startsWith(arguments[0])))].slice(0, arguments[1]);", BASE, int(limit))
    for href in hrefs:
        assert requests.get(href, timeout=30).status_code < 400, href


@step(r'"(?P<path>[^"]*)" answers with a status below 400')
def status(context, path):
    assert requests.get(BASE + path, timeout=30).status_code < 400, path


@step(r"each of these paths answers with a status below 400:")
def status_all(context):
    for row in context.table:
        assert requests.get(BASE + row["path"], timeout=30).status_code < 400, row["path"]


@step(r"each of these paths has a page title:")
def title_all(context):
    for row in context.table:
        driver(context).get(BASE + row["path"])
        assert driver(context).title.strip(), row["path"]


@step(r'"(?P<path>[^"]*)" sends the "(?P<header>[^"]*)" header')
def sends_header(context, path, header):
    assert requests.get(BASE + path, timeout=30).headers.get(header), header


@step(r'the "(?P<header>[^"]*)" header of "(?P<path>[^"]*)" matches "(?P<pattern>[^"]*)"')
def header_matches(context, header, path, pattern):
    headers = requests.get(BASE + path, timeout=30).headers
    value = " ".join(headers.get(name, "") for name in header.split(" or "))
    assert re.search(pattern, value, re.I), header


@step(r'the "(?P<header>[^"]*)" header of "(?P<path>[^"]*)" shows no version number')
def header_no_digits(context, header, path):
    value = requests.get(BASE + path, timeout=30).headers.get(header, "")
    assert not re.search(r"\d", value), header


@step(r"plain http redirects to https")
def https_redirect(context):
    res = requests.get("http://" + HOST + "/", allow_redirects=False, timeout=30)
    assert res.status_code in (301, 302, 307, 308), res.status_code
    assert res.headers.get("location", "").startswith("https://")


@step(r"an unknown path answers with 404 or 410")
def not_found(context):
    assert requests.get(BASE + MISSING, timeout=30).status_code in (404, 410)


@step(r"robots\.txt advertises a sitemap")
def robots_sitemap(context):
    text = requests.get(BASE + "/robots.txt", timeout=30).text
    assert re.search(r"^sitemap:", text, re.I | re.M)


@step(r'the body of "(?P<path>[^"]*)" (?P<verb>matches|does not match) "(?P<pattern>[^"]*)"')
def body_matches(context, path, verb, pattern):
    text = requests.get(path if re.match(r"https?://", path) else BASE + path, timeout=30).text
    assert bool(re.search(pattern, text, re.I | re.M)) == (verb == "matches"), path


@step(r'"(?P<path>[^"]*)" answers within (?P<ms>\d+) ms and under (?P<size>\d+) bytes')
def budget(context, path, ms, size):
    started = time.perf_counter()
    res = requests.get(BASE + path, timeout=30)
    elapsed_ms = (time.perf_counter() - started) * 1000
    assert res.status_code < 400, res.status_code
    assert elapsed_ms < int(ms), f"{elapsed_ms:.0f} ms"
    assert len(res.content) < int(size), f"{len(res.content)} bytes"


@step(r'axe-core finds no "(?P<rules>[^"]*)" violation on these paths:')
def axe_clean(context, rules):
    axe = requests.get(AXE_URL, timeout=30).text
    problems = []
    for row in context.table:
        driver(context).get(BASE + row["path"])
        driver(context).execute_script(axe)
        problems += [row["path"] + " " + problem for problem in driver(context).execute_async_script(AXE_SCRIPT, re.split(r",\s*", rules))]
    assert not problems, problems


@step(r"cookies set by these paths are Secure, and HttpOnly when they carry a session:")
def cookies_flagged(context):
    loose = []
    for row in context.table:
        for line in requests.get(BASE + row["path"], timeout=30).raw.headers.getlist("Set-Cookie"):
            name = line.split("=")[0].strip()
            if not re.search(r";\s*secure\s*(;|$)", line, re.I) or (re.search(SESSION_COOKIE, name, re.I) and not re.search(r";\s*httponly\s*(;|$)", line, re.I)):
                loose.append(row["path"] + " " + name)
    assert not loose, loose


@step(r"no tracker request or tracking cookie appears in the first (?P<seconds>\d+) seconds")
def no_trackers(context, seconds):
    problems = driver(context).execute_async_script(TRACKERS_SCRIPT, int(seconds) * 1000)
    assert not problems, problems


@step(r'the "(?P<probe>[^"]*)" page check finds no problem on "(?P<path>[^"]*)" with these values:')
def probe_clean(context, probe, path):
    driver(context).get(BASE + path)
    problems = driver(context).execute_async_script(PROBES[probe], [row["value"] for row in context.table])
    assert not problems, problems
`;

	const BEHAVE_ENVIRONMENT = String.raw`# __LINE__
# Keeps one browser for the whole behave run and closes it at the end.


def before_all(context):
    context.holder = {}


def after_all(context):
    if context.holder.get("driver"):
        context.holder["driver"].quit()
`;

	const REQNROLL_STEPS = String.raw`// __LINE__
// Step definitions for QaLab.feature. Reqnroll 3 with NUnit 4, Selenium WebDriver, and HttpClient.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net.Http;
using System.Text.RegularExpressions;
using NUnit.Framework;
using OpenQA.Selenium;
using OpenQA.Selenium.Chrome;
using Reqnroll;

namespace QaLab
{
    [Binding]
    public class QaLabSteps
    {
        const string BaseUrl = __BASE__;
        const string Host = __HOST__;
        const string Missing = __MISSING__;
        const string AxeUrl = __AXE_URL__;
        const string AxeScript = __AXE_SCRIPT__;
        const string TrackersScript = __TRACKERS_SCRIPT__;
        const string SessionCookie = __SESSION__;
        static readonly Dictionary<string, string> Probes = __PROBES_CS__;
        static readonly HttpClient Http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = true }) { Timeout = TimeSpan.FromSeconds(30) };
        static readonly HttpClient Raw = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(30) };
        static IWebDriver driver;

        static IWebDriver Driver
        {
            get
            {
                if (driver == null)
                {
                    var options = new ChromeOptions();
                    options.AddArgument("--headless=new");
                    driver = new ChromeDriver(options);
                }
                return driver;
            }
        }

        static object Run(string script, params object[] args) => ((IJavaScriptExecutor)Driver).ExecuteScript(script, args);

        static object RunAsync(string script, params object[] args) => ((IJavaScriptExecutor)Driver).ExecuteAsyncScript(script, args);

        static HttpResponseMessage Get(string url) => Http.GetAsync(url).GetAwaiter().GetResult();

        static string Header(HttpResponseMessage res, string name)
        {
            if (res.Headers.TryGetValues(name, out var values)) return string.Join(", ", values);
            if (res.Content.Headers.TryGetValues(name, out var content)) return string.Join(", ", content);
            return "";
        }

        [AfterTestRun]
        public static void Quit() => driver?.Quit();

        [StepDefinition(@"^this case is run by a person with access the owner provides$")]
        public void Manual() => Assert.Ignore("A person runs this case with access the owner provides.");

        [StepDefinition(@"^the viewport is (\d+) by (\d+) pixels$")]
        public void Viewport(int width, int height) => Driver.Manage().Window.Size = new System.Drawing.Size(width, height);

        [StepDefinition(@"^the page ""([^""]*)"" is open$")]
        public void OpenPage(string path) => Driver.Navigate().GoToUrl(BaseUrl + path);

        [StepDefinition(@"^the page title is not empty$")]
        public void TitleNotEmpty() => Assert.That(Driver.Title.Trim(), Is.Not.Empty);

        [StepDefinition(@"^the count of ""([^""]*)"" elements is (exactly|at least|at most) (\d+)$")]
        public void ElementCount(string selector, string op, int n)
        {
            var found = Driver.FindElements(By.CssSelector(selector)).Count;
            var passed = op == "exactly" ? found == n : op == "at least" ? found >= n : found <= n;
            Assert.That(passed, Is.True, selector + ": " + found);
        }

        [StepDefinition(@"^the ""([^""]*)"" element has a ""([^""]*)"" attribute$")]
        public void HasAttribute(string selector, string attr)
        {
            var value = Driver.FindElement(By.CssSelector(selector)).GetDomAttribute(attr) ?? "";
            Assert.That(value.Trim(), Is.Not.Empty, selector + " " + attr);
        }

        [StepDefinition(@"^the meta description is between (\d+) and (\d+) characters long$")]
        public void MetaLength(int min, int max)
        {
            var description = Convert.ToString(Run("return (document.querySelector('meta[name=\"description\"]') || {}).content || '';")) ?? "";
            Assert.That(description.Length, Is.InRange(min, max));
        }

        [StepDefinition(@"^the page does not scroll sideways$")]
        public void NoSideways() => Assert.That(Convert.ToInt64(Run("return document.documentElement.scrollWidth - window.innerWidth;")), Is.LessThanOrEqualTo(1));

        [StepDefinition(@"^the visitor clicks the ""([^""]*)"" link labelled ""([^""]*)""$")]
        public void ClickLink(string selector, string label)
        {
            var text = Convert.ToString(Run("return ((document.querySelector(arguments[0]) || {}).textContent || '').replace(/\\s+/g, ' ').trim();", selector)) ?? "";
            Assert.That(text, Does.Contain(label), selector);
            Driver.FindElement(By.CssSelector(selector)).Click();
        }

        [StepDefinition(@"^the address path becomes ""([^""]*)""$")]
        public void PathBecomes(string path)
        {
            var watch = Stopwatch.StartNew();
            while (Convert.ToString(Run("return location.pathname;")) != path && watch.ElapsedMilliseconds < 15000) System.Threading.Thread.Sleep(200);
            Assert.That(Convert.ToString(Run("return location.pathname;")), Is.EqualTo(path));
        }

        [StepDefinition(@"^the first h1 contains ""([^""]*)""$")]
        public void FirstH1Contains(string text) => Assert.That(Convert.ToString(Run("return ((document.querySelector('h1') || {}).textContent || '').replace(/\\s+/g, ' ').trim();")) ?? "", Does.Contain(text));

        [StepDefinition(@"^the first (\d+) same-host links on the page resolve$")]
        public void LinksResolve(int max)
        {
            var hrefs = (IReadOnlyCollection<object>)Run("return [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href.split('#')[0]).filter((h) => h.startsWith(arguments[0])))].slice(0, arguments[1]);", BaseUrl, max);
            foreach (var href in hrefs) Assert.That((int)Get(href.ToString()).StatusCode, Is.LessThan(400), href.ToString());
        }

        [StepDefinition(@"^""([^""]*)"" answers with a status below 400$")]
        public void Status(string path) => Assert.That((int)Get(BaseUrl + path).StatusCode, Is.LessThan(400), path);

        [StepDefinition(@"^each of these paths answers with a status below 400:$")]
        public void StatusAll(DataTable table)
        {
            foreach (var row in table.Rows) Assert.That((int)Get(BaseUrl + row["path"]).StatusCode, Is.LessThan(400), row["path"]);
        }

        [StepDefinition(@"^each of these paths has a page title:$")]
        public void TitleAll(DataTable table)
        {
            foreach (var row in table.Rows)
            {
                Driver.Navigate().GoToUrl(BaseUrl + row["path"]);
                Assert.That(Driver.Title.Trim(), Is.Not.Empty, row["path"]);
            }
        }

        [StepDefinition(@"^""([^""]*)"" sends the ""([^""]*)"" header$")]
        public void SendsHeader(string path, string header) => Assert.That(Header(Get(BaseUrl + path), header), Is.Not.Empty, header);

        [StepDefinition(@"^the ""([^""]*)"" header of ""([^""]*)"" matches ""([^""]*)""$")]
        public void HeaderMatches(string header, string path, string pattern)
        {
            var res = Get(BaseUrl + path);
            var value = string.Join(" ", Array.ConvertAll(header.Split(new[] { " or " }, StringSplitOptions.None), name => Header(res, name)));
            Assert.That(Regex.IsMatch(value, pattern, RegexOptions.IgnoreCase), Is.True, header);
        }

        [StepDefinition(@"^the ""([^""]*)"" header of ""([^""]*)"" shows no version number$")]
        public void HeaderNoDigits(string header, string path) => Assert.That(Regex.IsMatch(Header(Get(BaseUrl + path), header), @"\d"), Is.False, header);

        [StepDefinition(@"^plain http redirects to https$")]
        public void HttpsRedirect()
        {
            var res = Raw.GetAsync("http://" + Host + "/").GetAwaiter().GetResult();
            Assert.That(new[] { 301, 302, 307, 308 }, Does.Contain((int)res.StatusCode));
            Assert.That(res.Headers.Location?.ToString() ?? "", Does.StartWith("https://"));
        }

        [StepDefinition(@"^an unknown path answers with 404 or 410$")]
        public void NotFound() => Assert.That(new[] { 404, 410 }, Does.Contain((int)Get(BaseUrl + Missing).StatusCode));

        [StepDefinition(@"^robots\.txt advertises a sitemap$")]
        public void RobotsSitemap()
        {
            var text = Get(BaseUrl + "/robots.txt").Content.ReadAsStringAsync().GetAwaiter().GetResult();
            Assert.That(Regex.IsMatch(text, "^sitemap:", RegexOptions.IgnoreCase | RegexOptions.Multiline), Is.True);
        }

        [StepDefinition(@"^the body of ""([^""]*)"" (matches|does not match) ""([^""]*)""$")]
        public void BodyMatches(string path, string verb, string pattern)
        {
            var text = Get(Regex.IsMatch(path, "^https?://") ? path : BaseUrl + path).Content.ReadAsStringAsync().GetAwaiter().GetResult();
            Assert.That(Regex.IsMatch(text, pattern, RegexOptions.IgnoreCase | RegexOptions.Multiline), Is.EqualTo(verb == "matches"), path);
        }

        [StepDefinition(@"^""([^""]*)"" answers within (\d+) ms and under (\d+) bytes$")]
        public void Budget(string path, int ms, int bytes)
        {
            var watch = Stopwatch.StartNew();
            var res = Get(BaseUrl + path);
            var body = res.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
            watch.Stop();
            Assert.That((int)res.StatusCode, Is.LessThan(400));
            Assert.That(watch.ElapsedMilliseconds, Is.LessThan(ms));
            Assert.That(body.Length, Is.LessThan(bytes));
        }

        [StepDefinition(@"^axe-core finds no ""([^""]*)"" violation on these paths:$")]
        public void AxeClean(string rules, DataTable table)
        {
            var axe = Http.GetStringAsync(AxeUrl).GetAwaiter().GetResult();
            var problems = new List<string>();
            foreach (var row in table.Rows)
            {
                Driver.Navigate().GoToUrl(BaseUrl + row["path"]);
                Run(axe);
                foreach (var problem in (IReadOnlyCollection<object>)RunAsync(AxeScript, new object[] { Regex.Split(rules, @",\s*") })) problems.Add(row["path"] + " " + problem);
            }
            Assert.That(problems, Is.Empty, string.Join("; ", problems));
        }

        [StepDefinition(@"^cookies set by these paths are Secure, and HttpOnly when they carry a session:$")]
        public void CookiesFlagged(DataTable table)
        {
            var loose = new List<string>();
            foreach (var row in table.Rows)
            {
                if (!Get(BaseUrl + row["path"]).Headers.TryGetValues("Set-Cookie", out var lines)) continue;
                foreach (var line in lines)
                {
                    var name = line.Split('=')[0].Trim();
                    var secure = Regex.IsMatch(line, @";\s*secure\s*(;|$)", RegexOptions.IgnoreCase);
                    var httpOnly = Regex.IsMatch(line, @";\s*httponly\s*(;|$)", RegexOptions.IgnoreCase);
                    if (!secure || (!httpOnly && Regex.IsMatch(name, SessionCookie, RegexOptions.IgnoreCase))) loose.Add(row["path"] + " " + name);
                }
            }
            Assert.That(loose, Is.Empty, string.Join("; ", loose));
        }

        [StepDefinition(@"^no tracker request or tracking cookie appears in the first (\d+) seconds$")]
        public void NoTrackers(int seconds)
        {
            var problems = (IReadOnlyCollection<object>)RunAsync(TrackersScript, seconds * 1000);
            Assert.That(problems, Is.Empty, string.Join("; ", problems));
        }

        [StepDefinition(@"^the ""([^""]*)"" page check finds no problem on ""([^""]*)"" with these values:$")]
        public void ProbeClean(string probe, string path, DataTable table)
        {
            Driver.Navigate().GoToUrl(BaseUrl + path);
            var values = new List<string>();
            foreach (var row in table.Rows) values.Add(row["value"]);
            var problems = (IReadOnlyCollection<object>)RunAsync(Probes[probe], new object[] { values.ToArray() });
            Assert.That(problems, Is.Empty, string.Join("; ", problems));
        }
    }
}
`;

	const REQNROLL_PROJECT = String.raw`<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <IsPackable>false</IsPackable>
    <Nullable>disable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="18.11.0" />
    <PackageReference Include="NUnit" Version="4.6.1" />
    <PackageReference Include="NUnit3TestAdapter" Version="6.3.1" />
    <PackageReference Include="Reqnroll.NUnit" Version="3.3.4" />
    <PackageReference Include="Selenium.WebDriver" Version="4.51.0" />
  </ItemGroup>
</Project>
`;

	const LOAD = {
		baseline: {
			threads: 1,
			ramp: 1,
			seconds: 180,
			perThreadPerMinute: 60,
			note: 'One request per second for three minutes.',
		},
		ramp: {
			threads: 5,
			ramp: 120,
			seconds: 300,
			perThreadPerMinute: 60,
			note: 'Ramp to five users over two minutes, then hold.',
		},
		spike: {
			threads: 20,
			ramp: 5,
			seconds: 30,
			perThreadPerMinute: 60,
			note: 'Twenty users inside five seconds, for thirty seconds.',
		},
	};

	function jmeterGroup(item, check, ctx, parts) {
		const isLoad = check.kind === 'load';
		const plan = isLoad ? LOAD[check.profile] : { threads: 1, ramp: 1, seconds: 0 };
		const comment =
			(isLoad ? 'Disabled until the site owner gives written permission and a window. ' + plan.note + ' ' : '') +
			parts.step +
			' Expected: ' +
			parts.expected;
		const out = [
			'<ThreadGroup guiclass="ThreadGroupGui" testclass="ThreadGroup" testname="' +
				xml(name(item)) +
				'" enabled="' +
				(isLoad ? 'false' : 'true') +
				'">',
			'  <stringProp name="TestPlan.comments">' + xml(comment) + '</stringProp>',
			'  <stringProp name="ThreadGroup.on_sample_error">continue</stringProp>',
			'  <elementProp name="ThreadGroup.main_controller" elementType="LoopController" guiclass="LoopControlPanel" testclass="LoopController" testname="Loop Controller" enabled="true">',
			'    <boolProp name="LoopController.continue_forever">false</boolProp>',
			'    <stringProp name="LoopController.loops">' + (isLoad ? '-1' : '1') + '</stringProp>',
			'  </elementProp>',
			'  <stringProp name="ThreadGroup.num_threads">' + plan.threads + '</stringProp>',
			'  <stringProp name="ThreadGroup.ramp_time">' + plan.ramp + '</stringProp>',
			'  <boolProp name="ThreadGroup.scheduler">' + (isLoad ? 'true' : 'false') + '</boolProp>',
			'  <stringProp name="ThreadGroup.duration">' + (isLoad ? plan.seconds : '') + '</stringProp>',
			'  <stringProp name="ThreadGroup.delay"></stringProp>',
			'</ThreadGroup>',
			'<hashTree>',
			'  <HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="GET ' +
				xml(check.path) +
				'" enabled="true">',
			'    <elementProp name="HTTPsampler.Arguments" elementType="Arguments" guiclass="HTTPArgumentsPanel" testclass="Arguments" enabled="true">',
			'      <collectionProp name="Arguments.arguments"/>',
			'    </elementProp>',
			'    <stringProp name="HTTPSampler.domain">' + xml(ctx.host) + '</stringProp>',
			'    <stringProp name="HTTPSampler.port">443</stringProp>',
			'    <stringProp name="HTTPSampler.protocol">https</stringProp>',
			'    <stringProp name="HTTPSampler.path">' + xml(check.path) + '</stringProp>',
			'    <stringProp name="HTTPSampler.method">GET</stringProp>',
			'    <boolProp name="HTTPSampler.follow_redirects">true</boolProp>',
			'    <boolProp name="HTTPSampler.use_keepalive">true</boolProp>',
			'  </HTTPSamplerProxy>',
			'  <hashTree>',
			'    <DurationAssertion guiclass="DurationAssertionGui" testclass="DurationAssertion" testname="Under ' +
				(isLoad ? 1500 : check.ms) +
				' ms" enabled="true">',
			'      <stringProp name="DurationAssertion.duration">' + (isLoad ? 1500 : check.ms) + '</stringProp>',
			'    </DurationAssertion>',
			'    <hashTree/>',
			'  </hashTree>',
		];
		if (isLoad) {
			out.push(
				'  <ConstantThroughputTimer guiclass="TestBeanGUI" testclass="ConstantThroughputTimer" testname="One request per second per user" enabled="true">',
				'    <intProp name="calcMode">0</intProp>',
				'    <doubleProp>',
				'      <name>throughput</name>',
				'      <value>' + plan.perThreadPerMinute + '.0</value>',
				'      <savedValue>0.0</savedValue>',
				'    </doubleProp>',
				'  </ConstantThroughputTimer>',
				'  <hashTree/>'
			);
		}
		out.push('</hashTree>');
		return out.join('\n');
	}

	function jmeterPlan(groups, ctx) {
		return [
			'<?xml version="1.0" encoding="UTF-8"?>',
			'<jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3">',
			'  <hashTree>',
			'    <TestPlan guiclass="TestPlanGui" testclass="TestPlan" testname="' + xml(ctx.label) + '" enabled="true">',
			'      <stringProp name="TestPlan.comments">Proposed from a public analysis by QA-lab URL Review. Load groups stay disabled until the site owner gives written permission.</stringProp>',
			'      <boolProp name="TestPlan.functional_mode">false</boolProp>',
			'      <boolProp name="TestPlan.serialize_threadgroups">true</boolProp>',
			'      <elementProp name="TestPlan.user_defined_variables" elementType="Arguments" guiclass="ArgumentsPanel" testclass="Arguments" testname="User Defined Variables" enabled="true">',
			'        <collectionProp name="Arguments.arguments"/>',
			'      </elementProp>',
			'    </TestPlan>',
			'    <hashTree>',
			indent(groups.join('\n').split('\n'), '      '),
			'    </hashTree>',
			'  </hashTree>',
			'</jmeterTestPlan>',
			'',
		].join('\n');
	}

	function gatlingClass(item) {
		return (
			'QaLab' +
			item.id
				.split(/[^A-Za-z0-9]+/)
				.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
				.join('') +
			'Simulation'
		);
	}

	function javaDoc(text) {
		return String(text).replace(/\*\//g, '* /').replace(/\\u/g, '\\ u');
	}

	function gatling(item, check, ctx, parts) {
		const isLoad = check.kind === 'load';
		const cls = gatlingClass(item);
		const injection = !isLoad
			? 'scn.injectOpen(atOnceUsers(1))'
			: check.profile === 'baseline'
				? 'scn.injectOpen(constantUsersPerSec(1).during(Duration.ofMinutes(3)))'
				: check.profile === 'ramp'
					? 'scn.injectOpen(rampUsersPerSec(1).to(5).during(Duration.ofMinutes(2)), constantUsersPerSec(5).during(Duration.ofMinutes(3)))'
					: 'scn.injectOpen(nothingFor(Duration.ofSeconds(5)), atOnceUsers(20))';
		const assertions = isLoad
			? 'global().failedRequests().percent().lt(1.0), global().responseTime().mean().lt(1500)'
			: 'global().failedRequests().count().is(0L), global().responseTime().max().lt(' + check.ms + ')';
		const lines = [
			'import static io.gatling.javaapi.core.CoreDsl.*;',
			'import static io.gatling.javaapi.http.HttpDsl.*;',
			'',
			'import io.gatling.javaapi.core.*;',
			'import io.gatling.javaapi.http.*;',
			'import java.time.Duration;',
			'',
			'/**',
			' * ' + javaDoc(name(item)),
			' * ' + javaDoc(parts.step),
			' * Expected: ' + javaDoc(parts.expected),
			isLoad
				? ' * ' + LOAD[check.profile].note + " Run only with the site owner's written permission: -DownerApproved=yes"
				: ' * One request, measured against the budget.',
			' */',
			'public class ' + cls + ' extends Simulation {',
			'',
			'  HttpProtocolBuilder httpProtocol = http.baseUrl(' + q(ctx.base) + ');',
			'',
			'  ScenarioBuilder scn = scenario(' + q(name(item)) + ')',
			'      .exec(http(' + q('GET ' + check.path) + ').get(' + q(check.path) + ').check(status().lt(400)));',
			'',
		];
		if (isLoad) {
			lines.push(
				'  {',
				'    if (!"yes".equals(System.getProperty("ownerApproved"))) {',
				'      throw new IllegalStateException(' +
					q(
						item.id +
							" needs the site owner's written permission and an agreed window. Add -DownerApproved=yes only then."
					) +
					');',
				'    }',
				'  }',
				''
			);
		}
		lines.push(
			'  {',
			'    setUp(' + injection + ')',
			'        .protocols(httpProtocol)',
			'        .assertions(' + assertions + ');',
			'  }',
			'}',
			''
		);
		return { cls, code: lines.join('\n') };
	}

	function k6Key(item) {
		return item.id.toLowerCase().replace(/[^a-z0-9]+/g, '_');
	}

	function k6Case(item, check, parts) {
		const key = k6Key(item);
		const isLoad = check.kind === 'load';
		let scenario;
		let thresholds;
		if (!isLoad) {
			scenario = '{ executor: "shared-iterations", vus: 1, iterations: 1, exec: ' + q(key) + ' }';
			thresholds = [
				['http_req_duration{scenario:' + key + '}', ['max<' + check.ms]],
				['http_req_failed{scenario:' + key + '}', ['rate==0']],
				['checks{scenario:' + key + '}', ['rate==1']],
			];
		} else {
			if (check.profile === 'baseline')
				scenario =
					'{ executor: "constant-arrival-rate", rate: 1, timeUnit: "1s", duration: "3m", preAllocatedVUs: 2, maxVUs: 5, exec: ' +
					q(key) +
					' }';
			else if (check.profile === 'ramp')
				scenario =
					'{ executor: "ramping-arrival-rate", startRate: 1, timeUnit: "1s", stages: [{ target: 5, duration: "2m" }, { target: 5, duration: "3m" }], preAllocatedVUs: 5, maxVUs: 10, exec: ' +
					q(key) +
					' }';
			else
				scenario =
					'{ executor: "ramping-arrival-rate", startRate: 0, timeUnit: "1s", stages: [{ target: 20, duration: "5s" }, { target: 20, duration: "30s" }], preAllocatedVUs: 20, maxVUs: 40, exec: ' +
					q(key) +
					' }';
			thresholds = [
				['http_req_failed{scenario:' + key + '}', ['rate<0.01']],
				['http_req_duration{scenario:' + key + '}', ['avg<1500']],
			];
		}
		const fn = ['// ' + name(item), '// ' + parts.step, '// Expected: ' + parts.expected];
		if (isLoad) fn.push('// ' + LOAD[check.profile].note + ' Starts only with OWNER_APPROVED=yes.');
		fn.push('export function ' + key + '() {');
		if (isLoad) {
			fn.push(
				'  const res = http.get(BASE + ' + q(check.path) + ');',
				'  check(res, { "status below 400": (r) => r.status < 400 });'
			);
		} else {
			fn.push(
				'  const res = http.get(BASE + ' + q(check.path) + ', { responseType: "binary" });',
				'  check(res, {',
				'    "status below 400": (r) => r.status < 400,',
				'    ' + q('under ' + check.ms + ' ms') + ': (r) => r.timings.duration < ' + check.ms + ',',
				'    ' + q('under ' + check.bytes + ' bytes') + ': (r) => r.body.byteLength < ' + check.bytes + ',',
				'  });'
			);
		}
		fn.push('}');
		return { key, isLoad, scenario, thresholds, fn: fn.join('\n') };
	}

	function k6Script(entries, ctx, sign) {
		const mark = oneLine(sign && sign.mark);
		const line = ctx.label + (mark ? ' · ' + mark : '');
		const register = (entry) =>
			['scenarios.' + entry.key + ' = ' + entry.scenario + ';'].concat(
				entry.thresholds.map((pair) => 'thresholds[' + q(pair[0]) + '] = ' + JSON.stringify(pair[1]) + ';')
			);
		const budgets = entries.filter((entry) => !entry.isLoad);
		const loads = entries.filter((entry) => entry.isLoad);
		const lines = [
			'// ' + line,
			'// Proposed from a public analysis. Runs with k6: k6 run qa-lab.js. Budget checks run once.',
			"// Load scenarios start only with the site owner's written permission and an agreed window: k6 run -e OWNER_APPROVED=yes qa-lab.js",
			'import http from "k6/http";',
			'import { check } from "k6";',
			'',
			'const BASE = ' + q(ctx.base) + ';',
			'const APPROVED = __ENV.OWNER_APPROVED === "yes";',
			'',
			'const scenarios = {};',
			'const thresholds = {};',
		];
		budgets.forEach((entry) => lines.push(...register(entry)));
		if (loads.length) {
			lines.push('if (APPROVED) {');
			loads.forEach((entry) => lines.push(indent(register(entry), '  ')));
			lines.push('}');
		}
		lines.push(
			'',
			'export const options = { scenarios, thresholds };',
			'',
			'// Runs only when no scenario is enabled, so the script never starts load by accident.',
			'export default function () {',
			'  console.warn("No scenario enabled. Load scenarios need OWNER_APPROVED=yes and the owner\'s written permission.");',
			'}',
			''
		);
		entries.forEach((entry) => lines.push(entry.fn, ''));
		return lines.join('\n');
	}

	function frameworksFor(item, chosen) {
		const own = Array.isArray(item.fw) ? item.fw : Array.isArray(item.frameworks) ? item.frameworks : [];
		const picked = Array.isArray(chosen) && chosen.length ? own.filter((fw) => chosen.indexOf(fw) !== -1) : own;
		return ORDER.filter((fw) => picked.indexOf(fw) !== -1);
	}

	function snippetFor(framework, item, check, ctx, parts) {
		if (framework === 'Playwright') return playwright(item, check, parts);
		if (framework === 'Cypress') return cypress(item, check, parts);
		if (framework === 'Robot') return robot(item, check, parts);
		if (framework === 'Selenium') return selenium(item, check, parts);
		if (framework === 'WebdriverIO') return webdriverio(item, check, parts);
		if (framework === 'Appium') return appium(item, check, parts);
		if (framework === 'JMeter') return jmeterGroup(item, check, ctx, parts);
		if (framework === 'Gatling') return gatling(item, check, ctx, parts).code;
		if (framework === 'k6') return k6Script([k6Case(item, check, parts)], ctx, null);
		if (RUNNERS[framework]) return jsRunner(framework, item, check, parts);
		if (framework === 'Selenide') return selenide(item, check, parts);
		if (framework === 'TestNG') return testng(item, check, parts);
		if (framework === 'Watir') return watir(item, check, parts);
		if (framework === 'Maestro') return maestro(item, check, ctx, parts, null);
		if (GHERKIN_FW.indexOf(framework) !== -1) return gherkin(item, check, parts);
		return '';
	}

	function verifiedFor(report, item) {
		const row = report && report.verifiedPass;
		if (!row || row.exitCode !== 0 || !item || row.caseId !== item.id) return null;
		if (row.framework && row.framework !== 'Playwright') return null;
		return row;
	}

	// Optional 4th arg: a live (or jsdom-like) document. When present, match counts are captured onto the
	// check before ranking so ambiguous role/text locators demote and zero-match kinds drop.
	function snippets(report, item, chosen, doc) {
		const ctx = context(report);
		const check = checkWithMatches(checkFor(item, ctx), doc);
		const parts = splitWhy(item.why);
		const verified = verifiedFor(report, item);
		return frameworksFor(item, chosen)
			.filter(
				(framework) => (LOAD_TOOLS.indexOf(framework) === -1 && framework !== 'Maestro') || supports(framework, check)
			)
			.map((framework) => {
				let code = snippetFor(framework, item, check, ctx, parts);
				if (framework === 'Playwright' && verified) {
					const note = verifiedLine(verified);
					if (note && code.indexOf('Verified passing:') === -1) {
						code = note + '\n' + code;
					}
				}
				return { framework, code };
			});
	}

	function verifiedLine(verified) {
		if (!verified || verified.exitCode !== 0) return '';
		const when = String(verified.at || '').slice(0, 10) || 'today';
		return '// Verified passing: Playwright sample exited 0 against crawled DOM on ' + when + ' (Belgium review).';
	}

	function header(framework, ctx, sign, verified) {
		const mark = oneLine(sign && sign.mark);
		const line = ctx.label + (mark ? ' · ' + mark : '');
		const passNote = verifiedLine(framework === 'Playwright' ? verified : null);
		if (framework === 'Playwright') {
			return [
				'// ' + line,
				passNote || '// Proposed from a public analysis. Review selectors and budgets before a run.',
				'import { test, expect } from "@playwright/test";',
				'',
				'const BASE = ' + q(ctx.base) + ';',
				'const HOST = ' + q(ctx.host) + ';',
				'',
				'test.describe(' + q(ctx.label) + ', () => {',
			].join('\n');
		}
		if (framework === 'Cypress') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Review selectors and budgets before a run.',
				'const BASE = ' + q(ctx.base) + ';',
				'const HOST = ' + q(ctx.host) + ';',
				'',
				'describe(' + q(ctx.label) + ', () => {',
			].join('\n');
		}
		if (framework === 'WebdriverIO') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Runs with the WebdriverIO Mocha runner on Node 18 or later.',
				'const BASE = ' + q(ctx.base) + ';',
				'const HOST = ' + q(ctx.host) + ';',
				'',
				'describe(' + q(ctx.label) + ', () => {',
			].join('\n');
		}
		if (framework === 'Appium') {
			return [
				'// ' + line,
				'// Runs with WebdriverIO and Appium 2 (UiAutomator2 driver) against Chrome on an Android emulator or device.',
				'// capabilities: [{ platformName: "Android", browserName: "Chrome", "appium:automationName": "UiAutomator2", "appium:deviceName": "Android Emulator" }]',
				'const BASE = ' + q(ctx.base) + ';',
				'',
				'describe(' + q(ctx.label + ' · mobile') + ', () => {',
			].join('\n');
		}
		if (framework === 'Selenium') {
			return [
				'# ' + line,
				'# Proposed from a public analysis. Review selectors and budgets before a run.',
				'import re',
				'import time',
				'',
				'import pytest',
				'import requests',
				'from selenium import webdriver',
				'from selenium.webdriver.common.by import By',
				'',
				'BASE = ' + q(ctx.base),
				'HOST = ' + q(ctx.host),
				'',
				'',
				'@pytest.fixture',
				'def driver():',
				'    options = webdriver.ChromeOptions()',
				'    options.add_argument("--headless=new")',
				'    browser = webdriver.Chrome(options=options)',
				'    yield browser',
				'    browser.quit()',
				'',
				'',
			].join('\n');
		}
		if (framework === 'Robot') {
			return [
				'*** Settings ***',
				'Documentation     ' +
					robotText(line) +
					'. Proposed from a public analysis. Review selectors and budgets before a run.',
				'Library           SeleniumLibrary',
				'Library           RequestsLibrary',
				'Library           Collections',
				'Suite Teardown    Close All Browsers',
				'',
				'*** Variables ***',
				'${BASE}       ' + ctx.base,
				'${HOST}       ' + ctx.host,
				'${BROWSER}    headlesschrome',
				'',
				'*** Test Cases ***',
			].join('\n');
		}
		const consts = ['const BASE = ' + q(ctx.base) + ';', 'const HOST = ' + q(ctx.host) + ';', ''];
		const pageHooks = [
			'let browser;',
			'let page;',
			'beforeAll(async () => { browser = await chromium.launch(); });',
			'afterAll(async () => { await browser.close(); });',
			'beforeEach(async () => { page = await browser.newPage(); });',
			'afterEach(async () => { await page.close(); });',
			'',
		];
		if (framework === 'Jest') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Runs with Jest and the Playwright library on Node 18 or later.',
				'const { chromium } = require("playwright");',
				'',
			]
				.concat(consts, ['jest.setTimeout(60000);'], pageHooks, ['describe(' + q(ctx.label) + ', () => {'])
				.join('\n');
		}
		if (framework === 'Vitest') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Runs with Vitest and the Playwright library on Node 18 or later.',
				'import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";',
				'import { chromium } from "playwright";',
				'',
			]
				.concat(consts, ['vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });'], pageHooks, [
					'describe(' + q(ctx.label) + ', () => {',
				])
				.join('\n');
		}
		if (framework === 'Mocha') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Runs with Mocha, node:assert, and the Playwright library on Node 18 or later.',
				'const assert = require("node:assert/strict");',
				'const { chromium } = require("playwright");',
				'',
			]
				.concat(
					consts,
					pageHooks.map((hook) => hook.replace(/^beforeAll\(/, 'before(').replace(/^afterAll\(/, 'after(')),
					['describe(' + q(ctx.label) + ', () => {']
				)
				.join('\n');
		}
		if (framework === 'CodeceptJS') {
			return [
				'// ' + line,
				'// Proposed from a public analysis. Runs with CodeceptJS 3 and its Playwright helper on Node 18 or later.',
				'const assert = require("node:assert/strict");',
				'',
			]
				.concat(consts, ['Feature(' + q(ctx.label) + ');', ''])
				.join('\n');
		}
		const javaHttp = [
			'  static final String BASE = ' + q(ctx.base) + ';',
			'  static final String HOST = ' + q(ctx.host) + ';',
			'  static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();',
			'  static final HttpClient RAW = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build();',
			'',
			'  static HttpRequest request(String url) {',
			'    return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30)).build();',
			'  }',
			'',
			'  static HttpResponse<byte[]> get(String url) throws Exception {',
			'    return HTTP.send(request(url), HttpResponse.BodyHandlers.ofByteArray());',
			'  }',
			'',
		];
		const javaImports = [
			'import java.net.URI;',
			'import java.net.http.HttpClient;',
			'import java.net.http.HttpRequest;',
			'import java.net.http.HttpResponse;',
			'import java.nio.charset.StandardCharsets;',
			'import java.time.Duration;',
			'import java.util.ArrayList;',
			'import java.util.List;',
			'import java.util.Objects;',
			'import java.util.regex.Pattern;',
		];
		if (framework === 'Selenide') {
			return [
				'// ' + javaDoc(line),
				'// Proposed from a public analysis. Runs with Selenide 7 and JUnit 5 on Java 17 or later.',
				'import static com.codeborne.selenide.Selenide.*;',
				'import static org.junit.jupiter.api.Assertions.assertTrue;',
				'',
				'import com.codeborne.selenide.Configuration;',
				'import com.codeborne.selenide.WebDriverRunner;',
			]
				.concat(
					javaImports,
					[
						'import org.junit.jupiter.api.BeforeAll;',
						'import org.junit.jupiter.api.Disabled;',
						'import org.junit.jupiter.api.DisplayName;',
						'import org.junit.jupiter.api.Test;',
						'import org.openqa.selenium.Dimension;',
						'',
						'class QaLabSelenideTest {',
						'',
					],
					javaHttp,
					['  @BeforeAll', '  static void setUp() {', '    Configuration.headless = true;', '  }', '']
				)
				.join('\n');
		}
		if (framework === 'TestNG') {
			return [
				'// ' + javaDoc(line),
				'// Proposed from a public analysis. Runs with TestNG 7 and Selenium WebDriver 4 on Java 17 or later.',
				'import static org.testng.Assert.assertTrue;',
				'',
			]
				.concat(
					javaImports,
					[
						'import org.openqa.selenium.By;',
						'import org.openqa.selenium.Dimension;',
						'import org.openqa.selenium.JavascriptExecutor;',
						'import org.openqa.selenium.WebDriver;',
						'import org.openqa.selenium.chrome.ChromeDriver;',
						'import org.openqa.selenium.chrome.ChromeOptions;',
						'import org.testng.annotations.AfterClass;',
						'import org.testng.annotations.BeforeClass;',
						'import org.testng.annotations.Test;',
						'',
						'public class QaLabTestNgTest {',
						'',
					],
					javaHttp,
					[
						'  WebDriver driver;',
						'',
						'  @BeforeClass',
						'  public void start() {',
						'    ChromeOptions options = new ChromeOptions();',
						'    options.addArguments("--headless=new");',
						'    driver = new ChromeDriver(options);',
						'  }',
						'',
						'  @AfterClass(alwaysRun = true)',
						'  public void stop() {',
						'    if (driver != null) driver.quit();',
						'  }',
						'',
					]
				)
				.join('\n');
		}
		if (framework === 'Watir') {
			return [
				'# ' + line,
				'# Proposed from a public analysis. Runs with Watir 7 and RSpec on Ruby 3 or later.',
				'require "net/http"',
				'require "uri"',
				'require "watir"',
				'',
				'BASE = ' + rb(ctx.base),
				'HOST = ' + rb(ctx.host),
				'',
				'def http_get_raw(url)',
				'  uri = URI(url)',
				'  Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 30, read_timeout: 30) do |http|',
				'    http.request(Net::HTTP::Get.new(uri))',
				'  end',
				'end',
				'',
				'def http_get(url, hops = 5)',
				'  res = http_get_raw(url)',
				'  return res unless res.is_a?(Net::HTTPRedirection) && hops.positive?',
				'  http_get(URI.join(url, res["location"]).to_s, hops - 1)',
				'end',
				'',
				'RSpec.describe ' + rb(ctx.label) + ' do',
				'  before(:all) { @browser = Watir::Browser.new(:chrome, headless: true) }',
				'  after(:all) { @browser&.close }',
				'',
			].join('\n');
		}
		if (GHERKIN_FW.indexOf(framework) !== -1) {
			return [
				'# ' + line,
				'# Proposed from a public analysis. Review selectors and budgets before a run.',
				'Feature: ' + ctx.label,
				'',
			].join('\n');
		}
		return '';
	}

	function suite(framework, blocks, ctx, sign, verified) {
		const head = header(framework, ctx, sign, verified);
		if (['Playwright', 'Cypress', 'WebdriverIO', 'Appium', 'Jest', 'Vitest', 'Mocha'].indexOf(framework) !== -1) {
			return head + '\n' + indent(blocks.join('\n\n').split('\n'), '  ') + '\n});\n';
		}
		if (framework === 'Selenium') return head + blocks.join('\n\n');
		if (framework === 'Robot') return head + '\n' + blocks.join('\n\n') + '\n';
		if (framework === 'CodeceptJS') return head + '\n' + blocks.join('\n\n') + '\n';
		if (framework === 'Selenide' || framework === 'TestNG')
			return head + '\n' + indent(blocks.join('\n\n').split('\n'), '  ') + '\n}\n';
		if (framework === 'Watir') return head + '\n' + indent(blocks.join('\n\n').split('\n'), '  ') + '\nend\n';
		if (GHERKIN_FW.indexOf(framework) !== -1) return head + '\n' + indent(blocks.join('\n\n').split('\n'), '  ') + '\n';
		return '';
	}

	function companions(framework, ctx, sign) {
		const mark = oneLine(sign && sign.mark);
		const line = ctx.label + (mark ? ' · ' + mark : '');
		if (framework === 'Cucumber')
			return [{ path: 'cucumber/features/step_definitions/qa_lab.steps.js', content: fill(CUCUMBER_STEPS, ctx, line) }];
		if (framework === 'Behave')
			return [
				{ path: 'behave/features/steps/qa_lab_steps.py', content: fill(BEHAVE_STEPS, ctx, line) },
				{ path: 'behave/features/environment.py', content: fill(BEHAVE_ENVIRONMENT, ctx, line) },
			];
		if (framework === 'Reqnroll')
			return [
				{ path: 'reqnroll/Steps/QaLabSteps.cs', content: fill(REQNROLL_STEPS, ctx, line) },
				{ path: 'reqnroll/QaLab.Specs.csproj', content: REQNROLL_PROJECT },
			];
		return [];
	}

	const FILES = {
		Playwright: 'playwright/qa-lab.spec.ts',
		Cypress: 'cypress/e2e/qa-lab.cy.js',
		Robot: 'robot/qa_lab.robot',
		Selenium: 'selenium/test_qa_lab.py',
		WebdriverIO: 'webdriverio/test/specs/qa-lab.e2e.js',
		CodeceptJS: 'codeceptjs/qa_lab_test.js',
		Selenide: 'selenide/src/test/java/QaLabSelenideTest.java',
		TestNG: 'testng/src/test/java/QaLabTestNgTest.java',
		Watir: 'watir/spec/qa_lab_spec.rb',
		Cucumber: 'cucumber/features/qa-lab.feature',
		Behave: 'behave/features/qa_lab.feature',
		Reqnroll: 'reqnroll/Features/QaLab.feature',
		Jest: 'jest/qa-lab.test.js',
		Vitest: 'vitest/qa-lab.test.js',
		Mocha: 'mocha/test/qa-lab.spec.js',
		Appium: 'appium/test/specs/qa-lab.mobile.e2e.js',
		JMeter: 'jmeter/qa-lab.jmx',
		k6: 'k6/qa-lab.js',
	};

	// The two READMEs in the reader's language. Commands, file names, code and the generated files stay English.
	const README_COPY = {
		en: {
			intro: 'Automation scripts proposed from a public analysis of {base}.',
			signature: 'Signature: {mark}',
			disclaimer:
				'These scripts were written from what the public page showed. They were not run by QA-lab. Review each selector, budget, and path before you trust a result. Skipped tests are cases that need a person, or an account the owner issues.',
			inside: 'What is inside',
			cases: '{fw}: {n} case(s)',
			howToRun: 'How to run',
			kitTitle: 'Fix kit for {base}',
			health: 'Health {score}.',
			notScored: 'not scored',
			kitNote:
				'These files were written from a public analysis. Review each value before you deploy it. Nothing here was applied to the site.',
			fixFirst: 'Fix first',
			fix: 'Fix: {fix}',
			files: 'Files',
			ghProxied:
				'GitHub Pages cannot send custom headers, but this review also saw Cloudflare in front of the site. Add each header there with a Response Header Transform Rule (or a Worker). A `_headers` file only works on Cloudflare Pages or Netlify.',
			ghPages:
				'GitHub Pages cannot send custom headers. Put a CDN such as Cloudflare in front and set the headers there, or move to a host that sends headers. The `_headers` file works on Cloudflare Pages and Netlify.',
			hosted: 'The site looks hosted on {host}, so that header file is listed first.',
			areas: {},
			severity: {},
			effort: {},
		},
		es: {
			intro: 'Scripts de automatización propuestos a partir de un análisis público de {base}.',
			signature: 'Firma: {mark}',
			disclaimer:
				'Estos scripts se escribieron a partir de lo que mostró la página pública. QA-lab no los ejecutó. Revisa cada selector, presupuesto y ruta antes de confiar en un resultado. Las pruebas omitidas son casos que necesitan a una persona o una cuenta que emite el propietario.',
			inside: 'Qué incluye',
			cases: '{fw}: {n} caso(s)',
			howToRun: 'Cómo ejecutarlos',
			kitTitle: 'Kit de arreglos para {base}',
			health: 'Puntuación de salud {score}.',
			notScored: 'sin puntuación',
			kitNote:
				'Estos archivos se escribieron a partir de un análisis público. Revisa cada valor antes de desplegarlo. No se aplicó nada al sitio.',
			fixFirst: 'Arreglar primero',
			fix: 'Corrección: {fix}',
			files: 'Archivos',
			ghProxied:
				'GitHub Pages no puede enviar encabezados propios, pero esta revisión también vio Cloudflare delante del sitio. Agrega cada encabezado allí con una Response Header Transform Rule (o un Worker). Un archivo `_headers` solo funciona en Cloudflare Pages o Netlify.',
			ghPages:
				'GitHub Pages no puede enviar encabezados propios. Pon una CDN como Cloudflare delante y configura allí los encabezados, o cámbiate a un hosting que envíe encabezados. El archivo `_headers` funciona en Cloudflare Pages y Netlify.',
			hosted: 'El sitio parece alojado en {host}, así que ese archivo de encabezados aparece primero.',
			areas: {
				Analytics: 'Analítica',
				Security: 'Seguridad',
				Accessibility: 'Accesibilidad',
				Performance: 'Rendimiento',
			},
			severity: { critical: 'crítica', high: 'alta', medium: 'media', low: 'baja', info: 'informativa' },
			effort: { minutes: 'minutos', hours: 'horas', days: 'días' },
		},
		pt: {
			intro: 'Scripts de automação propostos a partir de uma análise pública de {base}.',
			signature: 'Assinatura: {mark}',
			disclaimer:
				'Estes scripts foram escritos a partir do que a página pública mostrou. O QA-lab não os executou. Revise cada seletor, orçamento e caminho antes de confiar em um resultado. Testes pulados são casos que precisam de uma pessoa ou de uma conta que o proprietário emite.',
			inside: 'O que tem dentro',
			cases: '{fw}: {n} caso(s)',
			howToRun: 'Como executar',
			kitTitle: 'Kit de correções para {base}',
			health: 'Pontuação de saúde {score}.',
			notScored: 'sem pontuação',
			kitNote:
				'Estes arquivos foram escritos a partir de uma análise pública. Revise cada valor antes de publicar. Nada aqui foi aplicado ao site.',
			fixFirst: 'Corrigir primeiro',
			fix: 'Correção: {fix}',
			files: 'Arquivos',
			ghProxied:
				'O GitHub Pages não consegue enviar cabeçalhos próprios, mas esta revisão também viu o Cloudflare na frente do site. Adicione cada cabeçalho lá com uma Response Header Transform Rule (ou um Worker). Um arquivo `_headers` só funciona no Cloudflare Pages ou no Netlify.',
			ghPages:
				'O GitHub Pages não consegue enviar cabeçalhos próprios. Coloque uma CDN como o Cloudflare na frente e defina os cabeçalhos lá, ou mude para uma hospedagem que envie cabeçalhos. O arquivo `_headers` funciona no Cloudflare Pages e no Netlify.',
			hosted: 'O site parece hospedado em {host}, então esse arquivo de cabeçalhos aparece primeiro.',
			areas: { Security: 'Segurança', Accessibility: 'Acessibilidade', Performance: 'Desempenho' },
			severity: { critical: 'crítica', high: 'alta', medium: 'média', low: 'baixa', info: 'informativa' },
			effort: { minutes: 'minutos', hours: 'horas', days: 'dias' },
		},
		de: {
			intro: 'Automatisierungsskripte, vorgeschlagen aus einer öffentlichen Analyse von {base}.',
			signature: 'Signatur: {mark}',
			disclaimer:
				'Diese Skripte wurden aus dem geschrieben, was die öffentliche Seite zeigte. QA-lab hat sie nicht ausgeführt. Prüfen Sie jeden Selektor, jedes Budget und jeden Pfad, bevor Sie einem Ergebnis vertrauen. Übersprungene Tests sind Fälle, die eine Person brauchen oder ein Konto, das der Inhaber vergibt.',
			inside: 'Was enthalten ist',
			cases: '{fw}: {n} Fall/Fälle',
			howToRun: 'So führen Sie sie aus',
			kitTitle: 'Behebungs-Kit für {base}',
			health: 'Gesundheitswert {score}.',
			notScored: 'nicht bewertet',
			kitNote:
				'Diese Dateien wurden aus einer öffentlichen Analyse geschrieben. Prüfen Sie jeden Wert, bevor Sie ihn ausrollen. Nichts davon wurde auf die Website angewendet.',
			fixFirst: 'Zuerst beheben',
			fix: 'Korrektur: {fix}',
			files: 'Dateien',
			ghProxied:
				'GitHub Pages kann keine eigenen Header senden, aber diese Prüfung hat auch Cloudflare vor der Website gesehen. Setzen Sie jeden Header dort mit einer Response Header Transform Rule (oder einem Worker). Eine `_headers`-Datei funktioniert nur auf Cloudflare Pages oder Netlify.',
			ghPages:
				'GitHub Pages kann keine eigenen Header senden. Schalten Sie ein CDN wie Cloudflare davor und setzen Sie die Header dort, oder wechseln Sie zu einem Hoster, der Header sendet. Die `_headers`-Datei funktioniert auf Cloudflare Pages und Netlify.',
			hosted: 'Die Website scheint bei {host} gehostet zu sein, daher steht diese Header-Datei zuerst.',
			areas: { Security: 'Sicherheit', Accessibility: 'Barrierefreiheit' },
			severity: { critical: 'kritisch', high: 'hoch', medium: 'mittel', low: 'niedrig', info: 'informativ' },
			effort: { minutes: 'Minuten', hours: 'Stunden', days: 'Tage' },
		},
		fr: {
			intro: 'Scripts d’automatisation proposés à partir d’une analyse publique de {base}.',
			signature: 'Signature : {mark}',
			disclaimer:
				'Ces scripts ont été écrits à partir de ce que montrait la page publique. QA-lab ne les a pas exécutés. Vérifiez chaque sélecteur, budget et chemin avant de vous fier à un résultat. Les tests ignorés sont des cas qui demandent une personne, ou un compte que le propriétaire délivre.',
			inside: 'Contenu',
			cases: '{fw} : {n} cas',
			howToRun: 'Comment les lancer',
			kitTitle: 'Kit de correction pour {base}',
			health: 'Score de santé {score}.',
			notScored: 'sans score',
			kitNote:
				'Ces fichiers ont été écrits à partir d’une analyse publique. Vérifiez chaque valeur avant de la déployer. Rien n’a été appliqué au site.',
			fixFirst: 'À corriger d’abord',
			fix: 'Correction : {fix}',
			files: 'Fichiers',
			ghProxied:
				'GitHub Pages ne peut pas envoyer d’en-têtes personnalisés, mais cette analyse a aussi vu Cloudflare devant le site. Ajoutez-y chaque en-tête avec une Response Header Transform Rule (ou un Worker). Un fichier `_headers` ne fonctionne que sur Cloudflare Pages ou Netlify.',
			ghPages:
				'GitHub Pages ne peut pas envoyer d’en-têtes personnalisés. Placez un CDN comme Cloudflare devant et définissez-y les en-têtes, ou passez à un hébergeur qui envoie des en-têtes. Le fichier `_headers` fonctionne sur Cloudflare Pages et Netlify.',
			hosted: 'Le site semble hébergé sur {host}, donc ce fichier d’en-têtes est listé en premier.',
			areas: { Security: 'Sécurité', Accessibility: 'Accessibilité' },
			severity: { critical: 'critique', high: 'élevée', medium: 'moyenne', low: 'faible', info: 'informative' },
			effort: { minutes: 'minutes', hours: 'heures', days: 'jours' },
		},
		it: {
			intro: 'Script di automazione proposti a partire da un’analisi pubblica di {base}.',
			signature: 'Firma: {mark}',
			disclaimer:
				'Questi script sono stati scritti a partire da ciò che mostrava la pagina pubblica. QA-lab non li ha eseguiti. Controlla ogni selettore, budget e percorso prima di fidarti di un risultato. I test saltati sono casi che richiedono una persona, o un account rilasciato dal proprietario.',
			inside: 'Cosa contiene',
			cases: '{fw}: {n} caso/i',
			howToRun: 'Come eseguirli',
			kitTitle: 'Kit di correzione per {base}',
			health: 'Punteggio di salute {score}.',
			notScored: 'senza punteggio',
			kitNote:
				'Questi file sono stati scritti a partire da un’analisi pubblica. Controlla ogni valore prima di pubblicarlo. Niente è stato applicato al sito.',
			fixFirst: 'Da sistemare prima',
			fix: 'Correzione: {fix}',
			files: 'File',
			ghProxied:
				'GitHub Pages non può inviare header personalizzati, ma questa revisione ha visto anche Cloudflare davanti al sito. Aggiungi lì ogni header con una Response Header Transform Rule (o un Worker). Un file `_headers` funziona solo su Cloudflare Pages o Netlify.',
			ghPages:
				'GitHub Pages non può inviare header personalizzati. Metti davanti una CDN come Cloudflare e imposta lì gli header, oppure passa a un hosting che invia header. Il file `_headers` funziona su Cloudflare Pages e Netlify.',
			hosted: 'Il sito sembra ospitato su {host}, quindi quel file di header è elencato per primo.',
			areas: { Security: 'Sicurezza', Accessibility: 'Accessibilità', Performance: 'Prestazioni' },
			severity: { critical: 'critica', high: 'alta', medium: 'media', low: 'bassa', info: 'informativa' },
			effort: { minutes: 'minuti', hours: 'ore', days: 'giorni' },
		},
	};

	function said(book, key, vars) {
		return String(book[key]).replace(/\{(\w+)\}/g, (match, name) =>
			vars && vars[name] != null ? String(vars[name]) : match
		);
	}

	// words: { lang, summary, line(item, part) } from the review page; English and the report's own text by default.
	function wordsFor(report, words) {
		const given = words || {};
		const lang = String(given.lang || 'en')
			.slice(0, 2)
			.toLowerCase();
		return {
			book: README_COPY[lang] || README_COPY.en,
			summary: given.summary != null ? given.summary : (report.insights && report.insights.summary) || '',
			line: typeof given.line === 'function' ? given.line : (item, part) => item[part],
		};
	}

	function readme(ctx, sign, used, counts, words) {
		const book = words.book;
		const lines = [
			'# ' + ctx.label,
			'',
			said(book, 'intro', { base: ctx.base }),
			sign && sign.mark
				? said(book, 'signature', { mark: sign.mark }) + (sign.sha256 ? ' · SHA-256 ' + sign.sha256 : '')
				: '',
			'',
			book.disclaimer,
			'',
			'## ' + book.inside,
			'',
		];
		used.forEach((fw) => lines.push('- ' + said(book, 'cases', { fw, n: counts[fw] })));
		lines.push('', '## ' + book.howToRun, '');
		const how = {
			Playwright: [
				'npm init -y && npm i -D @playwright/test',
				'npx playwright install chromium',
				'npx playwright test playwright/qa-lab.spec.ts',
			],
			Cypress: ['npm init -y && npm i -D cypress', 'npx cypress run --spec cypress/e2e/qa-lab.cy.js'],
			Robot: [
				'pip install robotframework robotframework-seleniumlibrary robotframework-requests',
				'robot robot/qa_lab.robot',
			],
			Selenium: ['pip install selenium pytest requests', 'pytest selenium/test_qa_lab.py'],
			WebdriverIO: [
				'cd webdriverio && npm init wdio@latest . (Mocha framework, local Chrome)',
				'npx wdio run wdio.conf.js --spec test/specs/qa-lab.e2e.js',
			],
			CodeceptJS: [
				'cd codeceptjs && npm init -y && npm i -D codeceptjs playwright',
				'npx codeceptjs init (Playwright helper, tests ./*_test.js)',
				'npx codeceptjs run',
			],
			Selenide: [
				'Copy selenide/src into a Maven or Gradle project with com.codeborne:selenide 7 and org.junit.jupiter:junit-jupiter 5, on Java 17 or later.',
				'mvn test -Dtest=QaLabSelenideTest',
			],
			TestNG: [
				'Copy testng/src into a Maven or Gradle project with org.testng:testng 7 and org.seleniumhq.selenium:selenium-java 4, on Java 17 or later.',
				'mvn test -Dtest=QaLabTestNgTest',
			],
			Watir: ['gem install watir rspec', 'rspec watir/spec/qa_lab_spec.rb'],
			Cucumber: [
				'cd cucumber && npm init -y && npm i -D @cucumber/cucumber playwright',
				'npx playwright install chromium',
				'npx cucumber-js',
			],
			Behave: ['pip install behave selenium requests', 'cd behave && behave'],
			Reqnroll: ['Install the .NET 8 SDK or later, then:', 'cd reqnroll && dotnet test'],
			Jest: ['cd jest && npm init -y && npm i -D jest playwright', 'npx playwright install chromium', 'npx jest'],
			Vitest: [
				'cd vitest && npm init -y && npm i -D vitest playwright',
				'npx playwright install chromium',
				'npx vitest run',
			],
			Mocha: [
				'cd mocha && npm init -y && npm i -D mocha playwright',
				'npx playwright install chromium',
				'npx mocha --timeout 60000',
			],
			Maestro: [
				'Install Maestro 2 (Java 17 or later): curl -fsSL "https://get.maestro.mobile.dev" | bash',
				'Start an Android emulator or plug in a device with Chrome, then:',
				'maestro test maestro/',
			],
			k6: [
				'Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/',
				'cd k6 && k6 run qa-lab.js',
				"Load scenarios start only with -e OWNER_APPROVED=yes. Add it only with the owner's written permission and an agreed window.",
			],
			Appium: [
				'npm i -g appium && appium driver install uiautomator2',
				'Start an Android emulator with Chrome, then: cd appium && npm init wdio@latest . (Appium service, capabilities in the file header)',
				'npx wdio run wdio.conf.js --spec test/specs/qa-lab.mobile.e2e.js',
			],
			JMeter: [
				'Open jmeter/qa-lab.jmx in JMeter 5.6 or later. Load groups are disabled until the owner gives written permission.',
				'jmeter -n -t jmeter/qa-lab.jmx -l results.jtl',
			],
			Gatling: [
				'Copy gatling/*.java into src/test/java of a Gatling Maven project (Gatling 3.10 or later).',
				'mvn gatling:test -Dgatling.simulationClass=<ClassName>',
				"Load simulations refuse to start without -DownerApproved=yes. Add it only with the owner's written permission and an agreed window.",
			],
		};
		used.forEach((fw) => {
			lines.push('### ' + fw, '');
			(how[fw] || []).forEach((step) => lines.push('    ' + step));
			lines.push('');
		});
		return lines.filter((line, index, all) => !(line === '' && all[index - 1] === '')).join('\n');
	}

	// options.doc: optional live document for match-count capture (same as snippets' 4th arg).
	function bundle(report, cases, chosen, options) {
		const ctx = context(report);
		const words = wordsFor(report, options);
		const doc = options && options.doc;
		const sign = report.signature || {};
		const blocks = {};
		const counts = {};
		const gatlingFiles = [];
		const jmeterGroups = [];
		const k6Entries = [];
		const maestroFiles = [];
		(cases || []).forEach((item) => {
			const check = checkWithMatches(checkFor(item, ctx), doc);
			const parts = splitWhy(item.why);
			frameworksFor(item, chosen).forEach((framework) => {
				if (framework === 'k6') {
					if (!supports('k6', check)) return;
					k6Entries.push(k6Case(item, check, parts));
				} else if (framework === 'JMeter') {
					if (!supports('JMeter', check)) return;
					jmeterGroups.push(jmeterGroup(item, check, ctx, parts));
				} else if (framework === 'Maestro') {
					if (!supports('Maestro', check)) return;
					maestroFiles.push({ path: maestroFile(item), content: maestro(item, check, ctx, parts, sign) });
				} else if (framework === 'Gatling') {
					if (!supports('Gatling', check)) return;
					const file = gatling(item, check, ctx, parts);
					gatlingFiles.push({ path: 'gatling/' + file.cls + '.java', content: file.code });
				} else {
					if (!blocks[framework]) blocks[framework] = [];
					blocks[framework].push(snippetFor(framework, item, check, ctx, parts));
				}
				counts[framework] = (counts[framework] || 0) + 1;
			});
		});
		const files = [];
		const pass = report.verifiedPass && report.verifiedPass.exitCode === 0 ? report.verifiedPass : null;
		ORDER.forEach((framework) => {
			if (!blocks[framework] || !blocks[framework].length) return;
			files.push({
				path: FILES[framework],
				content: suite(framework, blocks[framework], ctx, sign, framework === 'Playwright' ? pass : null),
			});
			companions(framework, ctx, sign).forEach((file) => files.push(file));
		});
		maestroFiles.forEach((file) => files.push(file));
		if (jmeterGroups.length) files.push({ path: FILES.JMeter, content: jmeterPlan(jmeterGroups, ctx) });
		gatlingFiles.forEach((file) => files.push(file));
		if (k6Entries.length) files.push({ path: FILES.k6, content: k6Script(k6Entries, ctx, sign) });
		const used = ORDER.filter((fw) => counts[fw]);
		files.unshift({ path: 'README.md', content: readme(ctx, sign, used, counts, words) });
		const flow = workflow(used, ctx);
		if (flow) files.push({ path: '.github/workflows/qa-lab.yml', content: flow });
		fixKitFiles(report, ctx, words).forEach((file) => files.push(file));
		return { files, frameworks: used };
	}

	const CI_STEPS = {
		Playwright: {
			setup: 'node',
			run: [
				'npm init -y && npm i -D @playwright/test',
				'npx playwright install --with-deps chromium',
				'npx playwright test playwright/qa-lab.spec.ts',
			],
		},
		Cypress: {
			setup: 'node',
			run: [
				'npm init -y && npm i -D cypress',
				'echo "module.exports = { e2e: { supportFile: false, specPattern: \'cypress/e2e/**/*.cy.js\' } }" > cypress.config.js',
				'npx cypress run --spec cypress/e2e/qa-lab.cy.js',
			],
		},
		Robot: {
			setup: 'python',
			run: [
				'pip install robotframework robotframework-seleniumlibrary robotframework-requests',
				'robot robot/qa_lab.robot',
			],
		},
		Selenium: { setup: 'python', run: ['pip install selenium pytest requests', 'pytest selenium/test_qa_lab.py'] },
		Watir: { setup: 'ruby', run: ['gem install watir rspec', 'rspec watir/spec/qa_lab_spec.rb'] },
		Cucumber: {
			setup: 'node',
			dir: 'cucumber',
			run: [
				'npm init -y && npm i -D @cucumber/cucumber playwright',
				'npx playwright install --with-deps chromium',
				'npx cucumber-js',
			],
		},
		Behave: { setup: 'python', dir: 'behave', run: ['pip install behave selenium requests', 'behave'] },
		Reqnroll: { setup: 'dotnet', dir: 'reqnroll', run: ['dotnet test'] },
		Jest: {
			setup: 'node',
			dir: 'jest',
			run: ['npm init -y && npm i -D jest playwright', 'npx playwright install --with-deps chromium', 'npx jest'],
		},
		Vitest: {
			setup: 'node',
			dir: 'vitest',
			run: [
				'npm init -y && npm i -D vitest playwright',
				'npx playwright install --with-deps chromium',
				'npx vitest run',
			],
		},
		Mocha: {
			setup: 'node',
			dir: 'mocha',
			run: [
				'npm init -y && npm i -D mocha playwright',
				'npx playwright install --with-deps chromium',
				'npx mocha --timeout 60000',
			],
		},
		k6: { setup: 'k6', run: ['k6 run k6/qa-lab.js'] },
	};

	const CI_SETUP = {
		node: ['      - uses: actions/setup-node@v4', '        with:', '          node-version: 20'],
		python: ['      - uses: actions/setup-python@v5', '        with:', '          python-version: "3.12"'],
		ruby: ['      - uses: ruby/setup-ruby@v1', '        with:', '          ruby-version: "3.3"'],
		dotnet: ['      - uses: actions/setup-dotnet@v4', '        with:', '          dotnet-version: "8.0.x"'],
		k6: ['      - uses: grafana/setup-k6-action@v1'],
	};

	function workflow(used, ctx) {
		const runnable = used.filter((fw) => CI_STEPS[fw]);
		if (!runnable.length) return '';
		const local = used.filter((fw) => !CI_STEPS[fw]);
		const lines = [
			'# QA-lab checks for ' + ctx.base,
			'# Copy the contents of this folder to the root of a repository. The jobs run on every push, by hand, and once a day.',
			local.length
				? '# ' + local.join(', ') + ' need a local project or a device and are not in this workflow. See README.md.'
				: '',
			'name: QA-lab checks',
			'on:',
			'  push:',
			'  workflow_dispatch:',
			'  schedule:',
			'    - cron: "17 6 * * *"',
			'jobs:',
		].filter(Boolean);
		runnable.forEach((fw) => {
			const step = CI_STEPS[fw];
			lines.push(
				'  ' + fw.toLowerCase() + ':',
				'    name: ' + fw,
				'    runs-on: ubuntu-latest',
				'    timeout-minutes: 20',
				'    steps:',
				'      - uses: actions/checkout@v4'
			);
			CI_SETUP[step.setup].forEach((line) => lines.push(line));
			step.run.forEach((command) => {
				lines.push('      - run: ' + JSON.stringify(command));
				if (step.dir) lines.push('        working-directory: ' + step.dir);
			});
		});
		return lines.join('\n') + '\n';
	}

	function headerFiles(headers, hosting) {
		const list = headers || [];
		const quoted = (value) => String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
		const json = (wrap) =>
			JSON.stringify(wrap(list.map((item) => ({ key: item.name, value: item.value }))), null, 2) + '\n';
		const files = [
			{
				host: 'Netlify',
				path: 'fix-kit/headers/netlify-or-cloudflare-pages/_headers',
				content: '/*\n' + list.map((item) => '  ' + item.name + ': ' + item.value).join('\n') + '\n',
			},
			{ host: 'Cloudflare', path: 'fix-kit/headers/netlify-or-cloudflare-pages/_headers', content: '' },
			{
				host: 'Vercel',
				path: 'fix-kit/headers/vercel.json',
				content: json((rows) => ({ headers: [{ source: '/(.*)', headers: rows }] })),
			},
			{
				host: 'Firebase Hosting',
				path: 'fix-kit/headers/firebase.json',
				content: json((rows) => ({ hosting: { headers: [{ source: '**', headers: rows }] } })),
			},
			{
				host: 'nginx',
				path: 'fix-kit/headers/nginx.conf',
				content:
					'# Inside the server block that serves https\n' +
					list.map((item) => 'add_header ' + item.name + ' "' + quoted(item.value) + '" always;').join('\n') +
					'\n',
			},
			{
				host: 'Apache',
				path: 'fix-kit/headers/apache.htaccess',
				content:
					'<IfModule mod_headers.c>\n' +
					list.map((item) => '  Header always set ' + item.name + ' "' + quoted(item.value) + '"').join('\n') +
					'\n</IfModule>\n',
			},
		].filter((file) => file.content);
		files.sort((a, b) => (a.host === hosting ? -1 : 0) - (b.host === hosting ? -1 : 0));
		return files.map((file) => ({ path: file.path, content: file.content }));
	}

	function fixKitFiles(report, ctx, words) {
		const book = words.book;
		const ins = report && report.insights;
		const kit = ins && ins.fixkit;
		if (!kit) return [];
		const files = headerFiles(kit.headers, kit.hosting);
		files.push({
			path: 'fix-kit/csp-report-only.txt',
			content:
				'Content-Security-Policy-Report-Only: ' +
				kit.csp +
				"\n\n# Built from the hosts this review saw. Deploy it as Report-Only, add a report-to endpoint, watch for a week, then rename the header to Content-Security-Policy.\n# 'unsafe-inline' appears only when the page has inline scripts or styles. Replace it with nonces or hashes when you can.\n",
		});
		if (kit.jsonLd)
			files.push({
				path: 'fix-kit/structured-data.html',
				content:
					'<!-- Paste inside <head>. Check the values, add a logo URL if it is missing, then validate at https://validator.schema.org -->\n<script type="application/ld+json">\n' +
					JSON.stringify(kit.jsonLd, null, 2) +
					'\n</script>\n',
			});
		if (kit.llmsTxt) files.push({ path: 'fix-kit/llms.txt', content: kit.llmsTxt });
		const localPack = report && report.localFixPack;
		if (localPack && localPack.jsonLd) {
			files.push({
				path: 'fix-kit/local-business.html',
				content:
					'<!-- Local fix pack (#5188): site facts only. Paste inside <head> and validate at https://validator.schema.org -->\n<script type="application/ld+json">\n' +
					JSON.stringify(localPack.jsonLd, null, 2) +
					'\n</script>\n',
			});
		}
		if (localPack && localPack.llmsTxt) files.push({ path: 'fix-kit/local-llms.txt', content: localPack.llmsTxt });
		if (localPack && localPack.utmWebsiteUrl)
			files.push({
				path: 'fix-kit/maps-website-url.txt',
				content:
					'# Website link for Google Business Profile (Maps organic)\n' + localPack.utmWebsiteUrl + '\n',
			});
		if (kit.securityTxt) files.push({ path: 'fix-kit/.well-known/security.txt', content: kit.securityTxt });
		if ((kit.dns || []).length)
			files.push({
				path: 'fix-kit/dns-records.txt',
				content:
					'# Add these at your DNS provider. Replace the placeholders first.\n' +
					kit.dns.map((row) => row.name + '\t' + row.type + '\t' + row.value).join('\n') +
					'\n',
			});
		if (kit.mtaSts)
			files.push({
				path: 'fix-kit/mta-sts/.well-known/mta-sts.txt',
				content:
					'# Serve as text/plain at https://mta-sts.<your domain>/.well-known/mta-sts.txt, with no redirect.\n# Keep mode: testing until TLS-RPT reports are clean, then change it to enforce and bump the id in the _mta-sts TXT record.\n' +
					kit.mtaSts,
			});
		if (kit.tlsConfig) files.push({ path: 'fix-kit/tls-server.conf', content: kit.tlsConfig });
		if ((kit.libraries || []).length)
			files.push({
				path: 'fix-kit/library-upgrades.md',
				content:
					'# Front-end library upgrades\n\nChecked against the retire.js list. Retest the pages that use a library after a major upgrade.\n\n' +
					kit.libraries
						.map(
							(row) =>
								'- **' +
								row.name +
								' ' +
								row.version +
								'**: ' +
								row.flaws +
								' known flaw' +
								(row.flaws === 1 ? '' : 's') +
								', the worst rated ' +
								row.worst +
								'. ' +
								(row.ended
									? 'This release line gets no more fixes; move to a supported major version.'
									: 'Upgrade to ' + row.fixed + ' or later.')
						)
						.join('\n') +
					'\n',
			});
		if (kit.privacyNotice) files.push({ path: 'fix-kit/legal/privacy-notice.md', content: kit.privacyNotice });
		if (kit.imprint) files.push({ path: 'fix-kit/legal/impressum.md', content: kit.imprint });
		if (kit.accessibilityStatement)
			files.push({ path: 'fix-kit/legal/accessibility-statement.md', content: kit.accessibilityStatement });
		if (kit.chatSnippet) files.push({ path: 'fix-kit/chat-click-to-load.html', content: kit.chatSnippet });
		const top = (ins.findings || []).filter((item) => item.rank).slice(0, 15);
		const score = ins.score || {};
		const lines = [
			'# ' + said(book, 'kitTitle', { base: ctx.base }),
			'',
			said(book, 'health', {
				score: score.overall != null ? score.overall + '/100 (' + score.grade + ')' : book.notScored,
			}) +
				' ' +
				words.summary,
			'',
			book.kitNote,
			'',
			'## ' + book.fixFirst,
			'',
		];
		top.forEach((item) => {
			const facts = [
				book.areas[item.area] || item.area,
				book.severity[item.severity] || item.severity,
				book.effort[item.effort] || item.effort,
			];
			lines.push(item.rank + '. **' + words.line(item, 'title') + '** (' + facts.join(', ') + ')');
			lines.push('   ' + words.line(item, 'evidence'));
			if (item.fix) lines.push('   ' + said(book, 'fix', { fix: words.line(item, 'fix') }));
			lines.push('');
		});
		lines.push('## ' + book.files, '');
		files.forEach((file) => lines.push('- `' + file.path.replace(/^fix-kit\//, '') + '`'));
		const proxied = (report.technologies || []).some((row) => /cloudflare/i.test(row.name || ''));
		if (kit.hosting === 'GitHub Pages' && proxied) lines.push('', book.ghProxied);
		else if (kit.hosting === 'GitHub Pages') lines.push('', book.ghPages);
		else if (kit.hosting) lines.push('', said(book, 'hosted', { host: kit.hosting }));
		files.unshift({ path: 'fix-kit/README.md', content: lines.join('\n') + '\n' });
		return files;
	}

	const CRC_TABLE = (() => {
		const table = new Uint32Array(256);
		for (let n = 0; n < 256; n += 1) {
			let c = n;
			for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			table[n] = c >>> 0;
		}
		return table;
	})();

	function crc32(bytes) {
		let crc = 0xffffffff;
		for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
		return (crc ^ 0xffffffff) >>> 0;
	}

	function zip(files, folder) {
		const encoder = new TextEncoder();
		const now = new Date();
		const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
		const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
		const locals = [];
		const centrals = [];
		let offset = 0;
		let centralSize = 0;
		files.forEach((file) => {
			const nameBytes = encoder.encode((folder ? folder + '/' : '') + file.path);
			const data = encoder.encode(file.content);
			const crc = crc32(data);
			const local = new DataView(new ArrayBuffer(30));
			local.setUint32(0, 0x04034b50, true);
			local.setUint16(4, 20, true);
			local.setUint16(6, 0x0800, true);
			local.setUint16(8, 0, true);
			local.setUint16(10, time, true);
			local.setUint16(12, date, true);
			local.setUint32(14, crc, true);
			local.setUint32(18, data.length, true);
			local.setUint32(22, data.length, true);
			local.setUint16(26, nameBytes.length, true);
			local.setUint16(28, 0, true);
			locals.push(local.buffer, nameBytes, data);
			const central = new DataView(new ArrayBuffer(46));
			central.setUint32(0, 0x02014b50, true);
			central.setUint16(4, 20, true);
			central.setUint16(6, 20, true);
			central.setUint16(8, 0x0800, true);
			central.setUint16(10, 0, true);
			central.setUint16(12, time, true);
			central.setUint16(14, date, true);
			central.setUint32(16, crc, true);
			central.setUint32(20, data.length, true);
			central.setUint32(24, data.length, true);
			central.setUint16(28, nameBytes.length, true);
			central.setUint16(30, 0, true);
			central.setUint16(32, 0, true);
			central.setUint16(34, 0, true);
			central.setUint16(36, 0, true);
			central.setUint32(38, 0, true);
			central.setUint32(42, offset, true);
			centrals.push(central.buffer, nameBytes);
			offset += 30 + nameBytes.length + data.length;
			centralSize += 46 + nameBytes.length;
		});
		const end = new DataView(new ArrayBuffer(22));
		end.setUint32(0, 0x06054b50, true);
		end.setUint16(4, 0, true);
		end.setUint16(6, 0, true);
		end.setUint16(8, files.length, true);
		end.setUint16(10, files.length, true);
		end.setUint32(12, centralSize, true);
		end.setUint32(16, offset, true);
		end.setUint16(20, 0, true);
		return new Blob(locals.concat(centrals, [end.buffer]), { type: 'application/zip' });
	}

	const api = {
		snippets,
		bundle,
		zip,
		checkFor,
		context,
		headerFiles,
		README_COPY,
		rankLocators,
		playwrightLocator,
		cssLocator,
		checkTarget,
		rankedLocator,
		rankedCss,
		countLocatorMatches,
		withMatchCounts,
		checkWithMatches,
		LOCATOR_KINDS,
	};
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewScripts = api;
})(typeof window !== 'undefined' ? window : globalThis);
