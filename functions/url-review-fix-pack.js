'use strict';

/* Ephemeral Local Fix Pack (#5188): LocalBusiness JSON-LD, llms.txt stub, and a Maps-tagged website URL
   built only from site-side facts (and local finding keys). Never uses or stores Google Places text. */

const local = require('./url-review-local');

const DEFAULT_UTM = { source: 'google', medium: 'organic', campaign: 'maps' };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PLACE = {
	name: '[Your business name]',
	phone: '[Phone number]',
	street: '[Street address]',
	locality: '[City]',
	region: '[Region or state]',
	postal: '[Postal code]',
	country: '[Country code]',
};

const cut = (value, max) =>
	String(value == null ? '' : value)
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);

const bare = (host) =>
	String(host || '')
		.toLowerCase()
		.replace(/^www\./, '');

function findingKeys(findings) {
	return (findings || [])
		.map((row) => (row && typeof row === 'object' ? row.key : row))
		.filter((key) => typeof key === 'string' && key.indexOf('local-') === 0);
}

function utmWebsiteUrl(host, utm) {
	const base = bare(host);
	if (!base) return '';
	const merged = Object.assign({}, DEFAULT_UTM, utm || {});
	const url = new URL('https://' + base + '/');
	url.searchParams.set('utm_source', merged.source || DEFAULT_UTM.source);
	url.searchParams.set('utm_medium', merged.medium || DEFAULT_UTM.medium);
	url.searchParams.set('utm_campaign', merged.campaign || DEFAULT_UTM.campaign);
	return url.toString();
}

function postalAddress(address) {
	if (!address || typeof address !== 'object') {
		return {
			'@type': 'PostalAddress',
			streetAddress: PLACE.street,
			addressLocality: PLACE.locality,
			addressCountry: PLACE.country,
		};
	}
	if (address.text) {
		return { '@type': 'PostalAddress', streetAddress: cut(address.text, 200) || PLACE.street };
	}
	const out = { '@type': 'PostalAddress' };
	out.streetAddress = cut(address.street, 160) || PLACE.street;
	out.addressLocality = cut(address.locality, 80) || PLACE.locality;
	if (address.region) out.addressRegion = cut(address.region, 80);
	if (address.postal) out.postalCode = cut(address.postal, 20);
	out.addressCountry = cut(address.country, 60) || PLACE.country;
	return out;
}

function hoursSpecification(week) {
	if (!week || !Array.isArray(week)) return null;
	const rows = [];
	for (let day = 0; day < 7; day += 1) {
		(week[day] || []).forEach((span) => {
			const match = String(span).match(/^(\d{2})(\d{2})-(\d{2})(\d{2})$/);
			if (!match) return;
			rows.push({
				'@type': 'OpeningHoursSpecification',
				dayOfWeek: DAY_NAMES[day],
				opens: match[1] + ':' + match[2],
				closes: match[3] + ':' + match[4],
			});
		});
	}
	return rows.length ? rows : null;
}

function draftLlmsTxt({ name, description, origin, homeUrl }) {
	const title = cut(name || PLACE.name, 120);
	const summary = cut(
		description ||
			'Describe in one or two sentences what this local business offers, who it serves, and where it operates.',
		240
	);
	const lines = [
		'# ' + title,
		'',
		'> ' + summary,
		'',
		'## Pages',
		'',
		'- [Home](' + (homeUrl || origin + '/') + ')',
		'',
		'## Contact',
		'',
		'- [Website](' + (homeUrl || origin + '/') + ')',
		'',
	];
	return lines.join('\n') + '\n';
}

