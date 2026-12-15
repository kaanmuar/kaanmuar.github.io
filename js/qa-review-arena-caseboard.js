/* A3 Caseboard (v4 plate): design JPG as a full-bleed plate + live FACTS overlays only.
   Opaque patches cover the fake design text; every written value comes from model.stages / model.log / model.host.
   Entry: ReviewCaseboard.mount(wrap, getModel, opts) -> { sync(), destroy(), snapshot() }.
   Overlay coordinates are in design pixels of the 1024x576 view of assets/review-arena/v4-design/caseboard.jpg.
   Motion (#4892): SVG dependency threads draw with stroke-dashoffset as stages activate; each evidence card is a
   plate-cropped "lift group" (lift on wip, shake on fail, ring on risk); the anomaly card slides in/out; header,
   chips, footer metrics and the left-nav glow transition on every FACT change. All motion is skipped under
   prefers-reduced-motion (state still applies, just instantly). No value is invented: motion only re-presents FACTS. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-caseboard.css';
	var PLATE = 'assets/review-arena/v4-design/caseboard.jpg?v=20261208l';
	var DW = 1024;
	var DH = 576;
	var SVGNS = 'http://www.w3.org/2000/svg';
	var CARDS = [
		{ n: '01', ids: ['fields'] },
		{ n: '02', ids: ['dns'] },
		{ n: '03', ids: ['https'] },
		{ n: '04', ids: ['open', 'robots', 'crawl', 'pages', 'psi-ask'] },
		{ n: '05', ids: ['browser', 'axe', 'a11y', 'lighthouse', 'security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ n: '06', ids: ['cases', 'score', 'sign', 'save'] }
	];
	// Design-pixel rects of the fake text, per card: terminal box, evidence-id line, status pill centre.
	var SLOTS = [
		{ t: [160, 152, 169, 58], tbg: '#0b0f12', e: [158, 257, 134, 14], p: [313, 264] },
		{ t: [426, 153, 164, 58], tbg: '#0b0f12', e: [426, 257, 134, 14], p: [574, 264] },
		{ t: [692, 153, 159, 58], tbg: '#0b0f12', e: [692, 257, 120, 14], p: [836, 264] },
		{ t: [160, 352, 156, 59], tbg: '#f1f0ec', light: true, e: [160, 461, 120, 14], p: [299, 467] },
		{ t: [401, 353, 154, 58], tbg: '#0b0f12', e: [399, 461, 122, 14], p: [539, 468] },
		{ t: null, e: [829, 461, 120, 14], p: [966, 470], green: true }
	];
	// Plate-cropped card boxes (x, y, w, h): each card lifts / shakes as one piece with its patches.
	var BOXES = [
		[146, 100, 198, 180], [414, 100, 191, 180], [681, 100, 192, 180],
		[147, 299, 182, 188], [388, 299, 181, 188], [819, 299, 176, 188]
	];
	var AN_BOX = [619, 301, 172, 185];
	// Dependency threads over the plate's grey wires. f/t = card index (t 'an' = anomaly card); only 'clear' = shown
	// while there is no anomaly. node = the plate's "+" junction, head = arrow tip [x, y, rotation].
	var THREADS = [
		{ f: 0, t: 1, d: 'M343 177H413', head: [413, 177, 0] },
		{ f: 1, t: 2, d: 'M604 177H681', head: [681, 177, 0] },
		{ f: 0, t: 1, d: 'M343 246H382V237Q382 226 393 226H413', node: [382, 246], head: [413, 226, 0] },
		{ f: 0, t: 4, d: 'M382 246V284C382 292 361 288 361 298V380' },
		{ f: 3, t: 4, d: 'M328 380H389', node: [358, 380], head: [389, 380, 0] },
		{ f: 4, t: 1, d: 'M372 380V301Q372 293 381 293H496Q504 293 504 285V283', head: [504, 283, -90] },
		{ f: 1, t: 'an', d: 'M604 210H633Q643 210 643 220V308', node: [643, 233], head: [643, 308, 90] },
		{ f: 2, t: 'an', d: 'M770 280V288Q770 294 763 294H713Q706 294 706 301V306', dash: true, head: [706, 307, 90] },
		{ f: 4, t: 'an', d: 'M568 380H621', node: [590, 380], head: [621, 380, 0] },
		{ f: 2, t: 5, d: 'M866 248H897Q905 248 905 256V303', dash: true, head: [905, 304, 90] },
		{ f: 4, t: 5, d: 'M480 486V498H906V487', only: 'clear', head: [906, 487, -90] }
	];
	var PAPER = '#f0efeb';
	var PILL = {
		done: ['PASS', '#1f5bb3', '#fff'], risk: ['RISK', '#e3a914', '#1d1500'], fail: ['FAIL', '#c93232', '#fff'],
		wip: ['LIVE', '#15849f', '#fff'], idle: ['WAIT', '#5d646b', '#fff'], skip: ['N/A', '#6d737a', '#fff']
	};
	var PRIORITY = { fail: 6, risk: 5, wip: 4, done: 3, skip: 2, idle: 1 };
	var SOFT_RE = /^Soft preview/;
	var live = null;
	var UID = 0;

	function reduce() {
		return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	}

	// Restart a one-shot CSS animation class (fx-*); cleaned up on animationend so it can fire again.
	function fx(el, name) {
		if (!el || reduce()) return;
		Array.prototype.slice.call(el.classList).forEach(function (c) { if (c.indexOf('fx-') === 0) el.classList.remove(c); });
		void el.offsetWidth;
		el.classList.add(name);
		if (!el._fx) {
			el._fx = true;
			el.addEventListener('animationend', function (e) {
				if (e.target !== el || String(e.animationName).indexOf('cb-fx-') !== 0) return;
				Array.prototype.slice.call(el.classList).forEach(function (c) { if (c.indexOf('fx-') === 0) el.classList.remove(c); });
			});
		}
	}

	function pc(r, b) {
		var ox = b ? b[0] : 0, oy = b ? b[1] : 0, bw = b ? b[2] : DW, bh = b ? b[3] : DH;
		return 'left:' + ((r[0] - ox) / bw * 100).toFixed(3) + '%;top:' + ((r[1] - oy) / bh * 100).toFixed(3) + '%;width:' +
			(r[2] / bw * 100).toFixed(3) + '%;height:' + (r[3] / bh * 100).toFixed(3) + '%;';
	}

	function patch(parent, cls, r, bg, font, extra, box) {
		var d = document.createElement('div');
		d.className = 'cb-p ' + cls;
		d.style.cssText = pc(r, box) + 'background:' + bg + ';font-size:calc(var(--u,1px)*' + font + ');' + (extra || '');
		parent.appendChild(d);
		return d;
	}

	// Number / short-label patches animate an inner span (the patch itself stays put so it keeps covering the plate).
	function spanify(el) {
		el._s = el.appendChild(document.createElement('span'));
		return el;
	}

	function frame(layer, cls, r, color) {
		var d = document.createElement('div');
		d.className = 'cb-frame ' + cls;
		d.style.cssText = pc(r) + '--pc:' + color + ';';
		layer.appendChild(d);
		return d;
	}

	function group(layer, cls, box, plateUrl) {
		var g = document.createElement('div');
		g.className = 'cb-g ' + cls;
		g.style.cssText = pc(box) + 'background-image:' + plateUrl + ';background-position:calc(var(--u,1px)*' + (-box[0]) +
			') calc(var(--u,1px)*' + (-box[1]) + ');';
		layer.appendChild(g);
		return g;
	}

	function svgEl(tag, attrs) {
		var e = document.createElementNS(SVGNS, tag);
		Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
		return e;
	}

	// Sets text; returns true only on a real change after first paint (callers animate then).
	function setText(el, text) {
		if (el._t === text) return false;
		var first = el._t === undefined;
		el._t = text;
		(el._s || el).textContent = text;
		return !first;
	}

	function put(el, text, kind) {
		if (setText(el, text)) fx(kind === 'type' ? el : (el._s || el), 'fx-' + kind);
	}

	function statusOf(id, m) {
		var raw = (m.stages && m.stages[id]) || 'idle';
		if (raw === 'active' || raw === 'running') raw = 'wip';
		else if (raw === 'pass') raw = 'done';
		return PRIORITY[raw] ? raw : 'idle';
	}

	function hostOf(m) {
		return String(m.host || '').replace(/^https?:\/\//, '').split('/')[0] || '—';
	}

	function lineText(r) {
		return String((r && (r.text || r.raw)) || '').replace(/\s+/g, ' ').trim();
	}

	function lastLineFor(ids, m) {
		var log = m.log || [];
		for (var i = log.length - 1; i >= 0; i--) if (ids.indexOf(log[i].stage) >= 0) return log[i];
		return null;
	}

	function clock(m) {
		var log = m.log || [];
		var t = log.length ? log[log.length - 1].time : '';
		return t ? String(t).replace(/^\[|\]$/g, '') : '';
	}

	function create(wrap, source, opts) {
		var api = typeof source === 'function' ? { model: source } : source || {};
		var getModel = function () { return (api.model ? api.model() : {}) || {}; };
		var labelOf = {};
		((api.stages || (window.ReviewArenaFacts && window.ReviewArenaFacts.STAGES)) || []).forEach(function (s) { labelOf[s.id] = s.label || s.id; });
		var S = { destroyed: false, soft: false, link: null, ro: null, last: null, sig: undefined, an: undefined, timer: 0, open: '' };

		if (!document.querySelector('link[data-ra-caseboard]')) {
			S.link = document.createElement('link');
			S.link.rel = 'stylesheet';
			S.link.href = (opts && opts.css) || api.css || CSS_HREF;
			S.link.setAttribute('data-ra-caseboard', '1');
			document.head.appendChild(S.link);
		}

		var root = document.createElement('section');
		root.className = 'cb-root';
		root.setAttribute('aria-label', 'Caseboard evidence review');
		var stage = document.createElement('div');
		stage.className = 'cb-stage';
		var plate = document.createElement('img');
		plate.className = 'cb-plate';
		plate.alt = '';
		plate.draggable = false;
		plate.src = (opts && opts.plate) || api.plate || PLATE;
		var plateUrl = 'url("' + String(plate.getAttribute('src')).replace(/"/g, '%22') + '")';
		var layer = document.createElement('div');
		layer.className = 'cb-layer';
		var sr = document.createElement('p');
		sr.className = 'cb-sr';
		sr.setAttribute('role', 'status');
		stage.appendChild(plate);
		stage.appendChild(layer);
		root.appendChild(stage);
		root.appendChild(sr);

		var E = {};

		// SVG dependency threads (under every patch / card group).
		var svg = svgEl('svg', { 'class': 'cb-threads', viewBox: '0 0 ' + DW + ' ' + DH, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
		THREADS.forEach(function (T) {
			var g = svgEl('g', { 'class': 'cb-th' + (T.dash ? ' is-dash' : '') + (T.t === 'an' ? ' is-late' : '') });
			var line;
			if (T.dash) {
				var mid = 'cbm' + (++UID);
				var mask = svgEl('mask', { id: mid, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: DW, height: DH });
				mask.appendChild(svgEl('path', { d: T.d, pathLength: 1, 'class': 'cb-th-reveal cb-th-mask' }));
				g.appendChild(mask);
				line = svgEl('path', { d: T.d, 'class': 'cb-th-line', mask: 'url(#' + mid + ')' });
			} else {
				line = svgEl('path', { d: T.d, pathLength: 1, 'class': 'cb-th-line cb-th-reveal' });
			}
			g.appendChild(line);
			g.appendChild(svgEl('path', { d: T.d, pathLength: 1, 'class': 'cb-th-flow' }));
			if (T.node) {
				var n = svgEl('g', { 'class': 'cb-th-node', transform: 'translate(' + T.node[0] + ' ' + T.node[1] + ')' });
				n.appendChild(svgEl('circle', { r: 6.4 }));
				n.appendChild(svgEl('path', { d: 'M-3 0H3M0-3V3' }));
				g.appendChild(n);
			}
			if (T.head) {
				var h = svgEl('g', { transform: 'translate(' + T.head[0] + ' ' + T.head[1] + ') rotate(' + T.head[2] + ')' });
				h.appendChild(svgEl('path', { d: 'M-8-4.4L0 0L-8 4.4Z', 'class': 'cb-th-head' }));
				g.appendChild(h);
			}
			T.g = g;
			svg.appendChild(g);
		});
		layer.appendChild(svg);

		// header: board-live pill (frame + dot + text), host (investigator slot), PASS/RISK/FAIL chips
		E.livef = frame(layer, 'cb-livef', [407, 13, 291, 32], '#3ddc6a');
		E.dot = document.createElement('div');
		E.dot.className = 'cb-dot';
		E.dot.style.cssText = pc([423, 23, 10, 10]);
		layer.appendChild(E.dot);
		E.live = spanify(patch(layer, 'cb-t cb-live cb-left', [438, 20, 250, 17], '#0a0e11', 9.4));
		E.inv = spanify(patch(layer, 'cb-t cb-inv', [713, 21, 124, 16], '#15191c', 8.4));
		E.chipf = {
			pass: frame(layer, 'cb-chipf', [409, 64, 98, 29], '#4a9bff'),
			risk: frame(layer, 'cb-chipf', [517, 64, 98, 29], '#f0b429'),
			fail: frame(layer, 'cb-chipf', [622, 64, 95, 29], '#ef4b4b')
		};
		E.chip = {
			pass: spanify(patch(layer, 'cb-t cb-chip', [479, 70, 24, 18], '#183221', 13, 'color:#7ee08f;')),
			risk: spanify(patch(layer, 'cb-t cb-chip', [590, 70, 20, 18], '#4a3604', 13, 'color:#f3be35;')),
			fail: spanify(patch(layer, 'cb-t cb-chip', [692, 70, 20, 18], '#4b1717', 13, 'color:#ff6b62;'))
		};
		// left nav active item (BOARD): live glow, ping on every FACT update
		E.nav = document.createElement('div');
		E.nav.className = 'cb-nav';
		E.nav.style.cssText = pc([4, 63, 125, 36]);
		layer.appendChild(E.nav);

		// six evidence cards: each a plate-cropped group so it can lift / shake as one piece
		E.cards = SLOTS.map(function (sl, i) {
			var box = BOXES[i];
			var c = {};
			c.g = group(layer, 'cb-card', box, plateUrl);
			if (sl.t) c.term = patch(c.g, 'cb-term' + (sl.light ? ' is-light' : ''), sl.t, sl.tbg, 8.2, '', box);
			c.ev = patch(c.g, 'cb-ev', sl.e, PAPER, 7.4, '', box);
			c.pill = patch(c.g, 'cb-pill', [sl.p[0] - 19, sl.p[1] - 8.5, 38, 17], '#1f5bb3', 7.8, '', box);
			c.g.appendChild(document.createElement('i')).className = 'cb-sheen';
			return c;
		});
		// anomaly card (only while a stage is at risk / failed), else a clear-board patch
		E.clear = patch(layer, 'cb-clear', [619, 302, 174, 188], '#0d1115', 9);
		E.ang = group(layer, 'cb-ang', AN_BOX, plateUrl);
		E.ang.hidden = true;
		E.an = {
			head: patch(E.ang, 'cb-an cb-an-head', [630, 339, 152, 17], '#eec850', 10.4, '', AN_BOX),
			term: patch(E.ang, 'cb-an cb-term', [628, 360, 150, 50], '#0d1311', 8.2, '', AN_BOX),
			desc: patch(E.ang, 'cb-an cb-an-desc', [630, 414, 152, 44], '#edc84f', 8.6, '', AN_BOX),
			ev: patch(E.ang, 'cb-an cb-ev cb-an-ev', [630, 462, 116, 14], '#eec750', 7.4, '', AN_BOX),
			pill: patch(E.ang, 'cb-an cb-pill', [746, 462, 36, 17], '#e3a914', 7.8, '', AN_BOX)
		};
		E.ang.appendChild(document.createElement('i')).className = 'cb-sheen';
		// footer metrics + update sweep
		E.sweep = document.createElement('div');
		E.sweep.className = 'cb-sweep';
		E.sweep.style.cssText = pc([130, 507, 894, 3]);
		layer.appendChild(E.sweep);
		E.detail = patch(layer, 'cb-detail', [130, 512, 894, 58], '#0e1216', 7.6, 'display:none;flex-direction:column;gap:calc(var(--u)*3);overflow:auto;padding:calc(var(--u)*4);');
		E.detailRows = document.createElement('div');
		E.detailRows.className = 'cb-det-rows';
		E.detail.appendChild(E.detailRows);
		BOXES.forEach(function (box, i) {
			var hit = document.createElement('button');
			hit.type = 'button';
			hit.className = 'cb-hit';
			hit.setAttribute('data-id', String(i));
			hit.setAttribute('aria-label', 'Evidence card ' + CARDS[i].n);
			hit.style.cssText = pc(box);
			layer.appendChild(hit);
		});
		var anHit = document.createElement('button');
		anHit.type = 'button';
		anHit.className = 'cb-hit';
		anHit.setAttribute('data-id', 'an');
		anHit.setAttribute('aria-label', 'Anomaly card');
		anHit.style.cssText = pc(AN_BOX);
		layer.appendChild(anHit);
		function pickOpen(id) {
			S.open = S.open === id ? '' : id;
			sync();
		}
		function onHitClick(e) {
			var hit = e.target.closest && e.target.closest('.cb-hit');
			if (!hit) return;
			pickOpen(hit.getAttribute('data-id'));
		}
		function onHitKey(e) {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			var hit = e.target.closest && e.target.closest('.cb-hit');
			if (!hit) return;
			e.preventDefault();
			onHitClick(e);
		}
		layer.addEventListener('click', onHitClick);
		layer.addEventListener('keydown', onHitKey);
		E.foot = {
			stages: spanify(patch(layer, 'cb-t cb-fn', [155, 536, 56, 20], '#0e1216', 15)),
			cards: spanify(patch(layer, 'cb-t cb-fn', [265, 536, 56, 20], '#0e1317', 15)),
			deps: spanify(patch(layer, 'cb-t cb-fn', [375, 536, 56, 20], '#0e1316', 15)),
			pass: spanify(patch(layer, 'cb-t cb-fn', [500, 536, 56, 20], '#0e1316', 15, 'color:#62d36f;')),
			risk: spanify(patch(layer, 'cb-t cb-fn', [588, 536, 56, 20], '#0e1216', 15, 'color:#f2b92b;')),
			fail: spanify(patch(layer, 'cb-t cb-fn', [675, 536, 56, 20], '#0e1216', 15, 'color:#ef4b4b;')),
			time: spanify(patch(layer, 'cb-t cb-ft cb-left', [782, 537, 120, 18], '#0e1216', 8.6))
		};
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

		function swapClass(el, prefix, next) {
			var cur = el['_' + prefix];
			if (cur === next) return false;
			if (cur) el.classList.remove(prefix + '-' + cur);
			el['_' + prefix] = next;
			if (next) el.classList.add(prefix + '-' + next);
			return cur !== undefined;
		}

		function paintPill(pill, st, green) {
			var p = PILL[st] || PILL.idle;
			var col = (green && st === 'done') ? '#286a38' : p[1];
			pill.style.background = col;
			pill.style.color = p[2];
			pill.style.setProperty('--pc', col);
			if (swapClass(pill, 'st', st)) fx(pill, 'fx-pop');
			setText(pill, p[0]);
		}

		function setCardState(el, st) {
			if (!swapClass(el, 'st', st)) return;
			if (st === 'fail') fx(el, 'fx-shake');
			else if (st === 'risk') fx(el, 'fx-warn');
			else if (st === 'done') fx(el, 'fx-done');
			else if (st === 'wip') fx(el, 'fx-start');
		}

		function threadTone(f, t, an) {
			if (an) return an === 'fail' ? 'fail' : 'warn';
			if (f === 'fail' || t === 'fail') return 'fail';
			if (f === 'risk' || t === 'risk') return 'warn';
			if (f === 'wip' || t === 'wip') return 'live';
			return 'ok';
		}

		// Draw / recolour / flow each thread from the card states (dashoffset transitions do the drawing).
		function updateThreads(cardState, showAn, anKind) {
			THREADS.forEach(function (T) {
				var f = cardState[CARDS[T.f].n];
				var an = T.t === 'an';
				var t = an ? (showAn ? anKind : 'idle') : cardState[CARDS[T.t].n];
				var on = f && t && f !== 'idle' && t !== 'idle' && f !== 'skip' && t !== 'skip' && !(T.only === 'clear' && showAn);
				var tone = threadTone(f, t, an ? anKind : '');
				var flow = !!on && (f === 'wip' || t === 'wip');
				var g = T.g;
				g.classList.toggle('is-on', !!on);
				g.classList.toggle('is-flow', flow);
				['ok', 'live', 'warn', 'fail'].forEach(function (k) { g.classList.toggle('tone-' + k, k === tone); });
			});
		}

		function setAnomaly(show) {
			var first = S.an === undefined;
			if (S.an === show) return;
			S.an = show;
			clearTimeout(S.timer);
			var quick = first || reduce();
			if (show) {
				E.ang.classList.remove('is-out');
				E.ang.hidden = false;
				if (!quick) fx(E.ang, 'fx-in');
				E.clear.classList.add('is-gone');
				if (quick) E.clear.hidden = true;
				else S.timer = setTimeout(function () { if (S.an) E.clear.hidden = true; }, 380);
			} else {
				E.clear.hidden = false;
				void E.clear.offsetWidth;
				E.clear.classList.remove('is-gone');
				if (quick) E.ang.hidden = true;
				else {
					E.ang.classList.add('is-out');
					S.timer = setTimeout(function () { if (!S.an) { E.ang.hidden = true; E.ang.classList.remove('is-out'); } }, 320);
				}
			}
		}

		function sync() {
			if (S.destroyed) return;
			var m = getModel();
			var log = m.log || [];
			var keys = Object.keys(m.stages || {});
			var placed = {};
			CARDS.forEach(function (c) { c.ids.forEach(function (id) { placed[id] = 1; }); });
			var extra = keys.filter(function (id) { return !placed[id]; });
			S.soft = log.some(function (r) { return SOFT_RE.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';

			var counts = { pass: 0, risk: 0, fail: 0 };
			var statuses = {};
			keys.forEach(function (id) {
				var st = statusOf(id, m);
				statuses[id] = st;
				if (st === 'done') counts.pass++;
				else if (st === 'risk') counts.risk++;
				else if (st === 'fail') counts.fail++;
			});

			// one FACT signature: any stage / run / log change = "update" (nav ping + footer sweep)
			var lastLog = log.length ? log[log.length - 1] : null;
			var sig = (m.run || '') + '|' + keys.map(function (id) { return id + ':' + statuses[id]; }).join(',') + '|' + log.length + '|' +
				(lastLog ? String(lastLog.time || '') + lineText(lastLog) : '');
			var updated = S.sig !== undefined && S.sig !== sig;
			S.sig = sig;

			var cardState = {};
			var firstFlag = '';
			var flagKind = '';
			CARDS.forEach(function (c, i) {
				var ids = c.ids.concat(i === 4 ? extra : []).filter(function (id) { return keys.indexOf(id) >= 0; });
				var best = 'skip';
				var done = 0;
				var idle = 0;
				ids.forEach(function (id) {
					var st = statuses[id];
					if (st === 'done') done++;
					if (st === 'idle') idle++;
					if (best === 'skip' || PRIORITY[st] > PRIORITY[best]) best = st;
				});
				if (ids.length && best === 'done' && idle) best = 'wip';
				cardState[c.n] = best;
				var ui = E.cards[i];
				setCardState(ui.g, best);
				ui.g.classList.toggle('is-sel', S.open === String(i));
				paintPill(ui.pill, best, SLOTS[i].green);
				var txt = lineText(lastLineFor(ids, m));
				if (ui.term) {
					var fallback = i === 0 ? hostOf(m) : (best === 'idle' ? 'Awaiting signal…' : best === 'skip' ? 'Not on this board' : '—');
					put(ui.term, (txt || fallback).slice(0, 110), 'type');
				}
				put(ui.ev, 'EVIDENCE · ' + done + '/' + ids.length + ' CHECKS', 'type');
				ids.forEach(function (id) {
					var st = statuses[id];
					if (st === 'fail' && flagKind !== 'fail') { flagKind = 'fail'; firstFlag = id; }
					else if (st === 'risk' && !flagKind) { flagKind = 'risk'; firstFlag = id; }
				});
			});

			var runWord = m.run === 'running' ? 'BOARD LIVE' : m.run === 'ready' ? 'BOARD COMPLETE' : stopped || m.run === 'failed' ? 'BOARD HELD' : 'BOARD IDLE';
			var t = clock(m);
			var liveBefore = E.live._t;
			put(E.live, runWord + (t ? ' • UPDATED ' + t : ''), 'tick');
			if (liveBefore !== undefined && liveBefore !== E.live._t) fx(E.livef, 'fx-ring');
			put(E.inv, 'HOST: ' + hostOf(m), 'tick');
			['pass', 'risk', 'fail'].forEach(function (k) {
				if (setText(E.chip[k], String(counts[k]))) {
					fx(E.chip[k]._s, 'fx-roll');
					fx(E.chipf[k], 'fx-ring');
				}
				E.chipf[k].classList.toggle('has-n', counts[k] > 0);
			});

			var flagged = counts.risk + counts.fail;
			var showAn = flagged > 0;
			var anFresh = showAn && S.an !== true;
			setAnomaly(showAn);
			E.ang.classList.toggle('is-sel', S.open === 'an');
			if (showAn) {
				var flagName = labelOf[firstFlag] || firstFlag;
				put(E.an.head, flagName + (flagKind === 'fail' ? ' failure' : ' risk'), 'type');
				put(E.an.term, (lineText(lastLineFor([firstFlag], m)) || 'Flagged — no log line yet.').slice(0, 130), 'type');
				put(E.an.desc, counts.risk + ' risk · ' + counts.fail + ' fail across ' + keys.length + ' checks — review required.', 'type');
				put(E.an.ev, 'EVIDENCE · ' + flagName.toUpperCase(), 'type');
				paintPill(E.an.pill, flagKind, false);
				if (anFresh) swapClass(E.ang, 'st', flagKind); // slide-in already announces it; shake only on a later change
				else setCardState(E.ang, flagKind);
			} else {
				put(E.clear, keys.length && counts.pass === keys.length ? 'NO ANOMALY · BOARD CLEAR' : 'NO ANOMALY · WATCHING', 'type');
			}

			updateThreads(cardState, showAn, flagKind);

			var open = S.open;
			if (open === 'an' && !showAn) open = '';
			if (open && open !== 'an') {
				var ci = parseInt(open, 10);
				if (isNaN(ci) || ci < 0 || ci >= CARDS.length) open = '';
			}
			S.open = open;
			var hits = layer.querySelectorAll('.cb-hit');
			for (var hi = 0; hi < hits.length; hi++) {
				hits[hi].classList.toggle('is-on', hits[hi].getAttribute('data-id') === open);
			}
			E.detail.style.display = open ? 'flex' : 'none';
			E.detailRows.textContent = '';
			if (open === 'an' && showAn) {
				[firstFlag].concat(keys.filter(function (id) { return statuses[id] === 'fail' || statuses[id] === 'risk'; })).filter(function (id, ix, a) { return id && a.indexOf(id) === ix; }).forEach(function (sid) {
					var row = document.createElement('div');
					row.className = 'cb-det-row st-' + statuses[sid];
					var txt = lineText(lastLineFor([sid], m));
					row.textContent = (labelOf[sid] || sid) + ' · ' + (PILL[statuses[sid]] ? PILL[statuses[sid]][0] : statuses[sid]) + (txt ? ' · ' + txt : '');
					E.detailRows.appendChild(row);
				});
			} else if (open) {
				var card = CARDS[parseInt(open, 10)];
				var cids = card.ids.concat(parseInt(open, 10) === 4 ? extra : []).filter(function (id) { return keys.indexOf(id) >= 0; });
				cids.forEach(function (sid) {
					var row = document.createElement('div');
					row.className = 'cb-det-row st-' + statuses[sid];
					var txt = lineText(lastLineFor([sid], m));
					row.textContent = (labelOf[sid] || sid) + ' · ' + (PILL[statuses[sid]] ? PILL[statuses[sid]][0] : statuses[sid]) + (txt ? ' · ' + txt : '');
					E.detailRows.appendChild(row);
				});
			}

			var deps = CARDS.length - 1 + flagged;
			put(E.foot.stages, String(CARDS.length), 'roll');
			put(E.foot.cards, String(keys.length), 'roll');
			put(E.foot.deps, String(deps), 'roll');
			put(E.foot.pass, String(counts.pass), 'roll');
			put(E.foot.risk, String(counts.risk), 'roll');
			put(E.foot.fail, String(counts.fail), 'roll');
			put(E.foot.time, t || '—', 'tick');

			swapClass(E.nav, 'nav', counts.fail ? 'fail' : counts.risk ? 'risk' : 'ok');
			if (updated) {
				fx(E.nav, 'fx-ping');
				fx(E.sweep, 'fx-sweep');
			}

			root.className = 'cb-root' + (S.soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '');
			var hdr = 'PASS ' + counts.pass + ' · RISK ' + counts.risk + ' · FAIL ' + counts.fail;
			sr.textContent = hostOf(m) + ' — ' + hdr + ' of ' + keys.length + ' checks';
			S.last = {
				statuses: statuses,
				cards: cardState,
				open: S.open,
				hdr: hdr,
				footer: 'Stages ' + CARDS.length + ' · Evidence cards ' + keys.length + ' · Dependencies ' + deps + ' · ' + hdr + ' · ' + (t || '—'),
				soft: S.soft,
				frozen: stopped
			};
			fit();
		}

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
				layer.removeEventListener('click', onHitClick);
				layer.removeEventListener('keydown', onHitKey);
				clearTimeout(S.timer);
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

	window.ReviewCaseboard = {
		acts: CARDS.map(function (c) { return { id: 'card-' + c.n, label: 'Card ' + c.n, stages: c.ids.slice() }; }),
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
