/* Situation Room skin: left pipeline, center live dossier, right intel rail. FACTS only.
   Entry: ReviewSituation.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-situation.css';
	var ACTS = [
		{ id: 'intake', label: 'Intake', ids: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'discover', label: 'Discover', ids: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', ids: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', ids: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', ids: ['cases', 'score', 'sign', 'save'] }
	];
	var TRUST_IDS = ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'];
	var STATUS_TEXT = { idle: 'Waiting', wip: 'Working', done: 'Confirmed', fail: 'Failed', risk: 'Risk', skip: 'Skipped' };
	var live = null;

	function h(tag, attrs, kids) {
		var el = document.createElement(tag);
		Object.keys(attrs || {}).forEach(function (k) {
			if (k === 'text') el.textContent = attrs[k];
			else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
		});
		(kids || []).forEach(function (c) { if (c) el.appendChild(c); });
		return el;
	}

	function labelMap() {
		var map = {};
		var F = window.ReviewArenaFacts;
		((F && F.STAGES) || []).forEach(function (s) { map[s.id] = s.label; });
		return map;
	}

	function create(wrap, getModel, opts) {
		var labels = labelMap();
		var P = { rows: {}, dots: {}, sig: '', order: [], selected: '', destroyed: false, link: null };
		var E = {};

		if (!document.querySelector('link[data-ra-situation]')) {
			P.link = h('link', { rel: 'stylesheet', href: (opts && opts.css) || CSS_HREF, 'data-ra-situation': '1' });
			document.head.appendChild(P.link);
		}

		var root = h('section', { class: 'rs-root', 'aria-label': 'Situation room briefing' });
		var head = h('header', { class: 'rs-head' }, [
			h('span', { class: 'rs-badge', text: 'Situation Room' })
		]);
		var body = h('div', { class: 'rs-body' });

		var left = h('nav', { class: 'rs-left', 'aria-label': 'Stage pipeline' });
		var pipeTitle = h('h2', { class: 'rs-panel-title', text: 'Pipeline' });
		var pipeList = h('div', { class: 'rs-pipe' });
		left.appendChild(pipeTitle);
		left.appendChild(pipeList);

		var dossier = h('main', { class: 'rs-dossier', 'aria-label': 'Live dossier' });
		var dHost = h('p', { class: 'rs-d-host' });
		var dCount = h('p', { class: 'rs-d-count', role: 'status' });
		var dActive = h('p', { class: 'rs-d-active' });
		var stepper = h('div', { class: 'rs-stepper', role: 'list' });
		dossier.appendChild(dHost);
		dossier.appendChild(dCount);
		dossier.appendChild(dActive);
		dossier.appendChild(stepper);

		var rail = h('aside', { class: 'rs-rail', 'aria-label': 'Intel rail' });
		var trustPanel = h('section', { class: 'rs-panel rs-trust' }, [
			h('h2', { class: 'rs-panel-title', text: 'Trust status' }),
			h('div', { class: 'rs-trust-chips' })
		]);
		var feedPanel = h('section', { class: 'rs-panel rs-feed' }, [
			h('h2', { class: 'rs-panel-title', text: 'Kill feed' }),
			h('ol', { class: 'rs-feed-lines' })
		]);
		var detailPanel = h('section', { class: 'rs-panel rs-detail', 'aria-live': 'polite' }, [
			h('h2', { class: 'rs-panel-title', text: 'Stage detail' }),
			h('div', { class: 'rs-detail-body' })
		]);
		rail.appendChild(trustPanel);
		rail.appendChild(feedPanel);
		rail.appendChild(detailPanel);

		body.appendChild(left);
		body.appendChild(dossier);
		body.appendChild(rail);
		root.appendChild(head);
		root.appendChild(body);
		wrap.appendChild(root);

		E = {
			root: root,
			pipeList: pipeList,
			dHost: dHost,
			dCount: dCount,
			dActive: dActive,
			stepper: stepper,
			trustChips: trustPanel.querySelector('.rs-trust-chips'),
			feedLines: feedPanel.querySelector('.rs-feed-lines'),
			detailBody: detailPanel.querySelector('.rs-detail-body')
		};

		function statusOf(id, m) {
			var raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'active' || raw === 'running') raw = 'wip';
			else if (raw === 'pass') raw = 'done';
			if (STATUS_TEXT[raw] == null) raw = 'idle';
			return raw;
		}

		function lastLine(id, m) {
			var log = m.log || [];
			for (var i = log.length - 1; i >= 0; i--) if (log[i].stage === id) return log[i];
			return null;
		}

		function layout(m) {
			var keys = Object.keys(m.stages || {});
			var seen = {};
			var out = ACTS.map(function (a) {
				var ids = a.ids.filter(function (id) { return keys.indexOf(id) >= 0; });
				ids.forEach(function (id) { seen[id] = 1; });
				return { id: a.id, label: a.label, ids: ids };
			});
			var rest = keys.filter(function (id) { return !seen[id]; });
			if (rest.length) out.push({ id: 'other', label: 'Other', ids: rest });
			return out.filter(function (a) { return a.ids.length; });
		}

		function flatOrder(acts) {
			var order = [];
			acts.forEach(function (a) { a.ids.forEach(function (id) { order.push(id); }); });
			return order;
		}

		function select(id) {
			P.selected = P.selected === id ? '' : id;
			sync();
		}

		function build(order) {
			P.rows = {};
			P.dots = {};
			P.order = order;
			E.pipeList.textContent = '';
			E.stepper.textContent = '';
			order.forEach(function (id) {
				var row = h('button', {
					type: 'button',
					class: 'rs-pipe-row s-idle',
					'data-stage': id,
					'aria-label': labels[id] || id
				}, [
					h('i', { class: 'rs-lamp', 'aria-hidden': 'true' }),
					h('span', { class: 'rs-pipe-name', text: labels[id] || id }),
					h('span', { class: 'rs-pipe-state' }),
					h('span', { class: 'rs-stamp', hidden: 'hidden', text: 'CONFIRMED' })
				]);
				row.addEventListener('click', function () { select(id); });
				P.rows[id] = {
					el: row,
					state: row.querySelector('.rs-pipe-state'),
					stamp: row.querySelector('.rs-stamp'),
					st: 'idle'
				};
				E.pipeList.appendChild(row);

				var dot = h('button', {
					type: 'button',
					class: 'rs-dot s-idle',
					'data-stage': id,
					title: labels[id] || id,
					role: 'listitem'
				});
				dot.addEventListener('click', function () { select(id); });
				P.dots[id] = { el: dot, st: 'idle' };
				E.stepper.appendChild(dot);
			});
		}

		function activeStageId(m, order) {
			for (var i = 0; i < order.length; i++) {
				if (statusOf(order[i], m) === 'wip') return order[i];
			}
			if (P.selected && order.indexOf(P.selected) >= 0) return P.selected;
			for (var j = order.length - 1; j >= 0; j--) {
				var st = statusOf(order[j], m);
				if (st === 'done' || st === 'fail' || st === 'risk') return order[j];
			}
			return order[0] || '';
		}

		function paintTrust(m) {
			E.trustChips.textContent = '';
			var any = false;
			TRUST_IDS.forEach(function (id) {
				if (!m.stages || m.stages[id] == null) return;
				any = true;
				var st = statusOf(id, m);
				E.trustChips.appendChild(h('span', {
					class: 'rs-chip s-' + st,
					text: (labels[id] || id) + ' · ' + STATUS_TEXT[st]
				}));
			});
			if (!any) {
				E.trustChips.appendChild(h('span', { class: 'rs-chip s-idle', text: 'No trust checks on board' }));
			}
		}

		function paintFeed(m) {
			var log = m.log || [];
			E.feedLines.textContent = '';
			var start = Math.max(0, log.length - 3);
			if (!log.length) {
				E.feedLines.appendChild(h('li', { class: 'rs-feed-empty', text: 'No log lines yet.' }));
				return;
			}
			for (var i = start; i < log.length; i++) {
				var r = log[i];
				var txt = (r.time ? r.time + '  ' : '') + (r.text || r.raw || '');
				E.feedLines.appendChild(h('li', { text: txt }));
			}
		}

		function paintDetail(m) {
			var order = P.order;
			var id = P.selected || activeStageId(m, order);
			E.detailBody.textContent = '';
			if (!id) {
				E.detailBody.appendChild(h('p', { class: 'rs-detail-empty', text: 'Select a stage from the pipeline.' }));
				return;
			}
			var st = statusOf(id, m);
			var ln = lastLine(id, m);
			E.detailBody.className = 'rs-detail-body s-' + st;
			E.detailBody.appendChild(h('div', { class: 'rs-d-head' }, [
				h('b', { text: labels[id] || id }),
				h('code', { text: id }),
				h('span', { class: 'rs-d-status', text: STATUS_TEXT[st] })
			]));
			E.detailBody.appendChild(h('p', {
				class: 'rs-d-line',
				text: ln ? (ln.time ? ln.time + '  ' : '') + (ln.text || ln.raw || '') : 'No log line for this check yet.'
			}));
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel() || {};
			m.stages = m.stages || {};
			var acts = layout(m);
			var order = flatOrder(acts);
			var sig = order.join(',');
			if (sig !== P.sig) { P.sig = sig; build(order); }

			var log = m.log || [];
			var soft = log.some(function (r) { return /^Soft preview/.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var confirmed = 0;
			var ids = P.order;

			ids.forEach(function (id) {
				var row = P.rows[id];
				var dot = P.dots[id];
				if (!row || !dot) return;
				var st = statusOf(id, m);
				if (st === 'done') confirmed++;
				var frost = soft && st === 'idle';
				if (st !== row.st || row.frost !== frost) {
					row.st = st;
					row.frost = frost;
					row.el.className = 'rs-pipe-row s-' + st + (frost ? ' frost-rest' : '') + (st === 'wip' ? ' is-scan' : '');
					row.state.textContent = STATUS_TEXT[st];
					row.stamp.hidden = st === 'done' ? false : true;
				}
				if (st !== dot.st) {
					dot.st = st;
					dot.el.className = 'rs-dot s-' + st;
				}
				row.el.classList.toggle('is-selected', P.selected === id);
				dot.el.classList.toggle('is-selected', P.selected === id);
				dot.el.setAttribute('aria-current', P.selected === id ? 'step' : 'false');
			});

			var activeId = activeStageId(m, ids);
			E.root.className = 'rs-root' + (soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '');
			E.dHost.textContent = m.host || '—';
			E.dCount.textContent = 'Confirmed ' + confirmed + ' of ' + ids.length;
			E.dActive.textContent = activeId
				? 'Active: ' + (labels[activeId] || activeId) + ' (' + STATUS_TEXT[statusOf(activeId, m)] + ')'
				: 'Active: —';

			paintTrust(m);
			paintFeed(m);
			paintDetail(m);
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				if (P.link && P.link.parentNode) P.link.parentNode.removeChild(P.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				P.rows = {};
				P.dots = {};
				live = null;
			},
			snapshot: function () {
				var s = {};
				Object.keys(P.rows).forEach(function (id) { s[id] = P.rows[id].st; });
				return {
					statuses: s,
					selected: P.selected,
					count: E.dCount.textContent,
					layout: 'dossier-rail'
				};
			}
		};
	}

	window.ReviewSituation = {
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(wrap, typeof getModel === 'function' ? getModel : function () { return getModel && getModel.model ? getModel.model() : {}; }, opts);
			live.sync();
			return live;
		},
		sync: function () { if (live) live.sync(); },
		destroy: function () { if (live) live.destroy(); },
		snapshot: function () { return live ? live.snapshot() : null; }
	};
})();