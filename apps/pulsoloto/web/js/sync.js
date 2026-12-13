/**
 * PulsoLoto W8 — sync tickets offline-first (pl.tickets.v1 ↔ pl.firestore.v1).
 */
(function (global) {
	'use strict';

	const TICKETS_KEY = 'pl.tickets.v1';

	function leerTicketsLocal() {
		try {
			return JSON.parse(localStorage.getItem(TICKETS_KEY) || '[]');
		} catch {
			return [];
		}
	}

	function guardarTicketsLocal(list) {
		localStorage.setItem(TICKETS_KEY, JSON.stringify(list));
	}

	function sesionRegistrada() {
		if (!global.PulsoAuth?.session) return false;
		const s = global.PulsoAuth.session();
		return (s.tier === 'registered' || s.tier === 'pro') && !!s.uid;
	}

	function claveTicket(t) {
		return t?.hash || `${t?.savedAt || ''}:${(t?.main || []).join('-')}`;
	}

	function fusionarTickets(local, remoto) {
		const map = new Map();
		for (const t of local) {
			map.set(claveTicket(t), t);
		}
		for (const t of remoto) {
			const k = claveTicket(t);
			const prev = map.get(k);
			if (!prev) {
				map.set(k, t);
				continue;
			}
			const a = new Date(prev.savedAt || 0).getTime();
			const b = new Date(t.savedAt || 0).getTime();
			map.set(k, b >= a ? { ...prev, ...t } : prev);
		}
		return [...map.values()].sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0));
	}

	async function pushTicket(combo) {
		await global.PulsoFirebase.ready;
		const local = leerTicketsLocal();
		const already = local.some((t) => claveTicket(t) === claveTicket(combo));
		if (!already) {
			local.unshift(combo);
			guardarTicketsLocal(local);
		}

		if (global.PulsoFirebase.provider() !== 'emulator' || !sesionRegistrada()) {
			return { ok: true, synced: false, tickets: leerTicketsLocal() };
		}

		const uid = global.PulsoAuth.session().uid || global.PulsoFirebase.getUid();
		if (!uid) {
			return {
				ok: false,
				synced: false,
				code: 'sin_sesion',
				message: global.PulsoFirebase.errores.sin_sesion,
			};
		}

		const id = claveTicket(combo);
		const path = `users/${uid}/tickets/${id}`;
		const res = await global.PulsoFirebase.doc(path).set({
			...combo,
			_plDocId: id,
		});
		if (res && res.ok === false) {
			return { ok: false, synced: false, ...res };
		}
		return { ok: true, synced: true, path, tickets: leerTicketsLocal() };
	}

	async function pullTickets() {
		await global.PulsoFirebase.ready;
		const local = leerTicketsLocal();

		if (global.PulsoFirebase.provider() !== 'emulator' || !sesionRegistrada()) {
			return { ok: true, synced: false, tickets: local };
		}

		const uid = global.PulsoAuth.session().uid || global.PulsoFirebase.getUid();
		if (!uid) {
			return {
				ok: false,
				synced: false,
				code: 'sin_sesion',
				message: global.PulsoFirebase.errores.sin_sesion,
				tickets: local,
			};
		}

		const snap = await global.PulsoFirebase.collection(`users/${uid}/tickets`).get();
		const remoto = (snap.docs || []).map((d) => {
			const data = d.data() || {};
			const { _plUpdatedAt, _plDocId, ...rest } = data;
			return rest;
		});

		const merged = fusionarTickets(local, remoto);
		guardarTicketsLocal(merged);
		return { ok: true, synced: true, tickets: merged, remoteCount: remoto.length };
	}

	global.PulsoSync = {
		pushTicket,
		pullTickets,
		TICKETS_KEY,
	};
})(typeof window !== 'undefined' ? window : globalThis);
