/* Monolith Stack: isometric glass tower + detached risk slab. Pure CSS 3D (no WebGL). */
(function () {
	'use strict';

	const PANES = [
		{ id: 'network', label: 'Network', stages: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'structure', label: 'Structure', stages: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', stages: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', stages: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', stages: ['cases', 'score', 'sign', 'save'] },
	];
	const STATUS_WORD = { idle: 'Waiting', wip: 'Checking', done: 'Confirmed', risk: 'Needs a look', fail: 'Failed', skip: 'Skipped' };
	const RUN_WORD = { idle: 'Waiting', running: 'Running', stopping: 'Stopping', stopped: 'Stopped', ready: 'Report ready', failed: 'Ended early' };
	const SOFT_RE = /^Soft preview/;
	const PRIORITY = { fail: 5, wip: 4, risk: 3, done: 2, idle: 1, skip: 0 };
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
		const defIds = defs.map((d) => d.id);

		const R = {
			destroyed: false,
			selected: '',
			seen: 0,
			soft: false,
			last: {},
			chips: {},
			panes: {},
			shown: {},
			link: null,
			riskList: null,
			expandedPane: '',
		};

		if (!document.querySelector('link[data-ra-monolith]')) {
			R.link = el('link');
			R.link.rel = 'stylesheet';
			R.link.href = (opts && opts.css) || (api.css) || 'css/qa-review-arena-monolith.css';
			R.link.setAttribute('data-ra-monolith', '1');
			document.head.appendChild(R.link);
		}

		const root = el('section', 'mo-root');
		root.setAttribute('aria-label', 'Monolith stack live review');
		root.innerHTML =
			'<header class="mo-head"><span class="mo-run"></span><span class="mo-count" role="status"></span><span class="mo-soft" hidden>Soft preview</span></header>' +
			'<div class="mo-stage" aria-hidden="true"></div>' +
			'<div class="mo-theater">' +
			'<div class="mo-stack"></div>' +
			'<aside class="mo-risk-slab" hidden><h3 class="mo-risk-title">Risk layer</h3><ul class="mo-risk-list"></ul></aside>' +
			'</div>' +
			'<aside class="mo-detail" aria-live="polite"><b class="mo-d-name"></b><span class="mo-d-state"></span><p class="mo-d-line"></p></aside>';
		const E = {
			run: root.querySelector('.mo-run'),
			count: root.querySelector('.mo-count'),
			soft: root.querySelector('.mo-soft'),
			stack: root.querySelector('.mo-stack'),
			risk: root.querySelector('.mo-risk-slab'),
			riskList: root.querySelector('.mo-risk-list'),
			etch: root.querySelector('.mo-stage'),
			name: root.querySelector('.mo-d-name'),
			state: root.querySelector('.mo-d-state'),
			line: root.querySelector('.mo-d-line'),
			detail: root.querySelector('.mo-detail'),
		};
		R.riskList = E.riskList;

		function paneFor(id) {
			return PANES.find((p) => p.stages.indexOf(id) >= 0) || PANES[PANES.length - 1];
		}

		PANES.forEach((p) => {
			const pane = el('article', 'mo-pane');
			pane.setAttribute('data-pane', p.id);
			pane.setAttribute('data-status', 'idle');
			pane.setAttribute('role', 'group');
			pane.setAttribute('aria-label', p.label);
			pane.appendChild(el('h3', 'mo-pane-title', p.label));
			const chips = el('div', 'mo-chips');
			pane.appendChild(chips);
			E.stack.appendChild(pane);
			R.panes[p.id] = { el: pane, chips: chips, shown: '' };
		});

		defs.forEach((d) => {
			const p = paneFor(d.id);
			const host = R.panes[p.id];
			if (!host) return;
			const btn = el('button', 'mo-chip');
			btn.type = 'button';
			btn.setAttribute('data-stage', d.id);
			btn.setAttribute('data-status', 'idle');
			btn.setAttribute('aria-pressed', 'false');
			btn.appendChild(el('span', 'mo-chip-label', d.label));
			btn.appendChild(el('span', 'mo-chip-state', STATUS_WORD.idle));
			host.chips.appendChild(btn);
			R.chips[d.id] = btn;
		});

		defs.forEach((d) => {
			if (!R.chips[d.id]) {
				const host = R.panes.verdict;
				const btn = el('button', 'mo-chip');
				btn.type = 'button';
				btn.setAttribute('data-stage', d.id);
				btn.setAttribute('data-status', 'idle');
				btn.setAttribute('aria-pressed', 'false');
				btn.appendChild(el('span', 'mo-chip-label', d.label));
				btn.appendChild(el('span', 'mo-chip-state', STATUS_WORD.idle));
				host.chips.appendChild(btn);
				R.chips[d.id] = btn;
			}
		});

		function statusOf(id, m) {
			const raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'wip' && m.run === 'failed') return 'skip';
			return STATUS_WORD[raw] ? raw : 'idle';
		}

		function aggregatePane(ids, m) {
			let best = 'idle';
			let bestP = PRIORITY.idle;
			let allDone = ids.length > 0;
			let allSkip = ids.length > 0;
			ids.forEach((id) => {
				const s = statusOf(id, m);
				if (s !== 'done') allDone = false;
				if (s !== 'skip') allSkip = false;
				const pr = PRIORITY[s] != null ? PRIORITY[s] : 0;
				if (pr > bestP) {
					bestP = pr;
					best = s;
				}
			});
			if (allDone) return 'done';
			if (allSkip) return 'skip';
			return best;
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

		function paneStageIds(paneId) {
			const ids = [];
			defIds.forEach((id) => {
				if (paneFor(id).id === paneId) ids.push(id);
			});
			return ids;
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

		function paintRiskSlab(m) {
			const items = [];
			defIds.forEach((id) => {
				const s = statusOf(id, m);
				if (s === 'risk' || s === 'fail') items.push({ id: id, s: s, label: labelOf[id] || id });
			});
			if (!items.length) {
				E.risk.hidden = true;
				root.classList.remove('has-risk-slab');
				return;
			}
			E.risk.hidden = false;
			root.classList.add('has-risk-slab');
			const key = items.map((x) => x.id + x.s).join('|');
			if (R.shown.riskKey !== key) {
				R.shown.riskKey = key;
				E.riskList.textContent = '';
				items.forEach((it) => {
					const li = el('li', 'mo-risk-item');
					li.setAttribute('data-status', it.s);
					li.textContent = it.label + ' — ' + STATUS_WORD[it.s];
					E.riskList.appendChild(li);
				});
			}
		}

		function render() {
			const m = model();
			track(m);
			const stopped = m.anomaly === 'stop' || m.run === 'stopped' || m.run === 'stopping';
			let done = 0;
			let liveEtch = '';

			defIds.forEach((id) => {
				const s = statusOf(id, m);
				if (s === 'done') done++;
				const b = R.chips[id];
				if (!b) return;
				const softChip = R.soft && s === 'idle';
				const key = s + (softChip ? '+soft' : '');
				if (R.shown[id] !== key) {
					R.shown[id] = key;
					b.setAttribute('data-status', s);
					b.classList.toggle('mo-soft-rest', softChip);
					b.lastChild.textContent = softChip ? 'Preview' : STATUS_WORD[s];
				}
				if (s === 'wip' && R.last[id]) liveEtch = R.last[id];
				b.setAttribute('aria-pressed', String(id === R.selected));
			});

			PANES.forEach((p) => {
				const ids = paneStageIds(p.id);
				if (!ids.length) return;
				const host = R.panes[p.id];
				const agg = aggregatePane(ids, m);
				const allIdle = ids.every((id) => statusOf(id, m) === 'idle');
				const compressed = R.soft && allIdle && p.id !== 'network';
				const hasFail = ids.some((id) => statusOf(id, m) === 'fail');
				const hasRisk = ids.some((id) => statusOf(id, m) === 'risk');
				const extracted = hasFail || (agg === 'fail') || (hasRisk && agg === 'risk');
				const key = agg + (compressed ? '+ice' : '') + (extracted ? '+out' : '');
				if (host.shown !== key) {
					host.shown = key;
					host.el.setAttribute('data-status', agg);
					host.el.classList.toggle('is-compressed', compressed);
					host.el.classList.toggle('is-extracted', hasFail);
					host.el.classList.toggle('is-risk-out', hasRisk && !hasFail);
				}
			});

			paintRiskSlab(m);

			root.classList.toggle('freeze', stopped);
			root.classList.toggle('is-soft', R.soft);
			root.setAttribute('data-run', m.run || 'idle');
			E.run.textContent = RUN_WORD[m.run] || RUN_WORD.idle;
			E.count.textContent = 'Confirmed ' + done + ' of ' + defIds.length;
			E.soft.hidden = !R.soft;
			E.etch.textContent = liveEtch;
			E.etch.hidden = !liveEtch;
			if (R.selected) paintDetail(R.selected, statusOf(R.selected, m));
		}

		function onClick(e) {
			const paneHdr = e.target.closest && e.target.closest('.mo-pane-title');
			if (paneHdr && root.contains(paneHdr)) {
				const pane = paneHdr.closest('.mo-pane');
				const pid = pane && pane.getAttribute('data-pane');
				if (pid && window.matchMedia('(max-width: 720px)').matches) {
					pane.classList.toggle('is-expanded');
				}
				return;
			}
			const b = e.target.closest && e.target.closest('.mo-chip');
			if (!b || !root.contains(b)) return;
			const id = b.getAttribute('data-stage');
			R.selected = R.selected === id ? '' : id;
			paintDetail(R.selected, statusOf(id, model()));
			defIds.forEach((d) => {
				if (R.chips[d]) R.chips[d].setAttribute('aria-pressed', String(d === R.selected));
			});
			const st = statusOf(id, model());
			if ((st === 'fail' || st === 'risk') && R.selected === id) {
				const pane = paneFor(id);
				R.panes[pane.id].el.classList.add('is-expanded');
			}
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
				defIds.forEach((id) => (statuses[id] = statusOf(id, m)));
				const confirmed = defIds.filter((id) => statuses[id] === 'done').length;
				const panes = {};
				PANES.forEach((p) => {
					const ids = paneStageIds(p.id);
					panes[p.id] = ids.length ? aggregatePane(ids, m) : 'idle';
				});
				return {
					statuses: statuses,
					panes: panes,
					confirmed: confirmed,
					total: defIds.length,
					soft: R.soft,
					frozen: root.classList.contains('freeze'),
					selected: R.selected,
				};
			},
		};
	}

	window.ReviewMonolith = {
		panes: PANES.map((p) => ({ id: p.id, label: p.label, stages: p.stages.slice() })),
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