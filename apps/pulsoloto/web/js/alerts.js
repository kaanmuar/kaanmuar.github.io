(function (global) {
	'use strict';

	const KEY = 'pl.alerts.v1';
	const CATEGORIES = ['draw_reminder', 'system', 'rg', 'marketing'];

	const CATEGORY_LABELS = {
		draw_reminder: 'Recordatorio de sorteo',
		system: 'Sistema',
		rg: 'Juego responsable',
		marketing: 'Novedades',
	};

	function defaultPrefs() {
		return {
			mute: {
				draw_reminder: false,
				system: false,
				rg: false,
				marketing: false,
			},
		};
	}

	function demoAlerts() {
		const base = Date.now();
		return [
			{
				id: 'demo-draw-baloto',
				category: 'draw_reminder',
				title: 'Baloto esta noche',
				body: 'El sorteo Baloto es hoy. Revisa tu combinación en el hub.',
				read: false,
				at: new Date(base - 3600000).toISOString(),
				deepLink: { route: 'hub', lotteryId: 'baloto' },
			},
			{
				id: 'demo-system-maint',
				category: 'system',
				title: 'Catálogo actualizado',
				body: 'Sincronizamos precios y horarios de sorteos (demo local).',
				read: false,
				at: new Date(base - 7200000).toISOString(),
				deepLink: { route: 'hub' },
			},
			{
				id: 'demo-rg-limit',
				category: 'rg',
				title: 'Revisa tu límite de gasto',
				body: 'Configura un tope semanal en perfil para jugar con calma.',
				read: true,
				at: new Date(base - 86400000).toISOString(),
				deepLink: { route: 'rg-tips' },
			},
			{
				id: 'demo-marketing-pro',
				category: 'marketing',
				title: 'Prueba Pulso Pro',
				body: 'OCR de tiquetes y más herramientas con Pro (pago simulado).',
				read: false,
				at: new Date(base - 90000000).toISOString(),
				deepLink: { route: 'profile' },
			},
			{
				id: 'demo-ticket-saved',
				category: 'draw_reminder',
				title: 'Tienes un ticket guardado',
				body: 'Abre tu último ticket térmico guardado en este dispositivo.',
				read: false,
				at: new Date(base - 1800000).toISOString(),
				deepLink: { route: 'ticket', ticketIndex: 0 },
			},
		];
	}

	function loadStore() {
		try {
			const raw = localStorage.getItem(KEY);
			if (!raw) return null;
			const data = JSON.parse(raw);
			if (!Array.isArray(data.alerts)) return null;
			const prefs = data.prefs || defaultPrefs();
			if (!prefs.mute) prefs.mute = defaultPrefs().mute;
			CATEGORIES.forEach((c) => {
				if (typeof prefs.mute[c] !== 'boolean') prefs.mute[c] = false;
			});
			return { alerts: data.alerts, prefs };
		} catch {
			return null;
		}
	}

	function saveStore(data) {
		localStorage.setItem(KEY, JSON.stringify(data));
	}

	function ensureStore() {
		let data = loadStore();
		if (!data) {
			data = { alerts: demoAlerts(), prefs: defaultPrefs() };
			saveStore(data);
		}
		return data;
	}

	const PulsoAlerts = {
		CATEGORIES,
		CATEGORY_LABELS,
		ensure() {
			return ensureStore();
		},
		get() {
			return ensureStore();
		},
		resetDemo() {
			const data = { alerts: demoAlerts(), prefs: defaultPrefs() };
			saveStore(data);
			return data;
		},
		isCategoryMuted(category) {
			const { prefs } = ensureStore();
			return !!prefs.mute[category];
		},
		setCategoryMuted(category, muted) {
			if (!CATEGORIES.includes(category)) return PulsoAlerts.get();
			const data = ensureStore();
			data.prefs.mute[category] = !!muted;
			saveStore(data);
			return data;
		},
		listVisible() {
			const { alerts, prefs } = ensureStore();
			return alerts.filter((a) => !prefs.mute[a.category]);
		},
		listAll() {
			return ensureStore().alerts;
		},
		unreadCount() {
			return PulsoAlerts.listVisible().filter((a) => !a.read).length;
		},
		markRead(id) {
			const data = ensureStore();
			const a = data.alerts.find((x) => x.id === id);
			if (a) a.read = true;
			saveStore(data);
			return a;
		},
		markAllRead() {
			const data = ensureStore();
			data.alerts.forEach((a) => {
				a.read = true;
			});
			saveStore(data);
			return data;
		},
		followDeepLink(alert, helpers) {
			if (!alert?.deepLink?.route) return null;
			const route = alert.deepLink.route;
			if (route === 'ticket' && helpers?.openTicketIndex != null) {
				helpers.openTicketIndex(Number(alert.deepLink.ticketIndex) || 0);
				return 'ticket';
			}
			return route;
		},
	};

	global.PulsoAlerts = PulsoAlerts;
})(typeof window !== 'undefined' ? window : global);
