/* Crystal Lattice (B3): the design JPG is the full-bleed plate; only live FACTS are drawn on top.
   The plate's fake numbers are hidden by opaque patches in the card colour. Coordinates are in the 1024x576 design grid.
   Entry: ReviewLattice.mount(wrap, getModel, opts) -> { sync(), destroy(), snapshot() }. */
(function () {
	'use strict';

	const PLATE = 'assets/review-arena/v4-design/lattice.jpg?v=20261208l';
	const GW = 1024;
	const GH = 576;
	const ACTS = [
		{ id: 'intake', label: 'Intake', stages: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'discover', label: 'Discover', stages: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', stages: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{
			id: 'trust',
			label: 'Trust',
			stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'],
		},
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	// Regions of the plate that carry fake numbers (patched, then rewritten with live FACTS).
	const BOX = {
		ov: [26, 144, 166, 72],
		chart: [26, 222, 166, 58],
		pass: [26, 292, 166, 41],
		fail: [26, 339, 166, 39],
		grow: [26, 391, 166, 37],
		integ: [816, 392, 182, 62],
		hlive: [582, 44, 60, 10],
		hthru: [689, 28, 92, 26],
		hsys: [826, 28, 62, 26],
		depth: [330, 516, 430, 24],
		callout: [470, 484, 290, 16],
	};
	const FEED = [0, 1, 2, 3, 4].map((i) => [819, 115 + 47 * i, 178, 41]);
	// Crystal sculpture proxies, in the 1024x576 design grid. x,y = crystal centre, r = ring radius.
	// badge = [cx, cy, w, h] covers the plate's baked "PASS"/"FAIL" word on that crystal with the live stage status.
	// Stages are listed in pipeline order; consecutive stages are joined by a chain edge that follows the plate's struts.
	const NODES = {
		fields: { x: 275, y: 225, r: 38, badge: [278, 237, 66, 20] },
		https: { x: 312, y: 168, r: 12 },
		dns: { x: 350, y: 110, r: 38, badge: [362, 133, 66, 20] },
		open: { x: 500, y: 95, r: 38, badge: [506, 97, 66, 20] },
		'psi-ask': { x: 585, y: 106, r: 12 },
		robots: { x: 665, y: 125, r: 38, badge: [672, 139, 66, 20] },
		crawl: { x: 735, y: 240, r: 38, badge: [745, 248, 66, 20] },
		pages: { x: 620, y: 240, r: 12 },
		browser: { x: 500, y: 235, r: 66, badge: [518, 243, 96, 28] },
		axe: { x: 411, y: 292, r: 12 },
		security: { x: 322, y: 350, r: 40, badge: [324, 363, 66, 20] },
		a11y: { x: 412, y: 395, r: 12 },
		malware: { x: 500, y: 430, r: 40, badge: [505, 437, 66, 20] },
		webrisk: { x: 578, y: 392, r: 12 },
		blocklist: { x: 655, y: 350, r: 40, badge: [656, 362, 66, 20] },
		lookalike: { x: 690, y: 378, r: 12 },
		wordpress: { x: 725, y: 405, r: 36, badge: [736, 417, 66, 20] },
		mail: { x: 730, y: 322, r: 12 },
		lighthouse: { x: 570, y: 305, r: 12 },
		cases: { x: 565, y: 178, r: 12 },
		score: { x: 435, y: 178, r: 12 },
		sign: { x: 432, y: 300, r: 12 },
		save: { x: 500, y: 312, r: 12 },
	};
	// Extra struts that the plate already draws between the big crystals (drawn thin; chain edges carry the pipeline order).
	const WEB = [
		['open', 'dns'],
		['open', 'robots'],
		['open', 'browser'],
		['dns', 'fields'],
		['dns', 'browser'],
		['robots', 'crawl'],
		['robots', 'browser'],
		['fields', 'browser'],
		['crawl', 'browser'],
		['fields', 'security'],
		['browser', 'security'],
		['browser', 'blocklist'],
		['browser', 'malware'],
		['crawl', 'wordpress'],
		['blocklist', 'wordpress'],
		['security', 'malware'],
		['malware', 'blocklist'],
		['malware', 'wordpress'],
	];
	const SVGNS = 'http://www.w3.org/2000/svg';
	const GLYPH = { idle: '·', wip: '◐', done: '✓', risk: '!', fail: '✕', skip: '–' };
	const HALO = { idle: '#3a8f96', wip: '#8ff0e4', done: '#45c9bb', risk: '#e8c45a', fail: '#f26b60', skip: '#6d7f82' };
	const CARD = '#02090c';
	const HEAD = '#010507';
	const STATUS_WORD = {
		idle: 'Waiting',
		wip: 'Growing',
		done: 'Confirmed',
		risk: 'Needs a look',
		fail: 'Fractured',
		skip: 'Skipped',
	};
	const VERDICT = { done: 'PASS', fail: 'FAIL', risk: 'RISK', wip: 'GROWING', idle: 'WAIT', skip: 'SKIP' };
	const PRIORITY = { fail: 6, wip: 5, risk: 4, done: 3, skip: 2, idle: 1 };
	let live = null;

	function el(tag, cls, text) {
		const n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
	}

	function place(node, r) {
		node.style.left = (r[0] / GW) * 100 + '%';
		node.style.top = (r[1] / GH) * 100 + '%';
		node.style.width = (r[2] / GW) * 100 + '%';
		node.style.height = (r[3] / GH) * 100 + '%';
		return node;
	}

	function pct(n, d) {
		return d ? Math.round((n / d) * 100) : 0;
	}

	function sv(tag, attrs, parent) {
		const n = document.createElementNS(SVGNS, tag);
		if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
		if (parent) parent.appendChild(n);
		return n;
	}

	// Pointy-top hexagon (same silhouette as the feed gems), centred on 0,0.
	function hex(r) {
		const pts = [];
		for (let k = 0; k < 6; k++) {
			const a = ((-90 + 60 * k) * Math.PI) / 180;
			pts.push((Math.cos(a) * r).toFixed(1) + ',' + (Math.sin(a) * r).toFixed(1));
		}
		return pts.join(' ');
	}

	// Re-trigger a one-shot CSS animation class on an HTML or SVG element.
	function restart(node, cls) {
		node.classList.remove(cls);
		node.getBoundingClientRect();
		node.classList.add(cls);
	}

	function edgeStatus(a, b) {
		if (a === 'fail' || b === 'fail') return 'fail';
		if (a === 'wip' || b === 'wip') return 'wip';
		if (a === 'risk' || b === 'risk') return 'risk';
		if (a === 'done' && b === 'done') return 'done';
		if (a === 'skip' || b === 'skip') return 'skip';
		return 'idle';
	}

	function create(wrap, source, opts) {
		const api = typeof source === 'function' ? { model: source } : source || {};
		const model = () => (api.model ? api.model() : {}) || {};
		const facts = window.ReviewArenaFacts || {};
		const defs = (api.stages || facts.STAGES || Object.keys(model().stages || {}).map((id) => ({ id: id }))).map(
			(s) => ({ id: s.id, label: s.label || s.id })
		);
		const labelOf = {};
		defs.forEach((d) => (labelOf[d.id] = d.label));
		const R = {
			destroyed: false,
			link: null,
			first: true,
			timers: [],
			rm: false,
			mq: null,
			onMq: null,
			logKey: '',
			selected: '',
		};
		R.mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
		R.rm = !!(R.mq && R.mq.matches);
		R.onMq = () => {
			R.rm = !!R.mq.matches;
		};
		if (R.mq && R.mq.addEventListener) R.mq.addEventListener('change', R.onMq);

		if (!document.querySelector('link[data-ra-lattice]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || api.css || 'css/qa-review-arena-lattice.css';
			R.link.setAttribute('data-ra-lattice', '1');
			document.head.appendChild(R.link);
		}

		const root = el('section', 'cl-root');
		root.setAttribute('aria-label', 'Crystal lattice live review');
		const plate = el('img', 'cl-plate');
		plate.src = (opts && opts.plate) || api.plate || PLATE;
		plate.alt = '';
		plate.draggable = false;
		const ov = el('div', 'cl-ov');
		root.appendChild(plate);
		root.appendChild(ov);

		// ---- Crystal sculpture overlay: one proxy per stage, joined by edges, all in the 1024x576 design grid ----
		const svg = sv('svg', {
			class: 'cl-svg',
			viewBox: '0 0 ' + GW + ' ' + GH,
			preserveAspectRatio: 'none',
			'aria-hidden': 'true',
			focusable: 'false',
		});
		const sdefs = sv('defs', null, svg);
		Object.keys(HALO).forEach((k) => {
			const gr = sv('radialGradient', { id: 'cl-hg-' + k }, sdefs);
			sv('stop', { offset: '0%', 'stop-color': HALO[k], 'stop-opacity': '0.5' }, gr);
			sv('stop', { offset: '100%', 'stop-color': HALO[k], 'stop-opacity': '0' }, gr);
		});
		const gEdges = sv('g', { class: 'cl-edges' }, svg);
		const gNodes = sv('g', { class: 'cl-nodes' }, svg);
		const gFx = sv('g', { class: 'cl-fx' }, svg);
		ov.appendChild(svg);

		const N = {};
		defs.forEach((d, i) => {
			let p = NODES[d.id];
			if (!p) {
				const a = (i / defs.length) * Math.PI * 2;
				p = { x: 500 + 250 * Math.cos(a), y: 250 + 175 * Math.sin(a), r: 12 };
			}
			const g = sv(
				'g',
				{
					class: 'cl-n' + (p.r > 20 ? ' is-big' : ' is-small'),
					'data-id': d.id,
					'data-status': 'idle',
					transform: 'translate(' + p.x + ' ' + p.y + ')',
				},
				gNodes
			);
			g.style.setProperty('--d', '-' + ((i * 0.53) % 5).toFixed(2) + 's');
			sv('title', null, g).textContent = d.label;
			const ni = sv('g', { class: 'cl-ni' }, g);
			const halo = sv('circle', { class: 'cl-halo', r: (p.r * 1.9).toFixed(1), fill: 'url(#cl-hg-idle)' }, ni);
			const ring = sv('polygon', { class: 'cl-ring', points: hex(p.r) }, ni);
			sv('polygon', { class: 'cl-ring2', points: hex(p.r * 0.7) }, ni);
			sv('polygon', { class: 'cl-core', points: hex(Math.max(3.5, p.r * 0.2)) }, ni);
			const crack = sv('g', { class: 'cl-crack' }, ni);
			for (let c = 0; c < 3; c++) {
				const a0 = i * 1.7 + c * 2.1;
				let dd = 'M0 0';
				for (let s = 1; s <= 3; s++) {
					const a = a0 + (s % 2 ? 0.35 : -0.3);
					dd += ' L' + (Math.cos(a) * p.r * 0.36 * s).toFixed(1) + ' ' + (Math.sin(a) * p.r * 0.36 * s).toFixed(1);
				}
				sv('path', { d: dd, pathLength: 1 }, crack);
			}
			const node = {
				id: d.id,
				i: i,
				x: p.x,
				y: p.y,
				r: p.r,
				g: g,
				halo: halo,
				ring: ring,
				status: 'idle',
				neighbors: [],
			};
			if (p.badge) {
				const bx = p.badge[0] - p.x;
				const by = p.badge[1] - p.y;
				const bg = sv('g', { class: 'cl-badge', transform: 'translate(' + bx + ' ' + by + ')' }, ni);
				sv('rect', { x: -p.badge[2] / 2, y: -p.badge[3] / 2, width: p.badge[2], height: p.badge[3], rx: 4 }, bg);
				node.glyph = sv('text', { class: 'cl-bg', x: -p.badge[2] / 2 + 10, y: 3.4, 'text-anchor': 'middle' }, bg);
				sv('text', { class: 'cl-bt', x: 6, y: 3, 'text-anchor': 'middle' }, bg).textContent = d.label;
			} else {
				node.glyph = sv('text', { class: 'cl-sg', x: 0, y: 3.4, 'text-anchor': 'middle' }, ni);
				sv('text', { class: 'cl-st', x: 0, y: p.r > 20 ? 17 : p.r + 8, 'text-anchor': 'middle' }, ni).textContent =
					d.label;
			}
			node.glyph.textContent = GLYPH.idle;
			N[d.id] = node;
		});

		const EDGES = [];
		const seen = {};
		function addEdge(a, b, chain) {
			if (!N[a] || !N[b] || a === b) return;
			const key = a < b ? a + '|' + b : b + '|' + a;
			if (seen[key]) return;
			seen[key] = 1;
			const pa = N[a];
			const pb = N[b];
			const mx = (pa.x + pb.x) / 2;
			const my = (pa.y + pb.y) / 2;
			const k = (EDGES.length % 2 ? 1 : -1) * 0.07;
			const d =
				'M' +
				pa.x +
				' ' +
				pa.y +
				' Q' +
				(mx - (pb.y - pa.y) * k).toFixed(1) +
				' ' +
				(my + (pb.x - pa.x) * k).toFixed(1) +
				' ' +
				pb.x +
				' ' +
				pb.y;
			const g = sv('g', { class: 'cl-e ' + (chain ? 'is-chain' : 'is-web'), 'data-status': 'idle' }, gEdges);
			g.style.setProperty('--d', '-' + ((EDGES.length * 0.71) % 6).toFixed(2) + 's');
			['cl-eb', 'cl-ed', 'cl-ef'].forEach((c) => sv('path', { class: c, d: d, pathLength: 100 }, g));
			EDGES.push({ g: g, a: a, b: b, status: 'idle' });
			pa.neighbors.push(pb);
			pb.neighbors.push(pa);
		}
		for (let i = 0; i < defs.length - 1; i++) addEdge(defs[i].id, defs[i + 1].id, true);
		WEB.forEach((w) => addEdge(w[0], w[1], false));

		// One-shot effects: growth bloom, fracture flash, ping ring. Removed when done; skipped under reduced motion.
		function spawn(cls, x, y, build, ms) {
			if (R.rm || R.destroyed) return;
			const g = sv('g', { class: 'cl-x ' + cls, transform: 'translate(' + x + ' ' + y + ')' }, gFx);
			build(g);
			R.timers.push(
				setTimeout(() => {
					if (g.parentNode) g.parentNode.removeChild(g);
				}, ms)
			);
		}
		function bloom(n) {
			spawn(
				'cl-bloom',
				n.x,
				n.y,
				(g) => {
					sv('circle', { class: 'cl-bl-ring', r: n.r }, g);
					sv('circle', { class: 'cl-bl-ring cl-bl-ring2', r: n.r * 0.7 }, g);
					for (let k = 0; k < 8; k++) {
						const w = sv('g', { transform: 'rotate(' + k * 45 + ')' }, g);
						const l = sv('line', { class: 'cl-bl-spark', x1: n.r * 0.55, y1: 0, x2: n.r * 0.55 + 9, y2: 0 }, w);
						l.style.setProperty('--tx', n.r * 0.5 + 'px');
					}
				},
				1300
			);
		}
		function fracture(n) {
			spawn(
				'cl-fracture',
				n.x,
				n.y,
				(g) => {
					sv('circle', { class: 'cl-fr-flash', r: n.r * 1.2 }, g);
					for (let k = 0; k < 7; k++) {
						const a = k * 51 + (n.i % 5) * 7;
						const w = sv('g', { transform: 'rotate(' + a + ')' }, g);
						const l = sv(
							'line',
							{ class: 'cl-fr-shard', x1: n.r * 0.3, y1: 0, x2: n.r * (0.8 + (k % 3) * 0.18), y2: 0, pathLength: 1 },
							w
						);
						l.style.setProperty('--tx', n.r * 0.3 + 'px');
					}
				},
				1100
			);
		}
		function ping(n) {
			spawn('cl-ping', n.x, n.y, (g) => sv('circle', { class: 'cl-ping-ring', r: n.r * 0.8 }, g), 1000);
		}

		// A patch plus the live text box that sits on it.
		function slot(rect, cls, bg) {
			const p = el('div', 'cl-patch');
			p.style.background = bg || CARD;
			ov.appendChild(place(p, rect));
			const b = el('div', 'cl-box ' + cls);
			ov.appendChild(place(b, rect));
			return b;
		}

		function add(parent, tag, cls, text) {
			const n = el(tag, cls, text);
			parent.appendChild(n);
			return n;
		}

		const E = {};
		E.ov = slot(BOX.ov, 'cl-ov-box');
		add(E.ov, 'span', 'cl-k', 'CONFIRMED STAGES');
		const big = add(E.ov, 'div', 'cl-big');
		E.confirmed = add(big, 'b');
		E.of = add(big, 'span', 'cl-of');
		E.sub = add(E.ov, 'span', 'cl-sub');

		E.chart = slot(BOX.chart, 'cl-chart');
		defs.forEach((d) => {
			const t = el('i', 'cl-tick');
			t.title = d.label;
			E.chart.appendChild(t);
		});
		E.ticks = E.chart.children;

		['pass', 'fail'].forEach((k) => {
			const b = slot(BOX[k], 'cl-tally is-' + k);
			E[k] = b;
			add(b, 'span', 'cl-tl', k.toUpperCase());
			E[k + 'N'] = add(b, 'b', 'cl-tn');
			E[k + 'P'] = add(b, 'span', 'cl-tp');
		});

		E.grow = slot(BOX.grow, 'cl-grow');
		add(E.grow, 'span', 'cl-gl', 'LATTICE GROWTH');
		E.state = add(E.grow, 'b', 'cl-gs');
		const track = add(E.grow, 'div', 'cl-track');
		E.fill = add(track, 'i');
		E.gp = add(E.grow, 'span', 'cl-gp');

		E.feed = FEED.map((r, i) => {
			const b = slot(r, 'cl-feed' + (i === 0 ? ' is-newest' : ''));
			const gem = add(b, 'i', 'cl-gem');
			add(gem, 'b');
			return {
				box: b,
				gem: gem,
				title: add(b, 'span', 'cl-ft'),
				verdict: add(b, 'b', 'cl-fv'),
				ago: add(b, 'span', 'cl-fa'),
			};
		});

		E.integ = slot(BOX.integ, 'cl-integ');
		E.ipct = add(E.integ, 'b', 'cl-ip');
		const itrack = add(E.integ, 'div', 'cl-track cl-itrack');
		E.ifill = add(itrack, 'i');
		E.icap = add(E.integ, 'span', 'cl-ic');

		E.hlive = slot(BOX.hlive, 'cl-hv', HEAD);
		E.hlive.classList.add('cl-hostline');
		['hthru', 'hsys'].forEach((k) => {
			const b = slot(BOX[k], 'cl-hd', HEAD);
			add(b, 'b', 'cl-hl', k === 'hthru' ? 'LOG LINES' : 'RUN');
			E[k] = add(b, 'span', 'cl-hv');
			E[k + 'Box'] = b;
		});

		E.depth = slot(BOX.depth, 'cl-depth');
		E.gems = add(E.depth, 'span', 'cl-dg');
		ACTS.forEach((a) => {
			const g = el('i', 'cl-d');
			g.title = a.label;
			E.gems.appendChild(g);
		});
		E.level = add(E.depth, 'span', 'cl-di');
		E.stages = add(E.depth, 'span', 'cl-di');
		E.stamp = add(E.depth, 'span', 'cl-di');

		E.callout = el('div', 'cl-callout');
		E.callout.hidden = true;
		ov.appendChild(place(E.callout, BOX.callout));

		const hitsLayer = el('div', 'cl-hits');
		ov.appendChild(hitsLayer);
		const H = { node: {}, feed: [], act: [] };
		function mkHit(id, rect, label) {
			const btn = el('button', 'cl-target');
			btn.type = 'button';
			btn.setAttribute('data-id', id);
			btn.setAttribute('aria-label', label || id);
			place(btn, rect);
			hitsLayer.appendChild(btn);
			return btn;
		}
		defs.forEach((d) => {
			const p = NODES[d.id] || N[d.id];
			if (!p) return;
			const side = Math.max(28, (p.r || 12) * 2.4);
			H.node[d.id] = mkHit(d.id, [p.x - side / 2, p.y - side / 2, side, side], labelOf[d.id] || d.id);
		});
		FEED.forEach((r, i) => {
			H.feed[i] = mkHit('', r, 'Log line ' + (i + 1));
		});
		const actW = BOX.depth[2] / ACTS.length;
		ACTS.forEach((a, i) => {
			const id = 'act:' + a.id;
			H.act[i] = mkHit(id, [BOX.depth[0] + i * actW, BOX.depth[1], actW, BOX.depth[3]], a.label);
		});

		function lastLogLine(stageId, log) {
			for (let i = log.length - 1; i >= 0; i--) {
				if (log[i].stage === stageId) return String(log[i].text || log[i].raw || '');
			}
			return '';
		}

		function pick(id) {
			R.selected = R.selected === id ? '' : id;
			render();
		}
		function onClick(ev) {
			const hit = ev.target.closest && ev.target.closest('.cl-target');
			if (!hit) return;
			const id = hit.getAttribute('data-id');
			if (id == null || id === '') {
				const fi = H.feed.indexOf(hit);
				if (fi < 0) return;
				const row = (model().log || [])[(model().log || []).length - 1 - fi];
				if (!row || !row.stage) return;
				pick(row.stage);
				return;
			}
			pick(id);
		}
		function onKey(ev) {
			if (ev.key !== 'Enter' && ev.key !== ' ') return;
			const hit = ev.target.closest && ev.target.closest('.cl-target');
			if (!hit) return;
			ev.preventDefault();
			onClick(ev);
		}
		ov.addEventListener('click', onClick);
		ov.addEventListener('keydown', onKey);

		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			if (raw === 'active' || raw === 'running') return 'wip';
			if (raw === 'pass') return 'done';
			return STATUS_WORD[raw] ? raw : 'idle';
		}

		function ago(row, log) {
			const last = log[log.length - 1];
			if (!row || row.at == null || !last || last.at == null)
				return row && row.time ? String(row.time).replace(/^\[|\]$/g, '') : '—';
			const sec = Math.max(0, Math.round((last.at - row.at) / 1000));
			if (sec < 3) return 'now';
			if (sec < 90) return sec + 's ago';
			return row.time ? String(row.time).replace(/^\[|\]$/g, '') : '—';
		}

		function growthWord(m, done, total) {
			if (m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping') return 'FROZEN';
			if (m.run === 'failed') return 'HALTED';
			if (m.run === 'ready' && total && done >= total) return 'SEALED';
			if (m.run === 'running') return 'ACTIVE';
			return 'IDLE';
		}

		function stamp(log) {
			const t = log.length && log[log.length - 1].time ? String(log[log.length - 1].time).replace(/^\[|\]$/g, '') : '';
			if (t) return t;
			const d = new Date();
			const p = (n) => String(n).padStart(2, '0');
			return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
		}

		// Write a live value; when it changed, pop the value and pulse its panel (never on the first paint).
		function setv(node, text, box) {
			text = String(text);
			if (node.textContent === text) return false;
			node.textContent = text;
			if (!R.first) {
				restart(node, 'cl-pop');
				if (box) restart(box, 'cl-hit');
			}
			return true;
		}

		// Stage status change -> node look + one-shot effects + edge lock/flow.
		function moveCrystals(st, log) {
			defs.forEach((d) => {
				const n = N[d.id];
				const s = st[d.id];
				if (!n || n.status === s) return;
				n.status = s;
				n.g.setAttribute('data-status', s);
				n.halo.setAttribute('fill', 'url(#cl-hg-' + (HALO[s] ? s : 'idle') + ')');
				n.glyph.textContent = GLYPH[s] || GLYPH.idle;
				if (R.first) return;
				restart(n.g, 'is-change');
				if (s === 'done') {
					bloom(n);
					restart(n.g, 'is-pop');
					n.neighbors.forEach((o) => restart(o.g, 'is-react'));
				} else if (s === 'fail') {
					fracture(n);
					restart(n.g, 'is-shake');
					n.neighbors.forEach((o) => restart(o.g, 'is-react'));
				} else if (s === 'wip' || s === 'risk') {
					ping(n);
					n.neighbors.forEach((o) => restart(o.g, 'is-react'));
				}
			});
			EDGES.forEach((e) => {
				const s = edgeStatus(N[e.a].status, N[e.b].status);
				if (s === e.status) return;
				e.status = s;
				e.g.setAttribute('data-status', s);
				if (R.first) return;
				if (s === 'done') restart(e.g, 'is-lock');
				else if (s === 'fail') restart(e.g, 'is-hit');
				else if (s === 'wip') restart(e.g, 'is-grow');
			});
			// A new log line pings the crystal it belongs to, even when that stage's status did not change.
			const last = log[log.length - 1];
			const key = log.length + '|' + (last ? (last.n != null ? last.n : '') + (last.stage || '') : '');
			if (key !== R.logKey) {
				if (!R.first && last && last.stage && N[last.stage]) {
					ping(N[last.stage]);
					restart(N[last.stage].g, 'is-ping');
				}
				R.logKey = key;
			}
		}

		function render() {
			const m = model();
			const log = m.log || [];
			const total = defs.length;
			const st = {};
			const bad = { fail: [], risk: [] };
			let done = 0;
			defs.forEach((d, i) => {
				st[d.id] = statusOf(d.id, m);
				if (st[d.id] === 'done') done++;
				if (bad[st[d.id]]) bad[st[d.id]].push(d.id);
				const tk = E.ticks[i];
				if (tk && tk.getAttribute('data-status') !== st[d.id]) {
					tk.setAttribute('data-status', st[d.id]);
					if (!R.first) restart(tk, 'cl-tk-pop');
				}
			});
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			const ratio = pct(done, total);
			moveCrystals(st, log);

			setv(E.confirmed, done, E.ov);
			setv(E.of, '/ ' + total);
			setv(E.sub, 'Confirmed ' + done + ' of ' + total + (m.host ? ' · ' + m.host : ''), E.ov);
			setv(E.passN, done, E.pass);
			setv(E.passP, '(' + ratio + '%)');
			setv(E.failN, bad.fail.length, E.fail);
			setv(E.failP, '(' + pct(bad.fail.length, total) + '%)');
			setv(E.state, growthWord(m, done, total), E.grow);
			E.fill.style.width = ratio + '%';
			setv(E.gp, ratio + '%', E.grow);
			setv(E.ipct, ratio + '%', E.integ);
			E.ifill.style.width = ratio + '%';
			setv(
				E.icap,
				'Confirmed ' +
					done +
					' of ' +
					total +
					' stages' +
					(bad.fail.length ? ' · ' + bad.fail.length + ' failed' : '') +
					'.',
				E.integ
			);
			setv(E.hlive, m.host || 'waiting', E.hlive);
			setv(E.hthru, log.length + ' total', E.hthruBox);
			setv(E.hsys, String(m.run || 'idle').toUpperCase(), E.hsysBox);

			E.feed.forEach((f, i) => {
				const row = log[log.length - 1 - i];
				const fh = H.feed[i];
				if (fh) {
					fh.disabled = !row || !row.stage;
					if (row && row.stage) {
						fh.setAttribute('data-id', row.stage);
						fh.setAttribute('aria-label', (labelOf[row.stage] || row.stage) + ' log');
					} else fh.setAttribute('data-id', '');
				}
				f.box.classList.toggle('is-empty', !row);
				if (!row) {
					f.key = '';
					return;
				}
				let v = 'LOG';
				if (row.stage) v = VERDICT[st[row.stage]] || 'LOG';
				else if (row.status) v = VERDICT[row.status] || 'LOG';
				const key = (row.n != null ? row.n : '') + '|' + (row.stage || '') + '|' + v + '|' + (row.time || '');
				if (key !== f.key) {
					f.key = key;
					if (!R.first) {
						f.box.style.setProperty('--i', i);
						restart(f.box, 'cl-feed-in');
					}
				}
				f.gem.setAttribute('data-v', v);
				f.gem.firstChild.textContent = v === 'FAIL' ? '✕' : v === 'PASS' ? '✓' : '•';
				f.title.textContent =
					'Crystal #' + (row.n != null ? row.n : '—') + (row.stage ? ' · ' + (labelOf[row.stage] || row.stage) : '');
				f.verdict.textContent = v;
				f.verdict.setAttribute('data-v', v);
				f.ago.textContent = ago(row, log);
			});

			let complete = 0;
			const gems = E.gems.children;
			ACTS.forEach((a, i) => {
				const ids = a.stages.filter((id) => st[id]);
				const n = ids.filter((id) => st[id] === 'done').length;
				let best = 'idle';
				ids.forEach((id) => {
					if (PRIORITY[st[id]] > PRIORITY[best]) best = st[id];
				});
				const ok = ids.length > 0 && n === ids.length;
				if (ok) complete++;
				const gs = ok ? 'done' : best;
				if (gems[i].getAttribute('data-status') !== gs) {
					gems[i].setAttribute('data-status', gs);
					if (!R.first) restart(gems[i], 'cl-d-pop');
				}
			});
			setv(E.level, 'LEVEL ' + complete + ' / ' + ACTS.length, E.depth);
			setv(E.stages, 'STAGES ' + done + ' / ' + total, E.depth);
			setv(E.stamp, 'UTC ' + stamp(log));

			const sel = R.selected;
			let actStages = null;
			if (sel && sel.indexOf('act:') === 0) {
				const act = ACTS.find((a) => 'act:' + a.id === sel);
				if (act) actStages = act.stages;
			}
			defs.forEach((d) => {
				const n = N[d.id];
				if (n) n.g.classList.toggle('is-on', d.id === sel || !!(actStages && actStages.indexOf(d.id) >= 0));
			});
			Object.keys(H.node).forEach((id) => {
				H.node[id].classList.toggle('is-on', id === sel);
			});
			H.act.forEach((h, i) => {
				h.classList.toggle('is-on', sel === 'act:' + ACTS[i].id);
			});
			H.feed.forEach((h) => {
				const sid = h.getAttribute('data-id');
				h.classList.toggle('is-on', !!sid && sid === sel);
			});

			if (sel) {
				let kind = 'inspect';
				let title = '';
				let line = '';
				if (actStages) {
					const act = ACTS.find((a) => 'act:' + a.id === sel);
					let best = 'idle';
					actStages.forEach((id) => {
						if (PRIORITY[st[id]] > PRIORITY[best]) best = st[id];
					});
					for (let i = log.length - 1; i >= 0 && !line; i--) {
						if (actStages.indexOf(log[i].stage) >= 0) line = String(log[i].text || log[i].raw || '');
					}
					kind = best === 'fail' ? 'fail' : best === 'risk' ? 'risk' : 'inspect';
					title = (act ? act.label : sel.slice(4)).toUpperCase() + ' · ' + (STATUS_WORD[best] || best).toUpperCase();
				} else if (st[sel]) {
					const s = st[sel];
					line = lastLogLine(sel, log);
					kind = s === 'fail' ? 'fail' : s === 'risk' ? 'risk' : 'inspect';
					title = (labelOf[sel] || sel).toUpperCase() + ' · ' + (STATUS_WORD[s] || s).toUpperCase();
				}
				E.callout.hidden = !title;
				E.callout.classList.add('is-inspect');
				place(E.callout, [BOX.callout[0] - 40, BOX.callout[1] - 28, BOX.callout[2] + 80, 44]);
				if (title) {
					E.callout.setAttribute('data-kind', kind);
					setv(E.callout, title + (line ? ': ' + line : ''));
				}
			} else {
				E.callout.classList.remove('is-inspect');
				place(E.callout, BOX.callout);
				const problem = bad.fail.length ? bad.fail[0] : bad.risk[0];
				E.callout.hidden = !problem;
				if (problem) {
					let line = '';
					for (let i = log.length - 1; i >= 0 && !line; i--)
						if (log[i].stage === problem) line = String(log[i].text || log[i].raw || '');
					E.callout.setAttribute('data-kind', bad.fail.length ? 'fail' : 'risk');
					setv(
						E.callout,
						(bad.fail.length ? 'FAIL' : 'RISK') + ' · ' + (labelOf[problem] || problem) + (line ? ': ' + line : '')
					);
				}
			}
			root.classList.toggle('freeze', stopped);
			root.classList.toggle('has-fail', bad.fail.length > 0);
			root.setAttribute('data-run', m.run || 'idle');
			R.snap = {
				statuses: st,
				confirmed: done,
				total: total,
				integrity: ratio,
				failed: bad.fail.slice(),
				risks: bad.risk.slice(),
				levels: complete,
				frozen: stopped,
				host: m.host || '',
				nodes: Object.keys(N).length,
				edges: EDGES.length,
				reducedMotion: R.rm,
				selected: R.selected,
			};
			R.first = false;
		}

		// One-shot classes come off when their animation ends, so the ambient loops underneath resume.
		const ONE_SHOT = ['cl-pop', 'cl-hit', 'cl-tk-pop', 'cl-d-pop', 'cl-feed-in'];
		root.addEventListener('animationend', (ev) => {
			const t = ev.target;
			if (t && t.classList) ONE_SHOT.forEach((c) => t.classList.contains(c) && t.classList.remove(c));
		});

		wrap.appendChild(root);
		render();

		return {
			sync() {
				if (!R.destroyed) render();
			},
			destroy() {
				R.destroyed = true;
				ov.removeEventListener('click', onClick);
				ov.removeEventListener('keydown', onKey);
				R.timers.forEach(clearTimeout);
				R.timers = [];
				if (R.mq && R.mq.removeEventListener) R.mq.removeEventListener('change', R.onMq);
				if (root.parentNode) root.parentNode.removeChild(root);
				if (R.link && R.link.parentNode) R.link.parentNode.removeChild(R.link);
				live = null;
			},
			snapshot() {
				render();
				return R.snap;
			},
		};
	}

	window.ReviewLattice = {
		acts: ACTS.map((a) => ({ id: a.id, label: a.label, stages: a.stages.slice() })),
		mount(wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(wrap, getModel, opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null));
			return live;
		},
		sync() {
			if (live) live.sync();
		},
		destroy() {
			if (live) live.destroy();
		},
		snapshot() {
			return live ? live.snapshot() : null;
		},
	};
})();
