'use strict';

/* SARIF 2.1.0 for attack-source evidence rows (#1136). Same paid / non-empty gate as the PDF + JSON pack (#4697). */

const evidencePdf = require('./url-review-evidence-pdf');
const customerMail = require('./url-review-customer-mail');

const TOOL = {
	name: 'qa-lab-url-review-attack-source',
	informationUri: 'https://kaanmuar.github.io/url-review.html',
};

const SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';

function sarifLevel(severity) {
	const key = String(severity || 'low').toLowerCase();
	if (key === 'critical' || key === 'high') return 'error';
	if (key === 'medium') return 'warning';
	return 'note';
}

function siteUri(host) {
	const raw = String(host || '').trim();
	if (!raw) return 'about:blank';
	if (/^https?:\/\//i.test(raw)) return raw;
	return 'https://' + raw.replace(/^\/+/, '') + '/';
}

function messageFor(row) {
	const title = String(row.title || row.key || 'Finding').trim();
	const detail = String(row.evidence || '').trim();
	if (!detail) return title;
	return title + ': ' + detail;
}

function rulesFromRows(rows) {
	const order = [];
	const byId = Object.create(null);
	for (const row of rows) {
		const id = String(row.key || '').trim();
		if (!id || byId[id]) continue;
		order.push(id);
		byId[id] = {
			id,
			name: id,
			shortDescription: { text: String(row.title || id).trim() || id },
			defaultConfiguration: { level: sarifLevel(row.level) },
			properties: { pack: 'qa-lab.evidence-pack.v1', kind: 'attack-source' },
		};
	}
	return order.map((id) => byId[id]);
}

function sarifLog(record, rows, opts) {
	const options = opts || {};
	const report = (record && record.report) || {};
	const host = String(report.host || '').trim();
	const id = String((record && record.id) || report.id || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const rules = rulesFromRows(rows);
	const ruleIds = rules.map((rule) => rule.id);
	const uri = siteUri(host);
	const lang = customerMail.langOf(options.lang || (record && record.lang) || 'en');

	return {
		$schema: SCHEMA,
		version: '2.1.0',
		runs: [
			{
				tool: {
					driver: {
						name: TOOL.name,
						informationUri: TOOL.informationUri,
						rules,
					},
				},
				results: rows.map((row) => {
					const ruleId = String(row.key || '').trim() || 'unknown';
					const result = {
						ruleId,
						ruleIndex: ruleIds.indexOf(ruleId),
						level: sarifLevel(row.level),
						message: { text: messageFor(row) },
						locations: [
							{
								physicalLocation: {
									artifactLocation: { uri },
								},
							},
						],
					};
					if (row.source || row.time) {
						result.properties = {
							source: row.source || '',
							observedUtc: row.time || '',
							deep: !!row.deep,
						};
					}
					return result;
				}),
				properties: {
					lang,
					reportId: id || null,
					host: host || null,
					evidencePackSchema: 'qa-lab.evidence-pack.v1',
					kind: 'attack-source',
				},
			},
		],
	};
}

function evidenceBaseFilename(record, lang) {
	const pack = evidencePdf.manifest(record, { lang });
	if (pack.ok && pack.filename) return pack.filename.replace(/\.json$/i, '');
	const report = (record && record.report) || {};
	const host = String(report.host || '').trim();
	const slug =
		host
			.replace(/[^a-z0-9.-]/gi, '-')
			.replace(/-+/g, '-')
			.slice(0, 60) || 'site';
	return 'qa-lab-' + slug + '-attack-evidence';
}

/** Same gate as manifest(); returns { ok, log, filename, json } or { ok: false, reason, log: null }. */
function sarif(record, opts) {
	const gate = evidencePdf.meta(record);
	if (!gate.ok) {
		return { ok: false, reason: gate.reason, log: null };
	}
	const options = opts || {};
	const lang = customerMail.langOf(options.lang || (record && record.lang) || 'en');
	const log = sarifLog(record, gate.rows, { lang });
	return {
		ok: true,
		log,
		filename: evidenceBaseFilename(record, lang) + '.sarif.json',
		json: JSON.stringify(log, null, 2),
	};
}

module.exports = {
	TOOL,
	sarifLevel,
	siteUri,
	sarifLog,
	sarif,
};