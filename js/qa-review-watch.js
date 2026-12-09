/**
 * The "Keep it clean" subsection of the Cases card (#3391): retests for the newer security, mail and accessibility checks,
 * regression pins for a paid fix, and the scripts for each tool (dig, curl, checkdmarc, OWASP ZAP, Nuclei, axe, Pa11y,
 * Playwright and a GitHub Actions workflow). The facts come from report.watch (functions/url-review-watch.js).
 * Every value a script embeds is checked against a strict pattern first, because it was read from a public site.
 */
(function (root) {
	'use strict';

	const TOOL_GROUPS = [
		['security', ['OWASP ZAP', 'Nuclei', 'checkdmarc', 'dig', 'curl']],
		['a11y', ['axe', 'Pa11y']],
		['schedule', ['GitHub Actions']],
	];
	const LOGOS = {
		'OWASP ZAP': 'zap.png',
		Nuclei: 'nuclei.png',
		checkdmarc: 'checkdmarc.svg',
		dig: 'dig.svg',
		curl: 'curl.svg',
		axe: 'axe.svg',
		Pa11y: 'pa11y.png',
		'GitHub Actions': 'github-actions.svg',
		Playwright: 'playwright.svg',
	};
	const LOGO_VERSION = '20261110';
	const FACE_V = '20261119';
	// Watch case kind → line-light face id (js/qa-review.js LINE_KIND values; #4971, #4985, #4993).
	const WATCH_LINE_FACE = {
		lists: 'phishing',
		linked: 'linked',
		hacked: 'hack',
		lookalike: 'lookalike',
		exposed: 'exposed',
		mail: 'mail',
		blocklist: 'spam',
		headers: 'sec',
		tls: 'tls',
		a11y: 'a11y',
		targeted: 'targeted',
		seo: 'seo',
		geo: 'geo',
		perf: 'perf',
		forms: 'forms',
		privacy: 'privacy',
		media: 'media',
	};
	const KINDS = [
		'lists',
		'linked',
		'hacked',
		'lookalike',
		'exposed',
		'mail',
		'blocklist',
		'headers',
		'tls',
		'a11y',
		'targeted',
		'seo',
		'geo',
		'perf',
		'forms',
		'privacy',
		'media',
	];
	const WARN_DAYS = 21;
	const BOT_UA =
		'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.116 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
	const WEB_UA =
		'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
	// ZAP baseline passive rules that report what each flagged finding names.
	const ZAP_RULES = {
		'sec-csp': [['10038', 'Content Security Policy (CSP) Header Not Set']],
		'sec-frame': [['10020', 'Missing Anti-clickjacking Header']],
		'sec-nosniff': [['10021', 'X-Content-Type-Options Header Missing']],
		'sec-hsts': [['10035', 'Strict-Transport-Security Header Not Set']],
		'sec-cookies': [
			['10010', 'Cookie No HttpOnly Flag'],
			['10011', 'Cookie Without Secure Flag'],
			['10054', 'Cookie without SameSite Attribute'],
		],
		'sec-mixed': [['10040', 'Secure Pages Include Mixed Content']],
		'sec-mixed-live': [['10040', 'Secure Pages Include Mixed Content']],
		'sec-permissions': [['10063', 'Permissions Policy Header Not Set']],
		'sec-version': [['10036', 'Server Leaks Version Information via Server HTTP Response Header Field']],
		'sec-coop': [['90004', 'Insufficient Site Isolation Against Spectre Vulnerability']],
		'sec-isolation': [['90004', 'Insufficient Site Isolation Against Spectre Vulnerability']],
	};

	const COPY = {
		en: {
			and: 'and',
			title: 'Keep it clean: retests for security, mail and accessibility',
			intro:
				'Written only because this review found the problem. Each case passes once the problem is gone and fails the build if it comes back. None of them was run against the site.',
			groups: { security: 'Security and mail', a11y: 'Accessibility', schedule: 'Schedule' },
			kind: {
				lists: 'Phishing and malware lists',
				linked: 'Linked hosts',
				hacked: 'Hacked-site signs',
				lookalike: 'Lookalike domains',
				exposed: 'Exposed files',
				mail: 'Mail authentication',
				blocklist: 'Spam blocklists',
				headers: 'Security baseline',
				tls: 'Certificate and uptime',
				a11y: 'Accessibility',
				targeted: 'Attack and exploit sources',
				seo: 'Search basics',
				geo: 'AI answers',
				perf: 'Page speed',
				forms: 'Forms and layout',
				privacy: 'Outside hosts',
				media: 'Media and images',
				regression: 'Fix regression',
			},
			verdict: { fail: 'fails', risk: 'at risk', person: 'needs a person', pass: 'passes', gone: 'no longer flagged' },
			owners: 'Owners only',
			filterAll: 'All lanes',
			filterLanesAria: 'Filter watch cases by lane',
			rankChip: 'Action rank #{n}',
			lists: [
				'Off {lists} after the cleanup',
				'This review found {host} on a phishing or malware list. Clean the site, then ask each list for a review at its link. The case fails while any list still names the site.',
			],
			listsAny: 'Off every phishing and malware list after the cleanup',
			review: 'Ask {name} for a review',
			scan: 'What {name} shows now',
			linked: [
				'Every third-party host on {host} stays clean',
				"Google's Safe Browsing list flagged {n} {n:host|hosts} linked from the pages{hosts}. The case collects every script, iframe, form and link host on the same pages, checks them again and fails the build if a flagged host returns.",
			],
			hacked: [
				'No hacked-site signs on {domain}',
				'This review saw signs of a hacked site. The case checks that a site: search shows no spam pages, that Googlebot and a visitor get the same title and scripts, and that no hidden link points to spam{terms}.',
			],
			terms: ' (terms: {list})',
			lookalike: [
				'Watch {n} lookalike {n:domain|domains} of {domain}',
				'These registered names imitate {domain}. The case records what each one serves today and alerts when one starts serving a website or mail.',
			],
			serves: { web: 'website', mx: 'mail', nothing: 'nothing yet' },
			exposed: [
				'Private files on {host} stay closed',
				'This review read {n} {n:file|files} that should never be public. The case requests each path and passes only on 401, 403, 404 or 410.',
			],
			mail: [
				'SPF, DKIM and DMARC for {domain} parse and meet policy',
				'The case expects one SPF record within 10 DNS lookups that ends in -all or ~all, one DMARC record with p=quarantine or p=reject and a report address, and a DKIM key at each selector the review found keys at, or each one you name in DKIM_SELECTORS.',
			],
			blocklist: [
				'{domain} and its servers stay off the spam blocklists',
				'The case asks {lists} about {targets} and fails on any listing. Barracuda answers only registered resolvers, so a silent answer from it is not a pass.',
			],
			listedOn: 'Listed now: {list}',
			headers: [
				'Passive security baseline for {host}',
				"OWASP ZAP's baseline scan and Nuclei's exposure and misconfiguration templates recheck the headers and cookies this review flagged. Both run only with the owner's written permission.",
			],
			tls: [
				'The certificate on {host} renews in time and the site answers',
				'The case fails when fewer than 21 days are left on the certificate{date}, when the chain is incomplete, or when the start page stops answering.',
			],
			date: ' (it expires on {date})',
			a11y: [
				'Accessibility retest with axe and Pa11y on {n} {n:page|pages}',
				'axe-core, through @axe-core/playwright, and Pa11y rerun WCAG 2.1 AA on the pages where this review found problems{rules}. Any violation fails the build.',
			],
			rules: ' (axe rules: {list})',
			targeted: [
				'Attack and exploit signals on {host} stay cleared',
				'This review matched public attack and exploit sources{sources}. The scripts re-read those feeds and recheck the libraries, hosting addresses and certificate the review flagged. Any return fails the build.',
			],
			targetedSources: ' (sources read at review: {list})',
			targetedSourcesNote: 'Sources read at review: {list}',
			seo: [
				'Search basics on {host} stay in place',
				'This review found search problems such as a missing title or description, a noindex tag or a broken sitemap. playwright/qa-lab-seo.spec.js rechecks the keys the review named in a browser and fails the build if one regresses.',
			],
			geo: [
				'AI crawlers keep seeing {host}',
				'This review found problems that hide the site from AI answers, such as blocked AI crawlers, a missing llms.txt or content that only appears after JavaScript. The case rechecks them and will fail the build if one returns. Its script is not in the download yet.',
			],
			perf: [
				'Page speed on {host} stays within its budget',
				'This review found slow-page signs: Core Web Vitals, the order of the head or the carbon rating. playwright/qa-lab-perf.spec.js rechecks the keys the review named in a browser and fails the build if one regresses.',
			],
			forms: [
				'Forms and layout on {host} stay usable',
				'This review found form problems on the start page, such as fields without labels, forms with no submit path, wrong input types or fixed widths that overflow a phone. The case rechecks the keys the review named in a browser and will fail the build if one returns. Its script is not in the download yet.',
			],
			privacy: [
				'Outside hosts on {host} stay listed and held',
				'This review counted outside hosts that loaded on the first visit or set cookies before a choice. The case rechecks those hosts in a browser and will fail the build if the set grows or pre-choice cookies return. Its script is not in the download yet.',
			],
			media: [
				'Media and images on {host} stay within budget',
				'This review found media problems on the browsed pages, such as oversized images, old formats, lazy-loading on the hero, linked images with empty alt text, wide embedded media or images without width and height. The case rechecks the keys the review named in a browser and will fail the build if one returns. Its script is not in the download yet.',
			],
			fixTitle: 'Fixed by your fix package: keep it fixed',
			fixIntro:
				'The re-review marked these findings fixed. Each pin reruns its cases every day, so a fix cannot quietly come undone.',
			keep: 'Keep fixed: {title}',
			beforeAfter: 'Before the fix: {before}. Now: {after}.',
			runs: 'Cases to rerun: {cases}',
			download: 'Download the watch scripts (.zip)',
			locked: 'The scripts open with the full report.',
			schedule:
				'The download includes a GitHub Actions workflow that runs every check each day. OWASP ZAP and Nuclei run only when the repository variable OWNER_APPROVED is yes.',
			readmeIntro:
				'Watch scripts for {base}, written from a public analysis by QA-lab URL Review. They were not run by QA-lab.',
			readmeRun: 'How to run',
			readmeEnv: 'Optional settings',
			readmeEnvText:
				"WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY and BRAVE_API_KEY (search for spam pages) are read from the environment; without them those checks print a NOTE. DKIM_SELECTORS replaces the DKIM selectors the review found keys at. OWNER_APPROVED=yes starts OWASP ZAP and Nuclei; set it only with the owner's written permission.",
			readmePins: 'Fix regressions',
		},
		de: {
			and: 'und',
			title: 'Sauber bleiben: Nachtests für Sicherheit, E-Mail und Barrierefreiheit',
			intro:
				'Nur geschrieben, weil diese Prüfung das Problem gefunden hat. Jeder Fall besteht, sobald das Problem weg ist, und lässt den Build scheitern, wenn es zurückkommt. Keiner davon wurde gegen die Website ausgeführt.',
			groups: { security: 'Sicherheit und E-Mail', a11y: 'Barrierefreiheit', schedule: 'Zeitplan' },
			kind: {
				lists: 'Phishing- und Malware-Listen',
				linked: 'Verlinkte Hosts',
				hacked: 'Anzeichen eines Hacks',
				lookalike: 'Ähnliche Domains',
				exposed: 'Offene Dateien',
				mail: 'E-Mail-Authentifizierung',
				blocklist: 'Spam-Blocklisten',
				headers: 'Sicherheits-Basisscan',
				tls: 'Zertifikat und Erreichbarkeit',
				a11y: 'Barrierefreiheit',
				targeted: 'Angriffs- und Exploit-Quellen',
				seo: 'Suchgrundlagen',
				geo: 'KI-Antworten',
				perf: 'Seitengeschwindigkeit',
				forms: 'Formulare und Layout',
				privacy: 'Externe Hosts',
				media: 'Medien und Bilder',
				regression: 'Rückfall nach Behebung',
			},
			verdict: {
				fail: 'fehlgeschlagen',
				risk: 'gefährdet',
				person: 'braucht eine Person',
				pass: 'bestanden',
				gone: 'nicht mehr gemeldet',
			},
			owners: 'Nur für Inhaber',
			filterAll: 'Alle Bereiche',
			filterLanesAria: 'Watch-Fälle nach Bereich filtern',
			rankChip: 'Maßnahmen-Rang #{n}',
			lists: [
				'Nach der Bereinigung nicht mehr auf {lists}',
				'Diese Prüfung hat {host} auf einer Phishing- oder Malware-Liste gefunden. Bereinigen Sie die Website und beantragen Sie dann bei jeder Liste über ihren Link eine Überprüfung. Der Fall schlägt fehl, solange eine Liste die Website noch nennt.',
			],
			listsAny: 'Nach der Bereinigung auf keiner Phishing- oder Malware-Liste mehr',
			review: 'Überprüfung bei {name} beantragen',
			scan: 'Was {name} jetzt zeigt',
			linked: [
				'Jeder Drittanbieter-Host auf {host} bleibt sauber',
				'Googles Safe-Browsing-Liste hat {n} von den Seiten {n:verlinkten Host|verlinkte Hosts} markiert{hosts}. Der Fall sammelt jeden Script-, iframe-, Formular- und Link-Host auf denselben Seiten, prüft sie erneut und lässt den Build scheitern, wenn ein markierter Host zurückkehrt.',
			],
			hacked: [
				'Keine Anzeichen eines Hacks auf {domain}',
				'Diese Prüfung hat Anzeichen einer gehackten Website gesehen. Der Fall prüft, dass eine site:-Suche keine Spam-Seiten zeigt, dass Googlebot und Besucher denselben Titel und dieselben Scripts erhalten und dass kein versteckter Link auf Spam zeigt{terms}.',
			],
			terms: ' (Begriffe: {list})',
			lookalike: [
				'{n} ähnliche {n:Domain|Domains} von {domain} beobachten',
				'Diese registrierten Namen ahmen {domain} nach. Der Fall hält fest, was jede heute bereitstellt, und schlägt Alarm, wenn eine beginnt, eine Website oder E-Mail zu bedienen.',
			],
			serves: { web: 'Website', mx: 'E-Mail', nothing: 'noch nichts' },
			exposed: [
				'Private Dateien auf {host} bleiben geschlossen',
				'Diese Prüfung hat {n} {n:Datei|Dateien} gelesen, die nie öffentlich sein dürften. Der Fall ruft jeden Pfad ab und besteht nur bei 401, 403, 404 oder 410.',
			],
			mail: [
				'SPF, DKIM und DMARC für {domain} sind gültig und erfüllen die Richtlinie',
				'Der Fall erwartet genau einen SPF-Eintrag mit höchstens 10 DNS-Abfragen, der auf -all oder ~all endet, genau einen DMARC-Eintrag mit p=quarantine oder p=reject und einer Berichtsadresse sowie einen DKIM-Schlüssel unter jedem Selektor, unter dem die Prüfung Schlüssel fand, oder jedem, den Sie in DKIM_SELECTORS nennen.',
			],
			blocklist: [
				'{domain} und seine Server bleiben von den Spam-Blocklisten fern',
				'Der Fall fragt {lists} nach {targets} und schlägt bei jedem Eintrag fehl. Barracuda antwortet nur registrierten Resolvern, eine stumme Antwort von dort ist also kein Bestehen.',
			],
			listedOn: 'Aktuell gelistet: {list}',
			headers: [
				'Passiver Sicherheits-Basisscan für {host}',
				'Der Baseline-Scan von OWASP ZAP und die Exposure- und Misconfiguration-Vorlagen von Nuclei prüfen erneut die Header und Cookies, die diese Prüfung bemängelt hat. Beide laufen nur mit der schriftlichen Erlaubnis des Inhabers.',
			],
			tls: [
				'Das Zertifikat von {host} wird rechtzeitig erneuert und die Website antwortet',
				'Der Fall schlägt fehl, wenn das Zertifikat weniger als 21 Tage gültig ist{date}, wenn die Kette unvollständig ist oder wenn die Startseite nicht mehr antwortet.',
			],
			date: ' (es läuft am {date} ab)',
			a11y: [
				'Barrierefreiheit erneut prüfen mit axe und Pa11y auf {n} {n:Seite|Seiten}',
				'axe-core über @axe-core/playwright und Pa11y prüfen WCAG 2.1 AA erneut auf den Seiten, auf denen diese Prüfung Probleme gefunden hat{rules}. Jeder Verstoß lässt den Build scheitern.',
			],
			rules: ' (axe-Regeln: {list})',
			targeted: [
				'Angriffs- und Exploit-Signale für {host} bleiben aus',
				'Diese Prüfung hat öffentliche Angriffs- und Exploit-Quellen gematcht{sources}. Die Skripte lesen diese Feeds erneut und prüfen die Bibliotheken, Hosting-Adressen und das Zertifikat, die die Prüfung markiert hat. Jedes Wiederauftreten lässt den Build scheitern.',
			],
			targetedSources: ' (gelesene Quellen: {list})',
			targetedSourcesNote: 'Gelesene Quellen: {list}',
			seo: [
				'Die Suchgrundlagen von {host} bleiben erhalten',
				'Diese Prüfung hat Suchprobleme gefunden, etwa einen fehlenden Titel oder eine fehlende Beschreibung, ein noindex-Tag oder eine defekte Sitemap. playwright/qa-lab-seo.spec.js prüft die genannten Schlüssel erneut in einem Browser und lässt den Build scheitern, sobald einer schlechter wird.',
			],
			geo: [
				'KI-Crawler sehen {host} weiterhin',
				'Diese Prüfung hat Probleme gefunden, die die Website vor KI-Antworten verbergen, etwa gesperrte KI-Crawler, eine fehlende llms.txt oder Inhalte, die erst nach JavaScript erscheinen. Der Fall prüft sie erneut und lässt den Build scheitern, sobald eines zurückkehrt. Sein Skript ist noch nicht im Download enthalten.',
			],
			perf: [
				'Die Seitengeschwindigkeit von {host} bleibt im Rahmen',
				'Diese Prüfung hat Zeichen einer langsamen Seite gefunden: Core Web Vitals, die Reihenfolge im Head oder die CO₂-Bewertung. playwright/qa-lab-perf.spec.js prüft die genannten Schlüssel erneut in einem Browser und lässt den Build scheitern, sobald einer schlechter wird.',
			],
			forms: [
				'Formulare und Layout auf {host} bleiben nutzbar',
				'Diese Prüfung hat Formularprobleme auf der Startseite gefunden, etwa Felder ohne Label, Formulare ohne Absenden-Weg, falsche Eingabetypen oder feste Breiten, die auf dem Handy überlaufen. Der Fall prüft die benannten Schlüssel erneut in einem Browser und lässt den Build scheitern, sobald eines zurückkehrt. Sein Skript ist noch nicht im Download enthalten.',
			],
			privacy: [
				'Externe Hosts auf {host} bleiben erfasst und zurückgehalten',
				'Diese Prüfung hat externe Hosts gezählt, die beim ersten Besuch geladen oder vor einer Auswahl Cookies gesetzt haben. Der Fall prüft diese Hosts im Browser erneut und lässt den Build scheitern, wenn die Menge wächst oder Cookies vor der Auswahl zurückkehren. Sein Skript ist noch nicht im Download.',
			],
			media: [
				'Medien und Bilder auf {host} bleiben im Rahmen',
				'Diese Prüfung hat Medienprobleme auf den besuchten Seiten gefunden, etwa übergroße Bilder, alte Formate, Lazy-Loading auf dem Hero, verlinkte Bilder mit leerem Alt-Text, breites eingebettetes Medium oder Bilder ohne Breite und Höhe. Der Fall prüft die benannten Schlüssel erneut in einem Browser und lässt den Build scheitern, sobald eines zurückkehrt. Sein Skript ist noch nicht im Download enthalten.',
			],
			fixTitle: 'Durch Ihr Behebungspaket behoben: so soll es bleiben',
			fixIntro:
				'Die erneute Prüfung hat diese Befunde als behoben markiert. Jede Fixierung führt ihre Fälle täglich erneut aus, damit eine Behebung nicht unbemerkt verloren geht.',
			keep: 'Behoben halten: {title}',
			beforeAfter: 'Vor der Behebung: {before}. Jetzt: {after}.',
			runs: 'Erneut auszuführende Fälle: {cases}',
			download: 'Watch-Skripte herunterladen (.zip)',
			locked: 'Die Skripte öffnen sich mit dem vollständigen Bericht.',
			schedule:
				'Der Download enthält einen GitHub-Actions-Workflow, der jede Prüfung täglich ausführt. OWASP ZAP und Nuclei laufen nur, wenn die Repository-Variable OWNER_APPROVED auf yes steht.',
			readmeIntro:
				'Watch-Skripte für {base}, geschrieben aus einer öffentlichen Analyse von QA-lab URL Review. QA-lab hat sie nicht ausgeführt.',
			readmeRun: 'So führen Sie sie aus',
			readmeEnv: 'Optionale Einstellungen',
			readmeEnvText:
				'WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY und BRAVE_API_KEY (Suche nach Spam-Seiten) werden aus der Umgebung gelesen; ohne sie geben diese Prüfungen einen NOTE-Hinweis aus. DKIM_SELECTORS ersetzt die DKIM-Selektoren, unter denen die Prüfung Schlüssel fand. OWNER_APPROVED=yes startet OWASP ZAP und Nuclei; setzen Sie es nur mit der schriftlichen Erlaubnis des Inhabers.',
			readmePins: 'Rückfälle nach Behebung',
		},
		es: {
			and: 'y',
			title: 'Mantenerlo limpio: repruebas de seguridad, correo y accesibilidad',
			intro:
				'Escritas solo porque esta revisión encontró el problema. Cada caso pasa cuando el problema desaparece y hace fallar el build si vuelve. Ninguno se ejecutó contra el sitio.',
			groups: { security: 'Seguridad y correo', a11y: 'Accesibilidad', schedule: 'Programación' },
			kind: {
				lists: 'Listas de phishing y malware',
				linked: 'Hosts enlazados',
				hacked: 'Señales de hackeo',
				lookalike: 'Dominios parecidos',
				exposed: 'Archivos expuestos',
				mail: 'Autenticación del correo',
				blocklist: 'Listas negras de spam',
				headers: 'Línea base de seguridad',
				tls: 'Certificado y disponibilidad',
				a11y: 'Accesibilidad',
				targeted: 'Fuentes de ataque y exploits',
				seo: 'Básicos de búsqueda',
				geo: 'Respuestas de IA',
				perf: 'Velocidad de página',
				forms: 'Formularios y diseño',
				privacy: 'Hosts externos',
				media: 'Medios e imágenes',
				regression: 'Regresión de un arreglo',
			},
			verdict: {
				fail: 'falla',
				risk: 'en riesgo',
				person: 'necesita a una persona',
				pass: 'pasa',
				gone: 'ya no aparece',
			},
			owners: 'Solo propietarios',
			filterAll: 'Todos los carriles',
			filterLanesAria: 'Filtrar casos de vigilancia por carril',
			rankChip: 'Prioridad #{n}',
			lists: [
				'Fuera de {lists} tras la limpieza',
				'Esta revisión encontró {host} en una lista de phishing o malware. Limpia el sitio y luego pide a cada lista una revisión en su enlace. El caso falla mientras alguna lista siga nombrando el sitio.',
			],
			listsAny: 'Fuera de toda lista de phishing y malware tras la limpieza',
			review: 'Pedir una revisión a {name}',
			scan: 'Lo que muestra {name} ahora',
			linked: [
				'Cada host de terceros en {host} sigue limpio',
				'La lista de Navegación segura de Google marcó {n} {n:host enlazado|hosts enlazados} desde las páginas{hosts}. El caso reúne cada host de scripts, iframes, formularios y enlaces de esas mismas páginas, los vuelve a comprobar y hace fallar el build si vuelve un host marcado.',
			],
			hacked: [
				'Sin señales de hackeo en {domain}',
				'Esta revisión vio señales de un sitio hackeado. El caso comprueba que una búsqueda site: no muestre páginas de spam, que Googlebot y un visitante reciban el mismo título y los mismos scripts, y que ningún enlace oculto apunte a spam{terms}.',
			],
			terms: ' (términos: {list})',
			lookalike: [
				'Vigilar {n} {n:dominio parecido|dominios parecidos} a {domain}',
				'Estos nombres registrados imitan a {domain}. El caso anota lo que sirve cada uno hoy y avisa cuando uno empieza a servir una web o correo.',
			],
			serves: { web: 'web', mx: 'correo', nothing: 'nada por ahora' },
			exposed: [
				'Los archivos privados de {host} siguen cerrados',
				'Esta revisión leyó {n} {n:archivo|archivos} que nunca deberían ser públicos. El caso pide cada ruta y solo pasa con 401, 403, 404 o 410.',
			],
			mail: [
				'SPF, DKIM y DMARC de {domain} se leen bien y cumplen la política',
				'El caso espera un solo registro SPF con 10 consultas DNS como máximo que termine en -all o ~all, un solo registro DMARC con p=quarantine o p=reject y una dirección de informes, y una clave DKIM en cada selector donde la revisión encontró claves, o en cada uno que indiques en DKIM_SELECTORS.',
			],
			blocklist: [
				'{domain} y sus servidores siguen fuera de las listas negras de spam',
				'El caso consulta {lists} sobre {targets} y falla ante cualquier inclusión. Barracuda solo responde a resolvers registrados, así que su silencio no cuenta como aprobado.',
			],
			listedOn: 'En lista ahora: {list}',
			headers: [
				'Línea base de seguridad pasiva de {host}',
				'El escaneo baseline de OWASP ZAP y las plantillas de exposición y mala configuración de Nuclei vuelven a comprobar los encabezados y cookies que señaló esta revisión. Ambos se ejecutan solo con el permiso por escrito del propietario.',
			],
			tls: [
				'El certificado de {host} se renueva a tiempo y el sitio responde',
				'El caso falla cuando al certificado le quedan menos de 21 días{date}, cuando la cadena está incompleta o cuando la página de inicio deja de responder.',
			],
			date: ' (vence el {date})',
			a11y: [
				'Reprueba de accesibilidad con axe y Pa11y en {n} {n:página|páginas}',
				'axe-core, mediante @axe-core/playwright, y Pa11y vuelven a pasar WCAG 2.1 AA en las páginas donde esta revisión encontró problemas{rules}. Cualquier infracción hace fallar el build.',
			],
			rules: ' (reglas de axe: {list})',
			targeted: [
				'Las señales de ataque y exploit en {host} siguen despejadas',
				'Esta revisión coincidió con fuentes públicas de ataque y exploits{sources}. Los scripts vuelven a leer esos feeds y comprueban las bibliotecas, direcciones de hosting y certificado que señaló la revisión. Cualquier regreso hace fallar el build.',
			],
			targetedSources: ' (fuentes leídas en la revisión: {list})',
			targetedSourcesNote: 'Fuentes leídas en la revisión: {list}',
			seo: [
				'Lo básico de búsqueda de {host} se mantiene',
				'Esta revisión encontró problemas de búsqueda, como un título o una descripción ausentes, una etiqueta noindex o un sitemap roto. playwright/qa-lab-seo.spec.js vuelve a comprobar las claves que nombró la revisión en un navegador y hace fallar el build si alguna empeora.',
			],
			geo: [
				'Los rastreadores de IA siguen viendo {host}',
				'Esta revisión encontró problemas que ocultan el sitio a las respuestas de IA, como rastreadores de IA bloqueados, un llms.txt ausente o contenido que solo aparece con JavaScript. El caso los vuelve a comprobar y hará fallar el build si alguno regresa. Su script aún no está en la descarga.',
			],
			perf: [
				'La velocidad de {host} se mantiene dentro de su límite',
				'Esta revisión encontró señales de página lenta: Core Web Vitals, el orden del head o la calificación de carbono. playwright/qa-lab-perf.spec.js vuelve a comprobar las claves que nombró la revisión en un navegador y hace fallar el build si alguna empeora.',
			],
			forms: [
				'Los formularios y el diseño de {host} siguen siendo utilizables',
				'Esta revisión encontró problemas de formulario en la página de inicio, como campos sin etiqueta, formularios sin forma de envío, tipos de entrada equivocados o anchos fijos que desbordan un celular. El caso vuelve a comprobar las claves señaladas en un navegador y hará fallar el build si una regresa. Su script aún no está en la descarga.',
			],
			privacy: [
				'Los hosts externos en {host} siguen listados y retenidos',
				'Esta revisión contó hosts externos que cargaron en la primera visita o colocaron cookies antes de una elección. El caso los vuelve a comprobar en un navegador y falla la compilación si el conjunto crece o vuelven las cookies previas a la elección. Su script aún no está en la descarga.',
			],
			media: [
				'La multimedia y las imágenes de {host} siguen dentro de su límite',
				'Esta revisión encontró problemas de multimedia en las páginas recorridas, como imágenes demasiado grandes, formatos antiguos, lazy-loading en el héroe, imágenes enlazadas con alt vacío, multimedia incrustada demasiado ancha o imágenes sin ancho y alto. El caso vuelve a comprobar las claves señaladas en un navegador y hará fallar el build si una regresa. Su script aún no está en la descarga.',
			],
			fixTitle: 'Arreglado con tu paquete: que siga arreglado',
			fixIntro:
				'La nueva revisión marcó estos hallazgos como arreglados. Cada fijación vuelve a ejecutar sus casos cada día, para que un arreglo no se deshaga sin que nadie lo note.',
			keep: 'Mantener arreglado: {title}',
			beforeAfter: 'Antes del arreglo: {before}. Ahora: {after}.',
			runs: 'Casos que se vuelven a ejecutar: {cases}',
			download: 'Descargar los scripts de vigilancia (.zip)',
			locked: 'Los scripts se abren con el informe completo.',
			schedule:
				'La descarga incluye un workflow de GitHub Actions que ejecuta cada comprobación a diario. OWASP ZAP y Nuclei solo se ejecutan cuando la variable del repositorio OWNER_APPROVED vale yes.',
			readmeIntro:
				'Scripts de vigilancia para {base}, escritos a partir de un análisis público de QA-lab URL Review. QA-lab no los ejecutó.',
			readmeRun: 'Cómo ejecutarlos',
			readmeEnv: 'Ajustes opcionales',
			readmeEnvText:
				'WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY y BRAVE_API_KEY (búsqueda de páginas de spam) se leen del entorno; sin ellas, esas comprobaciones imprimen un NOTE. DKIM_SELECTORS reemplaza los selectores DKIM donde la revisión encontró claves. OWNER_APPROVED=yes inicia OWASP ZAP y Nuclei; actívala solo con el permiso por escrito del propietario.',
			readmePins: 'Regresiones de arreglos',
		},
		fr: {
			and: 'et',
			title: 'Rester propre : contre-tests sécurité, e-mail et accessibilité',
			intro:
				'Écrits uniquement parce que cette analyse a trouvé le problème. Chaque cas passe une fois le problème disparu et fait échouer le build s’il revient. Aucun n’a été lancé contre le site.',
			groups: { security: 'Sécurité et e-mail', a11y: 'Accessibilité', schedule: 'Planification' },
			kind: {
				lists: 'Listes de phishing et de malware',
				linked: 'Hôtes liés',
				hacked: 'Signes de piratage',
				lookalike: 'Domaines sosies',
				exposed: 'Fichiers exposés',
				mail: 'Authentification des e-mails',
				blocklist: 'Listes noires de spam',
				headers: 'Base de sécurité',
				tls: 'Certificat et disponibilité',
				a11y: 'Accessibilité',
				targeted: 'Sources d’attaque et d’exploit',
				seo: 'Bases du référencement',
				geo: 'Réponses d’IA',
				perf: 'Vitesse de page',
				forms: 'Formulaires et mise en page',
				privacy: 'Hôtes externes',
				media: 'Médias et images',
				regression: 'Régression d’un correctif',
			},
			verdict: {
				fail: 'échoue',
				risk: 'à risque',
				person: 'demande une personne',
				pass: 'réussit',
				gone: 'n’est plus signalé',
			},
			owners: 'Propriétaires uniquement',
			filterAll: 'Tous les volets',
			filterLanesAria: 'Filtrer les cas de surveillance par volet',
			rankChip: 'Priorité #{n}',
			lists: [
				'Retiré de {lists} après le nettoyage',
				'Cette analyse a trouvé {host} sur une liste de phishing ou de malware. Nettoyez le site, puis demandez à chaque liste un réexamen via son lien. Le cas échoue tant qu’une liste nomme encore le site.',
			],
			listsAny: 'Retiré de toute liste de phishing et de malware après le nettoyage',
			review: 'Demander un réexamen à {name}',
			scan: 'Ce que {name} affiche maintenant',
			linked: [
				'Chaque hôte tiers de {host} reste sain',
				'La liste Safe Browsing de Google a signalé {n} {n:hôte lié|hôtes liés} depuis les pages{hosts}. Le cas relève chaque hôte de script, d’iframe, de formulaire et de lien sur ces mêmes pages, les revérifie et fait échouer le build si un hôte signalé revient.',
			],
			hacked: [
				'Aucun signe de piratage sur {domain}',
				'Cette analyse a vu des signes de site piraté. Le cas vérifie qu’une recherche site: ne montre aucune page de spam, que Googlebot et un visiteur reçoivent le même titre et les mêmes scripts, et qu’aucun lien caché ne mène vers du spam{terms}.',
			],
			terms: ' (termes : {list})',
			lookalike: [
				'Surveiller {n} {n:domaine sosie|domaines sosies} de {domain}',
				'Ces noms enregistrés imitent {domain}. Le cas note ce que chacun sert aujourd’hui et alerte quand l’un commence à servir un site ou des e-mails.',
			],
			serves: { web: 'site web', mx: 'e-mail', nothing: 'rien pour l’instant' },
			exposed: [
				'Les fichiers privés de {host} restent fermés',
				'Cette analyse a lu {n} {n:fichier|fichiers} qui ne devraient jamais être publics. Le cas demande chaque chemin et ne passe qu’avec 401, 403, 404 ou 410.',
			],
			mail: [
				'SPF, DKIM et DMARC de {domain} sont valides et respectent la politique',
				'Le cas attend un seul enregistrement SPF d’au plus 10 requêtes DNS se terminant par -all ou ~all, un seul enregistrement DMARC avec p=quarantine ou p=reject et une adresse de rapport, et une clé DKIM sous chaque sélecteur où la revue a trouvé des clés, ou sous chacun de ceux que vous indiquez dans DKIM_SELECTORS.',
			],
			blocklist: [
				'{domain} et ses serveurs restent hors des listes noires de spam',
				'Le cas interroge {lists} sur {targets} et échoue à la moindre inscription. Barracuda ne répond qu’aux résolveurs enregistrés : son silence ne vaut pas réussite.',
			],
			listedOn: 'Inscrit en ce moment : {list}',
			headers: [
				'Base de sécurité passive pour {host}',
				'Le scan baseline d’OWASP ZAP et les modèles d’exposition et de mauvaise configuration de Nuclei revérifient les en-têtes et cookies signalés par cette analyse. Les deux ne tournent qu’avec l’autorisation écrite du propriétaire.',
			],
			tls: [
				'Le certificat de {host} est renouvelé à temps et le site répond',
				'Le cas échoue quand il reste moins de 21 jours au certificat{date}, quand la chaîne est incomplète ou quand la page d’accueil ne répond plus.',
			],
			date: ' (il expire le {date})',
			a11y: [
				'Contre-test d’accessibilité avec axe et Pa11y sur {n} {n:page|pages}',
				'axe-core, via @axe-core/playwright, et Pa11y relancent WCAG 2.1 AA sur les pages où cette analyse a trouvé des problèmes{rules}. La moindre violation fait échouer le build.',
			],
			rules: ' (règles axe : {list})',
			targeted: [
				'Les signaux d’attaque et d’exploit sur {host} restent levés',
				'Cette analyse a correspondu à des sources publiques d’attaque et d’exploit{sources}. Les scripts relisent ces flux et revérifient les bibliothèques, adresses d’hébergement et certificat signalés. Tout retour fait échouer le build.',
			],
			targetedSources: ' (sources lues lors de l’analyse : {list})',
			targetedSourcesNote: 'Sources lues lors de l’analyse : {list}',
			seo: [
				'Les bases de recherche de {host} restent en place',
				'Cette analyse a trouvé des problèmes de recherche, comme un titre ou une description absents, une balise noindex ou un sitemap cassé. playwright/qa-lab-seo.spec.js revérifie les clés nommées par l’analyse dans un navigateur et fait échouer le build si l’un régresse.',
			],
			geo: [
				'Les robots d’IA continuent de voir {host}',
				'Cette analyse a trouvé des problèmes qui cachent le site aux réponses d’IA, comme des robots d’IA bloqués, un llms.txt absent ou un contenu qui n’apparaît qu’avec JavaScript. Le cas les revérifie et fera échouer le build si l’un revient. Son script n’est pas encore dans le téléchargement.',
			],
			perf: [
				'La vitesse de {host} reste dans son budget',
				'Cette analyse a trouvé des signes de page lente : Core Web Vitals, l’ordre du head ou la note carbone. playwright/qa-lab-perf.spec.js revérifie les clés nommées par l’analyse dans un navigateur et fait échouer le build si l’un régresse.',
			],
			forms: [
				'Les formulaires et la mise en page de {host} restent utilisables',
				'Cette analyse a trouvé des problèmes de formulaire sur la page d’accueil, comme des champs sans étiquette, des formulaires sans moyen d’envoi, de mauvais types de saisie ou des largeurs fixes qui débordent d’un mobile. Le cas revérifie les clés signalées dans un navigateur et fera échouer le build si l’un revient. Son script n’est pas encore dans le téléchargement.',
			],
			privacy: [
				'Les hôtes externes sur {host} restent listés et retenus',
				'Cette revue a compté les hôtes externes chargés dès la première visite ou qui ont déposé des cookies avant un choix. Le cas les revérifie dans un navigateur et fait échouer le build si l’ensemble grandit ou si des cookies avant choix reviennent. Son script n’est pas encore dans le téléchargement.',
			],
			media: [
				'Les médias et images de {host} restent dans la limite',
				'Cette analyse a trouvé des problèmes de médias sur les pages parcourues, comme des images trop lourdes, des formats anciens, du lazy-loading sur le hero, des images liées avec un alt vide, des médias intégrés trop larges ou des images sans largeur ni hauteur. Le cas revérifie les clés nommées dans un navigateur et fera échouer le build si l’un revient. Son script n’est pas encore dans le téléchargement.',
			],
			fixTitle: 'Corrigé par votre forfait : que ça le reste',
			fixIntro:
				'La nouvelle analyse a marqué ces constats comme corrigés. Chaque épingle relance ses cas chaque jour, pour qu’un correctif ne se défasse pas en silence.',
			keep: 'Garder corrigé : {title}',
			beforeAfter: 'Avant le correctif : {before}. Maintenant : {after}.',
			runs: 'Cas à relancer : {cases}',
			download: 'Télécharger les scripts de surveillance (.zip)',
			locked: 'Les scripts s’ouvrent avec le rapport complet.',
			schedule:
				'Le téléchargement contient un workflow GitHub Actions qui lance chaque vérification tous les jours. OWASP ZAP et Nuclei ne tournent que si la variable de dépôt OWNER_APPROVED vaut yes.',
			readmeIntro:
				'Scripts de surveillance pour {base}, écrits à partir d’une analyse publique de QA-lab URL Review. QA-lab ne les a pas exécutés.',
			readmeRun: 'Comment les lancer',
			readmeEnv: 'Réglages facultatifs',
			readmeEnvText:
				'WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY et BRAVE_API_KEY (recherche de pages de spam) sont lus dans l’environnement ; sans eux, ces vérifications affichent un NOTE. DKIM_SELECTORS remplace les sélecteurs DKIM où la revue a trouvé des clés. OWNER_APPROVED=yes lance OWASP ZAP et Nuclei ; ne le définissez qu’avec l’autorisation écrite du propriétaire.',
			readmePins: 'Régressions des correctifs',
		},
		it: {
			and: 'e',
			title: 'Tenerlo pulito: ritest di sicurezza, e-mail e accessibilità',
			intro:
				'Scritti solo perché questa revisione ha trovato il problema. Ogni caso passa quando il problema sparisce e fa fallire la build se ritorna. Nessuno è stato eseguito contro il sito.',
			groups: { security: 'Sicurezza ed e-mail', a11y: 'Accessibilità', schedule: 'Pianificazione' },
			kind: {
				lists: 'Liste di phishing e malware',
				linked: 'Host collegati',
				hacked: 'Segni di un sito violato',
				lookalike: 'Domini sosia',
				exposed: 'File esposti',
				mail: 'Autenticazione della posta',
				blocklist: 'Blocklist anti-spam',
				headers: 'Base di sicurezza',
				tls: 'Certificato e disponibilità',
				a11y: 'Accessibilità',
				targeted: 'Fonti di attacco ed exploit',
				seo: 'Basi della ricerca',
				geo: 'Risposte dell’IA',
				perf: 'Velocità della pagina',
				forms: 'Moduli e layout',
				privacy: 'Host esterni',
				media: 'Media e immagini',
				regression: 'Regressione di una correzione',
			},
			verdict: {
				fail: 'fallisce',
				risk: 'a rischio',
				person: 'richiede una persona',
				pass: 'passa',
				gone: 'non più segnalato',
			},
			owners: 'Solo proprietari',
			filterAll: 'Tutte le linee',
			filterLanesAria: 'Filtra i casi watch per linea',
			rankChip: 'Priorità #{n}',
			lists: [
				'Fuori da {lists} dopo la pulizia',
				'Questa revisione ha trovato {host} in una lista di phishing o malware. Pulisci il sito, poi chiedi a ogni lista una revisione dal suo link. Il caso fallisce finché una lista nomina ancora il sito.',
			],
			listsAny: 'Fuori da ogni lista di phishing e malware dopo la pulizia',
			review: 'Chiedi una revisione a {name}',
			scan: 'Cosa mostra {name} adesso',
			linked: [
				'Ogni host di terze parti su {host} resta pulito',
				'La lista Navigazione sicura di Google ha segnalato {n} {n:host collegato|host collegati} dalle pagine{hosts}. Il caso raccoglie ogni host di script, iframe, moduli e link nelle stesse pagine, li ricontrolla e fa fallire la build se torna un host segnalato.',
			],
			hacked: [
				'Nessun segno di violazione su {domain}',
				'Questa revisione ha visto segni di un sito violato. Il caso controlla che una ricerca site: non mostri pagine di spam, che Googlebot e un visitatore ricevano lo stesso titolo e gli stessi script, e che nessun link nascosto punti allo spam{terms}.',
			],
			terms: ' (termini: {list})',
			lookalike: [
				'Sorveglia {n} {n:dominio sosia|domini sosia} di {domain}',
				'Questi nomi registrati imitano {domain}. Il caso annota cosa serve ciascuno oggi e avvisa quando uno inizia a servire un sito o la posta.',
			],
			serves: { web: 'sito', mx: 'posta', nothing: 'niente per ora' },
			exposed: [
				'I file privati di {host} restano chiusi',
				'Questa revisione ha letto {n} file che non dovrebbero mai essere pubblici. Il caso richiede ogni percorso e passa solo con 401, 403, 404 o 410.',
			],
			mail: [
				'SPF, DKIM e DMARC di {domain} sono validi e rispettano la policy',
				'Il caso si aspetta un solo record SPF entro 10 query DNS che termini con -all o ~all, un solo record DMARC con p=quarantine o p=reject e un indirizzo per i report, e una chiave DKIM in ogni selettore in cui la revisione ha trovato chiavi, o in ognuno che indichi in DKIM_SELECTORS.',
			],
			blocklist: [
				'{domain} e i suoi server restano fuori dalle blocklist anti-spam',
				'Il caso interroga {lists} su {targets} e fallisce a ogni inserimento. Barracuda risponde solo ai resolver registrati, quindi un suo silenzio non vale come superato.',
			],
			listedOn: 'In lista ora: {list}',
			headers: [
				'Base di sicurezza passiva per {host}',
				'La scansione baseline di OWASP ZAP e i template di esposizione e configurazione errata di Nuclei ricontrollano gli header e i cookie segnalati da questa revisione. Entrambi girano solo con il permesso scritto del proprietario.',
			],
			tls: [
				'Il certificato di {host} si rinnova in tempo e il sito risponde',
				'Il caso fallisce quando al certificato restano meno di 21 giorni{date}, quando la catena è incompleta o quando la pagina iniziale smette di rispondere.',
			],
			date: ' (scade il {date})',
			a11y: [
				'Ritest di accessibilità con axe e Pa11y su {n} {n:pagina|pagine}',
				'axe-core, tramite @axe-core/playwright, e Pa11y ripetono WCAG 2.1 AA sulle pagine dove questa revisione ha trovato problemi{rules}. Qualsiasi violazione fa fallire la build.',
			],
			rules: ' (regole axe: {list})',
			targeted: [
				'I segnali di attacco ed exploit su {host} restano assenti',
				'Questa revisione ha trovato corrispondenze in fonti pubbliche di attacco ed exploit{sources}. Gli script rileggono quei feed e ricontrollano le librerie, gli indirizzi di hosting e il certificato segnalati. Ogni ritorno fa fallire la build.',
			],
			targetedSources: ' (fonti lette nella revisione: {list})',
			targetedSourcesNote: 'Fonti lette nella revisione: {list}',
			seo: [
				'Le basi di ricerca di {host} restano a posto',
				'Questa revisione ha trovato problemi di ricerca, come un titolo o una descrizione mancanti, un tag noindex o una sitemap rotta. playwright/qa-lab-seo.spec.js ricontrolla le chiavi indicate dalla revisione in un browser e fa fallire la build se una peggiora.',
			],
			geo: [
				'I crawler IA continuano a vedere {host}',
				'Questa revisione ha trovato problemi che nascondono il sito alle risposte dell’IA, come crawler IA bloccati, un llms.txt mancante o contenuti che compaiono solo con JavaScript. Il caso li ricontrolla e farà fallire la build se uno ritorna. Il suo script non è ancora nel download.',
			],
			perf: [
				'La velocità di {host} resta nel limite',
				'Questa revisione ha trovato segnali di pagina lenta: Core Web Vitals, l’ordine dell’head o la valutazione del carbonio. playwright/qa-lab-perf.spec.js ricontrolla le chiavi indicate dalla revisione in un browser e fa fallire la build se una peggiora.',
			],
			forms: [
				'Moduli e layout su {host} restano utilizzabili',
				'Questa revisione ha trovato problemi di modulo nella home page, come campi senza etichetta, moduli senza percorso di invio, tipi di input sbagliati o larghezze fisse che traboccano da un telefono. Il caso ricontrolla le chiavi indicate in un browser e farà fallire la build se uno ritorna. Il suo script non è ancora nel download.',
			],
			privacy: [
				'Gli host esterni su {host} restano elencati e trattenuti',
				'Questa revisione ha contato gli host esterni caricati alla prima visita o che hanno impostato cookie prima di una scelta. Il caso li ricontrolla in un browser e fa fallire la build se l’insieme cresce o tornano cookie prima della scelta. Lo script non è ancora nel download.',
			],
			media: [
				'Media e immagini su {host} restano nei limiti',
				'Questa revisione ha trovato problemi multimediali sulle pagine visitate, come immagini sovradimensionate, formati vecchi, lazy-loading sull’hero, immagini collegate con alt vuoto, media incorporati troppo larghi o immagini senza larghezza e altezza. Il caso ricontrolla le chiavi indicate in un browser e farà fallire la build se uno ritorna. Il suo script non è ancora nel download.',
			],
			fixTitle: 'Corretto con il tuo pacchetto: che resti corretto',
			fixIntro:
				'La nuova revisione ha segnato questi rilievi come corretti. Ogni blocco riesegue i suoi casi ogni giorno, così una correzione non si annulla in silenzio.',
			keep: 'Mantieni corretto: {title}',
			beforeAfter: 'Prima della correzione: {before}. Ora: {after}.',
			runs: 'Casi da rieseguire: {cases}',
			download: 'Scarica gli script di sorveglianza (.zip)',
			locked: 'Gli script si aprono con il report completo.',
			schedule:
				'Il download include un workflow GitHub Actions che esegue ogni controllo ogni giorno. OWASP ZAP e Nuclei girano solo quando la variabile del repository OWNER_APPROVED vale yes.',
			readmeIntro:
				'Script di sorveglianza per {base}, scritti a partire da un’analisi pubblica di QA-lab URL Review. QA-lab non li ha eseguiti.',
			readmeRun: 'Come eseguirli',
			readmeEnv: 'Impostazioni facoltative',
			readmeEnvText:
				'WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY e BRAVE_API_KEY (ricerca di pagine di spam) vengono letti dall’ambiente; senza di essi quei controlli stampano un NOTE. DKIM_SELECTORS sostituisce i selettori DKIM in cui la revisione ha trovato chiavi. OWNER_APPROVED=yes avvia OWASP ZAP e Nuclei; impostalo solo con il permesso scritto del proprietario.',
			readmePins: 'Regressioni delle correzioni',
		},
		pt: {
			and: 'e',
			title: 'Manter limpo: retestes de segurança, e-mail e acessibilidade',
			intro:
				'Escritos só porque esta revisão encontrou o problema. Cada caso passa quando o problema some e faz o build falhar se ele voltar. Nenhum foi executado contra o site.',
			groups: { security: 'Segurança e e-mail', a11y: 'Acessibilidade', schedule: 'Agendamento' },
			kind: {
				lists: 'Listas de phishing e malware',
				linked: 'Hosts vinculados',
				hacked: 'Sinais de invasão',
				lookalike: 'Domínios parecidos',
				exposed: 'Arquivos expostos',
				mail: 'Autenticação de e-mail',
				blocklist: 'Listas de bloqueio de spam',
				headers: 'Linha de base de segurança',
				tls: 'Certificado e disponibilidade',
				a11y: 'Acessibilidade',
				targeted: 'Fontes de ataque e exploit',
				seo: 'Básicos de busca',
				geo: 'Respostas de IA',
				perf: 'Velocidade da página',
				forms: 'Formulários e layout',
				privacy: 'Hosts externos',
				media: 'Mídia e imagens',
				regression: 'Regressão de uma correção',
			},
			verdict: {
				fail: 'falha',
				risk: 'em risco',
				person: 'precisa de uma pessoa',
				pass: 'passa',
				gone: 'não aparece mais',
			},
			owners: 'Só proprietários',
			filterAll: 'Todas as faixas',
			filterLanesAria: 'Filtrar casos de watch por faixa',
			rankChip: 'Prioridade #{n}',
			lists: [
				'Fora de {lists} após a limpeza',
				'Esta revisão encontrou {host} em uma lista de phishing ou malware. Limpe o site e depois peça a cada lista uma revisão pelo link dela. O caso falha enquanto alguma lista ainda citar o site.',
			],
			listsAny: 'Fora de toda lista de phishing e malware após a limpeza',
			review: 'Pedir uma revisão a {name}',
			scan: 'O que {name} mostra agora',
			linked: [
				'Cada host de terceiros em {host} continua limpo',
				'A lista de Navegação segura do Google marcou {n} {n:host vinculado|hosts vinculados} a partir das páginas{hosts}. O caso reúne cada host de scripts, iframes, formulários e links nas mesmas páginas, verifica de novo e faz o build falhar se um host marcado voltar.',
			],
			hacked: [
				'Nenhum sinal de invasão em {domain}',
				'Esta revisão viu sinais de um site invadido. O caso verifica que uma busca site: não mostra páginas de spam, que o Googlebot e um visitante recebem o mesmo título e os mesmos scripts, e que nenhum link oculto aponta para spam{terms}.',
			],
			terms: ' (termos: {list})',
			lookalike: [
				'Vigiar {n} {n:domínio parecido|domínios parecidos} com {domain}',
				'Estes nomes registrados imitam {domain}. O caso registra o que cada um serve hoje e avisa quando um começa a servir um site ou e-mail.',
			],
			serves: { web: 'site', mx: 'e-mail', nothing: 'nada por enquanto' },
			exposed: [
				'Os arquivos privados de {host} continuam fechados',
				'Esta revisão leu {n} {n:arquivo|arquivos} que nunca deveriam ser públicos. O caso pede cada caminho e só passa com 401, 403, 404 ou 410.',
			],
			mail: [
				'SPF, DKIM e DMARC de {domain} são válidos e cumprem a política',
				'O caso espera um único registro SPF com no máximo 10 consultas DNS terminando em -all ou ~all, um único registro DMARC com p=quarantine ou p=reject e um endereço de relatórios, e uma chave DKIM em cada seletor onde a revisão encontrou chaves, ou em cada um que você indicar em DKIM_SELECTORS.',
			],
			blocklist: [
				'{domain} e seus servidores continuam fora das listas de bloqueio de spam',
				'O caso consulta {lists} sobre {targets} e falha em qualquer listagem. O Barracuda só responde a resolvedores registrados, então o silêncio dele não conta como aprovado.',
			],
			listedOn: 'Listado agora: {list}',
			headers: [
				'Linha de base de segurança passiva para {host}',
				'O scan baseline do OWASP ZAP e os templates de exposição e má configuração do Nuclei verificam de novo os cabeçalhos e cookies que esta revisão apontou. Os dois só rodam com a permissão por escrito do proprietário.',
			],
			tls: [
				'O certificado de {host} é renovado a tempo e o site responde',
				'O caso falha quando restam menos de 21 dias no certificado{date}, quando a cadeia está incompleta ou quando a página inicial para de responder.',
			],
			date: ' (ele vence em {date})',
			a11y: [
				'Reteste de acessibilidade com axe e Pa11y em {n} {n:página|páginas}',
				'O axe-core, via @axe-core/playwright, e o Pa11y repetem a WCAG 2.1 AA nas páginas onde esta revisão encontrou problemas{rules}. Qualquer violação faz o build falhar.',
			],
			rules: ' (regras do axe: {list})',
			targeted: [
				'Os sinais de ataque e exploit em {host} continuam limpos',
				'Esta revisão correspondeu a fontes públicas de ataque e exploit{sources}. Os scripts relêem esses feeds e verificam de novo as bibliotecas, endereços de hospedagem e certificado sinalados. Qualquer retorno faz o build falhar.',
			],
			targetedSources: ' (fontes lidas na revisão: {list})',
			targetedSourcesNote: 'Fontes lidas na revisão: {list}',
			seo: [
				'O básico de busca de {host} continua no lugar',
				'Esta revisão encontrou problemas de busca, como título ou descrição ausentes, uma tag noindex ou um sitemap quebrado. playwright/qa-lab-seo.spec.js verifica de novo as chaves que a revisão nomeou em um navegador e faz o build falhar se alguma piorar.',
			],
			geo: [
				'Os rastreadores de IA continuam vendo {host}',
				'Esta revisão encontrou problemas que escondem o site das respostas de IA, como rastreadores de IA bloqueados, um llms.txt ausente ou conteúdo que só aparece com JavaScript. O caso os verifica de novo e fará o build falhar se algum voltar. O script dele ainda não está no download.',
			],
			perf: [
				'A velocidade de {host} continua dentro do limite',
				'Esta revisão encontrou sinais de página lenta: Core Web Vitals, a ordem do head ou a nota de carbono. playwright/qa-lab-perf.spec.js verifica de novo as chaves que a revisão nomeou em um navegador e faz o build falhar se alguma piorar.',
			],
			forms: [
				'Formulários e layout de {host} continuam utilizáveis',
				'Esta revisão encontrou problemas de formulário na página inicial, como campos sem rótulo, formulários sem caminho de envio, tipos de entrada errados ou larguras fixas que estouram em um celular. O caso verifica de novo as chaves indicadas em um navegador e fará o build falhar se uma voltar. O script dele ainda não está no download.',
			],
			privacy: [
				'Os hosts externos em {host} continuam listados e retidos',
				'Esta revisão contou hosts externos que carregaram na primeira visita ou definiram cookies antes de uma escolha. O caso os reverifica no navegador e falha o build se o conjunto crescer ou cookies pré-escolha voltarem. O script ainda não está no download.',
			],
			media: [
				'Mídia e imagens de {host} continuam dentro do limite',
				'Esta revisão encontrou problemas de mídia nas páginas percorridas, como imagens grandes demais, formatos antigos, lazy-loading no hero, imagens linkadas com alt vazio, mídia incorporada larga demais ou imagens sem largura e altura. O caso verifica de novo as chaves indicadas em um navegador e fará o build falhar se uma voltar. O script dele ainda não está no download.',
			],
			fixTitle: 'Corrigido pelo seu pacote: que continue corrigido',
			fixIntro:
				'A nova revisão marcou estes achados como corrigidos. Cada fixação executa os seus casos todo dia, para que uma correção não se desfaça sem ninguém ver.',
			keep: 'Manter corrigido: {title}',
			beforeAfter: 'Antes da correção: {before}. Agora: {after}.',
			runs: 'Casos a executar de novo: {cases}',
			download: 'Baixar os scripts de vigilância (.zip)',
			locked: 'Os scripts abrem com o relatório completo.',
			schedule:
				'O download inclui um workflow do GitHub Actions que executa cada verificação todo dia. O OWASP ZAP e o Nuclei só rodam quando a variável do repositório OWNER_APPROVED é yes.',
			readmeIntro:
				'Scripts de vigilância para {base}, escritos a partir de uma análise pública do QA-lab URL Review. O QA-lab não os executou.',
			readmeRun: 'Como executar',
			readmeEnv: 'Configurações opcionais',
			readmeEnvText:
				'WEBRISK_KEY (Google Web Risk), URLHAUS_AUTH_KEY e BRAVE_API_KEY (busca de páginas de spam) são lidos do ambiente; sem eles, essas verificações imprimem um NOTE. DKIM_SELECTORS substitui os seletores DKIM onde a revisão encontrou chaves. OWNER_APPROVED=yes inicia o OWASP ZAP e o Nuclei; defina-o só com a permissão por escrito do proprietário.',
			readmePins: 'Regressões de correções',
		},
	};

	function bookFor(lang) {
		return (
			COPY[
				String(lang || 'en')
					.slice(0, 2)
					.toLowerCase()
			] || COPY.en
		);
	}

	function fill(template, vars) {
		return String(template)
			.replace(/\{(\w+):([^|{}]*)\|([^{}]*)\}/g, (match, key, one, other) =>
				vars && vars[key] != null ? (Number(vars[key]) === 1 ? one : other) : match
			)
			.replace(/\{(\w+)\}/g, (match, key) => (vars && vars[key] != null ? String(vars[key]) : match));
	}

	function esc(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;');
	}

	function joined(items, book) {
		const list = (items || []).filter(Boolean);
		if (list.length < 2) return list.join('');
		return list.slice(0, -1).join(', ') + ' ' + book.and + ' ' + list[list.length - 1];
	}

	// Values a script may embed. Anything else from the report is dropped, never quoted around.
	const SAFE = {
		host: (v) => /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(v || '')),
		ip: (v) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(String(v || '')),
		path: (v) => /^\/[A-Za-z0-9._~!$&()*+,;=:@%\/-]{0,300}$/.test(String(v || '')) && !/'/.test(String(v)),
		zone: (v) => /^[a-z0-9.-]+$/.test(String(v || '')),
		term: (v) => /^[\p{L}\p{N} -]{2,40}$/u.test(String(v || '')),
		key: (v) => /^[a-z0-9-]+$/.test(String(v || '')),
		selector: (v) => /^[a-z0-9][a-z0-9-]{0,62}$/i.test(String(v || '')),
		base: (v) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(String(v || '')),
		url: (v) => /^https:\/\/[^\s"'<>]+$/.test(String(v || '')),
		libVer: (v) => /^[a-zA-Z0-9@._+\-/]{1,60}$/.test(String(v || '')),
		asn: (v) => {
			const n = Number(v);
			return Number.isInteger(n) && n > 0 && n < 4294967295;
		},
	};

	// The DKIM selectors the review found keys at; DKIM_SELECTORS overrides them.
	function foundSelectors(by) {
		return keep(((by.mail || [])[0] || { data: {} }).data.dkimSelectors || [], SAFE.selector, 8);
	}

	function keep(list, test, max) {
		const out = [];
		(list || []).forEach((item) => {
			if (test(item) && out.indexOf(item) === -1) out.push(item);
		});
		return out.slice(0, max || 12);
	}

	function watchOf(report) {
		const watch = (report && report.watch) || {};
		const host = SAFE.host(watch.host) ? watch.host : SAFE.host(report && report.host) ? report.host : 'example.com';
		return {
			host,
			base: SAFE.base(watch.base) ? watch.base : 'https://' + host,
			domain: SAFE.host(watch.domain) ? watch.domain : host,
			cases: (watch.cases || []).filter((item) => item && KINDS.indexOf(item.kind) !== -1),
			regressions: watch.regressions || [],
		};
	}

	// The words of one case in the page language. A frosted preview has no data, so counts fall back to item.count.
	function words(item, watch, book) {
		const data = item.data || {};
		const pair = book[item.kind];
		const count = (list) => (list ? list.length : item.count || 0);
		const vars = { host: watch.host, domain: data.domain || watch.domain };
		if (item.kind === 'lists') {
			const names = (data.lists || []).map((row) => row.name);
			return {
				title: names.length ? fill(pair[0], { lists: joined(names, book) }) : book.listsAny,
				why: fill(pair[1], vars),
			};
		}
		if (item.kind === 'linked') {
			const hosts = (data.hosts || []).map((row) => row.host);
			return {
				title: fill(pair[0], vars),
				why: fill(pair[1], { n: count(data.hosts), hosts: hosts.length ? ': ' + hosts.slice(0, 4).join(', ') : '' }),
			};
		}
		if (item.kind === 'hacked')
			return {
				title: fill(pair[0], vars),
				why: fill(pair[1], {
					terms: (data.terms || []).length ? fill(book.terms, { list: data.terms.slice(0, 5).join(', ') }) : '',
				}),
			};
		if (item.kind === 'lookalike')
			return { title: fill(pair[0], Object.assign({ n: count(data.rows) }, vars)), why: fill(pair[1], vars) };
		if (item.kind === 'exposed') return { title: fill(pair[0], vars), why: fill(pair[1], { n: count(data.paths) }) };
		if (item.kind === 'blocklist') {
			const lists = (data.lists || []).filter((row) => row.kind === 'ip').map((row) => row.name);
			const targets = (data.targets || []).map((row) => row.ip).concat(vars.domain ? [vars.domain] : []);
			return {
				title: fill(pair[0], vars),
				why: fill(pair[1], {
					lists: lists.length ? joined(lists, book) : 'SpamCop, Barracuda, Mailspike, PSBL, 0spam, NordSpam',
					targets: joined(targets, book) || vars.domain,
				}),
			};
		}
		if (item.kind === 'tls')
			return {
				title: fill(pair[0], vars),
				why: fill(pair[1], { date: data.validTo ? fill(book.date, { date: data.validTo }) : '' }),
			};
		if (item.kind === 'a11y')
			return {
				title: fill(pair[0], { n: count(data.paths) }),
				why: fill(pair[1], {
					rules: (data.rules || []).length ? fill(book.rules, { list: data.rules.join(', ') }) : '',
				}),
			};
		if (item.kind === 'targeted') {
			const sources = (data.sources || []).length
				? fill(book.targetedSources, { list: data.sources.slice(0, 6).join(', ') })
				: '';
			return { title: fill(pair[0], vars), why: fill(pair[1], { sources }) };
		}
		return { title: fill(pair[0], vars), why: fill(pair[1], vars) };
	}

	function chip(name) {
		const file = LOGOS[name];
		return (
			'<span class="fw-name" translate="no">' +
			(file
				? '<img class="fw-logo" src="assets/frameworks/' +
					file +
					'?v=' +
					LOGO_VERSION +
					'" alt="" width="16" height="16" decoding="async">'
				: '') +
			esc(name) +
			'</span>'
		);
	}

	function details(item, book) {
		const data = item.data || {};
		if (item.kind === 'lists' && (data.lists || []).length) {
			return (
				'<ul class="watch-links">' +
				data.lists
					.map(
						(row) =>
							'<li>' +
							(SAFE.url(row.review)
								? '<a href="' +
									esc(row.review) +
									'" target="_blank" rel="noopener noreferrer">' +
									esc(fill(book.review, { name: row.name })) +
									'</a>'
								: esc(row.name)) +
							(SAFE.url(row.scan)
								? ' · <a href="' +
									esc(row.scan) +
									'" target="_blank" rel="noopener noreferrer">' +
									esc(fill(book.scan, { name: row.name })) +
									'</a>'
								: '') +
							'</li>'
					)
					.join('') +
				'</ul>'
			);
		}
		if (item.kind === 'lookalike' && (data.rows || []).length) {
			return (
				'<ul class="watch-rows">' +
				data.rows
					.map((row) => {
						const what = [row.web ? book.serves.web : '', row.mx ? book.serves.mx : ''].filter(Boolean);
						return (
							'<li><span translate="no">' +
							esc(row.shown || row.domain) +
							'</span>: ' +
							esc(what.length ? what.join(' + ') : book.serves.nothing) +
							'</li>'
						);
					})
					.join('') +
				'</ul>'
			);
		}
		if (item.kind === 'blocklist' && (data.listed || []).length) {
			const names = {};
			(data.lists || []).forEach((row) => {
				names[row.id] = row.name;
			});
			return (
				'<p class="muted watch-note">' +
				esc(
					fill(book.listedOn, {
						list: data.listed.map((hit) => hit.target + ' · ' + (names[hit.list] || hit.list)).join('; '),
					})
				) +
				'</p>'
			);
		}
		if (['exposed', 'a11y', 'seo', 'geo', 'perf', 'forms', 'media'].indexOf(item.kind) !== -1 && (data.paths || []).length) {
			return '<p class="muted case-pages" translate="no">' + esc(data.paths.join(', ')) + '</p>';
		}
		if (item.kind === 'privacy' && (data.hosts || []).length) {
			return (
				'<p class="muted case-pages" translate="no">' +
				esc(data.hosts.map((row) => row.host).filter(Boolean).slice(0, 8).join(', ')) +
				'</p>'
			);
		}
		if (item.kind === 'targeted' && (data.sources || []).length) {
			return (
				'<p class="muted watch-note">' +
				esc(fill(book.targetedSourcesNote, { list: data.sources.slice(0, 6).join(', ') })) +
				'</p>'
			);
		}
		return '';
	}

	function lineFace(id, size) {
		return (
			'<img class="face face-line" src="assets/faces/line/' +
			esc(id) +
			'.svg?v=' +
			FACE_V +
			'" alt="" width="' +
			size +
			'" height="' +
			size +
			'" loading="lazy" decoding="async">'
		);
	}

	function rankByFindingId(report) {
		const map = {};
		const findings = (report && report.insights && report.insights.findings) || [];
		findings.forEach((row) => {
			if (row && row.id && Number.isFinite(row.rank) && row.rank > 0) map[row.id] = row.rank;
		});
		return map;
	}

	function caseRank(item, rankById) {
		if (Number.isFinite(item.rank) && item.rank > 0) return item.rank;
		const ids = item.findings || [];
		const ranks = ids.map((id) => rankById[id]).filter((r) => Number.isFinite(r) && r > 0);
		return ranks.length ? Math.min(...ranks) : null;
	}

	function kindChip(item, book) {
		const face = WATCH_LINE_FACE[item.kind];
		const label = book.kind[item.kind] || item.kind;
		if (face) {
			return '<span class="badge watch-kind-chip">' + lineFace(face, 16) + esc(label) + '</span>';
		}
		return '<span class="badge">' + esc(label) + '</span>';
	}

	function rankChip(rank, book) {
		if (!Number.isFinite(rank) || rank <= 0) return '';
		return (
			'<span class="badge watch-rank-chip" title="' +
			esc(fill(book.rankChip, { n: rank })) +
			'">#' +
			rank +
			'</span>'
		);
	}

	function laneFilters(cases, book) {
		if (!cases || cases.length < 2) return '';
		const kinds = cases
			.map((item) => item.kind)
			.filter((kind, index, list) => list.indexOf(kind) === index)
			.sort((a, b) => KINDS.indexOf(a) - KINDS.indexOf(b));
		if (kinds.length < 2) return '';
		const button = (lane, label, face) =>
			'<button type="button" class="watch-lane-chip" data-watch-lane="' +
			esc(lane) +
			'" aria-pressed="false">' +
			(face ? lineFace(face, 14) : '') +
			esc(label) +
			'</button>';
		return (
			'<div class="watch-lane-filters filters" role="group" aria-label="' +
			esc(book.filterLanesAria) +
			'">' +
			button('all', book.filterAll, '') +
			kinds.map((kind) => button(kind, book.kind[kind] || kind, WATCH_LINE_FACE[kind] || '')).join('') +
			'</div>'
		);
	}

	function badge(verdict, book) {
		return (
			'<span class="tag watch-verdict watch-' + esc(verdict) + '">' + esc(book.verdict[verdict] || verdict) + '</span>'
		);
	}

	/**
	 * The subsection's HTML, or "" when the report has nothing to watch.
	 * opts: { lang, paid, fade(text) -> html for a frosted line, line(msg, fallback) -> translated finding title }
	 */
	function html(report, options) {
		const opts = options || {};
		const watch = watchOf(report);
		if (!watch.cases.length && !watch.regressions.length) return '';
		const book = bookFor(opts.lang);
		const open = !!opts.paid && !(report && report.preview);
		const fade = typeof opts.fade === 'function' ? opts.fade : esc;
		const line = typeof opts.line === 'function' ? opts.line : (msg, fallback) => fallback;
		const rankById = rankByFindingId(report);
		const used = new Set();
		watch.cases.forEach((item) => (item.tools || []).forEach((tool) => used.add(tool)));
		watch.regressions.forEach((item) => (item.tools || []).forEach((tool) => used.add(tool)));
		const groups = TOOL_GROUPS.map(
			([group, tools]) =>
				'<div class="fw-group"><span class="fw-group-name">' +
				esc(book.groups[group]) +
				'</span>' +
				tools
					.map(
						(tool) =>
							'<span class="watch-tool' +
							(used.has(tool) || group === 'schedule' ? ' on' : '') +
							'">' +
							chip(tool) +
							'</span>'
					)
					.join('') +
				'</div>'
		).join('');
		const cards = watch.cases
			.map((item) => {
				const said = words(item, watch, book);
				const rank = caseRank(item, rankById);
				return (
					'<article class="case watch-case" data-kind="' +
					esc(item.kind) +
					'"' +
					(rank != null ? ' data-rank="' + rank + '"' : '') +
					'><div class="watch-card-head"><span class="id">' +
					esc(item.id) +
					'</span><span class="watch-card-chips">' +
					kindChip(item, book) +
					rankChip(rank, book) +
					badge(item.verdict, book) +
					(item.owners ? '<span class="tag watch-owners">' + esc(book.owners) + '</span>' : '') +
					'</span></div><strong>' +
					fade(said.title) +
					'</strong><p class="muted">' +
					fade(said.why) +
					'</p>' +
					(open ? details(item, book) : '') +
					'<p class="muted fw-line">' +
					(item.tools || []).map(chip).join('') +
					'</p></article>'
				);
			})
			.join('');
		const pins = watch.regressions.length
			? '<h4 class="watch-sub">' +
				esc(book.fixTitle) +
				'</h4><p class="muted">' +
				esc(book.fixIntro) +
				'</p>' +
				watch.regressions
					.map((item) => {
						const title = line(item.titleMsg, item.title || item.key);
						const tools = (item.tools || []).concat((item.cases || []).length ? ['Playwright'] : []);
						return (
							'<article class="case watch-case watch-pin" data-kind="regression"><div><span class="id">' +
							esc(item.id) +
							'</span> ' +
							esc(book.kind.regression) +
							badge(item.after === 'gone' ? 'gone' : 'pass', book) +
							'</div><strong>' +
							fade(fill(book.keep, { title })) +
							'</strong><p class="muted">' +
							fade(
								fill(book.beforeAfter, {
									before: book.verdict[item.before] || item.before,
									after: book.verdict[item.after === 'gone' ? 'gone' : 'pass'],
								})
							) +
							'</p>' +
							((item.cases || []).length
								? '<p class="muted case-pages" translate="no">' +
									esc(fill(book.runs, { cases: item.cases.join(', ') })) +
									'</p>'
								: '') +
							'<p class="muted fw-line">' +
							[...new Set(tools)].map(chip).join('') +
							'</p></article>'
						);
					})
					.join('')
			: '';
		const action = open
			? '<button type="button" class="btn btn-ghost watch-download" id="watch-download">' +
				esc(book.download) +
				'</button>'
			: '<p class="muted watch-locked">' + esc(book.locked) + '</p>';
		return (
			'<h3 class="watch-title" id="watch-title">' +
			esc(book.title) +
			'</h3><p class="muted watch-intro">' +
			esc(book.intro) +
			'</p><div class="watch-tools">' +
			groups +
			'</div>' +
			laneFilters(watch.cases, book) +
			cards +
			pins +
			'<div class="watch-foot">' +
			action +
			'<p class="muted watch-schedule">' +
			esc(book.schedule) +
			'</p></div>'
		);
	}

	// ---- Scripts ----

	function sh(value) {
		return "'" + String(value).replace(/'/g, "'\\''") + "'";
	}

	function shArray(name, list) {
		return name + '=(' + list.map(sh).join(' ') + ')';
	}

	function q(value) {
		return JSON.stringify(String(value));
	}

	function ere(term) {
		return String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}

	// Every case and every pin that carries facts, by kind; the first one of a kind names the section.
	function sections(watch) {
		const out = {};
		watch.cases
			.concat(watch.regressions.filter((pin) => pin.data && KINDS.indexOf(pin.kind) !== -1))
			.forEach((item) => {
				if (!item.data) return;
				(out[item.kind] = out[item.kind] || []).push(item);
			});
		return out;
	}

	function ids(list) {
		return list.map((item) => item.id).join(', ');
	}

	const SH_HEAD = [
		'set -u',
		'',
		'FAILED=0',
		'pass() { printf \'PASS %s\\n\' "$1"; }',
		'fail() {',
		'  printf \'FAIL %s\\n\' "$1"',
		'  FAILED=1',
		'}',
		'note() { printf \'NOTE %s\\n\' "$1"; }',
	];

	function digScript(watch, by, line) {
		const lines = [
			'#!/usr/bin/env bash',
			'# ' + line + ' · DNS, blocklist and lookalike checks for ' + watch.domain,
			'# Needs dig and curl. Prints PASS, FAIL or NOTE per check and exits 1 when one fails.',
		].concat(SH_HEAD, [
			'ask() { dig +short +time=3 +tries=2 "$@" 2>/dev/null | grep -v \'^;\' || true; }',
			'reverse() { printf \'%s\' "$1" | awk -F. \'{ print $4 "." $3 "." $2 "." $1 }\'; }',
			'# Only 127.0.0.2-127.0.0.254 means listed; other answers are refusals or rewritten NXDOMAIN.',
			'listed() { ask "$1" A | grep -E \'^127\\.0\\.0\\.([2-9]|[1-9][0-9]|1[0-9][0-9]|2[0-4][0-9]|25[0-4])$\' | head -n 1; }',
			'',
			'DOMAIN=' + sh(watch.domain),
		]);
		(by.blocklist || []).slice(0, 1).forEach((item) => {
			const data = item.data;
			const lists = (data.lists || []).filter((row) => SAFE.zone(row.zone));
			const ipZones = lists.filter((row) => row.kind === 'ip').map((row) => row.zone);
			const domainZones = lists.filter((row) => row.kind === 'domain').map((row) => row.zone);
			const ips = keep(
				(data.targets || []).map((row) => row.ip),
				SAFE.ip,
				4
			);
			lines.push(
				'',
				'# ' + ids(by.blocklist) + ' · Spam blocklists: ' + lists.map((row) => row.name).join(', '),
				'# A list is read only after its always-listed test point (RFC 5782) answers, so a refused resolver never passes.',
				'healthy() { [ -n "$(listed "$1")" ]; }'
			);
			if (ips.length && ipZones.length) {
				lines.push(
					shArray('IPS', ips),
					shArray('IP_ZONES', ipZones),
					'for zone in "${IP_ZONES[@]}"; do',
					'  if ! healthy "2.0.0.127.$zone"; then',
					'    note "$zone did not answer its test point from this resolver; not read"',
					'    continue',
					'  fi',
					'  for ip in "${IPS[@]}"; do',
					'    hit=$(listed "$(reverse "$ip").$zone")',
					'    if [ -n "$hit" ]; then fail "$ip is listed on $zone ($hit)"; else pass "$ip is not listed on $zone"; fi',
					'  done',
					'done'
				);
			}
			if (domainZones.length) {
				lines.push(
					shArray('DOMAIN_ZONES', domainZones),
					'for zone in "${DOMAIN_ZONES[@]}"; do',
					'  if ! healthy "test.$zone"; then',
					'    note "$zone did not answer its test point from this resolver; not read"',
					'    continue',
					'  fi',
					'  hit=$(listed "$DOMAIN.$zone")',
					'  if [ -n "$hit" ]; then fail "$DOMAIN is listed on $zone ($hit)"; else pass "$DOMAIN is not listed on $zone"; fi',
					'done'
				);
			}
		});
		(by.lookalike || []).slice(0, 1).forEach((item) => {
			const rows = (item.data.rows || []).filter((row) => SAFE.host(row.domain)).slice(0, 12);
			if (!rows.length) return;
			lines.push(
				'',
				'# ' +
					ids(by.lookalike) +
					' · Lookalike domains of ' +
					watch.domain +
					': name, website and mail at review time',
				'while read -r name had_web had_mail; do',
				'  [ -n "$name" ] || continue',
				'  web=no',
				'  code=$(curl -s -o /dev/null -w \'%{http_code}\' --max-time 8 "http://$name/" || true)',
				'  if [ -n "$code" ] && [ "$code" != 000 ]; then web=yes; fi',
				'  mail=no',
				'  if [ -n "$(ask "$name" MX)" ]; then mail=yes; fi',
				'  if [ "$had_web" = no ] && [ "$web" = yes ]; then fail "$name started serving a website"; fi',
				'  if [ "$had_mail" = no ] && [ "$mail" = yes ]; then fail "$name started accepting mail"; fi',
				'  if [ "$web" = no ] && [ "$mail" = no ]; then pass "$name serves neither a website nor mail"; else note "$name serves website=$web mail=$mail; report it to its registrar if it imitates you"; fi',
				"done <<'LOOKALIKES'"
			);
			rows.forEach((row) => lines.push(row.domain + ' ' + (row.web ? 'yes' : 'no') + ' ' + (row.mx ? 'yes' : 'no')));
			lines.push('LOOKALIKES');
		});
		(by.targeted || []).slice(0, 1).forEach((item) => {
			const data = item.data || {};
			const ips = keep(data.ips || [], SAFE.ip, 4);
			const asn = SAFE.asn(data.asn) ? data.asn : 0;
			if (!ips.length && !asn) return;
			lines.push(
				'',
				'# ' + ids(by.targeted) + ' · Network blocklists (public feeds) for hosting addresses',
				'fetch_feed() { curl -fsS --max-time 40 "$1" 2>/dev/null || true; }'
			);
			if (ips.length) {
				lines.push(shArray('TARGET_IPS', ips));
				lines.push(
					"feodo=$(fetch_feed 'https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.json')",
					"drop=$(fetch_feed 'https://www.spamhaus.org/drop/drop_v4.json')",
					'for ip in "${TARGET_IPS[@]}"; do',
					'  if [ -n "$feodo" ] && printf \'%s\' "$feodo" | grep -Fq "$ip"; then fail "$ip still appears on the Feodo Tracker blocklist"; else pass "$ip not on the Feodo Tracker blocklist"; fi',
					'  if [ -n "$drop" ] && printf \'%s\' "$drop" | grep -Fq "$ip"; then fail "$ip still appears in the Spamhaus DROP feed"; else pass "$ip not seen in the Spamhaus DROP feed"; fi',
					'done'
				);
			}
			if (asn) {
				lines.push(
					'ASN=' + asn,
					"asndrop=$(fetch_feed 'https://www.spamhaus.org/drop/asndrop.json')",
					'if [ -n "$asndrop" ] && printf \'%s\' "$asndrop" | grep -Fq \'"asn": \'$ASN; then fail "AS$ASN still appears in the Spamhaus ASN-DROP feed"; else pass "AS$ASN not seen in the Spamhaus ASN-DROP feed"; fi'
				);
			}
		});
		if (by.mail) {
			lines.push(
				'',
				'# ' + ids(by.mail) + ' · SPF, DKIM and DMARC for ' + watch.domain,
				"spf=$(ask \"$DOMAIN\" TXT | tr -d '\"' | grep -i '^v=spf1' || true)",
				'spf_count=$(printf \'%s\' "$spf" | grep -c . || true)',
				'if [ "$spf_count" = 1 ]; then pass "$DOMAIN has one SPF record"; else fail "$DOMAIN has $spf_count SPF records; it needs exactly one"; fi',
				"if printf '%s' \"$spf\" | grep -Eq '[~-]all[[:space:]]*$'; then pass 'SPF ends in -all or ~all'; else fail 'SPF does not end in -all or ~all'; fi",
				"dmarc=$(ask \"_dmarc.$DOMAIN\" TXT | tr -d '\"' | grep -i '^v=DMARC1' || true)",
				'dmarc_count=$(printf \'%s\' "$dmarc" | grep -c . || true)',
				'if [ "$dmarc_count" = 1 ]; then pass "$DOMAIN has one DMARC record"; else fail "$DOMAIN has $dmarc_count DMARC records; it needs exactly one"; fi',
				"if printf '%s' \"$dmarc\" | grep -Eiq '(^|;)[[:space:]]*p=(quarantine|reject)'; then pass 'DMARC policy is quarantine or reject'; else fail 'DMARC policy is not quarantine or reject'; fi",
				"if printf '%s' \"$dmarc\" | grep -iq 'rua=mailto:'; then pass 'DMARC names a report address'; else fail 'DMARC has no rua report address'; fi",
				'SELECTORS="${DKIM_SELECTORS:-' + foundSelectors(by).join(' ') + '}"',
				'if [ -z "$SELECTORS" ]; then note \'The review found no DKIM key at the common selectors; set DKIM_SELECTORS="yourselector" to check yours.\'; fi',
				'for selector in $SELECTORS; do',
				'  key=$(ask "$selector._domainkey.$DOMAIN" TXT | tr -d \'" \')',
				'  if printf \'%s\' "$key" | grep -Eq \'(^|;)p=[A-Za-z0-9+/]\'; then pass "DKIM key published for $selector"; else fail "no DKIM key for selector $selector"; fi',
				'done',
				"note 'checkdmarc/check_mail.py also counts the SPF DNS lookups (limit 10).'"
			);
		}
		lines.push('', 'exit "$FAILED"');
		return lines.join('\n') + '\n';
	}

	function webRisk(uriExpr, label) {
		return [
			"  answer=$(curl -s --max-time 20 -G 'https://webrisk.googleapis.com/v1/uris:search' --data-urlencode \"uri=" +
				uriExpr +
				'" -d threatTypes=MALWARE -d threatTypes=SOCIAL_ENGINEERING -d threatTypes=UNWANTED_SOFTWARE -d "key=$WEBRISK_KEY" || true)',
			'  if printf \'%s\' "$answer" | grep -q \'"threat"\'; then fail "Google Web Risk still lists ' + label + '"',
			'  elif printf \'%s\' "$answer" | grep -q \'"error"\'; then note "Google Web Risk refused the lookup for ' +
				label +
				'"',
			'  else pass "Google Web Risk does not list ' + label + '"; fi',
		];
	}

	function curlScript(watch, by, line) {
		const lines = [
			'#!/usr/bin/env bash',
			'# ' + line + ' · HTTP checks for ' + watch.base,
			'# Needs curl and openssl. Prints PASS, FAIL or NOTE per check and exits 1 when one fails.',
		].concat(SH_HEAD, [
			'status() { curl -s -o /dev/null -w \'%{http_code}\' --max-time 20 "$@" || true; }',
			'',
			'BASE=' + sh(watch.base),
			'HOST=' + sh(watch.host),
			'DOMAIN=' + sh(watch.domain),
		]);
		(by.lists || []).slice(0, 1).forEach((item) => {
			const lists = item.data.lists || [];
			lines.push(
				'',
				'# ' + ids(by.lists) + ' · Phishing and malware lists for $HOST',
				'if [ -n "${WEBRISK_KEY:-}" ]; then'
			);
			lines.push(...webRisk('$BASE/', '$BASE/'));
			lines.push('else', "  note 'Set WEBRISK_KEY to ask Google Web Risk.'", 'fi');
			if (lists.some((row) => row.id === 'urlhaus')) {
				lines.push(
					'if [ -n "${URLHAUS_AUTH_KEY:-}" ]; then',
					'  answer=$(curl -s --max-time 20 -H "Auth-Key: $URLHAUS_AUTH_KEY" --data-urlencode "host=$HOST" \'https://urlhaus-api.abuse.ch/v1/host/\' || true)',
					'  if printf \'%s\' "$answer" | grep -Eq \'"url_status": *"(online|unknown)"\'; then fail \'URLhaus still lists an active malware address on the host\'',
					'  elif printf \'%s\' "$answer" | grep -Eq \'"query_status": *"(ok|no_results)"\'; then pass \'URLhaus lists no active malware address on the host\'',
					"  else note 'URLhaus did not answer'; fi",
					'else',
					"  note 'Set URLHAUS_AUTH_KEY to ask URLhaus.'",
					'fi'
				);
			}
			lists
				.filter((row) => SAFE.url(row.review))
				.forEach((row) => lines.push('note ' + sh('Ask ' + row.name + ' for a review: ' + row.review)));
		});
		(by.linked || []).slice(0, 1).forEach((item) => {
			const hosts = keep(
				(item.data.hosts || []).map((row) => row.host),
				SAFE.host,
				12
			);
			if (!hosts.length) return;
			lines.push(
				'',
				'# ' +
					ids(by.linked) +
					' · Linked hosts Google flagged; playwright/qa-lab-watch.spec.js fails if one returns to the pages',
				shArray('LINKED_HOSTS', hosts),
				'if [ -n "${WEBRISK_KEY:-}" ]; then',
				'  for host in "${LINKED_HOSTS[@]}"; do'
			);
			lines.push(...webRisk('https://$host/', '$host').map((row) => '  ' + row));
			lines.push('  done', 'else', "  note 'Set WEBRISK_KEY to recheck the linked hosts with Google Web Risk.'", 'fi');
		});
		(by.hacked || []).slice(0, 1).forEach((item) => {
			const data = item.data;
			const terms = keep(data.terms || [], SAFE.term, 8);
			const cloak = keep(data.cloaking || [], SAFE.path, 6);
			const linkPaths = keep(data.links || [], SAFE.path, 6);
			lines.push(
				'',
				'# ' + ids(by.hacked) + ' · Hacked-site signs on $DOMAIN',
				'BOT_UA=' + sh(BOT_UA),
				'WEB_UA=' + sh(WEB_UA),
				'SPAM=' + sh(terms.map(ere).join('|')),
				'fingerprint() { curl -sL --max-time 25 -A "$1" "$BASE$2" | tr -s \'[:space:]\' \' \' | grep -Eio \'<title[^<]*</title>|<script[^>]*src="[^"]*"\' | sort -u; }'
			);
			if (cloak.length) {
				lines.push(
					shArray('CLOAK_PATHS', cloak),
					'for path in "${CLOAK_PATHS[@]}"; do',
					'  if [ "$(fingerprint "$BOT_UA" "$path")" = "$(fingerprint "$WEB_UA" "$path")" ]; then pass "Googlebot and a visitor get the same title and scripts on $path"; else fail "Googlebot gets a different title or scripts on $path"; fi',
					'  if [ -n "$SPAM" ] && curl -sL --max-time 25 -A "$BOT_UA" "$BASE$path" | grep -Eiq "$SPAM"; then fail "spam terms are served to Googlebot on $path"; fi',
					'done'
				);
			}
			if (linkPaths.length && terms.length) {
				lines.push(
					shArray('LINK_PATHS', linkPaths),
					'for path in "${LINK_PATHS[@]}"; do',
					'  if curl -sL --max-time 25 -A "$WEB_UA" "$BASE$path" | grep -Eio \'<a [^>]*>[^<]*\' | grep -Eiq "$SPAM"; then fail "a link with spam terms is still on $path"; else pass "no link with spam terms on $path"; fi',
					'done'
				);
			}
			if (data.search && terms.length) {
				lines.push(
					'if [ -n "${BRAVE_API_KEY:-}" ]; then',
					"  found=$(curl -s --max-time 20 -G 'https://api.search.brave.com/res/v1/web/search' -H 'Accept: application/json' -H \"X-Subscription-Token: $BRAVE_API_KEY\" --data-urlencode " +
						sh('q=site:' + watch.domain + ' ' + terms.join(' OR ')) +
						' | grep -Eio \'"url": *"https?://[^"]*\' | grep -Fi "$DOMAIN" | grep -Eic "$SPAM" || true)',
					'  if [ "${found:-0}" -gt 0 ]; then fail "search still shows $found spam page(s) under $DOMAIN"; else pass "search shows no spam page under $DOMAIN"; fi',
					'else',
					"  note 'Set BRAVE_API_KEY to search for spam pages under the domain.'",
					'fi'
				);
			}
		});
		(by.exposed || []).slice(0, 1).forEach((item) => {
			const paths = keep(item.data.paths || [], SAFE.path, 12);
			if (!paths.length) return;
			lines.push(
				'',
				'# ' + ids(by.exposed) + ' · Files that must stay closed (owners only)',
				shArray('EXPOSED', paths),
				'for path in "${EXPOSED[@]}"; do',
				'  code=$(status "$BASE$path")',
				'  case "$code" in',
				'    401 | 403 | 404 | 410) pass "$path answers $code" ;;',
				'    *) fail "$path answers $code; it must answer 403 or 404" ;;',
				'  esac',
				'done'
			);
		});
		(by.targeted || []).slice(0, 1).forEach((item) => {
			const data = item.data || {};
			const libs = (data.libs || [])
				.filter((row) => row && SAFE.libVer(row.name) && SAFE.libVer(row.version))
				.slice(0, 12);
			const certKinds = keep(data.certKinds || [], SAFE.key, 6);
			const breach = data.breachCount > 0;
			if (!libs.length && !certKinds.length && !breach) return;
			lines.push('', '# ' + ids(by.targeted) + ' · Attack and exploit signals on $HOST (public rechecks only)');
			if (libs.length) {
				lines.push(
					'page=$(curl -sL --max-time 25 "$BASE/" || true)',
					'while read -r name version; do',
					'  [ -n "$name" ] || continue',
					'  if printf \'%s\' "$page" | grep -Fq "$version"; then fail "the home page still embeds $name $version"; else pass "$name $version not seen on the home page"; fi',
					"done <<'LIBS'"
				);
				libs.forEach((row) => lines.push(row.name + ' ' + row.version));
				lines.push('LIBS');
			}
			if (certKinds.length) {
				lines.push(
					'cert=$(echo | openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 2>/dev/null || true)',
					'if [ -z "$cert" ]; then fail "no certificate was read from $HOST:443"; else pass "a live certificate is still served"; fi',
					'if curl -sS -o /dev/null --max-time 20 "$BASE/" 2>/dev/null; then pass "TLS chain still verifies"; else fail "curl could not verify TLS or reach $BASE/"; fi'
				);
			}
			if (breach) {
				lines.push(
					"note 'Breach-news mentions from GDELT are not rechecked here; search public incident reporting if this finding returns.'"
				);
			}
		});
		if (by.tls) {
			lines.push(
				'',
				'# ' + ids(by.tls) + ' · Certificate and uptime for $HOST',
				'WARN_DAYS=' + WARN_DAYS,
				'cert=$(echo | openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 2>/dev/null || true)',
				'if [ -z "$cert" ]; then',
				'  fail "no certificate was read from $HOST:443"',
				'elif printf \'%s\\n\' "$cert" | openssl x509 -noout -checkend $((WARN_DAYS * 86400)) >/dev/null; then',
				'  pass "the certificate is valid for more than $WARN_DAYS days ($(printf \'%s\\n\' "$cert" | openssl x509 -noout -enddate | cut -d= -f2))"',
				'else',
				'  fail "the certificate expires within $WARN_DAYS days"',
				'fi',
				'if curl -sS -o /dev/null --max-time 20 "$BASE/" 2>/dev/null; then pass \'the certificate chain verifies\'; else fail "curl could not verify the chain or reach $BASE/"; fi',
				'code=$(status -L "$BASE/")',
				'case "$code" in',
				'  2?? | 3??) pass "$BASE/ answers $code" ;;',
				'  *) fail "$BASE/ answers $code" ;;',
				'esac'
			);
		}
		lines.push('', 'exit "$FAILED"');
		return lines.join('\n') + '\n';
	}

	function mailPython(watch, by, line) {
		return [
			'#!/usr/bin/env python3',
			'"""' + line + ' · SPF, DKIM and DMARC for ' + watch.domain + ' (' + ids(by.mail) + ').',
			'',
			'pip install checkdmarc, then: python checkdmarc/check_mail.py',
			'Checks DKIM keys at the selectors the review found; set DKIM_SELECTORS="selector1 google" to check others. Exits 1 when a check fails.',
			'"""',
			'import json',
			'import os',
			'import re',
			'import shutil',
			'import subprocess',
			'import sys',
			'',
			'DOMAIN = ' + q(watch.domain),
			'LOOKUP_LIMIT = 10',
			'FOUND_SELECTORS = ' + q(foundSelectors(by).join(' ')),
			'FAILED = []',
			'',
			'',
			'def check(ok, text):',
			'    print(("PASS " if ok else "FAIL ") + text)',
			'    if not ok:',
			'        FAILED.append(text)',
			'',
			'',
			'def read_domain():',
			'    tool = shutil.which("checkdmarc")',
			'    if not tool:',
			'        sys.exit("checkdmarc is not installed: pip install checkdmarc")',
			'    out = subprocess.run([tool, DOMAIN, "-f", "json"], capture_output=True, text=True, check=False)',
			'    data = json.loads(out.stdout or "{}")',
			'    return data[0] if isinstance(data, list) else data',
			'',
			'',
			'def dkim_key(selector):',
			'    try:',
			'        import dns.resolver',
			'    except ImportError:',
			'        return None',
			'    try:',
			'        answer = dns.resolver.resolve(selector + "._domainkey." + DOMAIN, "TXT")',
			'    except Exception:',
			'        return ""',
			'    return "".join(b"".join(row.strings).decode("utf-8", "replace") for row in answer)',
			'',
			'',
			'def main():',
			'    data = read_domain()',
			'    spf = data.get("spf") or {}',
			'    record = spf.get("record") or ""',
			'    spf_error = "" if spf.get("valid") else str(spf.get("error") or "")',
			'    check(bool(spf.get("valid")), "SPF parses: " + (record or "no record") + (" (" + spf_error + ")" if spf_error else ""))',
			'    lookups = spf.get("dns_lookups")',
			'    if lookups is not None:',
			'        check(int(lookups) <= LOOKUP_LIMIT, "SPF uses %s of %d DNS lookups" % (lookups, LOOKUP_LIMIT))',
			'    check(bool(re.search(r"[~-]all\\s*$", record)), "SPF ends in -all or ~all")',
			'    dmarc = data.get("dmarc") or {}',
			'    tags = dmarc.get("tags") or {}',
			'    policy = str((tags.get("p") or {}).get("value") or "").lower()',
			'    check(bool(dmarc.get("valid")), "DMARC parses: " + (dmarc.get("record") or str(dmarc.get("error", "no record"))))',
			'    check(policy in ("quarantine", "reject"), "DMARC policy is quarantine or reject (p=%s)" % (policy or "none"))',
			'    check(bool((tags.get("rua") or {}).get("value")), "DMARC names a report address (rua)")',
			'    selectors = (os.environ.get("DKIM_SELECTORS") or FOUND_SELECTORS).split()',
			'    if not selectors:',
			'        print("NOTE The review found no DKIM key at the common selectors; set DKIM_SELECTORS to check yours, for example DKIM_SELECTORS=\\"selector1 google\\".")',
			'    for selector in selectors:',
			'        key = dkim_key(selector)',
			'        if key is None:',
			'            print("NOTE pip install dnspython to check DKIM keys.")',
			'            break',
			'        check(bool(re.search(r"(^|;)\\s*p=[A-Za-z0-9+/]", key)), "DKIM key published for selector " + selector)',
			'    return 1 if FAILED else 0',
			'',
			'',
			'if __name__ == "__main__":',
			'    sys.exit(main())',
			'',
		].join('\n');
	}

	const OWNER_GATE = [
		'if [ "${OWNER_APPROVED:-}" != yes ]; then',
		"  echo 'SKIP Set OWNER_APPROVED=yes only with the site owner'\"'\"'s written permission.'",
		'  exit 0',
		'fi',
	];

	function zapFiles(watch, by, line) {
		const rules = [];
		[].concat(...by.headers.map((item) => item.data.keys || [])).forEach((key) =>
			(ZAP_RULES[key] || []).forEach((rule) => {
				if (!rules.some((row) => row[0] === rule[0])) rules.push(rule);
			})
		);
		const script =
			[
				'#!/usr/bin/env bash',
				'# ' + line + ' · OWASP ZAP baseline scan of ' + watch.base + ' (' + ids(by.headers) + ')',
				'# Passive: ZAP spiders the site for a minute and reads the answers; it sends no attack. Needs Docker.',
				'set -euo pipefail',
				'cd "$(dirname "$0")"',
			]
				.concat(OWNER_GATE, [
					'chmod a+w . || true',
					'docker run --rm -v "$(pwd):/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t ' +
						sh(watch.base) +
						' -m 1 -c qa-lab-rules.tsv -I -r zap-report.html -J zap-report.json',
				])
				.join('\n') + '\n';
		const tsv =
			'# The rules this review flagged fail the scan; every other rule stays a warning.\n' +
			rules.map((rule) => rule[0] + '\tFAIL\t(' + rule[1] + ')').join('\n') +
			'\n';
		return [
			{ path: 'zap/zap-baseline.sh', content: script },
			{ path: 'zap/qa-lab-rules.tsv', content: tsv },
		];
	}

	function nucleiFiles(watch, by, line) {
		const paths = by.exposed ? keep([].concat(...by.exposed.map((item) => item.data.paths || [])), SAFE.path, 12) : [];
		const runs = [];
		if (by.headers)
			runs.push(
				'run -u ' +
					sh(watch.base) +
					' -tags exposure,misconfig -severity low,medium,high,critical -rl 10 -c 5 -timeout 10 -silent -jsonl -o nuclei-misconfig.jsonl'
			);
		if (paths.length)
			runs.push('run -u ' + sh(watch.base) + ' -t qa-lab-exposed.yaml -rl 10 -silent -jsonl -o nuclei-exposed.jsonl');
		if (!runs.length) return [];
		const script =
			[
				'#!/usr/bin/env bash',
				'# ' + line + ' · Nuclei exposure and misconfiguration templates against ' + watch.base,
				'# Uses a local nuclei binary, or the projectdiscovery/nuclei Docker image.',
				'set -uo pipefail',
				'cd "$(dirname "$0")" || exit 1',
			]
				.concat(
					OWNER_GATE,
					[
						'run() {',
						'  if command -v nuclei >/dev/null 2>&1; then nuclei "$@"; else docker run --rm -v "$(pwd):/w" -w /w projectdiscovery/nuclei:latest "$@"; fi',
						'}',
						'rm -f nuclei-*.jsonl',
					],
					runs,
					[
						"found=$(cat nuclei-*.jsonl 2>/dev/null | wc -l | tr -d ' ')",
						'if [ "${found:-0}" -gt 0 ]; then',
						'  echo "FAIL Nuclei matched $found time(s); see nuclei-*.jsonl"',
						'  exit 1',
						'fi',
						"echo 'PASS Nuclei matched nothing'",
					]
				)
				.join('\n') + '\n';
		const files = [{ path: 'nuclei/nuclei.sh', content: script }];
		if (paths.length) {
			files.push({
				path: 'nuclei/qa-lab-exposed.yaml',
				content: [
					'id: qa-lab-exposed-files',
					'',
					'info:',
					'  name: ' + q('Files QA-lab read on ' + watch.host),
					'  author: qa-lab',
					'  severity: high',
					'  description: ' +
						q(
							'Each path gave out content during the review (' +
								ids(by.exposed) +
								'). The template matches while one still answers 200.'
						),
					'  tags: exposure,qa-lab',
					'',
					'http:',
					'  - method: GET',
					'    path:',
				]
					.concat(
						paths.map((path) => '      - ' + q('{{BaseURL}}' + path)),
						[
							'    stop-at-first-match: false',
							'    matchers:',
							'      - type: status',
							'        status:',
							'          - 200',
							'',
						]
					)
					.join('\n'),
			});
		}
		return files;
	}

	function a11yFiles(watch, by, line) {
		const item = by.a11y[0];
		const paths = keep(item.data.paths || [], SAFE.path, 6);
		if (!paths.length) paths.push('/');
		const rules = keep(item.data.rules || [], SAFE.key, 10);
		const spec = [
			'// ' + line + ' · axe-core WCAG 2.1 AA retest for ' + watch.base + ' (' + ids(by.a11y) + ')',
			'// npm i -D @playwright/test @axe-core/playwright && npx playwright install chromium && npx playwright test axe/',
			'const { test, expect } = require("@playwright/test");',
			'const AxeBuilder = require("@axe-core/playwright").default;',
			'',
			'const BASE = ' + q(watch.base) + ';',
			'const PAGES = ' + JSON.stringify(paths) + ';',
			'const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];',
			'// The rules this review saw broken; the tags above already include them.',
			'const SEEN = ' + JSON.stringify(rules) + ';',
			'',
			'for (const path of PAGES) {',
			'  test(' + q(item.id + ' · axe WCAG 2.1 AA on ') + ' + path, async ({ page }) => {',
			'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
			'    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();',
			'    const found = result.violations.map((rule) => (SEEN.includes(rule.id) ? "again: " : "") + rule.id + " (" + rule.nodes.length + "): " + rule.help);',
			'    expect(found, "axe violations on " + path).toEqual([]);',
			'  });',
			'}',
			'',
		].join('\n');
		const config =
			JSON.stringify(
				{
					defaults: {
						standard: 'WCAG2AA',
						runners: ['axe', 'htmlcs'],
						timeout: 60000,
						chromeLaunchConfig: { args: ['--no-sandbox'] },
					},
					urls: paths.map((path) => watch.base + path),
				},
				null,
				2
			) + '\n';
		const runner = [
			'// ' + line + ' · Pa11y WCAG 2.1 AA retest for ' + watch.base + ' (' + ids(by.a11y) + ')',
			'// npm i -D pa11y && node pa11y/qa-lab-pa11y.js   (or: npx pa11y-ci --config pa11y/.pa11yci.json)',
			'const pa11y = require("pa11y");',
			'const config = require("./.pa11yci.json");',
			'',
			'(async () => {',
			'  let failed = 0;',
			'  for (const url of config.urls) {',
			'    const result = await pa11y(url, config.defaults);',
			'    const errors = result.issues.filter((issue) => issue.type === "error");',
			'    errors.forEach((issue) => console.log("FAIL " + url + " " + issue.code + " " + issue.selector + ": " + issue.message));',
			'    if (!errors.length) console.log("PASS " + url);',
			'    failed += errors.length;',
			'  }',
			'  process.exitCode = failed ? 1 : 0;',
			'})();',
			'',
		].join('\n');
		return [
			{ path: 'axe/qa-lab-axe.spec.js', content: spec },
			{ path: 'pa11y/.pa11yci.json', content: config },
			{ path: 'pa11y/qa-lab-pa11y.js', content: runner },
		];
	}

	function playwrightWatch(watch, by, line) {
		const tests = [];
		const linked = by.linked
			? keep([].concat(...by.linked.map((item) => (item.data.hosts || []).map((row) => row.host))), SAFE.host, 12)
			: [];
		const linkedPages = by.linked
			? keep([].concat(...by.linked.map((item) => item.data.pages || [])), SAFE.path, 6)
			: [];
		if (linked.length) {
			tests.push(
				'const FLAGGED = ' + JSON.stringify(linked) + ';',
				'for (const path of ' + JSON.stringify(linkedPages.length ? linkedPages : ['/']) + ') {',
				'  test(' + q(ids(by.linked) + ' · no flagged third-party host on ') + ' + path, async ({ page }) => {',
				'    const seen = new Set();',
				'    page.on("request", (req) => { try { seen.add(new URL(req.url()).hostname); } catch (error) { /* not a URL */ } });',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const linkedHosts = await page.evaluate(() => [...document.querySelectorAll("script[src], iframe[src], form[action], a[href]")].map((el) => {',
				'      try { return new URL(el.getAttribute("src") || el.getAttribute("action") || el.getAttribute("href"), location.href).hostname; } catch (error) { return ""; }',
				'    }));',
				'    linkedHosts.forEach((host) => seen.add(host));',
				'    const back = FLAGGED.filter((flagged) => [...seen].some((host) => host === flagged || host.endsWith("." + flagged)));',
				'    expect(back, "flagged hosts back on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		const hacked = by.hacked && by.hacked[0];
		const terms = hacked ? keep(hacked.data.terms || [], SAFE.term, 8) : [];
		const linkPaths = hacked ? keep(hacked.data.links || [], SAFE.path, 6) : [];
		if (terms.length && linkPaths.length) {
			tests.push(
				'const SPAM = ' + q(terms.map(ere).join('|')) + ';',
				'for (const path of ' + JSON.stringify(linkPaths) + ') {',
				'  test(' + q(ids(by.hacked) + ' · no hidden or spam links on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const bad = await page.evaluate((source) => {',
				'      const spam = new RegExp(source, "i");',
				'      return [...document.querySelectorAll("a[href]")].filter((link) => spam.test(link.textContent + " " + link.href)).map((link) => {',
				'        const style = getComputedStyle(link);',
				'        const box = link.getBoundingClientRect();',
				'        const hidden = style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0 || box.width < 2 || box.height < 2 || box.right < 0 || box.bottom < 0;',
				'        return (hidden ? "hidden " : "") + link.href;',
				'      });',
				'    }, SPAM);',
				'    expect(bad, "spam links on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (!tests.length) return [];
		return [
			{
				path: 'playwright/qa-lab-watch.spec.js',
				content: [
					'// ' + line + ' · linked hosts and spam links on ' + watch.base,
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-watch.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightPerf(watch, by, line) {
		const item = by.perf && by.perf[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const paths = item.data.paths && item.data.paths.length ? keep(item.data.paths, SAFE.path, 6) : ['/'];
		const wantHead = keys.some((key) => key === 'perf-head-order' || key === 'head-order');
		const wantCarbon = keys.some((key) => key === 'perf-carbon' || key === 'carbon');
		const wantCwv = keys.some(
			(key) => key === 'pf-cwv' || /^cwv\./.test(key) || /^pf-(lcp|cls|tbt|field|lighthouse)/.test(key)
		);
		if (!wantHead && !wantCarbon && !wantCwv) return [];
		const tests = [];
		const label = ids(by.perf);
		if (wantHead) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · head order on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const inversions = await page.evaluate(() => {',
				'      const nodes = [...document.head.querySelectorAll("meta[charset], meta[name=\\"viewport\\" i], title, script[src], link[rel=\\"stylesheet\\" i]")];',
				'      const weight = (el) => {',
				'        if (el.matches("meta[charset], meta[name=\\"viewport\\" i], title")) return 10;',
				'        if (el.matches("script[src]") && !el.async && !el.defer) return 6;',
				'        if (el.matches("link[rel=\\"stylesheet\\" i]")) return 5;',
				'        return 1;',
				'      };',
				'      const ranks = nodes.map(weight);',
				'      let count = 0;',
				'      for (let i = 0; i < ranks.length; i++)',
				'        for (let j = i + 1; j < ranks.length; j++) if (ranks[i] < ranks[j]) count++;',
				'      return count;',
				'    });',
				'    expect(inversions, "head order inversions on " + path).toBe(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantCarbon) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · transfer size on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const bytes = await page.evaluate(() => {',
				'      const nav = performance.getEntriesByType("navigation")[0];',
				'      let sum = nav && nav.transferSize ? nav.transferSize : 0;',
				'      performance.getEntriesByType("resource").forEach((row) => { if (row.transferSize) sum += row.transferSize; });',
				'      return sum;',
				'    });',
				'    expect(bytes, "transfer bytes on " + path).toBeGreaterThan(0);',
				'    expect(bytes, "carbon budget on " + path).toBeLessThan(4000000);',
				'  });',
				'}',
				''
			);
		}
		if (wantCwv) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · navigation timing on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const ms = await page.evaluate(() => {',
				'      const nav = performance.getEntriesByType("navigation")[0];',
				'      return nav ? Math.round(nav.loadEventEnd - nav.fetchStart) : -1;',
				'    });',
				'    expect(ms, "navigation timing on " + path).toBeGreaterThan(0);',
				'    expect(ms, "load budget on " + path).toBeLessThan(60000);',
				'  });',
				'}',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-perf.spec.js',
				content: [
					'// ' + line + ' · page speed on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-perf.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightSeo(watch, by, line) {
		const item = by.seo && by.seo[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const paths = item.data.paths && item.data.paths.length ? keep(item.data.paths, SAFE.path, 6) : ['/'];
		const wantTitle = keys.indexOf('seo-title-missing') !== -1;
		const wantDescription = keys.indexOf('seo-description-missing') !== -1;
		const wantCanonical = keys.indexOf('seo-canonical-missing') !== -1;
		const wantCanonicalSelf = keys.indexOf('seo-canonical-away') !== -1;
		const wantNoindex = keys.indexOf('seo-noindex') !== -1;
		const wantTitleLength = keys.indexOf('seo-title-length') !== -1;
		const wantHreflang = keys.indexOf('seo-hreflang') !== -1;
		const wantSitemap = keys.some((key) => key === 'seo-sitemap' || /^seo-sitemap-/.test(key));
		if (
			!wantTitle &&
			!wantDescription &&
			!wantCanonical &&
			!wantCanonicalSelf &&
			!wantNoindex &&
			!wantTitleLength &&
			!wantHreflang &&
			!wantSitemap
		)
			return [];
		const tests = [];
		const label = ids(by.seo);
		if (wantTitle) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · title on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    expect((await page.title()).trim().length, "title on " + path).toBeGreaterThan(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantDescription) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · meta description on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const text = await page.locator(\'meta[name="description"]\').first().getAttribute("content");',
				'    expect((text || "").trim().length, "meta description on " + path).toBeGreaterThan(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantCanonical) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · canonical on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const href = await page.locator(\'link[rel="canonical"]\').first().getAttribute("href");',
				'    expect((href || "").trim().length, "canonical on " + path).toBeGreaterThan(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantCanonicalSelf) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · canonical self on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const href = await page.locator(\'link[rel="canonical"]\').first().getAttribute("href");',
				'    const canonical = new URL(href || "", BASE + path).href;',
				'    expect(canonical, "canonical self on " + path).toBe(new URL(BASE + path).href);',
				'  });',
				'}',
				''
			);
		}
		if (wantNoindex) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · indexable on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const robots = (await page.locator(\'meta[name="robots"]\').first().getAttribute("content")) || "";',
				'    expect(robots.toLowerCase().includes("noindex"), "noindex on " + path).toBe(false);',
				'  });',
				'}',
				''
			);
		}
		if (wantTitleLength) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · title length on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    expect((await page.title()).trim().length, "title length on " + path).toBeLessThanOrEqual(60);',
				'  });',
				'}',
				''
			);
		}
		if (wantHreflang) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · hreflang on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const count = await page.locator(\'link[rel="alternate"][hreflang]\').count();',
				'    expect(count, "hreflang on " + path).toBeGreaterThan(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantSitemap) {
			tests.push(
				'test(' + q(label + ' · sitemap answers') + ', async ({ request }) => {',
				'  const robots = await request.get(BASE + "/robots.txt");',
				'  expect(robots.ok(), "robots.txt status").toBeTruthy();',
				'  const body = await robots.text();',
				'  const line = body.split(/\\r?\\n/).map((row) => row.trim()).find((row) => /^sitemap:/i.test(row));',
				'  expect(line, "sitemap line in robots.txt").toBeTruthy();',
				'  const raw = line.replace(/^sitemap:\\s*/i, "").trim();',
				'  const url = /^https?:/i.test(raw) ? raw : new URL(raw, BASE).href;',
				'  const map = await request.get(url);',
				'  expect(map.ok(), "sitemap fetch " + url).toBeTruthy();',
				'});',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-seo.spec.js',
				content: [
					'// ' + line + ' · search basics on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-seo.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightForms(watch, by, line) {
		const item = by.forms && by.forms[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const paths = item.data.paths && item.data.paths.length ? keep(item.data.paths, SAFE.path, 6) : ['/'];
		const wantLabel = keys.indexOf('forms-label') !== -1;
		const wantSubmit = keys.indexOf('forms-submit') !== -1;
		const wantInputType = keys.indexOf('forms-input-type') !== -1;
		const wantOverflow = keys.indexOf('ux-overflow') !== -1;
		if (!wantLabel && !wantSubmit && !wantInputType && !wantOverflow) return [];
		const tests = [];
		const label = ids(by.forms);
		if (wantLabel) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · field labels on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const unnamed = await page.evaluate(() => {',
				'      const visible = (el) => {',
				'        const style = getComputedStyle(el);',
				'        if (style.display === "none" || style.visibility === "hidden" || el.hidden) return false;',
				'        const box = el.getBoundingClientRect();',
				'        return box.width > 0 && box.height > 0;',
				'      };',
				'      const ids = new Set([...document.querySelectorAll("[id]")].map((node) => node.id));',
				'      const labelFor = new Map();',
				'      document.querySelectorAll("label[for]").forEach((node) => {',
				'        const id = node.getAttribute("for");',
				'        const text = (node.innerText || "").replace(/\\s+/g, " ").trim();',
				'        if (id && text) labelFor.set(id, text);',
				'      });',
				'      const bad = [];',
				'      document.querySelectorAll("input, select, textarea").forEach((el) => {',
				'        const type = (el.getAttribute("type") || "").toLowerCase();',
				'        if (["hidden", "submit", "button", "reset", "image"].includes(type)) return;',
				'        if (!visible(el)) return;',
				'        if ((el.getAttribute("aria-label") || "").trim()) return;',
				'        const refs = (el.getAttribute("aria-labelledby") || "").split(/\\s+/).filter(Boolean);',
				'        if (refs.some((id) => ids.has(id) && (document.getElementById(id).innerText || "").trim())) return;',
				'        if ((el.getAttribute("title") || "").trim()) return;',
				'        const wrap = el.closest("label");',
				'        if (wrap && (wrap.innerText || "").replace(/\\s+/g, " ").trim()) return;',
				'        if (el.id && labelFor.has(el.id)) return;',
				'        if ((el.getAttribute("placeholder") || "").trim()) {',
				'          bad.push("placeholder:" + (el.id || el.name || el.tagName.toLowerCase()));',
				'          return;',
				'        }',
				'        bad.push(el.id || el.name || el.tagName.toLowerCase());',
				'      });',
				'      return bad;',
				'    });',
				'    expect(unnamed, "unnamed fields on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantSubmit) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · form submit on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const bad = await page.evaluate(() => {',
				'      const out = [];',
				'      document.querySelectorAll("form").forEach((form, index) => {',
				'        const fields = [...form.querySelectorAll("input, select, textarea")].filter((el) => {',
				'          const type = (el.getAttribute("type") || "").toLowerCase();',
				'          return !["hidden", "submit", "button", "reset", "image"].includes(type) && !el.hidden;',
				'        });',
				'        if (fields.length < 2) return;',
				'        if (/^search$/i.test(form.getAttribute("role") || "")) return;',
				'        if (fields.some((el) => (el.getAttribute("type") || "").toLowerCase() === "search")) return;',
				'        if (form.getAttribute("onsubmit")) return;',
				'        const submits = [...form.querySelectorAll("button, input[type=submit], input[type=image]")].filter((el) => {',
				'          if (el.tagName === "BUTTON") {',
				'            const type = (el.getAttribute("type") || "").toLowerCase();',
				'            return type !== "button" && type !== "reset" && type !== "menu";',
				'          }',
				'          return true;',
				'        });',
				'        const where = form.id ? "form#" + form.id : "form " + (index + 1);',
				'        if (!submits.length) { out.push(where + ":no-submit"); return; }',
				'        if (submits.every((el) => el.disabled)) out.push(where + ":disabled");',
				'        const action = (form.getAttribute("action") || "").trim().toLowerCase();',
				'        if (/^(#|javascript:|about:blank)/.test(action) && !form.getAttribute("onsubmit")) out.push(where + ":dead");',
				'      });',
				'      return out;',
				'    });',
				'    expect(bad, "broken submit paths on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantInputType) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · input types on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const bad = await page.evaluate(() => {',
				'      const want = (el) => {',
				'        const hint = [el.name, el.id, el.getAttribute("autocomplete") || ""].join(" ").toLowerCase();',
				'        if (/e-?mail/.test(hint)) return "email";',
				'        if (/(?:^|[^a-z])(?:tel|telephone|phone|mobile)(?:[^a-z]|$)|tel-national/.test(hint)) return "tel";',
				'        if (/passw(?:or)?d|(?:^|[^a-z])pwd(?:[^a-z]|$)/.test(hint)) return "password";',
				'        return "";',
				'      };',
				'      const out = [];',
				'      document.querySelectorAll("input").forEach((el) => {',
				'        const type = (el.getAttribute("type") || "text").toLowerCase();',
				'        if (type !== "text" && type !== "") return;',
				'        const need = want(el);',
				'        if (need) out.push((el.id || el.name || "input") + ":want-" + need);',
				'      });',
				'      return out;',
				'    });',
				'    expect(bad, "wrong input types on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantOverflow) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · phone overflow on ') + ' + path, async ({ page }) => {',
				'    await page.setViewportSize({ width: 390, height: 844 });',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const problem = await page.evaluate(() => {',
				'      const root = document.documentElement;',
				'      const overflow = root.scrollWidth > root.clientWidth + 1;',
				'      const meta = document.querySelector(\'meta[name="viewport"]\');',
				'      const content = (meta && meta.getAttribute("content")) || "";',
				'      const match = /(?:^|[,;\\s])width\\s*=\\s*(\\d{3,5})/i.exec(content);',
				'      const fixed = match ? parseInt(match[1], 10) : 0;',
				'      if (overflow) return "horizontal-scroll";',
				'      if (fixed >= 500) return "viewport-width-" + fixed;',
				'      return "";',
				'    });',
				'    expect(problem, "phone overflow on " + path).toBe("");',
				'  });',
				'}',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-forms.spec.js',
				content: [
					'// ' + line + ' · forms and layout on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-forms.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightMedia(watch, by, line) {
		const item = by.media && by.media[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const paths = item.data.paths && item.data.paths.length ? keep(item.data.paths, SAFE.path, 6) : ['/'];
		const wantAltLink = keys.indexOf('media-alt-link') !== -1;
		const wantWide = keys.indexOf('media-wide') !== -1;
		const wantImgSize = keys.indexOf('pf-img-size') !== -1;
		const wantImgFormat = keys.indexOf('pf-img-format') !== -1;
		const wantImgLazy = keys.indexOf('pf-img-lazy') !== -1;
		const wantCls = keys.indexOf('pf-cls') !== -1;
		if (!wantAltLink && !wantWide && !wantImgSize && !wantImgFormat && !wantImgLazy && !wantCls) return [];
		const tests = [];
		const label = ids(by.media);
		if (wantAltLink) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · linked image alt on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const empty = await page.evaluate(() =>',
				'      [...document.querySelectorAll("a img")].filter((img) => !String(img.getAttribute("alt") || "").trim()).map((img) => img.currentSrc || img.src)',
				'    );',
				'    expect(empty, "linked images with empty alt on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantWide) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · intrinsic media width on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const wide = await page.evaluate(() => {',
				'      const phone = 430;',
				'      const widePx = (el) => {',
				'        const raw = el.getAttribute("width");',
				'        const n = raw ? parseInt(raw, 10) : 0;',
				'        return Number.isFinite(n) && n > phone ? n : 0;',
				'      };',
				'      return [...document.querySelectorAll("img[width], video[width], iframe[width], embed[width]")]',
				'        .map((el) => ({ tag: el.tagName, px: widePx(el) }))',
				'        .filter((row) => row.px > phone)',
				'        .map((row) => row.tag + " width=" + row.px);',
				'    });',
				'    expect(wide, "media wider than a phone screen on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantImgSize) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · image transfer size on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const heavy = await page.evaluate(() => {',
				'      const budget = 500000;',
				'      return performance.getEntriesByType("resource")',
				'        .filter((row) => /image\\//i.test(row.initiatorType || "") || /\\.(avif|gif|jpe?g|png|svg|webp)(\\?|$)/i.test(row.name))',
				'        .filter((row) => row.transferSize && row.transferSize > budget)',
				'        .map((row) => row.name + " " + row.transferSize + "b");',
				'    });',
				'    expect(heavy, "heavy images on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantImgFormat) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · modern image formats on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "load" });',
				'    const legacy = await page.evaluate(() => {',
				'      const floor = 50000;',
				'      return performance.getEntriesByType("resource")',
				'        .filter((row) => /\\.(jpe?g|png)(\\?|$)/i.test(row.name))',
				'        .filter((row) => row.transferSize && row.transferSize >= floor)',
				'        .map((row) => row.name);',
				'    });',
				'    expect(legacy, "large JPEG or PNG on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantImgLazy) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · hero lazy loading on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const lazyAbove = await page.evaluate(() => {',
				'      const fold = window.innerHeight || 800;',
				'      return [...document.querySelectorAll("img")].filter((img) => {',
				'        const box = img.getBoundingClientRect();',
				'        return box.top < fold && box.bottom > 0 && img.loading === "lazy";',
				'      }).map((img) => img.currentSrc || img.src);',
				'    });',
				'    expect(lazyAbove, "lazy-loaded hero images on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		if (wantCls) {
			tests.push(
				'for (const path of ' + JSON.stringify(paths) + ') {',
				'  test(' + q(label + ' · image dimensions on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const missing = await page.evaluate(() =>',
				'      [...document.querySelectorAll("img")].filter((img) => {',
				'        const w = img.getAttribute("width");',
				'        const h = img.getAttribute("height");',
				'        return !(String(w || "").trim() && String(h || "").trim());',
				'      }).map((img) => img.currentSrc || img.src)',
				'    );',
				'    expect(missing, "images without width and height on " + path).toEqual([]);',
				'  });',
				'}',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-media.spec.js',
				content: [
					'// ' + line + ' · media and images on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-media.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightGeo(watch, by, line) {
		const item = by.geo && by.geo[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const paths = item.data.paths && item.data.paths.length ? keep(item.data.paths, SAFE.path, 6) : ['/'];
		const homePaths =
			paths.indexOf('/') !== -1 ? paths : ['/'].concat(paths.filter((path) => path !== '/')).slice(0, 2);
		const llmsPaths = paths.filter((path) => /llms\.txt$/i.test(path));
		const wantLlms = keys.some((key) => key === 'geo-llms' || /^geo-llms-/.test(key));
		const wantCrawlers = keys.indexOf('geo-crawlers') !== -1 || keys.indexOf('geo-crawlers-partial') !== -1;
		const wantJsOnly = keys.indexOf('geo-js-only') !== -1;
		const wantEntity =
			keys.indexOf('geo-entity') !== -1 ||
			keys.indexOf('geo-entity-present') !== -1 ||
			keys.indexOf('geo-entity-none') !== -1;
		const wantNoai = keys.indexOf('geo-noai') !== -1;
		if (!wantLlms && !wantCrawlers && !wantJsOnly && !wantEntity && !wantNoai) return [];
		const tests = [];
		const label = ids(by.geo);
		if (wantCrawlers) {
			tests.push(
				'test(' + q(label + ' · answer crawlers in robots.txt') + ', async ({ request }) => {',
				'  const robots = await request.get(BASE + "/robots.txt");',
				'  expect(robots.ok(), "robots.txt status").toBeTruthy();',
				'  const body = await robots.text();',
				'  const tokens = ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"];',
				'  const lines = body.split(/\\r?\\n/);',
				'  let agent = "*";',
				'  const blocked = [];',
				'  for (const raw of lines) {',
				'    const row = raw.trim();',
				'    if (!row || row.startsWith("#")) continue;',
				'    const ua = row.match(/^User-agent:\\s*(.+)$/i);',
				'    if (ua) { agent = ua[1].trim(); continue; }',
				'    const dis = row.match(/^Disallow:\\s*(.*)$/i);',
				'    if (!dis) continue;',
				'    const path = dis[1].trim();',
				'    if (tokens.includes(agent) && (path === "/" || path === "/*")) blocked.push(agent);',
				'  }',
				'  expect(blocked, "answer bots blocked at /").toEqual([]);',
				'});',
				''
			);
		}
		if (wantLlms) {
			const targets = llmsPaths.length ? llmsPaths : ['/llms.txt'];
			tests.push(
				'for (const path of ' + JSON.stringify(targets) + ') {',
				'  test(' + q(label + ' · llms.txt on ') + ' + path, async ({ request }) => {',
				'    const res = await request.get(BASE + path);',
				'    expect(res.ok(), "llms.txt status on " + path).toBeTruthy();',
				'    expect((await res.text()).trim().length, "llms.txt body on " + path).toBeGreaterThan(0);',
				'  });',
				'}',
				''
			);
		}
		if (wantJsOnly) {
			tests.push(
				'for (const path of ' + JSON.stringify(homePaths) + ') {',
				'  test(' + q(label + ' · server-rendered text on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const chars = await page.evaluate(() => (document.body && document.body.innerText || "").replace(/\\s+/g, " ").trim().length);',
				'    expect(chars, "visible text on " + path).toBeGreaterThanOrEqual(300);',
				'  });',
				'}',
				''
			);
		}
		if (wantEntity) {
			tests.push(
				'for (const path of ' + JSON.stringify(homePaths) + ') {',
				'  test(' + q(label + ' · structured entity on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const types = await page.evaluate(() => {',
				'      const out = [];',
				'      document.querySelectorAll(\'script[type="application/ld+json"]\').forEach((node) => {',
				'        try {',
				'          const data = JSON.parse(node.textContent || "");',
				'          const rows = Array.isArray(data) ? data : [data];',
				'          rows.forEach((row) => { if (row && row["@type"]) out.push(String(row["@type"])); });',
				'        } catch (_) {}',
				'      });',
				'      return out;',
				'    });',
				'    expect(types.some((type) => /Organization|LocalBusiness|Corporation|WebSite/i.test(type)), "JSON-LD entity on " + path).toBe(true);',
				'  });',
				'}',
				''
			);
		}
		if (wantNoai) {
			tests.push(
				'for (const path of ' + JSON.stringify(homePaths) + ') {',
				'  test(' + q(label + ' · no noai on ') + ' + path, async ({ page }) => {',
				'    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });',
				'    const noai = await page.locator(\'meta[name="robots"]\').evaluateAll((els) =>',
				'      els.some((el) => (el.getAttribute("content") || "").toLowerCase().includes("noai"))',
				'    );',
				'    expect(noai, "noai meta on " + path).toBe(false);',
				'  });',
				'}',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-geo.spec.js',
				content: [
					'// ' + line + ' · AI visibility on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-geo.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}

	function playwrightPrivacy(watch, by, line) {
		const item = by.privacy && by.privacy[0];
		if (!item) return [];
		const keys = keep(item.data.keys || [], SAFE.key, 12);
		const hosts = (item.data.hosts || [])
			.filter((row) => row && SAFE.host(row.host))
			.slice(0, 12)
			.map((row) => ({
				host: row.host,
				scripts: Math.min(Number(row.scripts) || 0, 99),
				frames: Math.min(Number(row.frames) || 0, 99),
				cookies: Math.min(Number(row.cookies) || 0, 99),
				storage: Math.min(Number(row.storage) || 0, 99),
			}));
		const wantOrigins = keys.indexOf('an-origins') !== -1;
		const wantCookies = keys.indexOf('an-origins-cookies') !== -1;
		const wantStorage = keys.indexOf('an-origins-storage') !== -1;
		if (!wantOrigins && !wantCookies && !wantStorage) return [];
		if (!hosts.length) return [];
		const site = SAFE.host(watch.domain) ? watch.domain : watch.host;
		const baselineHosts = hosts.map((row) => row.host);
		const cookieBaseline = hosts.filter((row) => row.cookies > 0).length;
		const storageBaseline = hosts.filter((row) => row.storage > 0).length;
		const tests = [];
		const label = ids(by.privacy);
		const collectHostsFn = [
			'async function thirdPartyHosts(page) {',
			'  return page.evaluate((site) => {',
			'    const third = (host) => {',
			'      const h = String(host || "").toLowerCase().replace(/^\\./, "");',
			'      return h && h !== site && !h.endsWith("." + site);',
			'    };',
			'    const hosts = new Set();',
			'    document.querySelectorAll("script[src], iframe[src]").forEach((el) => {',
			'      try {',
			'        const h = new URL(el.src, location.href).hostname;',
			'        if (third(h)) hosts.add(h);',
			'      } catch (_) {}',
			'    });',
			'    performance.getEntriesByType("resource").forEach((row) => {',
			'      try {',
			'        const h = new URL(row.name).hostname;',
			'        if (third(h) && (row.initiatorType === "script" || row.initiatorType === "iframe")) hosts.add(h);',
			'      } catch (_) {}',
			'    });',
			'    return [...hosts].sort();',
			'  }, site);',
			'}',
			'',
		];
		if (wantOrigins) {
			tests.push(
				...collectHostsFn,
				'test(' + q(label + ' · outside hosts on /') + ', async ({ page }) => {',
				'  await page.goto(BASE + "/", { waitUntil: "networkidle" });',
				'  const seen = await thirdPartyHosts(page);',
				'  const extra = seen.filter((host) => ' + JSON.stringify(baselineHosts) + '.indexOf(host) === -1);',
				'  expect(extra, "new outside hosts").toEqual([]);',
				'  expect(seen.length, "outside host count").toBeLessThanOrEqual(' + baselineHosts.length + ');',
				'});',
				''
			);
		}
		if (wantCookies) {
			tests.push(
				'test(' + q(label + ' · pre-choice cookies on /') + ', async ({ page, context }) => {',
				'  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });',
				'  await page.waitForTimeout(2500);',
				'  const site = ' + q(site) + ';',
				'  const third = (domain) => {',
				'    const d = String(domain || "").replace(/^\\./, "").toLowerCase();',
				'    return d && d !== site && !d.endsWith("." + site);',
				'  };',
				'  const consent = /^(Optanon|CookieConsent|euconsent|didomi|cmplz_|cookieyes|uc_|_iub|osano|notice_|cookielawinfo|cookie_consent|consent)/i;',
				'  const cookies = await context.cookies();',
				'  const domains = [',
				'    ...new Set(',
				'      cookies',
				'        .filter((cookie) => third(cookie.domain) && !consent.test(cookie.name || ""))',
				'        .map((cookie) => String(cookie.domain || "").replace(/^\\./, "").toLowerCase())',
				'    ),',
				'  ];',
				'  expect(domains.length, "third-party cookie hosts before choice").toBeLessThanOrEqual(' + cookieBaseline + ');',
				'});',
				''
			);
		}
		if (wantStorage) {
			tests.push(
				'test(' + q(label + ' · frame storage before choice on /') + ', async ({ page }) => {',
				'  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });',
				'  const site = ' + q(site) + ';',
				'  let withStorage = 0;',
				'  for (const frame of page.frames()) {',
				'    let hostname = "";',
				'    try {',
				'      hostname = await frame.evaluate(() => location.hostname || "");',
				'    } catch (_) {',
				'      continue;',
				'    }',
				'    const domain = String(hostname || "").toLowerCase();',
				'    if (!domain || domain === site || domain.endsWith("." + site)) continue;',
				'    const local = await frame.evaluate(() => {',
				'      try {',
				'        return localStorage.length;',
				'      } catch (_) {',
				'        return 0;',
				'      }',
				'    });',
				'    const session = await frame.evaluate(() => {',
				'      try {',
				'        return sessionStorage.length;',
				'      } catch (_) {',
				'        return 0;',
				'      }',
				'    });',
				'    if (local > 0 || session > 0) withStorage += 1;',
				'  }',
				'  expect(withStorage, "third-party frames with storage").toBeLessThanOrEqual(' + storageBaseline + ');',
				'});',
				''
			);
		}
		return [
			{
				path: 'playwright/qa-lab-privacy.spec.js',
				content: [
					'// ' + line + ' · outside hosts on ' + watch.base + ' (' + label + ')',
					'// npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-privacy.spec.js',
					'const { test, expect } = require("@playwright/test");',
					'',
					'const BASE = ' + q(watch.base) + ';',
					'',
				]
					.concat(tests)
					.join('\n'),
			},
		];
	}


	// The pinned cases of a paid fix, as the Playwright suite qa-review-scripts.js writes for them.
	function pinnedSuite(report, watch, scripts) {
		const wanted = new Set([].concat(...watch.regressions.map((pin) => pin.cases || [])));
		if (!wanted.size || !scripts || typeof scripts.bundle !== 'function') return [];
		const cases = ((report && report.cases) || []).filter((item) => wanted.has(item.id));
		if (!cases.length) return [];
		const pack = scripts.bundle(report, cases, ['Playwright']);
		const suite = pack.files.find((file) => file.path === 'playwright/qa-lab.spec.ts');
		return suite ? [{ path: 'regressions/qa-lab-fixed.spec.ts', content: suite.content }] : [];
	}

	function workflowFile(watch, present) {
		const job = (id, name, steps, gate) =>
			['  ' + id + ':', '    name: ' + name].concat(
				gate ? ["    if: vars.OWNER_APPROVED == 'yes'"] : [],
				['    runs-on: ubuntu-latest', '    timeout-minutes: 20', '    steps:', '      - uses: actions/checkout@v4'],
				steps
			);
		const node = ['      - uses: actions/setup-node@v4', '        with:', '          node-version: 20'];
		const lines = [
			'# QA-lab watch for ' + watch.base,
			'# Copy this folder to the root of a repository. Secrets and variables are optional; see README.md.',
			'name: QA-lab watch',
			'on:',
			'  workflow_dispatch:',
			'  schedule:',
			'    - cron: "41 5 * * *"',
			'jobs:',
		];
		if (present['dig/qa-lab-dns.sh'])
			lines.push(
				...job('dns', 'DNS, mail and blocklists', [
					'      - run: bash dig/qa-lab-dns.sh',
					'        env:',
					'          DKIM_SELECTORS: ${{ vars.DKIM_SELECTORS }}',
				])
			);
		if (present['curl/qa-lab-http.sh']) {
			lines.push(
				...job('http', 'Lists, hosts, files and certificate', [
					'      - run: bash curl/qa-lab-http.sh',
					'        env:',
					'          WEBRISK_KEY: ${{ secrets.WEBRISK_KEY }}',
					'          URLHAUS_AUTH_KEY: ${{ secrets.URLHAUS_AUTH_KEY }}',
					'          BRAVE_API_KEY: ${{ secrets.BRAVE_API_KEY }}',
				])
			);
		}
		if (present['checkdmarc/check_mail.py']) {
			lines.push(
				...job('mail', 'checkdmarc', [
					'      - uses: actions/setup-python@v5',
					'        with:',
					'          python-version: "3.12"',
					'      - run: pip install checkdmarc',
					'      - run: python checkdmarc/check_mail.py',
					'        env:',
					'          DKIM_SELECTORS: ${{ vars.DKIM_SELECTORS }}',
				])
			);
		}
		const specs = [
			'playwright/qa-lab-watch.spec.js',
			'playwright/qa-lab-seo.spec.js',
			'playwright/qa-lab-forms.spec.js',
			'playwright/qa-lab-geo.spec.js',
			'playwright/qa-lab-media.spec.js',
			'playwright/qa-lab-privacy.spec.js',
			'playwright/qa-lab-perf.spec.js',
			'axe/qa-lab-axe.spec.js',
			'regressions/qa-lab-fixed.spec.ts',
		].filter((path) => present[path]);
		if (specs.length) {
			lines.push(
				...job(
					'browser',
					'Playwright and axe',
					node.concat([
						'      - run: npm init -y && npm i -D @playwright/test @axe-core/playwright',
						'      - run: npx playwright install --with-deps chromium',
						'      - run: npx playwright test ' + specs.join(' '),
					])
				)
			);
		}
		if (present['pa11y/.pa11yci.json'])
			lines.push(
				...job(
					'pa11y',
					'Pa11y',
					node.concat(['      - run: npm i -g pa11y-ci', '      - run: pa11y-ci --config pa11y/.pa11yci.json'])
				)
			);
		const owner = ['        env:', '          OWNER_APPROVED: ${{ vars.OWNER_APPROVED }}'];
		if (present['zap/zap-baseline.sh'])
			lines.push(...job('zap', 'OWASP ZAP baseline', ['      - run: bash zap/zap-baseline.sh'].concat(owner), true));
		if (present['nuclei/nuclei.sh'])
			lines.push(...job('nuclei', 'Nuclei', ['      - run: bash nuclei/nuclei.sh'].concat(owner), true));
		return lines.join('\n') + '\n';
	}

	const HOW = {
		'dig/qa-lab-dns.sh': 'bash dig/qa-lab-dns.sh',
		'curl/qa-lab-http.sh': 'bash curl/qa-lab-http.sh',
		'checkdmarc/check_mail.py': 'pip install checkdmarc && python checkdmarc/check_mail.py',
		'zap/zap-baseline.sh': 'OWNER_APPROVED=yes bash zap/zap-baseline.sh   # Docker',
		'nuclei/nuclei.sh': 'OWNER_APPROVED=yes bash nuclei/nuclei.sh   # nuclei or Docker',
		'playwright/qa-lab-watch.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-watch.spec.js',
		'playwright/qa-lab-perf.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-perf.spec.js',
		'playwright/qa-lab-seo.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-seo.spec.js',
		'playwright/qa-lab-forms.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-forms.spec.js',
		'playwright/qa-lab-geo.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-geo.spec.js',
		'playwright/qa-lab-media.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-media.spec.js',
		'playwright/qa-lab-privacy.spec.js':
			'npm i -D @playwright/test && npx playwright install chromium && npx playwright test playwright/qa-lab-privacy.spec.js',
		'axe/qa-lab-axe.spec.js':
			'npm i -D @playwright/test @axe-core/playwright && npx playwright test axe/qa-lab-axe.spec.js',
		'pa11y/qa-lab-pa11y.js':
			'npm i -D pa11y && node pa11y/qa-lab-pa11y.js   # or: npx pa11y-ci --config pa11y/.pa11yci.json',
		'regressions/qa-lab-fixed.spec.ts':
			'npm i -D @playwright/test && npx playwright test regressions/qa-lab-fixed.spec.ts',
	};

	/**
	 * Every watch script for the report, as { path, content } rows for QAReviewScripts.zip.
	 * opts: { lang, scripts: QAReviewScripts (for the pinned cases of a fix) }
	 */
	function files(report, options) {
		const opts = options || {};
		const watch = watchOf(report);
		const by = sections(watch);
		const sign = (report && report.signature && report.signature.mark) || '';
		const line = 'QA-lab URL Review · ' + watch.host + (sign ? ' · ' + sign : '');
		const out = [];
		if (by.blocklist || by.lookalike || by.mail || by.targeted)
			out.push({ path: 'dig/qa-lab-dns.sh', content: digScript(watch, by, line) });
		if (by.lists || by.linked || by.hacked || by.exposed || by.tls || by.targeted)
			out.push({ path: 'curl/qa-lab-http.sh', content: curlScript(watch, by, line) });
		if (by.mail) out.push({ path: 'checkdmarc/check_mail.py', content: mailPython(watch, by, line) });
		if (by.headers) out.push(...zapFiles(watch, by, line));
		if (by.headers || by.exposed) out.push(...nucleiFiles(watch, by, line));
		if (by.a11y) out.push(...a11yFiles(watch, by, line));
		out.push(...playwrightWatch(watch, by, line));
		out.push(...playwrightSeo(watch, by, line));
		out.push(...playwrightForms(watch, by, line));
		out.push(...playwrightGeo(watch, by, line));
		out.push(...playwrightMedia(watch, by, line));
		out.push(...playwrightPrivacy(watch, by, line));
		out.push(...playwrightPerf(watch, by, line));
		out.push(...pinnedSuite(report, watch, opts.scripts));
		if (!out.length) return [];
		const present = {};
		out.forEach((file) => {
			present[file.path] = true;
		});
		out.push({ path: '.github/workflows/qa-lab-watch.yml', content: workflowFile(watch, present) });
		const book = bookFor(opts.lang);
		const readme = ['# ' + line, '', fill(book.readmeIntro, { base: watch.base }), '', '## ' + book.readmeRun, ''];
		out.forEach((file) => {
			if (HOW[file.path]) readme.push('    ' + HOW[file.path]);
		});
		readme.push('', '## ' + book.readmeEnv, '', book.readmeEnvText, '');
		if (watch.regressions.length) {
			readme.push('## ' + book.readmePins, '');
			watch.regressions.forEach((pin) =>
				readme.push(
					'- ' +
						pin.id +
						' · ' +
						(pin.title || pin.key) +
						((pin.cases || []).length ? ' (' + pin.cases.join(', ') + ')' : '')
				)
			);
			readme.push('');
		}
		out.unshift({ path: 'README.md', content: readme.join('\n') });
		return out;
	}

	const api = { html, files, words, bookFor, TOOL_GROUPS, LOGOS, COPY, KINDS, ZAP_RULES, WATCH_LINE_FACE };
	if (typeof module === 'object' && module.exports) module.exports = api;
	else root.QAReviewWatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
