(function (global) {
	'use strict';

	const DAY_ES = { sun: 'Dom', mon: 'Lun', tue: 'Mar', wed: 'Mié', thu: 'Jue', fri: 'Vie', sat: 'Sáb' };
	const DAY_IDX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

	let catalog = null;
	let pane = 'hoy';
	let lotteryId = 'baloto';

	function catalogUrl() {
		return global.__PL_CATALOG_URL || '/data/catalog.json';
	}

	async function loadCatalog() {
		if (catalog) return catalog;
		const res = await fetch(catalogUrl());
		if (!res.ok) throw new Error('catalog fetch ' + res.status);
		catalog = await res.json();
		return catalog;
	}

	function getLottery(id) {
		return catalog?.lotteries?.find((l) => l.id === id) || null;
	}

	function seededPick(seed, max, count, taken = new Set()) {
		const out = [];
		let s = seed;
		while (out.length < count && out.length < max) {
			s = (s * 1103515245 + 12345) & 0x7fffffff;
			const n = (s % max) + 1;
			if (!taken.has(n)) {
				taken.add(n);
				out.push(n);
			}
		}
		return out.sort((a, b) => a - b);
	}

	function mockLastDraw(lot) {
		const base = lot.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
		const main = seededPick(base + 7, lot.mainMax, lot.mainCount);
		const bonus = lot.bonusMax != null ? seededPick(base + 99, lot.bonusMax, 1)[0] : null;
		return {
			drawNumber: 1000 + (base % 400),
			drawDateCOT: '2025-12-11',
			main,
			bonus,
			source: 'demo-mock',
		};
	}

	function mockHotCold(lot) {
		const base = lot.id.length * 17 + new Date().getDate();
		const hot = seededPick(base, lot.mainMax, Math.min(5, lot.mainCount + 2));
		const cold = seededPick(base + 500, lot.mainMax, Math.min(5, lot.mainCount + 2), new Set(hot));
		return { hot, cold };
	}

	function nextDrawLabel(lot) {
		const now = new Date();
		const today = now.getDay();
		const days = (lot.drawDays || []).map((d) => DAY_IDX[d]).filter((n) => n != null);
		if (!days.length) return '—';
		let add = 0;
		for (let i = 0; i < 14; i++) {
			const d = (today + i) % 7;
			if (days.includes(d)) {
				add = i;
				break;
			}
		}
		const when = new Date(now);
		when.setDate(when.getDate() + add);
		const drawDaysEs = (lot.drawDays || []).map((d) => DAY_ES[d] || d).join(' · ');
		return `${when.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' })} · días: ${drawDaysEs}`;
	}

	function setPane(next) {
		pane = next;
	}

	function setLottery(id) {
		lotteryId = id;
	}

	function paneHtml(lot) {
		if (!lot) return '<p class="sub">Elige una lotería.</p>';
		if (pane === 'pasado') {
			const draw = mockLastDraw(lot);
			const balls = draw.main.map((n) => `<i class="ball anim-ball">${n}</i>`).join('');
			const bonus =
				draw.bonus != null ? `<p class="sub" style="text-align:center">Complementario: <b>${draw.bonus}</b></p>` : '';
			return `<div class="card">
        <p class="eyebrow">ÚLTIMO SORTEO (DEMO)</p>
        <p class="sub">Sorteo #${draw.drawNumber} · ${draw.drawDateCOT}</p>
        <div class="balls">${balls}</div>
        ${bonus}
        <p class="disclaimer">Datos ilustrativos; consulta fuentes oficiales para resultados reales.</p>
      </div>
      <div class="card">
        <b class="serif">Buscador</b>
        <p class="sub">Próximamente: fecha, número y comparativas descriptivas.</p>
      </div>`;
		}
		if (pane === 'hoy') {
			const { hot, cold } = mockHotCold(lot);
			const fmt = (arr) => arr.map((n) => `<i class="ball">${n}</i>`).join('');
			return `<div class="card">
        <p class="eyebrow">PULSO DEL DÍA (DEMO)</p>
        <p class="sub">Contexto recreativo para ${lot.name}. No sustituye sorteos oficiales.</p>
      </div>
      <div class="card terra">
        <p class="eyebrow" style="color:#fff">FRECUENCIAS DESCRIPTIVAS</p>
        <p class="disclaimer" style="color:rgba(255,255,255,.9);text-align:center;margin-bottom:.5rem"><strong>descriptivo, sin predicción</strong></p>
        <p style="font-size:.75rem;opacity:.9;margin:.25rem 0">Calientes (demo)</p>
        <div class="balls">${fmt(hot)}</div>
        <p style="font-size:.75rem;opacity:.9;margin:.25rem 0">Fríos (demo)</p>
        <div class="balls">${fmt(cold)}</div>
      </div>`;
		}
		// futuro
		return `<div class="card">
      <p class="eyebrow">PRÓXIMO SORTEO</p>
      <p><strong class="serif">${nextDrawLabel(lot)}</strong></p>
      <p class="sub">Cierre POS ~${lot.cutoffMinutesBefore || 60} min antes (${lot.drawTimeCOT || '—'} COT).</p>
      <p class="disclaimer">Acumulados y jackpots reales vendrán del catálogo ops (W6).</p>
    </div>
    <div class="card">
      <b class="serif">Plan semanal</b>
      <p class="sub">Pack por días activos (${(lot.drawDays || []).map((d) => DAY_ES[d]).join(', ')}) — stub W4.</p>
    </div>`;
	}

	function render(root) {
		if (!root || !catalog) return;
		const lot = getLottery(lotteryId);
		const list = catalog.lotteries
			.filter((l) => l.active !== false)
			.map(
				(l) =>
					`<button type="button" class="hub-lot ${l.id === lotteryId ? 'on' : ''}" data-lid="${l.id}">${l.shortName || l.name}</button>`
			)
			.join('');

		root.innerHTML = `
      <div class="seg" role="tablist" aria-label="Línea de tiempo">
        <button type="button" role="tab" data-pane="pasado" class="${pane === 'pasado' ? 'on' : ''}">PASADO</button>
        <button type="button" role="tab" data-pane="hoy" class="${pane === 'hoy' ? 'on' : ''}">HOY</button>
        <button type="button" role="tab" data-pane="futuro" class="${pane === 'futuro' ? 'on' : ''}">FUTURO</button>
      </div>
      <div class="hub-lot-list">${list}</div>
      <div id="hub-pane-body">${paneHtml(lot)}</div>
    `;

		root.querySelectorAll('[data-pane]').forEach((btn) => {
			btn.addEventListener('click', () => {
				setPane(btn.dataset.pane);
				render(root);
			});
		});
		root.querySelectorAll('[data-lid]').forEach((btn) => {
			btn.addEventListener('click', () => {
				setLottery(btn.dataset.lid);
				render(root);
			});
		});
	}

	async function init(root) {
		await loadCatalog();
		render(root);
		return { pane, lotteryId, catalog };
	}

	global.PulsoHub = {
		loadCatalog,
		get catalog() {
			return catalog;
		},
		getLottery,
		mockLastDraw,
		mockHotCold,
		setPane,
		setLottery,
		init,
		render,
		getState: () => ({ pane, lotteryId }),
	};
})(typeof window !== 'undefined' ? window : globalThis);