const NOTE_COPY = {
	en: {
		'local-nap': 'Align the name, phone and address with your Google Business Profile and your site footer.',
		'local-hours': 'Match opening hours in JSON-LD with what you publish on the site and on Maps.',
		'local-utm': 'Use the tagged website URL as the Site website link in Google Business Profile.',
		'local-website': 'Point the profile website link to this hostname over HTTPS.',
		'local-profile': 'Claim or create the Business Profile, then paste the JSON-LD after the facts match.',
		'local-status': 'If the business is open, mark it operational everywhere.',
		placeholder: 'Replace every bracketed placeholder with your real business facts before publishing.',
		ephemeral: 'Generated from this review only — nothing from Google Places is stored.',
	},
	es: {
		'local-nap': 'Unifica nombre, teléfono y dirección entre el Perfil de Empresa, el sitio y el JSON-LD.',
		'local-hours': 'Haz coincidir el horario del JSON-LD con el sitio y con Maps.',
		'local-utm': 'Usa la URL con UTM como enlace web del perfil en Google.',
		'local-website': 'El perfil debe enlazar a este host por HTTPS.',
		'local-profile': 'Reclama o crea el perfil y publica el JSON-LD cuando los datos coincidan.',
		'local-status': 'Si el negocio está abierto, márcalo operativo en todas partes.',
		placeholder: 'Sustituye los marcadores entre corchetes por datos reales antes de publicar.',
		ephemeral: 'Generado solo para esta revisión; no se guarda texto de Google Places.',
	},
	pt: {
		'local-nap': 'Alinhe nome, telefone e endereço entre o Perfil da Empresa, o site e o JSON-LD.',
		'local-hours': 'Igualize o horário do JSON-LD ao site e ao Maps.',
		'local-utm': 'Use a URL com UTM como link do site no perfil do Google.',
		'local-website': 'O perfil deve apontar para este host em HTTPS.',
		'local-profile': 'Reivindique ou crie o perfil e publique o JSON-LD quando os dados baterem.',
		'local-status': 'Se o negócio está aberto, marque-o operacional em todo lugar.',
		placeholder: 'Troque os marcadores entre colchetes por dados reais antes de publicar.',
		ephemeral: 'Gerado só nesta revisão; texto do Google Places não é armazenado.',
	},
	de: {
		'local-nap': 'Name, Telefon und Adresse zwischen Unternehmensprofil, Website und JSON-LD angleichen.',
		'local-hours': 'Öffnungszeiten im JSON-LD mit Website und Maps abgleichen.',
		'local-utm': 'Die UTM-URL als Website-Link im Google-Unternehmensprofil verwenden.',
		'local-website': 'Das Profil sollte auf diesen Host per HTTPS verweisen.',
		'local-profile': 'Profil beanspruchen oder anlegen, dann JSON-LD veröffentlichen wenn die Fakten stimmen.',
		'local-status': 'Ist das Unternehmen geöffnet, überall als operativ markieren.',
		placeholder: 'Platzhalter in eckigen Klammern vor dem Veröffentlichen ersetzen.',
		ephemeral: 'Nur für diese Prüfung erzeugt — kein Text von Google Places wird gespeichert.',
	},
	fr: {
		'local-nap': 'Alignez nom, téléphone et adresse entre le Profil d’entreprise, le site et le JSON-LD.',
		'local-hours': 'Faites correspondre les horaires du JSON-LD au site et à Maps.',
		'local-utm': 'Utilisez l’URL balisée UTM comme lien site du profil Google.',
		'local-website': 'Le profil doit pointer vers cet hôte en HTTPS.',
		'local-profile': 'Revendiquez ou créez le profil, puis publiez le JSON-LD quand les faits concordent.',
		'local-status': 'Si l’établissement est ouvert, marquez-le opérationnel partout.',
		placeholder: 'Remplacez les marqueurs entre crochets par vos données réelles avant publication.',
		ephemeral: 'Généré pour cette analyse seulement — aucun texte Google Places n’est stocké.',
	},
	it: {
		'local-nap': 'Allinea nome, telefono e indirizzo tra Profilo dell’azienda, sito e JSON-LD.',
		'local-hours': 'Fa coincidere gli orari nel JSON-LD con sito e Maps.',
		'local-utm': 'Usa l’URL con UTM come link sito nel profilo Google.',
		'local-website': 'Il profilo deve puntare a questo host in HTTPS.',
		'local-profile': 'Richiedi o crea il profilo, poi pubblica il JSON-LD quando i dati coincidono.',
		'local-status': 'Se l’attività è aperta, segnala operativa ovunque.',
		placeholder: 'Sostituisci i segnaposto tra parentesi quadre prima di pubblicare.',
		ephemeral: 'Generato solo per questa revisione — nessun testo da Google Places viene memorizzato.',
	},
};

function packNotes(keys, lang) {
	const code = NOTE_COPY[lang] ? lang : 'en';
	const book = NOTE_COPY[code];
	const notes = [book.ephemeral, book.placeholder];
	keys.forEach((key) => {
		if (book[key]) notes.push(book[key]);
	});
	return notes;
}

function normalizeType(type) {
	const name = String(type || 'LocalBusiness').replace(/^https?:\/\/schema\.org\//, '');
	return local.isLocalType(name) ? name : 'LocalBusiness';
}

function buildJsonLd({ host, facts, utm }) {
	const f = facts || {};
	const url = utmWebsiteUrl(host, utm);
	const phone = cut(f.phone, 40) || (f.phones && f.phones[0] ? cut(f.phones[0], 40) : '') || PLACE.phone;
	const ld = {
		'@context': 'https://schema.org',
		'@type': normalizeType(f.type),
		'@id': url + '#localbusiness',
		name: cut(f.name, 120) || PLACE.name,
		url,
		telephone: phone,
		address: postalAddress(f.address),
	};
	const hours = hoursSpecification(f.hours);
	if (hours) ld.openingHoursSpecification = hours;
	if (f.description) ld.description = cut(f.description, 300);
	return ld;
}

function factsFromInspect(inspect) {
	const sig = local.signals(inspect || {});
	if (!sig) return null;
	const item = ((inspect.schema && inspect.schema.items) || []).find((one) => one && one.local);
	const type = item && item.types && item.types[0];
	return {
		name: sig.name,
		phones: sig.phones,
		phone: sig.phones[0] || '',
		address: sig.address,
		hours: sig.hours,
		type: type ? normalizeType(type) : 'LocalBusiness',
		description: cut(inspect.description || (inspect.social && inspect.social.ogDescription) || '', 300),
		lang: sig.lang || '',
	};
}

function factsFromReport(report) {
	const pages = (report && report.pages) || [];
	const home = pages.find((page) => page && (page.path === '/' || page.depth === 0)) || pages[0];
	if (!home || !home.inspect) return null;
	return factsFromInspect(home.inspect);
}

function buildFixPack({ host, facts, findings, lang, utm }) {
	const keys = findingKeys(findings);
	const safeHost = bare(host);
	if (!safeHost) return { jsonLd: null, llmsTxt: '', utmWebsiteUrl: '', notes: [] };
	const siteFacts = facts || {};
	const utmWebsite = utmWebsiteUrl(safeHost, utm);
	const origin = 'https://' + safeHost;
	const jsonLd = buildJsonLd({ host: safeHost, facts: siteFacts, utm });
	const llmsTxt = draftLlmsTxt({
		name: siteFacts.name,
		description: siteFacts.description,
		origin,
		homeUrl: utmWebsite,
	});
	return {
		jsonLd,
		llmsTxt,
		utmWebsiteUrl: utmWebsite,
		notes: packNotes(keys, lang),
	};
}

module.exports = {
	DEFAULT_UTM,
	PLACE,
	buildFixPack,
	buildJsonLd,
	draftLlmsTxt,
	factsFromInspect,
	factsFromReport,
	findingKeys,
	packNotes,
	utmWebsiteUrl,
};