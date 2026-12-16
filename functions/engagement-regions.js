'use strict';
/*
 * Regional discovery packs for meta-scout (#3613 / #4542 / #5340): languages, extra queries, Mastodon hints and student seeds.
 * When settings.discoveryPack is "auto" (default), the active pack rotates by half-hour slot so one run is not
 * stuck on Western English. Discovery stays problem/workflow phrases; trending hashtags stay in engagement-trends
 * (#3814), not mixed into this pool.
 *
 * Each discovery budget is laned (#4542 / #5340): core English anchors, active regional/local phrasing,
 * then any-language wildcards — so rate limits are not burned on one network or one language.
 */
const eng = () => require('./engagement');

const PACK_IDS = ['global', 'western', 'apac', 'europe', 'cis', 'mena', 'latam'];

/** Slot order when discoveryPack is auto. */
const ROTATE_PACKS = ['global', 'apac', 'europe', 'western', 'latam', 'cis', 'mena'];

/** How a 20-query slot is split (core / regional / wildcard) (#5340). */
const LANES = { core: 6, regional: 9, wild: 5 };

const PACKS = {
	global: {
		name: 'Global',
		langs: ['en', 'es', 'pt', 'de', 'fr', 'it', 'nl', 'pl', 'ru', 'uk', 'ja', 'ko', 'zh', 'id', 'vi', 'tr', 'ar', 'hi'],
		queries: [
			{ q: 'staging link', lang: 'en', topic: 'Staging' },
			{ q: 'preview deploy', lang: 'en', topic: 'Staging' },
			{ q: 'broken link 404', lang: 'en', topic: 'Broken' },
			{ q: 'visual regression', lang: 'en', topic: 'Visual' },
			{ q: 'core web vitals', lang: 'en', topic: 'Performance' },
			{ q: 'llms.txt', lang: 'en', topic: 'GEO' },
			{ q: 'bug bash', lang: 'en', topic: 'Shipping' },
			{ q: 'cookie consent audit', lang: 'en', topic: 'Privacy' },
		],
		mastodon: '',
		studentLangs: ['en', 'es', 'pt', 'de', 'fr', 'it'],
	},
	western: {
		name: 'Western',
		langs: ['en', 'de', 'fr', 'it', 'nl', 'es', 'pt'],
		queries: [
			{ q: 'core web vitals', lang: 'en', topic: 'Performance' },
			{ q: 'wcag 2.2', lang: 'en', topic: 'Accessibility' },
			{ q: 'playwright e2e', lang: 'en', topic: 'Testing' },
			{ q: 'technical seo audit', lang: 'en', topic: 'SEO' },
			{ q: 'cookie consent gdpr', lang: 'en', topic: 'Privacy' },
			{ q: 'european accessibility act', lang: 'en', topic: 'Accessibility' },
			{ q: 'llms.txt', lang: 'en', topic: 'GEO' },
			{ q: 'vorschau deploy', lang: 'de', topic: 'Staging' },
			{ q: 'lien de staging', lang: 'fr', topic: 'Staging' },
			{ q: 'formulier kapot', lang: 'nl', topic: 'Broken' },
			{ q: 'accessibilità web', lang: 'it', topic: 'Accessibility' },
			{ q: 'formulario roto', lang: 'es', topic: 'Broken' },
		],
		mastodon: 'https://mastodon.social',
		studentLangs: ['en', 'de', 'fr', 'it', 'es', 'pt'],
	},
	apac: {
		name: 'APAC',
		langs: ['ja', 'ko', 'zh', 'id', 'vi', 'hi', 'en'],
		queries: [
			{ q: 'playwright', lang: 'en', topic: 'Testing' },
			{ q: 'ウェブアクセシビリティ', lang: 'ja', topic: 'Accessibility' },
			{ q: 'ステージング環境', lang: 'ja', topic: 'Staging' },
			{ q: '表示速度', lang: 'ja', topic: 'Performance' },
			{ q: '소프트웨어 테스트', lang: 'ko', topic: 'Testing' },
			{ q: '프리뷰 배포', lang: 'ko', topic: 'Staging' },
			{ q: '웹 접근성', lang: 'ko', topic: 'Accessibility' },
			{ q: '软件测试', lang: 'zh', topic: 'Testing' },
			{ q: '预览部署', lang: 'zh', topic: 'Staging' },
			{ q: '网页性能', lang: 'zh', topic: 'Performance' },
			{ q: 'pengujian otomatis', lang: 'id', topic: 'Testing' },
			{ q: 'link staging', lang: 'id', topic: 'Staging' },
			{ q: 'kiểm thử tự động', lang: 'vi', topic: 'Testing' },
			{ q: 'सॉफ्टवेयर टेस्टिंग', lang: 'hi', topic: 'Testing' },
			{ q: 'core web vitals', lang: 'en', topic: 'Performance' },
			{ q: 'seo ai overviews', lang: 'en', topic: 'GEO' },
		],
		mastodon: 'https://mstdn.jp',
		studentLangs: ['ja', 'ko', 'zh', 'id', 'vi', 'en'],
	},
	europe: {
		name: 'Europe',
		langs: ['de', 'fr', 'it', 'nl', 'pl', 'es', 'pt', 'en', 'ru', 'uk', 'sv'],
		queries: [
			{ q: 'digitale barrierefreiheit', lang: 'de', topic: 'Accessibility' },
			{ q: 'rgpd cookies', lang: 'fr', topic: 'Privacy' },
			{ q: 'suchmaschinenoptimierung', lang: 'de', topic: 'SEO' },
			{ q: 'web performance', lang: 'en', topic: 'Performance' },
			{ q: 'testautomatisierung', lang: 'de', topic: 'Testing' },
			{ q: 'toter link', lang: 'de', topic: 'Broken' },
			{ q: 'lien cassé', lang: 'fr', topic: 'Broken' },
			{ q: 'dostępność cyfrowa', lang: 'pl', topic: 'Accessibility' },
			{ q: 'förhandsgranska deploy', lang: 'sv', topic: 'Staging' },
			{ q: 'accessibilità web', lang: 'it', topic: 'Accessibility' },
			{ q: 'référencement naturel', lang: 'fr', topic: 'SEO' },
			{ q: 'european accessibility act', lang: 'en', topic: 'Accessibility' },
		],
		mastodon: 'https://mastodon.social',
		studentLangs: ['de', 'fr', 'it', 'pl', 'nl', 'es', 'en'],
	},
	cis: {
		name: 'CIS',
		langs: ['ru', 'uk', 'en'],
		queries: [
			{ q: 'автотесты', lang: 'ru', topic: 'Testing' },
			{ q: 'тестирование playwright', lang: 'ru', topic: 'Testing' },
			{ q: 'веб-доступность', lang: 'ru', topic: 'Accessibility' },
			{ q: 'поисковая оптимизация', lang: 'ru', topic: 'SEO' },
			{ q: 'скорость загрузки', lang: 'ru', topic: 'Performance' },
			{ q: 'ссылка на staging', lang: 'ru', topic: 'Staging' },
			{ q: 'битая ссылка', lang: 'ru', topic: 'Broken' },
			{ q: 'посилання на staging', lang: 'uk', topic: 'Staging' },
			{ q: 'автоматизація тестування', lang: 'uk', topic: 'Testing' },
			{ q: 'пошукова оптимізація', lang: 'uk', topic: 'SEO' },
		],
		mastodon: '',
		studentLangs: ['ru', 'uk', 'en'],
	},
	mena: {
		name: 'MENA',
		langs: ['ar', 'tr', 'en', 'fr'],
		queries: [
			{ q: 'اختبار البرمجيات', lang: 'ar', topic: 'Testing' },
			{ q: 'تحسين محركات البحث', lang: 'ar', topic: 'SEO' },
			{ q: 'إمكانية الوصول', lang: 'ar', topic: 'Accessibility' },
			{ q: 'رابط تجريبي', lang: 'ar', topic: 'Staging' },
			{ q: 'web erişilebilirlik', lang: 'tr', topic: 'Accessibility' },
			{ q: 'yazılım testi', lang: 'tr', topic: 'Testing' },
			{ q: 'teknik seo', lang: 'tr', topic: 'SEO' },
			{ q: 'staging linki', lang: 'tr', topic: 'Staging' },
			{ q: 'accessibility testing', lang: 'en', topic: 'Accessibility' },
			{ q: 'technical seo', lang: 'en', topic: 'SEO' },
			{ q: 'lien de staging', lang: 'fr', topic: 'Staging' },
			{ q: 'performance web', lang: 'fr', topic: 'Performance' },
		],
		mastodon: '',
		studentLangs: ['ar', 'tr', 'en', 'fr'],
	},
	latam: {
		name: 'LatAm',
		langs: ['es', 'pt', 'en'],
		queries: [
			{ q: 'automatización de pruebas', lang: 'es', topic: 'Testing' },
			{ q: 'accesibilidad web', lang: 'es', topic: 'Accessibility' },
			{ q: 'seo técnico', lang: 'es', topic: 'SEO' },
			{ q: 'enlace de staging', lang: 'es', topic: 'Staging' },
			{ q: 'enlace roto', lang: 'es', topic: 'Broken' },
			{ q: 'formularios rotos', lang: 'es', topic: 'Broken' },
			{ q: 'búsqueda con ia', lang: 'es', topic: 'GEO' },
			{ q: 'rendimiento web', lang: 'es', topic: 'Performance' },
			{ q: 'testes automatizados', lang: 'pt', topic: 'Testing' },
			{ q: 'acessibilidade digital', lang: 'pt', topic: 'Accessibility' },
			{ q: 'link de staging', lang: 'pt', topic: 'Staging' },
			{ q: 'link quebrado', lang: 'pt', topic: 'Broken' },
			{ q: 'lgpd cookies', lang: 'pt', topic: 'Privacy' },
			{ q: 'rgpd', lang: 'es', topic: 'Privacy' },
			{ q: 'core web vitals', lang: 'en', topic: 'Performance' },
		],
		mastodon: '',
		studentLangs: ['es', 'pt', 'en'],
	},
};

