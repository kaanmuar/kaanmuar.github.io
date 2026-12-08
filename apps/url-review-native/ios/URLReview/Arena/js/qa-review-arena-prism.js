/* Prism Bench: horizontal optical bench — one large facet per act. Pure DOM + CSS (no WebGL).
   Entry: ReviewPrism.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }. */
(function () {
	'use strict';

	const ACTS = [
		{ id: 'intake', label: 'Intake', stages: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'discover', label: 'Discover', stages: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', stages: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Checking', done: 'Confirmed', risk: 'Needs a look', fail: 'Failed', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
	const PRIORITY = { fail: 6, wip: 5, risk: 4, done: 3, idle: 2, skip: 1 };
	const SOFT_RE = /^Soft preview/;
	let live = null;

	function el(tag, cls, text) {
		const n = document.createElement(tag);
		if (cls) n.className = cls;
		if (text != null) n.textContent = text;
		return n;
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
			facets: {},
			minis: {},
			actStages: {},
			shown: {},
			link: null,
		};

		if (!document.querySelector('link[data-ra-prism]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || api.css || 'css/qa-review-arena-prism.css';
			R.link.setAttribute('data-ra-prism', '1');
			document.head.appendChild(R.link);
		}

		const root = el('section', 'pb');
		root.setAttribute('aria-label', 'Prism Bench live review');
		root.innerHTML =
			'<header class="pb-head"><span class="pb-run"></span><span class="pb-count" role="status"></span><span class="pb-soft" hidden>Soft preview</span></header>' +
			'<div class="pb-main">' +
			'<nav class="pb-rail" aria-label="Stage list"></nav>' +
			'<div class="pb-bench" role="group" aria-label="Optical bench"></div>' +
			'<aside class="pb-inspect" aria-live="polite">' +
			'<p class="pb-inspect-kicker">Inspecting</p>' +
			'<b class="pb-d-name"></b><span class="pb-d-state"></span><p class="pb-d-line"></p>' +
			'</aside></div>';
		const E = {
			run: root.querySelector('.pb-run'),
			count: root.querySelector('.pb-count'),
			soft: root.querySelector('.pb-soft'),
			rail: root.querySelector('.pb-rail'),
			bench: root.querySelector('.pb-bench'),
			name: root.querySelector('.pb-d-name'),
			state: root.querySelector('.pb-d-state'),
			line: root.querySelector('.pb-d-line'),
			inspect: root.querySelector('.pb-inspect'),
		};

		ACTS.forEach((a) => (a.list = []));
		defs.forEach((d) => {
			const act = ACTS.find((a) => a.stages.indexOf(d.id) >= 0) || ACTS[ACTS.length - 1];
			act.list.push(d);
		});

		ACTS.forEach((a) => {
			if (!a.list.length) return;
			R.actStages[a.id] = a.list.map((d) => d.id);

			const railGroup = el('div', 'pb-rail-act');
			railGroup.setAttribute('data-act', a.id);
			railGroup.appendChild(el('span', 'pb-rail-act-label', a.label));
			const list = el('div', 'pb-rail-list');
			a.list.forEach((d) => {
				const b = el('button', 'pb-mini');
				b.type = 'button';
				b.setAttribute('data-stage', d.id);
				b.setAttribute('data-status', 'idle');
				b.textContent = d.label;
				list.appendChild(b);
				R.minis[d.id] = b;
			});
			railGroup.appendChild(list);
			E.rail.appendChild(railGroup);

			const facet = el('button', 'pb-act-prism');
			facet.type = 'button';
			facet.setAttribute('data-act', a.id);
			facet.setAttribute('data-status', 'idle');
			facet.setAttribute('aria-label', a.label);
			facet.appendChild(el('span', 'pb-act-name', a.label));
			facet.appendChild(el('span', 'pb-f-count', ''));
			facet.appendChild(el('span', 'pb-f-state', STATUS_WORD.idle));
			E.bench.appendChild(facet);
			R.facets[a.id] = facet;
		});

		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			return STATUS_WORD[raw] ? raw : 'idle';
		}

		function aggregateAct(ids, m) {
			let best = 'idle';
			let bestP = PRIORITY.idle;
			let doneN = 0;
			let softIdle = false;
			ids.forEach((id) => {
				const s = statusOf(id, m);
				if (s === 'done') doneN++;
				if (R.soft && s === 'idle') softIdle = true;
				const pr = PRIORITY[s] != null ? PRIORITY[s] : 0;
				if (pr > bestP) {
					bestP = pr;
					best = s;
				}
			});
			return { status: best, doneN: doneN, total: ids.length, softIdle: softIdle && best === 'idle' };
		}

		function pickStageForAct(actId, m) {
			const ids = R.actStages[actId] || [];
			let pick = ids[0] || '';
			let pickP = -1;
			ids.forEach((id) => {
				const s = statusOf(id, m);
				const pr = PRIORITY[s] != null ? PRIORITY[s] : 0;
				if (pr > pickP) {
					pickP = pr;
					pick = id;
				}
			});
			return pick;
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

		function paintInspect(id, status) {
			if (!id) {
				E.name.textContent = 'Select a stage';
				E.state.textContent = '';
				E.line.textContent = 'Tap a facet on the bench or a stage in the rail.';
				E.inspect.removeAttribute('data-status');
				return;
			}
			E.inspect.setAttribute('data-status', status);
			E.name.textContent = labelOf[id] || id;
			E.state.textContent = STATUS_WORD[status] || status;
			E.line.textContent = R.last[id] || 'No log line for this stage yet.';
		}

		function setSelected(id) {
			R.selected = id;
			Object.keys(R.minis).forEach((sid) => {
				R.minis[sid].setAttribute('aria-pressed', String(sid === id));
			});
			Object.keys(R.facets).forEach((aid) => {
				const on = id && (R.actStages[aid] || []).indexOf(id) >= 0;
				R.facets[aid].setAttribute('aria-pressed', String(on));
			});
		}

		function render() {
			const m = model();
			track(m);
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			let done = 0;

			defs.forEach((d) => {
				const s = statusOf(d.id, m);
				if (s === 'done') done++;
				const mini = R.minis[d.id];
				if (!mini) return;
				const soft = R.soft && s === 'idle';
				const key = s + (soft ? '+soft' : '');
				if (R.shown[d.id] !== key) {
					R.shown[d.id] = key;
					mini.setAttribute('data-status', s);
					mini.classList.toggle('pb-soft-rest', soft);
				}
			});

			ACTS.forEach((a) => {
				if (!a.list.length) return;
				const ids = R.actStages[a.id];
				const agg = aggregateAct(ids, m);
				const facet = R.facets[a.id];
				const fkey = agg.status + ':' + agg.doneN + (agg.softIdle ? '+soft' : '');
				if (R.shown['act:' + a.id] !== fkey) {
					R.shown['act:' + a.id] = fkey;
					facet.setAttribute('data-status', agg.softIdle ? 'idle' : agg.status);
					facet.classList.toggle('pb-soft-rest', agg.softIdle);
					facet.querySelector('.pb-f-count').textContent = agg.doneN + ' / ' + agg.total + ' confirmed';
					facet.querySelector('.pb-f-state').textContent = agg.softIdle ? 'Preview' : STATUS_WORD[agg.status];
				}
			});

			root.classList.toggle('pb-freeze', stopped);
			root.classList.toggle('freeze', stopped);
			root.classList.toggle('is-soft', R.soft);
			root.setAttribute('data-run', m.run || 'idle');
			E.run.textContent = RUN_WORD[m.run] || RUN_WORD.idle;
			E.count.textContent = 'Confirmed ' + done + ' of ' + defs.length;
			E.soft.hidden = !R.soft;
			if (R.selected) paintInspect(R.selected, statusOf(R.selected, m));
		}

		function onClick(e) {
			const mini = e.target.closest && e.target.closest('.pb-mini');
			if (mini && root.contains(mini)) {
				const id = mini.getAttribute('data-stage');
				setSelected(R.selected === id ? '' : id);
				paintInspect(R.selected, R.selected ? statusOf(R.selected, model()) : 'idle');
				return;
			}
			const facet = e.target.closest && e.target.closest('.pb-act-prism');
			if (facet && root.contains(facet)) {
				const actId = facet.getAttribute('data-act');
				const id = pickStageForAct(actId, model());
				setSelected(id);
				paintInspect(id, statusOf(id, model()));
			}
		}

		root.addEventListener('click', onClick);
		setSelected('');
		paintInspect('', 'idle');
		wrap.appendChild(root);
		render();

		return {
			sync() {
				if (!R.destroyed) render();
			},
			destroy() {
				R.destroyed = true;
				root.removeEventListener('click', onClick);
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
					selected: R.selected,
				};
			},
		};
	}

	window.ReviewPrism = {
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