(function (global) {
	'use strict';

	const ADMIN_KEY = 'pl.admin.v1';
	const AUDIT_KEY = 'pl.audit.v1';
	const DELETE_KEY = 'pl.deleteRequest.v1';

	function loadAdmin() {
		try {
			const raw = localStorage.getItem(ADMIN_KEY);
			if (!raw) return { session: null, killSwitch: false };
			const parsed = JSON.parse(raw);
			return {
				session: parsed.session || null,
				killSwitch: !!parsed.killSwitch,
			};
		} catch {
			return { session: null, killSwitch: false };
		}
	}

	function saveAdmin(data) {
		localStorage.setItem(ADMIN_KEY, JSON.stringify(data));
	}

	function loadAudit() {
		try {
			const raw = localStorage.getItem(AUDIT_KEY);
			if (!raw) return [];
			const arr = JSON.parse(raw);
			return Array.isArray(arr) ? arr : [];
		} catch {
			return [];
		}
	}

	function appendAudit(entry) {
		const log = loadAudit();
		log.push({
			at: new Date().toISOString(),
			...entry,
		});
		localStorage.setItem(AUDIT_KEY, JSON.stringify(log));
		return log;
	}

	function isAdmin() {
		const { session } = loadAdmin();
		return !!(session && session.role === 'admin');
	}

	function loginStub({ email } = {}) {
		const mail = String(email || 'admin@pulso.co')
			.trim()
			.toLowerCase();
		const data = loadAdmin();
		data.session = {
			role: 'admin',
			email: mail,
			at: new Date().toISOString(),
		};
		saveAdmin(data);
		appendAudit({ action: 'admin.login', detail: mail });
		return { ok: true, session: data.session };
	}

	function logout() {
		const data = loadAdmin();
		const prev = data.session?.email;
		data.session = null;
		saveAdmin(data);
		if (prev) appendAudit({ action: 'admin.logout', detail: prev });
		return { ok: true };
	}

	function setKillSwitch(on) {
		const data = loadAdmin();
		data.killSwitch = !!on;
		saveAdmin(data);
		appendAudit({ action: 'kill_switch', detail: data.killSwitch ? 'on' : 'off' });
		return data.killSwitch;
	}

	function getKillSwitch() {
		return !!loadAdmin().killSwitch;
	}

	function loadDeleteQueue() {
		try {
			const raw = localStorage.getItem(DELETE_KEY);
			if (!raw) return [];
			const one = JSON.parse(raw);
			return one?.at ? [one] : [];
		} catch {
			return [];
		}
	}

	global.PulsoAdmin = {
		ADMIN_KEY,
		AUDIT_KEY,
		DELETE_KEY,
		loadAdmin,
		saveAdmin,
		loadAudit,
		appendAudit,
		isAdmin,
		loginStub,
		logout,
		setKillSwitch,
		getKillSwitch,
		loadDeleteQueue,
	};
})(typeof window !== 'undefined' ? window : globalThis);
