/* Prism Bench: glassy faceted Live Arena skin. Pure DOM + CSS clip-path (no WebGL, not combat).
   Everything shown comes from the same model the console reads; nothing is invented, and there is no fake %.
   Entry point: ReviewPrism.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }.
   getModel() -> { run, anomaly, stages: { id: idle|wip|done|risk|fail|skip }, log: [{ n, stage, raw, text }] }.
   `getModel` may also be the console-style api object { model(), stages }. Styles: css/qa-review-arena-prism.css. */
(function () {
	'use strict';

	// Acts group the stations; ids the facts file adds later fall into the last act (Verdict).
	const ACTS = [
		{ id: 'intake', label: 'Intake', stages: ['fields', 'https', 'dns', 'open', 'psi-ask', 'robots'] },
		{ id: 'discover', label: 'Discover', stages: ['crawl', 'pages', 'browser'] },
		{ id: 'experience', label: 'Experience', stages: ['axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Checking', done: 'Confirmed', risk: 'Needs a look', fail: 'Failed', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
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
		const defs = (api.stages || facts.STAGES || Object.keys(model().stages || {}).map((id) => ({ id: id }))).map((s) => ({ id: s.id, label: s.label || s.id }));
		const labelOf = {};
		defs.forEach((d) => (labelOf[d.id] = d.label));

		const R = { destroyed: false, selected: '', seen: 0, soft: false, last: {}, facets: {}, shown: {}, link: null };
		// Light DOM (no shadow): inject the stylesheet once, same pattern as Situation Room / Console.
		if (!document.querySelector('link[data-ra-prism]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || (api.css) || 'css/qa-review-arena-prism.css';
			R.link.setAttribute('data-ra-prism', '1');
			document.head.appendChild(R.link);
		}
		const root = el('section', 'pb');
		root.setAttribute('aria-label', 'Prism Bench live review');
		root.innerHTML =
			'<header class="pb-head"><span class="pb-run"></span><span class="pb-count" role="status"></span><span class="pb-soft" hidden>Soft preview</span></header>' +
			'<div class="pb-bench"></div>' +
			'<aside class="pb-detail" aria-live="polite"><b class="pb-d-name"></b><span class="pb-d-state"></span><p class="pb-d-line"></p></aside>';
		const E = { run: root.querySelector('.pb-run'), count: root.querySelector('.pb-count'), soft: root.querySelector('.pb-soft'), bench: root.querySelector('.pb-bench'), name: root.querySelector('.pb-d-name'), state: root.querySelector('.pb-d-state'), line: root.querySelector('.pb-d-line'), detail: root.querySelector('.pb-detail') };

		// Group the stage defs into acts, keeping the order the facts file gives.
		const placed = {};
		ACTS.forEach((a) => (a.list = []));
		defs.forEach((d) => {
			const act = ACTS.find((a) => a.stages.indexOf(d.id) >= 0) || ACTS[ACTS.length - 1];
			act.list.push(d);
			placed[d.id] = act.id;
		});
		ACTS.forEach((a) => {
			if (!a.list.length) return;
			const col = el('div', 'pb-act');
			col.setAttribute('data-act', a.id);
			col.setAttribute('role', 'group');
			col.setAttribute('aria-label', a.label);
			col.appendChild(el('h3', 'pb-act-name', a.label));
			const grid = el('div', 'pb-facets');
			a.list.forEach((d, i) => {
				const cell = el('div', 'pb-cell');
				cell.setAttribute('data-v', String(i % 4));
				const b = el('button', 'pb-facet');
				b.type = 'button';
				b.setAttribute('data-stage', d.id);
				b.setAttribute('data-status', 'idle');
				b.setAttribute('aria-pressed', 'false');
				b.appendChild(el('span', 'pb-f-label', d.label));
				b.appendChild(el('span', 'pb-f-state', STATUS_WORD.idle));
				cell.appendChild(b);
				grid.appendChild(cell);
				R.facets[d.id] = b;
			});
			col.appendChild(grid);
			E.bench.appendChild(col);
		});

		// What a stage looks like right now. A run that ended early leaves unfinished work as skipped, never "checking".
		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && (m.run === 'stopped' || m.run === 'failed')) return 'skip';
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
			// the log is capped, so a fresh run (counter restarted) clears what we remembered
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

		function render() {
			const m = model();
			track(m);
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			let done = 0;
			defs.forEach((d) => {
				const s = statusOf(d.id, m);
				if (s === 'done') done++;
				const b = R.facets[d.id];
				if (!b) return;
				const soft = R.soft && s === 'idle';
				const key = s + (soft ? '+soft' : '');
				if (R.shown[d.id] !== key) {
					R.shown[d.id] = key;
					b.setAttribute('data-status', s);
					b.classList.toggle('pb-soft-rest', soft);
					b.lastChild.textContent = soft ? 'Preview' : STATUS_WORD[s];
				}
			});
			root.classList.toggle('pb-freeze', stopped);
			root.setAttribute('data-run', m.run || 'idle');
			E.run.textContent = RUN_WORD[m.run] || RUN_WORD.idle;
			// Real counts only: stages the log confirmed, out of the stages on this bench.
			E.count.textContent = 'Confirmed ' + done + ' of ' + defs.length;
			E.soft.hidden = !R.soft;
			if (R.selected) paintDetail(R.selected, statusOf(R.selected, m));
		}

		function onClick(e) {
			const b = e.target.closest && e.target.closest('.pb-facet');
			if (!b || !root.contains(b)) return;
			const id = b.getAttribute('data-stage');
			R.selected = R.selected === id ? '' : id;
			defs.forEach((d) => R.facets[d.id] && R.facets[d.id].setAttribute('aria-pressed', String(d.id === R.selected)));
			paintDetail(R.selected, statusOf(id, model()));
		}

		root.addEventListener('click', onClick);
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
				if (root.parentNode) root.parentNode.removeChild(root);
				if (R.link && R.link.parentNode) R.link.parentNode.removeChild(R.link);
				live = null;
			},
			snapshot() {
				const m = model();
				const statuses = {};
				defs.forEach((d) => (statuses[d.id] = statusOf(d.id, m)));
				const done = defs.filter((d) => statuses[d.id] === 'done').length;
				return { statuses, confirmed: done, total: defs.length, soft: R.soft, frozen: root.classList.contains('pb-freeze'), selected: R.selected };
			},
		};
	}

	window.ReviewPrism = {
		acts: ACTS.map((a) => ({ id: a.id, label: a.label, stages: a.stages.slice() })),
		mount(wrap, getModel, opts) {
			if (live) live.destroy();
			const source = typeof getModel === 'function' ? getModel : getModel;
			const options = opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null);
			live = create(wrap, source, options);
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