function normPack(id) {
	const k = String(id || 'auto').toLowerCase();
	return PACK_IDS.includes(k) ? k : 'auto';
}

/** Active pack for this slot; settings.discoveryPack overrides rotation when not "auto". */
function packForRun(now, settings) {
	const want = normPack(settings && settings.discoveryPack);
	const slot = Math.floor((now || Date.now()) / eng().DISCOVERY_SLOT);
	const primary = want === 'auto' ? ROTATE_PACKS[slot % ROTATE_PACKS.length] : want;
	return { primary, slot, rotate: want === 'auto', pack: PACKS[primary] || PACKS.global, want };
}

function asQuery(q) {
	if (q && typeof q === 'object')
		return {
			q: String(q.q || ''),
			lang: String(q.lang || 'en'),
			topic: String(q.topic || 'Regional'),
			pack: true,
		};
	return { q: String(q || ''), lang: 'en', topic: 'Regional', pack: true };
}

function poolForPack(pack) {
	const langs = new Set((pack && pack.langs) || PACKS.global.langs);
	const fromIntl = eng().DISCOVERY.filter((d) => langs.has(d.lang));
	const extra = ((pack && pack.queries) || []).map(asQuery).filter((x) => x.q);
	return fromIntl.length ? fromIntl.concat(extra) : eng().DISCOVERY.concat(extra);
}

