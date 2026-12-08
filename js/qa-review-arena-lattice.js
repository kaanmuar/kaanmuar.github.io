/* Crystal Lattice: central hex grid + SVG connections. Pure DOM/CSS (no WebGL). */
(function () {
	'use strict';

	const ACTS = [
		{ id: 'intake', label: 'Intake', stages: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'discover', label: 'Discover', stages: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', stages: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Growing', done: 'Confirmed', risk: 'Needs a look', fail: 'Fractured', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
	const SOFT_RE = /^Soft preview/;
	const CSS_DEFAULT = 'css/qa-review-arena-lattice.css';
	const GRID_COLS = 5;
	let live = null;

	function el(tag, cls, text) {
		const n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
	}

	function gridPos(index) {
		const row = Math.floor(index / GRID_COLS);
		const col = index % GRID_COLS;
		return { row: row + 1, col: col + 1 + (row % 2 ? 1 : 0) };
	}

	function create(wrap, source, opts) {
		const api = typeof source === 'function' ? { model: source } : source || {};
		const model = () => (api.model ? api.model() : {}) || {};
		const facts = window.ReviewArenaFacts || {};
		const defs = (api.stages || facts.STAGES || Object.keys(model().stages || {}).map((id) => ({ id: id }))).map((s) => ({
			id: s.id,
			label: s.label || s.id,
		}));
		const labelOf = {};
		defs.forEach((d) => (labelOf[d.id] = d.label));

		const R = {
			destroyed: false,
			selected: '',
			seen: 0,
			soft: false,
			last: {},
			crystals: {},
			sites: {},
			shown: {},
			link: null,
			linesScheduled: false,
			feedKey: '',
		};

		if (!document.querySelector('link[data-ra-lattice]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || (api.css) || CSS_DEFAULT;
			R.link.setAttribute('data-ra-lattice', '1');
			document.head.appendChild(R.link);
		}

		const root = el('section', 'cl-root');
		root.setAttribute('aria-label', 'Crystal Lattice live review');
		root.innerHTML =
			'<header class="cl-head"><span class="cl-run"></span><span class="cl-count" role="status"></span><span class="cl-soft" hidden>Soft preview</span></header>' +
			'<div class="cl-main">' +
			'<aside class="cl-overview" aria-label="Arena overview">' +
			'<h2 class="cl-overview-title">Arena overview</h2>' +
			'<p class="cl-overview-count" role="status"></p>' +
			'<ul class="cl-tally"><li class="cl-tally-pass"><span class="cl-tally-n" data-k="pass">0</span> pass</li>' +
			'<li class="cl-tally-risk"><span class="cl-tally-n" data-k="risk">0</span> risk</li>' +
			'<li class="cl-tally-fail"><span class="cl-tally-n" data-k="fail">0</span> fail</li></ul>' +
			'<nav class="cl-act-legend" aria-hidden="true"></nav>' +
			'</aside>' +
			'<div class="cl-arena"><svg class="cl-lines" aria-hidden="true"></svg><div class="cl-grid"></div></div>' +
			'<aside class="cl-feed" aria-label="Live feed"><h2 class="cl-feed-title">Live feed</h2><ol class="cl-feed-list"></ol></aside>' +
			'</div>' +
			'<aside class="cl-detail" aria-live="polite" hidden><b class="cl-d-name"></b><span class="cl-d-state"></span><p class="cl-d-line"></p></aside>';
		const E = {
			run: root.querySelector('.cl-run'),
			count: root.querySelector('.cl-count'),
			soft: root.querySelector('.cl-soft'),
			overviewCount: root.querySelector('.cl-overview-count'),
			tally: root.querySelectorAll('.cl-tally-n'),
			legend: root.querySelector('.cl-act-legend'),
			grid: root.querySelector('.cl-grid'),
			lines: root.querySelector('.cl-lines'),
			arena: root.querySelector('.cl-arena'),
			feedList: root.querySelector('.cl-feed-list'),
			name: root.querySelector('.cl-d-name'),
			state: root.querySelector('.cl-d-state'),
			line: root.querySelector('.cl-d-line'),
			detail: root.querySelector('.cl-detail'),
		};

		ACTS.forEach((a) => {
			if (!a.stages.length) return;
			E.legend.appendChild(el('span', 'cl-act-name', a.label));
		});

		const stageAct = {};
		ACTS.forEach((a) => a.stages.forEach((id) => (stageAct[id] = a.id)));
		defs.forEach((d) => {
			if (!stageAct[d.id]) stageAct[d.id] = 'verdict';
		});

		defs.forEach((d, i) => {
			const pos = gridPos(i);
			const site = el('div', 'cl-site');
			site.setAttribute('data-stage', d.id);
			site.setAttribute('data-act', stageAct[d.id] || 'verdict');
			site.style.gridRow = String(pos.row);
			site.style.gridColumn = String(pos.col);

			const b = el('button', 'cl-crystal');
			b.type = 'button';
			b.setAttribute('data-stage', d.id);
			b.setAttribute('data-status', 'idle');
			b.setAttribute('aria-pressed', 'false');
			b.appendChild(el('span', 'cl-c-body', ''));
			b.appendChild(el('span', 'cl-c-label', d.label));
			b.appendChild(el('span', 'cl-c-state', STATUS_WORD.idle));
			site.appendChild(b);
			E.grid.appendChild(site);
			R.crystals[d.id] = b;
			R.sites[d.id] = site;
		});

		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			return STATUS_WORD[raw] ? raw : 'idle';
		}

		function track(m) {
			const log = m.log || [];
			for (let i = 0; i < log.length; i++) {
				const row = log[i];
				if (row.n <= R.seen) continue;
				R.seen = row.n;
				if (row.stage) R.last[row.stage] = row.text || row.raw || '';
				if (SOFT_RE.test(row.raw || row.text || '')) R.soft = true;
			}
			if (log.length && log[log.length - 1].n < R.seen) {
				R.seen = 0;
				R.last = {};
				R.soft = false;
				track(m);
			}
		}

		function paintDetail(id, status) {
			if (!id) {
				E.detail.hidden = true;
				return;
			}
			E.detail.hidden = false;
			E.detail.setAttribute('data-status', status);
			E.name.textContent = labelOf[id] || id;
			E.state.textContent = STATUS_WORD[status];
			E.line.textContent = R.last[id] || 'No log line for this stage yet.';
		}

		function sealed(m) {
			return statusOf('sign', m) === 'done' && statusOf('save', m) === 'done';
		}

		function paintFeed(m) {
			const log = (m.log || []).slice(-5).reverse();
			const key = log.map((r) => r.n + ':' + (r.text || r.raw || '')).join('|');
			if (R.feedKey === key) return;
			R.feedKey = key;
			E.feedList.textContent = '';
			log.forEach((row) => {
				const li = el('li', 'cl-feed-row');
				const stg = row.stage || '';
				const st = stg ? statusOf(stg, m) : 'idle';
				li.appendChild(el('span', 'cl-feed-stage', labelOf[stg] || stg || 'Run'));
				const badge = el('span', 'cl-feed-badge', STATUS_WORD[st] || st);
				badge.setAttribute('data-status', st);
				li.appendChild(badge);
				li.appendChild(el('span', 'cl-feed-text', row.text || row.raw || ''));
				E.feedList.appendChild(li);
			});
		}

		function centerOf(elNode, relativeTo) {
			const a = elNode.getBoundingClientRect();
			const b = relativeTo.getBoundingClientRect();
			return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2 };
		}

		function paintLines() {
			if (!E.arena || !defs.length) return;
			const w = E.arena.clientWidth;
			const h = E.arena.clientHeight;
			if (w < 8 || h < 8) return;
			E.lines.setAttribute('width', String(w));
			E.lines.setAttribute('height', String(h));
			E.lines.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
			let svg = '';
			for (let i = 0; i < defs.length - 1; i++) {
				const a = R.sites[defs[i].id];
				const b = R.sites[defs[i + 1].id];
				if (!a || !b) continue;
				const ca = centerOf(a, E.arena);
				const cb = centerOf(b, E.arena);
				const mx = (ca.x + cb.x) / 2;
				const my = (ca.y + cb.y) / 2 - 12;
				svg +=
					'<path class="cl-line" d="M' +
					ca.x.toFixed(1) +
					',' +
					ca.y.toFixed(1) +
					' Q' +
					mx.toFixed(1) +
					',' +
					my.toFixed(1) +
					' ' +
					cb.x.toFixed(1) +
					',' +
					cb.y.toFixed(1) +
					'" />';
			}
			// organic cross-links every 4th node
			for (let i = 3; i < defs.length; i += 4) {
				const j = i + 2;
				if (j >= defs.length) continue;
				const a = R.sites[defs[i].id];
				const b = R.sites[defs[j].id];
				if (!a || !b) continue;
				const ca = centerOf(a, E.arena);
				const cb = centerOf(b, E.arena);
				svg +=
					'<path class="cl-line cl-line-weak" d="M' +
					ca.x.toFixed(1) +
					',' +
					ca.y.toFixed(1) +
					' L' +
					cb.x.toFixed(1) +
					',' +
					cb.y.toFixed(1) +
					'" />';
			}
			E.lines.innerHTML = svg;
		}

		function scheduleLines() {
			if (R.linesScheduled) return;
			R.linesScheduled = true;
			requestAnimationFrame(function () {
				R.linesScheduled = false;
				paintLines();
			});
		}

		function render() {
			const m = model();
			track(m);
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			let done = 0;
			let passN = 0;
			let riskN = 0;
			let failN = 0;

			defs.forEach((d) => {
				const s = statusOf(d.id, m);
				if (s === 'done') {
					done++;
					passN++;
				} else if (s === 'risk') riskN++;
				else if (s === 'fail') failN++;

				const b = R.crystals[d.id];
				if (!b) return;
				const softRest = R.soft && s === 'idle';
				const key = s + (softRest ? '+soft' : '');
				if (R.shown[d.id] !== key) {
					R.shown[d.id] = key;
					b.setAttribute('data-status', s);
					b.classList.toggle('cl-soft-rest', softRest);
					b.querySelector('.cl-c-state').textContent = softRest ? 'Iced' : STATUS_WORD[s];
				}
			});

			const tallyMap = { pass: passN, risk: riskN, fail: failN };
			E.tally.forEach((node) => {
				const k = node.getAttribute('data-k');
				node.textContent = String(tallyMap[k] != null ? tallyMap[k] : 0);
			});

			root.classList.toggle('freeze', stopped);
			root.classList.toggle('is-soft', R.soft);
			root.classList.toggle('cl-seal', sealed(m));
			root.setAttribute('data-run', m.run || 'idle');
			E.run.textContent = RUN_WORD[m.run] || RUN_WORD.idle;
			const countTxt = 'Confirmed ' + done + ' of ' + defs.length;
			E.count.textContent = countTxt;
			E.overviewCount.textContent = countTxt;
			E.soft.hidden = !R.soft;
			paintFeed(m);
			if (R.selected) paintDetail(R.selected, statusOf(R.selected, m));
			scheduleLines();
		}

		function onClick(e) {
			const b = e.target.closest && e.target.closest('.cl-crystal');
			if (!b || !root.contains(b)) return;
			const id = b.getAttribute('data-stage');
			R.selected = R.selected === id ? '' : id;
			defs.forEach((d) => R.crystals[d.id] && R.crystals[d.id].setAttribute('aria-pressed', String(d.id === R.selected)));
			paintDetail(R.selected, R.selected ? statusOf(id, model()) : 'idle');
		}

		root.addEventListener('click', onClick);
		if (typeof ResizeObserver !== 'undefined') {
			const ro = new ResizeObserver(function () {
				scheduleLines();
			});
			ro.observe(E.arena);
			R.ro = ro;
		}
		paintDetail('', 'idle');
		wrap.appendChild(root);
		render();

		return {
			sync() {
				if (!R.destroyed) render();
			},
			destroy() {
				R.destroyed = true;
				root.removeEventListener('click', onClick);
				if (R.ro) R.ro.disconnect();
				if (root.parentNode) root.parentNode.removeChild(root);
				if (R.link && R.link.parentNode) R.link.parentNode.removeChild(R.link);
				live = null;
			},
			snapshot() {
				const m = model();
				const statuses = {};
				defs.forEach((d) => (statuses[d.id] = statusOf(d.id, m)));
				const confirmed = defs.filter((d) => statuses[d.id] === 'done').length;
				return {
					statuses,
					confirmed,
					total: defs.length,
					soft: R.soft,
					frozen: root.classList.contains('freeze'),
					sealed: root.classList.contains('cl-seal'),
					selected: R.selected,
				};
			},
		};
	}

	window.ReviewLattice = {
		acts: ACTS.map((a) => ({ id: a.id, label: a.label, stages: a.stages.slice() })),
		mount(wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(wrap, typeof getModel === 'function' ? getModel : getModel, opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null));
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