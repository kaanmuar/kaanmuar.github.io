/**
 * PulsoLoto W8/W11 — Firebase-shaped adapter.
 * Default: sin SDK npm (`local` | `emulator` = pl.firestore.v1).
 * SDK path: `window.__PL_FIREBASE_EMULATOR__` → modular CDN + emuladores (firebase-loader.js).
 */
(function (global) {
	'use strict';

	if (global.__PL_FIREBASE_EMULATOR__) {
		let readyResolve;
		let readyReject;
		const ready = new Promise((resolve, reject) => {
			readyResolve = resolve;
			readyReject = reject;
		});
		global.PulsoFirebase = {
			ready,
			provider: () => 'emulator',
			errores: {
				sin_sesion: 'Debes iniciar sesión para sincronizar.',
				proveedor_local: 'Sincronización en la nube desactivada (modo local).',
			},
		};
		import('./firebase-loader.js')
			.then((m) => m.bootstrap(global))
			.then((api) => {
				if (readyResolve) {
					readyResolve({ provider: api.provider(), mode: 'firebase-sdk-emulator' });
					readyResolve = null;
				}
			})
			.catch((err) => {
				if (readyReject) readyReject(err);
			});
		return;
	}

	const FIRESTORE_KEY = 'pl.firestore.v1';
	const PROVIDER_KEY = 'pl.firebase.provider';

	const errores = {
		sin_sesion: 'Debes iniciar sesión para sincronizar.',
		ruta_invalida: 'Ruta de Firestore no válida.',
		proveedor_local: 'Sincronización en la nube desactivada (modo local).',
		correo_invalido: 'Correo electrónico no válido.',
		guardar_fallo: 'No se pudo guardar en Firestore (emulador).',
	};

	let provider = 'local';
	let readyResolve;
	const ready = new Promise((resolve) => {
		readyResolve = resolve;
	});

	function normalizarRuta(path) {
		return String(path || '')
			.replace(/^\/+/, '')
			.replace(/\/+/g, '/')
			.replace(/\/$/, '');
	}

	function cargarStore() {
		try {
			const raw = localStorage.getItem(FIRESTORE_KEY);
			if (!raw) return { docs: {}, meta: { provider: 'emulator' } };
			const parsed = JSON.parse(raw);
			return { docs: parsed.docs || {}, meta: parsed.meta || {} };
		} catch {
			return { docs: {}, meta: {} };
		}
	}

	function guardarStore(store) {
		localStorage.setItem(
			FIRESTORE_KEY,
			JSON.stringify({
				docs: store.docs,
				meta: { ...store.meta, updatedAt: new Date().toISOString() },
			})
		);
	}

	function leerProvider() {
		try {
			const o = localStorage.getItem(PROVIDER_KEY);
			if (o === 'emulator' || o === 'local') return o;
		} catch {
			/* ignore */
		}
		return 'local';
	}

	function emulatorActivo() {
		return provider === 'emulator';
	}

	function getUid() {
		if (global.PulsoAuth?.session) {
			const s = global.PulsoAuth.session();
			if (s?.uid) return s.uid;
		}
		const store = cargarStore();
		return store.meta?.authUid || null;
	}

	function snapshotDesdeDoc(path, data) {
		return {
			exists: () => data != null,
			id: path.split('/').pop(),
			data: () => (data == null ? undefined : { ...data }),
			ref: { path },
		};
	}

	class DocumentReference {
		constructor(path) {
			this.path = normalizarRuta(path);
		}

		async set(data, options = {}) {
			if (!emulatorActivo()) {
				return { ok: false, code: 'proveedor_local', message: errores.proveedor_local };
			}
			if (!this.path) {
				return { ok: false, code: 'ruta_invalida', message: errores.ruta_invalida };
			}
			const store = cargarStore();
			const prev = store.docs[this.path];
			const next = options.merge && prev ? { ...prev, ...data } : { ...data };
			store.docs[this.path] = { ...next, _plUpdatedAt: new Date().toISOString() };
			guardarStore(store);
			return { ok: true };
		}

		async get() {
			if (!emulatorActivo()) {
				return snapshotDesdeDoc(this.path, null);
			}
			const store = cargarStore();
			return snapshotDesdeDoc(this.path, store.docs[this.path] || null);
		}

		onSnapshot(listener) {
			let cancelled = false;
			const tick = () => {
				if (cancelled) return;
				this.get().then((snap) => {
					if (!cancelled) listener(snap, null);
				});
			};
			tick();
			return () => {
				cancelled = true;
			};
		}
	}

	class CollectionReference {
		constructor(path) {
			this.path = normalizarRuta(path);
		}

		doc(id) {
			return new DocumentReference(`${this.path}/${id}`);
		}

		async get() {
			if (!emulatorActivo()) {
				return { empty: true, docs: [], size: 0 };
			}
			const store = cargarStore();
			const prefix = this.path + '/';
			const docs = Object.keys(store.docs)
				.filter((k) => k.startsWith(prefix))
				.map((full) => {
					const id = full.slice(prefix.length);
					if (id.includes('/')) return null;
					return snapshotDesdeDoc(full, store.docs[full]);
				})
				.filter(Boolean);
			return { empty: docs.length === 0, docs, size: docs.length };
		}
	}

	function doc(path) {
		return new DocumentReference(path);
	}

	function collection(path) {
		return new CollectionReference(path);
	}

	/** Stub Auth — alinea uid en meta del emulador; login real sigue en PulsoAuth */
	async function signInEmail({ email } = {}) {
		const mail = String(email || '')
			.trim()
			.toLowerCase();
		if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
			return { ok: false, code: 'correo_invalido', message: errores.correo_invalido };
		}
		const uid = getUid() || 'pl_fb_' + Math.random().toString(36).slice(2, 10);
		if (emulatorActivo()) {
			const store = cargarStore();
			store.meta = { ...store.meta, authUid: uid, authEmail: mail };
			guardarStore(store);
		}
		return { ok: true, uid, email: mail };
	}

	function onSnapshot(refOrPath, listener) {
		const ref = typeof refOrPath === 'string' ? doc(refOrPath) : refOrPath;
		if (!ref || typeof ref.onSnapshot !== 'function') {
			return () => {};
		}
		return ref.onSnapshot(listener);
	}

	function init() {
		provider = leerProvider();
		if (readyResolve) {
			readyResolve({ provider, key: FIRESTORE_KEY });
			readyResolve = null;
		}
	}

	function setProvider(next) {
		if (next !== 'emulator' && next !== 'local') return { ok: false, message: errores.ruta_invalida };
		provider = next;
		try {
			localStorage.setItem(PROVIDER_KEY, next);
		} catch {
			/* ignore */
		}
		return { ok: true, provider };
	}

	queueMicrotask(init);

	global.PulsoFirebase = {
		ready,
		provider: () => provider,
		setProvider,
		errores,
		signInEmail,
		getUid,
		doc,
		collection,
		onSnapshot,
		/** @internal tests */
		_clearFirestore: () => localStorage.removeItem(FIRESTORE_KEY),
		_loadStore: cargarStore,
	};
})(typeof window !== 'undefined' ? window : globalThis);
