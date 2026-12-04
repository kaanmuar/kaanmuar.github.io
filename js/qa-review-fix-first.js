/**
 * Fix-first action queue (#4696): the top of the report lists the few open findings to fix first, in plain words.
 * The order is the server's (functions/url-review-insights.js ranks open findings by severity, reach and effort and
 * writes item.rank); a report saved without ranks is sorted here by the same priority. Copy exists in all six languages.
 */
(function (root) {
	'use strict';

	const MAX = 5;
	const OPEN = ['fail', 'risk'];
	const SEVERITY = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };

	const T = {
		en: {
			lede: 'The {n} things to fix first, in order. Start at the top.',
			more: '{n} more are in the full list below.',
			why: 'Why it matters',
			effort: {
				minutes: 'Quick fix, a few minutes',
				hours: 'A few hours of work',
				days: 'A few days of work',
				none: 'Effort not estimated',
			},
			impact: {
				SEO: 'Fewer people can find this site on Google.',
				GEO: 'AI assistants may skip this site or get it wrong.',
				Analytics: 'Your visitor numbers may be wrong, or you may break cookie rules.',
				Security: 'Visitor data or trust in your site is at risk.',
				Accessibility: 'Some visitors cannot use this part of the site, and it can bring legal risk.',
				Performance: 'Pages load slowly, so visitors leave before they buy.',
				other: 'It can cost you visitors or trust.',
			},
		},
		es: {
			lede: 'Las {n} cosas que arreglar primero, en orden. Empieza por la de arriba.',
			more: 'Hay {n} más en la lista completa de abajo.',
			why: 'Por qué importa',
			effort: {
				minutes: 'Arreglo rápido, unos minutos',
				hours: 'Unas horas de trabajo',
				days: 'Unos días de trabajo',
				none: 'Esfuerzo sin estimar',
			},
			impact: {
				SEO: 'Menos personas encuentran este sitio en Google.',
				GEO: 'Los asistentes de IA pueden ignorar este sitio o entenderlo mal.',
				Analytics: 'Tus cifras de visitas pueden ser erróneas, o puedes incumplir las normas de cookies.',
				Security: 'Los datos de los visitantes o la confianza en tu sitio están en riesgo.',
				Accessibility: 'Algunos visitantes no pueden usar esta parte del sitio, y puede traer riesgo legal.',
				Performance: 'Las páginas cargan lento y los visitantes se van antes de comprar.',
				other: 'Puede costarte visitas o confianza.',
			},
		},
		pt: {
			lede: 'As {n} coisas para corrigir primeiro, em ordem. Comece pela de cima.',
			more: 'Há mais {n} na lista completa abaixo.',
			why: 'Por que importa',
			effort: {
				minutes: 'Correção rápida, alguns minutos',
				hours: 'Algumas horas de trabalho',
				days: 'Alguns dias de trabalho',
				none: 'Esforço não estimado',
			},
			impact: {
				SEO: 'Menos pessoas encontram este site no Google.',
				GEO: 'Assistentes de IA podem ignorar este site ou entendê-lo errado.',
				Analytics: 'Seus números de visitantes podem estar errados, ou você pode descumprir as regras de cookies.',
				Security: 'Os dados dos visitantes ou a confiança no seu site estão em risco.',
				Accessibility: 'Alguns visitantes não conseguem usar esta parte do site, e isso pode trazer risco legal.',
				Performance: 'As páginas carregam devagar, e os visitantes saem antes de comprar.',
				other: 'Pode custar visitantes ou confiança.',
			},
		},
		de: {
			lede: 'Die {n} Dinge, die Sie zuerst beheben sollten, der Reihe nach. Fangen Sie oben an.',
			more: '{n} weitere stehen in der vollständigen Liste unten.',
			why: 'Warum das wichtig ist',
			effort: {
				minutes: 'Schnell erledigt, wenige Minuten',
				hours: 'Einige Stunden Arbeit',
				days: 'Einige Tage Arbeit',
				none: 'Aufwand nicht geschätzt',
			},
			impact: {
				SEO: 'Weniger Menschen finden diese Website bei Google.',
				GEO: 'KI-Assistenten übergehen diese Website oder verstehen sie falsch.',
				Analytics: 'Ihre Besucherzahlen können falsch sein, oder Sie verstoßen gegen Cookie-Regeln.',
				Security: 'Besucherdaten oder das Vertrauen in Ihre Website sind gefährdet.',
				Accessibility:
					'Manche Besucher können diesen Teil der Website nicht nutzen, und es kann rechtliche Risiken bringen.',
				Performance: 'Seiten laden langsam, und Besucher gehen, bevor sie kaufen.',
				other: 'Es kann Besucher oder Vertrauen kosten.',
			},
		},
		fr: {
			lede: 'Les {n} choses à corriger d’abord, dans l’ordre. Commencez par celle du haut.',
			more: '{n} autres figurent dans la liste complète ci-dessous.',
			why: 'Pourquoi c’est important',
			effort: {
				minutes: 'Correction rapide, quelques minutes',
				hours: 'Quelques heures de travail',
				days: 'Quelques jours de travail',
				none: 'Effort non estimé',
			},
			impact: {
				SEO: 'Moins de gens trouvent ce site sur Google.',
				GEO: 'Les assistants IA peuvent ignorer ce site ou le comprendre de travers.',
				Analytics: 'Vos chiffres de visites peuvent être faux, ou vous pouvez enfreindre les règles sur les cookies.',
				Security: 'Les données des visiteurs ou la confiance dans votre site sont en danger.',
				Accessibility:
					'Certains visiteurs ne peuvent pas utiliser cette partie du site, ce qui peut créer un risque juridique.',
				Performance: 'Les pages se chargent lentement, et les visiteurs partent avant d’acheter.',
				other: 'Cela peut vous coûter des visiteurs ou de la confiance.',
			},
		},
		it: {
			lede: 'Le {n} cose da sistemare per prime, in ordine. Parti da quella in alto.',
			more: 'Altre {n} sono nell’elenco completo qui sotto.',
			why: 'Perché conta',
			effort: {
				minutes: 'Correzione rapida, pochi minuti',
				hours: 'Qualche ora di lavoro',
				days: 'Qualche giorno di lavoro',
				none: 'Impegno non stimato',
			},
			impact: {
				SEO: 'Meno persone trovano questo sito su Google.',
				GEO: 'Gli assistenti IA possono ignorare questo sito o capirlo male.',
				Analytics: 'I tuoi numeri di visitatori possono essere sbagliati, o puoi violare le regole sui cookie.',
				Security: 'I dati dei visitatori o la fiducia nel tuo sito sono a rischio.',
				Accessibility: 'Alcuni visitatori non possono usare questa parte del sito, e può portare un rischio legale.',
				Performance: 'Le pagine si caricano lente e i visitatori se ne vanno prima di comprare.',
				other: 'Può costarti visitatori o fiducia.',
			},
		},
	};

	function book(lang) {
		return T[lang] || T.en;
	}

	function fill(text, vars) {
		return String(text).replace(/\{(\w+)\}/g, (all, key) => (vars && vars[key] != null ? String(vars[key]) : all));
	}

	function isOpen(item) {
		return !!item && OPEN.indexOf(item.verdict) !== -1;
	}

	function rankOf(item) {
		return Number.isFinite(item.rank) && item.rank > 0 ? item.rank : null;
	}

	// The open findings in fix-first order, at most `max` (default 5). The server's rank wins; findings without one
	// (a report saved before ranks) follow by priority, then severity, then the order they came in.
	function queue(findings, max) {
		const limit = Math.max(1, Math.min(MAX, Number.isFinite(max) ? Math.floor(max) : MAX));
		return (Array.isArray(findings) ? findings : [])
			.filter(isOpen)
			.map((item, index) => ({ item, index }))
			.sort((a, b) => {
				const ra = rankOf(a.item);
				const rb = rankOf(b.item);
				if (ra !== null && rb !== null && ra !== rb) return ra - rb;
				if ((ra === null) !== (rb === null)) return ra === null ? 1 : -1;
				const pa = Number(a.item.priority) || 0;
				const pb = Number(b.item.priority) || 0;
				if (pa !== pb) return pb - pa;
				const sa = SEVERITY[a.item.severity] || 0;
				const sb = SEVERITY[b.item.severity] || 0;
				return sb - sa || a.index - b.index;
			})
			.slice(0, limit)
			.map((row) => row.item);
	}

	function openCount(findings) {
		return (Array.isArray(findings) ? findings : []).filter(isOpen).length;
	}

	function impact(item, lang) {
		const words = book(lang).impact;
		return words[item && item.area] || words.other;
	}

	function effort(item, lang) {
		const words = book(lang).effort;
		return words[item && item.effort] || words.none;
	}

	const api = { T, MAX, queue, openCount, impact, effort, fill, book };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewFixFirst = api;
})(typeof window !== 'undefined' ? window : globalThis);
