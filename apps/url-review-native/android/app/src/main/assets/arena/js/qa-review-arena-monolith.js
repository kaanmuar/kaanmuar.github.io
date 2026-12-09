/* Monolith Stack (B2, motion model v8). The design JPG stays as the BACKGROUND chrome (header, rail, footer);
   its baked static tower is hidden by a feathered "void" so the centre starts EMPTY.
   Layers are glass slabs in a CSS 3D stack: a slab FALLS in when its first stage leaves idle, the red RISK slab
   slides onto the top while any fail/risk exists, and a click spreads the stack and opens one slab's details.
   FACTS only: every number is a count of stage statuses / log lines the model already holds.
   Entry: ReviewMonolith.mount(wrap, getModel|api, opts) -> { sync(), destroy(), snapshot() }. Grid: 1024x576. */
(function () {
	'use strict';

	const PLATE = 'assets/review-arena/v4-design/monolith.jpg?v=20261208k';
	const GW = 1024;
	const GH = 576;

	// Design-grid boxes. HEAD/FOOT patches hide the plate's fake clock and refresh numbers (tiny PNG of the surrounding colour, smoothed).
	const HEAD = { box: [852, 19, 156, 60], bg: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAR0lEQVR4ASyMAQ7AMAgCgWq7/3/YMToTPM0Z1fuZ2meqz6zeiaqHSY0owQ0kQcj5+E9jigtMLH0E+CBEyt7CX8grjAjy7i8AAAD//2522KgAAAAGSURBVAMAFl8Jtlcwp1AAAAAASUVORK5CYII=' };
	const FOOT = { box: [20, 537, 350, 16], bg: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAASUlEQVR4AUyK2w7AIAxCXTeNU+Oyy///Kis8qA2cAKntR0JMJ2KuyKWjtBu1P+4X7fpgYTl4RnC6PEp6YN8IWvOEgSOtbQQ14gcAAP//2+o3RQAAAAZJREFUAwBa/BP9DO/BLwAAAABJRU5ErkJggg==' };
	const CONF = [20, 93, 150, 24]; // left chrome: Confirmed N of M (under the plate's QA-LAB ENVIRONMENT chip)
	// Where the baked tower sits (hidden). Left/top kept clear of the plate title, right/bottom clear of header + footer text.
	// The baked red risk slab pokes out to the right (x 700-940), so the void reaches there too.
	const VOID = [[292, 10], [800, 10], [800, 104], [978, 104], [978, 448], [800, 448], [800, 536], [250, 536], [136, 500], [136, 420], [194, 112], [262, 66]];
	const SCENE = [140, 22, 650, 514]; // box the 3D stack lives in (grid units)

	// Stack geometry, all in grid units (1u = 1/1024 of the overlay width).
	const W = 500; // slab width
	const D = 160; // slab depth (front-back)
	const RX = 42; // stack tilt toward the viewer, degrees
	const SIN = Math.sin((RX * Math.PI) / 180);
	const COS = Math.cos((RX * Math.PI) / 180);
	const AVAIL = 425; // screen height budget above the stack's front edge
	const GAP_MAX = 96;
	const GAP_MIN = 58;

	const ICONS = {
		network: '<circle cx="12" cy="5.5" r="2.4"/><circle cx="5.5" cy="17.5" r="2.4"/><circle cx="18.5" cy="17.5" r="2.4"/><path d="M11 7.7L6.6 15.3M13 7.7l4.4 7.6M8 17.5h8"/>',
		structure: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
		security: '<path d="M12 3l7 3v5.4c0 4.4-3 7.8-7 9.6-4-1.8-7-5.2-7-9.6V6z"/><rect x="9.2" y="11" width="5.6" height="4.4" rx=".8"/><path d="M10.4 11V9.8a1.6 1.6 0 0 1 3.2 0V11"/>',
		experience: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M8 20h8M12 16.5V20M7 12l3-3 2.5 2.5L17 8"/>',
		trust: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18"/>',
		verdict: '<circle cx="12" cy="12" r="9"/><path d="M7.8 12.6l3 3 5.6-6.4"/>',
		risk: '<path d="M12 3.4l10 17.6H2z"/><path d="M12 10v5M12 17.8v.4"/>',
	};

	const LAYERS = [
		{ id: 'network', title: 'Network Layer', stages: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'structure', title: 'Structure Layer', stages: ['robots', 'crawl', 'pages'] },
		{ id: 'security', title: 'Security Layer', stages: ['security', 'blocklist', 'malware', 'webrisk'] },
		{ id: 'experience', title: 'Experience Layer', stages: ['browser', 'lighthouse', 'axe', 'a11y'] },
		{ id: 'trust', title: 'Trust Layer', stages: ['lookalike', 'wordpress', 'mail', 'cases'] },
		{ id: 'verdict', title: 'Sign-off Layer', icon: 'verdict', stages: ['sign', 'score', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Checking', done: 'Confirmed', part: 'Partly confirmed', risk: 'Needs a look', fail: 'Failed', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
	const PRIORITY = { fail: 5, wip: 4, risk: 3, done: 2, idle: 1, skip: 0 };
	const VERSION = 'M8.0.0';
	const LEAVE_MS = 560;
	let live = null;

	function el(tag, cls, text) {
		const n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
	}

	function icon(key) {
		const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		s.setAttribute('viewBox', '0 0 24 24');
		s.setAttribute('class', 'mo-ico');
		s.setAttribute('aria-hidden', 'true');
		s.innerHTML = ICONS[key] || ICONS.network;
		return s;
	}

	function place(node, r) {
		node.style.left = (r[0] / GW) * 100 + '%';
		node.style.top = (r[1] / GH) * 100 + '%';
		node.style.width = (r[2] / GW) * 100 + '%';
		node.style.height = (r[3] / GH) * 100 + '%';
		return node;
	}

	function clipOf(poly) {
		return 'polygon(' + poly.map((p) => (p[0] / GW) * 100 + '% ' + (p[1] / GH) * 100 + '%').join(',') + ')';
	}

	// Re-fire a one-shot CSS animation class.
	function kick(node, cls, all) {
		(all || []).forEach((c) => node.classList.remove(c));
		node.classList.remove(cls);
		void node.offsetWidth;
		node.classList.add(cls);
	}

	// Set text; when it changed, bump the chrome item so the update reads as live.
	function setText(node, text, bumpNode) {
		if (node.textContent === text) return false;
		node.textContent = text;
		if (bumpNode) kick(bumpNode, 'mo-bump');
		return true;
	}

	function utcStamp(log) {
		const t = log && log.length && log[log.length - 1].time ? String(log[log.length - 1].time).replace(/^\[|\]$/g, '') : '';
		if (t) return t + ' UTC';
		const d = new Date();
		const p = (n) => String(n).padStart(2, '0');
		return p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + ' UTC';
	}

	function utcDate() {
		const d = new Date();
		return ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
	}

	function create(wrap, source, opts) {
		const api = typeof source === 'function' ? { model: source } : source || {};
		const model = () => (api.model ? api.model() : {}) || {};
		const facts = window.ReviewArenaFacts || {};
		const defs = (api.stages || facts.STAGES || Object.keys(model().stages || {}).map((id) => ({ id: id }))).map((s) => ({ id: s.id, label: s.label || s.id }));
		const labelOf = {};
		const layerOf = {};
		defs.forEach((d) => (labelOf[d.id] = d.label));
		LAYERS.forEach((l) => l.stages.forEach((id) => (layerOf[id] = l)));
		const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
		const reduced = () => !!(motionQuery && motionQuery.matches);
		const R = {
			destroyed: false,
			seen: 0,
			last: {},
			lastBy: {},
			issues: [],
			link: null,
			lastLogN: 0,
			lastRender: 0,
			order: [], // layer ids in the order they first left idle (bottom -> top)
			slabs: {}, // id -> slab record
			riskOn: false,
			sel: null,
			snap: null,
			timers: [],
		};

		if (!document.querySelector('link[data-ra-monolith]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || api.css || 'css/qa-review-arena-monolith.css';
			R.link.setAttribute('data-ra-monolith', '1');
			document.head.appendChild(R.link);
		}

		const root = el('section', 'mo-root');
		root.setAttribute('aria-label', 'Monolith stack live review');
		const plate = el('img', 'mo-plate');
		plate.src = (opts && opts.plate) || api.plate || PLATE;
		plate.alt = '';
		plate.draggable = false;
		const ov = el('div', 'mo-ov');
		root.appendChild(plate);
		root.appendChild(ov);

		// 1) Void: hides the baked tower so the centre starts empty. Blurred wrapper feathers the polygon edge into the plate.
		const voidWrap = el('div', 'mo-void');
		voidWrap.appendChild(el('div', 'mo-void-i')).style.clipPath = clipOf(VOID);
		ov.appendChild(voidWrap);

		// 2) Chrome patches (fake clock / refresh numbers) then live chrome.
		function patch(spec, bg) {
			const n = el('div', 'mo-patch');
			n.style.background = 'url(' + bg + ') 0 0 / 100% 100%';
			ov.appendChild(place(n, spec));
		}
		patch(HEAD.box, HEAD.bg);
		patch(FOOT.box, FOOT.bg);

		const head = place(el('div', 'mo-head'), HEAD.box);
		const badge = el('div', 'mo-live');
		badge.appendChild(el('b', null, 'LIVE'));
		const hostEl = el('span', 'mo-host');
		badge.appendChild(hostEl);
		badge.appendChild(el('i', 'mo-dot'));
		const clock = el('div', 'mo-clock');
		const date = el('div', 'mo-date');
		head.appendChild(badge);
		head.appendChild(clock);
		head.appendChild(date);
		ov.appendChild(head);

		const conf = place(el('div', 'mo-conf'), CONF);
		conf.setAttribute('role', 'status');
		const confK = el('span', 'mo-conf-k', 'Confirmed');
		const confV = el('b', 'mo-conf-v');
		const confRun = el('i', 'mo-conf-run');
		conf.appendChild(confK);
		conf.appendChild(confV);
		conf.appendChild(confRun);
		ov.appendChild(conf);

		const foot = place(el('div', 'mo-foot'), FOOT.box);
		const footEl = el('span');
		foot.appendChild(footEl);
		ov.appendChild(foot);

		// 3) Scene: perspective box holding the tilted stack.
		const scene = place(el('div', 'mo-scene'), SCENE);
		const stack = el('div', 'mo-stack');
		stack.style.setProperty('--w', W);
		stack.style.setProperty('--d', D);
		stack.style.setProperty('--rx', RX + 'deg');
		const floor = el('div', 'mo-floor');
		const idleNote = el('div', 'mo-idle', 'Layers drop in as checks start');
		stack.appendChild(floor);
		scene.appendChild(stack);
		scene.appendChild(idleNote);
		ov.appendChild(scene);

		// ---------------------------------------------------------------- slabs
		function row(parent, cls) {
			const r = el('div', cls);
			parent.appendChild(r);
			return r;
		}

		function buildSlab(meta, isRisk) {
			const id = isRisk ? 'risk' : meta.id;
			const slab = el('div', 'mo-slab' + (isRisk ? ' mo-slab-risk' : ''));
			slab.setAttribute('data-layer', id);
			slab.setAttribute('role', 'button');
			slab.setAttribute('tabindex', '0');
			slab.setAttribute('aria-expanded', 'false');
			const fall = el('div', 'mo-fall');
			const face = el('div', 'mo-face');
			const rec = { id: id, risk: isRisk, meta: meta, slab: slab, fall: fall, face: face, status: '', leaving: false, chips: {}, rows: {}, z: 0 };

			const top = row(face, 'mo-top');
			const ic = el('span', 'mo-ic');
			ic.appendChild(icon(isRisk ? 'risk' : meta.icon || meta.id));
			const tt = el('div', 'mo-tt');
			rec.title = el('b', 'mo-title', isRisk ? 'Risk Layer' : meta.title);
			rec.sub = el('span', 'mo-sub');
			tt.appendChild(rec.title);
			tt.appendChild(rec.sub);
			rec.state = el('span', 'mo-state');
			rec.stateDot = el('i', 'mo-sdot');
			rec.stateTx = el('span', 'mo-stx');
			rec.state.appendChild(rec.stateDot);
			rec.state.appendChild(rec.stateTx);
			top.appendChild(ic);
			top.appendChild(tt);
			top.appendChild(rec.state);

			if (isRisk) {
				rec.list = row(face, 'mo-issues');
				rec.kn = row(face, 'mo-kn');
			} else {
				rec.chipsEl = row(face, 'mo-chips');
				meta.stages.forEach((sid) => {
					if (!labelOf[sid]) return;
					const c = el('span', 'mo-chip');
					c.appendChild(el('i', 'mo-cdot'));
					c.appendChild(el('span', null, labelOf[sid]));
					c.setAttribute('data-status', 'idle');
					rec.chips[sid] = c;
					rec.chipsEl.appendChild(c);
				});
				const foot2 = row(face, 'mo-last-row');
				rec.last = el('span', 'mo-last');
				rec.kn = el('b', 'mo-kn-v');
				foot2.appendChild(rec.last);
				foot2.appendChild(rec.kn);
				rec.detail = row(face, 'mo-detail');
				meta.stages.forEach((sid) => {
					if (!labelOf[sid]) return;
					const r = el('div', 'mo-dr');
					const dot = el('i', 'mo-cdot');
					const k = el('span', 'mo-dk', labelOf[sid]);
					const s = el('span', 'mo-ds');
					const t = el('span', 'mo-dt');
					r.appendChild(dot);
					r.appendChild(k);
					r.appendChild(s);
					r.appendChild(t);
					r.setAttribute('data-status', 'idle');
					rec.rows[sid] = { r: r, s: s, t: t };
					rec.detail.appendChild(r);
				});
			}
			fall.appendChild(face);
			slab.appendChild(fall);
			return rec;
		}

		function enter(rec, delay) {
			rec.slab.style.setProperty('--i', delay || 0);
			// Reduced motion: skip fall/slide classes (animationend never fires → stuck is-drop).
			if (!reduced()) {
				rec.slab.classList.add(rec.risk ? 'is-slide' : 'is-drop');
				// Entry classes only drive the one-shot fall/slide; drop them when it ends so later status changes don't replay it.
				rec.fall.addEventListener('animationend', (e) => {
					if (e.target === rec.fall) rec.slab.classList.remove('is-slide', 'is-drop');
				});
			}
			stack.appendChild(rec.slab);
			R.slabs[rec.id] = rec;
		}

		function removeSlab(rec) {
			if (rec.slab.parentNode) rec.slab.parentNode.removeChild(rec.slab);
			if (R.slabs[rec.id] === rec) delete R.slabs[rec.id];
		}

		function leave(rec) {
			if (rec.leaving) return;
			rec.leaving = true;
			if (R.sel === rec.id) R.sel = null;
			if (reduced()) return removeSlab(rec);
			rec.slab.classList.remove('is-slide', 'is-drop');
			rec.slab.classList.add('is-out');
			R.timers.push(setTimeout(() => rec.leaving && removeSlab(rec), LEAVE_MS));
		}

		function clearAll() {
			Object.keys(R.slabs).forEach((id) => removeSlab(R.slabs[id]));
			R.order = [];
			R.sel = null;
			R.riskOn = false;
		}

		// ---------------------------------------------------------------- facts
		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			return STATUS_WORD[raw] ? raw : 'idle';
		}

		function track(m) {
			const log = m.log || [];
			if (log.length && log[log.length - 1].n < R.seen) {
				R.seen = 0;
				R.last = {};
				R.lastBy = {};
				R.issues = [];
			}
			for (let i = 0; i < log.length; i++) {
				const r = log[i];
				if (r.n <= R.seen) continue;
				R.seen = r.n;
				const text = String(r.text || r.raw || '');
				if (r.status === 'fail' || r.status === 'risk' || r.anomaly) {
					R.issues.push({ n: r.n, stage: r.stage || '', text: text, status: r.status === 'fail' ? 'fail' : 'risk', time: r.time || '' });
					if (R.issues.length > 120) R.issues.shift();
				}
				if (!r.stage) continue;
				R.last[r.stage] = text;
				if (layerOf[r.stage]) R.lastBy[layerOf[r.stage].id] = text;
			}
		}

		function snippet(t, n) {
			t = String(t || '');
			return t.length > n ? t.slice(0, n - 1) + '\u2026' : t;
		}

		function layerStatus(l, st) {
			const ids = l.stages.filter((id) => st[id]);
			let best = 'idle';
			let n = 0;
			let active = false;
			ids.forEach((id) => {
				if (st[id] === 'done') n++;
				if (st[id] !== 'idle' && st[id] !== 'skip') active = true;
				if (PRIORITY[st[id]] > PRIORITY[best]) best = st[id];
			});
			if (ids.length && n === ids.length) best = 'done';
			else if (best === 'done') best = 'part';
			return { status: best, n: n, total: ids.length, active: active };
		}

		function updateLayer(rec, info, st) {
			const prev = rec.status;
			rec.status = info.status;
			rec.slab.setAttribute('data-status', info.status);
			if (prev && prev !== info.status) {
				const oneShots = ['mo-settle', 'mo-shake', 'mo-flash'];
				if (info.status === 'done') kick(rec.face, 'mo-settle', oneShots);
				else if (info.status === 'fail') kick(rec.face, 'mo-shake', oneShots);
				else if (info.status === 'risk') kick(rec.face, 'mo-flash', oneShots);
			}
			setText(rec.stateTx, STATUS_WORD[info.status]);
			setText(rec.sub, info.n + ' of ' + info.total + ' confirmed');
			if (setText(rec.kn, info.n + ' / ' + info.total)) kick(rec.kn, 'mo-bump');
			const lastText = R.lastBy[rec.id];
			if (setText(rec.last, lastText ? snippet(lastText, 74) : 'Awaiting signal')) kick(rec.last, 'mo-tick');
			Object.keys(rec.chips).forEach((sid) => {
				const c = rec.chips[sid];
				const s = st[sid] || 'idle';
				if (c.getAttribute('data-status') !== s) {
					c.setAttribute('data-status', s);
					kick(c, 'mo-bump');
				}
				const dr = rec.rows[sid];
				if (dr) {
					dr.r.setAttribute('data-status', s);
					setText(dr.s, STATUS_WORD[s]);
					setText(dr.t, R.last[sid] ? snippet(R.last[sid], 64) : '');
				}
			});
		}

		function updateRisk(rec, bad) {
			const status = bad.fail.length ? 'fail' : 'risk';
			const prev = rec.status;
			rec.status = status;
			rec.slab.setAttribute('data-status', status);
			if (prev && prev !== status) kick(rec.face, status === 'fail' ? 'mo-shake' : 'mo-flash', ['mo-shake', 'mo-flash']);
			setText(rec.stateTx, STATUS_WORD[status]);
			setText(rec.sub, 'Exposure \u00b7 Failures \u00b7 Open questions');
			if (setText(rec.kn, 'Failed ' + bad.fail.length + '  \u00b7  Needs a look ' + bad.risk.length)) kick(rec.kn, 'mo-bump');
			const badIds = {};
			bad.fail.concat(bad.risk).forEach((id) => (badIds[id] = true));
			const lines = [];
			const covered = {};
			R.issues.forEach((it) => {
				if (it.stage && !badIds[it.stage]) return;
				if (it.stage) covered[it.stage] = true;
				lines.push(it);
			});
			bad.fail.concat(bad.risk).forEach((id) => {
				if (covered[id]) return;
				lines.push({ n: 1e9, stage: id, text: R.last[id] || (labelOf[id] || id), status: bad.fail.indexOf(id) >= 0 ? 'fail' : 'risk', time: '' });
			});
			const open = R.sel === rec.id;
			const shown = open ? lines : lines.slice(-6);
			const key = shown.map((l) => l.n + l.status + l.text).join('|') + (open ? '+' : '') + lines.length;
			if (rec.listKey !== key) {
				rec.listKey = key;
				rec.list.textContent = '';
				if (!open && lines.length > shown.length) rec.list.appendChild(el('div', 'mo-more', '+' + (lines.length - shown.length) + ' earlier'));
				shown.forEach((l, i) => {
					const r = el('div', 'mo-issue');
					r.setAttribute('data-status', l.status);
					if (i === shown.length - 1) r.classList.add('is-new');
					r.appendChild(el('i', 'mo-cdot'));
					r.appendChild(el('b', null, l.stage ? labelOf[l.stage] || l.stage : 'Run'));
					r.appendChild(el('span', null, open ? l.text : snippet(l.text, 62)));
					rec.list.appendChild(r);
				});
			}
		}

		// ---------------------------------------------------------------- layout
		function layout() {
			const ids = R.order.filter((id) => R.slabs[id] && !R.slabs[id].leaving);
			if (R.riskOn && R.slabs.risk && !R.slabs.risk.leaving) ids.push('risk');
			const n = ids.length;
			const k = R.sel ? ids.indexOf(R.sel) : -1;
			const spread = k >= 0;
			root.classList.toggle('is-spread', spread);
			root.classList.toggle('has-layers', n > 0);
			idleNote.classList.toggle('is-hidden', n > 0);
			if (!n) return;
			let gap = n > 1 ? Math.min(GAP_MAX, (AVAIL - D * COS) / ((n - 1) * SIN)) : GAP_MAX;
			gap = Math.max(GAP_MIN, gap);
			const pad = spread ? (n > 5 ? 8 : 20) : 0;
			const ex = spread && k < n - 1 ? (D * COS) / SIN * 0.9 : 0;
			let ztop = 0;
			ids.forEach((id, i) => {
				const rec = R.slabs[id];
				const z = i * (gap + pad) + (spread && i > k ? ex : 0) + (i === k ? 14 : 0);
				const y = spread ? (i === k ? 22 : ((n - 1) / 2 - i) * 4) : 0;
				rec.z = z;
				ztop = Math.max(ztop, z);
				rec.slab.style.setProperty('--z', z.toFixed(1));
				rec.slab.style.setProperty('--y', y.toFixed(1));
				rec.slab.classList.toggle('is-sel', i === k);
				rec.slab.classList.toggle('is-dim', spread && i !== k);
				rec.slab.setAttribute('aria-expanded', i === k ? 'true' : 'false');
				rec.slab.style.zIndex = String(i + 1 + (i === k ? 50 : 0));
			});
			const total = ztop * SIN + D * COS;
			stack.style.setProperty('--s', Math.min(1, (spread ? AVAIL * 1.06 : AVAIL) / total).toFixed(3));
			floor.style.setProperty('--k', Math.min(1, n / 6).toFixed(2));
		}

		// ---------------------------------------------------------------- render
		function render() {
			const m = model();
			track(m);
			const log = m.log || [];
			const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
			if (log.length !== R.lastLogN) {
				R.lastLogN = log.length;
				R.lastRender = now;
			}
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			const st = {};
			let done = 0;
			const bad = { fail: [], risk: [] };
			defs.forEach((d) => {
				st[d.id] = statusOf(d.id, m);
				if (st[d.id] === 'done') done++;
				if (bad[st[d.id]]) bad[st[d.id]].push(d.id);
			});

			// New run (everything back to idle): clear the stack so the centre starts empty again.
			const anyActive = defs.some((d) => st[d.id] !== 'idle');
			if (!anyActive && (R.order.length || R.slabs.risk)) clearAll();

			// Falling layers: first stage to leave idle drops the slab in.
			const entering = [];
			const infos = {};
			LAYERS.forEach((l) => {
				infos[l.id] = layerStatus(l, st);
				if (infos[l.id].active && R.order.indexOf(l.id) < 0) entering.push(l);
			});
			entering.forEach((l, i) => {
				R.order.push(l.id);
				const rec = buildSlab(l, false);
				enter(rec, entering.length > 1 ? i : 0);
			});

			R.order.forEach((id) => {
				const rec = R.slabs[id];
				if (rec) updateLayer(rec, infos[id], st);
			});

			// Risk layer: slides onto the top while any fail/risk exists, slides out when none.
			const hasRisk = bad.fail.length + bad.risk.length > 0;
			if (hasRisk) {
				let rr = R.slabs.risk;
				if (!rr || rr.leaving) {
					if (rr) removeSlab(rr);
					rr = buildSlab({ stages: [] }, true);
					enter(rr, 0);
				}
				R.riskOn = true;
				updateRisk(rr, bad);
			} else if (R.slabs.risk && !R.slabs.risk.leaving) {
				R.riskOn = false;
				leave(R.slabs.risk);
			} else {
				R.riskOn = false;
			}
			if (R.sel && (!R.slabs[R.sel] || R.slabs[R.sel].leaving)) R.sel = null;
			layout();

			setText(hostEl, m.host ? ' \u00b7 ' + m.host : '', badge);
			setText(clock, utcStamp(log), clock);
			setText(date, utcDate());
			setText(confV, done + ' of ' + defs.length, conf);
			setText(confRun, RUN_WORD[m.run] || RUN_WORD.idle);
			const sec = R.lastRender ? Math.max(0, (now - R.lastRender) / 1000) : -1;
			const refresh = sec < 0 ? '\u2014' : sec < 1 ? 'NOW' : sec.toFixed(1) + 'S';
			footEl.textContent = 'ENVIRONMENT ISOLATED  \u2022  DATA REFRESH ' + refresh + '  \u2022  VERSION ' + VERSION;
			foot.classList.toggle('is-now', refresh === 'NOW');
			root.classList.toggle('freeze', stopped);
			root.setAttribute('data-run', m.run || 'idle');
			R.snap = {
				statuses: st,
				confirmed: done,
				total: defs.length,
				failed: bad.fail.slice(),
				risks: bad.risk.slice(),
				frozen: stopped,
				host: m.host || '',
				layers: R.order.filter((id) => R.slabs[id] && !R.slabs[id].leaving),
				riskVisible: !!(R.slabs.risk && !R.slabs.risk.leaving),
				expanded: R.sel,
			};
		}

		// ---------------------------------------------------------------- interaction
		function select(id) {
			R.sel = id && R.slabs[id] && !R.slabs[id].leaving ? id : null;
			if (R.slabs.risk) R.slabs.risk.listKey = null;
			render();
		}

		root.addEventListener('click', (e) => {
			const slab = e.target.closest ? e.target.closest('.mo-slab') : null;
			if (!slab) {
				if (R.sel) select(null);
				return;
			}
			const id = slab.getAttribute('data-layer');
			select(R.sel === id ? null : id);
		});
		root.addEventListener('keydown', (e) => {
			if (e.key === 'Escape' && R.sel) return select(null);
			const slab = e.target.closest ? e.target.closest('.mo-slab') : null;
			if (slab && (e.key === 'Enter' || e.key === ' ')) {
				e.preventDefault();
				const id = slab.getAttribute('data-layer');
				select(R.sel === id ? null : id);
			}
		});

		wrap.appendChild(root);
		render();

		return {
			sync() {
				if (!R.destroyed) render();
			},
			destroy() {
				R.destroyed = true;
				R.timers.forEach(clearTimeout);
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

	window.ReviewMonolith = {
		layers: LAYERS.map((l) => ({ id: l.id, stages: l.stages.slice() })),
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
