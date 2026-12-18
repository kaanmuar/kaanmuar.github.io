/* Local-business prospects from Google Maps (#2120). Each night placesProspects (functions/index.js) runs up to
   PER_DAY Places API (New) Text Searches, one per city and segment ("dentista en Bogotá"), and appends the operating
   places that have their own https website to the sweep's outreach list (url_review_sweep/outreach), which the sweep
   reviews before the country lap (functions/url-review-sweep.js). The night always runs (#5389): backlog size is a
   signal only — the queue is meant to keep growing every day, never a zero-add night.

   Only the host, country, segment and place ID are kept (Maps Platform terms: no names, addresses or phones).
   State lives in url_review_sweep/places: { pos, lap, days: { date: { calls, errors, added } }, last }.

   Segments (#3139) are the site-dependency sectors (site-dependency.js), highest priority first, then the local
   trades below. A lap goes city rank by city rank and, within a rank, country by country through every segment, so a
   night covers many segments; a segment searches as many city ranks as its priority earns (depthOf) and adds at most
   capOf(segment) prospects a night. Volume raised in #5389 (PER_DAY 60, BACKLOG 384). */
const sweep = require('./url-review-sweep');
const SD = require('./site-dependency');
const resilience = require('./http-resilience');

const PLACES_API = 'https://places.googleapis.com/v1/places:searchText';
const FIELDS = 'places.id,places.websiteUri,places.businessStatus';
const PER_DAY = 60;
/** Soft signal only: never skips the night (#5389). Kept for ops/Jarvis copy. */
const BACKLOG = 384;
/** New hosts a night must add; searches continue past PER_DAY until this (or MAX_CALLS). */
const MIN_ADD = 60;
const MAX_CALLS = 300;
const KEEP_DAYS = 14;
const LOCAL_CAP = 12;

// Local trades with no site-dependency sector: their site matters, but less than a booking or a checkout does.
const LOCAL = {
	plumber: { en: 'plumber', es: 'plomero', pt: 'encanador', de: 'Klempner', fr: 'plombier', it: 'idraulico' },
	electrician: {
		en: 'electrician',
		es: 'electricista',
		pt: 'eletricista',
		de: 'Elektriker',
		fr: 'électricien',
		it: 'elettricista',
	},
	hvac: {
		en: 'HVAC contractor',
		es: 'aire acondicionado instalación',
		pt: 'ar condicionado instalação',
		de: 'Klimaanlagen Installateur',
		fr: 'climatisation installateur',
		it: 'climatizzatori installatore',
	},
	accountant: {
		en: 'accountant',
		es: 'contador',
		pt: 'contabilidade',
		de: 'Steuerberater',
		fr: 'expert-comptable',
		it: 'commercialista',
	},
	bakery: { en: 'bakery', es: 'panadería', pt: 'padaria', de: 'Bäckerei', fr: 'boulangerie', it: 'panificio' },
	cafe: { en: 'cafe', es: 'cafetería', pt: 'cafeteria', de: 'Café', fr: 'café', it: 'caffetteria' },
};

// Segment -> the search term in each site language; the key is the sweep sector.
const SEGMENTS = Object.assign({}, SD.placesTerms(), LOCAL);

/** City ranks a segment searches: every rank from priority 85, three from 75, else two. */
function depthOf(sector) {
	const p = (SD.sectorOf(sector) || {}).priority || 0;
	return p >= 85 ? Infinity : p >= 75 ? 3 : 2;
}

/** New prospects a segment may add in one night. */
const capOf = (sector) => (SD.sectorOf(sector) ? SD.capOf(sector) : LOCAL_CAP);

