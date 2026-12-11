/* One global seed idea (#4683): plant this before any SKU hard-sell.
   Short form fits clip end cards; long form fits hub lead / soft-preview chrome. */

const SLOGAN = {
	en: {
		short: 'Looks fine to you. The public URL may not.',
		long: 'Your site looks fine to you — the public URL often says something else.',
		endNote: 'Drop any URL for a soft preview — no account needed.',
		invite:
			'Your site looks fine to you — the public URL often says something else. Drop a URL for a soft preview — no account needed.',
	},
	es: {
		short: 'A ti te parece bien. La URL pública, quizá no.',
		long: 'Tu sitio te parece bien — la URL pública suele decir otra cosa.',
		endNote: 'Pega cualquier URL para una vista previa suave — sin cuenta.',
		invite:
			'Tu sitio te parece bien — la URL pública suele decir otra cosa. Pega una URL para una vista previa suave — sin cuenta.',
	},
	pt: {
		short: 'Para você parece bem. A URL pública, talvez não.',
		long: 'Seu site parece bem para você — a URL pública costuma dizer outra coisa.',
		endNote: 'Cole qualquer URL para uma prévia suave — sem conta.',
		invite:
			'Seu site parece bem para você — a URL pública costuma dizer outra coisa. Cole uma URL para uma prévia suave — sem conta.',
	},
	de: {
		short: 'Sieht für Sie gut aus. Die öffentliche URL oft nicht.',
		long: 'Ihre Website sieht für Sie gut aus — die öffentliche URL sagt oft etwas anderes.',
		endNote: 'Beliebige URL für eine Soft-Vorschau — kein Konto nötig.',
		invite:
			'Ihre Website sieht für Sie gut aus — die öffentliche URL sagt oft etwas anderes. Beliebige URL für eine Soft-Vorschau — kein Konto nötig.',
	},
	fr: {
		short: 'Ça a l’air bien pour vous. L’URL publique, pas toujours.',
		long: 'Votre site vous paraît correct — l’URL publique dit souvent autre chose.',
		endNote: 'Déposez une URL pour un aperçu soft — sans compte.',
		invite:
			'Votre site vous paraît correct — l’URL publique dit souvent autre chose. Déposez une URL pour un aperçu soft — sans compte.',
	},
	it: {
		short: 'Ti sembra a posto. L’URL pubblica spesso no.',
		long: 'Il tuo sito ti sembra a posto — l’URL pubblica dice spesso altro.',
		endNote: 'Incolla qualsiasi URL per un’anteprima soft — senza account.',
		invite:
			'Il tuo sito ti sembra a posto — l’URL pubblica dice spesso altro. Incolla una URL per un’anteprima soft — senza account.',
	},
};

function uiEnd() {
	return Object.fromEntries(
		Object.entries(SLOGAN).map(([lang, copy]) => [lang, { end: copy.short, endNote: copy.endNote }])
	);
}

module.exports = { SLOGAN, uiEnd };
