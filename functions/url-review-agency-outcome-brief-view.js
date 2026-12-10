'use strict';

/** Agency outcome brief view/chip filters in URL query params (#5059 / #5073). */
const SECTION_KEYS = ['gsc', 'gap', 'passive', 'fixes'];
const CHIP_KEYS = ['proof', 'probe', 'demote'];

function listPresent(keys, present) {
	const set = new Set(Array.isArray(present) ? present : []);
	return keys.filter((key) => set.has(key));
}

function allOn(keys) {
	const out = {};
	keys.forEach((key) => {
		out[key] = true;
	});
	return out;
}

function parseCsv(param) {
	if (param == null) return null;
	return String(param)
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
}

function whitelistState(keys, present, param) {
	const active = listPresent(keys, present);
	if (!active.length) return {};
	const csv = parseCsv(param);
	if (csv === null) return allOn(active);
	const allowed = new Set(csv.filter((key) => keys.includes(key)));
	const out = {};
	active.forEach((key) => {
		out[key] = allowed.has(key);
	});
	return out;
}

function parseBriefViewSearch(search, presentSections, presentChips) {
	const params =
		typeof search === 'string'
			? new URLSearchParams(search.replace(/^\?/, ''))
			: search instanceof URLSearchParams
				? search
				: new URLSearchParams();
	const secPresent = listPresent(SECTION_KEYS, presentSections || SECTION_KEYS);
	const chipPresent = listPresent(CHIP_KEYS, presentChips || CHIP_KEYS);
	return {
		sections: whitelistState(SECTION_KEYS, secPresent, params.get('sections')),
		chips: whitelistState(CHIP_KEYS, chipPresent, params.get('chips')),
	};
}

function serializeBriefViewQuery(state, presentSections, presentChips) {
	const secPresent = listPresent(SECTION_KEYS, presentSections || SECTION_KEYS);
	const chipPresent = listPresent(CHIP_KEYS, presentChips || CHIP_KEYS);
	const params = new URLSearchParams();
	const secOn = secPresent.filter((key) => state.sections[key] !== false);
	const chipOn = chipPresent.filter((key) => state.chips[key] !== false);
	if (secPresent.length && secOn.length < secPresent.length) {
		params.set('sections', secOn.join(','));
	}
	if (chipPresent.length && chipOn.length < chipPresent.length) {
		params.set('chips', chipOn.join(','));
	}
	return params;
}

function appendViewToShareUrl(shareUrl, viewState, presentSections, presentChips) {
	const root = String(shareUrl || '').split('#')[0];
	if (!root || !viewState) return shareUrl;
	const [path, query] = root.split('?');
	const base = new URLSearchParams(query || '');
	const view = serializeBriefViewQuery(viewState, presentSections, presentChips);
	view.forEach((value, key) => base.set(key, value));
	const qs = base.toString();
	return path + (qs ? '?' + qs : '');
}

module.exports = {
	SECTION_KEYS,
	CHIP_KEYS,
	parseBriefViewSearch,
	serializeBriefViewQuery,
	appendViewToShareUrl,
	listPresent,
};