// The largest cities of the sweep's TIER1 markets, biggest first.
const CITIES = {
	es: ['Madrid', 'Barcelona', 'Valencia', 'Sevilla', 'Bilbao'],
	mx: ['Ciudad de México', 'Guadalajara', 'Monterrey', 'Puebla', 'Querétaro'],
	co: ['Bogotá', 'Medellín', 'Cali', 'Barranquilla'],
	ar: ['Buenos Aires', 'Córdoba', 'Rosario'],
	cl: ['Santiago', 'Valparaíso', 'Concepción'],
	pe: ['Lima', 'Arequipa', 'Trujillo'],
	ec: ['Quito', 'Guayaquil', 'Cuenca'],
	ve: ['Caracas', 'Maracaibo', 'Valencia'],
	uy: ['Montevideo', 'Punta del Este', 'Salto'],
	py: ['Asunción', 'Ciudad del Este', 'Encarnación'],
	bo: ['La Paz', 'Santa Cruz de la Sierra', 'Cochabamba'],
	cr: ['San José', 'Heredia', 'Alajuela'],
	pa: ['Ciudad de Panamá', 'David', 'Colón'],
	do: ['Santo Domingo', 'Santiago de los Caballeros', 'Punta Cana'],
	gt: ['Ciudad de Guatemala', 'Quetzaltenango', 'Antigua Guatemala'],
	hn: ['Tegucigalpa', 'San Pedro Sula', 'La Ceiba'],
	sv: ['San Salvador', 'Santa Ana', 'San Miguel'],
	ni: ['Managua', 'León', 'Granada'],
	pr: ['San Juan', 'Bayamón', 'Ponce'],
	br: ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Brasília', 'Curitiba'],
	pt: ['Lisboa', 'Porto', 'Braga'],
	de: ['Berlin', 'Hamburg', 'München', 'Köln', 'Frankfurt am Main'],
	at: ['Wien', 'Graz', 'Linz'],
	ch: ['Zürich', 'Basel', 'Bern'],
	fr: ['Paris', 'Lyon', 'Marseille', 'Toulouse', 'Bordeaux'],
	be: ['Bruxelles', 'Liège', 'Charleroi'],
	it: ['Roma', 'Milano', 'Napoli', 'Torino', 'Bologna'],
	us: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Miami'],
	gb: ['London', 'Manchester', 'Birmingham', 'Glasgow'],
	ie: ['Dublin', 'Cork', 'Galway'],
	ca: ['Toronto', 'Vancouver', 'Calgary', 'Ottawa'],
	au: ['Sydney', 'Melbourne', 'Brisbane', 'Perth'],
};

const IN = { en: 'in', es: 'en', pt: 'em', de: 'in', fr: 'à', it: 'a' };

// Social profiles, link pages, booking and delivery platforms: a listing there is not the business's own site.
const PLATFORMS =
	/(^|\.)(facebook|instagram|linktr|wa|whatsapp|google|goo|youtube|tiktok|twitter|x|linkedin|yelp|tripadvisor|doctoralia|doctolib|jameda|booksy|fresha|treatwell|planity|ubereats|rappi|ifood|deliveroo|justeat|glovoapp|opentable|thefork|resy|zocdoc|healthgrades|houzz|angi|homeadvisor|thumbtack|idealista|fotocasa|zillow|realtor|rightmove|immobilienscout24|seloger|immobiliare|wixsite|business\.site|square|squareup|toasttab|beacons|carrd|bio)\.[a-z.]{1,25}$/i;

// Every (country, city, segment) a segment's depth reaches, once, ordered so a lap starts with every country's biggest
// city in every segment.
function slots() {
	const out = [];
	const segments = Object.keys(SEGMENTS);
	const depth = Math.max(...Object.values(CITIES).map((c) => c.length));
	for (let rank = 0; rank < depth; rank += 1) {
		for (const cc of sweep.TIER1) {
			const city = (CITIES[cc] || [])[rank];
			if (!city) continue;
			for (const sector of segments) if (rank < depthOf(sector)) out.push({ cc, city, sector });
		}
	}
	return out;
}

function request(slot) {
	const lang = sweep.langOf(slot.cc);
	const term = SEGMENTS[slot.sector][lang] || SEGMENTS[slot.sector].en;
	return {
		textQuery: term + ' ' + (IN[lang] || 'in') + ' ' + slot.city,
		languageCode: lang,
		regionCode: slot.cc.toUpperCase(),
		pageSize: 20,
	};
}

