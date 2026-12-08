/* A3 Caseboard skin: white evidence cards on cork, threads, honest PASS/RISK/FAIL counts.
   Entry: ReviewCaseboard.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-caseboard.css';
	var ACTS = [
		{ id: 'intake', label: 'Intake', ids: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'discover', label: 'Discover', ids: ['robots', 'crawl', 'pages'] },
		{ id: 'experience', label: 'Experience', ids: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'trust', label: 'Trust', ids: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'verdict', label: 'Verdict', ids: ['cases', 'score', 'sign', 'save'] }
	];
	var STATUS_TEXT = { idle: 'Waiting', wip: 'Working', done: 'Confirmed', fail: 'Failed', risk: 'Risk', skip: 'Skipped' };
	var SOFT_RE = /^Soft preview/;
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

	function tally(m, ids) {
		var pass = 0;
		var risk = 0;
		var fail = 0;
		ids.forEach(function (id) {
			var raw = (m.stages && m.stages[id]) || 'idle';
			if (raw === 'active' || raw === 'running') raw = 'wip';
			else if (raw === 'pass') raw = 'done';
			if (raw === 'done') pass++;
			else if (raw === 'risk') risk++;
			else if (raw === 'fail') fail++;
		});
		return { pass: pass, risk: risk, fail: fail };
	}

	function create(wrap, getModel, opts) {
		var labels = labelMap();
		var P = { cards: {}, sig: '', open: '', destroyed: false, link: null, order: [], threadRaf: 0, prevStatus: {} };
		var E = {};

		if (!document.querySelector('link[data-ra-caseboard]')) {
			P.link = h('link', { rel: 'stylesheet', href: (opts && opts.css) || CSS_HREF, 'data-ra-caseboard': '1' });
			document.head.appendChild(P.link);
		}

		var root = h('section', { class: 'cb-root', 'aria-label': 'Caseboard evidence review' });
		var host = h('span', { class: 'cb-host' });
		var hdrCounts = h('p', { class: 'cb-hdr-counts', role: 'status' });
		var softBadge = h('span', { class: 'cb-soft-badge', hidden: 'hidden', text: 'Frosted' });
		var head = h('header', { class: 'cb-head' }, [
			h('span', { class: 'cb-badge', text: 'Caseboard' }),
			host,
			hdrCounts,
			softBadge
		]);
		var board = h('div', { class: 'cb-board' });
		var threads = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		threads.setAttribute('class', 'cb-threads');
		threads.setAttribute('aria-hidden', 'true');
		var columns = h('div', { class: 'cb-columns' });
		board.appendChild(threads);
		board.appendChild(columns);
		var drawer = h('aside', { class: 'cb-drawer', hidden: 'hidden', 'aria-live': 'polite' });
		var foot = h('footer', { class: 'cb-foot', role: 'status' });
		root.appendChild(head);
		root.appendChild(board);
		root.appendChild(drawer);
		root.appendChild(foot);
		wrap.appendChild(root);
		E = {
			root: root,
			host: host,
			hdrCounts: hdrCounts,
			softBadge: softBadge,
			board: board,
			threads: threads,
			columns: columns,
			drawer: drawer,
			foot: foot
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

		function build(acts) {
			P.cards = {};
			P.order = flatOrder(acts);
			E.columns.textContent = '';
			acts.forEach(function (a) {
				var col = h('div', { class: 'cb-col cb-col-' + a.id, role: 'group', 'aria-label': a.label });
				col.appendChild(h('h3', { class: 'cb-col-title', text: a.label }));
				var stack = h('div', { class: 'cb-stack' });
				a.ids.forEach(function (id) {
					var btn = h('button', {
						type: 'button',
						class: 'cb-card',
						'data-stage': id,
						'data-status': 'idle',
						'aria-expanded': 'false'
					}, [
						h('span', { class: 'cb-pin', 'aria-hidden': 'true' }),
						h('span', { class: 'cb-tab', 'aria-hidden': 'true' }),
						h('span', { class: 'cb-flag', hidden: 'hidden', text: 'Evidence Flag' }),
						h('b', { class: 'cb-name', text: labels[id] || id }),
						h('span', { class: 'cb-state' })
					]);
					btn.addEventListener('click', function () { toggle(id); });
					P.cards[id] = {
						el: btn,
						state: btn.querySelector('.cb-state'),
						flag: btn.querySelector('.cb-flag'),
						tab: btn.querySelector('.cb-tab'),
						st: 'idle',
						face: false
					};
					stack.appendChild(btn);
				});
				col.appendChild(stack);
				E.columns.appendChild(col);
			});
			scheduleThreads();
		}

		function toggle(id) {
			P.open = P.open === id ? '' : id;
			sync();
		}

		function cardCenter(el) {
			var br = E.board.getBoundingClientRect();
			var r = el.getBoundingClientRect();
			return { x: r.left + r.width / 2 - br.left, y: r.top + r.height * 0.35 - br.top };
		}

		function drawThreads() {
			P.threadRaf = 0;
			if (P.destroyed || !P.order.length) return;
			var br = E.board.getBoundingClientRect();
			E.threads.setAttribute('width', String(Math.max(1, br.width)));
			E.threads.setAttribute('height', String(Math.max(1, br.height)));
			E.threads.setAttribute('viewBox', '0 0 ' + br.width + ' ' + br.height);
			while (E.threads.firstChild) E.threads.removeChild(E.threads.firstChild);

			var m = getModel() || {};
			for (var i = 1; i < P.order.length; i++) {
				var fromId = P.order[i - 1];
				var toId = P.order[i];
				var fromC = P.cards[fromId];
				var toC = P.cards[toId];
				if (!fromC || !toC) continue;
				var a = cardCenter(fromC.el);
				var b = cardCenter(toC.el);
				var st = statusOf(toId, m);
				var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
				var midX = (a.x + b.x) / 2;
				var d = 'M' + a.x + ',' + a.y + ' C' + midX + ',' + a.y + ' ' + midX + ',' + b.y + ' ' + b.x + ',' + b.y;
				path.setAttribute('d', d);
				path.setAttribute('class', 'cb-thread' + (st === 'wip' ? ' is-live' : '') + (st === 'done' ? ' is-set' : ''));
				E.threads.appendChild(path);
			}
		}

		function scheduleThreads() {
			if (P.threadRaf) cancelAnimationFrame(P.threadRaf);
			P.threadRaf = requestAnimationFrame(drawThreads);
		}

		function renderDrawer(m) {
			var id = P.open;
			if (!id || !P.cards[id]) { E.drawer.hidden = true; E.drawer.textContent = ''; return; }
			var st = statusOf(id, m);
			var ln = lastLine(id, m);
			E.drawer.hidden = false;
			E.drawer.setAttribute('data-status', st);
			E.drawer.textContent = '';
			var close = h('button', { type: 'button', class: 'cb-close', 'aria-label': 'Close detail', text: '\u00d7' });
			close.addEventListener('click', function () { toggle(id); });
			E.drawer.appendChild(h('div', { class: 'cb-d-head' }, [
				h('b', { text: labels[id] || id }),
				h('code', { text: id }),
				h('span', { class: 'cb-d-status', text: STATUS_TEXT[st] }),
				close
			]));
			E.drawer.appendChild(h('p', {
				class: 'cb-d-line',
				text: ln ? (ln.time ? ln.time + '  ' : '') + (ln.text || ln.raw || '') : 'No log line for this check yet.'
			}));
		}

		function paintCard(id, st, softIdle, m) {
			var c = P.cards[id];
			if (!c) return;
			var face = softIdle;
			var was = P.prevStatus[id];
			if (st === 'done' && was === 'wip') {
				c.el.classList.add('cb-spring');
				c.el.addEventListener('animationend', function onSpring() {
					c.el.classList.remove('cb-spring');
					c.el.removeEventListener('animationend', onSpring);
				});
			}

			if (st !== c.st || c.face !== face) {
				c.st = st;
				c.face = face;
				c.el.setAttribute('data-status', st);
				c.el.classList.toggle('is-face-down', face);
				c.state.textContent = face ? 'Preview' : STATUS_TEXT[st];
				c.flag.hidden = st !== 'risk' && st !== 'fail';
				if (st === 'fail') c.flag.textContent = 'Evidence Flag';
				else if (st === 'risk') c.flag.textContent = 'Risk Flag';
				c.tab.classList.toggle('is-fail', st === 'fail');
				c.tab.classList.toggle('is-pass', st === 'done');
			}
			P.prevStatus[id] = st;
			c.el.setAttribute('aria-expanded', P.open === id ? 'true' : 'false');
			c.el.classList.toggle('is-open', P.open === id);
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel() || {};
			m.stages = m.stages || {};
			var acts = layout(m);
			var sig = acts.map(function (a) { return a.id + ':' + a.ids.join(','); }).join('|');
			if (sig !== P.sig) { P.sig = sig; build(acts); }

			var log = m.log || [];
			var soft = log.some(function (r) { return SOFT_RE.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var ids = Object.keys(P.cards);
			var counts = tally(m, ids);

			ids.forEach(function (id) {
				var st = statusOf(id, m);
				paintCard(id, st, soft && st === 'idle', m);
			});

			E.root.className = 'cb-root' + (soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '');
			E.host.textContent = m.host || '';
			E.hdrCounts.textContent = 'PASS ' + counts.pass + ' · RISK ' + counts.risk + ' · FAIL ' + counts.fail;
			E.foot.textContent =
				'Stages ' + ids.length +
				' · Evidence cards ' + ids.length +
				' · Pass ' + counts.pass + ' / Risk ' + counts.risk + ' / Fail ' + counts.fail;
			E.softBadge.hidden = soft ? false : true;
			renderDrawer(m);
			scheduleThreads();
		}

		if (typeof window !== 'undefined' && window.ResizeObserver) {
			var ro = new ResizeObserver(function () { scheduleThreads(); });
			ro.observe(E.board);
			P.ro = ro;
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				if (P.threadRaf) cancelAnimationFrame(P.threadRaf);
				if (P.ro) P.ro.disconnect();
				if (P.link && P.link.parentNode) P.link.parentNode.removeChild(P.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				P.cards = {};
				live = null;
			},
			snapshot: function () {
				var s = {};
				Object.keys(P.cards).forEach(function (id) { s[id] = P.cards[id].st; });
				return {
					statuses: s,
					open: P.open,
					hdr: E.hdrCounts.textContent,
					footer: E.foot.textContent,
					soft: E.root.classList.contains('is-soft'),
					frozen: E.root.classList.contains('freeze')
				};
			}
		};
	}

	window.ReviewCaseboard = {
		acts: ACTS.map(function (a) { return { id: a.id, label: a.label, stages: a.ids.slice() }; }),
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			live = create(
				wrap,
				typeof getModel === 'function' ? getModel : function () { return getModel && getModel.model ? getModel.model() : {}; },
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