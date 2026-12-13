/**
 * Wompi-shaped payments API stub (local dev + journey W9).
 * POST /transactions · GET /transactions/:id · POST /webhook/pulsoloto → client instruct.
 */
'use strict';

const http = require('http');
const { URL } = require('url');
const { handleWompiEvent, normalizeWompiEventBody } = require('../functions/wompi-webhook');

const DEFAULT_PORT = 8825;
const PRO_AMOUNT_CENTS = 12900 * 100; // $12.900 COP

const txns = new Map();

function cors(res) {
	res.setHeader('Access-Control-Allow-Origin', '*');
	res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
	res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res, status, body) {
	cors(res);
	res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
	res.end(JSON.stringify(body));
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => {
			const raw = Buffer.concat(chunks).toString('utf8');
			if (!raw) return resolve({});
			try {
				resolve(JSON.parse(raw));
			} catch (e) {
				reject(e);
			}
		});
		req.on('error', reject);
	});
}

function txnShape(record) {
	return {
		data: {
			id: record.id,
			status: record.status,
			amount_in_cents: record.amount_in_cents,
			currency: 'COP',
			reference: record.reference,
			customer_email: record.customer_email || null,
			created_at: record.created_at,
			finalized_at: record.finalized_at || null,
		},
		meta: {},
	};
}

function newTxnId() {
	return 'wompi-stub-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function createRequestListener() {
	return async (req, res) => {
		if (req.method === 'OPTIONS') {
			cors(res);
			res.writeHead(204);
			res.end();
			return;
		}

		const url = new URL(req.url, 'http://127.0.0.1');
		const path = url.pathname.replace(/\/+$/, '') || '/';

		try {
			if (req.method === 'POST' && path === '/transactions') {
				const body = await readBody(req);
				const simulate = String(body.simulate_status || body.simulate || 'APPROVED').toUpperCase();
				const status = simulate === 'DECLINED' || simulate === 'REJECTED' ? 'DECLINED' : 'APPROVED';
				const id = newTxnId();
				const now = new Date().toISOString();
				const record = {
					id,
					status,
					amount_in_cents: Number(body.amount_in_cents) || PRO_AMOUNT_CENTS,
					reference: body.reference || 'pulsoloto-pro-monthly',
					customer_email: body.customer_email || body.email || null,
					created_at: now,
					finalized_at: status === 'APPROVED' ? now : null,
				};
				txns.set(id, record);
				sendJson(res, 201, txnShape(record));
				return;
			}

			const getMatch = path.match(/^\/transactions\/([^/]+)$/);
			if (req.method === 'GET' && getMatch) {
				const record = txns.get(getMatch[1]);
				if (!record) {
					sendJson(res, 404, { error: { reason: 'not_found', transaction_id: getMatch[1] } });
					return;
				}
				sendJson(res, 200, txnShape(record));
				return;
			}

			if (req.method === 'POST' && path === '/webhook/pulsoloto') {
				const body = await readBody(req);
				const txnId = body.transaction_id || body.data?.transaction?.id || body.data?.id || body.id;
				const record = txnId ? txns.get(txnId) : null;
				const eventBody = normalizeWompiEventBody(body, record);
				if (!eventBody?.data?.transaction && !record) {
					sendJson(res, 404, {
						ok: false,
						error: 'unknown_transaction',
						instruct: null,
					});
					return;
				}
				const result = handleWompiEvent(eventBody);
				if (!result.ok && result.error) {
					sendJson(res, 400, result);
					return;
				}
				if (result.instruct && record?.customer_email) {
					result.instruct = { ...result.instruct, email: record.customer_email };
				}
				sendJson(res, 200, result);
				return;
			}

			if (req.method === 'GET' && path === '/health') {
				sendJson(res, 200, { ok: true, service: 'wompi-stub', port: DEFAULT_PORT });
				return;
			}

			sendJson(res, 404, { error: 'not_found', path });
		} catch (e) {
			sendJson(res, 400, { error: 'bad_request', message: String(e.message || e) });
		}
	};
}

function startWompiStub({ port = DEFAULT_PORT, host = '127.0.0.1' } = {}) {
	const server = http.createServer(createRequestListener());
	return new Promise((resolve) => {
		server.listen(port, host, () => resolve({ server, port, host, baseUrl: `http://${host}:${port}` }));
	});
}

function resetWompiStubTxns() {
	txns.clear();
}

if (require.main === module) {
	startWompiStub().then(({ baseUrl }) => {
		console.log(`wompi-stub listening ${baseUrl}`);
	});
}

module.exports = { startWompiStub, resetWompiStubTxns, PRO_AMOUNT_CENTS, DEFAULT_PORT };
