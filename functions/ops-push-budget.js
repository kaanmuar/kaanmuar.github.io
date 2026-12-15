'use strict';
/*
 * Push severity budget (#5279): ~3 alert pushes/day; morning opsWatchdog carries the rest.
 * Store: jarvis_watch/push-budget { day, alertSent, lastAt }
 */

const DOC = 'push-budget';
const DEFAULT_ALERT_CAP = 3;

function dayKey(now) {
	return new Date(now).toISOString().slice(0, 10);
}

function decide(state, { kind, now, alertCap = DEFAULT_ALERT_CAP } = {}) {
	const day = dayKey(now != null ? now : Date.now());
	const row = state && state.day === day ? state : { day, alertSent: 0 };
	if (kind !== 'alert') return { send: true, reason: 'non_alert', state: row };
	if ((Number(row.alertSent) || 0) >= alertCap)
		return { send: false, reason: 'alert_cap', state: row, deferTo: 'opsWatchdog' };
	return {
		send: true,
		reason: 'send',
		state: {
			day,
			alertSent: (Number(row.alertSent) || 0) + 1,
			lastAt: new Date(now != null ? now : Date.now()).toISOString(),
		},
	};
}

async function gate(db, { kind, now, alertCap } = {}) {
	const ref = db.collection('jarvis_watch').doc(DOC);
	const snap = await ref.get().catch(() => null);
	const out = decide(snap && snap.exists ? snap.data() : null, { kind, now, alertCap });
	if (out.send && kind === 'alert') await ref.set(out.state, { merge: true }).catch(() => {});
	return out;
}

module.exports = { DOC, DEFAULT_ALERT_CAP, dayKey, decide, gate };
