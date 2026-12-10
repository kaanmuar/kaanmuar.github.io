#!/usr/bin/env node
// #5072 Inject /api/handoff + /api/chats/:id/archive into CursorQuota bridge server.mjs (idempotent).
import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
	console.error('usage: node cursor-quota-handoff-route.mjs <server.mjs>');
	process.exit(2);
}
let src = fs.readFileSync(target, 'utf8');
if (src.includes('/api/handoff') && src.includes('archiveSession')) {
	console.log('server.mjs already has handoff/archive routes');
	process.exit(0);
}

const helpers = `
// ---- #5072 auto-handoff map + archive ----
const HANDOFF_MAP = path.join(SUPPORT, "handoff-map.json");
function readHandoffMap() {
  try { return JSON.parse(fs.readFileSync(HANDOFF_MAP, "utf8")); } catch { return {}; }
}
function writeHandoffMap(map) {
  fs.writeFileSync(HANDOFF_MAP, JSON.stringify(map), { mode: 0o600 });
}
async function runHandoff(body) {
  const sourceChatId = String(body.sourceChatId || "").trim();
  const map = readHandoffMap();
  if (sourceChatId && map[sourceChatId]?.successorId) {
    const id = map[sourceChatId].successorId;
    try {
      const row = await agentHost.getSession(id);
      if (row && !row.archived) return { id, successorId: id, sourceChatId, via: "idempotent", handoff: true, title: row.title };
    } catch {}
  }
  const made = await newChat({
    project: body.project,
    text: body.text,
    model: body.model,
    mode: body.mode,
    files: body.files,
  });
  if (sourceChatId) {
    map[sourceChatId] = { successorId: made.id, at: Date.now(), project: body.project || "" };
    writeHandoffMap(map);
  }
  const delay = Number(body.archiveSourceAfterMs || 0);
  if (sourceChatId && delay > 0 && agentHost.archiveSession) {
    setTimeout(() => {
      agentHost.archiveSession(sourceChatId, true).then(
        () => console.log(\`handoff archived source \${sourceChatId.slice(0, 8)}\`),
        (e) => console.log(\`handoff archive failed: \${e.message}\`)
      );
    }, delay).unref?.();
  }
  return { ...made, successorId: made.id, sourceChatId, handoff: true };
}
`;

if (!src.includes('readHandoffMap')) {
	const anchor = 'async function newChat({ project, environment, model, mode, text, files }) {';
	if (!src.includes(anchor)) {
		console.error('newChat anchor not found');
		process.exit(1);
	}
	src = src.replace(anchor, helpers + '\n' + anchor);
}

const routes = `
    if (url.pathname === "/api/handoff" && post) {
      const body = await readBody(req, 40_000_000);
      if (!body.text?.trim() && !body.files?.length) return json(res, 400, { error: "Write the first message" });
      return json(res, 200, await serial(() => runHandoff(body)));
    }
    if (m?.[2] === "/archive" && post) {
      const body = await readBody(req).catch(() => ({}));
      if (!agentHost.archiveSession) return json(res, 501, { error: "archiveSession not available" });
      const archived = body.archived !== false;
      await serial(() => agentHost.archiveSession(m[1], archived));
      return json(res, 200, { ok: true, id: m[1], archived });
    }
`;

if (!src.includes('url.pathname === "/api/handoff"')) {
	const needle =
		'if (url.pathname === "/api/new" && post) {\n      const body = await readBody(req, 40_000_000);\n      if (!body.text?.trim()) return json(res, 400, { error: "Write the first message" });\n      return json(res, 200, await serial(() => newChat(body)));\n    }';
	if (!src.includes(needle)) {
		// looser insert before /api/new post handler end
		const idx = src.indexOf('if (url.pathname === "/api/new" && post)');
		if (idx < 0) {
			console.error('api/new route not found');
			process.exit(1);
		}
		const insertAt = src.indexOf('\n    }', idx) + 6;
		src = src.slice(0, insertAt) + '\n' + routes + src.slice(insertAt);
	} else {
		src = src.replace(needle, needle + '\n' + routes);
	}
}

// Expand chat route matcher to include /archive
src = src.replace(
	'(\\/send|\\/open|\\/stop|\\/action|\\/step|\\/settings|\\/questions|\\/answer|\\/skip|\\/surface)?$',
	'(\\/send|\\/open|\\/stop|\\/action|\\/step|\\/settings|\\/questions|\\/answer|\\/skip|\\/surface|\\/archive)?$'
);

fs.writeFileSync(target, src);
console.log('patched', target);
