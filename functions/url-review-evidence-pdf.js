'use strict';

/* Attack-source evidence PDF for paid reports only (#3925).
 * Structured evidence pack manifest (#4697) rides alongside the PDF. */

const crypto = require('crypto');
const targeted = require('./url-review-targeted');
const watchCases = require('./url-review-watch');
const findingsCopy = require('./url-review-findings-copy');
const customerMail = require('./url-review-customer-mail');
const playbooks = require('./url-review-playbooks');
const complianceMap = require('./url-review-compliance-map');
const stagingGate = require('./url-review-staging-gate');
const perfEvidence = require('./url-review-perf-evidence');
const noncyberEvidence = require('./url-review-noncyber-evidence');

// The deployed revision, so an auditor can tie the pack to the code that produced it.
function toolVersion(opts) {
	return String((opts && opts.toolVersion) || process.env.K_REVISION || '').slice(0, 64);
}

const FINDING_KEYS = watchCases.TARGETED_KEYS.slice();

const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const EXEC_MAX_ROWS = 8;
const EXEC_EVIDENCE_MAX = 160;

function normalizeAudience(audience) {
	const key = String(audience || 'technical').toLowerCase();
	return key === 'executive' ? 'executive' : 'technical';
}

function shortenText(text, max) {
	const s = String(text || '').trim();
	if (s.length <= max) return s;
	return s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

function sortBySeverity(list) {
	return list.slice().sort((a, b) => {
		const ra = SEV_RANK[String(a.level || 'low').toLowerCase()];
		const rb = SEV_RANK[String(b.level || 'low').toLowerCase()];
		return (ra == null ? 9 : ra) - (rb == null ? 9 : rb);
	});
}

function rowsForAudience(list, audience) {
	if (normalizeAudience(audience) !== 'executive') return list;
	return sortBySeverity(list)
		.slice(0, EXEC_MAX_ROWS)
		.map((row) => Object.assign({}, row, { evidence: shortenText(row.evidence, EXEC_EVIDENCE_MAX) }));
}

// Names must match `sourcesRead` in url-review-targeted.js — never invent others.
const SOURCE_HINTS = {
	'sec-kev': ['CISA KEV', 'FIRST EPSS'],
	'sec-osv': ['OSV.dev', 'FIRST EPSS'],
	'sec-drop': ['Network DROP'],
	'sec-feodo': ['Feodo Tracker'],
	'sec-breach-news': ['GDELT Project'],
	'sec-cert-anomaly': ['CertSpotter CT'],
	'sec-targeted': [],
};

const LABEL = {
	en: {
		title: 'Attack-source evidence',
		titleExecutive: 'Attack-source executive summary',
		nextActions: 'Next actions',
		host: 'Host',
		runDate: 'Review run (UTC)',
		checksRead: 'Sources checked',
		sourcesReadLabel: 'Read',
		sourcesSkippedLabel: 'Skipped',
		noSources: 'No source answered in time.',
		deepTag: 'Deep check',
		colFinding: 'Finding',
		colLevel: 'Level',
		colSource: 'Source',
		colTime: 'Observed (UTC)',
		colDetail: 'Detail',
		attribution: 'Attribution',
		footer: 'QA-lab URL Review · paid report only',
		file: 'attack-evidence',
		perfTitle: 'Performance evidence',
		perfFile: 'perf-evidence',
		colFix: 'Fix',
		headOrderTitle: 'Suggested <head> order',
		headOrderNote:
			'Same weights the review scored the head with: charset, viewport and title first, then preconnects, async scripts, styles, blocking scripts, preloads, deferred scripts.',
		headOrderMove: 'Move',
		headOrderPos: 'from position {from} to {to}',
		headOrderCut: 'The head is longer than the list the review kept; only the first elements are placed.',
		headOrderScore: 'Order score {score}/100 · {inversions} out-of-order pairs in {total} elements',
		carbonTitle: 'Page weight and carbon',
		carbonLine: '{kb} kB · {rating} · {grams} g CO2e per view (estimate, not scored)',
		privacyTitle: 'Privacy evidence',
		formsTitle: 'Forms and layout evidence',
		seoTitle: 'Search and AI-readiness evidence',
		sev: { critical: 'critical', high: 'high', medium: 'medium', low: 'low', info: 'info' },
	},
	es: {
		title: 'Evidencia de fuentes de ataque',
		titleExecutive: 'Resumen ejecutivo de fuentes de ataque',
		nextActions: 'Próximos pasos',
		host: 'Sitio',
		runDate: 'Revisión (UTC)',
		checksRead: 'Fuentes consultadas',
		sourcesReadLabel: 'Leídas',
		sourcesSkippedLabel: 'Omitidas',
		noSources: 'Ninguna fuente respondió a tiempo.',
		deepTag: 'Revisión profunda',
		colFinding: 'Hallazgo',
		colLevel: 'Nivel',
		colSource: 'Fuente',
		colTime: 'Observado (UTC)',
		colDetail: 'Detalle',
		attribution: 'Atribución',
		footer: 'QA-lab URL Review · solo informe de pago',
		file: 'evidencia-ataque',
		perfTitle: 'Evidencia de rendimiento',
		perfFile: 'evidencia-rendimiento',
		colFix: 'Solución',
		headOrderTitle: 'Orden sugerido de <head>',
		headOrderNote:
			'Mismos pesos con que la revisión puntuó el head: charset, viewport y título primero, luego preconnect, scripts async, estilos, scripts bloqueantes, precargas y scripts diferidos.',
		headOrderMove: 'Mover',
		headOrderPos: 'de la posición {from} a la {to}',
		headOrderCut: 'El head es más largo que la lista que guardó la revisión; solo se ordenan los primeros elementos.',
		headOrderScore: 'Puntuación de orden {score}/100 · {inversions} pares desordenados en {total} elementos',
		carbonTitle: 'Peso de página y carbono',
		carbonLine: '{kb} kB · {rating} · {grams} g CO2e por visita (estimación, sin puntuar)',
		privacyTitle: 'Evidencia de privacidad',
		formsTitle: 'Evidencia de formularios y diseño',
		seoTitle: 'Evidencia de búsqueda y IA',
		sev: { critical: 'crítico', high: 'alto', medium: 'medio', low: 'bajo', info: 'informativo' },
	},
	pt: {
		title: 'Evidências de fontes de ataque',
		titleExecutive: 'Resumo executivo de fontes de ataque',
		nextActions: 'Próximas ações',
		host: 'Site',
		runDate: 'Revisão (UTC)',
		checksRead: 'Fontes consultadas',
		sourcesReadLabel: 'Lidas',
		sourcesSkippedLabel: 'Ignoradas',
		noSources: 'Nenhuma fonte respondeu a tempo.',
		deepTag: 'Verificação profunda',
		colFinding: 'Achado',
		colLevel: 'Nível',
		colSource: 'Fonte',
		colTime: 'Observado (UTC)',
		colDetail: 'Detalhe',
		attribution: 'Atribuição',
		footer: 'QA-lab URL Review · apenas relatório pago',
		file: 'evidencia-ataque',
		sev: { critical: 'crítico', high: 'alto', medium: 'médio', low: 'baixo', info: 'informativo' },
	},
	de: {
		title: 'Angriffsquellen-Nachweise',
		titleExecutive: 'Angriffsquellen — Managementkurzüberblick',
		nextActions: 'Nächste Schritte',
		host: 'Website',
		runDate: 'Prüfung (UTC)',
		checksRead: 'Gelesene Quellen',
		sourcesReadLabel: 'Gelesen',
		sourcesSkippedLabel: 'Übersprungen',
		noSources: 'Keine Quelle hat rechtzeitig geantwortet.',
		deepTag: 'Tiefenprüfung',
		colFinding: 'Befund',
		colLevel: 'Stufe',
		colSource: 'Quelle',
		colTime: 'Beobachtet (UTC)',
		colDetail: 'Einzelheiten',
		attribution: 'Quellenangabe',
		footer: 'QA-lab URL Review · nur kostenpflichtiger Bericht',
		file: 'angriffs-nachweis',
		sev: { critical: 'kritisch', high: 'hoch', medium: 'mittel', low: 'niedrig', info: 'Info' },
	},
	fr: {
		title: 'Preuves des sources d’attaque',
		titleExecutive: 'Synthèse exécutive des sources d’attaque',
		nextActions: 'Prochaines actions',
		host: 'Site',
		runDate: 'Analyse (UTC)',
		checksRead: 'Sources lues',
		sourcesReadLabel: 'Lues',
		sourcesSkippedLabel: 'Ignorées',
		noSources: 'Aucune source n’a répondu à temps.',
		deepTag: 'Contrôle approfondi',
		colFinding: 'Constat',
		colLevel: 'Niveau',
		colSource: 'Source',
		colTime: 'Observé (UTC)',
		colDetail: 'Détail',
		attribution: 'Attribution',
		footer: 'QA-lab URL Review · rapport payant uniquement',
		file: 'preuves-attaque',
		sev: { critical: 'critique', high: 'élevé', medium: 'moyen', low: 'faible', info: 'informatif' },
	},
	it: {
		title: 'Evidenze dalle fonti di attacco',
		titleExecutive: 'Sintesi esecutiva delle fonti di attacco',
		nextActions: 'Azioni successive',
		host: 'Sito',
		runDate: 'Revisione (UTC)',
		checksRead: 'Fonti lette',
		sourcesReadLabel: 'Lette',
		sourcesSkippedLabel: 'Saltate',
		noSources: 'Nessuna fonte ha risposto in tempo.',
		deepTag: 'Controllo approfondito',
		colFinding: 'Rilievo',
		colLevel: 'Livello',
		colSource: 'Fonte',
		colTime: 'Osservato (UTC)',
		colDetail: 'Dettaglio',
		attribution: 'Attribuzione',
		footer: 'QA-lab URL Review · solo rapporto a pagamento',
		file: 'evidenza-attacco',
		sev: { critical: 'critico', high: 'alto', medium: 'medio', low: 'basso', info: 'informativo' },
	},
};

const FINDING_COPY = {};

function label(lang, key) {
	const code = customerMail.langOf(lang);
	const row = LABEL[code] || LABEL.en;
	return row[key] == null ? LABEL.en[key] || key : row[key];
}

function sevLabel(lang, severity) {
	const code = customerMail.langOf(lang);
	const row = (LABEL[code] || LABEL.en).sev || LABEL.en.sev;
	const key = String(severity || 'low').toLowerCase();
	return row[key] || LABEL.en.sev[key] || key;
}

function findingLine(lang, item, part) {
	const code = customerMail.langOf(lang);
	if (!FINDING_COPY[code]) FINDING_COPY[code] = findingsCopy.forLang(code);
	return FINDING_COPY[code].line(item && item.msg && item.msg[part], String((item && item[part]) || ''));
}

function toUtcIso(value) {
	if (!value) return '';
	const when = new Date(value);
	if (!isNaN(when)) return when.toISOString();
	const raw = String(value).trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw + 'T00:00:00.000Z';
	return raw.slice(0, 19) + (raw.endsWith('Z') ? '' : 'Z');
}

// "2026-11-19T00:00:00.000Z" wraps badly in a table cell; the column and the header already say UTC.
function stamp(value) {
	const iso = toUtcIso(value);
	const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
	return m ? m[1] + ' ' + m[2] : iso;
}

// The sources read and skipped, in the report's language. targeted.lines() is English only.
function sourceLines(lang, block) {
	const read = Array.isArray(block && block.sourcesRead) ? block.sourcesRead : [];
	const skipped = Array.isArray(block && block.sourcesSkipped) ? block.sourcesSkipped : [];
	if (!read.length && !skipped.length) return [label(lang, 'noSources')];
	const out = [];
	if (read.length) out.push(label(lang, 'sourcesReadLabel') + ': ' + read.join(', ') + '.');
	if (skipped.length) out.push(label(lang, 'sourcesSkippedLabel') + ': ' + skipped.join(', ') + '.');
	return out;
}

// Executive PDFs name fewer sources and skip deep duplicate lines (#4838).
function checksForPage(lang, targetedBlock, deepBlock, audience) {
	if (normalizeAudience(audience) !== 'executive') {
		return sourceLines(lang, targetedBlock).concat(
			deepBlock ? sourceLines(lang, deepBlock).map((line) => label(lang, 'deepTag') + ' · ' + line) : []
		);
	}
	const read = Array.isArray(targetedBlock && targetedBlock.sourcesRead) ? targetedBlock.sourcesRead : [];
	if (!read.length) return [label(lang, 'noSources')];
	const cap = 4;
	const names = read.length > cap ? read.slice(0, cap).join(', ') + '…' : read.join(', ');
	const tail = read.length > cap ? ' (' + read.length + ')' : '';
	return [label(lang, 'sourcesReadLabel') + ': ' + names + tail + '.'];
}

function nextActionsBlock(record, lang, audience) {
	if (normalizeAudience(audience) !== 'executive') return '';
	const report = (record && record.report) || {};
	const findings = report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	const open = findings.filter(
		(row) => row && (row.verdict === 'fail' || row.verdict === 'risk') && row.severity !== 'info'
	);
	const ranked = sortBySeverity(
		open.map((row) => ({
			level: row.severity || 'low',
			title: findingLine(lang, row, 'title'),
		}))
	);
	const titles = ranked
		.map((row) => row.title)
		.filter(Boolean)
		.filter((title, index, list) => list.indexOf(title) === index)
		.slice(0, 8);
	if (!titles.length) return '';
	const esc = customerMail.esc;
	return (
		'<h2>' +
		esc(label(lang, 'nextActions')) +
		'</h2><ol class="fixrows">' +
		titles.map((title) => '<li>' + esc(title) + '</li>').join('') +
		'</ol>'
	);
}

function sourcesForKey(key, targeted) {
	const read = Array.isArray(targeted && targeted.sourcesRead) ? targeted.sourcesRead : [];
	if (!read.length) return [];
	if (key === 'sec-targeted') return read.slice();
	const hints = SOURCE_HINTS[key] || [];
	return hints.filter((name) => read.indexOf(name) !== -1);
}

function timeForKey(key, targeted) {
	const checked = toUtcIso(targeted && targeted.checkedAt);
	if (!targeted) return checked;
	if (key === 'sec-kev') {
		const dates = (targeted.kevHits || [])
			.map((row) => row.added)
			.filter(Boolean)
			.sort();
		if (dates.length) return toUtcIso(dates[0]);
	}
	if (key === 'sec-feodo' && targeted.feodoHit && targeted.feodoHit.lastOnline) {
		return toUtcIso(targeted.feodoHit.lastOnline);
	}
	if (key === 'sec-breach-news') {
		const stamps = (targeted.breachNews || [])
			.map((row) => row.seen || row.date)
			.filter(Boolean)
			.sort();
		if (stamps.length) return toUtcIso(stamps[0]);
	}
	if (key === 'sec-cert-anomaly' && targeted.certCheck && Array.isArray(targeted.certCheck.anomalies)) {
		const stamps = targeted.certCheck.anomalies
			.map((row) => row.seen || row.at)
			.filter(Boolean)
			.sort();
		if (stamps.length) return toUtcIso(stamps[0]);
	}
	const items = (targeted.items || []).filter((row) => row && row.last_seen);
	if (items.length) {
		const stamps = items.map((row) => row.last_seen).sort();
		return toUtcIso(stamps[0]);
	}
	return checked;
}

function attackFindings(report) {
	const findings = report && report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	return findings.filter((row) => row && FINDING_KEYS.indexOf(String(row.key || '')) !== -1);
}

// The Deep check bought on this report (#3946): its findings that are hits, tagged so they read apart from the plain read.
function deepRows(record, lang) {
	const block = record && record.deep;
	if (!block || typeof block !== 'object' || !Array.isArray(block.findings)) return [];
	const tag = label(lang, 'deepTag');
	return block.findings
		.filter(
			(finding) => finding && finding.verdict !== 'pass' && FINDING_KEYS.indexOf(String(finding.key || '')) !== -1
		)
		.map((finding) => ({
			key: finding.key,
			deep: true,
			title: tag + ': ' + findingLine(lang, finding, 'title'),
			level: finding.severity || 'low',
			evidence: findingLine(lang, finding, 'evidence'),
			source: sourcesForKey(finding.key, block).join(', '),
			time: stamp(timeForKey(finding.key, block)),
		}));
}

function rows(record, lang) {
	const report = (record && record.report) || {};
	const targetedBlock = report.targeted;
	const base =
		!targetedBlock || typeof targetedBlock !== 'object'
			? []
			: attackFindings(report).map((finding) => ({
					key: finding.key,
					title: findingLine(lang, finding, 'title'),
					level: finding.severity || 'low',
					evidence: findingLine(lang, finding, 'evidence'),
					source: sourcesForKey(finding.key, targetedBlock).join(', '),
					time: stamp(timeForKey(finding.key, targetedBlock)),
				}));
	return base.concat(deepRows(record, lang));
}

function fill(text, vars) {
	return String(text).replace(/\{(\w+)\}/g, (_, name) => (vars[name] == null ? '' : String(vars[name])));
}

// The perf lane's evidence (#4926): open Core Web Vitals, <head> order and carbon findings, localised, plus the
// structured blocks behind them. Executive audiences get the findings only (shorter, no reorder list).
function perf(record, lang, audience) {
	const report = (record && record.report) || {};
	const picked = perfEvidence.pick(report);
	const executive = normalizeAudience(audience) === 'executive';
	const list = picked.findings.map((finding) => ({
		key: finding.key,
		kind: perfEvidence.kindOf(finding.key),
		title: findingLine(lang, finding, 'title'),
		level: finding.severity || 'low',
		evidence: findingLine(lang, finding, 'evidence'),
		fix: findingLine(lang, finding, 'fix'),
	}));
	const rowsOut = executive
		? sortBySeverity(list)
				.slice(0, EXEC_MAX_ROWS)
				.map((row) =>
					Object.assign({}, row, {
						evidence: shortenText(row.evidence, EXEC_EVIDENCE_MAX),
						fix: shortenText(row.fix, EXEC_EVIDENCE_MAX),
					})
				)
		: sortBySeverity(list);
	return {
		rows: rowsOut,
		carbon: picked.carbon,
		headOrder: picked.headOrder,
		headOrderFix: executive ? null : picked.headOrderFix,
	};
}

function perfBlock(data, lang) {
	if (!data.rows.length) return '';
	const esc = customerMail.esc;
	const head = (key) => '<th>' + esc(label(lang, key)) + '</th>';
	let out =
		'<h2>' +
		esc(label(lang, 'perfTitle')) +
		'</h2><table><thead><tr>' +
		head('colFinding') +
		head('colLevel') +
		head('colDetail') +
		head('colFix') +
		'</tr></thead><tbody>' +
		data.rows
			.map(
				(row) =>
					'<tr><td>' +
					esc(row.title) +
					'</td><td class="lvl">' +
					esc(sevLabel(lang, row.level)) +
					'</td><td>' +
					esc(row.evidence) +
					'</td><td>' +
					esc(row.fix) +
					'</td></tr>'
			)
			.join('') +
		'</tbody></table>';
	if (data.carbon) {
		out +=
			'<p class="checks"><strong>' +
			esc(label(lang, 'carbonTitle')) +
			':</strong> ' +
			esc(
				fill(label(lang, 'carbonLine'), {
					kb: Math.max(1, Math.round(data.carbon.bytes / 1000)),
					rating: data.carbon.rating,
					grams: data.carbon.grams,
				})
			) +
			'</p>';
	}
	if (data.headOrder) {
		out +=
			'<p class="checks">' +
			esc(
				fill(label(lang, 'headOrderScore'), {
					score: data.headOrder.score,
					inversions: data.headOrder.inversions,
					total: data.headOrder.total,
				})
			) +
			'</p>';
	}
	if (data.headOrderFix) {
		const fix = data.headOrderFix;
		out +=
			'<h3>' +
			esc(label(lang, 'headOrderTitle')) +
			'</h3><p class="checks">' +
			esc(label(lang, 'headOrderNote')) +
			'</p>' +
			(fix.truncated ? '<p class="checks">' + esc(label(lang, 'headOrderCut')) + '</p>' : '') +
			'<ol class="fixrows">' +
			fix.moves
				.slice()
				.sort((a, b) => a.to - b.to)
				.map(
					(move) =>
						'<li>' +
						esc(label(lang, 'headOrderMove')) +
						' <code>' +
						esc(move.snippet) +
						'</code> ' +
						esc(fill(label(lang, 'headOrderPos'), { from: move.from, to: move.to })) +
						'</li>'
				)
				.join('') +
			'</ol>';
	}
	return out;
}

const NONCYBER_PDF_KINDS = ['privacy', 'forms', 'seo'];
const NONCYBER_TITLE_KEY = {
	privacy: 'privacyTitle',
	forms: 'formsTitle',
	seo: 'seoTitle',
};

function noncyberRow(lang, finding, audience) {
	const executive = normalizeAudience(audience) === 'executive';
	return {
		key: finding.key,
		title: findingLine(lang, finding, 'title'),
		level: finding.severity || 'low',
		evidence: findingLine(lang, finding, 'evidence'),
		fix: findingLine(lang, finding, 'fix'),
		executive,
	};
}

function noncyberLaneRows(record, kind, lang, audience) {
	const report = (record && record.report) || {};
	const picked = noncyberEvidence.pick(report, kind);
	if (!picked || picked.status !== 'filled' || !picked.findings.length) return [];
	let list = sortBySeverity(picked.findings.map((finding) => noncyberRow(lang, finding, audience)));
	const executive = normalizeAudience(audience) === 'executive';
	if (executive) {
		list = list
			.slice(0, EXEC_MAX_ROWS)
			.map((row) =>
				Object.assign({}, row, {
					evidence: shortenText(row.evidence, EXEC_EVIDENCE_MAX),
					fix: shortenText(row.fix, EXEC_EVIDENCE_MAX),
				})
			);
	}
	return list;
}

function noncyberHasOpen(record) {
	return NONCYBER_PDF_KINDS.some((kind) => noncyberLaneRows(record, kind, 'en', 'technical').length > 0);
}

function noncyberManifestLane(record, kind, lang, audience) {
	const report = (record && record.report) || {};
	const picked = noncyberEvidence.pick(report, kind);
	if (!picked || picked.status === 'unknown') return null;
	const section = {
		kind: picked.kind,
		status: picked.status,
		reservedOpenCount: picked.reservedOpenCount || 0,
		findings: [],
	};
	if (picked.deferred) section.deferred = picked.deferred;
	if (picked.status === 'filled') {
		section.findings = noncyberLaneRows(record, kind, lang, audience).map((row) => ({
			key: row.key,
			title: row.title,
			severity: row.level,
			detail: row.evidence,
			fix: row.fix,
		}));
	}
	return section;
}

function noncyberManifestLanes(record, lang, audience) {
	const lanes = {};
	for (const kind of noncyberEvidence.registeredKinds()) {
		lanes[kind] = noncyberManifestLane(record, kind, lang, audience);
	}
	return lanes;
}

function noncyberBlock(record, lang, audience) {
	const esc = customerMail.esc;
	const head = (key) => '<th>' + esc(label(lang, key)) + '</th>';
	let out = '';
	for (const kind of NONCYBER_PDF_KINDS) {
		const rows = noncyberLaneRows(record, kind, lang, audience);
		if (!rows.length) continue;
		const titleKey = NONCYBER_TITLE_KEY[kind];
		out +=
			'<h2>' +
			esc(label(lang, titleKey)) +
			'</h2><table><thead><tr>' +
			head('colFinding') +
			head('colLevel') +
			head('colDetail') +
			head('colFix') +
			'</tr></thead><tbody>' +
			rows
				.map(
					(row) =>
						'<tr><td>' +
						esc(row.title) +
						'</td><td class="lvl">' +
						esc(sevLabel(lang, row.level)) +
						'</td><td>' +
						esc(row.evidence) +
						'</td><td>' +
						esc(row.fix) +
						'</td></tr>'
				)
				.join('') +
			'</tbody></table>';
	}
	return out;
}

function paidReport(record) {
	return !!record && record.paid === true && record.status !== 'stopped';
}

function meta(record) {
	if (!paidReport(record)) {
		return { ok: false, reason: 'This evidence PDF is only for a paid report.', rows: [] };
	}
	const list = rows(record, record.lang);
	// A paid report with only open perf or non-cyber findings still gets the pack (#4926, #4951).
	if (!list.length && !perf(record, record.lang, 'technical').rows.length && !noncyberHasOpen(record)) {
		return { ok: false, reason: 'This report has no attack-source findings to list.', rows: [] };
	}
	return { ok: true, rows: list };
}

function checksRead(targetedBlock) {
	return targeted.lines(targetedBlock || null);
}

// Trust grade block (#3958). Non-English strings are machine-assisted; native review is tracked in #3952.
const TRUST_LABEL = {
	en: {
		title: 'Customer trust grade',
		points: 'points',
		fixFirst: 'Fix these first',
		cost: 'costs',
		helmet: 'Helmet setup for the missing headers (Node and Express)',
		capped: 'A planted backdoor caps the grade at F.',
	},
	es: {
		title: 'Nota de confianza del cliente',
		points: 'puntos',
		fixFirst: 'Arregla esto primero',
		cost: 'resta',
		helmet: 'Configuración de helmet para los encabezados que faltan (Node y Express)',
		capped: 'Una puerta trasera plantada limita la nota a F.',
	},
	pt: {
		title: 'Nota de confiança do cliente',
		points: 'pontos',
		fixFirst: 'Corrija isto primeiro',
		cost: 'tira',
		helmet: 'Configuração do helmet para os cabeçalhos em falta (Node e Express)',
		capped: 'Uma porta dos fundos plantada limita a nota a F.',
	},
	de: {
		title: 'Vertrauensnote für Kunden',
		points: 'Punkte',
		fixFirst: 'Das zuerst beheben',
		cost: 'kostet',
		helmet: 'Helmet-Einrichtung für die fehlenden Header (Node und Express)',
		capped: 'Eine eingeschleuste Hintertür begrenzt die Note auf F.',
	},
	fr: {
		title: 'Note de confiance client',
		points: 'points',
		fixFirst: 'À corriger en premier',
		cost: 'retire',
		helmet: 'Configuration de helmet pour les en-têtes manquants (Node et Express)',
		capped: 'Une porte dérobée plantée plafonne la note à F.',
	},
	it: {
		title: 'Voto di fiducia per i clienti',
		points: 'punti',
		fixFirst: 'Correggi prima questi',
		cost: 'toglie',
		helmet: 'Configurazione di helmet per le intestazioni mancanti (Node ed Express)',
		capped: 'Una backdoor piantata limita il voto a F.',
	},
};

function trustLabel(lang, key) {
	const code = customerMail.langOf(lang);
	return (TRUST_LABEL[code] || TRUST_LABEL.en)[key] || TRUST_LABEL.en[key];
}

function trustBlock(report, lang, audience) {
	const exec = normalizeAudience(audience) === 'executive';
	const ins = report && report.insights;
	const trust = ins && ins.trust;
	if (!trust || !trust.grade) return '';
	const byKey = {};
	(Array.isArray(ins.findings) ? ins.findings : []).forEach((item) => {
		if (item && !byKey[item.key]) byKey[item.key] = item;
	});
	const esc = customerMail.esc;
	const fix = (Array.isArray(trust.rows) ? trust.rows : [])
		.slice(0, 5)
		.filter((row) => byKey[row.key])
		.map(
			(row) =>
				'<li>' +
				esc(findingLine(lang, byKey[row.key], 'title')) +
				' <span class="muted">(' +
				esc(trustLabel(lang, 'cost')) +
				' ' +
				esc(row.points) +
				')</span></li>'
		)
		.join('');
	const helmet = ins.fixkit && ins.fixkit.helmet ? String(ins.fixkit.helmet) : '';
	return (
		'<h2>' +
		esc(trustLabel(lang, 'title')) +
		'</h2>' +
		'<p class="trust"><span class="grade">' +
		esc(trust.grade) +
		'</span> ' +
		esc(trust.score) +
		' ' +
		esc(trustLabel(lang, 'points')) +
		(trust.capped ? ' · ' + esc(trustLabel(lang, 'capped')) : '') +
		'</p>' +
		(fix ? '<h3>' + esc(trustLabel(lang, 'fixFirst')) + '</h3><ol class="fixrows">' + fix + '</ol>' : '') +
		(helmet && !exec ? '<h3>' + esc(trustLabel(lang, 'helmet')) + '</h3><pre>' + esc(helmet) + '</pre>' : '')
	);
}

// The IR playbooks for the attack-source findings this report raised (#3958).
function playbookBlock(list, lang) {
	const esc = customerMail.esc;
	const books = playbooks.forKeys(
		list.map((row) => row.key),
		lang
	);
	if (!books.length) return '';
	const head = playbooks.heading(lang);
	return (
		'<h2>' +
		esc(head.section) +
		'</h2>' +
		(playbooks.native(lang) ? '' : '<p class="checks">' + esc(head.note || '') + '</p>') +
		books
			.map(
				(book) =>
					'<div class="book"><h3>' +
					esc(book.title) +
					' <span class="muted">(' +
					esc(head.irm) +
					' ' +
					esc(book.irm) +
					')</span></h3>' +
					playbooks.PHASES.map(
						(phase) =>
							'<p class="phase"><strong>' +
							esc(head.phases[phase]) +
							'</strong></p><ul>' +
							book.steps[phase].map((step) => '<li>' + esc(step) + '</li>').join('') +
							'</ul>'
					).join('') +
					'</div>'
			)
			.join('')
	);
}

const PDF_STYLE =
	"@page{margin:14mm 16mm 18mm}body{margin:0;font-family:Inter,'Helvetica Neue',Arial,sans-serif;font-size:10pt;color:#243436;line-height:1.45}" +
	"h1{font-family:Georgia,'Times New Roman',serif;font-size:22pt;font-weight:normal;margin:0 0 4mm;color:#0c3539}" +
	'.meta{font-size:9pt;color:#5a7174;margin:0 0 6mm}.meta code{font-family:Menlo,Consolas,monospace;font-size:8.5pt}' +
	'h2{font-size:9pt;letter-spacing:.12em;text-transform:uppercase;color:#16656c;margin:7mm 0 3mm}' +
	'table{width:100%;border-collapse:collapse;font-size:9pt}th,td{border:1px solid #d4e2e3;padding:2.2mm 2.6mm;vertical-align:top;text-align:left}' +
	'th{background:#eef6f7;font-size:8pt;text-transform:uppercase;letter-spacing:.06em;color:#3f5c60}' +
	'tr:nth-child(even) td{background:#fafcfc}.lvl{font-weight:700;text-transform:uppercase;font-size:8pt;letter-spacing:.04em}' +
	'.trust{font-size:11pt;margin:0 0 3mm}.grade{font-family:Georgia,serif;font-size:26pt;color:#0c3539;margin-right:3mm}.muted{color:#5a7174}' +
	'h3{font-size:10pt;margin:4mm 0 1.5mm;color:#0c3539}pre{font-family:Menlo,Consolas,monospace;font-size:8pt;background:#eef6f7;padding:3mm;white-space:pre-wrap;word-break:break-all}' +
	'.book{break-inside:avoid}.phase{margin:2mm 0 0}ul,ol{margin:1mm 0 0;padding-left:5mm}' +
	'.checks{font-size:9pt;color:#3f5c60;margin:0 0 2mm}.foot{margin-top:6mm;padding-top:3mm;border-top:1px solid #d4e2e3;font-size:8pt;color:#5a7174}';

// A staging run's PDF carries the mark under the title and faintly across every printed page (#4713).
const STAGING_STYLE =
	'.stg{display:inline-block;margin:0 0 4mm;padding:1.5mm 3mm;border:1.5px solid #b3261e;color:#b3261e;font-weight:700;font-size:9pt;letter-spacing:.12em}' +
	'.wm{position:fixed;top:45%;left:0;right:0;text-align:center;font-size:54pt;font-weight:700;letter-spacing:.08em;color:rgba(179,38,30,.08);transform:rotate(-28deg);pointer-events:none}';

function page(record, options) {
	const opts = options || {};
	const audience = normalizeAudience(opts.audience);
	const executive = audience === 'executive';
	const stagingRun = stagingGate.isStaging(record);
	const mark = stagingRun ? stagingGate.WATERMARK : '';
	const lang = customerMail.langOf(opts.lang || (record && record.lang));
	const report = (record && record.report) || {};
	const targetedBlock = report.targeted || {};
	const list = rowsForAudience(rows(record, lang), audience);
	const perfData = perf(record, lang, audience);
	// A report with open perf findings and no attack-source rows is a perf evidence pack (#4926).
	const perfOnly = !list.length && perfData.rows.length > 0;
	const titleKey = perfOnly ? 'perfTitle' : executive ? 'titleExecutive' : 'title';
	const runAt = stamp(report.fetchedAt || targetedBlock.checkedAt || (record && record.createdAt));
	const host = String(report.host || '');
	const id = String(report.id || (record && record.id) || '');
	const deepBlock = record && record.deep && typeof record.deep === 'object' ? record.deep : null;
	const checks = checksForPage(lang, targetedBlock, deepBlock, audience);
	const attr = (Array.isArray(targetedBlock.attributions) ? targetedBlock.attributions : []).concat(
		(deepBlock && Array.isArray(deepBlock.attributions) ? deepBlock.attributions : []).filter(
			(line) => (targetedBlock.attributions || []).indexOf(line) === -1
		)
	);
	const controls = complianceMap.pack(record, { lang, variant: opts && opts.variant, toolVersion: toolVersion(opts) });
	const tableRows = list
		.map(
			(row) =>
				'<tr><td>' +
				customerMail.esc(row.title) +
				'</td><td class="lvl">' +
				customerMail.esc(sevLabel(lang, row.level)) +
				'</td><td>' +
				customerMail.esc(row.source) +
				'</td><td>' +
				customerMail.esc(row.time) +
				'</td><td>' +
				customerMail.esc(row.evidence) +
				'</td></tr>'
		)
		.join('');
	const html =
		'<!DOCTYPE html><html lang="' +
		lang +
		'"><head><meta charset="utf-8"><title>' +
		(mark ? mark + ' · ' : '') +
		customerMail.esc(label(lang, titleKey)) +
		' · ' +
		customerMail.esc(host) +
		'</title><style>' +
		PDF_STYLE +
		complianceMap.STYLE +
		(mark ? STAGING_STYLE : '') +
		'</style></head><body>' +
		(mark ? '<div class="wm" aria-hidden="true">' + mark + '</div>' : '') +
		'<h1>' +
		customerMail.esc(label(lang, titleKey)) +
		'</h1>' +
		(mark ? '<p class="stg">' + mark + '</p>' : '') +
		'<p class="meta"><strong>' +
		customerMail.esc(label(lang, 'host')) +
		':</strong> ' +
		customerMail.esc(host) +
		' · <strong>' +
		customerMail.esc(label(lang, 'runDate')) +
		':</strong> ' +
		customerMail.esc(runAt) +
		(id ? ' · <code>' + customerMail.esc(id) + '</code>' : '') +
		'</p>' +
		(perfOnly
			? ''
			: '<h2>' +
				customerMail.esc(label(lang, 'checksRead')) +
				'</h2>' +
				checks.map((line) => '<p class="checks">' + customerMail.esc(line) + '</p>').join('')) +
		(perfOnly
			? ''
			: '<table><thead><tr><th>' +
				customerMail.esc(label(lang, 'colFinding')) +
				'</th><th>' +
				customerMail.esc(label(lang, 'colLevel')) +
				'</th><th>' +
				customerMail.esc(label(lang, 'colSource')) +
				'</th><th>' +
				customerMail.esc(label(lang, 'colTime')) +
				'</th><th>' +
				customerMail.esc(label(lang, 'colDetail')) +
				'</th></tr></thead><tbody>' +
				tableRows +
				'</tbody></table>') +
		perfBlock(perfData, lang) +
		noncyberBlock(record, lang, audience) +
		nextActionsBlock(record, lang, audience) +
		trustBlock(report, lang, audience) +
		(executive ? '' : playbookBlock(list, lang)) +
		(list.length && !executive
			? '<div class="foot"><strong>' +
				customerMail.esc(label(lang, 'attribution')) +
				' (IRM):</strong> ' +
				customerMail.esc(playbooks.attribution(lang)) +
				'</div>'
			: '') +
		(attr.length && !executive
			? '<div class="foot"><strong>' +
				customerMail.esc(label(lang, 'attribution')) +
				':</strong> ' +
				customerMail.esc(attr.join(' · ')) +
				'</div>'
			: '') +
		(controls.ok ? complianceMap.html(controls.pack, customerMail.esc) : '') +
		'<div class="foot">' +
		customerMail.esc(label(lang, 'footer')) +
		'</div></body></html>';
	const slug =
		host
			.replace(/[^a-z0-9.-]/gi, '-')
			.replace(/-+/g, '-')
			.slice(0, 60) || 'site';
	return {
		html,
		filename: 'qa-lab-' + (mark ? 'staging-' : '') + slug + '-' + label(lang, perfOnly ? 'perfFile' : 'file') + '.pdf',
	};
}

function hashBytes(buf) {
	if (buf == null || buf === '') return '';
	const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), typeof buf === 'string' ? 'utf8' : undefined);
	return crypto.createHash('sha256').update(raw).digest('hex');
}