async function placesSearch(body, key) {
	if (!key) return null;
	// Retries 5xx with backoff (not 429: the quota), and pauses after repeated failures (#3838). Shares the Places
	// breaker with the Local check.
	let res;
	try {
		res = await resilience.resilientFetch(
			PLACES_API,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS },
				body: JSON.stringify(body),
			},
			{
				retries: 2,
				baseMs: 300,
				maxMs: 2000,
				maxRetryAfterMs: 3000,
				timeoutMs: 15000,
				noRetryStatuses: [429],
				breaker: resilience.breakers.places,
			}
		);
	} catch (error) {
		if (error instanceof resilience.BreakerOpenError) return { ok: false, error: 'paused after repeated failures' };
		throw error;
	}
	if (!res.ok) return { ok: false, error: 'status ' + res.status };
	const data = await res.json();
	return { ok: true, places: Array.isArray(data && data.places) ? data.places : [] };
}

// A place as an outreach row, or null: operating, with its own https site that is not a platform or blocked.
function prospectOf(place, slot) {
	if (!place || (place.businessStatus && place.businessStatus !== 'OPERATIONAL')) return null;
	const uri = String(place.websiteUri || '').trim();
	if (!uri) return null;
	const host = sweep.hostOf(uri.replace(/^http:/i, 'https:'));
	if (!host || PLATFORMS.test(host) || sweep.BLOCKED.test(host) || sweep.RESERVED.test(host)) return null;
	return { host, cc: slot.cc, sector: slot.sector, source: 'places', placeId: String(place.id || '').slice(0, 200) };
}

const bare = (host) => String(host || '').replace(/^www\./, '');

// One night: at least PER_DAY searches from state.pos on, and at least MIN_ADD new hosts (#5389). Never skips for
// backlog. `known` holds hosts already on the list. search(body) answers like placesSearch.
async function night({ state, known, waiting, day, search }) {
	const prev = Object.assign({ pos: 0, lap: 0, days: {} }, state || {});
	const list = slots();
	const seen = new Set([...known].map(bare));
	const rows = [];
	const added = {};
	let { pos, lap } = prev;
	let calls = 0;
	let errors = 0;
	let lastError = '';
	while (calls < MAX_CALLS) {
		if (pos >= list.length) {
			pos = 0;
			lap += 1;
		}
		const slot = list[pos];
		pos += 1;
		calls += 1;
		const found = await search(request(slot)).catch((error) => ({
			ok: false,
			error: String((error && error.message) || error).slice(0, 120),
		}));
		if (!found || !found.ok) {
			errors += 1;
			lastError = (found && found.error) || 'no answer';
			// API dead with nothing yet: keep trying a bit; otherwise stop after three fails.
			if (rows.length ? errors >= 3 : errors >= 10) break;
			continue;
		}
		for (const place of found.places) {
			const row = prospectOf(place, slot);
			if (!row || seen.has(bare(row.host))) continue;
			const atCap = (added[slot.sector] || 0) >= capOf(slot.sector);
			// Soften sector caps while under MIN_ADD so a night never ends with zero new hosts.
			if (atCap && rows.length >= MIN_ADD) continue;
			seen.add(bare(row.host));
			rows.push(row);
			added[slot.sector] = (added[slot.sector] || 0) + 1;
		}
		if (calls >= PER_DAY && rows.length >= MIN_ADD) break;
	}
	const days = Object.assign({}, prev.days, {
		[day]: { calls, errors, added: rows.length, waiting: Number(waiting) || 0 },
	});
	Object.keys(days)
		.sort()
		.slice(0, -KEEP_DAYS)
		.forEach((d) => {
			delete days[d];
		});
	const last = Object.assign(
		{ day, calls, errors, added: rows.length, waiting: Number(waiting) || 0 },
		lastError ? { error: lastError } : {},
		rows.length ? {} : { empty: true }
	);
	return { rows, state: { pos, lap, days, last }, calls, errors };
}

module.exports = {
	PER_DAY,
	BACKLOG,
	MIN_ADD,
	MAX_CALLS,
	SEGMENTS,
	LOCAL,
	CITIES,
	slots,
	depthOf,
	capOf,
	request,
	placesSearch,
	prospectOf,
	night,
};
