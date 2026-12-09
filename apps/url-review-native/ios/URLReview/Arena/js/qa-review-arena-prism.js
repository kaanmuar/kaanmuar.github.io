/* B1 Prism Bench (v4 plate): design JPG as a full-bleed plate + live FACTS overlays only.
   Opaque patches cover the fake design text; every written value comes from model.stages / model.log / model.host / model.run.
   Entry: ReviewPrism.mount(wrap, getModel, opts) -> { sync(), destroy(), snapshot() }.
   Overlay coordinates are in design pixels of the 1024x576 view of assets/review-arena/v4-design/prism.jpg.

   MOTION MAP (all state-driven, restarts only on a real change between syncs; none on first paint):
   - 7 prism facets (hit regions over the glass): idle=frost, wip=glow+sheen+melt, done=clear (frost lifts, sheen once),
     fail=tilt jolts, risk=breathe. skip (not on board) = frost, still.
   - floor connectors + light beams (SVG, 8 links: entry, 6 prism->prism, exit) and the result connector
     (selected prism -> inspecting panel): idle=dotted drift, wip=travelling packet, done=draw-on then slow glimmer,
     risk=caution dashes, fail=flicker + blocked packet. Nodes ring on wip/risk/fail.
   - labels, rail gem / lamp / row, inspecting pill / banner / values, header dot + pill, host, bench status, confirmed count,
     bench-controls pause icon + label, lighting slider (frosted -> clear = confirmed/total), dispersion toggle:
     pulse on status change and rewrite (letter-spacing settle) when the FACT text changes.
   - fail banner animates in only when the inspected prism has a real failed stage.
   prefers-reduced-motion: no animation or transition (CSS) and no restarts (JS); colours/states still show. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-prism.css';
	var PLATE = 'assets/review-arena/v4-design/prism.jpg?v=20261208k';
	var DW = 1024;
	var DH = 576;
	var NS = 'http://www.w3.org/2000/svg';
	var BEAMS = [
		{ id: 'intake', label: 'URL Intake', stages: ['fields', 'psi-ask'] },
		{ id: 'dns', label: 'DNS Check', stages: ['dns'] },
		{ id: 'connection', label: 'Connection', stages: ['open'] },
		{ id: 'tls', label: 'TLS Handshake', stages: ['https'] },
		{ id: 'response', label: 'Response', stages: ['browser'] },
		{
			id: 'content',
			label: 'Content Validation',
			stages: ['robots', 'crawl', 'pages', 'axe', 'a11y', 'security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail', 'lighthouse']
		},
		{ id: 'visual', label: 'Visual Review', stages: ['cases', 'score', 'sign', 'save'] }
	];
	// Design-pixel geometry per prism: rail name y, label box [x0,x1], prism body [x,y,w,h].
	var GEO = [
		{ ny: 123, lb: [203, 281], body: [181, 202, 100, 130] },
		{ ny: 169, lb: [302, 382], body: [288, 203, 93, 130] },
		{ ny: 215, lb: [398, 477], body: [386, 204, 91, 128] },
		{ ny: 261, lb: [483, 571], body: [480, 207, 92, 127] },
		{ ny: 307, lb: [578, 653], body: [574, 214, 94, 117] },
		{ ny: 353, lb: [669, 755], body: [664, 214, 90, 120] },
		{ ny: 399, lb: [764, 841], body: [756, 226, 84, 106] }
	];
	// connector geometry (design px): prism centres, floor connector, beam through the glass, result lane to the panel
	var CX = GEO.map(function (g) { return g.body[0] + g.body[2] / 2; });
	var XS = [174].concat(CX, [848]);
	var FLOOR_Y = 341;
	var BEAM_Y = 268;
	var RES_Y = 146;
	var RES_X = 851;
	var COL = { done: '#4cd964', risk: '#f2b92b', fail: '#ff5a52', wip: '#5ec8ff', idle: '#8c9196', skip: '#6d737a' };
	var TINT = { done: '#4de08c', risk: '#ffb92e', fail: '#ff4a42', wip: '#4cc4ff', idle: '#aab4bd', skip: '#8b95a0' };
	var TINT_A = { done: 0.55, risk: 0.6, fail: 0.62, wip: 0.55, idle: 0.8, skip: 0.8 };
	var WORD = { idle: 'Waiting', wip: 'Checking', done: 'Confirmed', risk: 'Needs a look', fail: 'Failed', skip: 'Not on board' };
	var GLYPH = { done: '✓', risk: '!', fail: '✕', wip: '…', idle: '—', skip: '—' };
	var KICK = { done: 'ok', fail: 'shock', risk: 'warn', wip: 'wake', idle: 'wake', skip: 'wake' };
	var PRIORITY = { fail: 6, risk: 5, wip: 4, done: 3, idle: 2, skip: 1 };
	var SOFT_RE = /^Soft preview/;
	var live = null;

	function pc(x, y, w, h) {
		return 'left:' + (x / DW * 100).toFixed(3) + '%;top:' + (y / DH * 100).toFixed(3) + '%;width:' +
			(w / DW * 100).toFixed(3) + '%;height:' + (h / DH * 100).toFixed(3) + '%;';
	}

	function patch(layer, cls, r, bg, font, extra) {
		var d = document.createElement('div');
		d.className = 'pb-p ' + cls;
		d.style.cssText = pc(r[0], r[1], r[2], r[3]) + (bg ? 'background:' + bg + ';' : '') + 'font-size:calc(var(--u,1px)*' + font + ');' + (extra || '');
		layer.appendChild(d);
		return d;
	}

	function kid(parent, tag, cls) {
		var e = document.createElement(tag);
		if (cls) e.className = cls;
		parent.appendChild(e);
		return e;
	}

	function sv(parent, tag, attrs) {
		var e = document.createElementNS(NS, tag);
		Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
		parent.appendChild(e);
		return e;
	}

	function hostOf(m) {
		return String(m.host || '').replace(/^https?:\/\//, '').split('/')[0] || '—';
	}

	function lineText(r) {
		return String((r && (r.text || r.raw)) || '').replace(/\s+/g, ' ').trim();
	}

	function reduced() {
		return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	}

	function create(wrap, source, opts) {
		var api = typeof source === 'function' ? { model: source } : source || {};
		var model = function () { return (api.model ? api.model() : {}) || {}; };
		var S = { destroyed: false, soft: false, selected: '', link: null, ro: null, last: null, primed: false, sel: '', failKey: '', selSt: '', selLine: '' };

		if (!document.querySelector('link[data-ra-prism]')) {
			S.link = document.createElement('link');
			S.link.rel = 'stylesheet';
			S.link.href = (opts && opts.css) || api.css || CSS_HREF;
			S.link.setAttribute('data-ra-prism', '1');
			document.head.appendChild(S.link);
		}

		var root = document.createElement('section');
		root.className = 'pb-root';
		root.setAttribute('aria-label', 'Prism Bench live review');
		var stage = document.createElement('div');
		stage.className = 'pb-stage';
		var plate = document.createElement('img');
		plate.className = 'pb-plate';
		plate.alt = '';
		plate.draggable = false;
		plate.src = (opts && opts.plate) || api.plate || PLATE;
		var layer = document.createElement('div');
		layer.className = 'pb-layer';
		var sr = document.createElement('p');
		sr.className = 'pb-sr';
		sr.setAttribute('role', 'status');
		stage.appendChild(plate);
		stage.appendChild(layer);
		root.appendChild(stage);
		root.appendChild(sr);

		// restart a one-shot motion on el (data-k=<kind>); removed again on animationend so state loops resume
		function kick(el, kind) {
			if (!S.primed || reduced()) return;
			el.removeAttribute('data-k');
			el.getBoundingClientRect();
			el.setAttribute('data-k', kind);
		}

		// FACT text: rewrite + pulse only when the written value really changed
		function setText(el, text) {
			if (el._t === text) return;
			var first = el._t === undefined;
			el._t = text;
			el.textContent = text;
			if (!first) kick(el, 'rw');
		}

		// status attribute: colour/loop by CSS, one-shot pulse when it changes
		function setSt(el, st, kind) {
			if (el._st === st) return false;
			var had = el._st !== undefined;
			el._st = st;
			el.setAttribute('data-st', st);
			if (had && kind !== false) kick(el, kind || KICK[st] || 'wake');
			return had;
		}

		var E = {};
		// 1. prism facet tints (translucent colour blend over each of the 7 prisms)
		E.tint = GEO.map(function (g) {
			return patch(layer, 'pb-tint', g.body, '', 1);
		});
		// the design shows prism 4 as a red (failed) glass; lift its dark body whenever TLS is not actually failing
		E.lift = patch(layer, 'pb-lift', GEO[3].body, 'rgba(196,210,224,.34)', 1);
		// 1b. facet hit-regions over the glass: frost -> clear / glow / tilt / breathe
		E.facet = GEO.map(function (g, i) {
			var d = patch(layer, 'pb-facet pb-hit', g.body, '', 1);
			d.setAttribute('data-i', String(i));
			d.setAttribute('role', 'button');
			d.setAttribute('tabindex', '0');
			d.setAttribute('aria-label', BEAMS[i].label);
			return d;
		});
		// 1c. connectors, beams, result lane (SVG strokes)
		var svg = sv(layer, 'svg', { 'class': 'pb-sv', viewBox: '0 0 ' + DW + ' ' + DH, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
		function lane(parent, d, cls, k) {
			var g = sv(parent, 'g', { 'class': 'pb-ln ' + cls });
			g.style.setProperty('--k', String(k || 0));
			sv(g, 'path', { 'class': 'pb-lb', d: d, pathLength: '100' });
			sv(g, 'path', { 'class': 'pb-lp', d: d, pathLength: '100' });
			return g;
		}
		var gBeam = sv(svg, 'g', { 'class': 'pb-bm' });
		var gFloor = sv(svg, 'g', { 'class': 'pb-fl' });
		E.beam = [];
		E.floor = [];
		for (var li = 0; li < XS.length - 1; li++) {
			E.beam.push(lane(gBeam, 'M' + XS[li] + ' ' + BEAM_Y + 'H' + XS[li + 1], 'pb-ln-beam', li));
			E.floor.push(lane(gFloor, 'M' + XS[li] + ' ' + FLOOR_Y + 'H' + XS[li + 1], 'pb-ln-floor', li));
		}
		E.node = CX.map(function (x) {
			var g = sv(gFloor, 'g', { 'class': 'pb-nd' });
			sv(g, 'circle', { 'class': 'pb-nr', cx: x, cy: FLOOR_Y, r: 4 });
			sv(g, 'circle', { 'class': 'pb-nc', cx: x, cy: FLOOR_Y, r: 2.6 });
			return g;
		});
		E.res = lane(svg, 'M' + CX[0] + ' 166V' + RES_Y + 'H' + RES_X, 'pb-ln-res', 0);
		E.resEnd = sv(svg, 'g', { 'class': 'pb-nd pb-nd-res' });
		sv(E.resEnd, 'circle', { 'class': 'pb-nr', cx: RES_X, cy: RES_Y, r: 4.6 });
		sv(E.resEnd, 'circle', { 'class': 'pb-nc', cx: RES_X, cy: RES_Y, r: 2.8 });
		// 2. prism label boxes: index · name + confirmed fraction
		E.lbl = GEO.map(function (g, i) {
			var d = patch(layer, 'pb-lbl', [g.lb[0], 167, g.lb[1] - g.lb[0], 35], '#0d1114', 7.8);
			d.appendChild(document.createElement('b'));
			d.appendChild(document.createElement('i'));
			d.firstChild.textContent = (i + 1) + ' · ' + BEAMS[i].label;
			return d;
		});
		// 3. header dot + pill + host
		E.liveDot = patch(layer, 'pb-ldot', [414, 24, 14, 14], '#0e1214', 1);
		E.liveDot.appendChild(document.createElement('s'));
		E.live = patch(layer, 'pb-t pb-left', [431, 22, 158, 18], '#080c0f', 9);
		E.host = patch(layer, 'pb-t pb-left', [740, 24, 76, 16], '#080c0f', 9.4);
		// 4. QA stages rail: icon gem, URL-line (confirmed fraction), status lamp
		E.rail = GEO.map(function (g, i) {
			var r = {};
			r.gem = patch(layer, 'pb-gemwrap', [14, g.ny - 7, 30, 28], i === 0 ? '#181b20' : '#090d11', 1);
			r.gem.appendChild(document.createElement('s'));
			r.sub = patch(layer, 'pb-t pb-left pb-sub', [49, g.ny + 6, 72, 15], i === 0 ? '#191c21' : '#090d11', 8.2);
			r.dot = patch(layer, 'pb-dotwrap', [141, g.ny - 1, 18, 16], i === 0 ? '#191c21' : '#090d11', 1);
			r.dot.appendChild(document.createElement('s'));
			r.hit = patch(layer, 'pb-hit pb-rail', [8, g.ny - 16, 154, 42], '', 1);
			r.hit.setAttribute('data-i', String(i));
			r.hit.setAttribute('role', 'button');
			r.hit.setAttribute('tabindex', '0');
			r.hit.setAttribute('aria-label', BEAMS[i].label);
			return r;
		});
		E.bench = {
			run: patch(layer, 'pb-t pb-left pb-run', [116, 459, 44, 15], '#090e12', 8.6),
			conf: patch(layer, 'pb-t pb-row', [18, 482, 142, 15], '#090e12', 8.6),
			time: patch(layer, 'pb-t pb-right', [88, 516, 72, 15], '#090e12', 8.4)
		};
		E.bench.conf.appendChild(document.createElement('b'));
		E.bench.conf.appendChild(document.createElement('i'));
		// 4b. bench controls: pause icon + label, lighting slider (frosted -> clear), dispersion toggle
		E.pico = patch(layer, 'pb-pico', [210, 486, 30, 24], '#13171a', 1);
		E.pico.appendChild(document.createElement('s'));
		E.plbl = patch(layer, 'pb-t pb-plbl', [192, 510, 66, 16], '#13171a', 8.4);
		E.lite = patch(layer, 'pb-lite', [428, 480, 212, 18], '#0f1418', 8.4);
		E.liteA = kid(E.lite, 'b', 'pb-lt-a');
		E.liteTrack = kid(E.lite, 'span', 'pb-lt-track');
		kid(E.liteTrack, 'span', 'pb-lt-fill');
		kid(E.liteTrack, 'span', 'pb-lt-knob');
		E.liteB = kid(E.lite, 'b', 'pb-lt-b');
		E.liteA.textContent = 'Frosted';
		E.liteB.textContent = 'Clear';
		E.disp = patch(layer, 'pb-t pb-left pb-disp', [429, 512, 112, 16], '#0f1418', 8.4);
		E.tog = patch(layer, 'pb-tog', [598, 511, 40, 18], '#0f1418', 1);
		kid(E.tog, 'span', 'pb-tg-track');
		kid(E.tog, 'span', 'pb-tg-knob');
		// 5. prism label hit areas
		E.hit = GEO.map(function (g, i) {
			var d = patch(layer, 'pb-hit', [g.lb[0] - 4, 167, g.lb[1] - g.lb[0] + 8, 35], '', 1);
			d.setAttribute('data-i', String(i));
			return d;
		});
		// 6. inspecting panel
		E.pill = patch(layer, 'pb-ipill', [866, 91, 113, 23], '#080c0f', 9.4);
		E.ihost = patch(layer, 'pb-ihost', [866, 126, 126, 22], '#080d11', 15);
		E.alert = patch(layer, 'pb-alert', [866, 156, 130, 18], '#080d11', 9.4);
		E.dl = [208, 234, 259, 285, 310].map(function (y) {
			return patch(layer, 'pb-dd', y < 220 ? [916, y - 8, 90, 16] : [928, y - 8, 78, 16], '#080d10', 8.8);
		});
		E.affHead = patch(layer, 'pb-row pb-aff', [864, 361, 148, 15], '#080d11', 8);
		E.affHead.appendChild(document.createElement('b'));
		E.affHead.appendChild(document.createElement('i'));
		E.affUrl = patch(layer, 'pb-t pb-left pb-aff-url', [865, 386, 126, 17], '#080d11', 8.8);
		E.affMark = patch(layer, 'pb-mark', [992, 386, 17, 17], '#080d11', 11);
		E.view = patch(layer, 'pb-view', [880, 519, 102, 17], '#0c1014', 9.2);
		E.scan = patch(layer, 'pb-scan', [853, 70, 171, 480], '', 1);
		wrap.appendChild(root);

		function fit() {
			var W = root.clientWidth;
			var H = root.clientHeight;
			if (!W || !H) return;
			var k = Math.max(W / DW, H / DH);
			stage.style.width = DW * k + 'px';
			stage.style.height = DH * k + 'px';
			stage.style.setProperty('--u', k + 'px');
		}

		function statusOf(id, m) {
			var raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'active' || raw === 'running') raw = 'wip';
			else if (raw === 'pass') raw = 'done';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			return PRIORITY[raw] ? raw : 'idle';
		}

		function beamInfo(b, m) {
			var keys = Object.keys(m.stages || {});
			var ids = b.stages.filter(function (id) { return keys.indexOf(id) >= 0; });
			var best = ids.length ? 'idle' : 'skip';
			var done = 0;
			var idle = 0;
			var flagged = 0;
			ids.forEach(function (id) {
				var s = statusOf(id, m);
				if (s === 'done') done++;
				if (s === 'idle') idle++;
				if (s === 'fail' || s === 'risk') flagged++;
				if (PRIORITY[s] > PRIORITY[best]) best = s;
			});
			if (best === 'done' && idle) best = 'wip';
			return { ids: ids, status: best, done: done, total: ids.length, flagged: flagged };
		}

		function pickStage(info, m) {
			var pick = info.ids[0] || '';
			var p = -1;
			info.ids.forEach(function (id) {
				var s = statusOf(id, m);
				if (PRIORITY[s] > p) { p = PRIORITY[s]; pick = id; }
			});
			return pick;
		}

		function lastLine(ids, m) {
			var log = m.log || [];
			for (var i = log.length - 1; i >= 0; i--) if (ids.indexOf(log[i].stage) >= 0) return log[i];
			return null;
		}

		function logClock(m) {
			var log = m.log || [];
			var t = log.length ? log[log.length - 1].time : '';
			return t ? String(t).replace(/^\[|\]$/g, '') : '';
		}

		function field(line, st) {
			var reason = st === 'idle' || st === 'skip' ? '—' : (line || '—').replace(/^[^:]*:\s*/, '').slice(0, 60) || '—';
			var port = /:443\b/.test(line) ? '443' : /:80\b/.test(line) ? '80' : '—';
			var proto = (line.match(/TLSv?1\.[0-3]/i) || ['—'])[0];
			return { reason: reason, port: port, proto: proto };
		}

		// connector state: link i joins prism i-1 -> prism i (0 = entry beam, 7 = exit beam); skip reads as idle
		function linkState(i, bs) {
			var norm = function (s) { return s === 'skip' ? 'idle' : s; };
			var up = i > 0 ? norm(bs[i - 1]) : null;
			var down = i < bs.length ? norm(bs[i]) : null;
			if (up === null) return down;
			if (down === null) return up === 'done' ? 'done' : up === 'risk' ? 'risk' : 'idle';
			if (down === 'fail') return 'fail';
			if (up === 'fail') return 'idle';
			if (up === 'wip' || down === 'wip') return 'wip';
			if (up === 'risk' || down === 'risk') return 'risk';
			if (up === 'done' && down === 'done') return 'done';
			return 'idle';
		}

		function sync() {
			if (S.destroyed) return;
			var m = model();
			var log = m.log || [];
			var keys = Object.keys(m.stages || {});
			S.soft = log.some(function (r) { return SOFT_RE.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			var infos = BEAMS.map(function (b) { return beamInfo(b, m); });
			var beamSt = infos.map(function (x) { return x.status; });
			var done = 0;
			keys.forEach(function (id) { if (statusOf(id, m) === 'done') done++; });
			var hasFail = beamSt.indexOf('fail') >= 0;
			var hasRisk = beamSt.indexOf('risk') >= 0;
			var hasWip = beamSt.indexOf('wip') >= 0;
			var ratio = keys.length ? done / keys.length : 0;
			var overall = hasFail ? 'fail' : hasRisk ? 'risk' : hasWip ? 'wip' : keys.length && done === keys.length ? 'done' : 'idle';

			// default inspected prism: worst status, else last logged stage's prism, else first
			var sel = S.selected;
			if (!sel) {
				var worst = -1;
				infos.forEach(function (inf, i) {
					if (PRIORITY[inf.status] > (worst < 0 ? 0 : PRIORITY[infos[worst].status]) && inf.status !== 'idle' && inf.status !== 'skip') worst = i;
				});
				if (worst < 0 && log.length) {
					for (var li2 = log.length - 1; li2 >= 0 && worst < 0; li2--) {
						for (var bi = 0; bi < BEAMS.length; bi++) if (BEAMS[bi].stages.indexOf(log[li2].stage) >= 0) { worst = bi; break; }
					}
				}
				sel = BEAMS[worst < 0 ? 0 : worst].id;
			}
			var si = 0;
			BEAMS.forEach(function (b, i) { if (b.id === sel) si = i; });

			var linkSts = [];
			infos.forEach(function (inf, i) {
				var st = inf.status;
				var tint = E.tint[i];
				tint.style.background = TINT[st];
				tint.style.opacity = String(TINT_A[st]);
				if (i === 3) E.lift.classList.toggle('pb-off', st === 'fail');
				// facet: frost -> clear / glow / tilt / breathe
				setSt(E.facet[i], st);
				E.facet[i].classList.toggle('is-on', i === si);
				E.facet[i].setAttribute('aria-pressed', i === si ? 'true' : 'false');
				E.facet[i].setAttribute('aria-label', BEAMS[i].label + ' — ' + WORD[st]);
				var nd = E.node[i];
				setSt(nd, st === 'skip' ? 'idle' : st);
				var lb = E.lbl[i];
				setSt(lb, st);
				lb.style.setProperty('--c', COL[st]);
				lb.style.borderColor = st === 'idle' || st === 'skip' ? 'rgba(255,255,255,.14)' : COL[st];
				lb.style.background = st === 'fail' ? '#2a0d0d' : st === 'risk' ? '#2a2108' : '#0d1114';
				lb.firstChild.style.color = st === 'fail' ? '#ff6b62' : st === 'risk' ? '#f6c445' : '#e8edf0';
				setText(lb.lastChild, inf.total ? inf.done + '/' + inf.total + ' confirmed' : 'not on board');
				lb.classList.toggle('is-on', i === si);
				var r = E.rail[i];
				setText(r.sub, inf.total ? inf.done + ' of ' + inf.total + ' confirmed' : 'not on board');
				r.gem.firstChild.style.background = 'linear-gradient(135deg,' + TINT[st] + ',#2a3138)';
				r.dot.firstChild.style.background = COL[st];
				setSt(r.gem.firstChild, st);
				setSt(r.dot.firstChild, st);
				setSt(r.hit, st, false);
				r.hit.classList.toggle('is-on', i === si);
				r.hit.setAttribute('aria-pressed', i === si ? 'true' : 'false');
			});
			for (var k = 0; k < E.beam.length; k++) {
				var ls = linkState(k, beamSt);
				linkSts.push(ls);
				var kind = ls === 'done' ? 'draw' : KICK[ls];
				setSt(E.floor[k], ls, kind);
				setSt(E.beam[k], ls, false);
			}

			var inf = infos[si];
			var beam = BEAMS[si];
			var sid = pickStage(inf, m);
			var ln = lastLine(inf.ids, m);
			var line = lineText(ln);
			var st = inf.status;
			var failReal = st === 'fail';
			// result lane: selected prism -> inspecting panel
			var rcx = (GEO[si].lb[0] + GEO[si].lb[1]) / 2;
			if (S.sel !== sel) {
				var rd = 'M' + rcx + ' 166V' + RES_Y + 'H' + RES_X;
				E.res.firstChild.setAttribute('d', rd);
				E.res.lastChild.setAttribute('d', rd);
			}
			setSt(E.res, st === 'skip' ? 'idle' : st, st === 'done' ? 'draw' : KICK[st]);
			setSt(E.resEnd, st === 'skip' ? 'idle' : st);
			if (S.sel !== sel) kick(E.res, 'draw');

			setSt(E.pill, st);
			E.pill.style.setProperty('--c', COL[st]);
			E.pill.style.color = st === 'idle' || st === 'skip' ? '#cfd5da' : COL[st];
			E.pill.style.borderColor = st === 'idle' || st === 'skip' ? 'rgba(255,255,255,.18)' : COL[st];
			E.pill.style.background = st === 'fail' ? '#2b0502' : st === 'risk' ? '#2a2108' : '#0a0e11';
			setText(E.pill, (si + 1) + ' · ' + beam.label);
			setText(E.ihost, hostOf(m));
			E.alert.style.color = COL[st];
			E.alert.style.setProperty('--c', COL[st]);
			E.alert.classList.toggle('is-fail', failReal);
			setText(E.alert, GLYPH[st] + '  ' + beam.label + ' · ' + WORD[st]);
			// fail banner animates in only for a real failed stage, once per failed prism
			var failKey = failReal ? sel : '';
			if (failKey && failKey !== S.failKey) kick(E.alert, 'in');
			S.failKey = failKey;
			var f = field(line, st);
			setText(E.dl[0], f.reason);
			setText(E.dl[1], hostOf(m));
			setText(E.dl[2], f.port);
			setText(E.dl[3], f.proto);
			setText(E.dl[4], logClock(m) || '—');
			var flagged = 0;
			infos.forEach(function (x) { flagged += x.flagged; });
			setText(E.affHead.firstChild, 'AFFECTED STAGES');
			setText(E.affHead.lastChild, inf.flagged + ' of ' + inf.total);
			setText(E.affUrl, line ? line.slice(0, 48) : (sid ? sid : '—'));
			E.affMark.style.color = COL[st];
			setSt(E.affMark, st);
			setText(E.affMark, GLYPH[st]);
			setText(E.view, 'View ' + beam.label);
			// panel scan: sweeps when the inspected prism, its status, or its last line changes
			setSt(E.scan, st, false);
			if (S.primed && (S.sel !== sel || S.selSt !== st || S.selLine !== line)) kick(E.scan, 'scan');
			S.sel = sel;
			S.selSt = st;
			S.selLine = line;

			// top chrome: lamp + pill + host
			var runWord = m.run === 'running' ? 'Optical Bench Active' : m.run === 'ready' ? 'Report Ready' : stopped || m.run === 'failed' ? 'Bench Paused' : 'Bench Idle';
			var lamp = hasFail ? 'fail' : m.run === 'running' ? 'done' : m.run === 'ready' ? 'wip' : stopped || m.run === 'failed' ? 'risk' : 'idle';
			E.liveDot.firstChild.setAttribute('data-live', m.run === 'running' ? '1' : '0');
			setSt(E.liveDot.firstChild, lamp);
			setText(E.live, 'QA-lab · ' + runWord);
			setText(E.host, hostOf(m));
			// left-bottom chrome: bench status
			setText(E.bench.run, m.run === 'running' ? 'Live' : m.run === 'ready' ? 'Done' : stopped ? 'Paused' : 'Idle');
			E.bench.run.style.setProperty('--d', m.run === 'running' ? '#4cd964' : '#8c9196');
			setText(E.bench.conf.firstChild, 'Confirmed');
			setText(E.bench.conf.lastChild, done + ' of ' + keys.length);
			setText(E.bench.time, logClock(m) || '—');
			// bottom chrome: bench controls (state from m.run) + lighting (confirmed/total) + dispersion (beams live)
			var mode = m.run === 'running' ? 'pause' : 'play';
			if (E.pico.firstChild._mode !== mode) {
				var firstMode = E.pico.firstChild._mode === undefined;
				E.pico.firstChild._mode = mode;
				E.pico.firstChild.setAttribute('data-mode', mode);
				if (!firstMode) kick(E.pico, 'wake');
			}
			setSt(E.pico, m.run === 'running' ? 'wip' : stopped || m.run === 'failed' ? 'risk' : m.run === 'ready' ? 'done' : 'idle', false);
			setText(E.plbl, m.run === 'running' ? 'Pause Arena' : m.run === 'ready' ? 'Arena Done' : stopped || m.run === 'failed' ? 'Arena Paused' : 'Arena Idle');
			setSt(E.lite, overall);
			if (E.lite._r !== ratio) {
				var hadR = E.lite._r !== undefined;
				E.lite._r = ratio;
				E.lite.style.setProperty('--r', String(ratio));
				if (hadR) kick(E.liteTrack, ratio >= 1 ? 'ok' : 'wake');
			}
			E.lite.setAttribute('data-clear', keys.length && done === keys.length ? '1' : '0');
			var beamsOn = m.run === 'running';
			E.tog.setAttribute('data-on', beamsOn ? '1' : '0');
			setSt(E.tog, beamsOn ? 'wip' : 'idle', false);
			setText(E.disp, 'Dispersion · ' + (beamsOn ? 'live' : m.run === 'ready' ? 'settled' : stopped ? 'held' : 'idle'));

			root.className = 'pb-root' + (S.soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '') + (hasFail ? ' has-fail' : '');
			sr.textContent = hostOf(m) + ' — Confirmed ' + done + ' of ' + keys.length + ' checks';
			var statuses = {};
			keys.forEach(function (id) { statuses[id] = statusOf(id, m); });
			S.last = {
				statuses: statuses,
				beams: beamSt,
				links: linkSts,
				confirmed: done,
				total: keys.length,
				soft: S.soft,
				frozen: stopped,
				failBanner: failReal,
				selected: sel
			};
			S.primed = true;
			fit();
		}

		function onClick(e) {
			var hit = e.target.closest && e.target.closest('.pb-hit');
			if (!hit) return;
			var id = BEAMS[Number(hit.getAttribute('data-i'))].id;
			S.selected = S.selected === id ? '' : id;
			sync();
		}

		function onKey(e) {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			var hit = e.target.closest && e.target.closest('.pb-hit');
			if (!hit) return;
			e.preventDefault();
			onClick(e);
		}

		// one-shot motions clear themselves so the looping state motion resumes
		function onAnimEnd(e) {
			if (!/^pb-k/.test(e.animationName || '')) return;
			var t = e.target;
			while (t && t !== root) {
				if (t.hasAttribute && t.hasAttribute('data-k')) { t.removeAttribute('data-k'); return; }
				t = t.parentNode;
			}
		}

		layer.addEventListener('click', onClick);
		layer.addEventListener('keydown', onKey);
		root.addEventListener('animationend', onAnimEnd);
		if (window.ResizeObserver) {
			S.ro = new ResizeObserver(fit);
			S.ro.observe(root);
		} else {
			window.addEventListener('resize', fit);
		}
		fit();

		return {
			sync: sync,
			destroy: function () {
				S.destroyed = true;
				layer.removeEventListener('click', onClick);
				layer.removeEventListener('keydown', onKey);
				root.removeEventListener('animationend', onAnimEnd);
				if (S.ro) S.ro.disconnect();
				else window.removeEventListener('resize', fit);
				if (S.link && S.link.parentNode) S.link.parentNode.removeChild(S.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				live = null;
			},
			snapshot: function () {
				if (!S.last) sync();
				return S.last;
			}
		};
	}

	window.ReviewPrism = {
		acts: BEAMS.map(function (b) { return { id: b.id, label: b.label, stages: b.stages.slice() }; }),
		beams: BEAMS,
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(
				wrap,
				getModel,
				opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null)
			);
			live.sync();
			return live;
		},
		sync: function () { if (live) live.sync(); },
		destroy: function () { if (live) live.destroy(); },
		snapshot: function () { return live ? live.snapshot() : null; }
	};
})();
