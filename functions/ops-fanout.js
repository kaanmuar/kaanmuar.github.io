'use strict';
/*
 * Thin dispatcher for fat Jarvis hourly work (#5280).
 * After heap profiling, enqueue Cloud Tasks (or sequential local run in tests)
 * instead of growing jarvisWatch. Handlers must be idempotent (#5283).
 *
 * enqueue({ queuePath, url, payload, taskId }) -> { enqueued, taskId, mode }
 * mode "local" runs handler immediately (dev/test); "tasks" uses Cloud Tasks.
 */

const crypto = require('node:crypto');

function taskIdFor(scope, key) {
	return (
		String(scope || 'ops').slice(0, 24) +
		'-' +
		crypto
			.createHash('sha256')
			.update(String(key || ''))
			.digest('hex')
			.slice(0, 24)
	);
}

/**
 * @param {object} opts
 * @param {Function} [opts.createTask] Cloud Tasks client createTask(fn)
 * @param {Function} [opts.handler] local fallback
 */
async function enqueue(opts = {}) {
	const taskId = opts.taskId || taskIdFor(opts.scope, opts.key || JSON.stringify(opts.payload || {}));
	if (typeof opts.createTask === 'function') {
		await opts.createTask({
			taskId,
			url: opts.url,
			payload: opts.payload || {},
			scheduleTime: opts.scheduleTime,
		});
		return { enqueued: true, taskId, mode: 'tasks' };
	}
	if (typeof opts.handler === 'function') {
		const value = await opts.handler(opts.payload || {});
		return { enqueued: true, taskId, mode: 'local', value };
	}
	return { enqueued: false, taskId, mode: 'noop' };
}

/** Cap fan-out rate: take at most n items per tick. */
function takeChunk(list, n = 20) {
	return (Array.isArray(list) ? list : []).slice(0, Math.max(0, n));
}

module.exports = { enqueue, taskIdFor, takeChunk };
