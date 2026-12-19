(function (global) {
	'use strict';

	const KEY = 'pl.auth.v1';

	let readyResolve;
	const ready = new Promise((resolve) => {
		readyResolve = resolve;
	});

	function loadStore() {
		try {
			const raw = localStorage.getItem(KEY);
			if (!raw) return { accounts: {}, session: null };
			const parsed = JSON.parse(raw);
			return {
				accounts: parsed.accounts || {},
				session: parsed.session || null,
			};
		} catch {
			return { accounts: {}, session: null };
		}
	}

	function saveStore(store) {
		localStorage.setItem(KEY, JSON.stringify(store));
	}

	function uid() {
		return 'pl_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
	}

	function isAdultYear(dobYear) {
		const year = Number(dobYear);
		const nowY = new Date().getFullYear();
		if (!year || year > nowY - 18 || year < nowY - 120) return false;
		return true;
	}

	function session() {
		const { session: s } = loadStore();
		if (s && s.tier === 'pro') {
			return {
				tier: 'pro',
				email: s.email || null,
				dobYear: s.dobYear ?? null,
				uid: s.uid || null,
				at: s.at,
			};
		}
		if (s && s.tier === 'registered' && s.email) {
			return {
				tier: 'registered',
				email: s.email,
				dobYear: s.dobYear,
				uid: s.uid,
				at: s.at,
			};
		}
		return { tier: 'guest', email: null, dobYear: null, uid: null, at: null };
	}

	/** Stub W3/W4 — activa Pro local sin Firebase */
	function setProMock({ email, uid: uidOverride } = {}) {
		const store = loadStore();
		const prev = store.session || {};
		store.session = {
			tier: 'pro',
			email: email || prev.email || 'pro@demo.co',
			dobYear: prev.dobYear,
			uid: uidOverride || prev.uid || uid(),
			at: new Date().toISOString(),
		};
		saveStore(store);
		return { ok: true, session: store.session };
	}

	function register({ email, dobYear } = {}) {
		const mail = String(email || '')
			.trim()
			.toLowerCase();
		if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
			return { ok: false, reason: 'invalid_email' };
		}
		if (!isAdultYear(dobYear)) {
			return { ok: false, reason: 'under18' };
		}
		const store = loadStore();
		const year = Number(dobYear);
		const rec = store.accounts[mail] || {
			email: mail,
			dobYear: year,
			uid: uid(),
			createdAt: new Date().toISOString(),
		};
		rec.dobYear = year;
		store.accounts[mail] = rec;
		store.session = {
			tier: 'registered',
			email: mail,
			dobYear: year,
			uid: rec.uid,
			at: new Date().toISOString(),
		};
		saveStore(store);
		return { ok: true, session: store.session };
	}

	function login({ email } = {}) {
		const mail = String(email || '')
			.trim()
			.toLowerCase();
		if (!mail) return { ok: false, reason: 'invalid_email' };
		const store = loadStore();
		const rec = store.accounts[mail];
		if (!rec) return { ok: false, reason: 'not_found' };
		store.session = {
			tier: 'registered',
			email: mail,
			dobYear: rec.dobYear,
			uid: rec.uid,
			at: new Date().toISOString(),
		};
		saveStore(store);
		return { ok: true, session: store.session };
	}

	function logout() {
		const store = loadStore();
		store.session = { tier: 'guest', email: null, dobYear: null, uid: null, at: new Date().toISOString() };
		saveStore(store);
		return { ok: true, session: store.session };
	}

	function clear() {
		localStorage.removeItem(KEY);
	}

	// Firebase-shaped entry: await PulsoAuth.ready before auth UI
	queueMicrotask(() => {
		if (readyResolve) readyResolve({ provider: 'mock-local', key: KEY });
	});

	global.PulsoAuth = {
		ready,
		register,
		login,
		logout,
		session,
		setProMock,
		clear,
		isAdultYear,
		loadStore,
	};
})(typeof window !== 'undefined' ? window : globalThis);
