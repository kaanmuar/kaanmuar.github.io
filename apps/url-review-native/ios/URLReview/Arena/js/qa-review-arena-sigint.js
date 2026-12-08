/* A2 SIGINT Wall: ACQUIRE→SYNTH nodes, SVG traces, telemetry rail, monitor strip. FACTS only.
   Entry: ReviewSigint.mount(wrap, getModel) -> { sync(), destroy(), snapshot() }. */
(function () {
	'use strict';

	var CSS_HREF = 'css/qa-review-arena-sigint.css';
	var COLS = [
		{ id: 'acquire', label: 'ACQUIRE', ids: ['fields', 'https', 'dns', 'open', 'psi-ask'] },
		{ id: 'map', label: 'MAP', ids: ['robots', 'crawl', 'pages'] },
		{ id: 'render', label: 'RENDER', ids: ['browser', 'axe', 'a11y', 'lighthouse'] },
		{ id: 'threat', label: 'THREAT', ids: ['security', 'malware', 'webrisk', 'blocklist', 'lookalike', 'wordpress', 'mail'] },
		{ id: 'synth', label: 'SYNTH', ids: ['cases', 'score', 'sign', 'save'] }
	];
	var STATUS_TEXT = { idle: 'Waiting', wip: 'Working', done: 'Confirmed', fail: 'Failed', risk: 'Risk', skip: 'Skipped' };
	var TRACE_ON = { wip: 1, done: 1, fail: 1, risk: 1 };
	var NUM_RE = /-?\d+(?:\.\d+)?%?/g;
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

	function resolveSource(getModel) {
		if (typeof getModel === 'function') return { model: getModel };
		return getModel || {};
	}

	function labelMap(api) {
		var map = {};
		var F = window.ReviewArenaFacts;
		var list = (api.stages || (F && F.STAGES) || []);
		list.forEach(function (s) { map[s.id] = s.label || s.id; });
		return map;
	}

	function layout(m) {
		var keys = Object.keys(m.stages || {});
		var seen = {};
		var out = COLS.map(function (c) {
			var ids = c.ids.filter(function (id) { return keys.indexOf(id) >= 0; });
			ids.forEach(function (id) { seen[id] = 1; });
			return { id: c.id, label: c.label, ids: ids };
		});
		var rest = keys.filter(function (id) { return !seen[id]; });
		if (rest.length) out.push({ id: 'other', label: 'OTHER', ids: rest });
		return out.filter(function (c) { return c.ids.length; });
	}

	function extractTelemetry(log) {
		var seen = {};
		var out = [];
		var lines = log || [];
		for (var i = lines.length - 1; i >= 0 && out.length < 8; i--) {
			var txt = String(lines[i].text || lines[i].raw || '');
			var nums = txt.match(NUM_RE);
			if (!nums) continue;
			nums.forEach(function (n) {
				var key = n;
				if (seen[key]) return;
				seen[key] = 1;
				out.unshift({ value: n, stage: lines[i].stage || '' });
			});
		}
		return out;
	}

	function create(wrap, source, opts) {
		var api = resolveSource(source);
		var getModel = function () { return (api.model ? api.model() : {}) || {}; };
		var labels = labelMap(api);
		var P = { nodes: {}, sig: '', open: '', destroyed: false, link: null, cols: [], order: [] };
		var E = {};

		if (!document.querySelector('link[data-ra-sigint]')) {
			P.link = h('link', {
				rel: 'stylesheet',
				href: (opts && opts.css) || api.css || CSS_HREF,
				'data-ra-sigint': '1'
			});
			document.head.appendChild(P.link);
		}

		var root = h('section', { class: 'sw-root', 'aria-label': 'SIGINT operations wall' });
		var head = h('header', { class: 'sw-head' }, [
			h('span', { class: 'sw-badge', text: 'SIGINT WALL' }),
			h('span', { class: 'sw-host' }),
			h('p', { class: 'sw-count', role: 'status' })
		]);
		var main = h('div', { class: 'sw-main' });
		var wall = h('div', { class: 'sw-wall' });
		var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('class', 'sw-traces');
		svg.setAttribute('aria-hidden', 'true');
		var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
		svg.appendChild(g);
		var grid = h('div', { class: 'sw-grid' });
		wall.appendChild(svg);
		wall.appendChild(grid);

		var telem = h('aside', { class: 'sw-telem', 'aria-label': 'Telemetry' }, [
			h('h2', { class: 'sw-telem-title', text: 'Telemetry' }),
			h('div', { class: 'sw-telem-body' })
		]);

		main.appendChild(wall);
		main.appendChild(telem);

		var monitor = h('footer', { class: 'sw-monitor', 'aria-live': 'polite' }, [
			h('span', { class: 'sw-monitor-label', text: 'MONITOR' }),
			h('span', { class: 'sw-monitor-line' })
		]);
		var detail = h('aside', { class: 'sw-detail', hidden: 'hidden', 'aria-live': 'polite' });

		root.appendChild(head);
		root.appendChild(main);
		root.appendChild(monitor);
		root.appendChild(detail);
		wrap.appendChild(root);

		E = {
			root: root,
			host: head.querySelector('.sw-host'),
			count: head.querySelector('.sw-count'),
			wall: wall,
			svg: svg,
			g: g,
			grid: grid,
			telemBody: telem.querySelector('.sw-telem-body'),
			monitorLine: monitor.querySelector('.sw-monitor-line'),
			detail: detail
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

		function build(cols) {
			P.nodes = {};
			P.cols = cols;
			P.order = [];
			cols.forEach(function (c) { P.order = P.order.concat(c.ids); });
			E.grid.textContent = '';
			cols.forEach(function (c) {
				var col = h('div', { class: 'sw-col sw-col-' + c.id, role: 'group', 'aria-label': c.label });
				col.appendChild(h('h3', { class: 'sw-col-title', text: c.label }));
				var stack = h('div', { class: 'sw-nodes' });
				c.ids.forEach(function (id) {
					var btn = h('button', {
						type: 'button',
						class: 'sw-node',
						'data-stage': id,
						'data-status': 'idle',
						'aria-expanded': 'false'
					}, [
						h('span', { class: 'sw-node-dot', 'aria-hidden': 'true' }),
						h('b', { class: 'sw-node-label', text: labels[id] || id }),
						h('span', { class: 'sw-node-state' })
					]);
					btn.addEventListener('click', function () { toggle(id); });
					P.nodes[id] = { el: btn, state: btn.querySelector('.sw-node-state'), st: 'idle' };
					stack.appendChild(btn);
				});
				col.appendChild(stack);
				E.grid.appendChild(col);
			});
		}

		function toggle(id) {
			P.open = P.open === id ? '' : id;
			sync();
		}

		function renderDetail(m) {
			var id = P.open;
			if (!id || !P.nodes[id]) {
				E.detail.hidden = true;
				E.detail.textContent = '';
				return;
			}
			var st = statusOf(id, m);
			var ln = lastLine(id, m);
			E.detail.hidden = false;
			E.detail.setAttribute('data-status', st);
			E.detail.textContent = '';
			var close = h('button', { type: 'button', class: 'sw-close', 'aria-label': 'Close detail', text: '\u00d7' });
			close.addEventListener('click', function () { toggle(id); });
			E.detail.appendChild(h('div', { class: 'sw-d-head' }, [
				h('b', { text: labels[id] || id }),
				h('code', { text: id }),
				h('span', { class: 'sw-d-status', text: STATUS_TEXT[st] }),
				close
			]));
			E.detail.appendChild(h('p', {
				class: 'sw-d-line',
				text: ln ? (ln.time ? ln.time + '  ' : '') + (ln.text || ln.raw || '') : 'No log line for this stage yet.'
			}));
		}

		function paintTelemetry(m) {
			var items = extractTelemetry(m.log);
			E.telemBody.textContent = '';
			if (!items.length) {
				E.telemBody.appendChild(h('p', { class: 'sw-telem-wait', text: 'Awaiting signal' }));
				return;
			}
			items.forEach(function (item) {
				E.telemBody.appendChild(h('div', { class: 'sw-telem-counter' }, [
					h('span', { class: 'sw-telem-val', text: item.value }),
					h('span', { class: 'sw-telem-src', text: item.stage || 'log' })
				]));
			});
		}

		function paintMonitor(m) {
			var log = m.log || [];
			if (!log.length) {
				E.monitorLine.textContent = 'No signal yet.';
				return;
			}
			var r = log[log.length - 1];
			E.monitorLine.textContent = (r.time ? r.time + '  ' : '') + (r.text || r.raw || '');
		}

		function nodeCenter(el) {
			var wr = E.wall.getBoundingClientRect();
			var r = el.getBoundingClientRect();
			return { x: r.left - wr.left + r.width / 2, y: r.top - wr.top + r.height / 2 };
		}

		function splinePath(a, b) {
			var mx = (a.x + b.x) / 2;
			return 'M' + a.x + ',' + a.y + ' C' + mx + ',' + a.y + ' ' + mx + ',' + b.y + ' ' + b.x + ',' + b.y;
		}

		function paintTraces(m) {
			while (E.g.firstChild) E.g.removeChild(E.g.firstChild);
			var w = E.wall.clientWidth;
			var hgt = E.wall.clientHeight;
			E.svg.setAttribute('viewBox', '0 0 ' + Math.max(w, 1) + ' ' + Math.max(hgt, 1));
			E.svg.setAttribute('width', String(w));
			E.svg.setAttribute('height', String(hgt));
			var ids = P.order;
			for (var i = 0; i < ids.length - 1; i++) {
				var aId = ids[i];
				var bId = ids[i + 1];
				var aN = P.nodes[aId];
				var bN = P.nodes[bId];
				if (!aN || !bN) continue;
				var sa = statusOf(aId, m);
				var sb = statusOf(bId, m);
				if (!TRACE_ON[sa] && !TRACE_ON[sb]) continue;
				if (sa === 'idle' && sb === 'idle') continue;
				if (sa === 'skip' && sb === 'skip') continue;
				var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
				p.setAttribute('d', splinePath(nodeCenter(aN.el), nodeCenter(bN.el)));
				p.setAttribute('class', 'sw-trace');
				if (sb === 'fail' || sa === 'fail') p.setAttribute('data-sever', '1');
				else if (sb === 'wip' || sa === 'wip') p.setAttribute('data-live', '1');
				E.g.appendChild(p);
			}
		}

		function sync() {
			if (P.destroyed) return;
			var m = getModel();
			m.stages = m.stages || {};
			var cols = layout(m);
			var sig = cols.map(function (c) { return c.id + ':' + c.ids.join(','); }).join('|');
			if (sig !== P.sig) {
				P.sig = sig;
				build(cols);
			}

			var log = m.log || [];
			var soft = log.some(function (r) { return /^Soft preview/.test(String(r.raw || r.text || '')); });
			var stopped = m.anomaly === 'stop' || m.run === 'stopping' || m.run === 'stopped';
			var ids = Object.keys(P.nodes);
			var confirmed = 0;
			ids.forEach(function (id) {
				var n = P.nodes[id];
				var st = statusOf(id, m);
				if (st === 'done') confirmed++;
				var frost = soft && st === 'idle';
				if (st !== n.st || n.frost !== frost) {
					n.st = st;
					n.frost = frost;
					n.el.setAttribute('data-status', st);
					n.el.classList.toggle('sw-soft-rest', frost);
					n.state.textContent = STATUS_TEXT[st];
				}
				n.el.setAttribute('aria-expanded', P.open === id ? 'true' : 'false');
				n.el.classList.toggle('is-open', P.open === id);
			});

			E.root.className = 'sw-root' + (soft ? ' is-soft' : '') + (stopped ? ' freeze' : '') + (m.run ? ' run-' + m.run : '');
			E.count.textContent = 'Confirmed ' + confirmed + ' of ' + ids.length;
			E.host.textContent = m.host || '';
			paintTelemetry(m);
			paintMonitor(m);
			renderDetail(m);
			paintTraces(m);
		}

		return {
			sync: sync,
			destroy: function () {
				P.destroyed = true;
				if (P.link && P.link.parentNode) P.link.parentNode.removeChild(P.link);
				if (root.parentNode) root.parentNode.removeChild(root);
				P.nodes = {};
				live = null;
			},
			snapshot: function () {
				var s = {};
				Object.keys(P.nodes).forEach(function (id) { s[id] = P.nodes[id].st; });
				var confirmed = Object.keys(s).filter(function (id) { return s[id] === 'done'; }).length;
				return {
					statuses: s,
					open: P.open,
					count: E.count.textContent,
					confirmed: confirmed,
					total: Object.keys(s).length,
					soft: E.root.classList.contains('is-soft'),
					frozen: E.root.classList.contains('freeze')
				};
			}
		};
	}

	window.ReviewSigint = {
		cols: COLS.map(function (c) { return { id: c.id, label: c.label, ids: c.ids.slice() }; }),
		mount: function (wrap, getModel, opts) {
			if (live) live.destroy();
			var source = typeof getModel === 'function' ? getModel : getModel;
			var options = opts || (getModel && typeof getModel === 'object' ? { css: getModel.css } : null);
			live = create(wrap, source, options);
			live.sync();
			return live;
		},
		sync: function () { if (live) live.sync(); },
		destroy: function () { if (live) live.destroy(); },
		snapshot: function () { return live ? live.snapshot() : null; }
	};
})();