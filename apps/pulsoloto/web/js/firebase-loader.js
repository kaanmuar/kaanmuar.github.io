/**
 * PulsoLoto W11 — Firebase modular SDK via CDN, wired to local emulators.
 * Active when `window.__PL_FIREBASE_EMULATOR__` is truthy (see firebase-adapter.js).
 */
const SDK = '10.14.1';
const appMod = `https://www.gstatic.com/firebasejs/${SDK}/firebase-app.js`;
const authMod = `https://www.gstatic.com/firebasejs/${SDK}/firebase-auth.js`;
const fsMod = `https://www.gstatic.com/firebasejs/${SDK}/firebase-firestore.js`;

import { initializeApp } from appMod;
import {
	getAuth,
	connectAuthEmulator,
	createUserWithEmailAndPassword,
	signInWithEmailAndPassword,
} from authMod;
import {
	getFirestore,
	connectFirestoreEmulator,
	doc as fsDoc,
	collection as fsCollection,
	setDoc,
	getDoc,
	getDocs,
	onSnapshot as fsOnSnapshot,
} from fsMod;

const DEFAULT_CONFIG = {
	projectId: 'pulsoloto-demo',
	apiKey: 'fake-api-key',
	authDomain: 'pulsoloto-demo.firebaseapp.com',
	storageBucket: 'pulsoloto-demo.appspot.com',
	messagingSenderId: '000000000000',
	appId: '1:000000000000:web:demo000000000000',
	emulator: {
		authHost: '127.0.0.1',
		authPort: 9099,
		firestoreHost: '127.0.0.1',
		firestorePort: 8080,
	},
};

const errores = {
	sin_sesion: 'Debes iniciar sesión para sincronizar.',
	ruta_invalida: 'Ruta de Firestore no válida.',
	proveedor_local: 'Sincronización en la nube desactivada (modo local).',
	correo_invalido: 'Correo electrónico no válido.',
	guardar_fallo: 'No se pudo guardar en Firestore (emulador).',
};

function normalizarRuta(path) {
	return String(path || '')
		.replace(/^\/+/, '')
		.replace(/\/+/g, '/')
		.replace(/\/$/, '');
}

function snapshotDesdeDoc(path, data) {
	return {
		exists: () => data != null,
		id: path.split('/').pop(),
		data: () => (data == null ? undefined : { ...data }),
		ref: { path },
	};
}

function resolveConfig(global) {
	const base = { ...DEFAULT_CONFIG, ...(global.__PL_FIREBASE_CONFIG__ || {}) };
	const emu = { ...DEFAULT_CONFIG.emulator, ...(base.emulator || {}) };
	return { ...base, emulator: emu };
}

export async function bootstrap(global) {
	const cfg = resolveConfig(global);
	const app = initializeApp(cfg);
	const auth = getAuth(app);
	const db = getFirestore(app);
	const { authHost, authPort, firestoreHost, firestorePort } = cfg.emulator;

	if (!global.__PL_FB_EMULATOR_CONNECTED__) {
		connectAuthEmulator(auth, `http://${authHost}:${authPort}`, { disableWarnings: true });
		connectFirestoreEmulator(db, firestoreHost, firestorePort);
		global.__PL_FB_EMULATOR_CONNECTED__ = true;
	}

	let provider = 'emulator';
	const seedPassword = 'qa-emulator-ui';

	function getUid() {
		if (auth.currentUser?.uid) return auth.currentUser.uid;
		if (global.PulsoAuth?.session) {
			const s = global.PulsoAuth.session();
			if (s?.uid) return s.uid;
		}
		return null;
	}

	class DocumentReference {
		constructor(path) {
			this.path = normalizarRuta(path);
			this._ref = fsDoc(db, ...this.path.split('/'));
		}

		async set(data, options = {}) {
			if (!this.path) {
				return { ok: false, code: 'ruta_invalida', message: errores.ruta_invalida };
			}
			try {
				await setDoc(this._ref, data, { merge: Boolean(options.merge) });
				return { ok: true };
			} catch (e) {
				return { ok: false, code: 'guardar_fallo', message: errores.guardar_fallo, detail: String(e) };
			}
		}

		async get() {
			try {
				const snap = await getDoc(this._ref);
				return snapshotDesdeDoc(this.path, snap.exists() ? snap.data() : null);
			} catch {
				return snapshotDesdeDoc(this.path, null);
			}
		}

		onSnapshot(listener) {
			return fsOnSnapshot(
				this._ref,
				(snap) => listener(snapshotDesdeDoc(this.path, snap.exists() ? snap.data() : null), null),
				(err) => listener(snapshotDesdeDoc(this.path, null), err)
			);
		}
	}

	class CollectionReference {
		constructor(path) {
			this.path = normalizarRuta(path);
			this._ref = fsCollection(db, ...this.path.split('/'));
		}

		doc(id) {
			return new DocumentReference(`${this.path}/${id}`);
		}

		async get() {
			try {
				const snap = await getDocs(this._ref);
				const docs = snap.docs.map((d) => snapshotDesdeDoc(`${this.path}/${d.id}`, d.data()));
				return { empty: docs.length === 0, docs, size: docs.length };
			} catch {
				return { empty: true, docs: [], size: 0 };
			}
		}
	}

	async function signInEmail({ email } = {}) {
		const mail = String(email || '')
			.trim()
			.toLowerCase();
		if (!mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
			return { ok: false, code: 'correo_invalido', message: errores.correo_invalido };
		}
		try {
			let cred;
			try {
				cred = await createUserWithEmailAndPassword(auth, mail, seedPassword);
			} catch (e) {
				if (e?.code === 'auth/email-already-in-use') {
					cred = await signInWithEmailAndPassword(auth, mail, seedPassword);
				} else {
					throw e;
				}
			}
			return { ok: true, uid: cred.user.uid, email: mail };
		} catch (e) {
			return { ok: false, code: 'guardar_fallo', message: errores.guardar_fallo, detail: String(e) };
		}
	}

	function doc(path) {
		return new DocumentReference(path);
	}

	function collection(path) {
		return new CollectionReference(path);
	}

	function onSnapshot(refOrPath, listener) {
		const ref = typeof refOrPath === 'string' ? doc(refOrPath) : refOrPath;
		if (!ref || typeof ref.onSnapshot !== 'function') return () => {};
		return ref.onSnapshot(listener);
	}

	function setProvider(next) {
		if (next !== 'emulator' && next !== 'local') {
			return { ok: false, message: errores.ruta_invalida };
		}
		provider = next === 'local' ? 'local' : 'emulator';
		try {
			global.localStorage?.setItem('pl.firebase.provider', provider);
		} catch {
			/* ignore */
		}
		return { ok: true, provider };
	}

	const api = {
		ready: Promise.resolve({ provider, mode: 'firebase-sdk-emulator', projectId: cfg.projectId }),
		provider: () => provider,
		setProvider,
		errores,
		signInEmail,
		getUid,
		doc,
		collection,
		onSnapshot,
		_clearFirestore: () => {
			/* live emulator cleanup not used in CI journeys */
		},
		_loadStore: () => ({ docs: {}, meta: { provider: 'emulator-sdk' } }),
	};

	global.PulsoFirebase = api;
	return api;
}