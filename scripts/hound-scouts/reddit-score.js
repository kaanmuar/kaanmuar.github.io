/** Reddit scoring v2 (#4599): role inference + non-commercial reject.
 *  When author activity titles are available, boost/penalize profession fit.
 *  Pure heuristics — no network calls here (Mac hunter supplies activity).
 */
'use strict';

const STUDENT = /\b(student|homework|my professor|class project|coursework|undergrad|masters thesis)\b/i;
const HOBBY = /\b(hobby|for fun|side project for fun|just curious)\b/i;
const COMMERCIAL =
	/\b(our (site|brand|product|startup|company|clients?)|we (are|run|sell|ship)|agency|saas|pipeline|leads|customers|mrr|arr|b2b)\b/i;
const ROLE = {
	founder: /\b(founder|co-?founder|ceo|indie hacker|bootstrapped)\b/i,
	growth: /\b(growth|demand gen|performance market|head of growth)\b/i,
	seo: /\b(seo|search engine|technical seo)\b/i,
	eng: /\b(engineer|developer|devops|sre|frontend)\b/i,
	agency: /\b(agency|client sites|freelance)\b/i,
};

function classifyAuthor(activityText, wantedProfessions) {
	const text = String(activityText || '');
	if (STUDENT.test(text) && !COMMERCIAL.test(text)) {
		return { role: 'student', commercial: false, profession: 0, reject: true, reason: 'student/non-commercial' };
	}
	if (HOBBY.test(text) && !COMMERCIAL.test(text)) {
		return { role: 'hobby', commercial: false, profession: 0, reject: true, reason: 'hobby' };
	}
	const wanted = new Set(wantedProfessions || []);
	let best = 0;
	let role = '';
	Object.entries(ROLE).forEach(([id, re]) => {
		if (!re.test(text)) return;
		const score = wanted.size && !wanted.has(id) ? 0.45 : 0.95;
		if (score > best) {
			best = score;
			role = id;
		}
	});
	const commercial = COMMERCIAL.test(text) || best >= 0.45;
	if (!best && commercial) best = 0.35;
	return {
		role: role || (commercial ? 'commercial' : 'unknown'),
		commercial,
		profession: best,
		reject: false,
		reason: '',
	};
}

const DAY = 86400000;
const RECENT_DAYS = 30;
const STALE_DAYS = 180;

function stampMs(v) {
	if (v == null || v === '') return NaN;
	if (typeof v === 'number') return v < 1e12 ? v * 1000 : v; // created_utc seconds or ms
	const t = Date.parse(v);
	return Number.isFinite(t) ? t : NaN;
}

/** authorRecent (#4743): how recently has this author posted about commercial/profession topics?
 *  items: [{ text|title, createdAt|created_utc }]. Returns null when no item carries a usable timestamp,
 *  so callers leave the score alone rather than guess. */
function authorRecent(items, now) {
	const at = Number(now) || Date.now();
	const dated = (Array.isArray(items) ? items : [])
		.map((it) => ({
			text: String((it && (it.text || it.title)) || ''),
			t: stampMs(it && (it.createdAt != null ? it.createdAt : it.created_utc)),
		}))
		.filter((it) => Number.isFinite(it.t) && it.t <= at);
	if (!dated.length) return null;
	const relevant = dated.filter((it) => COMMERCIAL.test(it.text) || Object.values(ROLE).some((re) => re.test(it.text)));
	const ages = dated.map((it) => (at - it.t) / DAY);
	const recentRelevant = relevant.filter((it) => (at - it.t) / DAY <= RECENT_DAYS).length;
	const newest = Math.min(...ages);
	return {
		items: dated.length,
		recentRelevant,
		newestDays: Math.round(newest),
		stale: newest > STALE_DAYS,
		// +3 per recent relevant post (cap 8); a dormant account loses 10 — a thread from an author who stopped posting is a weak lead.
		delta: recentRelevant ? Math.min(8, 3 * recentRelevant) : newest > STALE_DAYS ? -10 : 0,
	};
}

/** Adjust a scored hit using author activity blob (titles/comments joined).
 *  recentItems (optional, #4743): dated activity items for the authorRecent signal. */
function applyAuthorBoost(hit, activityText, hound, recentItems, now) {
	const cls = classifyAuthor(activityText, (hound && hound.professions) || hit.professions || []);
	const out = Object.assign({}, hit);
	out.author_role = cls.role;
	out.author_commercial = cls.commercial;
	out.signal_tags = (out.signal_tags || []).slice();
	if (cls.reject) {
		out.intent_heat_score = 0;
		out.signal_tags.push('reject:' + cls.reason);
		out.components = Object.assign({}, out.components, { profession: 0, reject: true });
		return out;
	}
	if (cls.profession > 0) {
		const before = Number(out.intent_heat_score) || 0;
		const bump = Math.round(12 * cls.profession);
		out.intent_heat_score = Math.min(100, before + bump);
		out.components = Object.assign({}, out.components, {
			profession: Math.max((out.components && out.components.profession) || 0, cls.profession),
		});
		out.signal_tags.push('author-role:' + cls.role);
		if (out.intent_heat_score !== before) out.signal_tags.push('author-boost');
	}
	const recent = authorRecent(recentItems, now);
	if (recent) {
		const before = Number(out.intent_heat_score) || 0;
		out.intent_heat_score = Math.max(0, Math.min(100, before + recent.delta));
		out.author_recent = { items: recent.items, recentRelevant: recent.recentRelevant, newestDays: recent.newestDays };
		if (recent.recentRelevant) out.signal_tags.push('author-recent:' + recent.recentRelevant);
		else if (recent.stale) out.signal_tags.push('author-stale');
		out.components = Object.assign({}, out.components, { authorRecent: recent.delta });
	}
	return out;
}

module.exports = { STUDENT, classifyAuthor, authorRecent, applyAuthorBoost };
