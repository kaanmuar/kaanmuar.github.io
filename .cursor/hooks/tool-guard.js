#!/usr/bin/env node
// #5072 preToolUse: circuit breaker + Shell stdout capping. Fail-open on parse errors.
'use strict';

const fs = require('fs');
const path = require('path');

function out(obj) {
	process.stdout.write(JSON.stringify(obj));
}

function main() {
	let input = {};
	try {
		const raw = fs.readFileSync(0, 'utf8');
		if (raw.trim()) input = JSON.parse(raw);
	} catch {
		return out({ permission: 'allow' });
	}

	const toolName = input.tool_name || input.toolName || '';
	const toolInput = input.tool_input || input.toolInput || input.arguments || {};
	const id = input.conversation_id || 'none';

	try {
		const breaker = require(path.join(__dirname, 'lib', 'circuit-breaker.js'));
		const hit = breaker.check(id, toolName, toolInput);
		if (hit?.permission === 'deny') return out(hit);
		if (hit?.updated_input) {
			// Still apply truncate on top of nudge wrap when Shell.
			const trunc = require(path.join(__dirname, 'lib', 'shell-truncate.js'));
			const wrapped = trunc.maybeWrap(toolName, hit.updated_input, id);
			return out({
				permission: 'allow',
				updated_input: wrapped || hit.updated_input,
				agent_message: hit.agent_message,
			});
		}
	} catch {
		/* fail-open */
	}

	try {
		const trunc = require(path.join(__dirname, 'lib', 'shell-truncate.js'));
		const wrapped = trunc.maybeWrap(toolName, toolInput, id);
		if (wrapped) return out({ permission: 'allow', updated_input: wrapped });
	} catch {
		/* fail-open */
	}

	out({ permission: 'allow' });
}

main();
