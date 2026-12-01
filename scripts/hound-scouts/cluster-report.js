/** Problem-seed cluster feedback (#4599).
 *  Ranks clusters by lead funnel progress (queued → preview_opened → paid).
 *
 *    node scripts/hound-scouts/cluster-report.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Leads = require('./leads');

const OUT = path.join(__dirname, 'reports', 'cluster-funnel.md');

function report() {
	const leads = Object.values(Leads.load().leads);
	const by = {};
	leads.forEach((l) => {
		const id = l.cluster_id || 'cluster:unknown';
		by[id] = by[id] || { cluster_id: id, n: 0, queued: 0, public_replied: 0, dm_invited: 0, preview_opened: 0, paid: 0, rejected: 0 };
		by[id].n += 1;
		if (by[id][l.state] != null) by[id][l.state] += 1;
		else if (l.state === 'scored' || l.state === 'ingested') by[id].queued += 1;
	});
	const rows = Object.values(by).sort((a, b) => b.preview_opened + b.paid * 3 - (a.preview_opened + a.paid * 3));
	const lines = [
		'# Hound cluster funnel',
		'',
		'Generated ' + new Date().toISOString() + ' (#4599). Kill clusters with views/queue but no preview_opened after 14 days.',
		'',
		'| cluster | n | replied | dm | preview | paid | rejected |',
		'|---|---:|---:|---:|---:|---:|---:|',
		...rows.map(
			(r) =>
				'| `' +
				r.cluster_id +
				'` | ' +
				r.n +
				' | ' +
				r.public_replied +
				' | ' +
				r.dm_invited +
				' | ' +
				r.preview_opened +
				' | ' +
				r.paid +
				' | ' +
				r.rejected +
				' |'
		),
		'',
	];
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, lines.join('\n'));
	console.log(lines.join('\n'));
	return { path: OUT, rows };
}

if (require.main === module) report();

module.exports = { report, OUT };
