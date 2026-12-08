/* Situation Room skin for the Live Arena: a glass briefing table with one dossier per check.
   Reads the same model as ReviewConsole; nothing here is invented. Entry: ReviewSituation.mount(wrap, getModel). */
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
		var P = { plaques: {}, sig: '', open: '', destroyed: false, link: null };
		var E = {};

		if (!document.querySelector('link[data-ra-situation]')) {
			P.link = h('link', { rel: 'stylesheet', href: (opts && opts.css) || CSS_HREF, 'data-ra-situation': '1' });
			document.head.appendChild(P.link);
		}

		var root = h('section', { class: 'rs-root', 'aria-label': 'Situation room briefing' });
		var count = h('p', { class: 'rs-count', role: 'status' });
		var host = h('span', { class: 'rs-host' });
		var head = h('header', { class: 'rs-head' }, [h('span', { class: 'rs-badge', text: 'Briefing' }), host, count]);
		var table = h('div', { class: 'rs-table' });
		var drawer = h('aside', { class: 'rs-drawer', hidden: 'hidden', 'aria-live': 'polite' });
		root.appendChild(head);
		root.appendChild(table);
		root.appendChild(drawer);
		wrap.appendChild(root);
		E = { root: root, count: count, host: host, table: table, drawer: drawer };

		function statusOf(id, m) {
			var raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'active' || raw === 'running') raw = 'wip';
			else if (raw === 'pass') raw = 'done';
			if (STATUS_TEXT[raw] == null) raw = 'idle';
			if (raw === 'wip' && (m.run === 'stopped' || m.run === 'failed')) return 'skip';
			return raw;
		}

		function lastLine(id, m) {
			var log = m.log || [];
			for (var i = log.length - 1; i >= 0; i--) if (log[i].stage === id) return log[i];
			return null;
		}

		// Known order first, then any key the acts do not name.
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

		function build(acts) {
			P.plaques = {};
			E.table.textContent = '';
			acts.forEach(function (a) {
				var row = h('div', { class: 'rs-act rs-act-' + a.id, role: 'group', 'aria-label': a.label });
				row.appendChild(h('h3', { class: 'rs-act-title', text: a.label }));
				var list = h('div', { class: 'rs-plaques' });
				a.ids.forEach(function (id) {
					var btn = h('button', { type: 'button', class: 'rs-plaque s-idle', 'data-stage': id, 'aria-expanded': 'false' }, [
						h('i', { class: 'rs-lamp', 'aria-hidden': 'true' }),
						h('b', { class: 'rs-name', text: labels[id] || id }),
						h('span', { class: 'rs-state' })
					]);
					btn.addEventListener('click', function () { toggle(id); });
					P.plaques[id] = { el: btn, state: btn.querySelector('.rs-state'), st: 'idle' };
					list.appendChild(btn);
				});
				row.appendChild(list);
				E.table.appendChild(row);
			});
		}

		function toggle(id) {
			P.open = P.open === id ? '' : id;
			sync();
		}

		function renderDrawer(m) {
			var id = P.open;
			if (!id || !P.plaques[id]) { E.drawer.hidden = true; E.drawer.textContent = ''; return; }
			var st = statusOf(id, m);
			var ln = lastLine(id, m);
			E.drawer.hidden = false;
			E.drawer.className = 'rs-drawer s-' + st;
			E.drawer.textContent = '';
			var close = h('button', { type: 'button', class: 'rs-close', 'aria-label': 'Close detail', text: '\u00d7' });
			close.addEventListener('click', function () { toggle(id); });
			E.drawer.appendChild(h('div', { class: 'rs-d-head' }, [
				h('b', { text: (labels[id] || id) }),
				h('code', { text: id }),
				h('span', { class: 'rs-d-status', text: STATUS_TEXT[st] }),
				close
			]));
			E.drawer.appendChild(h('p', { class: 'rs-d-line', text: ln ? (ln.time ? ln.time + '  ' : '') + (ln.text || ln.raw || '') : 'No log line for this check yet.' }));
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel() || {};
			m.stages = m.stages || {};
			var acts = layout(m);
			var sig = acts.map(function (a) { return a.id + ':' + a.ids.join(','); }).join('|');
			if (sig !== P.sig) { P.sig = sig; build(acts); }

			var log = m.log || [];
			var soft = log.some(function (r) { return /^Soft preview/.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var ids = Object.keys(P.plaques);
			var confirmed = 0;
			ids.forEach(function (id) {
				var p = P.plaques[id];
				var st = statusOf(id, m);
				if (st === 'done') confirmed++;
				if (st !== p.st || p.rest !== (soft && st === 'idle')) {
					p.st = st;
					p.rest = soft && st === 'idle';
					p.el.className = 'rs-plaque s-' + st + (p.rest ? ' frost-rest' : '');
					p.state.textContent = STATUS_TEXT[st];
				}
				p.el.setAttribute('aria-expanded', P.open === id ? 'true' : 'false');
				p.el.classList.toggle('is-open', P.open === id);
			});
			E.root.className = 'rs-root' + (soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '');
			E.count.textContent = 'Confirmed ' + confirmed + ' of ' + ids.length;
			E.host.textContent = m.host || '';
			renderDrawer(m);
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				if (P.link && P.link.parentNode) P.link.parentNode.removeChild(P.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				P.plaques = {};
				live = null;
			},
			snapshot: function () {
				var s = {};
				Object.keys(P.plaques).forEach(function (id) { s[id] = P.plaques[id].st; });
				return { statuses: s, open: P.open, count: E.count.textContent };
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
