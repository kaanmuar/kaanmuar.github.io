'use strict';
/*
 * Parts of the Jarvis sources that are the same for every date range (#5499, #2085). A source is cached once per range,
 * so a part that reads a whole collection was read again for each one: about 8 million Firestore reads a day.
 *
 *   shared(db, key, ttl, now, load)  the kept answer in jarvis_cache/shared-<key> while it is younger than ttl, else
 *                                    load()'s, kept for the next caller. Callers at the same moment share one load.
 *   drop(db, key)                    the write that changes the part calls this, so the next read is fresh
 *
 * A failing cache never hides the data: it only costs the read. A failing load is not kept.
 */
const MAX_BYTES = 900000;
const ref = (db, key) => db.collection('jarvis_cache').doc('shared-' + key);
const loading = new WeakMap();

async function kept(db, key, ttl, now) {
	try {
		const snap = await ref(db, key).get();
		const saved = snap.exists ? snap.data() : null;
		const age = saved ? now - Date.parse(saved.at) : NaN;
		return age < ttl ? { value: JSON.parse(saved.json) } : null;
	} catch (error) {
		return null;
	}
}

function shared(db, key, ttl, now, load) {
	if (!loading.has(db)) loading.set(db, new Map());
	const mine = loading.get(db);
	if (mine.has(key)) return mine.get(key);
	const run = (async () => {
		const hit = await kept(db, key, ttl, now);
		if (hit) return hit.value;
		const value = await load();
		const json = JSON.stringify(value);
		// A drop during the load takes this run off the map: its answer predates the write, so it is not kept.
		if (json && json.length < MAX_BYTES && mine.get(key) === run)
			try {
				await ref(db, key).set({ at: new Date(now).toISOString(), json });
			} catch (error) {
				/* the next caller reads again */
			}
		return value;
	})();
	mine.set(key, run);
	const done = () => {
		if (mine.get(key) === run) mine.delete(key);
	};
	run.then(done, done);
	return run;
}

async function drop(db, key) {
	if (loading.has(db)) loading.get(db).delete(key);
	try {
		await ref(db, key).delete();
	} catch (error) {
		/* the ttl still ends it */
	}
}

module.exports = { shared, drop };
