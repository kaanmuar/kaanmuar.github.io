(function () {
	'use strict';

	if (!window.PulsoAdmin?.isAdmin()) {
		window.location.replace('403.html');
		return;
	}

	const $ = (sel) => document.querySelector(sel);

	async function loadCatalogSummary() {
		const el = $('#admin-catalog-summary');
		if (!el) return;
		try {
			const res = await fetch('/data/catalog.json');
			const data = await res.json();
			const active = (data.lotteries || []).filter((l) => l.active !== false);
			el.textContent = `${active.length} loterías activas · v${data.version || 1}`;
		} catch {
			el.textContent = 'No se pudo cargar catálogo (stub).';
		}
	}

	function renderSkus() {
		const el = $('#admin-sku-summary');
		if (!el) return;
		el.innerHTML = '<p><strong>gratis</strong> — $0 COP</p><p><strong>pro</strong> — $12.900 COP/mes (mock Wompi)</p>';
	}

	function renderPrivacyQueue() {
		const list = $('#admin-privacy-queue');
		if (!list) return;
		const items = PulsoAdmin.loadDeleteQueue();
		list.innerHTML = '';
		if (!items.length) {
			list.innerHTML = '<li class="sub">Sin solicitudes pendientes.</li>';
			return;
		}
		items.forEach((req) => {
			const li = document.createElement('li');
			li.textContent = `${req.email || '(sin correo)'} · ${req.status || 'pending'} · ${req.at}`;
			list.appendChild(li);
		});
	}

	function renderAudit() {
		const list = $('#admin-audit-log');
		if (!list) return;
		const log = PulsoAdmin.loadAudit().slice(-12).reverse();
		list.innerHTML = '';
		if (!log.length) {
			list.innerHTML = '<li class="sub">Bitácora vacía.</li>';
			return;
		}
		log.forEach((row) => {
			const li = document.createElement('li');
			li.textContent = `${row.at} — ${row.action}${row.detail ? ': ' + row.detail : ''}`;
			list.appendChild(li);
		});
	}

	function bindKillSwitch() {
		const toggle = $('#admin-kill-switch');
		if (!toggle) return;
		toggle.checked = PulsoAdmin.getKillSwitch();
		toggle.addEventListener('change', () => {
			PulsoAdmin.setKillSwitch(toggle.checked);
			const status = $('#admin-kill-status');
			if (status) status.textContent = toggle.checked ? 'ACTIVO — app en modo mantenimiento' : 'Inactivo';
			renderAudit();
		});
		const status = $('#admin-kill-status');
		if (status) {
			status.textContent = toggle.checked ? 'ACTIVO — app en modo mantenimiento' : 'Inactivo';
		}
	}

	function bindHeader() {
		const s = PulsoAdmin.loadAdmin().session;
		const who = $('#admin-session-email');
		if (who && s) who.textContent = s.email;
		const logoutBtn = $('#btn-admin-logout');
		if (logoutBtn) {
			logoutBtn.addEventListener('click', () => {
				PulsoAdmin.logout();
				window.location.replace('login.html');
			});
		}
	}

	document.addEventListener('DOMContentLoaded', () => {
		bindHeader();
		loadCatalogSummary();
		renderSkus();
		renderPrivacyQueue();
		renderAudit();
		bindKillSwitch();
	});
})();
