'use strict';
/*
 * The agent's screenshot folder (#3717). Pruning keeps the newest KEEP entries by mtime
 * (name-sort used to drop dated check shots like x-2026-… while keeping older x-reply-…).
 * Directories go with recursive; a prune that fails is logged by the caller, never fatal.
 */
const fs = require('fs');
const path = require('path');

const KEEP = 30;

/** Removes all but the newest `keep` entries of dir by mtime. Returns the names removed. */
function prune(dir, keep) {
	const removed = [];
	const n = keep == null ? KEEP : keep;
	const entries = fs
		.readdirSync(dir)
		.map((name) => {
			try {
				const st = fs.statSync(path.join(dir, name));
				return { name, mtime: st.mtimeMs || 0 };
			} catch (error) {
				return { name, mtime: 0 };
			}
		})
		.sort((a, b) => b.mtime - a.mtime);
	entries.slice(n).forEach(({ name }) => {
		try {
			fs.rmSync(path.join(dir, name), { recursive: true, force: true });
			removed.push(name);
		} catch (error) {
			// A file Chrome or another run holds: leave it for the next prune.
		}
	});
	return removed;
}

module.exports = { prune, KEEP };
