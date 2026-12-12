'use strict';

/* GEO mention risk from ephemeral Places-vs-site diffs (#5194, parent #5186; #3553 Vertex GEO lane).
   Clean-room stub: elmo-style conflict metadata only — no Vertex call, no elmo package, no Places text stored. */

const { say } = require('./url-review-findings-en');

const NAP_KEYS = ['phone', 'address', 'name'];

function conflictKinds(mismatch) {
	if (!mismatch || typeof mismatch !== 'object') return [];
	const kinds = [];
	if (NAP_KEYS.some((key) => mismatch[key])) kinds.push('nap');
	if (Array.isArray(mismatch.hours) && mismatch.hours.length) kinds.push('hours');
	return kinds;
}

// Share-of-voice / citation conflict shape for later Vertex grounding (#3553); keys only, no profile text.
function mentionSimulation(local) {
	const mismatch = (local && local.mismatch) || {};
	const kinds = conflictKinds(mismatch);
	if (!kinds.length || !(local && local.placeId)) return null;
	const hedgeRisk = kinds.includes('hours') && kinds.includes('nap') ? 'high' : 'medium';
	return {
		schema: 'geo-mention-conflict-v1',
		hedgeRisk,
		conflictingFacts: kinds,
		groundedSources: ['site-localbusiness', 'maps-profile-ephemeral'],
	};
}

function evidenceFields(mismatch) {
	const fields = [];
	if (mismatch.phone) fields.push(say('local-geo-conflict.phone'));
	if (mismatch.address) fields.push(say('local-geo-conflict.address'));
	if (mismatch.name) fields.push(say('local-geo-conflict.name'));
	if (Array.isArray(mismatch.hours) && mismatch.hours.length)
		fields.push(
			say('local-geo-conflict.hours', {
				days: { items: mismatch.hours.map((day) => say('day.' + day)), join: 'and' },
			})
		);
	return fields;
}

function severityFor(kinds, mismatch) {
	if (kinds.includes('hours') && (mismatch.address || mismatch.phone)) return 'medium';
	if (kinds.includes('hours')) return 'medium';
	return mismatch.address ? 'medium' : 'low';
}

function findings(local, host, add) {
	if (!local || local.ok === false || !local.placeId) return null;
	const mismatch = local.mismatch || {};
	const kinds = conflictKinds(mismatch);
	if (!kinds.length) return null;
	const fields = evidenceFields(mismatch);
	if (!fields.length) return null;
	const sim = mentionSimulation(local);
	add(
		'GEO',
		'risk',
		severityFor(kinds, mismatch),
		'local-geo-conflict',
		say('local-geo-conflict.title'),
		say('local-geo-conflict.evidence', { list: { items: fields, join: 'and' }, host }),
		say('local-geo-conflict.fix'),
		{ cases: ['SEO-05'], effort: 'hours', simulation: sim }
	);
	return sim;
}

module.exports = { conflictKinds, mentionSimulation, evidenceFields, findings };