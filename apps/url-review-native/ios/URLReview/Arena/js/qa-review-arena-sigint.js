/* SIGINT Wall (A2, v4): the design JPG is the full-bleed plate; only live FACTS overlays sit on top.
   Patches cover the plate's fake text/numbers with colours sampled from the plate, then write real values from getModel()
   (stages, log, host, run). The plate's fake "certificate fail" callout is always covered and only redrawn from a real fail/risk stage.
   Entry: ReviewSigint.mount(wrap, getModel, opts) -> { sync(), destroy(), snapshot() }. Coordinates are 1280x720 plate px.
   Motion (#4892): every animation is driven by a FACTS change (stage status, log row, derived value) and nothing else.
   One-shot classes (tk/fresh/pop/enter/draw) are added on change and removed on animationend; the only looping motion is the
   dash flow + ripple on stages whose status is really "wip", paused while document.hidden, off for reduced-motion / freeze. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-sigint.css';
	var PLATE = 'assets/review-arena/v4-design/sigint.jpg?v=20261208l';
	var COLS = [
		{ id: 'acquire', label: 'ACQUIRE', ids: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'map', label: 'MAP', ids: ['robots', 'crawl', 'pages'] },
		{ id: 'render', label: 'RENDER', ids: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'threat', label: 'THREAT', ids: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'synth', label: 'SYNTH', ids: ['cases', 'score', 'sign', 'save'] }
	];
	/* stage -> [row, col] on the plate's 7x7 matrix (rows 01 SOURCES..07 OUTPUT, cols HTTPS..Save). */
	var STAGE_CELL = {
		fields: [1, 1], open: [1, 2], 'psi-ask': [1, 3],
		https: [2, 1], dns: [2, 2], robots: [2, 3], mail: [2, 4],
		crawl: [3, 3], pages: [3, 4], lighthouse: [3, 5],
		browser: [4, 4], axe: [4, 5], a11y: [4, 6], wordpress: [4, 7],
		security: [5, 1], malware: [5, 2], blocklist: [5, 3], lookalike: [5, 4], webrisk: [5, 5],
		cases: [6, 2], score: [6, 3], sign: [6, 4], save: [7, 7]
	};
	var NODE_X = [208.5, 335.5, 462.5, 590, 718, 844.5, 968];
	var NODE_Y = [153, 216, 279, 344, 406.5, 470.5, 535.5];
	var PLATE_NODES = { 1: 3, 2: 7, 3: 7, 4: 7, 5: 7, 6: 5 }; /* nodes the plate draws per row */
	var CURVE = '592,536 650,536 700,533 713,530.5 732,525.7 742,519 760.5,510.5 770,497 779.5,486.7 794,471.4 808,458 822,451 836,449.5';
	/* Link into each matrix node, derived from plate topology: nearest node to the left in the same row, else the nearest
	   node up-left in an earlier row (the plate's S-curves). A link only lights from its target's real status. */
	var LINK_FROM = {};
	Object.keys(STAGE_CELL).forEach(function (id) {
		var p = STAGE_CELL[id];
		for (var r = p[0]; r >= 1 && !LINK_FROM[id]; r--) {
			var best = null;
			Object.keys(STAGE_CELL).forEach(function (o) {
				var q = STAGE_CELL[o];
				if (q[0] !== r || (r === p[0] ? q[1] >= p[1] : q[1] > p[1])) return;
				if (!best || q[1] > STAGE_CELL[best][1]) best = o;
			});
			if (best) LINK_FROM[id] = best;
		}
	});
	/* animationend -> which one-shot class that animation belongs to */
	var ONCE = { 'sw-wash': 'tk', 'sw-type': 'fresh', 'sw-pop': 'pop', 'sw-enter': 'enter', 'sw-enter-txt': 'enter', 'sw-trace-in': 'enter', 'sw-draw': 'draw' };
	var STATUS_OK = { idle: 1, wip: 1, done: 1, fail: 1, risk: 1, skip: 1 };
	var MS_RE = /(\d+(?:\.\d+)?)\s*ms\b/gi;
	var live = null;

	function linkPath(a, b) {
		var x1 = NODE_X[a[1] - 1], y1 = NODE_Y[a[0] - 1], x2 = NODE_X[b[1] - 1], y2 = NODE_Y[b[0] - 1];
		if (x1 === x2 || y1 === y2) return 'M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2;
		var xm = (x1 + x2) / 2;
		return 'M' + x1 + ' ' + y1 + 'C' + xm + ' ' + y1 + ' ' + xm + ' ' + y2 + ' ' + x2 + ' ' + y2;
	}
	/* restart a one-shot CSS animation class */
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
	function svgEl(tag, attrs) {
		var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
		Object.keys(attrs).forEach(function (k) { el.setAttribute(k, attrs[k]); });
		return el;
	}
	function statusOf(id, m) {
		var raw = (m.stages && m.stages[id]) || 'idle';
		if (raw === 'active' || raw === 'running') raw = 'wip';
		else if (raw === 'pass') raw = 'done';
		return STATUS_OK[raw] ? raw : 'idle';
	}
	function dateOfClock(hms) {
		var p = String(hms || '').match(/(\d+):(\d+):(\d+)/);
		if (!p) return null;
		var d = new Date();
		d.setHours(+p[1], +p[2], +p[3], 0);
		if (d > new Date()) d.setDate(d.getDate() - 1);
		return d;
	}
	function utcDate(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
	function utcClock(d) { return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + 'Z'; }
	function uptime(ms) {
		var s = Math.max(0, Math.floor(ms / 1000));
		return Math.floor(s / 86400) + 'D ' + pad(Math.floor((s % 86400) / 3600)) + 'H ' + pad(Math.floor((s % 3600) / 60)) + 'M ' + pad(s % 60) + 'S';
	}
	function logText(r) { return String((r && (r.text || r.raw)) || ''); }
	function percentile(sorted, p) {
		if (!sorted.length) return null;
		return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))];
	}
	function collectMs(log) {
		var ms = [];
		(log || []).forEach(function (row) {
			var mt;
			MS_RE.lastIndex = 0;
			while ((mt = MS_RE.exec(logText(row))) !== null) ms.push(parseFloat(mt[1]));
		});
		return ms.sort(function (a, b) { return a - b; });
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
		var rgb = function (a) { return 'rgb(' + a.join(',') + ')'; };
		patches.forEach(function (p) {
			var t = avg(p.b[0], p.b[1], p.b[2], 2);
			var u = avg(p.b[0], p.b[1] + p.b[3] - 2, p.b[2], 2);
			var mid = rgb([(t[0] + u[0]) >> 1, (t[1] + u[1]) >> 1, (t[2] + u[2]) >> 1]);
			if (p.apply) { p.apply(mid); return; }
			p.el.style.background = 'linear-gradient(180deg,' + rgb(t) + ',' + rgb(u) + ')';
			p.el.style.setProperty('--p-avg', mid);
		});
	}

	function failCallout(m, id, labels) {
		var log = m.log || [];
		for (var i = log.length - 1; i >= 0; i--) {
			if (log[i].stage === id) {
				var raw = logText(log[i]).trim();
				return (raw.length > 34 ? raw.slice(0, 33) + '…' : raw).toUpperCase();
			}
		}
		return String(labels[id] || id).toUpperCase() + ' SIGNAL FAIL';
	}

	function create(wrap, source, opts) {
		var api = typeof source === 'function' ? { model: source } : (source || {});
		var getModel = function () { return (api.model ? api.model() : {}) || {}; };
		var P = { destroyed: false, link: null, patches: [], nodes: {}, links: {}, timer: 0, alertKey: null, rm: false, mq: null, selected: '' };
		var F = {};

		if (!document.querySelector('link[data-ra-sigint]')) {
			P.link = h('link');
			P.link.rel = 'stylesheet';
			P.link.href = (opts && opts.css) || api.css || CSS_HREF;
			P.link.setAttribute('data-ra-sigint', '1');
			document.head.appendChild(P.link);
		}

		var root = h('section', 'sw-root');
		root.setAttribute('aria-label', 'SIGINT operations wall');
		var plate = h('img', 'sw-plate');
		plate.src = PLATE;
		plate.alt = '';
		plate.draggable = false;
		var liveEl = h('div', 'sw-live');
		liveEl.setAttribute('aria-live', 'polite');
		root.appendChild(plate);
		root.appendChild(liveEl);
		wrap.appendChild(root);

		/* motion gates: reduced-motion (live) and tab visibility */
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
			var el = e.target && e.target.classList && e.target.classList.contains('sw-t') ? e.target.parentNode : e.target;
			if (c && el && el.classList) el.classList.remove(c);
		});
		function tick(el, cls) {
			if (!P.rm && !document.hidden) replay(el, cls || 'tk');
		}

		/* put(): a box in plate px. o.patch=false -> transparent (draws over empty plate). */
		function put(name, b, o) {
			o = o || {};
			var el = h('div', 'sw-p' + (o.patch === false ? '' : ' is-patch') + (name ? ' sw-' + name : '') + (o.cls ? ' ' + o.cls : ''));
			el.style.left = b[0] / 12.8 + '%';
			el.style.top = b[1] / 7.2 + '%';
			el.style.width = b[2] / 12.8 + '%';
			el.style.height = b[3] / 7.2 + '%';
			el.style.fontSize = (o.fs || 12) / 12.8 + 'cqw';
			el.style.justifyContent = o.align === 'right' ? 'flex-end' : o.align === 'center' ? 'center' : 'flex-start';
			if (o.ls != null) el.style.letterSpacing = o.ls + 'em';
			if (o.round) el.style.borderRadius = '50%';
			if (o.text !== false) el.appendChild(h('span', 'sw-t'));
			liveEl.appendChild(el);
			if (o.patch !== false && !o.solid) P.patches.push({ el: el, b: b });
			if (name) F[name] = el;
			return el;
		}
		/* set(): rewrite a value; pulse (tk) when the text or status really changed after first paint.
		   mode 'quiet' = clock-like value, no pulse; 'fresh' = new log line, type-in + pulse. */
		function set(el, text, st, mode) {
			var v = text == null ? '' : String(text);
			var t = el.firstChild;
			var changed = t.textContent !== v;
			var stChanged = (el._st || '') !== (st || '');
			if (changed) t.textContent = v;
			el.title = v;
			if (stChanged) {
				if (el._st) el.classList.remove('s-' + el._st);
				if (st) el.classList.add('s-' + st);
				el._st = st || '';
			}
			if (el._init && mode !== 'quiet' && (changed || stChanged)) {
				tick(el, 'tk');
				if (mode === 'fresh' && changed) tick(el, 'fresh');
			}
			el._init = true;
		}

		/* header */
		put('wall', [578, 22, 170, 20], { fs: 13, ls: 0.02 });
		put('up', [554, 44, 130, 20], { fs: 13, ls: 0.02 });
		put('op', [839, 22, 308, 20], { fs: 13, ls: -0.01 });
		put('cls', [839, 44, 308, 20], { fs: 13, ls: -0.01 });

		/* telemetry feed / latency / throughput / errors / wall status */
		var FEED = ['sources', 'queries', 'responses', 'cert', 'risk', 'cases', 'saves'];
		FEED.forEach(function (k, i) {
			var y = 121.3 + i * 21.45;
			put('m_' + k, [1128, y - 8.5, 68, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-val' });
			put('d_' + k, [1205, y - 8.5, 50, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-delta' });
		});
		['p50', 'p95', 'p99'].forEach(function (k, i) { put('l_' + k, [1195, 303.3 + i * 20.8 - 8.5, 54, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-val' }); });
		['in', 'out'].forEach(function (k, i) { put('t_' + k, [1170, 395 + i * 20.8 - 8.5, 79, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-val' }); });
		['tls', 'dns', 'http'].forEach(function (k, i) { put('e_' + k, [1198, 465.5 + i * 20 - 8.5, 51, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-val' }); });
		put('w_sys', [1180, 544.5, 70, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-wv' });
		put('w_int', [1180, 561, 70, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-wv' });
		put('w_lab', [1198, 577.8, 52, 17], { align: 'right', fs: 12, ls: -0.03, cls: 'sw-wv' });

		/* footer: session + console */
		put('sid', [44, 628, 146, 18], { fs: 12, ls: 0.025, cls: 'sw-sess' });
		put('shost', [22, 650, 190, 18], { fs: 12, ls: 0.025, cls: 'sw-sess' });
		put('console', [262, 645, 650, 19], { fs: 11.5, ls: -0.01 });

		/* plate's fake "certificate fail" callout: covered every time, redrawn only from a real fail/risk stage */
		var svg = svgEl('svg', { class: 'sw-svg', viewBox: '0 0 1280 720', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
		var cover = svgEl('polyline', { points: CURVE, fill: 'none', 'stroke-width': '18', 'stroke-linejoin': 'round', 'stroke-linecap': 'butt', stroke: '#04090d' });
		var trace = svgEl('polyline', { points: CURVE, fill: 'none', 'stroke-width': '2', 'stroke-dasharray': '6 5', 'stroke-linejoin': 'round', class: 'sw-trace' });
		trace.setAttribute('visibility', 'hidden');
		svg.appendChild(cover);
		/* redraw the plate's dashed column guides where the covers cut them */
		[[718, 515, 556], [844.5, 424, 476], [968, 435, 471]].forEach(function (g) {
			svg.appendChild(svgEl('line', { x1: g[0], x2: g[0], y1: g[1], y2: g[2], stroke: 'rgba(90,180,200,0.4)', 'stroke-width': '1', 'stroke-dasharray': '4 3' }));
		});
		svg.appendChild(trace);
		var linksG = svgEl('g', { class: 'sw-links' });
		svg.appendChild(linksG);
		P.patches.push({ el: cover, b: [640, 548, 90, 12], apply: function (c) { cover.setAttribute('stroke', c); } });
		put('xcover', [806, 424, 66, 52], { text: false, solid: true });
		put('tcover', [872, 435, 130, 36], { text: false, solid: true });
		liveEl.appendChild(svg);
		var xico = put('xico', [831, 437, 26, 26], { patch: false, align: 'center', round: true, fs: 15, cls: 'sw-xico' });
		var xtxt = put('xtxt', [876, 435, 126, 36], { patch: false, fs: 12, ls: 0.02, cls: 'sw-xtxt' });
		xico.firstChild.textContent = '✕';
		xico.hidden = true;
		xtxt.hidden = true;

		function paintPatches() { sampleBg(plate, P.patches); }
		if (plate.complete) paintPatches();
		else plate.addEventListener('load', paintPatches);

		function node(id) {
			var pos = STAGE_CELL[id];
			if (!pos) return null;
			if (!P.nodes[id]) {
				var el = h('i', 'sw-node');
				el.setAttribute('data-stage', id);
				el.setAttribute('role', 'button');
				el.tabIndex = 0;
				el.style.left = (NODE_X[pos[1] - 1] - 8) / 12.8 + '%';
				el.style.top = (NODE_Y[pos[0] - 1] - 8) / 7.2 + '%';
				el.style.width = 16 / 12.8 + '%';
				el.style.height = 16 / 7.2 + '%';
				liveEl.appendChild(el);
				P.nodes[id] = { el: el, plate: pos[1] <= (PLATE_NODES[pos[0]] || 0), st: '' };
				if (P.nodes[id].plate) el.classList.add('on-plate');
			}
			return P.nodes[id];
		}

		function lastLogForStage(stageId, log) {
			for (var i = log.length - 1; i >= 0; i--) {
				if (log[i].stage === stageId) return logText(log[i]);
			}
			return '';
		}
		function pickStage(id) {
			P.selected = P.selected === id ? '' : id;
			sync();
		}
		function onNodeClick(e) {
			var nd = e.target.closest && e.target.closest('.sw-node');
			if (!nd) return;
			var sid = nd.getAttribute('data-stage');
			if (sid) pickStage(sid);
		}
		function onNodeKey(e) {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			var nd = e.target.closest && e.target.closest('.sw-node');
			if (!nd) return;
			e.preventDefault();
			onNodeClick(e);
		}
		liveEl.addEventListener('click', onNodeClick);
		liveEl.addEventListener('keydown', onNodeKey);

		function link(id) {
			var from = LINK_FROM[id];
			if (!from) return null;
			if (!P.links[id]) {
				var el = svgEl('path', { d: linkPath(STAGE_CELL[from], STAGE_CELL[id]), class: 'sw-link s-idle' });
				linksG.appendChild(el);
				var len = 400;
				try { len = Math.max(len, Math.ceil(el.getTotalLength())); } catch (e) { /* keep fallback */ }
				el.style.setProperty('--len', len);
				P.links[id] = { el: el, st: '' };
			}
			return P.links[id];
		}

		function clocks() {
			var m = getModel();
			var log = m.log || [];
			var last = log.length ? log[log.length - 1] : null;
			var start = log.length ? dateOfClock(log[0].time) : null;
			var running = m.run === 'running' || m.run === 'stopping';
			var end = running ? new Date() : (last && dateOfClock(last.time)) || null;
			set(F.wall, end ? utcDate(end) + ' ' + utcClock(end) : '—', '', 'quiet');
			set(F.up, start && end ? uptime(end - start) : '—', '', 'quiet');
			return running;
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel();
			m.stages = m.stages || {};
			var log = m.log || [];
			var labels = {};
			(((api.stages || (window.ReviewArenaFacts || {}).STAGES) || [])).forEach(function (s) { labels[s.id] = s.label || s.id; });
			var ids = Object.keys(m.stages);
			var last = log.length ? log[log.length - 1] : null;
			var start = log.length ? dateOfClock(log[0].time) : null;
			var n = { confirmed: 0, active: 0, risk: 0, fail: 0, cert: 0, certN: 0, cases: 0, saves: 0, tls: 0, dns: 0, http: 0 };
			var failId = '';
			var riskId = '';
			ids.forEach(function (id) {
				var st = statusOf(id, m);
				var nd = node(id);
				if (nd && nd.st !== st) {
					var prevSt = nd.st;
					if (prevSt) nd.el.classList.remove('s-' + prevSt);
					nd.el.classList.add('s-' + st);
					nd.st = st;
					if (prevSt && st !== 'idle' && !P.rm && !document.hidden) replay(nd.el, 'pop');
					var lk = link(id);
					if (lk) {
						var prevL = lk.st;
						if (prevL) lk.el.classList.remove('s-' + prevL);
						lk.el.classList.add('s-' + st);
						lk.st = st;
						if (prevL && (st === 'done' || st === 'fail' || st === 'risk') && !P.rm && !document.hidden) replay(lk.el, 'draw');
					}
				}
				if (nd) {
					nd.el.title = (labels[id] || id) + ': ' + st;
					nd.el.classList.toggle('is-sel', id === P.selected);
					nd.el.setAttribute('aria-pressed', id === P.selected ? 'true' : 'false');
				}
				if (id === 'https' || id === 'dns') {
					n.certN++;
					if (st === 'done') n.cert++;
				}
				if (st === 'done') n.confirmed++;
				if (st !== 'idle' && st !== 'skip') n.active++;
				if (st === 'risk') { n.risk++; riskId = riskId || id; }
				if (st === 'fail') {
					n.fail++;
					failId = failId || id;
					if (id === 'https' || id === 'security') n.tls++;
					else if (id === 'dns') n.dns++;
					else if (id === 'browser' || id === 'open') n.http++;
				}
				if (id === 'cases' && (st === 'wip' || st === 'risk')) n.cases++;
				if (id === 'save' && st === 'done') n.saves++;
			});
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var has = log.length > 0;
			var num = function (v) { return has || ids.length ? String(v) : '—'; };
			root.className = 'sw-root' + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '') + (document.hidden ? ' is-paused' : '');

			var running = clocks();
			set(F.op, 'HOST: ' + (m.host || '—') + ' / RUN: ' + String(m.run || 'idle').toUpperCase());
			set(F.cls, 'CONFIRMED ' + n.confirmed + ' OF ' + ids.length + ' // FAIL ' + n.fail + ' // RISK ' + n.risk, n.fail ? 'fail' : '');

			var vals = { sources: n.active, queries: log.length, responses: n.confirmed, cert: n.cert, risk: n.risk, cases: n.cases, saves: n.saves };
			var deltas = { sources: 'of ' + ids.length, responses: 'of ' + ids.length, cert: n.certN ? 'of ' + n.certN : '' };
			FEED.forEach(function (k) {
				set(F['m_' + k], num(vals[k]), k === 'risk' && n.risk ? 'risk' : '');
				set(F['d_' + k], deltas[k] || '');
			});
			var ms = collectMs(log);
			[['p50', 50], ['p95', 95], ['p99', 99]].forEach(function (p) {
				var v = percentile(ms, p[1]);
				set(F['l_' + p[0]], v != null ? Math.round(v) + 'ms' : '—');
			});
			set(F.t_in, has ? log.length + ' evt' : '—');
			set(F.t_out, has ? n.confirmed + ' ok' : '—');
			set(F.e_tls, num(n.tls), n.tls ? 'fail' : '');
			set(F.e_dns, num(n.dns), n.dns ? 'fail' : '');
			set(F.e_http, num(n.http), n.http ? 'fail' : '');
			set(F.w_sys, stopped ? 'STOPPED' : n.fail ? 'ANOMALY' : m.run === 'running' ? 'NOMINAL' : m.run === 'ready' ? 'COMPLETE' : 'STANDBY', n.fail ? 'fail' : stopped ? 'risk' : '');
			set(F.w_int, ids.length && n.confirmed === ids.length ? 'VERIFIED' : n.fail ? 'DEGRADED' : 'PENDING', n.fail ? 'fail' : '');
			set(F.w_lab, 'ONLINE');

			set(F.sid, start ? 'QA-' + pad(start.getUTCMonth() + 1) + pad(start.getUTCDate()) + '-' + pad(start.getUTCHours()) + pad(start.getUTCMinutes()) + '-ARENA' : '—');
			set(F.shost, 'HOST ' + (m.host || '—'));
			var lvl = last ? (last.status === 'fail' ? 'ERR' : last.status === 'risk' ? 'WARN' : 'INFO') : '';
			set(F.console, last ? (last.time ? last.time + ' ' : '') + '[' + lvl + '] ' + logText(last) : 'Awaiting signal', last && last.status === 'fail' ? 'fail' : '', 'fresh');

			var sel = P.selected;
			if (sel && m.stages[sel] != null) {
				var sst = statusOf(sel, m);
				var line = lastLogForStage(sel, log);
				xico.hidden = xtxt.hidden = false;
				trace.setAttribute('visibility', sst === 'fail' || sst === 'risk' ? 'visible' : 'hidden');
				[xico, xtxt, trace].forEach(function (el) {
					el.classList.remove('s-fail', 's-risk', 's-done', 's-wip', 's-idle', 's-skip');
					el.classList.add('s-' + (sst === 'skip' ? 'idle' : sst));
				});
				xico.classList.add('is-inspect');
				xtxt.classList.add('is-inspect');
				var ctext = String(labels[sel] || sel).toUpperCase() + ' · ' + sst.toUpperCase() + (line ? ': ' + line : '');
				xtxt.firstChild.textContent = ctext;
				xtxt.title = ctext;
				P.alertKey = 'sel:' + sel;
			} else {
				xico.classList.remove('is-inspect');
				xtxt.classList.remove('is-inspect');
				var alertId = failId || riskId;
				var kind = failId ? 'fail' : 'risk';
				xico.hidden = xtxt.hidden = !alertId;
				trace.setAttribute('visibility', alertId ? 'visible' : 'hidden');
				var key = alertId ? kind + ':' + alertId : '';
				if (alertId) {
					[xico, xtxt, trace].forEach(function (el) {
						el.classList.remove('s-fail', 's-risk');
						el.classList.add('s-' + kind);
					});
					var ctext = (kind === 'risk' ? 'RISK: ' : '') + failCallout(m, alertId, labels);
					var ctChanged = xtxt.firstChild.textContent !== ctext;
					xtxt.firstChild.textContent = ctext;
					xtxt.title = ctext;
					/* animate in only when a real fail/risk appears or changes stage; a text-only change just pulses */
					if (key !== P.alertKey && !P.rm && !document.hidden) { replay(xico, 'enter'); replay(xtxt, 'enter'); replay(trace, 'enter'); }
					else if (ctChanged && P.alertKey === key) tick(xtxt, 'tk');
				}
				P.alertKey = key;
			}
			/* live: while a run is going, re-read FACTS every second (rails, latency, errors, console) even without a host sync */
			if (running && !P.timer) P.timer = setInterval(function () { if (!document.hidden) sync(); }, 1000);
			else if (!running && P.timer) { clearInterval(P.timer); P.timer = 0; }
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				liveEl.removeEventListener('click', onNodeClick);
				liveEl.removeEventListener('keydown', onNodeKey);
				if (P.timer) clearInterval(P.timer);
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
				var m = getModel();
				var s = {};
				Object.keys(m.stages || {}).forEach(function (id) { s[id] = statusOf(id, m); });
				var confirmed = Object.keys(s).filter(function (id) { return s[id] === 'done'; }).length;
				return {
					statuses: s,
					open: P.selected,
					count: 'Confirmed ' + confirmed + ' of ' + Object.keys(s).length,
					confirmed: confirmed,
					total: Object.keys(s).length,
					soft: false,
					frozen: root.classList.contains('freeze'),
					layout: 'sigint-plate',
					plate: PLATE
				};
			}
		};
	}

	window.ReviewSigint = {
		cols: COLS.map(function (c) { return { id: c.id, label: c.label, ids: c.ids.slice() }; }),
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			var options = opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null);
			live = create(wrap, getModel, options);
			live.sync();
			return live;
		},
		sync: function () { if (live) live.sync(); },
		destroy: function () { if (live) live.destroy(); },
		snapshot: function () { return live ? live.snapshot() : null; }
	};
})();