const CORE_TOPICS = new Set([
	'Testing',
	'Accessibility',
	'SEO',
	'Performance',
	'Staging',
	'Broken',
	'GEO',
	'Visual',
	'Shipping',
]);

/** Pick n items from list, starting at offset, skipping duplicates by q+lang. */
function take(list, n, offset, seen) {
	const out = [];
	if (!list.length || n <= 0) return out;
	for (let i = 0; out.length < n && i < list.length * 2; i += 1) {
		const item = list[(offset + i) % list.length];
		const key = item.lang + '|' + item.q;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(item);
	}
	return out;
}

/**
 * Topic searches for Mac / Mastodon this run, filtered by regional pack (#3613) and laned (#4542 / #5340).
 * Default budget stays DISCOVERY_BUDGET (20): core English anchors, regional/local phrases, then wildcards.
 */
function discoveryForRun(now, budget, settings) {
	const run = packForRun(now, settings);
	const pool = poolForPack(run.pack);
	const b = budget == null ? eng().DISCOVERY_BUDGET : Math.max(0, Math.min(Number(budget) || 0, pool.length));
	if (!b) return [];
	const slot = run.slot;
	const seen = new Set();
	const corePool = pool.filter((d) => d.lang === 'en' && CORE_TOPICS.has(d.topic));
	const regionalPool = pool.filter((d) => d.pack || (d.lang !== 'en' && (run.pack.langs || []).includes(d.lang)));
	const wildPool = pool.filter((d) => d.lang !== 'en' || !CORE_TOPICS.has(d.topic));

	const coreN = Math.min(LANES.core, b);
	const regN = Math.min(LANES.regional, Math.max(0, b - coreN));
	const wildN = Math.max(0, b - coreN - regN);

	const picked = []
		.concat(take(corePool.length ? corePool : pool, coreN, slot * 3, seen))
		.concat(take(regionalPool.length ? regionalPool : pool, regN, slot * 5 + 1, seen))
		.concat(take(wildPool.length ? wildPool : pool, wildN, slot * 7 + 2, seen));

	// Fill if lanes undershot (tiny packs).
	if (picked.length < b) picked.push(...take(pool, b - picked.length, slot * b, seen));

	return picked.slice(0, b).map((t) => Object.assign({}, t, { pack: run.primary }));
}

/** Student search rows for this pack's languages (student-communities.json seeds). */
function studentLangsForRun(now, settings) {
	const run = packForRun(now, settings);
	return (run.pack.studentLangs || ['en']).slice();
}

module.exports = {
	PACK_IDS,
	ROTATE_PACKS,
	PACKS,
	LANES,
	normPack,
	packForRun,
	poolForPack,
	discoveryForRun,
	studentLangsForRun,
};
