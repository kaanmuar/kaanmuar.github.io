/* Situation Room (A1, v4): the design JPG is the full-bleed plate; only live FACTS overlays sit on top.
   Every overlay patch covers the plate's fake text with a colour sampled from the plate itself, then writes real values
   from getModel() (stages, log, host, run). Nothing is invented.
   Entry: ReviewSituation.mount(wrap, getModel, opts) -> { sync(), destroy(), snapshot() }. Coordinates are 1280x720 plate px.
   Motion (#4892): every motion is driven by a real FACTS change. One-shot classes (tk/fresh/bump/settle/shake/pop/warn/enter/draw) are
   replayed by JS and removed on animationend; loops (.rs-root.is-on + .s-wip / .s-risk) live only in CSS. Off for reduced-motion,
   frozen when the run is stopped, paused while the tab is hidden. No % is invented: the score ring only tweens to a real N/100. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-situation.css';
	var PLATE = 'assets/review-arena/v4-design/situation.jpg?v=20261208l';
	var BUCKETS = [
		{ id: 'dns', label: 'DNS', ids: ['fields', 'open', 'psi-ask', 'dns'] },
		{ id: 'tls', label: 'TLS', ids: ['https'] },
		{ id: 'crawl', label: 'CRAWL', ids: ['robots', 'crawl', 'pages'] },
		{ id: 'browser', label: 'BROWSER', ids: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'threats', label: 'THREATS', ids: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'geo', label: 'GEO', ids: ['cases'] },
		{ id: 'score', label: 'SCORE', ids: ['score', 'sign', 'save'] }
	];
	var STEP_X = [423, 495, 566, 637, 709, 780, 851];
	var THREAT_ROWS = [['malware', 146.7], ['webrisk', 170.7], ['blocklist', 194.7], ['lookalike', 218.7], ['security', 242.7]];
	var GEO_ROWS = [['country', 350.7], ['region', 369.3], ['city', 387.7], ['asn', 405.7], ['ip', 424]];
	var SCORE_ROWS = [
		['SECURITY', 526, ['webrisk', 'lookalike', 'security', 'malware', 'blocklist', 'wordpress', 'mail']],
		['PERFORMANCE', 547.3, ['lighthouse', 'browser', 'crawl', 'pages']],
		['RELIABILITY', 569, ['fields', 'https', 'dns', 'robots', 'open', 'psi-ask']],
		['COMPLIANCE', 590, ['axe', 'a11y', 'mail', 'wordpress']]
	];
	var STATE_WORD = { idle: 'PENDING', wip: 'IN PROGRESS', done: 'COMPLETE', fail: 'FAILED', risk: 'REVIEW', skip: 'SKIPPED' };
	var THREAT_WORD = { idle: 'Awaiting signal', wip: 'Scanning…', done: 'No flags raised', fail: 'Check failed', risk: 'Flagged: review', skip: 'Skipped' };
	var PRIORITY = { fail: 6, wip: 5, risk: 4, done: 3, skip: 2, idle: 1 };
	var MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
	var ONCE = { 'rs-wash': 'tk', 'rs-flash': 'tk', 'rs-type': 'fresh', 'rs-bump': 'bump', 'rs-numbump': 'bump', 'rs-scvbump': 'bump', 'rs-cardsettle': 'settle', 'rs-stepsettle': 'settle', 'rs-settle': 'settle', 'rs-shake': 'shake', 'rs-pop': 'pop', 'rs-warn': 'warn', 'rs-enter': 'enter', 'rs-enter-fail': 'enter', 'rs-draw': 'draw', 'rs-fillflash': 'settle', 'rs-dashflash': 'settle' };
	var SHOT = { done: 'settle', fail: 'shake', wip: 'pop', risk: 'warn' };
	var LINK_SHOT = { done: 'draw', fail: 'draw', risk: 'draw' };
	var NODE_Y = 405;
	var SVGNS = 'http://www.w3.org/2000/svg';
	var live = null;

	function replay(el, cls) {
		el.classList.remove(cls);
		void el.getBoundingClientRect();
		el.classList.add(cls);
	}

	function pad(n) { return String(n).padStart(2, '0'); }
	function h(tag, cls, text) {
		var el = document.createElement(tag);
		if (cls) el.className = cls;
		if (text != null) el.textContent = text;
		return el;
	}
	function statusOf(id, m) {
		var raw = (m.stages && m.stages[id]) || 'idle';
		if (raw === 'active' || raw === 'running') raw = 'wip';
		else if (raw === 'pass') raw = 'done';
		return STATE_WORD[raw] ? raw : 'idle';
	}
	function onBoard(id, m) { return !!m.stages && m.stages[id] != null; }
	function aggregate(ids, m) {
		var best = 'idle';
		ids.forEach(function (id) {
			if (!onBoard(id, m)) return;
			var st = statusOf(id, m);
			if (PRIORITY[st] > PRIORITY[best]) best = st;
		});
		return best;
	}
	function progress(ids, m) {
		var total = 0;
		var done = 0;
		ids.forEach(function (id) {
			if (!onBoard(id, m)) return;
			total++;
			if (statusOf(id, m) === 'done') done++;
		});
		return { done: done, total: total };
	}
	function utcClock(d) { return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + 'Z'; }
	function stampOf(d) {
		return pad(d.getUTCDate()) + MON[d.getUTCMonth()] + d.getUTCFullYear() + '-' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + 'Z';
	}
	function dateOfClock(hms) {
		var p = String(hms || '').match(/(\d+):(\d+):(\d+)/);
		if (!p) return null;
		var d = new Date();
		d.setHours(+p[1], +p[2], +p[3], 0);
		if (d > new Date()) d.setDate(d.getDate() - 1);
		return d;
	}
	function clock(sec) {
		if (sec == null || isNaN(sec)) return '—';
		var s = Math.max(0, Math.floor(sec));
		return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
	}
	function logText(r) { return String((r && (r.text || r.raw)) || ''); }
	function extractGeo(log) {
		var out = {};
		var rules = { ip: /\b(?:\d{1,3}\.){3}\d{1,3}\b/, asn: /\bAS\d{2,}\b/i, country: /\bcountry[:\s]+([A-Za-z][A-Za-z\s\-]{2,40})/i, region: /\bregion[:\s]+([A-Za-z][A-Za-z\s\-]{2,40})/i, city: /\bcity[:\s]+([A-Za-z][A-Za-z\s\-]{2,40})/i };
		(log || []).slice().reverse().forEach(function (r) {
			var t = logText(r);
			Object.keys(rules).forEach(function (k) {
				if (out[k]) return;
				var hit = t.match(rules[k]);
				if (hit) out[k] = (hit[1] || hit[0]).trim();
			});
		});
		if (out.asn) out.asn = out.asn.toUpperCase();
		return out;
	}
	function extractScore(m) {
		var st = statusOf('score', m);
		if (st !== 'done' && st !== 'risk' && st !== 'fail') return null;
		var log = m.log || [];
		for (var i = log.length - 1; i >= 0; i--) {
			var hit = logText(log[i]).match(/\b(\d{1,3})\s*\/\s*100\b/);
			if (hit) return Math.min(100, parseInt(hit[1], 10));
		}
		return null;
	}

	/* Colour-match each patch to the plate: average the top / bottom edge strips of its box. */
	function sampleBg(img, patches) {
		var W = img.naturalWidth;
		var H = img.naturalHeight;
		if (!W || !H) return;
		var ctx;
		try {
			var c = document.createElement('canvas');
			c.width = W;
			c.height = H;
			ctx = c.getContext('2d', { willReadFrequently: true });
			ctx.drawImage(img, 0, 0);
			ctx.getImageData(0, 0, 1, 1);
		} catch (e) { return; }
		var sx = W / 1280;
		var sy = H / 720;
		function avg(x, y, w, hh) {
			var d = ctx.getImageData(Math.max(0, Math.round(x * sx)), Math.max(0, Math.round(y * sy)), Math.max(1, Math.round(w * sx)), Math.max(1, Math.round(hh * sy))).data;
			var r = 0, g = 0, b = 0, n = d.length / 4;
			for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
			return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
		}
		patches.forEach(function (p) {
			var t = avg(p.b[0], p.b[1], p.b[2], 2);
			var u = avg(p.b[0], p.b[1] + p.b[3] - 2, p.b[2], 2);
			var rgb = function (a) { return 'rgb(' + a.join(',') + ')'; };
			p.el.style.background = 'linear-gradient(180deg,' + rgb(t) + ',' + rgb(u) + ')';
			p.el.style.setProperty('--p-avg', rgb([(t[0] + u[0]) >> 1, (t[1] + u[1]) >> 1, (t[2] + u[2]) >> 1]));
		});
	}

	function create(wrap, getModel, opts) {
		var P = { destroyed: false, link: null, patches: [], ready: false, rm: false, frozen: false, mq: null, raf: 0, alertKey: null, logKey: null, scoreTarget: undefined, scoreShown: null , selected: '' };
		var F = {};

		if (!document.querySelector('link[data-ra-situation]')) {
			P.link = h('link');
			P.link.rel = 'stylesheet';
			P.link.href = (opts && opts.css) || CSS_HREF;
			P.link.setAttribute('data-ra-situation', '1');
			document.head.appendChild(P.link);
		}

		var root = h('section', 'rs-root');
		root.setAttribute('aria-label', 'Situation room briefing');
		var plate = h('img', 'rs-plate');
		plate.src = PLATE;
		plate.alt = '';
		plate.draggable = false;
		var liveEl = h('div', 'rs-live');
		liveEl.setAttribute('aria-live', 'polite');
		root.appendChild(plate);
		root.appendChild(liveEl);
		wrap.appendChild(root);

		/* put(): a box in plate px. o.patch=false -> transparent (draws over empty plate). */
		function put(name, b, o) {
			o = o || {};
			var el = h('div', 'rs-p' + (o.patch === false ? '' : ' is-patch') + (name ? ' rs-' + name : '') + (o.cls ? ' ' + o.cls : ''));
			el.style.left = b[0] / 12.8 + '%';
			el.style.top = b[1] / 7.2 + '%';
			el.style.width = b[2] / 12.8 + '%';
			el.style.height = b[3] / 7.2 + '%';
			el.style.fontSize = (o.fs || 9) / 12.8 + 'cqw';
			el.style.justifyContent = o.align === 'right' ? 'flex-end' : o.align === 'center' ? 'center' : 'flex-start';
			if (o.ls != null) el.style.letterSpacing = o.ls + 'em';
			if (o.round) el.style.borderRadius = '50%';
			if (o.text !== false) el.appendChild(h('span', 'rs-t'));
			liveEl.appendChild(el);
			if (o.patch !== false) P.patches.push({ el: el, b: b });
			if (name) F[name] = el;
			return el;
		}
		/* motion gates: reduced-motion (live), tab visibility, stopped run */
		var onMq = function () { P.rm = !!(P.mq && P.mq.matches); };
		if (window.matchMedia) {
			P.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
			onMq();
			if (P.mq.addEventListener) P.mq.addEventListener('change', onMq);
			else if (P.mq.addListener) P.mq.addListener(onMq);
		}
		var onVis = function () {
			root.classList.toggle('is-paused', !!document.hidden);
			if (!document.hidden) sync();
		};
		document.addEventListener('visibilitychange', onVis);
		liveEl.addEventListener('animationend', function (e) {
			var c = ONCE[e.animationName];
			var el = e.target;
			while (c && el && el !== liveEl) {
				if (el.classList && el.classList.contains(c)) { el.classList.remove(c); break; }
				el = el.parentNode;
			}
		});
		function canMove() { return P.ready && !P.rm && !P.frozen && !document.hidden; }
		function tick(el, cls) {
			if (canMove()) replay(el, cls || 'tk');
		}
		/* applySt(): move an element to s-<st>; on a real change after first paint, replay its one-shot (settle/shake/pop/warn). */
		function applySt(el, st, shots) {
			st = st || '';
			var prev = el._st || '';
			if (prev === st) return false;
			if (prev) el.classList.remove('s-' + prev);
			if (st) el.classList.add('s-' + st);
			el._st = st;
			var cls = (shots || SHOT)[st];
			if (cls) tick(el, cls);
			return true;
		}
		/* set(): rewrite a value; pulse (tk) when the text or status really changed after first paint.
		   mode 'quiet' = clock-like value, no pulse; 'fresh' = type-in + pulse; 'bump' = pulse + number bump. */
		function set(el, text, st, mode) {
			var v = text == null ? '' : String(text);
			var changed = el.firstChild.textContent !== v;
			if (changed) el.firstChild.textContent = v;
			el.title = v;
			var stChanged = applySt(el, st, {});
			if (mode !== 'quiet' && (changed || stChanged)) {
				tick(el, 'tk');
				if (changed && mode === 'fresh') tick(el, 'fresh');
				if (changed && mode === 'bump') tick(el, 'bump');
			}
		}
		/* score: tween the number and ring toward the real N/100 (log FACTS only); jump when motion is gated */
		function paintScore(v) {
			F.num.textContent = v == null ? '—' : String(Math.round(v));
			F.disc.style.setProperty('--p', v == null ? 0 : v);
		}
		function showScore(score) {
			if (score === P.scoreTarget) return;
			P.scoreTarget = score;
			if (P.raf) { cancelAnimationFrame(P.raf); P.raf = 0; }
			if (score == null) { P.scoreShown = null; paintScore(null); return; }
			var from = P.scoreShown == null ? 0 : P.scoreShown;
			if (P.rm || P.frozen || document.hidden || !window.requestAnimationFrame || from === score) { P.scoreShown = score; paintScore(score); return; }
			var t0 = null;
			tick(F.num, 'bump');
			F.disc.classList.add('is-count');
			var step = function (ts) {
				if (P.destroyed) return;
				if (t0 == null) t0 = ts;
				var k = Math.min(1, (ts - t0) / 900);
				var e = 1 - Math.pow(1 - k, 3);
				if (P.frozen || document.hidden) k = 1;
				P.scoreShown = k >= 1 ? score : from + (score - from) * e;
				paintScore(P.scoreShown);
				if (k < 1) P.raf = requestAnimationFrame(step);
				else { P.raf = 0; F.disc.classList.remove('is-count'); }
			};
			P.raf = requestAnimationFrame(step);
		}

		/* stepper links: SVG strokes between the 7 nodes, lit only from the target stage's real status */
		var svg = document.createElementNS(SVGNS, 'svg');
		svg.setAttribute('class', 'rs-links');
		svg.setAttribute('viewBox', '0 0 1280 720');
		svg.setAttribute('preserveAspectRatio', 'none');
		svg.setAttribute('aria-hidden', 'true');
		P.links = [];
		for (var li = 0; li < STEP_X.length - 1; li++) {
			var x1 = STEP_X[li] + 15, x2 = STEP_X[li + 1] - 15;
			var path = document.createElementNS(SVGNS, 'path');
			path.setAttribute('class', 'rs-link');
			path.setAttribute('d', 'M' + x1 + ' ' + NODE_Y + 'L' + x2 + ' ' + NODE_Y);
			path.style.setProperty('--len', String(x2 - x1));
			svg.appendChild(path);
			P.links.push(path);
		}
		liveEl.insertBefore(svg, liveEl.firstChild);

		put('session', [1044, 27, 199, 16], { align: 'right', fs: 10, ls: 0.18 });

		BUCKETS.forEach(function (b, i) {
			put('card' + i, [40.7, 145 + i * 65.4, 295, 58], { patch: false, text: false, cls: 'rs-card' });
			put('stat' + i, [i === 5 ? 250 : 236, 177.7 + i * 65.2 - 8, i === 5 ? 52 : 66, 16], { align: 'right', fs: 10, ls: -0.065, cls: 'rs-stat' });
			var bar = put('bar' + i, [100, 193.7 + i * 65 - 6, 205, 12], { text: false, cls: 'rs-bar' });
			bar.appendChild(h('i', 'rs-track'));
			bar.fill = bar.appendChild(h('i', 'rs-fill'));
		});
		put('upd', [28, 672, 148, 18], { fs: 10, ls: 0.01 });

		put('target', [738, 128, 140, 19], { align: 'center', fs: 10, ls: 0.026 });
		put('alert', [614, 128, 116, 18], { patch: false, cls: 'rs-alert', fs: 9, align: 'center', ls: 0.04 });
		put('host', [420, 193, 444, 82], { align: 'center', cls: 'rs-host' });
		put('aid', [448, 277, 290, 22], { fs: 13 });
		put('count', [740, 277, 128, 22], { align: 'right', fs: 10.5, ls: -0.02 });
		put('started', [407, 343, 96, 22], { fs: 15, ls: -0.06 });
		put('duration', [526, 343, 90, 22], { fs: 15, ls: -0.06 });
		put('status', [640, 343, 106, 22], { fs: 15, ls: -0.06 });
		put('stage', [771, 343, 100, 22], { fs: 15, ls: -0.06 });
		STEP_X.forEach(function (x, i) {
			put('step' + i, [x - 15, 390, 30, 30], { align: 'center', round: true, fs: 14, cls: 'rs-step' });
			put('lbl' + i, [x - 36, 427, 72, 16], { align: 'center', fs: 12, ls: -0.05, cls: 'rs-lbl' });
		});

		THREAT_ROWS.forEach(function (r, i) {
			var row = put('thr' + i, [1083, r[1] - 9, 147, 18], { fs: 10, ls: -0.05, cls: 'rs-thr' });
			row.appendChild(h('i', 'rs-dash'));
		});
		GEO_ROWS.forEach(function (r) { put('geo_' + r[0], [1008, r[1] - 8, r[0] === 'asn' ? 114 : 92, 16], { fs: 10, ls: -0.04 }); });
		var disc = put('disc', [938.7, 516, 92, 92], { round: true, text: false, align: 'center', cls: 'rs-disc' });
		disc.appendChild(h('i', 'rs-ring'));
		F.num = disc.appendChild(h('b', 'rs-num', '—'));
		F.of = disc.appendChild(h('span', 'rs-of', '/100'));
		SCORE_ROWS.forEach(function (r, i) {
			var row = put('sc' + i, [1120, r[1] - 8, 108, 16], { text: false, cls: 'rs-sc' });
			row.appendChild(h('i', 'rs-track'));
			row.fill = row.appendChild(h('i', 'rs-fill'));
			row.val = row.appendChild(h('b', 'rs-scv', '—'));
		});

		put('sys', [365, 658, 200, 19], { fs: 10, ls: 0.04, cls: 'rs-sys' });
		put('integ', [594, 667, 126, 18], { fs: 10, ls: 0.08 });
		var ev = put('event', [750, 652, 170, 36], { text: false, cls: 'rs-event' });
		ev.appendChild(h('span', 'rs-ev-k', 'LAST EVENT'));
		F.evText = ev.appendChild(h('span', 'rs-ev-v'));
		var ins = put('inspect', [365, 600, 555, 108], { text: false, patch: false, cls: 'rs-inspect' });
		ins.appendChild(h('span', 'rs-ins-k', 'INSPECT'));
		F.insRows = ins.appendChild(h('div', 'rs-ins-body'));
		function putHit(b, id, label) {
			var btn = h('button', 'rs-hit');
			btn.type = 'button';
			btn.setAttribute('data-id', id);
			btn.setAttribute('aria-label', label);
			btn.style.left = b[0] / 12.8 + '%';
			btn.style.top = b[1] / 7.2 + '%';
			btn.style.width = b[2] / 12.8 + '%';
			btn.style.height = b[3] / 7.2 + '%';
			liveEl.appendChild(btn);
			return btn;
		}
		P.hits = BUCKETS.map(function (b, i) { return putHit([40.7, 145 + i * 65.4, 295, 58], b.id, b.label + ' bucket'); });
		P.stepHits = STEP_X.map(function (x, i) { return putHit([x - 15, 390, 30, 30], BUCKETS[i].id, 'Step ' + (i + 1) + ' ' + BUCKETS[i].label); });
		function lastLogForStage(stageId, log) {
			for (var i = log.length - 1; i >= 0; i--) {
				if (log[i].stage === stageId) return logText(log[i]);
			}
			return '';
		}
		function pickBucket(id) {
			P.selected = P.selected === id ? '' : id;
			sync();
		}
		function onClick(e) {
			var hit = e.target.closest && e.target.closest('.rs-hit');
			if (!hit) return;
			pickBucket(hit.getAttribute('data-id'));
		}
		function onKey(e) {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			var hit = e.target.closest && e.target.closest('.rs-hit');
			if (!hit) return;
			e.preventDefault();
			onClick(e);
		}
		liveEl.addEventListener('click', onClick);
		liveEl.addEventListener('keydown', onKey);

		function paintPatches() { sampleBg(plate, P.patches); }
		if (plate.complete) paintPatches();
		else plate.addEventListener('load', paintPatches);

		function activeIndex(rows) {
			var i;
			for (i = 0; i < rows.length; i++) if (rows[i].st === 'wip') return i;
			for (i = rows.length - 1; i >= 0; i--) if (rows[i].st !== 'idle') return i;
			return -1;
		}
		function alertOf(m, labels) {
			var ids = Object.keys(m.stages || {});
			var kinds = ['fail', 'risk'];
			for (var k = 0; k < 2; k++) {
				for (var i = 0; i < ids.length; i++) {
					if (statusOf(ids[i], m) === kinds[k]) return { st: kinds[k], text: kinds[k].toUpperCase() + ': ' + String(labels[ids[i]] || ids[i]).toUpperCase() };
				}
			}
			if (m.anomaly) return { st: 'risk', text: 'ANOMALY: ' + String(m.anomaly).toUpperCase() };
			return null;
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel() || {};
			m.stages = m.stages || {};
			var log = m.log || [];
			var labels = {};
			(((window.ReviewArenaFacts || {}).STAGES) || []).forEach(function (s) { labels[s.id] = s.label; });
			var ids = Object.keys(m.stages);
			var confirmed = ids.filter(function (id) { return statusOf(id, m) === 'done'; }).length;
			var rows = BUCKETS.map(function (b) { return { st: aggregate(b.ids, m), p: progress(b.ids, m) }; });
			var active = activeIndex(rows);
			var al = alertOf(m, labels);
			var failing = !!al && al.st === 'fail';
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var ended = m.run === 'ready' || m.run === 'failed';
			var started = (log.length && dateOfClock(log[0].time)) || new Date();
			var last = log.length ? log[log.length - 1] : null;
			var logKey = log.length + '|' + (last ? logText(last) : '');
			var logChanged = P.logKey !== null && P.logKey !== logKey;
			P.logKey = logKey;
			P.frozen = stopped;

			/* is-on = loops allowed (running, not stopped / ended); freeze = one-shots and loops off */
			root.className = 'rs-root' + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '') + (!stopped && !ended ? ' is-on' : '') + (document.hidden ? ' is-paused' : '');
			set(F.session, log.length ? 'SESSION ' + stampOf(started) : 'SESSION —');
			if (logChanged) tick(F.session, 'tk');

			rows.forEach(function (r, i) {
				set(F['stat' + i], STATE_WORD[r.st], r.st);
				F['stat' + i].classList.toggle('is-tight', i === 5 && r.st === 'wip');
				applySt(F['bar' + i], r.st);
				var w = (r.p.total ? Math.round((r.p.done / r.p.total) * 100) : 0) + '%';
				if (F['bar' + i].fill.style.width !== w) {
					F['bar' + i].fill.style.width = w;
					tick(F['bar' + i], 'settle');
				}
				applySt(F['card' + i], r.st);
				F['card' + i].classList.toggle('is-active', i === active);
			});
			set(F.upd, 'LAST UPDATED ' + (last ? utcClock(new Date()) : '—'), '', 'quiet');
			if (logChanged) tick(F.upd, 'tk');

			set(F.target, m.host ? 'TARGET: ' + String(m.host).toUpperCase() : 'TARGET: —');
			var alKey = al ? al.st + ':' + al.text : null;
			F.alert.hidden = !al;
			if (al) {
				F.alert.firstChild.textContent = al.text;
				applySt(F.alert, al.st, {});
				if (P.alertKey !== alKey && !P.rm && !stopped && !document.hidden) replay(F.alert, 'enter'); /* also on first paint: a real fail/risk always announces itself */
			} else applySt(F.alert, '', {});
			P.alertKey = alKey;
			var host = m.host || '—';
			F.host.style.fontSize = Math.min(62, 425 / (Math.max(host.length, 1) * 0.56)) / 12.8 + 'cqw';
			set(F.host, host, '', 'fresh');
			set(F.aid, log.length ? 'ANALYSIS ID: QA-LIVE-' + stampOf(started) : 'ANALYSIS ID: —');
			set(F.count, 'Confirmed ' + confirmed + ' of ' + ids.length, failing ? 'fail' : 'done', 'bump');
			set(F.started, log.length ? utcClock(started) : '—');
			set(F.duration, m.now != null && log.length ? clock(m.now) : '—', '', 'quiet');
			var word = stopped ? 'STOPPED' : m.run === 'failed' ? 'ENDED EARLY' : m.run === 'ready' ? 'COMPLETE' : m.run === 'running' ? 'IN PROGRESS' : 'STANDBY';
			set(F.status, word, failing ? 'fail' : m.run === 'ready' ? 'done' : 'wip');
			set(F.stage, active >= 0 ? active + 1 + ' / ' + BUCKETS.length : '—', '', 'bump');
			STEP_X.forEach(function (x, i) {
				set(F['step' + i], i + 1, rows[i].st);
				F['step' + i].classList.toggle('is-current', i === active);
								F['step' + i].classList.toggle('is-sel', BUCKETS[i].id === P.selected);
				set(F['lbl' + i], BUCKETS[i].label, i === active ? 'wip' : '');
				if (P.stepHits[i]) P.stepHits[i].classList.toggle('is-on', BUCKETS[i].id === P.selected);
			});
			P.links.forEach(function (path, i) {
				var st = rows[i + 1].st;
				applySt(path, st === 'idle' || st === 'skip' ? '' : st, LINK_SHOT);
			});

			THREAT_ROWS.forEach(function (r, i) {
				var st = onBoard(r[0], m) ? statusOf(r[0], m) : 'skip';
				set(F['thr' + i], onBoard(r[0], m) ? THREAT_WORD[st] : 'Not on this board', st, 'fresh');
			});
			var geo = extractGeo(log);
			GEO_ROWS.forEach(function (r) { set(F['geo_' + r[0]], geo[r[0]] || '—', '', 'fresh'); });
			var score = extractScore(m);
			var scoreSt = statusOf('score', m);
			applySt(F.disc, onBoard('score', m) ? scoreSt : '', { done: 'settle', fail: 'shake', risk: 'warn' });
			F.of.textContent = score == null && scoreSt === 'wip' ? 'SCORING' : '/100';
			showScore(score);
			SCORE_ROWS.forEach(function (r, i) {
				var p = progress(r[2], m);
				var el = F['sc' + i];
				var w = (p.total ? Math.round((p.done / p.total) * 100) : 0) + '%';
				var v = p.total ? p.done + '/' + p.total : '—';
				applySt(el, aggregate(r[2], m), { done: 'settle', fail: 'shake' });
				if (el.fill.style.width !== w) el.fill.style.width = w;
				if (el.val.textContent !== v) {
					el.val.textContent = v;
					tick(el.val, 'bump');
					tick(el, 'settle');
				}
				el.title = r[0] + ': ' + p.done + ' of ' + p.total + ' checks confirmed';
			});

			set(F.sys, failing ? 'ANOMALY DETECTED' : stopped ? 'RUN STOPPED' : m.run === 'running' ? 'PIPELINE RUNNING' : m.run === 'ready' ? 'PIPELINE COMPLETE' : 'STANDBY', failing ? 'fail' : al ? 'risk' : 'done');
			set(F.integ, ids.length && confirmed === ids.length ? 'VERIFIED' : failing ? 'REVIEW' : 'PENDING', failing ? 'fail' : 'done');
			var evv = last ? (last.time ? last.time + ' ' : '') + logText(last) : 'Awaiting signal';
			if (F.evText.textContent !== evv) {
				F.evText.textContent = evv;
				tick(F.event, 'tk');
				tick(F.event, 'fresh');
			}
			F.event.title = evv;
			var buck = P.selected ? BUCKETS.filter(function (b) { return b.id === P.selected; })[0] : null;
			ins.hidden = !buck;
			if (buck) {
				while (F.insRows.firstChild) F.insRows.removeChild(F.insRows.firstChild);
				buck.ids.forEach(function (sid) {
					if (!onBoard(sid, m)) return;
					var st = statusOf(sid, m);
					var row = h('div', 'rs-ins-row s-' + st);
					row.appendChild(h('b', null, labels[sid] || sid));
					row.appendChild(h('span', 'rs-ins-st', STATE_WORD[st]));
					var ln = lastLogForStage(sid, log);
					if (ln) row.appendChild(h('span', 'rs-ins-ln', ln));
					F.insRows.appendChild(row);
				});
			}
			P.ready = true;
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				liveEl.removeEventListener('click', onClick);
				liveEl.removeEventListener('keydown', onKey);
				if (P.raf) cancelAnimationFrame(P.raf);
				document.removeEventListener('visibilitychange', onVis);
				if (P.mq) {
					if (P.mq.removeEventListener) P.mq.removeEventListener('change', onMq);
					else if (P.mq.removeListener) P.mq.removeListener(onMq);
				}
				if (P.link && P.link.parentNode) P.link.parentNode.removeChild(P.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				live = null;
			},
			snapshot: function () {
				var m = getModel() || {};
				var s = {};
				Object.keys(m.stages || {}).forEach(function (id) { s[id] = statusOf(id, m); });
				return { statuses: s, selected: P.selected, count: F.count.firstChild.textContent, layout: 'situation-plate', plate: PLATE, frozen: root.classList.contains('freeze'), score: P.scoreTarget == null ? null : P.scoreTarget };
			}
		};
	}

	function resolve(getModel) {
		if (typeof getModel === 'function') return getModel;
		return function () { return getModel && getModel.model ? getModel.model() : {}; };
	}

	window.ReviewSituation = {
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(wrap, resolve(getModel), opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null));
			live.sync();
			return live;
		},
		sync: function () { if (live) live.sync(); },
		destroy: function () { if (live) live.destroy(); },
		snapshot: function () { return live ? live.snapshot() : null; }
	};
})();
