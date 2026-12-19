#!/usr/bin/env node
/**
 * PulsoLoto W11 — seed Firebase Auth + Firestore emulators (no firebase npm dep).
 *
 * Env (defaults match shared/firebase-config.example.json):
 *   PL_FB_PROJECT_ID, PL_FB_AUTH_PORT, PL_FB_FIRESTORE_PORT
 *   PL_FB_SEED_EMAIL, PL_FB_SEED_PASSWORD
 *
 * Manual curl (Auth emulator):
 *   curl -s -X POST 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key' \
 *     -H 'Content-Type: application/json' \
 *     -d '{"email":"qa@pulsoloto.test","password":"qa-emulator-seed","returnSecureToken":true}'
 *
 * Manual curl (Firestore emulator) — replace PROJECT_ID and LOCAL_ID from signUp:
 *   curl -s -X PATCH 'http://127.0.0.1:8080/v1/projects/pulsoloto-demo/databases/(default)/documents/users/LOCAL_ID/tickets/w11-seed-ticket' \
 *     -H 'Content-Type: application/json' \
 *     -d '{"fields":{"hash":{"stringValue":"w11-seed-hash"},"lotteryId":{"stringValue":"baloto"},"source":{"stringValue":"emulator-seed"}}}'
 */
'use strict';

const projectId = process.env.PL_FB_PROJECT_ID || 'pulsoloto-demo';
const authPort = Number(process.env.PL_FB_AUTH_PORT || 9099);
const firestorePort = Number(process.env.PL_FB_FIRESTORE_PORT || 8080);
const email = process.env.PL_FB_SEED_EMAIL || 'qa@pulsoloto.test';
const password = process.env.PL_FB_SEED_PASSWORD || 'qa-emulator-seed';

const authBase = `http://127.0.0.1:${authPort}`;
const fsBase = `http://127.0.0.1:${firestorePort}`;

async function signUp() {
	const url = `${authBase}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`;
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password, returnSecureToken: true }),
	});
	const body = await res.json();
	if (!res.ok) {
		if (body?.error?.message === 'EMAIL_EXISTS') {
			return signIn();
		}
		throw new Error(`Auth signUp failed: ${res.status} ${JSON.stringify(body)}`);
	}
	return { localId: body.localId, email: body.email };
}

async function signIn() {
	const url = `${authBase}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`;
	const res = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password, returnSecureToken: true }),
	});
	const body = await res.json();
	if (!res.ok) throw new Error(`Auth signIn failed: ${res.status} ${JSON.stringify(body)}`);
	return { localId: body.localId, email: body.email };
}

async function seedTicket(uid) {
	const docPath = `projects/${projectId}/databases/(default)/documents/users/${uid}/tickets/w11-seed-ticket`;
	const url = `${fsBase}/v1/${docPath}`;
	const res = await fetch(url, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			fields: {
				hash: { stringValue: 'w11-seed-hash' },
				lotteryId: { stringValue: 'baloto' },
				source: { stringValue: 'emulator-seed' },
			},
		}),
	});
	const body = await res.json();
	if (!res.ok) throw new Error(`Firestore seed failed: ${res.status} ${JSON.stringify(body)}`);
	return docPath;
}

async function main() {
	const { localId, email: mail } = await signUp();
	const docPath = await seedTicket(localId);
	console.log(
		JSON.stringify({
			ok: true,
			projectId,
			uid: localId,
			email: mail,
			ticketDoc: docPath,
			authEmulator: authBase,
			firestoreEmulator: fsBase,
		})
	);
}

main().catch((err) => {
	console.error(err.message || err);
	process.exit(1);
});