// Auditor-ready JSON next to the PDF (#4697). Paid reports only; same gate as meta().
function manifest(record, opts) {
	const options = opts || {};
	const lang = customerMail.langOf(options.lang || (record && record.lang) || 'en');
	const gate = meta(record);
	if (!gate.ok) {
		return { ok: false, reason: gate.reason, pack: null };
	}
	const report = (record && record.report) || {};
	const host = String(report.host || '').trim();
	const id = String((record && record.id) || report.id || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const targetedBlock = report.targeted && typeof report.targeted === 'object' ? report.targeted : null;
	const deepBlock = record && record.deep && typeof record.deep === 'object' ? record.deep : null;
	const audience = normalizeAudience(options.audience);
	const built = page(record, {
		lang,
		variant: options.variant,
		toolVersion: options.toolVersion,
		audience,
	});
	const controls = complianceMap.pack(record, { lang, variant: options.variant, toolVersion: toolVersion(options) });
	const htmlSha256 = hashBytes(built.html);
	const pdfSha256 = options.pdfBytes ? hashBytes(options.pdfBytes) : '';
	const manifestRows = rowsForAudience(gate.rows, audience);
	const findings = manifestRows.map((row) => ({
		key: row.key,
		title: row.title,
		severity: row.level,
		source: row.source || '',
		observedUtc: row.time || '',
		detail: row.evidence || '',
		deep: !!row.deep,
	}));
	const perfData = perf(record, lang, audience);
	const perfOnly = !findings.length && perfData.rows.length > 0;
	const pack = {
		schema: 'qa-lab.evidence-pack.v1',
		kind: perfOnly ? 'perf' : 'attack-source',
		generatedAt: new Date().toISOString(),
		lang,
		audience,
		report: {
			id: id || null,
			host,
			fetchedAt: toUtcIso(report.fetchedAt) || null,
			paid: true,
		},
		sources: {
			read: Array.isArray(targetedBlock && targetedBlock.sourcesRead) ? targetedBlock.sourcesRead.slice() : [],
			skipped: Array.isArray(targetedBlock && targetedBlock.sourcesSkipped) ? targetedBlock.sourcesSkipped.slice() : [],
			deepRead: Array.isArray(deepBlock && deepBlock.sourcesRead) ? deepBlock.sourcesRead.slice() : [],
			attributions: []
				.concat(
					Array.isArray(targetedBlock && targetedBlock.attributions) ? targetedBlock.attributions : [],
					Array.isArray(deepBlock && deepBlock.attributions) ? deepBlock.attributions : []
				)
				.filter(Boolean),
		},
		findings,
		perf: perfData.rows.length
			? {
					findings: perfData.rows.map((row) => ({
						key: row.key,
						kind: row.kind,
						title: row.title,
						severity: row.level,
						detail: row.evidence,
						fix: row.fix,
					})),
					carbon: perfData.carbon,
					headOrder: perfData.headOrder,
					headOrderFix: perfData.headOrderFix,
				}
			: null,
		lanes: noncyberManifestLanes(record, lang, audience),
		controls: controls.ok ? controls.pack : null,
		integrity: {
			htmlSha256,
			pdfSha256: pdfSha256 || null,
			findingCount: findings.length,
			perfFindingCount: perfData.rows.length,
		},
		pdfFilename: built.filename,
	};
	const slug =
		host
			.replace(/[^a-z0-9.-]/gi, '-')
			.replace(/-+/g, '-')
			.slice(0, 60) || 'site';
	return {
		ok: true,
		pack,
		filename: 'qa-lab-' + slug + '-' + label(lang, perfOnly ? 'perfFile' : 'file') + '.json',
		json: JSON.stringify(pack, null, 2),
	};
}

module.exports = {
	FINDING_KEYS,
	PERF_KEYS: perfEvidence.PERF_KEYS,
	NONCYBER_KINDS: noncyberEvidence.registeredKinds(),
	perf,
	noncyberHasOpen,
	noncyberManifestLanes,
	SOURCE_HINTS,
	normalizeAudience,
	rowsForAudience,
	EXEC_MAX_ROWS,
	EXEC_EVIDENCE_MAX,
	rows,
	meta,
	page,
	manifest,
	hashBytes,
	paidReport,
	checksRead,
	sourcesForKey,
};
