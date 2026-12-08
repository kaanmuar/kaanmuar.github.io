/* Crystal Lattice (B3): lattice-site crystals for the Live Arena. Pure DOM + CSS clip-path (no WebGL, no canvas 3D).
   Everything shown comes from the same model the console reads; nothing is invented, and there is no fake %.
   Entry point: ReviewLattice.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }.
   getModel() -> { run, anomaly, stages: { id: idle|wip|done|risk|fail|skip }, log: [{ n, stage, raw, text }] }.
   `getModel` may also be the console-style api object { model(), stages }. Styles: css/qa-review-arena-lattice.css. */
(function () {
	'use strict';

	const ACTS = [
		{ id: 'intake', label: 'Intake', stages: ['fields', 'https', 'dns', 'open', 'psi-ask', 'robots'] },
		{ id: 'discover', label: 'Discover', stages: ['crawl', 'pages', 'browser'] },
		{ id: 'experience', label: 'Experience', stages: ['axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Growing', done: 'Confirmed', risk: 'Needs a look', fail: 'Fractured', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
	const SOFT_RE = /^Soft preview/;
	const CSS_DEFAULT = 'css/qa-review-arena-lattice.css';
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

		const R = { destroyed: false, selected: '', seen: 0, soft: false, last: {}, crystals: {}, shown: {}, link: null };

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
			'<div class="cl-body"></div>' +
			'<aside class="cl-detail" aria-live="polite" hidden><b class="cl-d-name"></b><span class="cl-d-state"></span><p class="cl-d-line"></p></aside>';
		const E = {
			run: root.querySelector('.cl-run'),
			count: root.querySelector('.cl-count'),
			soft: root.querySelector('.cl-soft'),
			body: root.querySelector('.cl-body'),
			name: root.querySelector('.cl-d-name'),
			state: root.querySelector('.cl-d-state'),
			line: root.querySelector('.cl-d-line'),
			detail: root.querySelector('.cl-detail'),
		};

		const placed = {};
		ACTS.forEach((a) => (a.list = []));
		defs.forEach((d) => {
			const act = ACTS.find((a) => a.stages.indexOf(d.id) >= 0) || ACTS[ACTS.length - 1];
			act.list.push(d);
			placed[d.id] = act.id;
		});
		ACTS.forEach((a) => {
			if (!a.list.length) return;
			const col = el('div', 'cl-act');
			col.setAttribute('data-act', a.id);
			col.setAttribute('role', 'group');
			col.setAttribute('aria-label', a.label);
			col.appendChild(el('h3', 'cl-act-name', a.label));
			const grid = el('div', 'cl-lattice');
			a.list.forEach((d, i) => {
				const site = el('div', 'cl-site');
				site.setAttribute('data-v', String(i % 3));
				const b = el('button', 'cl-crystal');
				b.type = 'button';
				b.setAttribute('data-stage', d.id);
				b.setAttribute('data-status', 'idle');
				b.setAttribute('aria-pressed', 'false');
				b.appendChild(el('span', 'cl-c-body', ''));
				b.appendChild(el('span', 'cl-c-label', d.label));
				b.appendChild(el('span', 'cl-c-state', STATUS_WORD.idle));
				site.appendChild(b);
				grid.appendChild(site);
				R.crystals[d.id] = b;
			});
			col.appendChild(grid);
			E.body.appendChild(col);
		});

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

		function render() {
			const m = model();
			track(m);
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			let done = 0;
			defs.forEach((d) => {
				const s = statusOf(d.id, m);
				if (s === 'done') done++;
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
			root.classList.toggle('freeze', stopped);
			root.classList.toggle('is-soft', R.soft);
			root.classList.toggle('cl-seal', sealed(m));
			root.setAttribute('data-run', m.run || 'idle');
			E.run.textContent = RUN_WORD[m.run] || RUN_WORD.idle;
			E.count.textContent = 'Confirmed ' + done + ' of ' + defs.length;
			E.soft.hidden = !R.soft;
			if (R.selected) paintDetail(R.selected, statusOf(R.selected, m));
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