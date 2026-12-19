(function (global) {
	'use strict';

	const KEY = 'pl.push.v1';
	const ALERTS_KEY = 'pl.alerts.v1';
	const CATEGORIES = ['draw_reminder', 'system', 'rg', 'marketing'];

	function defaultStore() {
		return {
			permission: 'default',
			fcmToken: null,
			subscribedTopics: {
				draw_reminder: true,
				system: true,
				rg: true,
				marketing: true,
			},
			queue: [],
		};
	}

	function loadStore() {
		try {
			const raw = localStorage.getItem(KEY);
			if (!raw) return null;
			const data = JSON.parse(raw);
			if (!Array.isArray(data.queue)) data.queue = [];
			if (!data.subscribedTopics) data.subscribedTopics = defaultStore().subscribedTopics;
			CATEGORIES.forEach((c) => {
				if (typeof data.subscribedTopics[c] !== 'boolean') data.subscribedTopics[c] = true;
			});
			return data;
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
			data = defaultStore();
			saveStore(data);
		}
		return data;
	}

	function addAlertFromPush(msg) {
		if (!global.PulsoAlerts) return null;
		const existing = PulsoAlerts.get().alerts.find((a) => a.id === msg.id);
		if (existing) return existing;
		let raw;
		try {
			raw = localStorage.getItem(ALERTS_KEY);
		} catch {
			return null;
		}
		const data = raw ? JSON.parse(raw) : { alerts: [], prefs: PulsoAlerts.get().prefs };
		const alert = {
			id: msg.id,
			category: msg.category,
			title: msg.title,
			body: msg.body,
			read: false,
			at: msg.enqueuedAt || new Date().toISOString(),
			deepLink: msg.deepLink || null,
			source: 'push',
		};
		if (!Array.isArray(data.alerts)) data.alerts = [];
		data.alerts.unshift(alert);
		localStorage.setItem(ALERTS_KEY, JSON.stringify(data));
		return alert;
	}

	const PulsoPush = {
		KEY,
		CATEGORIES,

		ensure() {
			return ensureStore();
		},

		get() {
			return ensureStore();
		},

		resetDemo() {
			const data = defaultStore();
			saveStore(data);
			return data;
		},

		isCategorySubscribed(category) {
			const { subscribedTopics } = ensureStore();
			return !!subscribedTopics[category];
		},

		/** Mirror PulsoAlerts mute prefs → FCM topic subscription stub */
		syncCategoryPrefsFromAlerts() {
			if (!global.PulsoAlerts) return PulsoPush.get();
			const data = ensureStore();
			CATEGORIES.forEach((c) => {
				data.subscribedTopics[c] = !PulsoAlerts.isCategoryMuted(c);
			});
			saveStore(data);
			return data;
		},

		/** Un/mute in PulsoAlerts and sync topics */
		setCategorySubscribed(category, subscribed) {
			if (!CATEGORIES.includes(category)) return PulsoPush.get();
			if (global.PulsoAlerts) {
				PulsoAlerts.setCategoryMuted(category, !subscribed);
			}
			const data = ensureStore();
			data.subscribedTopics[category] = !!subscribed;
			saveStore(data);
			return data;
		},

		async requestPermission() {
			let browserStatus = 'default';
			if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
				try {
					browserStatus = await Notification.requestPermission();
				} catch {
					browserStatus = 'default';
				}
			}
			const data = ensureStore();
			// Demo stub: always enable FCM-shaped local queue (real OS permission tracked separately).
			data.permission = 'granted';
			data.browserPermission = browserStatus;
			data.fcmToken = data.fcmToken || 'mock-fcm-' + Date.now().toString(36);
			PulsoPush.syncCategoryPrefsFromAlerts();
			saveStore(data);
			return { ok: true, status: 'granted', token: data.fcmToken, browserStatus };
		},

		permissionStatus() {
			return ensureStore().permission;
		},

		/** FCM-shaped payload → local queue (no network) */
		enqueueMock(payload) {
			if (!payload?.category || !CATEGORIES.includes(payload.category)) {
				return { ok: false, error: 'invalid_category' };
			}
			const data = ensureStore();
			const item = {
				id: payload.id || 'push-' + Date.now().toString(36),
				category: payload.category,
				title: payload.title || 'PulsoLoto',
				body: payload.body || '',
				deepLink: payload.deepLink || null,
				enqueuedAt: new Date().toISOString(),
			};
			data.queue.push(item);
			saveStore(data);
			return { ok: true, item };
		},

		pendingCount() {
			return ensureStore().queue.length;
		},

		/**
		 * Drain queue: skip muted categories; ingest rest into PulsoAlerts.
		 * @param {{ openTicketIndex?: function, navigate?: function, autoDeepLinkLast?: boolean }} helpers
		 */
		processQueue(helpers) {
			const data = ensureStore();
			const pending = data.queue.splice(0);
			saveStore(data);
			const ingested = [];
			let lastRouted = null;

			for (const msg of pending) {
				if (global.PulsoAlerts && PulsoAlerts.isCategoryMuted(msg.category)) continue;
				if (!PulsoPush.isCategorySubscribed(msg.category)) continue;
				const alert = addAlertFromPush(msg);
				if (alert) ingested.push(alert);
			}

			if (helpers?.autoDeepLinkLast && ingested.length && global.PulsoAlerts) {
				const alert = ingested[ingested.length - 1];
				PulsoAlerts.markRead(alert.id);
				const route = PulsoAlerts.followDeepLink(alert, {
					openTicketIndex: helpers.openTicketIndex,
				});
				if (route && helpers.navigate) {
					helpers.navigate(route);
					lastRouted = route;
				}
			}

			return { ingested, lastRouted, drained: pending.length };
		},

		followDeepLink(alert, helpers) {
			if (!global.PulsoAlerts) return null;
			return PulsoAlerts.followDeepLink(alert, helpers);
		},
	};

	global.PulsoPush = PulsoPush;
})(typeof window !== 'undefined' ? window : global);
