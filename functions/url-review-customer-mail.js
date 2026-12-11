/**
 * Mail to the asker: the report after a run, the return notes, and sign-in.
 * An unpaid report is cut here, so the hidden part of a line never leaves in mail.
 */
const findingsCopy = require('./url-review-findings-copy');
const fusion = require('./url-review-fusion');
const booking = require('./booking');
const mailFace = require('./mail-face');
const fixOffers = require('./url-review-fix-offers');
const csat = require('./url-review-csat');

const { FUSION, TEXT, ON_NIGHT } = fusion;
const SITE = 'https://qalabreview.com';
const DEEPER = 'qa@carlosandmunoz.com';
const ACCOUNT_PAGE = 'qa-review-account.html';
const ACCOUNT_URL = SITE + '/' + ACCOUNT_PAGE;
const LEGAL_URL = SITE + '/qa-review-legal.html';
const POSTAL = 'Calle 29 # 29-31, Medellín, Colombia (050016)';
const LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
const PAGE_FOR = {
	en: 'qa-review.html',
	es: 'qa-review-es.html',
	pt: 'qa-review-pt.html',
	de: 'qa-review-de.html',
	fr: 'qa-review-fr.html',
	it: 'qa-review-it.html',
};
const AREAS = ['SEO', 'GEO', 'Analytics', 'Security', 'Accessibility', 'Performance'];
const SHOWN_FINDINGS = 5;

const COPY = {
	en: {
		subjects: [
			'{host} scored {score}/100. The rest is under frost.',
			'{score}/100 for {host}. Here is where the points went.',
			'{host}: {score} out of 100, and a list worth reading.',
		],
		subjectPlain: 'Your review of {host} is in.',
		preheader: 'Six scores are open. {count} findings wait under the blur.',
		title: 'The review of {host} is in.',
		lead: 'The six scores are in the clear. The findings sit under frost, with just enough showing to tell which ones matter.',
		subjectClear: '{host} scored {score}/100 and passed every scored check.',
		preheaderClear: 'Six scores and no findings. The site passed every scored check.',
		leadClear: 'The six scores are in the clear, and the site passed every scored check. There are no findings to fix.',
		outOf: 'out of 100',
		pages: 'pages analyzed',
		pagesFound: 'of {n} found',
		cases: 'proposed test cases',
		findings: 'What to fix first',
		more: '+{n} more findings in the full report',
		open: 'Unlock the full report',
		openNote: 'From there you can download it, export the test cases, or print it.',
		reopen: 'Open the last report',
		another: 'Review another URL',
		deeper: 'Want to go deeper?',
		deeperLines: [
			'Want to evaluate more pages, more links, or more sites?',
			'Want full, real test cases run in any or all of the automation frameworks?',
		],
		deeperCta: 'Write to qa@carlosandmunoz.com',
		book: 'Book a 30-min call with Carlos',
		deeperSubject: 'Going deeper on {host}',
		fixTitle: 'Fix what it found',
		fixLines: [
			'Fix it yourself: Ask the report writes each fix for your stack, and a paid report includes one free re-check.',
			'Fixed-price packages from US${usd}, paid with PayPal, with a free re-review when the work is done.',
			'Or ask for a quote, answered within two working days, or book a 30-minute call.',
		],
		fixCta: 'See the ways to fix it',
		why: 'You get this because a review of {host} was run with this address at qalabreview.com.',
		stop: 'Stop follow-up notes',
		subjectOpen: '{host} scored {score}/100. The full report is open.',
		subjectRerun: 'Your review of {host} ran again and is in.',
		subjectStopped: 'Your review of {host} stopped before the last page.',
		titleStopped: 'The review of {host} stopped before the last page.',
		preheaderOpen: 'Six scores and {count} findings, all open.',
		leadOpen: 'The six scores and the findings are open, each line in full.',
		leadStopped: 'It stopped before the last page, so it covers the pages analyzed until then.',
		rerun:
			'Your earlier review of {host} failed on {date}. It ran again after the cause cleared, and this is the result, open at no charge.',
		rerunUndated:
			'Your earlier review of {host} failed. It ran again after the cause cleared, and this is the result, open at no charge.',
		openFull: 'Open the full report',
		account: 'Your reviews',
		kept: 'Kept until {date}',
		live: 'Public scores from this review may appear as a Live Report. Site owners who want it removed can write to qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, is responsible for your data.',
		legal: 'How it is used',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analytics',
			Security: 'Security',
			Accessibility: 'Accessibility',
			Performance: 'Performance',
		},
		page: [
			'Stop the follow-up notes?',
			'Stop them',
			'Done. No more follow-up notes go to {email}.',
			'This link no longer works.',
		],
	},
	es: {
		subjects: [
			'{host} sacó {score}/100. El resto sigue empañado.',
			'{score}/100 para {host}. Aquí está a dónde se fueron los puntos.',
			'{host}: {score} de 100, y una lista que vale la pena leer.',
		],
		subjectPlain: 'La revisión de {host} está lista.',
		preheader: 'Los seis puntajes están abiertos. {count} hallazgos esperan bajo el desenfoque.',
		title: 'La revisión de {host} está lista.',
		lead: 'Los seis puntajes están a la vista. Los hallazgos siguen empañados, con lo justo para saber cuáles importan.',
		subjectClear: '{host} sacó {score}/100 y pasó todas las comprobaciones con puntaje.',
		preheaderClear: 'Seis puntajes y ningún hallazgo. El sitio pasó todas las comprobaciones con puntaje.',
		leadClear:
			'Los seis puntajes están a la vista y el sitio pasó todas las comprobaciones con puntaje. No hay hallazgos que arreglar.',
		outOf: 'de 100',
		pages: 'páginas analizadas',
		pagesFound: 'de {n} encontradas',
		cases: 'casos de prueba propuestos',
		findings: 'Qué arreglar primero',
		more: '+{n} hallazgos más en el informe completo',
		open: 'Desbloquear el informe completo',
		openNote: 'Desde ahí lo descargas, exportas los casos de prueba o lo imprimes.',
		reopen: 'Abrir el último informe',
		another: 'Revisar otra URL',
		deeper: '¿Quieres ir más a fondo?',
		deeperLines: [
			'¿Quieres evaluar más páginas, más enlaces o más sitios?',
			'¿Quieres casos de prueba reales y completos, corridos en uno o en todos los frameworks de automatización?',
		],
		deeperCta: 'Escribe a qa@carlosandmunoz.com',
		book: 'Agenda una llamada de 30 min con Carlos',
		deeperSubject: 'Ir más a fondo con {host}',
		fixTitle: 'Arregla lo que encontró',
		fixLines: [
			'Arréglalo tú: Pregúntale al informe escribe cada arreglo para tu stack, y un informe pagado incluye una nueva revisión gratis.',
			'Paquetes de precio fijo desde US${usd}, con pago por PayPal y una nueva revisión gratis cuando el trabajo esté listo.',
			'O pide una cotización, con respuesta en dos días hábiles, o agenda una llamada de 30 minutos.',
		],
		fixCta: 'Ver las formas de arreglarlo',
		why: 'Recibes esto porque se hizo una revisión de {host} con este correo en qalabreview.com.',
		stop: 'Dejar de recibir notas',
		subjectOpen: '{host} sacó {score}/100. El informe completo está abierto.',
		subjectRerun: 'Tu revisión de {host} se hizo de nuevo y está lista.',
		subjectStopped: 'Tu revisión de {host} se detuvo antes de la última página.',
		titleStopped: 'La revisión de {host} se detuvo antes de la última página.',
		preheaderOpen: 'Seis puntajes y {count} hallazgos, todo abierto.',
		leadOpen: 'Los seis puntajes y los hallazgos están abiertos, cada línea completa.',
		leadStopped: 'Se detuvo antes de la última página, así que cubre las páginas analizadas hasta ese momento.',
		rerun:
			'Tu revisión anterior de {host} falló el {date}. Se hizo de nuevo cuando la causa se resolvió, y este es el resultado, abierto sin costo.',
		rerunUndated:
			'Tu revisión anterior de {host} falló. Se hizo de nuevo cuando la causa se resolvió, y este es el resultado, abierto sin costo.',
		openFull: 'Abrir el informe completo',
		account: 'Tus revisiones',
		kept: 'Se guarda hasta el {date}',
		live: 'Los puntajes públicos de esta revisión pueden aparecer como Live Report. Si eres dueño del sitio y quieres retirarlo, escribe a qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, es responsable de tus datos.',
		legal: 'Cómo se usan',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analítica',
			Security: 'Seguridad',
			Accessibility: 'Accesibilidad',
			Performance: 'Rendimiento',
		},
		page: [
			'¿Dejar de recibir las notas?',
			'Sí, detenerlas',
			'Listo. No llegarán más notas a {email}.',
			'Este enlace ya no sirve.',
		],
	},
	pt: {
		subjects: [
			'{host} tirou {score}/100. O resto está embaçado.',
			'{score}/100 para {host}. Veja para onde foram os pontos.',
			'{host}: {score} de 100, e uma lista que vale a leitura.',
		],
		subjectPlain: 'A revisão de {host} está pronta.',
		preheader: 'As seis notas estão abertas. {count} achados esperam sob o desfoque.',
		title: 'A revisão de {host} está pronta.',
		lead: 'As seis notas estão à vista. Os achados seguem embaçados, com o suficiente para saber quais importam.',
		subjectClear: '{host} tirou {score}/100 e passou em todas as verificações com nota.',
		preheaderClear: 'Seis notas e nenhum achado. O site passou em todas as verificações com nota.',
		leadClear:
			'As seis notas estão à vista e o site passou em todas as verificações com nota. Não há achados para corrigir.',
		outOf: 'de 100',
		pages: 'páginas analisadas',
		pagesFound: 'de {n} encontradas',
		cases: 'casos de teste propostos',
		findings: 'O que corrigir primeiro',
		more: '+{n} achados no relatório completo',
		open: 'Desbloquear o relatório completo',
		openNote: 'De lá você baixa, exporta os casos de teste ou imprime.',
		reopen: 'Abrir o último relatório',
		another: 'Revisar outra URL',
		deeper: 'Quer ir mais fundo?',
		deeperLines: [
			'Quer avaliar mais páginas, mais links ou mais sites?',
			'Quer casos de teste reais e completos, rodando em um ou em todos os frameworks de automação?',
		],
		deeperCta: 'Escreva para qa@carlosandmunoz.com',
		book: 'Agende uma conversa de 30 min com o Carlos',
		deeperSubject: 'Ir mais fundo com {host}',
		fixTitle: 'Corrija o que ela encontrou',
		fixLines: [
			'Corrija você mesmo: Pergunte ao relatório escreve cada correção para o seu stack, e um relatório pago inclui uma nova revisão grátis.',
			'Pacotes de preço fixo a partir de US${usd}, pagos com PayPal, com uma nova revisão grátis quando o trabalho estiver pronto.',
			'Ou peça um orçamento, respondido em dois dias úteis, ou agende uma conversa de 30 minutos.',
		],
		fixCta: 'Ver as formas de corrigir',
		why: 'Você recebe isto porque uma revisão de {host} foi feita com este e-mail em qalabreview.com.',
		stop: 'Parar de receber notas',
		subjectOpen: '{host} tirou {score}/100. O relatório completo está aberto.',
		subjectRerun: 'Sua revisão de {host} rodou de novo e está pronta.',
		subjectStopped: 'Sua revisão de {host} parou antes da última página.',
		titleStopped: 'A revisão de {host} parou antes da última página.',
		preheaderOpen: 'Seis notas e {count} achados, tudo aberto.',
		leadOpen: 'As seis notas e os achados estão abertos, cada linha completa.',
		leadStopped: 'Ela parou antes da última página, então cobre as páginas analisadas até ali.',
		rerun:
			'Sua revisão anterior de {host} falhou em {date}. Ela rodou de novo quando a causa foi resolvida, e este é o resultado, aberto sem custo.',
		rerunUndated:
			'Sua revisão anterior de {host} falhou. Ela rodou de novo quando a causa foi resolvida, e este é o resultado, aberto sem custo.',
		openFull: 'Abrir o relatório completo',
		account: 'Suas revisões',
		kept: 'Guardado até {date}',
		live: 'As notas públicas desta revisão podem aparecer como Live Report. Se o site é seu e você quer removê-lo, escreva para qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, é o responsável pelos seus dados.',
		legal: 'Como são usados',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analytics',
			Security: 'Segurança',
			Accessibility: 'Acessibilidade',
			Performance: 'Desempenho',
		},
		page: [
			'Parar as notas?',
			'Sim, parar',
			'Pronto. Nenhuma nota a mais vai para {email}.',
			'Este link não vale mais.',
		],
	},
	de: {
		subjects: [
			'{host} hat {score}/100. Der Rest liegt unter Milchglas.',
			'{score}/100 für {host}. Wo die Punkte verloren gingen.',
			'{host}: {score} von 100 und eine Liste, die sich lohnt.',
		],
		subjectPlain: 'Die Prüfung von {host} ist fertig.',
		preheader: 'Die sechs Werte sind offen. {count} Befunde warten unter der Unschärfe.',
		title: 'Die Prüfung von {host} ist fertig.',
		lead: 'Die sechs Werte liegen offen. Die Befunde stehen unter Milchglas, gerade so sichtbar, dass man erkennt, welche zählen.',
		subjectClear: '{host} hat {score}/100 und besteht alle bewerteten Checks.',
		preheaderClear: 'Sechs Werte, keine Befunde. Die Website besteht alle bewerteten Checks.',
		leadClear:
			'Die sechs Werte liegen offen, und die Website besteht alle bewerteten Checks. Es gibt nichts zu beheben.',
		outOf: 'von 100',
		pages: 'geprüfte Seiten',
		pagesFound: 'von {n} gefundenen',
		cases: 'vorgeschlagene Testfälle',
		findings: 'Was zuerst zu beheben ist',
		more: '+{n} weitere Befunde im vollständigen Bericht',
		open: 'Vollständigen Bericht freischalten',
		openNote: 'Dort können Sie ihn herunterladen, die Testfälle exportieren oder drucken.',
		reopen: 'Letzten Bericht öffnen',
		another: 'Eine andere URL prüfen',
		deeper: 'Möchten Sie tiefer gehen?',
		deeperLines: [
			'Mehr Seiten, mehr Links oder mehr Websites prüfen?',
			'Echte, vollständige Testfälle in einem oder allen Automatisierungs-Frameworks ausführen?',
		],
		deeperCta: 'Schreiben Sie an qa@carlosandmunoz.com',
		book: 'Buchen Sie ein 30-Minuten-Gespräch mit Carlos',
		deeperSubject: 'Tiefer gehen mit {host}',
		fixTitle: 'Beheben, was sie gefunden hat',
		fixLines: [
			'Selbst beheben: Den Bericht fragen schreibt jede Korrektur für Ihren Stack, und ein bezahlter Bericht enthält eine kostenlose Nachprüfung.',
			'Pakete zum Festpreis ab US${usd}, bezahlt mit PayPal, mit kostenloser Nachprüfung, sobald die Arbeit erledigt ist.',
			'Oder fragen Sie ein Angebot an, beantwortet innerhalb von zwei Werktagen, oder buchen Sie ein 30-Minuten-Gespräch.',
		],
		fixCta: 'Wege zur Behebung ansehen',
		why: 'Sie erhalten diese Nachricht, weil mit dieser Adresse eine Prüfung von {host} auf qalabreview.com gestartet wurde.',
		stop: 'Keine Notizen mehr',
		subjectOpen: '{host} hat {score}/100. Der vollständige Bericht ist offen.',
		subjectRerun: 'Ihre Prüfung von {host} lief erneut und ist fertig.',
		subjectStopped: 'Ihre Prüfung von {host} hat vor der letzten Seite angehalten.',
		titleStopped: 'Die Prüfung von {host} hat vor der letzten Seite angehalten.',
		preheaderOpen: 'Sechs Werte und {count} Befunde, alles offen.',
		leadOpen: 'Die sechs Werte und die Befunde liegen offen, jede Zeile vollständig.',
		leadStopped: 'Sie hat vor der letzten Seite angehalten und umfasst die bis dahin geprüften Seiten.',
		rerun:
			'Ihre frühere Prüfung von {host} ist am {date} fehlgeschlagen. Sie lief erneut, nachdem die Ursache behoben war. Hier ist das Ergebnis, offen und kostenlos.',
		rerunUndated:
			'Ihre frühere Prüfung von {host} ist fehlgeschlagen. Sie lief erneut, nachdem die Ursache behoben war. Hier ist das Ergebnis, offen und kostenlos.',
		openFull: 'Vollständigen Bericht öffnen',
		account: 'Ihre Prüfungen',
		kept: 'Gespeichert bis {date}',
		live: 'Öffentliche Werte aus dieser Prüfung können als Live Report erscheinen. Gehört Ihnen die Website und soll er entfernt werden, schreiben Sie an qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, ist für Ihre Daten verantwortlich.',
		legal: 'Wie sie verwendet werden',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analytics',
			Security: 'Sicherheit',
			Accessibility: 'Barrierefreiheit',
			Performance: 'Leistung',
		},
		page: [
			'Keine Notizen mehr?',
			'Ja, stoppen',
			'Erledigt. An {email} gehen keine Notizen mehr.',
			'Dieser Link gilt nicht mehr.',
		],
	},
	fr: {
		subjects: [
			'{host} obtient {score}/100. Le reste est sous verre dépoli.',
			'{score}/100 pour {host}. Voici où sont partis les points.',
			'{host} : {score} sur 100, et une liste qui vaut la lecture.',
		],
		subjectPlain: 'La revue de {host} est prête.',
		preheader: 'Les six notes sont ouvertes. {count} constats attendent sous le flou.',
		title: 'La revue de {host} est prête.',
		lead: 'Les six notes sont à découvert. Les constats restent sous verre dépoli, juste assez visibles pour savoir lesquels comptent.',
		subjectClear: '{host} obtient {score}/100 et réussit tous les contrôles notés.',
		preheaderClear: 'Six notes et aucun constat. Le site réussit tous les contrôles notés.',
		leadClear:
			"Les six notes sont à découvert, et le site réussit tous les contrôles notés. Il n'y a aucun constat à corriger.",
		outOf: 'sur 100',
		pages: 'pages analysées',
		pagesFound: 'sur {n} trouvées',
		cases: 'cas de test proposés',
		findings: 'À corriger en premier',
		more: '+{n} autres constats dans le rapport complet',
		open: 'Débloquer le rapport complet',
		openNote: "De là, vous pouvez le télécharger, exporter les cas de test ou l'imprimer.",
		reopen: 'Ouvrir le dernier rapport',
		another: 'Analyser une autre URL',
		deeper: "Envie d'aller plus loin ?",
		deeperLines: [
			'Évaluer plus de pages, plus de liens ou plus de sites ?',
			"Faire tourner de vrais cas de test complets dans un ou tous les frameworks d'automatisation ?",
		],
		deeperCta: 'Écrivez à qa@carlosandmunoz.com',
		book: 'Réservez un appel de 30 min avec Carlos',
		deeperSubject: 'Aller plus loin avec {host}',
		fixTitle: "Corriger ce qu'elle a trouvé",
		fixLines: [
			'Corrigez vous-même : Interroger le rapport rédige chaque correctif pour votre stack, et un rapport payé inclut une nouvelle vérification gratuite.',
			'Forfaits à prix fixe dès US${usd}, payés avec PayPal, avec une nouvelle revue gratuite une fois le travail terminé.',
			'Ou demandez un devis, avec une réponse sous deux jours ouvrés, ou réservez un appel de 30 minutes.',
		],
		fixCta: 'Voir les façons de corriger',
		why: "Vous recevez ce message parce qu'une revue de {host} a été lancée avec cette adresse sur qalabreview.com.",
		stop: 'Ne plus recevoir de notes',
		subjectOpen: '{host} obtient {score}/100. Le rapport complet est ouvert.',
		subjectRerun: 'Votre revue de {host} a été relancée et elle est prête.',
		subjectStopped: "Votre revue de {host} s'est arrêtée avant la dernière page.",
		titleStopped: "La revue de {host} s'est arrêtée avant la dernière page.",
		preheaderOpen: 'Six notes et {count} constats, tout est ouvert.',
		leadOpen: 'Les six notes et les constats sont ouverts, chaque ligne en entier.',
		leadStopped: "Elle s'est arrêtée avant la dernière page et couvre les pages analysées jusque-là.",
		rerun:
			'Votre revue précédente de {host} a échoué le {date}. Elle a été relancée une fois la cause levée, et voici le résultat, ouvert sans frais.',
		rerunUndated:
			'Votre revue précédente de {host} a échoué. Elle a été relancée une fois la cause levée, et voici le résultat, ouvert sans frais.',
		openFull: 'Ouvrir le rapport complet',
		account: 'Vos revues',
		kept: "Conservé jusqu'au {date}",
		live: 'Les notes publiques de cette revue peuvent paraître dans un Live Report. Si le site vous appartient et que vous voulez le retirer, écrivez à qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, est responsable de vos données.',
		legal: 'Comment elles sont utilisées',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analytics',
			Security: 'Sécurité',
			Accessibility: 'Accessibilité',
			Performance: 'Performance',
		},
		page: [
			'Arrêter les notes ?',
			'Oui, arrêter',
			"C'est fait. Plus aucune note n'ira à {email}.",
			"Ce lien n'est plus valide.",
		],
	},
	it: {
		subjects: [
			'{host} ha preso {score}/100. Il resto è sotto vetro smerigliato.',
			'{score}/100 per {host}. Ecco dove sono finiti i punti.',
			'{host}: {score} su 100, e una lista che vale la pena leggere.',
		],
		subjectPlain: 'La revisione di {host} è pronta.',
		preheader: 'I sei punteggi sono aperti. {count} rilievi aspettano sotto la sfocatura.',
		title: 'La revisione di {host} è pronta.',
		lead: 'I sei punteggi sono in chiaro. I rilievi restano sotto vetro smerigliato, quanto basta per capire quali contano.',
		subjectClear: '{host} ha preso {score}/100 e ha superato tutti i controlli con punteggio.',
		preheaderClear: 'Sei punteggi e nessun rilievo. Il sito ha superato tutti i controlli con punteggio.',
		leadClear:
			'I sei punteggi sono in chiaro e il sito ha superato tutti i controlli con punteggio. Non ci sono rilievi da sistemare.',
		outOf: 'su 100',
		pages: 'pagine analizzate',
		pagesFound: 'su {n} trovate',
		cases: 'casi di test proposti',
		findings: 'Cosa sistemare prima',
		more: '+{n} altri rilievi nel report completo',
		open: 'Sblocca il report completo',
		openNote: 'Da lì puoi scaricarlo, esportare i casi di test o stamparlo.',
		reopen: "Apri l'ultimo report",
		another: 'Rivedi un altro URL',
		deeper: 'Vuoi andare più a fondo?',
		deeperLines: [
			'Valutare più pagine, più link o più siti?',
			'Eseguire casi di test reali e completi in uno o in tutti i framework di automazione?',
		],
		deeperCta: 'Scrivi a qa@carlosandmunoz.com',
		book: 'Prenota una chiamata di 30 minuti con Carlos',
		deeperSubject: 'Andare più a fondo con {host}',
		fixTitle: 'Correggi ciò che ha trovato',
		fixLines: [
			'Correggi da solo: Chiedi al report scrive ogni correzione per il tuo stack, e un report pagato include una nuova verifica gratuita.',
			'Pacchetti a prezzo fisso da US${usd}, pagati con PayPal, con una nuova revisione gratuita a lavoro finito.',
			'Oppure chiedi un preventivo, con risposta entro due giorni lavorativi, o prenota una chiamata di 30 minuti.',
		],
		fixCta: 'Vedi i modi per correggere',
		why: 'Ricevi questo messaggio perché con questo indirizzo è stata avviata una revisione di {host} su qalabreview.com.',
		stop: 'Non ricevere più note',
		subjectOpen: '{host} ha preso {score}/100. Il report completo è aperto.',
		subjectRerun: 'La tua revisione di {host} è stata rifatta ed è pronta.',
		subjectStopped: "La tua revisione di {host} si è fermata prima dell'ultima pagina.",
		titleStopped: "La revisione di {host} si è fermata prima dell'ultima pagina.",
		preheaderOpen: 'Sei punteggi e {count} rilievi, tutto aperto.',
		leadOpen: 'I sei punteggi e i rilievi sono aperti, ogni riga per intero.',
		leadStopped: "Si è fermata prima dell'ultima pagina, quindi copre le pagine analizzate fin lì.",
		rerun:
			'La tua revisione precedente di {host} non è riuscita il {date}. È stata rifatta quando la causa è stata risolta, ed ecco il risultato, aperto senza costi.',
		rerunUndated:
			'La tua revisione precedente di {host} non è riuscita. È stata rifatta quando la causa è stata risolta, ed ecco il risultato, aperto senza costi.',
		openFull: 'Apri il report completo',
		account: 'Le tue revisioni',
		kept: 'Conservato fino al {date}',
		live: 'I punteggi pubblici di questa revisione possono comparire in un Live Report. Se il sito è tuo e vuoi rimuoverlo, scrivi a qa@carlosandmunoz.com.',
		controller: 'Carlos A. Muñoz, {postal}, è responsabile dei tuoi dati.',
		legal: 'Come vengono usati',
		areas: {
			SEO: 'SEO',
			GEO: 'GEO',
			Analytics: 'Analytics',
			Security: 'Sicurezza',
			Accessibility: 'Accessibilità',
			Performance: 'Prestazioni',
		},
		page: [
			'Fermare le note?',
			'Sì, fermale',
			"Fatto. Nessun'altra nota arriverà a {email}.",
			'Questo link non è più valido.',
		],
	},
};

const PDF_COPY = {
	en: {
		badgeOpen: 'Full report',
		attachedOpen: 'The full report is attached as a PDF.',
		fileOpen: 'report',
		badge: 'Blurred preview',
		note: 'The opening of each line is readable. The rest stays blurred until the report is unlocked.',
		findings: 'Findings',
		cases: 'Proposed test cases',
		moreCases: '+{n} more cases in the full report',
		unlock: 'Unlock the full report',
		attached: 'The blurred report is attached as a PDF.',
		fails: 'fail now',
		risks: 'at risk',
		read: 'Analyzed on {date}',
		file: 'blurred-report',
		sev: { critical: 'critical', high: 'high', medium: 'medium', low: 'low' },
	},
	es: {
		badgeOpen: 'Informe completo',
		attachedOpen: 'El informe completo va adjunto en PDF.',
		fileOpen: 'informe',
		badge: 'Vista previa empañada',
		note: 'El comienzo de cada línea se puede leer. El resto sigue empañado hasta desbloquear el informe.',
		findings: 'Hallazgos',
		cases: 'Casos de prueba propuestos',
		moreCases: '+{n} casos más en el informe completo',
		unlock: 'Desbloquear el informe completo',
		attached: 'El informe empañado va adjunto en PDF.',
		fails: 'fallan ahora',
		risks: 'en riesgo',
		read: 'Analizado el {date}',
		file: 'informe-empanado',
		sev: { critical: 'crítico', high: 'alto', medium: 'medio', low: 'bajo' },
	},
	pt: {
		badgeOpen: 'Relatório completo',
		attachedOpen: 'O relatório completo vai anexado em PDF.',
		fileOpen: 'relatorio',
		badge: 'Prévia embaçada',
		note: 'O início de cada linha pode ser lido. O resto fica embaçado até o relatório ser desbloqueado.',
		findings: 'Achados',
		cases: 'Casos de teste propostos',
		moreCases: '+{n} casos a mais no relatório completo',
		unlock: 'Desbloquear o relatório completo',
		attached: 'O relatório embaçado vai anexado em PDF.',
		fails: 'falham agora',
		risks: 'em risco',
		read: 'Analisado em {date}',
		file: 'relatorio-embacado',
		sev: { critical: 'crítico', high: 'alto', medium: 'médio', low: 'baixo' },
	},
	de: {
		badgeOpen: 'Vollständiger Bericht',
		attachedOpen: 'Der vollständige Bericht liegt als PDF bei.',
		fileOpen: 'bericht',
		badge: 'Verschwommene Vorschau',
		note: 'Der Anfang jeder Zeile ist lesbar. Der Rest bleibt verschwommen, bis der Bericht freigeschaltet ist.',
		findings: 'Befunde',
		cases: 'Vorgeschlagene Testfälle',
		moreCases: '+{n} weitere Fälle im vollständigen Bericht',
		unlock: 'Vollständigen Bericht freischalten',
		attached: 'Der verschwommene Bericht liegt als PDF bei.',
		fails: 'schlagen fehl',
		risks: 'gefährdet',
		read: 'Geprüft am {date}',
		file: 'verschwommener-bericht',
		sev: { critical: 'kritisch', high: 'hoch', medium: 'mittel', low: 'niedrig' },
	},
	fr: {
		badgeOpen: 'Rapport complet',
		attachedOpen: 'Le rapport complet est joint en PDF.',
		fileOpen: 'rapport',
		badge: 'Aperçu flouté',
		note: "Le début de chaque ligne est lisible. Le reste reste flou jusqu'au déverrouillage du rapport.",
		findings: 'Constats',
		cases: 'Cas de test proposés',
		moreCases: '+{n} cas de plus dans le rapport complet',
		unlock: 'Déverrouiller le rapport complet',
		attached: 'Le rapport flouté est joint en PDF.',
		fails: 'échouent',
		risks: 'à risque',
		read: 'Analysé le {date}',
		file: 'rapport-floute',
		sev: { critical: 'critique', high: 'élevé', medium: 'moyen', low: 'faible' },
	},
	it: {
		badgeOpen: 'Rapporto completo',
		attachedOpen: 'Il rapporto completo è allegato in PDF.',
		fileOpen: 'rapporto',
		badge: 'Anteprima sfocata',
		note: "L'inizio di ogni riga è leggibile. Il resto resta sfocato finché il rapporto non viene sbloccato.",
		findings: 'Risultati',
		cases: 'Casi di test proposti',
		moreCases: '+{n} casi in più nel rapporto completo',
		unlock: 'Sblocca il rapporto completo',
		attached: 'Il rapporto sfocato è allegato in PDF.',
		fails: 'falliscono ora',
		risks: 'a rischio',
		read: 'Analizzato il {date}',
		file: 'rapporto-sfocato',
		sev: { critical: 'critico', high: 'alto', medium: 'medio', low: 'basso' },
	},
};
// The lead and preheader of a review with no score, so the mail never mentions six scores it does not show.
const PLAIN = {
	en: {
		lead: 'The findings sit under frost, with just enough showing to tell which ones matter.',
		leadOpen: 'The findings are open, each line in full.',
		preheader: '{count} findings wait under the blur.',
		preheaderOpen: '{count} findings, all open.',
		leadClear: 'No findings came up on the pages analyzed, so there is nothing to fix.',
		preheaderClear: 'No findings came up on the pages analyzed.',
	},
	es: {
		lead: 'Los hallazgos siguen empañados, con lo justo para saber cuáles importan.',
		leadOpen: 'Los hallazgos están abiertos, cada línea completa.',
		preheader: '{count} hallazgos esperan bajo el desenfoque.',
		preheaderOpen: '{count} hallazgos, todo abierto.',
		leadClear: 'No salió ningún hallazgo en las páginas analizadas, así que no hay nada que arreglar.',
		preheaderClear: 'No salió ningún hallazgo en las páginas analizadas.',
	},
	pt: {
		lead: 'Os achados seguem embaçados, com o suficiente para saber quais importam.',
		leadOpen: 'Os achados estão abertos, cada linha completa.',
		preheader: '{count} achados esperam sob o desfoque.',
		preheaderOpen: '{count} achados, tudo aberto.',
		leadClear: 'Nenhum achado apareceu nas páginas analisadas, então não há nada para corrigir.',
		preheaderClear: 'Nenhum achado apareceu nas páginas analisadas.',
	},
	de: {
		lead: 'Die Befunde stehen unter Milchglas, gerade so sichtbar, dass man erkennt, welche zählen.',
		leadOpen: 'Die Befunde liegen offen, jede Zeile vollständig.',
		preheader: '{count} Befunde warten unter der Unschärfe.',
		preheaderOpen: '{count} Befunde, alles offen.',
		leadClear: 'Auf den geprüften Seiten gab es keine Befunde, es gibt also nichts zu beheben.',
		preheaderClear: 'Auf den geprüften Seiten gab es keine Befunde.',
	},
	fr: {
		lead: 'Les constats restent sous verre dépoli, juste assez visibles pour savoir lesquels comptent.',
		leadOpen: 'Les constats sont ouverts, chaque ligne en entier.',
		preheader: '{count} constats attendent sous le flou.',
		preheaderOpen: '{count} constats, tout est ouvert.',
		leadClear: 'Aucun constat sur les pages analysées, donc rien à corriger.',
		preheaderClear: 'Aucun constat sur les pages analysées.',
	},
	it: {
		lead: 'I rilievi restano sotto vetro smerigliato, quanto basta per capire quali contano.',
		leadOpen: 'I rilievi sono aperti, ogni riga per intero.',
		preheader: '{count} rilievi aspettano sotto la sfocatura.',
		preheaderOpen: '{count} rilievi, tutto aperto.',
		leadClear: "Nessun rilievo nelle pagine analizzate, quindi non c'è niente da sistemare.",
		preheaderClear: 'Nessun rilievo nelle pagine analizzate.',
	},
};
const FIX_LABEL = {
	en: 'Fix',
	es: 'Cómo arreglarlo',
	pt: 'Como corrigir',
	de: 'So beheben Sie es',
	fr: 'Correctif',
	it: 'Come correggere',
};
// The comparison card's wording on the page (js/qa-review-compare-copy.js).
const CMP_COPY = {
	en: {
		title: 'Next to a competitor',
		intro: 'Your review of {own}{when} next to this review of {rival}.',
		introWhen: ' from {date}',
		area: 'Area',
		overall: 'Overall',
		yourLead: 'Your lead',
		wins: '{site} wins {n} of {total} indicators',
		sameWins: 'The two sites win the same number of indicators',
		tally: '{own} {a}, {rival} {b}, level {c}.',
		onlyHas: 'Only {site} has',
		openProblems: 'open problems',
		shared_one: '{n} open problem is on both sites.',
		shared_other: '{n} open problems are on both sites.',
		more: 'and {n} more',
		none: 'None.',
		passive: '{rival} got the public, passive checks only: no chat conversation and no form sent.',
		verdictNote: 'Both scores come from automated reviews, a starting point and not a verdict.',
	},
	es: {
		title: 'Frente a un competidor',
		intro: 'Tu revisión de {own}{when} junto a esta revisión de {rival}.',
		introWhen: ' del {date}',
		area: 'Área',
		overall: 'General',
		yourLead: 'Tu ventaja',
		wins: '{site} gana {n} de {total} indicadores',
		sameWins: 'Los dos sitios ganan el mismo número de indicadores',
		tally: '{own} {a}, {rival} {b}, empate {c}.',
		onlyHas: 'Solo {site} tiene',
		openProblems: 'problemas abiertos',
		shared_one: '{n} problema abierto está en los dos sitios.',
		shared_other: '{n} problemas abiertos están en los dos sitios.',
		more: 'y {n} más',
		none: 'Ninguno.',
		passive:
			'{rival} recibió solo las comprobaciones públicas y pasivas: sin conversación con el chat y sin enviar formularios.',
		verdictNote: 'Las dos puntuaciones vienen de revisiones automatizadas: un punto de partida, no un veredicto.',
	},
	pt: {
		title: 'Ao lado de um concorrente',
		intro: 'Sua revisão de {own}{when} ao lado desta revisão de {rival}.',
		introWhen: ' de {date}',
		area: 'Área',
		overall: 'Geral',
		yourLead: 'Sua vantagem',
		wins: '{site} vence {n} de {total} indicadores',
		sameWins: 'Os dois sites vencem o mesmo número de indicadores',
		tally: '{own} {a}, {rival} {b}, empate {c}.',
		onlyHas: 'Só {site} tem',
		openProblems: 'problemas abertos',
		shared_one: '{n} problema aberto está nos dois sites.',
		shared_other: '{n} problemas abertos estão nos dois sites.',
		more: 'e mais {n}',
		none: 'Nenhum.',
		passive:
			'{rival} recebeu só as verificações públicas e passivas: sem conversa com o chat e sem envio de formulários.',
		verdictNote: 'As duas pontuações vêm de revisões automatizadas: um ponto de partida, não um veredito.',
	},
	de: {
		title: 'Neben einem Mitbewerber',
		intro: 'Ihre Prüfung von {own}{when} neben dieser Prüfung von {rival}.',
		introWhen: ' vom {date}',
		area: 'Bereich',
		overall: 'Gesamt',
		yourLead: 'Ihr Vorsprung',
		wins: '{site} gewinnt {n} von {total} Kennzahlen',
		sameWins: 'Beide Websites gewinnen gleich viele Kennzahlen',
		tally: '{own} {a}, {rival} {b}, gleichauf {c}.',
		onlyHas: 'Nur {site} hat',
		openProblems: 'offene Probleme',
		shared_one: '{n} offenes Problem gibt es auf beiden Websites.',
		shared_other: '{n} offene Probleme gibt es auf beiden Websites.',
		more: 'und {n} weitere',
		none: 'Keine.',
		passive:
			'{rival} erhielt nur die öffentlichen, passiven Prüfungen: kein Chat-Gespräch und kein gesendetes Formular.',
		verdictNote: 'Beide Werte stammen aus automatisierten Prüfungen: ein Ausgangspunkt, kein Urteil.',
	},
	fr: {
		title: 'Face à un concurrent',
		intro: 'Votre analyse de {own}{when} à côté de cette analyse de {rival}.',
		introWhen: ' du {date}',
		area: 'Domaine',
		overall: 'Global',
		yourLead: 'Votre avance',
		wins: '{site} gagne {n} indicateurs sur {total}',
		sameWins: 'Les deux sites gagnent le même nombre d’indicateurs',
		tally: '{own} {a}, {rival} {b}, égalité {c}.',
		onlyHas: 'Seul {site} a',
		openProblems: 'problèmes ouverts',
		shared_one: '{n} problème ouvert est présent sur les deux sites.',
		shared_other: '{n} problèmes ouverts sont présents sur les deux sites.',
		more: 'et {n} de plus',
		none: 'Aucun.',
		passive:
			'{rival} n’a reçu que les vérifications publiques et passives : aucune conversation avec le chat et aucun formulaire envoyé.',
		verdictNote: 'Les deux scores viennent d’analyses automatisées : un point de départ, pas un verdict.',
	},
	it: {
		title: 'Accanto a un concorrente',
		intro: 'La tua revisione di {own}{when} accanto a questa revisione di {rival}.',
		introWhen: ' del {date}',
		area: 'Area',
		overall: 'Complessivo',
		yourLead: 'Il tuo vantaggio',
		wins: '{site} vince {n} indicatori su {total}',
		sameWins: 'I due siti vincono lo stesso numero di indicatori',
		tally: '{own} {a}, {rival} {b}, pari {c}.',
		onlyHas: 'Solo {site} ha',
		openProblems: 'problemi aperti',
		shared_one: '{n} problema aperto è presente su entrambi i siti.',
		shared_other: '{n} problemi aperti sono presenti su entrambi i siti.',
		more: 'e altri {n}',
		none: 'Nessuno.',
		passive:
			'{rival} ha ricevuto solo i controlli pubblici e passivi: nessuna conversazione con la chat e nessun modulo inviato.',
		verdictNote: 'Entrambi i punteggi vengono da revisioni automatizzate: un punto di partenza, non un verdetto.',
	},
};
// A review that failed for a reason on our side (url-review-promise.js): the code reminder in the re-run's report mail,
// and the apology once the re-run window closes without a report.
const PROMISE = {
	en: {
		kept: 'As promised when it failed, here is your report. Your code {code} still takes {percent}% off your next review, until {date}.',
		late: 'Here is your report — sorry it took longer than promised. Your {percent}% code {code} still stands, until {date}.',
		still: 'We are still trying: if we finish it within {days} days of the failure, we will email you the report.',
		subjectFinal: 'We have stopped trying to finish your review of {host}',
		titleFinal: 'Your review of {host}: we have stopped trying',
		leadFinal:
			'Your review of {host} failed on {date} for a reason on our side. We kept trying for {days} days and could not finish it, so we have stopped. We are sorry.',
		leadFinalUndated:
			'Your review of {host} failed for a reason on our side. We kept trying for {days} days and could not finish it, so we have stopped. We are sorry.',
		codeFinal: 'Your code still takes {percent}% off your next review, until {date}:',
		preheaderFinal: 'We are sorry. Your code {code} still takes {percent}% off your next review.',
		subject: 'We could not finish your review of {host}',
		title: 'Your review of {host} could not be finished',
		lead: 'Your review of {host} failed on {date} for a reason on our side. We kept trying for {hours} hours and could not finish it. We are sorry for the trouble.',
		leadUndated:
			'Your review of {host} failed for a reason on our side. We kept trying for {hours} hours and could not finish it. We are sorry for the trouble.',
		code: 'Your code takes {percent}% off your next review, until {date}:',
		preheader: 'We are sorry. Your code {code} takes {percent}% off your next review.',
	},
	es: {
		kept: 'Como te prometimos cuando falló, aquí está tu informe. Tu código {code} sigue dándote un {percent} % de descuento en tu próxima revisión, hasta el {date}.',
		late: 'Aquí está tu informe; perdona que haya tardado más de lo prometido. Tu código del {percent} % {code} sigue valiendo, hasta el {date}.',
		still:
			'Seguimos intentándolo: si la terminamos dentro de los {days} días siguientes al fallo, te enviaremos el informe por correo.',
		subjectFinal: 'Hemos dejado de intentar terminar tu revisión de {host}',
		titleFinal: 'Tu revisión de {host}: hemos dejado de intentarlo',
		leadFinal:
			'Tu revisión de {host} falló el {date} por una causa de nuestro lado. Seguimos intentándolo durante {days} días y no pudimos terminarla, así que lo hemos dejado. Lo sentimos.',
		leadFinalUndated:
			'Tu revisión de {host} falló por una causa de nuestro lado. Seguimos intentándolo durante {days} días y no pudimos terminarla, así que lo hemos dejado. Lo sentimos.',
		codeFinal: 'Tu código sigue dándote un {percent} % de descuento en tu próxima revisión, hasta el {date}:',
		preheaderFinal: 'Lo sentimos. Tu código {code} sigue dándote un {percent} % de descuento en tu próxima revisión.',
		subject: 'No pudimos terminar tu revisión de {host}',
		title: 'Tu revisión de {host} no se pudo terminar',
		lead: 'Tu revisión de {host} falló el {date} por una causa de nuestro lado. Seguimos intentándolo durante {hours} horas y no pudimos terminarla. Lamentamos la molestia.',
		leadUndated:
			'Tu revisión de {host} falló por una causa de nuestro lado. Seguimos intentándolo durante {hours} horas y no pudimos terminarla. Lamentamos la molestia.',
		code: 'Tu código te da un {percent} % de descuento en tu próxima revisión, hasta el {date}:',
		preheader: 'Lo sentimos. Tu código {code} te da un {percent} % de descuento en tu próxima revisión.',
	},
	pt: {
		kept: 'Como prometemos quando ela falhou, aqui está o seu relatório. Seu código {code} continua dando {percent}% de desconto na sua próxima revisão, até {date}.',
		late: 'Aqui está o seu relatório — desculpe por ter demorado mais do que o prometido. Seu código de {percent}% {code} continua valendo, até {date}.',
		still: 'Continuamos tentando: se a terminarmos em até {days} dias após a falha, enviaremos o relatório por e-mail.',
		subjectFinal: 'Paramos de tentar terminar sua revisão de {host}',
		titleFinal: 'Sua revisão de {host}: paramos de tentar',
		leadFinal:
			'Sua revisão de {host} falhou em {date} por uma causa do nosso lado. Continuamos tentando por {days} dias e não conseguimos terminá-la, então paramos. Sentimos muito.',
		leadFinalUndated:
			'Sua revisão de {host} falhou por uma causa do nosso lado. Continuamos tentando por {days} dias e não conseguimos terminá-la, então paramos. Sentimos muito.',
		codeFinal: 'Seu código continua dando {percent}% de desconto na sua próxima revisão, até {date}:',
		preheaderFinal: 'Sentimos muito. Seu código {code} continua dando {percent}% de desconto na sua próxima revisão.',
		subject: 'Não conseguimos terminar sua revisão de {host}',
		title: 'Sua revisão de {host} não pôde ser terminada',
		lead: 'Sua revisão de {host} falhou em {date} por uma causa do nosso lado. Continuamos tentando por {hours} horas e não conseguimos terminá-la. Sentimos muito pelo transtorno.',
		leadUndated:
			'Sua revisão de {host} falhou por uma causa do nosso lado. Continuamos tentando por {hours} horas e não conseguimos terminá-la. Sentimos muito pelo transtorno.',
		code: 'Seu código dá {percent}% de desconto na sua próxima revisão, até {date}:',
		preheader: 'Sentimos muito. Seu código {code} dá {percent}% de desconto na sua próxima revisão.',
	},
	de: {
		kept: 'Wie beim Fehlschlag versprochen, hier ist Ihr Bericht. Ihr Code {code} gibt Ihnen weiterhin {percent} % Rabatt auf Ihre nächste Prüfung, bis zum {date}.',
		late: 'Hier ist Ihr Bericht – entschuldigen Sie, dass es länger gedauert hat als versprochen. Ihr {percent}-%-Code {code} gilt weiterhin, bis zum {date}.',
		still:
			'Wir versuchen es weiter: Wenn wir sie innerhalb von {days} Tagen nach dem Fehlschlag abschließen, schicken wir Ihnen den Bericht per E-Mail.',
		subjectFinal: 'Wir haben die Versuche für Ihre Prüfung von {host} eingestellt',
		titleFinal: 'Ihre Prüfung von {host}: Wir haben die Versuche eingestellt',
		leadFinal:
			'Ihre Prüfung von {host} ist am {date} aus einem Grund auf unserer Seite fehlgeschlagen. Wir haben es {days} Tage lang weiter versucht und konnten sie nicht abschließen, deshalb haben wir aufgehört. Das tut uns leid.',
		leadFinalUndated:
			'Ihre Prüfung von {host} ist aus einem Grund auf unserer Seite fehlgeschlagen. Wir haben es {days} Tage lang weiter versucht und konnten sie nicht abschließen, deshalb haben wir aufgehört. Das tut uns leid.',
		codeFinal: 'Ihr Code gibt Ihnen weiterhin {percent} % Rabatt auf Ihre nächste Prüfung, bis zum {date}:',
		preheaderFinal:
			'Das tut uns leid. Ihr Code {code} gibt Ihnen weiterhin {percent} % Rabatt auf Ihre nächste Prüfung.',
		subject: 'Wir konnten Ihre Prüfung von {host} nicht abschließen',
		title: 'Ihre Prüfung von {host} konnte nicht abgeschlossen werden',
		lead: 'Ihre Prüfung von {host} ist am {date} aus einem Grund auf unserer Seite fehlgeschlagen. Wir haben es {hours} Stunden lang weiter versucht und konnten sie nicht abschließen. Das tut uns leid.',
		leadUndated:
			'Ihre Prüfung von {host} ist aus einem Grund auf unserer Seite fehlgeschlagen. Wir haben es {hours} Stunden lang weiter versucht und konnten sie nicht abschließen. Das tut uns leid.',
		code: 'Ihr Code gibt Ihnen {percent} % Rabatt auf Ihre nächste Prüfung, bis zum {date}:',
		preheader: 'Das tut uns leid. Ihr Code {code} gibt Ihnen {percent} % Rabatt auf Ihre nächste Prüfung.',
	},
	fr: {
		kept: 'Comme promis lors de l’échec, voici votre rapport. Votre code {code} vous donne toujours {percent} % de remise sur votre prochaine analyse, jusqu’au {date}.',
		late: 'Voici votre rapport — désolés qu’il ait pris plus de temps que promis. Votre code de {percent} % {code} reste valable, jusqu’au {date}.',
		still:
			'Nous continuons d’essayer : si nous la terminons dans les {days} jours suivant l’échec, nous vous enverrons le rapport par e-mail.',
		subjectFinal: 'Nous avons arrêté d’essayer de terminer votre analyse de {host}',
		titleFinal: 'Votre analyse de {host} : nous avons arrêté d’essayer',
		leadFinal:
			'Votre analyse de {host} a échoué le {date} pour une raison de notre côté. Nous avons réessayé pendant {days} jours sans pouvoir la terminer, alors nous avons arrêté. Nous sommes désolés.',
		leadFinalUndated:
			'Votre analyse de {host} a échoué pour une raison de notre côté. Nous avons réessayé pendant {days} jours sans pouvoir la terminer, alors nous avons arrêté. Nous sommes désolés.',
		codeFinal: 'Votre code vous donne toujours {percent} % de remise sur votre prochaine analyse, jusqu’au {date} :',
		preheaderFinal:
			'Nous sommes désolés. Votre code {code} vous donne toujours {percent} % de remise sur votre prochaine analyse.',
		subject: 'Nous n’avons pas pu terminer votre analyse de {host}',
		title: 'Votre analyse de {host} n’a pas pu être terminée',
		lead: 'Votre analyse de {host} a échoué le {date} pour une raison de notre côté. Nous avons réessayé pendant {hours} heures sans pouvoir la terminer. Nous sommes désolés pour la gêne.',
		leadUndated:
			'Votre analyse de {host} a échoué pour une raison de notre côté. Nous avons réessayé pendant {hours} heures sans pouvoir la terminer. Nous sommes désolés pour la gêne.',
		code: 'Votre code vous donne {percent} % de remise sur votre prochaine analyse, jusqu’au {date} :',
		preheader: 'Nous sommes désolés. Votre code {code} vous donne {percent} % de remise sur votre prochaine analyse.',
	},
	it: {
		kept: 'Come promesso quando non è riuscita, ecco il tuo rapporto. Il tuo codice {code} ti dà ancora il {percent}% di sconto sulla tua prossima revisione, fino al {date}.',
		late: 'Ecco il tuo rapporto: scusa se ci è voluto più del promesso. Il tuo codice del {percent}% {code} resta valido, fino al {date}.',
		still:
			'Continuiamo a provare: se la completiamo entro {days} giorni dall’errore, ti invieremo il rapporto via e-mail.',
		subjectFinal: 'Abbiamo smesso di provare a completare la tua revisione di {host}',
		titleFinal: 'La tua revisione di {host}: abbiamo smesso di provare',
		leadFinal:
			'La tua revisione di {host} non è riuscita il {date} per un motivo dalla nostra parte. Abbiamo continuato a provare per {days} giorni senza riuscire a completarla, quindi ci siamo fermati. Ci scusiamo.',
		leadFinalUndated:
			'La tua revisione di {host} non è riuscita per un motivo dalla nostra parte. Abbiamo continuato a provare per {days} giorni senza riuscire a completarla, quindi ci siamo fermati. Ci scusiamo.',
		codeFinal: 'Il tuo codice ti dà ancora il {percent}% di sconto sulla tua prossima revisione, fino al {date}:',
		preheaderFinal:
			'Ci scusiamo. Il tuo codice {code} ti dà ancora il {percent}% di sconto sulla tua prossima revisione.',
		subject: 'Non siamo riusciti a completare la tua revisione di {host}',
		title: 'La tua revisione di {host} non è stata completata',
		lead: 'La tua revisione di {host} non è riuscita il {date} per un motivo dalla nostra parte. Abbiamo continuato a provare per {hours} ore senza riuscire a completarla. Ci scusiamo per il disagio.',
		leadUndated:
			'La tua revisione di {host} non è riuscita per un motivo dalla nostra parte. Abbiamo continuato a provare per {hours} ore senza riuscire a completarla. Ci scusiamo per il disagio.',
		code: 'Il tuo codice ti dà il {percent}% di sconto sulla tua prossima revisione, fino al {date}:',
		preheader: 'Ci scusiamo. Il tuo codice {code} ti dà il {percent}% di sconto sulla tua prossima revisione.',
	},
};

function codeChip(code) {
	return (
		'<p style="margin:0 0 20px;"><span style="display:inline-block;padding:10px 18px;background:#f3f8f8;border:1px solid ' +
		fusion.LINE +
		';border-left:4px solid ' +
		FUSION.gold +
		";border-radius:10px;font-family:'Fira Code','Courier New',monospace;font-size:24px;line-height:30px;letter-spacing:0.12em;font-weight:bold;color:" +
		TEXT.strong +
		';">' +
		esc(code) +
		'</span></p>'
	);
}

const PDF_CASES = 24;
const FILLER_WORDS =
	'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(
		' '
	);

function langOf(value) {
	const raw = String(value || '');
	const code = raw.slice(0, 2).toLowerCase();
	if (raw && LANGS.indexOf(code) === -1) {
		console.warn('url-review-customer-mail: unknown mail lang "' + raw + '", using en');
	}
	return LANGS.indexOf(code) === -1 ? 'en' : code;
}

// Watch/pilot copy books: use `code` when present, otherwise English with a warn (#4821).
function mailBook(book, code, name) {
	const row = book && book[code];
	if (row) return row;
	if (code !== 'en' && book && book.en) {
		console.warn('url-review-customer-mail: missing ' + name + ' copy for "' + code + '", using en');
		return book.en;
	}
	return row || (book && book.en);
}

const FINDING_COPY = {};

// A finding's title, evidence or fix in the mail's language; its English when the copy has no line for it.
function findingLine(lang, item, part) {
	if (!FINDING_COPY[lang]) FINDING_COPY[lang] = findingsCopy.forLang(lang);
	return FINDING_COPY[lang].line(item && item.msg && item.msg[part], String((item && item[part]) || ''));
}

function esc(value) {
	return String(value == null ? '' : value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function fill(text, vars) {
	return String(text || '').replace(/\{(\w+)\}/g, (all, key) => (vars[key] == null ? all : String(vars[key])));
}

function dateOf(value) {
	const when = new Date(value || '');
	return isNaN(when) ? '' : when.toISOString().slice(0, 10);
}

// Paid, free-account and re-run records open in full; the page and the account page open them too.
function isOpen(record) {
	return !!record && (record.paid === true || record.free === true);
}

function pageUrl(lang, params, file) {
	const url = new URL(SITE + '/' + (file || PAGE_FOR[langOf(lang)]));
	Object.keys(params || {}).forEach((key) => {
		if (params[key]) url.searchParams.set(key, params[key]);
	});
	url.searchParams.set('utm_source', 'email');
	url.searchParams.set('utm_medium', 'url-review');
	return url.toString();
}

function deeperUrl(t, host, reportId, to) {
	return (
		'mailto:' +
		(to || DEEPER) +
		'?subject=' +
		encodeURIComponent(fill(t.deeperSubject, { host })) +
		(reportId ? '&body=' + encodeURIComponent('Report ' + reportId + '\n\n') : '')
	);
}

// The opening words up to about 45% of the line stay readable, the same share the page leaves clear.
function frost(title) {
	const text = String(title || '')
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length < 12)
		return { shown: text.slice(0, Math.ceil(text.length / 2)), hidden: Math.floor(text.length / 2) };
	const words = text.split(' ');
	let shown = '';
	for (const word of words) {
		const next = shown ? shown + ' ' + word : word;
		if (shown && next.length > text.length * 0.45) break;
		shown = next;
	}
	if (shown.length >= text.length) shown = words.slice(0, Math.max(1, words.length - 1)).join(' ');
	return { shown, hidden: Math.max(6, text.length - shown.length) };
}

function scoreColor(score) {
	if (score >= 80) return TEXT.pass;
	if (score >= 50) return TEXT.risk;
	return TEXT.fail;
}

// Bars, rings and chips carry the palette itself; numbers on white use scoreColor.
function scoreFill(score) {
	if (score >= 80) return FUSION.mint;
	if (score >= 50) return FUSION.gold;
	return FUSION.coral;
}

const SEVERITY_COLOR = { critical: TEXT.critical, high: TEXT.fail, medium: TEXT.risk, low: TEXT.muted };
const SEVERITY_DOT = { critical: TEXT.critical, high: FUSION.coral, medium: FUSION.gold, low: '#a9bcc1' };
const SEVERITY_CHIP = {
	critical: 'background:' + TEXT.critical + ';color:#ffffff',
	high: 'background:' + FUSION.coral,
	medium: 'background:' + FUSION.gold,
	low: 'background:' + fusion.LINE,
};

function reportFacts(record, open, lang) {
	const report = (record && record.report) || {};
	const insights = report.insights || {};
	const score = insights.score || null;
	const actionable = (Array.isArray(insights.findings) ? insights.findings : [])
		.filter(
			(item) =>
				item &&
				(item.verdict === 'fail' || item.verdict === 'risk') &&
				(open || !/^sec-(kev|osv|drop|feodo|breach-news|cert-anomaly|targeted)$/.test(String(item.key || '')))
		)
		.sort((a, b) => (a.rank || 999) - (b.rank || 999));
	const counts = report.counts || {};
	const fails = actionable.filter((item) => item.verdict === 'fail').length;
	return {
		id: String((record && record.id) || report.id || ''),
		host: String(report.host || '').slice(0, 120) || 'your site',
		date: dateOf(report.fetchedAt || (record && record.createdAt)),
		score,
		pages: Number(counts.pages) || (Array.isArray(report.pages) ? report.pages.length : 0),
		found: Number(report.limits && report.limits.pagesFound)
			? report.limits.pagesFound + (report.limits.pagesFoundPartial ? '+' : '')
			: '',
		cases: Number(counts.cases) || (Array.isArray(report.cases) ? report.cases.length : 0),
		findings: actionable.slice(0, SHOWN_FINDINGS).map((item) =>
			Object.assign(
				{ area: item.area || '', severity: item.severity || 'low' },
				open
					? {
							shown: findingLine(lang, item, 'title').replace(/\s+/g, ' ').trim(),
							hidden: 0,
							fix: findingLine(lang, item, 'fix').replace(/\s+/g, ' ').trim(),
						}
					: frost(findingLine(lang, item, 'title'))
			)
		),
		moreCount: Math.max(0, actionable.length - SHOWN_FINDINGS),
		total: actionable.length,
		fails,
		risks: actionable.length - fails,
	};
}

function button(href, label, primary) {
	return fusion.button(esc(href), esc(label), primary);
}

function shell(lang, preheader, inner, footer) {
	return (
		'<!DOCTYPE html><html lang="' +
		esc(lang) +
		'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
		'<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>QA-lab URL Review</title></head>' +
		'<body style="margin:0;padding:0;background:' +
		fusion.PAGE_BG +
		';">' +
		'<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' +
		fusion.PAGE_BG +
		';">' +
		esc(preheader) +
		'&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>' +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' +
		fusion.PAGE_BG +
		'" style="background:' +
		fusion.PAGE_BG +
		';"><tr><td align="center" style="padding:28px 12px;">' +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">' +
		inner +
		'<tr><td style="padding:20px 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#4a5d63;text-align:center;">' +
		footer +
		'</td></tr>' +
		'</table></td></tr></table></body></html>'
	);
}

// The white body under the band; `last` rounds the bottom corners.
function bodyCell(padding, last, style) {
	return (
		'<tr><td bgcolor="#ffffff" style="background:#ffffff;' +
		(last ? 'border-radius:0 0 16px 16px;' : '') +
		'padding:' +
		padding +
		';' +
		(style || '') +
		'">'
	);
}

// The call link: a report walkthrough when there is a report, the 15-min intro otherwise.
function bookLink(lang, host, reportId, from) {
	return booking.bookUrl(reportId ? 'walkthrough' : 'intro', lang, { host, report: reportId, from });
}

// face: the brand face the mail goes out as (mail-face.js), whose address takes the "write to" mail in place of qa@.
const deeperCta = (t, face) => (face ? t.deeperCta.replace(DEEPER, face.email) : t.deeperCta);

function deeperBlock(t, host, reportId, lang, from, face) {
	return (
		'<tr><td style="padding:0 0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' +
		FUSION.night +
		'" style="' +
		fusion.PANEL +
		'border-radius:16px;">' +
		'<tr><td style="padding:26px 28px;font-family:Arial,Helvetica,sans-serif;">' +
		'<p style="margin:0 0 12px;' +
		fusion.SERIF +
		'font-size:24px;line-height:29px;color:#ffffff;">' +
		esc(t.deeper) +
		'</p>' +
		t.deeperLines
			.map(
				(line) =>
					'<p style="margin:0 0 8px;font-size:15px;line-height:22px;color:' +
					ON_NIGHT.soft +
					';"><span style="color:' +
					FUSION.cyan +
					';">&rarr;</span>&nbsp; ' +
					esc(line) +
					'</p>'
			)
			.join('') +
		'<p style="margin:16px 0 0;"><a href="' +
		esc(deeperUrl(t, host, reportId, face && face.email)) +
		'" style="display:inline-block;background:' +
		FUSION.cyan +
		';color:' +
		FUSION.night +
		';text-decoration:none;font-size:15px;font-weight:bold;line-height:20px;padding:12px 20px;border-radius:999px;">' +
		esc(deeperCta(t, face)) +
		'</a>' +
		'<a href="' +
		esc(bookLink(lang, host, reportId, from)) +
		'" style="display:inline-block;background:transparent;color:#ffffff;border:1px solid ' +
		FUSION.cyan +
		';text-decoration:none;font-size:15px;font-weight:bold;line-height:20px;padding:11px 20px;border-radius:999px;margin:10px 0 0 8px;">' +
		esc(t.book) +
		'</a></p>' +
		'</td></tr></table></td></tr>'
	);
}

// The four ways to get a report's findings fixed (js/qa-review-fix.js), with the cheapest package's price.
const fixFrom = () =>
	Math.min.apply(
		null,
		fixOffers.PACKAGES.map((item) => fixOffers.usdOf(item))
	);

function fixBlock(t, url) {
	return (
		'<tr><td style="padding:0 0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:16px;">' +
		'<tr><td style="padding:24px 28px;font-family:Arial,Helvetica,sans-serif;">' +
		'<p style="margin:0 0 12px;' +
		fusion.SERIF +
		'font-size:22px;line-height:27px;color:' +
		TEXT.strong +
		';">' +
		esc(t.fixTitle) +
		'</p>' +
		t.fixLines
			.map(
				(line) =>
					'<p style="margin:0 0 8px;font-size:15px;line-height:22px;color:' +
					TEXT.body +
					';"><span style="color:' +
					TEXT.link +
					';">&check;</span>&nbsp; ' +
					esc(fill(line, { usd: fixFrom() })) +
					'</p>'
			)
			.join('') +
		'<p style="margin:14px 0 0;">' +
		button(url, t.fixCta, true) +
		'</p>' +
		'</td></tr></table></td></tr>'
	);
}

function link(href, label) {
	return '<a href="' + esc(href) + '" style="color:' + TEXT.link + ';">' + esc(label) + '</a>';
}

// The sign-off: a face signs with its name, its language's page and its social hub.
function brandHtml(face) {
	return face
		? link(face.page, face.name) + ' &middot; ' + link(face.hubUrl, '@' + face.handle)
		: link(SITE + '/qa-review.html', 'QA-lab URL Review');
}

function brandText(face) {
	return face
		? face.name + ' · ' + face.page + '\n@' + face.handle + ' · ' + face.hubUrl
		: 'QA-lab URL Review · ' + SITE + '/qa-review.html';
}

// `kept` is the retention date and `live` adds the Live Reports line; both belong to the report mail only.
function footerHtml(t, why, opts) {
	const o = opts || {};
	return (
		esc(why) +
		'<br>' +
		(o.live ? esc(t.live).replace(DEEPER, link('mailto:' + DEEPER, DEEPER)) + '<br>' : '') +
		(o.kept ? esc(fill(t.kept, { date: o.kept })) + ' &middot; ' : '') +
		(o.stopUrl ? link(o.stopUrl, t.stop) + ' &middot; ' : '') +
		link(ACCOUNT_URL, t.account) +
		' &middot; ' +
		brandHtml(o.face) +
		'<br>' +
		esc(fill(t.controller, { postal: POSTAL })) +
		' ' +
		link(LEGAL_URL, t.legal)
	);
}

function footerText(t, why, opts) {
	const o = opts || {};
	return [
		why,
		o.live ? t.live : '',
		o.kept ? fill(t.kept, { date: o.kept }) : '',
		o.stopUrl ? t.stop + ': ' + o.stopUrl : '',
		t.account + ': ' + ACCOUNT_URL,
		brandText(o.face),
		fill(t.controller, { postal: POSTAL }) + ' ' + t.legal + ': ' + LEGAL_URL,
	]
		.filter(Boolean)
		.join('\n');
}

function metaHtml(t, p, facts) {
	return (
		'<p style="margin:14px 0 0;font-size:13px;line-height:19px;color:' +
		ON_NIGHT.meta +
		';">' +
		[
			facts.date ? esc(fill(p.read, { date: facts.date })) : '',
			facts.pages + ' ' + esc(t.pages) + (facts.found ? ' ' + esc(t.pagesFound.replace('{n}', facts.found)) : ''),
			facts.cases + ' ' + esc(t.cases),
		]
			.filter(Boolean)
			.join(' &middot; ') +
		'</p>' +
		(facts.total
			? '<p style="margin:4px 0 0;font-size:13px;line-height:19px;font-weight:bold;"><span style="color:' +
				FUSION.coral +
				';">' +
				facts.fails +
				' ' +
				esc(p.fails) +
				'</span><span style="color:' +
				ON_NIGHT.meta +
				';"> &middot; </span><span style="color:' +
				FUSION.gold +
				';">' +
				facts.risks +
				' ' +
				esc(p.risks) +
				'</span></p>'
			: '')
	);
}

function metaText(t, p, facts) {
	return [
		[
			facts.date ? fill(p.read, { date: facts.date }) : '',
			facts.pages + ' ' + t.pages + (facts.found ? ' ' + t.pagesFound.replace('{n}', facts.found) : ''),
			facts.cases + ' ' + t.cases,
		]
			.filter(Boolean)
			.join(' · '),
		facts.total ? facts.fails + ' ' + p.fails + ' · ' + facts.risks + ' ' + p.risks : '',
	]
		.filter(Boolean)
		.join('\n');
}

function scoreBlock(t, p, facts, title) {
	if (!facts.score) return '';
	const overall = Number(facts.score.overall) || 0;
	const bars = AREAS.map((area) => {
		const row = (facts.score.areas || {})[area];
		if (!row) return '';
		const value = Math.max(0, Math.min(100, Number(row.score) || 0));
		return (
			'<tr>' +
			'<td style="padding:5px 10px 5px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:' +
			TEXT.body +
			';white-space:nowrap;width:112px;">' +
			esc(t.areas[area] || area) +
			'</td>' +
			'<td style="padding:5px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' +
			fusion.TRACK +
			'" style="background:' +
			fusion.TRACK +
			';border-radius:6px;"><tr>' +
			(value > 0
				? '<td width="' +
					value +
					'%" bgcolor="' +
					scoreFill(value) +
					'" style="height:10px;line-height:10px;font-size:0;background:' +
					scoreFill(value) +
					';border-radius:6px;">&nbsp;</td>'
				: '') +
			(value < 100 ? '<td style="height:10px;line-height:10px;font-size:0;">&nbsp;</td>' : '') +
			'</tr></table></td>' +
			'<td style="padding:5px 0 5px 12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:' +
			scoreColor(value) +
			';text-align:right;width:34px;">' +
			value +
			'</td>' +
			'</tr>'
		);
	}).join('');
	return (
		fusion.band(
			'QA-lab URL Review',
			esc(title),
			'<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr>' +
				'<td style="font-family:Arial,Helvetica,sans-serif;font-size:64px;line-height:64px;font-weight:bold;color:#ffffff;padding-right:14px;">' +
				overall +
				'</td>' +
				'<td style="vertical-align:bottom;padding-bottom:8px;font-family:Arial,Helvetica,sans-serif;"><span style="display:inline-block;background:' +
				scoreFill(overall) +
				';color:' +
				FUSION.night +
				';font-size:14px;font-weight:bold;padding:4px 10px;border-radius:999px;">' +
				esc(facts.score.grade || '') +
				'</span><br><span style="font-size:13px;color:' +
				ON_NIGHT.meta +
				';">' +
				esc(t.outOf) +
				'</span></td>' +
				'</tr></table>' +
				metaHtml(t, p, facts),
			{ size: 24 }
		) +
		bodyCell('20px 28px 8px') +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
		bars +
		'</table></td></tr>'
	);
}

function findingsBlock(t, p, lang, facts) {
	if (!facts.findings.length) return '';
	const rows = facts.findings
		.map(
			(item) =>
				'<tr><td style="padding:10px 0;border-top:1px solid ' +
				fusion.LINE +
				';font-family:Arial,Helvetica,sans-serif;">' +
				'<span style="display:inline-block;width:8px;height:8px;border-radius:8px;background:' +
				(SEVERITY_DOT[item.severity] || SEVERITY_DOT.low) +
				';"></span>&nbsp; ' +
				'<span style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:' +
				TEXT.muted +
				';">' +
				esc(t.areas[item.area] || item.area) +
				' &middot; </span>' +
				'<span style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;font-weight:bold;color:' +
				(SEVERITY_COLOR[item.severity] || SEVERITY_COLOR.low) +
				';">' +
				esc(p.sev[item.severity] || item.severity) +
				'</span><br>' +
				'<span style="font-size:15px;line-height:24px;color:' +
				TEXT.strong +
				';">' +
				esc(item.shown) +
				'</span>' +
				(item.hidden
					? ' <span aria-hidden="true" style="display:inline-block;background:#d3e2e5;color:#d3e2e5;border-radius:5px;font-size:15px;line-height:18px;">' +
						'&nbsp;'.repeat(Math.min(34, item.hidden)) +
						'</span>'
					: '') +
				(item.fix
					? '<br><span style="font-size:13px;line-height:20px;color:' +
						TEXT.body +
						';"><b style="color:' +
						TEXT.link +
						';">' +
						esc(FIX_LABEL[lang]) +
						':</b> ' +
						esc(item.fix) +
						'</span>'
					: '') +
				'</td></tr>'
		)
		.join('');
	const more = facts.moreCount
		? '<p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:' +
			TEXT.muted +
			';">' +
			esc(fill(t.more, { n: facts.moreCount })) +
			'</p>'
		: '';
	return (
		bodyCell('14px 28px 6px') +
		'<p style="margin:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:' +
		TEXT.link +
		';">' +
		esc(t.findings) +
		'</p>' +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
		rows +
		'</table>' +
		more +
		'</td></tr>'
	);
}

const OWN_COLOR = TEXT.link;
const RIVAL_COLOR = TEXT.rival;

function scoreOf(value) {
	return typeof value === 'number' && isFinite(value) ? value : null;
}

// A competitor run carries the comparison with the asker's own review; the mail and the PDF show its scores and counts.
function compareFacts(record, lang) {
	const cmp = record && record.report && record.report.compare;
	if (!cmp || !cmp.overall) return null;
	const c = CMP_COPY[lang];
	const t = COPY[lang];
	const own = String(cmp.ownHost || '').slice(0, 120);
	const rival = String(cmp.rivalHost || record.report.host || '').slice(0, 120);
	const areas = Array.isArray(cmp.areas) ? cmp.areas : [];
	const rows = [{ label: c.overall, own: scoreOf(cmp.overall.own), rival: scoreOf(cmp.overall.rival) }]
		.concat(
			AREAS.map((area) => {
				const row = areas.find((item) => item && item.area === area);
				return row ? { label: t.areas[area] || area, own: scoreOf(row.own), rival: scoreOf(row.rival) } : null;
			}).filter(Boolean)
		)
		.map((row) => Object.assign(row, { lead: row.own == null || row.rival == null ? null : row.own - row.rival }));
	const wins = cmp.dominance || { own: 0, rival: 0, tie: 0 };
	const decided = (wins.own || 0) + (wins.rival || 0) + (wins.tie || 0);
	const ahead = wins.own === wins.rival ? '' : wins.own > wins.rival ? 'own' : 'rival';
	const shared = Number(cmp.shared) || 0;
	const date = dateOf(cmp.ownAt);
	const side = (items, count) => ({
		items: (Array.isArray(items) ? items : []).map((item) =>
			Object.assign({}, item, { title: findingLine(lang, item, 'title') })
		),
		count: Number(count) || 0,
	});
	return {
		own,
		rival,
		ownId: String(cmp.ownId || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32),
		intro: { own, when: date ? fill(c.introWhen, { date }) : '', rival },
		rows,
		verdict: decided
			? (ahead ? fill(c.wins, { site: ahead === 'own' ? own : rival, n: wins[ahead], total: decided }) : c.sameWins) +
				'. ' +
				fill(c.tally, { own, a: wins.own || 0, rival, b: wins.rival || 0, c: wins.tie || 0 })
			: '',
		ownOnly: side(cmp.ownOnly, cmp.ownOnlyCount),
		rivalOnly: side(cmp.rivalOnly, cmp.rivalOnlyCount),
		shared: fill(shared === 1 ? c.shared_one : c.shared_other, { n: shared }),
		note: fill(c.passive, { rival }) + ' ' + c.verdictNote,
	};
}

function leadText(lead) {
	return lead == null ? '–' : (lead > 0 ? '+' : '') + lead;
}

function leadColor(lead) {
	return lead == null || lead === 0 ? TEXT.muted : lead > 0 ? TEXT.pass : TEXT.fail;
}

function compareBlock(c, cf, baseUrl) {
	const font = 'font-family:Arial,Helvetica,sans-serif;';
	const th = (text, color, align) =>
		'<th style="' +
		font +
		'padding:0 0 6px 10px;font-size:11px;letter-spacing:0.04em;text-align:' +
		(align || 'right') +
		';color:' +
		color +
		';font-weight:bold;word-break:break-all;">' +
		esc(text) +
		'</th>';
	const td = (text, color, bold) =>
		'<td style="' +
		font +
		'padding:6px 0 6px 10px;border-top:1px solid ' +
		fusion.LINE +
		';font-size:14px;text-align:right;color:' +
		color +
		';' +
		(bold ? 'font-weight:bold;' : '') +
		'">' +
		esc(text) +
		'</td>';
	const rows = cf.rows
		.map(
			(row) =>
				'<tr><td style="' +
				font +
				'padding:6px 0;border-top:1px solid ' +
				fusion.LINE +
				';font-size:13px;color:' +
				TEXT.body +
				';">' +
				esc(row.label) +
				'</td>' +
				td(row.own == null ? '–' : row.own, row.own == null ? TEXT.muted : scoreColor(row.own), true) +
				td(row.rival == null ? '–' : row.rival, row.rival == null ? TEXT.muted : scoreColor(row.rival), true) +
				td(leadText(row.lead), leadColor(row.lead), true) +
				'</tr>'
		)
		.join('');
	const tile = (site, side, color) =>
		'<td width="50%" valign="top" bgcolor="#f3f8f8" style="' +
		font +
		'padding:12px 14px;background:#f3f8f8;border-top:3px solid ' +
		color +
		';border-radius:10px;">' +
		'<p style="margin:0;font-size:12px;line-height:17px;color:' +
		TEXT.body +
		';word-break:break-all;">' +
		esc(fill(c.onlyHas, { site })) +
		'</p>' +
		'<p style="margin:2px 0 0;font-size:26px;line-height:30px;font-weight:bold;color:' +
		color +
		';">' +
		side.count +
		'</p>' +
		'<p style="margin:0;font-size:12px;line-height:17px;color:' +
		TEXT.muted +
		';">' +
		esc(c.openProblems) +
		'</p></td>';
	const ownName = '<b style="color:' + OWN_COLOR + ';">' + esc(cf.own) + '</b>';
	return (
		bodyCell('18px 28px 6px') +
		'<p style="margin:0 0 6px;' +
		font +
		'font-size:13px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:' +
		TEXT.link +
		';">' +
		esc(c.title) +
		'</p>' +
		'<p style="margin:0 0 12px;' +
		font +
		'font-size:15px;line-height:23px;color:' +
		TEXT.body +
		';">' +
		fill(esc(c.intro), {
			own: baseUrl
				? '<a href="' +
					esc(baseUrl) +
					'" style="text-decoration:underline;color:' +
					OWN_COLOR +
					';">' +
					ownName +
					'</a>'
				: ownName,
			when: esc(cf.intro.when),
			rival: '<b style="color:' + RIVAL_COLOR + ';">' + esc(cf.rival) + '</b>',
		}) +
		'</p>' +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
		th(c.area, TEXT.muted, 'left') +
		th(cf.own, OWN_COLOR) +
		th(cf.rival, RIVAL_COLOR) +
		th(c.yourLead, TEXT.muted) +
		'</tr>' +
		rows +
		'</table>' +
		(cf.verdict
			? '<p style="margin:12px 0 0;' +
				font +
				'font-size:14px;line-height:21px;color:' +
				TEXT.strong +
				';font-weight:bold;">' +
				esc(cf.verdict) +
				'</p>'
			: '') +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:12px 0 0;"><tr>' +
		tile(cf.own, cf.ownOnly, OWN_COLOR) +
		'<td width="12" style="font-size:0;">&nbsp;</td>' +
		tile(cf.rival, cf.rivalOnly, RIVAL_COLOR) +
		'</tr></table>' +
		'<p style="margin:10px 0 0;' +
		font +
		'font-size:13px;line-height:19px;color:' +
		TEXT.body +
		';">' +
		esc(cf.shared) +
		'</p>' +
		'<p style="margin:6px 0 0;' +
		font +
		'font-size:12px;line-height:18px;color:' +
		TEXT.muted +
		';">' +
		esc(cf.note) +
		'</p>' +
		'</td></tr>'
	);
}

function watchDeltaBlock(section) {
	if (!section || !section.mailHtml) return '';
	return (
		bodyCell(
			'14px 28px 4px',
			false,
			'font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:' + TEXT.body + ';'
		) +
		section.mailHtml +
		'</td></tr>'
	);
}

function compareText(c, cf) {
	return [
		c.title,
		fill(c.intro, cf.intro),
		cf.rows
			.map(
				(row) =>
					row.label +
					': ' +
					cf.own +
					' ' +
					(row.own == null ? '–' : row.own) +
					' · ' +
					cf.rival +
					' ' +
					(row.rival == null ? '–' : row.rival) +
					' · ' +
					c.yourLead +
					' ' +
					leadText(row.lead)
			)
			.join('\n'),
		cf.verdict,
		fill(c.onlyHas, { site: cf.own }) +
			': ' +
			cf.ownOnly.count +
			' ' +
			c.openProblems +
			' · ' +
			fill(c.onlyHas, { site: cf.rival }) +
			': ' +
			cf.rivalOnly.count +
			' ' +
			c.openProblems,
		cf.shared,
		cf.note,
	]
		.filter(Boolean)
		.join('\n');
}

// What the report mail says depends on whether the record is open, a re-run, or stopped early.
function reportStory(record, t, facts, lang) {
	const open = isOpen(record);
	const plain = facts.score ? null : PLAIN[lang];
	const clear = !facts.total;
	const stopped = !!record && record.status === 'stopped';
	const rerun = !!record && Array.isArray(record.rerunOf) && record.rerunOf.length > 0;
	const failedOn = rerun ? dateOf(record.failedAt) : '';
	const score = facts.score ? Number(facts.score.overall) || 0 : 0;
	const pick = Array.from(facts.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % t.subjects.length;
	const vars = { host: facts.host, score };
	const subject = stopped
		? fill(t.subjectStopped, vars)
		: rerun
			? fill(t.subjectRerun, vars)
			: !facts.score
				? fill(t.subjectPlain, vars)
				: open
					? fill(t.subjectOpen, vars)
					: clear
						? fill(t.subjectClear, vars)
						: fill(t.subjects[pick], vars);
	const key = clear ? 'Clear' : open ? 'Open' : '';
	return {
		open,
		subject,
		title: fill(stopped ? t.titleStopped : t.title, vars),
		lead: [
			rerun ? fill(failedOn ? t.rerun : t.rerunUndated, { host: facts.host, date: failedOn }) : '',
			stopped ? t.leadStopped : '',
			(plain || t)['lead' + key],
		]
			.filter(Boolean)
			.join(' '),
		preheader: fill((plain || t)['preheader' + key], { count: facts.total }),
		cta: open ? t.openFull : t.open,
	};
}

function reportMail(record, options) {
	const opts = options || {};
	const lang = langOf(opts.lang || (record && record.lang));
	const t = COPY[lang];
	const p = PDF_COPY[lang];
	const facts = reportFacts(record, isOpen(record), lang);
	const story = reportStory(record, t, facts, lang);
	const attached = story.open ? p.attachedOpen : p.attached;
	const promise = opts.promise && opts.promise.coupon ? opts.promise : null;
	const kept = promise
		? fill(PROMISE[lang][promise.state === 'apologized' ? 'late' : 'kept'], {
				code: promise.coupon,
				percent: promise.percent,
				date: dateOf(promise.validUntil),
			})
		: '';
	const openUrl = pageUrl(lang, { report: facts.id, utm_campaign: 'report' });
	const anotherUrl = pageUrl(lang, { coupon: promise ? promise.coupon : '', utm_campaign: 'report-another' });
	const fixUrl = facts.findings.length ? pageUrl(lang, { report: facts.id, utm_campaign: 'report-fix' }) : '';
	const csatAsk = csat.mailBlock(lang, opts.csatUrl);
	const cf = compareFacts(record, lang);
	const baseUrl = cf && cf.ownId ? pageUrl(lang, { report: cf.ownId, utm_campaign: 'report-compare' }) : '';
	const scoreHtml = scoreBlock(t, p, facts, story.title);
	const head = scoreHtml || fusion.band('QA-lab URL Review', esc(story.title), metaHtml(t, p, facts), { size: 24 });
	const inner =
		head +
		bodyCell(
			'16px 28px 4px',
			false,
			'font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:' + TEXT.body + ';'
		) +
		esc(story.lead) +
		'</td></tr>' +
		(kept
			? bodyCell(
					'12px 28px 0',
					false,
					'font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:' + TEXT.body + ';'
				) +
				'<p style="margin:0 0 12px;">' +
				esc(kept) +
				'</p>' +
				codeChip(promise.coupon) +
				'</td></tr>'
			: '') +
		(opts.watchDelta ? watchDeltaBlock(opts.watchDelta) : '') +
		(cf ? compareBlock(CMP_COPY[lang], cf, baseUrl) : '') +
		findingsBlock(t, p, lang, facts) +
		bodyCell('18px 28px 22px', true) +
		button(openUrl, story.cta, true) +
		button(anotherUrl, t.another, false) +
		'<p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(t.openNote) +
		'</p>' +
		(opts.attached
			? '<p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:' +
				TEXT.link +
				';font-weight:bold;">&#128206; ' +
				esc(attached) +
				'</p>'
			: '') +
		'</td></tr>' +
		(csatAsk.html || '') +
		'<tr><td style="height:16px;line-height:16px;font-size:0;">&nbsp;</td></tr>' +
		(fixUrl ? fixBlock(t, fixUrl) : '') +
		deeperBlock(t, facts.host, facts.id, lang, 'report', opts.face);
	const findingLines = facts.findings.map(
		(item) =>
			'- [' +
			(t.areas[item.area] || item.area) +
			' · ' +
			(p.sev[item.severity] || item.severity) +
			'] ' +
			item.shown +
			(item.hidden ? ' …' : '') +
			(item.fix ? '\n  ' + FIX_LABEL[lang] + ': ' + item.fix : '')
	);
	const why = opts.why || fill(t.why, { host: facts.host });
	const foot = { stopUrl: opts.stopUrl, kept: dateOf(record && record.retainUntil), live: true, face: opts.face };
	const text = [
		story.title,
		facts.score ? (Number(facts.score.overall) || 0) + ' ' + t.outOf + ' (' + (facts.score.grade || '') + ')' : '',
		facts.score
			? AREAS.filter((area) => facts.score.areas && facts.score.areas[area])
					.map((area) => (t.areas[area] || area) + ' ' + facts.score.areas[area].score)
					.join(' · ')
			: '',
		metaText(t, p, facts),
		'',
		story.lead,
		kept ? '\n' + kept : '',
		opts.watchDelta && opts.watchDelta.text ? '\n' + opts.watchDelta.text : '',
		cf ? '\n' + compareText(CMP_COPY[lang], cf) + (baseUrl ? '\n' + cf.own + ': ' + baseUrl : '') : '',
		findingLines.length ? '\n' + t.findings + '\n' + findingLines.join('\n') : '',
		facts.moreCount ? fill(t.more, { n: facts.moreCount }) : '',
		'',
		story.cta + ': ' + openUrl,
		opts.attached ? attached : '',
		t.another + ': ' + anotherUrl,
		csatAsk.text ? '\n' + csatAsk.text : '',
		'',
		fixUrl
			? t.fixTitle +
				'\n' +
				t.fixLines.map((line) => '- ' + fill(line, { usd: fixFrom() })).join('\n') +
				'\n' +
				t.fixCta +
				': ' +
				fixUrl +
				'\n'
			: '',
		t.deeper,
		t.deeperLines.join('\n'),
		deeperCta(t, opts.face),
		t.book + ': ' + bookLink(lang, facts.host, facts.id, 'report'),
		'',
		footerText(t, why, foot),
	]
		.filter((line, index, all) => line !== '' || all[index - 1] !== '')
		.join('\n');
	return {
		lang,
		subject: story.subject.slice(0, 140),
		text: text.slice(0, 16000),
		html: shell(lang, story.preheader, inner, footerHtml(t, why, foot)),
	};
}

// `promise` is a closed promise (url-review-promise.js apologiesDue) with its url, host, coupon, percent, validUntil, failedAt,
// the deadline in hours and, while the rescue still tries, the days it keeps trying (`stillDays`). options.final is the last
// note once those days passed (giveUpsDue, with `days`), shorter and without the deeper block.
function promiseClosedMail(promise, options) {
	const opts = options || {};
	const row = promise || {};
	const lang = langOf(row.lang);
	const t = COPY[lang];
	const w = PROMISE[lang];
	const end = opts.final ? 'Final' : '';
	const face = mailFace.faceOf(row.lang);
	const host =
		row.host ||
		(() => {
			try {
				return new URL(row.url).hostname;
			} catch (error) {
				return '';
			}
		})() ||
		'your site';
	const failedOn = dateOf(row.failedAt);
	const vars = { host, date: failedOn, hours: row.hours, days: row.days, code: row.coupon, percent: row.percent };
	const lead = [
		fill(failedOn ? w['lead' + end] : w['lead' + end + 'Undated'], vars),
		!end && row.stillDays ? fill(w.still, { days: row.stillDays }) : '',
	]
		.filter(Boolean)
		.join(' ');
	const code = fill(w['code' + end], { percent: row.percent, date: dateOf(row.validUntil) });
	const anotherUrl = pageUrl(lang, { coupon: row.coupon, utm_campaign: end ? 'promise-given-up' : 'promise-closed' });
	const why = fill(t.why, { host });
	const inner =
		fusion.band('QA-lab URL Review &middot; ' + esc(host), esc(fill(w['title' + end], vars))) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 18px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(lead) +
		'</p>' +
		'<p style="margin:0 0 10px;font-size:15px;line-height:23px;color:' +
		TEXT.body +
		';">' +
		esc(code) +
		'</p>' +
		codeChip(row.coupon) +
		button(anotherUrl, t.another, true) +
		'</td></tr>' +
		'<tr><td style="height:16px;line-height:16px;font-size:0;">&nbsp;</td></tr>' +
		(end ? '' : deeperBlock(t, host, '', lang, 'promise', face));
	const text = [
		fill(w['title' + end], vars),
		'',
		lead,
		'',
		code,
		row.coupon,
		'',
		t.another + ': ' + anotherUrl,
		'',
		end ? '' : t.deeper + '\n' + t.deeperLines.join('\n') + '\n' + deeperCta(t, face) + '\n',
		footerText(t, why, { stopUrl: opts.stopUrl, face }),
	]
		.filter((line, index, all) => line !== '' || all[index - 1] !== '')
		.join('\n');
	return {
		lang,
		subject: fill(w['subject' + end], vars).slice(0, 140),
		text: text.slice(0, 16000),
		html: shell(lang, fill(w['preheader' + end], vars), inner, footerHtml(t, why, { stopUrl: opts.stopUrl, face })),
	};
}

// The last note to an asker whose promised report never finished, PROMISE_GIVE_UP_DAYS after the failure; the code stays valid.
const promiseGivenUpMail = (promise, options) =>
	promiseClosedMail(promise, Object.assign({}, options, { final: true }));

function filler(length, seed) {
	const out = [];
	let size = 0;
	let at = seed || 0;
	while (size < length) {
		const word = FILLER_WORDS[at++ % FILLER_WORDS.length];
		out.push(word);
		size += word.length + 1;
	}
	return out.join(' ');
}

let frostStrip = '';

// One pre-blurred strip of filler words, cut into word-sized pieces. Chrome embeds it once,
// where a CSS blur on live text would be rasterized per word and push the PDF past 2 MB.
function stripUrl() {
	if (!frostStrip) {
		frostStrip =
			'data:image/png;base64,' +
			require('fs')
				.readFileSync(require('path').join(__dirname, 'assets', 'frost-strip.png'))
				.toString('base64');
	}
	return frostStrip;
}

let markSvg = '';

function markUrl() {
	if (!markSvg) {
		markSvg =
			'data:image/svg+xml;base64,' +
			require('fs')
				.readFileSync(require('path').join(__dirname, 'assets', 'qa-review-mark-fusion.svg'))
				.toString('base64');
	}
	return markSvg;
}

function frostedLine(text, seed) {
	const cut = frost(text);
	if (!cut.shown) return '';
	let at = seed || 0;
	const words = filler(cut.hidden, seed)
		.split(' ')
		.map((word) => {
			at += 7;
			return (
				'<span class="fz" style="width:' +
				(word.length * 0.5 + 0.2).toFixed(2) +
				'em;background-position:-' +
				(at % 38) +
				'em 50%"></span>'
			);
		});
	return esc(cut.shown) + ' ' + words.join(' ');
}

const PDF_STYLE =
	'@page{size:A4;margin:12mm 0 14mm}@page:first{margin:0 0 14mm}*{box-sizing:border-box}html,body{margin:0;padding:0}' +
	"body{font-family:Inter,'Helvetica Neue',Arial,sans-serif;color:" +
	TEXT.strong +
	';background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:10.5pt;line-height:1.45}' +
	'.page{position:relative;z-index:1;padding:0 0 4mm}' +
	'.wm{position:fixed;top:-30%;left:-30%;width:160%;height:160%;z-index:3;pointer-events:none;display:flex;flex-wrap:wrap;align-content:space-around;justify-content:space-around;gap:18mm 26mm;transform:rotate(-30deg);font-size:13pt;font-weight:600;color:rgba(7,17,22,.08);white-space:nowrap;overflow:hidden}' +
	'.hero{position:relative;background:' +
	FUSION.night +
	';background-image:radial-gradient(circle at 12% 0%,rgba(77,179,187,.42),transparent 48%),radial-gradient(circle at 88% 8%,rgba(185,168,255,.26),transparent 40%),radial-gradient(ellipse at 50% 120%,rgba(126,246,251,.22),transparent 55%),linear-gradient(180deg,' +
	FUSION.ink +
	' 0%,#0a171c 62%,' +
	FUSION.night +
	' 100%);color:#fff;padding:13mm 16mm 13mm;display:flex;gap:9mm;align-items:center}' +
	".hero:after{content:'';position:absolute;left:0;right:0;bottom:0;height:1.2mm;background:linear-gradient(90deg," +
	FUSION.cyan +
	' 0%,' +
	FUSION.teal +
	' 50%,' +
	FUSION.gold +
	' 100%)}' +
	'.mark{width:24mm;height:24mm;flex:none;display:block;border-radius:5.6mm;border:.3mm solid rgba(126,246,251,.4)}' +
	'.hero .who{flex:1;min-width:0}.eyebrow{font-size:8.5pt;letter-spacing:.16em;text-transform:uppercase;color:' +
	FUSION.cyan +
	';margin:0 0 2.4mm}' +
	".host{font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-size:28pt;line-height:1.08;margin:0 0 3mm;word-break:break-all;color:" +
	FUSION.pearl +
	'}' +
	'.meta{font-size:9pt;color:' +
	ON_NIGHT.meta +
	";margin:0}.meta code{font-family:'Fira Code',Menlo,Consolas,monospace;color:" +
	FUSION.pearl +
	'}' +
	'.badge{display:inline-block;margin-top:4mm;padding:1.2mm 3.4mm;border-radius:99px;background:rgba(226,196,138,.14);border:1px solid rgba(226,196,138,.6);color:' +
	FUSION.gold +
	';font-size:8.5pt;font-weight:700;letter-spacing:.04em}' +
	'.ring{width:42mm;height:42mm;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none}' +
	'.ring div{width:33mm;height:33mm;border-radius:50%;background:' +
	FUSION.night +
	';display:flex;flex-direction:column;align-items:center;justify-content:center}' +
	'.ring b{font-size:30pt;line-height:1;color:#fff}.ring i{font-style:normal;font-size:8.5pt;color:' +
	ON_NIGHT.meta +
	'}.ring em{font-style:normal;margin-top:1mm;padding:.6mm 2.6mm;border-radius:99px;font-size:9pt;font-weight:700;color:' +
	FUSION.night +
	'}' +
	'.stats{display:flex;gap:4mm;padding:0 16mm;margin-top:-6mm;position:relative}' +
	'.stat{flex:1;background:#fff;border:1px solid ' +
	fusion.LINE +
	';border-top:.8mm solid ' +
	FUSION.teal +
	';border-radius:4mm;padding:3.4mm 4mm}' +
	'.stat b{display:block;font-size:17pt;line-height:1.1}.stat span{font-size:8pt;color:' +
	TEXT.muted +
	';text-transform:uppercase;letter-spacing:.06em}' +
	'.stat.fail{border-top-color:' +
	FUSION.coral +
	'}.stat.risk{border-top-color:' +
	FUSION.gold +
	'}' +
	'.sec{margin:7mm 16mm 0}.sec h2{font-size:9pt;letter-spacing:.14em;text-transform:uppercase;color:' +
	TEXT.link +
	';margin:0 0 3mm}' +
	'.note{font-size:9pt;color:' +
	TEXT.body +
	';margin:0 0 3mm}' +
	'.areas{display:grid;grid-template-columns:1fr 1fr;gap:2.4mm 8mm;background:#fff;border:1px solid ' +
	fusion.LINE +
	';border-radius:4mm;padding:5mm}' +
	'.area{display:grid;grid-template-columns:27mm 1fr 9mm;align-items:center;gap:3mm;font-size:9.5pt}' +
	'.bar{height:2.6mm;border-radius:2mm;background:' +
	fusion.TRACK +
	';overflow:hidden}.bar i{display:block;height:100%;border-radius:2mm}' +
	'.area b{text-align:right}' +
	'.finding{background:#fff;border:1px solid ' +
	fusion.LINE +
	';border-left:1.4mm solid #a9bcc1;border-radius:3mm;padding:3.2mm 4mm;margin:0 0 2.6mm;break-inside:avoid}' +
	'.finding .k{font-size:7.8pt;letter-spacing:.08em;text-transform:uppercase;color:' +
	TEXT.muted +
	';margin:0 0 1mm}' +
	'.finding .k b{display:inline-block;padding:.2mm 2mm;border-radius:99px;color:' +
	FUSION.night +
	';letter-spacing:.06em}' +
	'.finding .t{font-weight:700;margin:0 0 1mm}.finding .e{color:' +
	TEXT.body +
	';margin:0;font-size:9.5pt}' +
	'.finding .f{margin:1.6mm 0 0;padding:1.6mm 2.4mm;border-radius:2mm;background:#effafb;color:' +
	TEXT.strong +
	';font-size:9.5pt}.finding .f b{color:' +
	TEXT.link +
	'}' +
	'.meta .url{display:block;margin-top:1mm;color:' +
	ON_NIGHT.meta +
	';word-break:break-all}' +
	'.fz{display:inline-block;height:1.25em;vertical-align:-.28em;background-repeat:repeat-x;background-size:auto 2.3em}' +
	'.cases{display:grid;grid-template-columns:1fr 1fr;gap:2mm 5mm}' +
	'.case{background:#fff;border:1px solid ' +
	fusion.LINE +
	';border-radius:2.6mm;padding:2.4mm 3mm;font-size:9pt;break-inside:avoid}' +
	".case code{font-family:'Fira Code',Menlo,Consolas,monospace;font-size:7.8pt;color:" +
	TEXT.link +
	';margin-right:1.6mm}.case small{color:' +
	TEXT.muted +
	';font-size:7.8pt}' +
	'.more{font-size:9pt;color:' +
	TEXT.muted +
	';margin:2.6mm 0 0}' +
	'.cta{margin:8mm 16mm 0;border-radius:5mm;padding:7mm 8mm;color:#fff;background:' +
	FUSION.night +
	';background-image:radial-gradient(circle at 95% 0%,rgba(226,196,138,.22),transparent 45%),linear-gradient(120deg,' +
	FUSION.night +
	' 0%,' +
	FUSION.ink +
	' 70%,#0d4f55 100%);border-left:1.4mm solid ' +
	FUSION.gold +
	';break-inside:avoid}' +
	".cta h3{margin:0 0 2mm;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:normal;font-size:19pt;color:" +
	FUSION.pearl +
	'}.cta p{margin:0 0 1.6mm;color:' +
	ON_NIGHT.soft +
	';font-size:10pt}' +
	'.btns{margin-top:4mm;display:flex;gap:3mm;flex-wrap:wrap}' +
	'.btn{display:inline-block;padding:2.8mm 5mm;border-radius:99px;font-weight:700;text-decoration:none;font-size:10pt}' +
	'.btn.p{background:' +
	FUSION.cyan +
	';color:' +
	FUSION.night +
	'}.btn.s{border:1px solid ' +
	FUSION.teal +
	';color:' +
	FUSION.cyan +
	'}' +
	'.cmp{background:#fff;border:1px solid ' +
	fusion.LINE +
	';border-radius:4mm;padding:5mm;break-inside:avoid}.cmp .note{margin:0 0 3mm}' +
	'.cmp table{width:100%;border-collapse:collapse;font-size:9.5pt}.cmp th,.cmp td{padding:1.4mm 0 1.4mm 3mm;text-align:right;border-bottom:1px solid ' +
	fusion.LINE +
	'}' +
	'.cmp th{font-size:7.8pt;letter-spacing:.06em;text-transform:uppercase;word-break:break-all}.cmp th:first-child,.cmp td:first-child{text-align:left;padding-left:0}' +
	'.cmp .own{color:' +
	OWN_COLOR +
	'}.cmp .rival{color:' +
	RIVAL_COLOR +
	'}.cmp .verdict{font-weight:700;margin:3mm 0 0}' +
	'.only{display:grid;grid-template-columns:1fr 1fr;gap:5mm;margin-top:4mm}.only>div{border-top:1mm solid;padding-top:2mm;font-size:9pt}.only h3{margin:0 0 1.6mm;font-size:9pt;word-break:break-all}' +
	'.only ul{margin:0;padding-left:4mm}.only li{margin:0 0 1mm}.only small{color:' +
	TEXT.muted +
	'}';

// The running footer sits in the page margin: a position:fixed footer lands over the content on pages after the first.
// Agency white-label keeps a small “Report by QA-lab” line (#3482 / #W2A).
function pdfFooter(id, brand) {
	const box =
		"font-family:Inter,'Helvetica Neue',Arial,sans-serif;font-size:8pt;color:" +
		TEXT.muted +
		';border-top:1px solid ' +
		fusion.LINE +
		';vertical-align:middle;';
	const quoted = '"' + String(id || '').replace(/[^A-Za-z0-9_-]/g, '') + '"';
	const left =
		brand && brand.companyName
			? String(brand.companyName).replace(/["\\]/g, '') + ' · Report by QA-lab'
			: 'QA-lab URL Review · qalabreview.com/qa-review.html';
	return (
		'@page{@bottom-left{content:"' +
		left +
		'";padding-left:16mm;' +
		box +
		'}' +
		'@bottom-right{content:' +
		quoted +
		' "  ·  " counter(page) " / " counter(pages);padding-right:16mm;text-align:right;' +
		box +
		'}}'
	);
}

// Problem titles are lines of the report, so an unpaid PDF frosts them like the findings.
function comparePdf(c, cf, t, lineOf) {
	const cell = (value, cls) =>
		'<td class="' +
		cls +
		'"><b' +
		(value == null ? '' : ' style="color:' + scoreColor(value) + '"') +
		'>' +
		(value == null ? '–' : value) +
		'</b></td>';
	const rows = cf.rows
		.map(
			(row) =>
				'<tr><td>' +
				esc(row.label) +
				'</td>' +
				cell(row.own, '') +
				cell(row.rival, '') +
				'<td><b style="color:' +
				leadColor(row.lead) +
				'">' +
				esc(leadText(row.lead)) +
				'</b></td></tr>'
		)
		.join('');
	const list = (site, side, cls, seed) =>
		'<div class="' +
		cls +
		'" style="border-color:' +
		(cls === 'own' ? OWN_COLOR : RIVAL_COLOR) +
		'"><h3>' +
		esc(fill(c.onlyHas, { site })) +
		': ' +
		side.count +
		'</h3>' +
		(side.items.length
			? '<ul>' +
				side.items
					.map(
						(item, index) =>
							'<li>' +
							lineOf(item.title, seed + index) +
							' <small>' +
							esc(t.areas[item.area] || item.area || '') +
							'</small></li>'
					)
					.join('') +
				'</ul>' +
				(side.count > side.items.length
					? '<p class="more">' + esc(fill(c.more, { n: side.count - side.items.length })) + '</p>'
					: '')
			: '<p class="more">' + esc(c.none) + '</p>') +
		'</div>';
	return (
		'<div class="sec"><h2>' +
		esc(c.title) +
		'</h2><div class="cmp">' +
		'<p class="note">' +
		fill(esc(c.intro), {
			own: '<b class="own">' + esc(cf.own) + '</b>',
			when: esc(cf.intro.when),
			rival: '<b class="rival">' + esc(cf.rival) + '</b>',
		}) +
		'</p>' +
		'<table><thead><tr><th>' +
		esc(c.area) +
		'</th><th class="own">' +
		esc(cf.own) +
		'</th><th class="rival">' +
		esc(cf.rival) +
		'</th><th>' +
		esc(c.yourLead) +
		'</th></tr></thead><tbody>' +
		rows +
		'</tbody></table>' +
		(cf.verdict ? '<p class="verdict">' + esc(cf.verdict) + '</p>' : '') +
		'<div class="only">' +
		list(cf.own, cf.ownOnly, 'own', 11) +
		list(cf.rival, cf.rivalOnly, 'rival', 31) +
		'</div>' +
		'<p class="more">' +
		esc(cf.shared) +
		' ' +
		esc(cf.note) +
		'</p>' +
		'</div></div>'
	);
}

// A print page for the mail attachment. On an unpaid report hidden words are filler, so the PDF never carries them.
function reportPdf(record, options) {
	const opts = options || {};
	const lang = langOf(opts.lang || (record && record.lang));
	const t = COPY[lang];
	const p = PDF_COPY[lang];
	const report = (record && record.report) || {};
	const ins = report.insights || {};
	const open = isOpen(record);
	const lineOf = (text, seed) => (open ? esc(text) : frostedLine(text, seed));
	const facts = reportFacts(record, open, lang);
	const cf = compareFacts(record, lang);
	const all = (Array.isArray(ins.findings) ? ins.findings : [])
		.filter((item) => item && (item.verdict === 'fail' || item.verdict === 'risk'))
		.sort((a, b) => (a.rank || 999) - (b.rank || 999));
	const fails = all.filter((item) => item.verdict === 'fail').length;
	const overall = facts.score ? Number(facts.score.overall) || 0 : 0;
	const ringColor = scoreFill(overall);
	const when = new Date(report.fetchedAt || (record && record.createdAt) || Date.now());
	const date = isNaN(when) ? '' : when.toISOString().slice(0, 10);
	const openUrl = pageUrl(lang, { report: facts.id, utm_campaign: 'report-pdf' });
	const areas = facts.score
		? AREAS.map((area) => {
				const row = (facts.score.areas || {})[area];
				if (!row) return '';
				const value = Math.max(0, Math.min(100, Number(row.score) || 0));
				return (
					'<div class="area"><span>' +
					esc(t.areas[area] || area) +
					'</span><div class="bar"><i style="width:' +
					value +
					'%;background:' +
					scoreFill(value) +
					'"></i></div><b style="color:' +
					scoreColor(value) +
					'">' +
					value +
					'</b></div>'
				);
			}).join('')
		: '';
	const findings = all
		.map(
			(item, index) =>
				'<div class="finding" style="border-left-color:' +
				(SEVERITY_DOT[item.severity] || SEVERITY_DOT.low) +
				'">' +
				'<p class="k">' +
				esc(t.areas[item.area] || item.area || '') +
				' · <b style="' +
				(SEVERITY_CHIP[item.severity] || SEVERITY_CHIP.low) +
				'">' +
				esc(p.sev[item.severity] || item.severity || p.sev.low) +
				'</b></p>' +
				'<p class="t">' +
				lineOf(findingLine(lang, item, 'title'), index) +
				'</p>' +
				(item.evidence ? '<p class="e">' + lineOf(findingLine(lang, item, 'evidence'), index + 3) + '</p>' : '') +
				(open && item.fix
					? '<p class="f"><b>' + esc(FIX_LABEL[lang]) + ':</b> ' + esc(findingLine(lang, item, 'fix')) + '</p>'
					: '') +
				'</div>'
		)
		.join('');
	const caseRows = (Array.isArray(report.cases) ? report.cases : [])
		.slice(0, PDF_CASES)
		.map(
			(item, index) =>
				'<div class="case"><code>' +
				esc(item.id || '') +
				'</code><small>' +
				esc(item.layer || '') +
				'</small><br>' +
				lineOf(findingLine(lang, item, 'title'), index + 7) +
				'</div>'
		)
		.join('');
	const moreCases = Math.max(0, facts.cases - PDF_CASES);
	const finalUrl = /^https?:\/\//i.test(String(report.finalUrl || '')) ? String(report.finalUrl).slice(0, 200) : '';
	// Fixed, so the print engine repeats it on every page.
	const mark = String((record && record.email) || '');
	const watermark = mark
		? '<div class="wm" aria-hidden="true">' + ('<span>' + esc(mark) + '</span>').repeat(40) + '</div>'
		: '';
	const brand = opts.brand || null;
	const heroMark = brand && brand.logoDataUrl ? brand.logoDataUrl : markUrl();
	const heroAlt = brand && brand.companyName ? brand.companyName : 'QA-lab URL Review';
	const heroEyebrow =
		brand && brand.companyName
			? esc(brand.companyName) + ' <span style="opacity:.72;font-weight:500">· Report by QA-lab</span>'
			: 'QA-lab URL Review';
	const html =
		'<!DOCTYPE html><html lang="' +
		lang +
		'"><head><meta charset="utf-8"><title>' +
		esc(brand && brand.companyName ? brand.companyName + ' · ' : '') +
		'QA-lab URL Review · ' +
		esc(facts.host) +
		'</title><style>' +
		PDF_STYLE +
		pdfFooter(facts.id, brand) +
		(open ? '' : '.fz{background-image:url(' + stripUrl() + ')}') +
		'</style></head><body>' +
		watermark +
		'<div class="page">' +
		'<div class="hero"><img class="mark" src="' +
		heroMark +
		'" alt="' +
		esc(heroAlt) +
		'"><div class="who"><p class="eyebrow">' +
		heroEyebrow +
		'</p><p class="host">' +
		esc(facts.host) +
		'</p>' +
		'<p class="meta">' +
		esc(fill(p.read, { date })) +
		' · <code>' +
		esc(facts.id) +
		'</code>' +
		(finalUrl ? '<span class="url">' + esc(finalUrl) + '</span>' : '') +
		'</p><span class="badge">' +
		esc(open ? p.badgeOpen : p.badge) +
		'</span></div>' +
		(facts.score
			? '<div class="ring" style="background:conic-gradient(' +
				ringColor +
				' ' +
				overall * 3.6 +
				'deg,rgba(233,253,255,.14) 0)"><div><b>' +
				overall +
				'</b><i>' +
				esc(t.outOf) +
				'</i><em style="background:' +
				ringColor +
				'">' +
				esc(facts.score.grade || '') +
				'</em></div></div>'
			: '') +
		'</div>' +
		'<div class="stats">' +
		'<div class="stat"><b>' +
		facts.pages +
		'</b><span>' +
		esc(t.pages) +
		(facts.found ? ' ' + esc(t.pagesFound.replace('{n}', facts.found)) : '') +
		'</span></div>' +
		'<div class="stat"><b>' +
		facts.cases +
		'</b><span>' +
		esc(t.cases) +
		'</span></div>' +
		'<div class="stat fail"><b style="color:' +
		TEXT.fail +
		'">' +
		fails +
		'</b><span>' +
		esc(p.fails) +
		'</span></div>' +
		'<div class="stat risk"><b style="color:' +
		TEXT.risk +
		'">' +
		(all.length - fails) +
		'</b><span>' +
		esc(p.risks) +
		'</span></div>' +
		'</div>' +
		(areas ? '<div class="sec"><div class="areas">' + areas + '</div></div>' : '') +
		(opts.watchDelta && opts.watchDelta.pdfHtml
			? '<div class="sec watch-delta">' + opts.watchDelta.pdfHtml + '</div>'
			: '') +
		(cf ? comparePdf(CMP_COPY[lang], cf, t, lineOf) : '') +
		(findings
			? '<div class="sec"><h2>' +
				esc(p.findings) +
				'</h2>' +
				(open ? '' : '<p class="note">' + esc(p.note) + '</p>') +
				findings +
				'</div>'
			: '') +
		(caseRows
			? '<div class="sec"><h2>' +
				esc(p.cases) +
				'</h2><div class="cases">' +
				caseRows +
				'</div>' +
				(moreCases ? '<p class="more">' + esc(fill(p.moreCases, { n: moreCases })) + '</p>' : '') +
				'</div>'
			: '') +
		'<div class="cta"><h3>' +
		esc(t.deeper) +
		'</h3>' +
		t.deeperLines.map((line) => '<p>→ ' + esc(line) + '</p>').join('') +
		'<div class="btns"><a class="btn p" href="' +
		esc(openUrl) +
		'">' +
		esc(open ? t.openFull : p.unlock) +
		'</a><a class="btn s" href="' +
		esc(deeperUrl(t, facts.host, facts.id, opts.face && opts.face.email)) +
		'">' +
		esc(deeperCta(t, opts.face)) +
		'</a><a class="btn s" href="' +
		esc(bookLink(lang, facts.host, facts.id, 'report-pdf')) +
		'">' +
		esc(t.book) +
		'</a></div></div>' +
		'</div></body></html>';
	const slug = facts.host
		.replace(/[^a-z0-9.-]/gi, '-')
		.replace(/-+/g, '-')
		.slice(0, 60);
	return { html, filename: 'qa-lab-' + slug + '-' + (open ? p.fileOpen : p.file) + '.pdf' };
}

function noteMail(note, options) {
	const opts = options || {};
	const lang = langOf(note && note.lang);
	const t = COPY[lang];
	const face = mailFace.faceOf(note && note.lang);
	const host = (note && note.host) || 'your site';
	const openUrl = pageUrl(lang, {
		report: note && note.reportId,
		coupon: opts.coupon,
		utm_campaign: 'note-' + ((note && note.kind) || 'return'),
	});
	const anotherUrl = pageUrl(lang, { coupon: opts.coupon, utm_campaign: 'note-another' });
	const inner =
		fusion.band('QA-lab URL Review &middot; ' + esc(host), esc(note && note.title)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 18px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(note && note.body) +
		'</p>' +
		(note && note.reportId ? button(openUrl, t.reopen, true) : '') +
		button(anotherUrl, t.another, !(note && note.reportId)) +
		'<p style="margin:4px 0 0;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(t.openNote) +
		'</p>' +
		'</td></tr>' +
		'<tr><td style="height:16px;line-height:16px;font-size:0;">&nbsp;</td></tr>' +
		deeperBlock(t, host, note && note.reportId, lang, 'note', face);
	const text = [
		note && note.title,
		'',
		note && note.body,
		'',
		note && note.reportId ? t.reopen + ': ' + openUrl : '',
		t.another + ': ' + anotherUrl,
		'',
		t.deeper,
		t.deeperLines.join('\n'),
		deeperCta(t, face),
		t.book + ': ' + bookLink(lang, note && note.host, note && note.reportId, 'note'),
		'',
		footerText(t, fill(t.why, { host }), { stopUrl: opts.stopUrl, face }),
	]
		.filter((line, index, all) => line !== '' || all[index - 1] !== '')
		.join('\n');
	return {
		lang,
		subject: String((note && note.subject) || 'QA-lab URL Review').slice(0, 140),
		text: text.slice(0, 16000),
		html: shell(
			lang,
			(note && note.title) || '',
			inner,
			footerHtml(t, fill(t.why, { host }), { stopUrl: opts.stopUrl, face })
		),
	};
}

const SIGN_IN = {
	en: {
		subject: '{code} is your QA-lab sign-in code',
		title: 'Sign in to QA-lab URL Review',
		lead: 'Type this code on the page where you asked for it. It works for 15 minutes.',
		link: 'Or open this link in the same browser, on the same device:',
		button: 'Sign in on this device',
		device: 'A code or link opened on another device or browser signs no one in and starts no review.',
		why: 'You get this because a sign-in with this address was asked for at qalabreview.com. If it was not you, ignore this email.',
	},
	es: {
		subject: '{code} es tu código para entrar a QA-lab',
		title: 'Entra a QA-lab URL Review',
		lead: 'Escribe este código en la página donde lo pediste. Sirve durante 15 minutos.',
		link: 'O abre este enlace en el mismo navegador, en el mismo dispositivo:',
		button: 'Entrar en este dispositivo',
		device: 'Un código o enlace abierto en otro dispositivo o navegador no inicia sesión ni empieza ninguna revisión.',
		why: 'Recibes esto porque alguien pidió entrar con esta dirección en qalabreview.com. Si no fuiste tú, ignora este correo.',
	},
	pt: {
		subject: '{code} é o seu código de acesso ao QA-lab',
		title: 'Entre no QA-lab URL Review',
		lead: 'Digite este código na página onde você o pediu. Ele vale por 15 minutos.',
		link: 'Ou abra este link no mesmo navegador, no mesmo dispositivo:',
		button: 'Entrar neste dispositivo',
		device: 'Um código ou link aberto em outro dispositivo ou navegador não faz login nem inicia nenhuma revisão.',
		why: 'Você recebeu isto porque alguém pediu para entrar com este endereço em qalabreview.com. Se não foi você, ignore este e-mail.',
	},
	de: {
		subject: '{code} ist Ihr Anmeldecode für QA-lab',
		title: 'Bei QA-lab URL Review anmelden',
		lead: 'Geben Sie diesen Code auf der Seite ein, auf der Sie ihn angefordert haben. Er gilt 15 Minuten.',
		link: 'Oder öffnen Sie diesen Link im selben Browser auf demselben Gerät:',
		button: 'Auf diesem Gerät anmelden',
		device:
			'Ein Code oder Link, der auf einem anderen Gerät oder Browser geöffnet wird, meldet niemanden an und startet keine Prüfung.',
		why: 'Sie erhalten diese E-Mail, weil auf qalabreview.com eine Anmeldung mit dieser Adresse angefordert wurde. Waren Sie es nicht, ignorieren Sie sie.',
	},
	fr: {
		subject: '{code} est votre code de connexion QA-lab',
		title: 'Connexion à QA-lab URL Review',
		lead: "Saisissez ce code sur la page où vous l'avez demandé. Il est valable 15 minutes.",
		link: 'Ou ouvrez ce lien dans le même navigateur, sur le même appareil :',
		button: 'Me connecter sur cet appareil',
		device:
			'Un code ou un lien ouvert sur un autre appareil ou navigateur ne connecte personne et ne lance aucune revue.',
		why: "Vous recevez ce message parce qu'une connexion avec cette adresse a été demandée sur qalabreview.com. Si ce n'était pas vous, ignorez-le.",
	},
	it: {
		subject: '{code} è il tuo codice di accesso a QA-lab',
		title: 'Accedi a QA-lab URL Review',
		lead: "Scrivi questo codice nella pagina in cui l'hai chiesto. Vale 15 minuti.",
		link: 'Oppure apri questo link nello stesso browser, sullo stesso dispositivo:',
		button: 'Accedi su questo dispositivo',
		device:
			'Un codice o un link aperto su un altro dispositivo o browser non fa accedere nessuno e non avvia alcuna revisione.',
		why: 'Ricevi questa email perché su qalabreview.com è stato chiesto un accesso con questo indirizzo. Se non sei stato tu, ignorala.',
	},
};

// `page` is the path that asked for the code, so the link returns there as the OAuth return does.
function signInMail(lang, sign, page) {
	const code = langOf(lang);
	const t = SIGN_IN[code];
	const back = String(page || '').replace(/^\//, '') === ACCOUNT_PAGE ? ACCOUNT_PAGE : '';
	const link = pageUrl(code, { signin: sign.id, key: sign.token, utm_campaign: 'sign-in' }, back);
	const inner =
		fusion.band('QA-lab URL Review', esc(t.title)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(t.lead) +
		'</p>' +
		'<p style="margin:0 0 20px;"><span style="display:inline-block;padding:10px 6px 10px 18px;background:#f3f8f8;border:1px solid ' +
		fusion.LINE +
		';border-left:4px solid ' +
		FUSION.gold +
		";border-radius:10px;font-family:'Fira Code','Courier New',monospace;font-size:34px;line-height:40px;letter-spacing:0.3em;font-weight:bold;color:" +
		TEXT.strong +
		';">' +
		esc(sign.code) +
		'</span></p>' +
		'<p style="margin:0 0 12px;font-size:14px;line-height:21px;color:' +
		TEXT.body +
		';">' +
		esc(t.link) +
		'</p>' +
		button(link, t.button, true) +
		'<p style="margin:6px 0 0;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(t.device) +
		'</p>' +
		'</td></tr>';
	return {
		lang: code,
		subject: fill(t.subject, { code: sign.code }),
		text: [t.title, '', t.lead, '', sign.code, '', t.link, link, '', t.device, '', footerText(COPY[code], t.why)].join(
			'\n'
		),
		html: shell(code, t.lead, inner, footerHtml(COPY[code], t.why)),
	};
}

const SHARED_OPEN = {
	en: {
		subject: 'Someone else opened your report link for {host}',
		title: 'Another account opened your report link',
		lead: 'Someone signed in with a different account opened the link to your review of {host} on {date}.',
		safe: 'They saw only the blurred preview, with the findings under frost. A report opens in full only for the account that ran it.',
		button: 'Open your report',
		once: 'This notice is sent once per report. Later opens are not emailed.',
	},
	es: {
		subject: 'Alguien más abrió el enlace de tu informe de {host}',
		title: 'Otra cuenta abrió el enlace de tu informe',
		lead: 'Alguien con otra cuenta abrió el enlace de tu revisión de {host} el {date}.',
		safe: 'Solo vio la vista previa difuminada, con los hallazgos bajo la escarcha. Un informe se abre completo solo para la cuenta que lo pidió.',
		button: 'Abrir tu informe',
		once: 'Este aviso se envía una vez por informe. Las aperturas siguientes no se avisan por correo.',
	},
	pt: {
		subject: 'Outra pessoa abriu o link do seu relatório de {host}',
		title: 'Outra conta abriu o link do seu relatório',
		lead: 'Alguém com outra conta abriu o link da sua revisão de {host} em {date}.',
		safe: 'Essa pessoa viu só a prévia desfocada, com os achados sob a geada. Um relatório abre completo só para a conta que o pediu.',
		button: 'Abrir seu relatório',
		once: 'Este aviso é enviado uma vez por relatório. As próximas aberturas não geram e-mail.',
	},
	de: {
		subject: 'Jemand anderes hat den Link zu Ihrem Bericht über {host} geöffnet',
		title: 'Ein anderes Konto hat Ihren Berichtslink geöffnet',
		lead: 'Jemand mit einem anderen Konto hat am {date} den Link zu Ihrer Prüfung von {host} geöffnet.',
		safe: 'Zu sehen war nur die unscharfe Vorschau, die Befunde blieben unter Frost. Ein Bericht öffnet sich vollständig nur für das Konto, das ihn gestartet hat.',
		button: 'Ihren Bericht öffnen',
		once: 'Dieser Hinweis kommt einmal pro Bericht. Spätere Aufrufe werden nicht gemailt.',
	},
	fr: {
		subject: "Quelqu'un d'autre a ouvert le lien de votre rapport sur {host}",
		title: 'Un autre compte a ouvert le lien de votre rapport',
		lead: 'Une personne connectée avec un autre compte a ouvert le lien de votre revue de {host} le {date}.',
		safe: "Elle n'a vu que l'aperçu flouté, avec les constats sous le givre. Un rapport ne s'ouvre en entier que pour le compte qui l'a lancé.",
		button: 'Ouvrir votre rapport',
		once: 'Cet avis est envoyé une fois par rapport. Les ouvertures suivantes ne sont pas signalées par e-mail.',
	},
	it: {
		subject: 'Qualcun altro ha aperto il link del tuo report su {host}',
		title: 'Un altro account ha aperto il link del tuo report',
		lead: 'Qualcuno con un altro account ha aperto il link della tua revisione di {host} il {date}.',
		safe: "Ha visto solo l'anteprima sfocata, con i risultati sotto la brina. Un report si apre per intero solo per l'account che l'ha avviato.",
		button: 'Apri il tuo report',
		once: 'Questo avviso arriva una volta per report. Le aperture successive non vengono segnalate via email.',
	},
};

// Never names or describes who opened the link.
function sharedOpenMail(record, at) {
	const code = langOf(record && record.lang);
	const t = SHARED_OPEN[code];
	const host = (record && record.report && record.report.host) || '';
	const vars = { host, date: dateOf(at) };
	const link = pageUrl(code, { report: record && record.id, utm_campaign: 'shared-open' });
	const why = fill(COPY[code].why, { host });
	const inner =
		fusion.band('QA-lab URL Review', esc(t.title)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(fill(t.lead, vars)) +
		'</p>' +
		'<p style="margin:0 0 20px;font-size:15px;line-height:23px;color:' +
		TEXT.body +
		';">' +
		esc(t.safe) +
		'</p>' +
		button(link, t.button, true) +
		'<p style="margin:6px 0 0;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(t.once) +
		'</p>' +
		'</td></tr>';
	return {
		lang: code,
		subject: fill(t.subject, vars),
		text: [
			t.title,
			'',
			fill(t.lead, vars),
			'',
			t.safe,
			'',
			t.button + ': ' + link,
			'',
			t.once,
			'',
			footerText(COPY[code], why),
		].join('\n'),
		html: shell(code, fill(t.lead, vars), inner, footerHtml(COPY[code], why)),
	};
}

// Scheduled-watch alert (#1135): only when a re-run shows a score drop or a new failing finding. `reasons` come from
// url-review-watch-schedule.deltaGate; `delta` is url-review-watch-mail-delta.attachSections or null.
const WATCH_ALERT = {
	en: {
		subject: '{host} changed since the last check: {before} to {now}',
		title: 'Your watched site changed',
		lead: 'The scheduled re-check of {host} found something worth a look.',
		drop: 'The overall score fell from {before} to {now}.',
		area: '{area} fell from {before} to {now}.',
		fresh: '{n} new failing or risky finding(s): {titles}',
		key: '{label}: {title}',
		payment:
			'The third-party scripts on your payment pages changed since the last check. Compare them with your script list.',
		groups: { secrets: 'New secret exposed', takeover: 'Subdomain takeover risk', tls: 'TLS regression' },
		button: 'Open your account',
		once: 'You get this mail only when something gets worse. Turn the watch off from your account.',
	},
	es: {
		subject: '{host} cambió desde la última revisión: {before} a {now}',
		title: 'Tu sitio vigilado cambió',
		lead: 'La nueva revisión programada de {host} encontró algo que vale la pena mirar.',
		drop: 'La puntuación general bajó de {before} a {now}.',
		area: '{area} bajó de {before} a {now}.',
		fresh: '{n} hallazgo(s) nuevo(s) en fallo o riesgo: {titles}',
		key: '{label}: {title}',
		payment:
			'Los scripts de terceros de tus páginas de pago cambiaron desde la última revisión. Compáralos con tu lista de scripts.',
		groups: { secrets: 'Nuevo secreto expuesto', takeover: 'Riesgo de toma de subdominio', tls: 'Regresión de TLS' },
		button: 'Abrir tu cuenta',
		once: 'Recibes este correo solo cuando algo empeora. Apaga la vigilancia desde tu cuenta.',
	},
	pt: {
		subject: '{host} mudou desde a última verificação: {before} para {now}',
		title: 'Seu site vigiado mudou',
		lead: 'A nova verificação agendada de {host} encontrou algo que merece atenção.',
		drop: 'A pontuação geral caiu de {before} para {now}.',
		area: '{area} caiu de {before} para {now}.',
		fresh: '{n} novo(s) achado(s) em falha ou risco: {titles}',
		key: '{label}: {title}',
		payment:
			'Os scripts de terceiros das suas páginas de pagamento mudaram desde a última verificação. Compare-os com a sua lista de scripts.',
		groups: { secrets: 'Novo segredo exposto', takeover: 'Risco de tomada de subdomínio', tls: 'Regressão de TLS' },
		button: 'Abrir sua conta',
		once: 'Você recebe este e-mail só quando algo piora. Desligue a vigilância na sua conta.',
	},
	de: {
		subject: '{host} hat sich seit der letzten Prüfung verändert: {before} auf {now}',
		title: 'Ihre überwachte Website hat sich verändert',
		lead: 'Die geplante erneute Prüfung von {host} hat etwas gefunden, das einen Blick wert ist.',
		drop: 'Die Gesamtpunktzahl sank von {before} auf {now}.',
		area: '{area} sank von {before} auf {now}.',
		fresh: '{n} neue(r) Befund(e) mit Fehler oder Risiko: {titles}',
		key: '{label}: {title}',
		payment:
			'Die Skripte von Dritten auf Ihren Zahlungsseiten haben sich seit der letzten Prüfung geändert. Vergleichen Sie sie mit Ihrer Skriptliste.',
		groups: {
			secrets: 'Neues Geheimnis offengelegt',
			takeover: 'Risiko der Subdomain-Übernahme',
			tls: 'TLS-Rückschritt',
		},
		button: 'Ihr Konto öffnen',
		once: 'Sie erhalten diese Mail nur, wenn etwas schlechter wird. Schalten Sie die Überwachung in Ihrem Konto aus.',
	},
	fr: {
		subject: '{host} a changé depuis la dernière vérification : {before} à {now}',
		title: 'Votre site surveillé a changé',
		lead: 'La nouvelle vérification programmée de {host} a relevé quelque chose qui mérite un coup d’œil.',
		drop: 'Le score global est passé de {before} à {now}.',
		area: '{area} est passé de {before} à {now}.',
		fresh: '{n} nouveau(x) constat(s) en échec ou à risque : {titles}',
		key: '{label} : {title}',
		payment:
			'Les scripts tiers de vos pages de paiement ont changé depuis la dernière vérification. Comparez-les à votre liste de scripts.',
		groups: {
			secrets: 'Nouveau secret exposé',
			takeover: 'Risque de prise de contrôle de sous-domaine',
			tls: 'Régression TLS',
		},
		button: 'Ouvrir votre compte',
		once: 'Vous ne recevez ce mail que lorsque quelque chose se dégrade. Désactivez la surveillance depuis votre compte.',
	},
	it: {
		subject: '{host} è cambiato dall’ultimo controllo: da {before} a {now}',
		title: 'Il tuo sito monitorato è cambiato',
		lead: 'Il nuovo controllo programmato di {host} ha trovato qualcosa che merita attenzione.',
		drop: 'Il punteggio complessivo è sceso da {before} a {now}.',
		area: '{area} è sceso da {before} a {now}.',
		fresh: '{n} nuovo/i risultato/i in errore o a rischio: {titles}',
		key: '{label}: {title}',
		payment:
			'Gli script di terze parti delle tue pagine di pagamento sono cambiati dall’ultimo controllo. Confrontali con il tuo elenco di script.',
		groups: {
			secrets: 'Nuovo segreto esposto',
			takeover: 'Rischio di takeover del sottodominio',
			tls: 'Regressione TLS',
		},
		button: 'Apri il tuo account',
		once: 'Ricevi questa email solo quando qualcosa peggiora. Disattiva il monitoraggio dal tuo account.',
	},
};

// Concierge watch pilot mails (#4802 / #4813 / #4821 / #4824): offer, activation, expiry reminder in the six mail languages.
// `{...}` slots are filled in watchPilotCopy(); `checks` is the cadence noun phrase, `when`/`until` the date phrase.
const WATCH_PILOT = {
	en: {
		whyWaitlist: 'QA-lab URL Review watch waitlist',
		whyPilot: 'QA-lab URL Review watch pilot',
		checks: { daily: 'daily checks', weekly: 'weekly checks' },
		sites: '{n} sites',
		customSites: 'a custom number of sites',
		manage: 'Manage watches',
		offer: {
			subject: 'You are on the URL Review watch waitlist',
			lead: 'Thanks for telling us you want more than three watched sites. We noted {tier} ({size}, {checks}). Pricing is not set yet — if you want, we can open a complimentary 30-day pilot with a higher site cap and daily checks in exchange for a short feedback call.',
			account: 'Your account',
			button: 'Open your account',
			charge: 'No charge. Reply to this email if you want the pilot.',
		},
		active: {
			subject: 'Your URL Review watch pilot is on',
			lead: 'You can watch up to {cap} sites {until}. {prefer} This pilot is complimentary — no payment — while we learn what a paid plan should include.',
			prefer: 'Prefer {checks}.',
			untilDate: 'until {date}',
			untilEnd: 'until the end of your pilot',
		},
		reminder: {
			subjectOne: 'Your URL Review watch pilot ends tomorrow',
			subjectMany: 'Your URL Review watch pilot ends in {n} days',
			lead: 'Your complimentary watch pilot ends {when}. After that you go back to the free limit of {freeCap} watched sites; nothing is charged and nothing is deleted. Reply to this email if you want to talk about what comes next or share feedback.',
			onDate: 'on {date}',
			soon: 'soon',
		},
	},
	es: {
		whyWaitlist: 'Lista de espera de vigilancia de QA-lab URL Review',
		whyPilot: 'Piloto de vigilancia de QA-lab URL Review',
		checks: { daily: 'revisiones diarias', weekly: 'revisiones semanales' },
		sites: '{n} sitios',
		customSites: 'un número de sitios personalizado',
		manage: 'Gestionar vigilancias',
		offer: {
			subject: 'Estás en la lista de espera de vigilancia de URL Review',
			lead: 'Gracias por decirnos que quieres vigilar más de tres sitios. Anotamos {tier} ({size}, {checks}). El precio aún no está definido: si quieres, podemos abrir un piloto gratuito de 30 días con un límite de sitios mayor y revisiones diarias a cambio de una breve llamada de comentarios.',
			account: 'Tu cuenta',
			button: 'Abrir tu cuenta',
			charge: 'Sin costo. Responde a este correo si quieres el piloto.',
		},
		active: {
			subject: 'Tu piloto de vigilancia de URL Review está activo',
			lead: 'Puedes vigilar hasta {cap} sitios {until}. {prefer} Este piloto es gratuito, sin pago, mientras aprendemos qué debería incluir un plan de pago.',
			prefer: 'Te sugerimos {checks}.',
			untilDate: 'hasta el {date}',
			untilEnd: 'hasta el final de tu piloto',
		},
		reminder: {
			subjectOne: 'Tu piloto de vigilancia de URL Review termina mañana',
			subjectMany: 'Tu piloto de vigilancia de URL Review termina en {n} días',
			lead: 'Tu piloto de vigilancia gratuito termina {when}. Después vuelves al límite gratuito de {freeCap} sitios vigilados; no se cobra nada y no se borra nada. Responde a este correo si quieres hablar de lo que sigue o compartir tus comentarios.',
			onDate: 'el {date}',
			soon: 'pronto',
		},
	},
	pt: {
		whyWaitlist: 'Lista de espera de vigilância do QA-lab URL Review',
		whyPilot: 'Piloto de vigilância do QA-lab URL Review',
		checks: { daily: 'verificações diárias', weekly: 'verificações semanais' },
		sites: '{n} sites',
		customSites: 'um número de sites personalizado',
		manage: 'Gerenciar vigilâncias',
		offer: {
			subject: 'Você está na lista de espera de vigilância do URL Review',
			lead: 'Obrigado por nos dizer que quer vigiar mais de três sites. Anotamos {tier} ({size}, {checks}). O preço ainda não foi definido — se quiser, podemos abrir um piloto gratuito de 30 dias com um limite de sites maior e verificações diárias em troca de uma breve conversa de feedback.',
			account: 'Sua conta',
			button: 'Abrir sua conta',
			charge: 'Sem custo. Responda a este e-mail se quiser o piloto.',
		},
		active: {
			subject: 'Seu piloto de vigilância do URL Review está ativo',
			lead: 'Você pode vigiar até {cap} sites {until}. {prefer} Este piloto é gratuito, sem pagamento, enquanto aprendemos o que um plano pago deve incluir.',
			prefer: 'Sugerimos {checks}.',
			untilDate: 'até {date}',
			untilEnd: 'até o fim do seu piloto',
		},
		reminder: {
			subjectOne: 'Seu piloto de vigilância do URL Review termina amanhã',
			subjectMany: 'Seu piloto de vigilância do URL Review termina em {n} dias',
			lead: 'Seu piloto de vigilância gratuito termina {when}. Depois disso você volta ao limite gratuito de {freeCap} sites vigiados; nada é cobrado e nada é apagado. Responda a este e-mail se quiser conversar sobre os próximos passos ou compartilhar feedback.',
			onDate: 'em {date}',
			soon: 'em breve',
		},
	},
	de: {
		whyWaitlist: 'Überwachungs-Warteliste von QA-lab URL Review',
		whyPilot: 'Überwachungspilot von QA-lab URL Review',
		checks: { daily: 'tägliche Prüfungen', weekly: 'wöchentliche Prüfungen' },
		sites: '{n} Websites',
		customSites: 'eine individuelle Anzahl an Websites',
		manage: 'Überwachungen verwalten',
		offer: {
			subject: 'Sie stehen auf der Warteliste für die URL-Review-Überwachung',
			lead: 'Danke, dass Sie uns mitgeteilt haben, dass Sie mehr als drei Websites überwachen möchten. Wir haben {tier} ({size}, {checks}) vermerkt. Der Preis steht noch nicht fest – wenn Sie möchten, können wir einen kostenlosen 30-Tage-Pilot mit höherem Website-Limit und täglichen Prüfungen eröffnen, im Austausch gegen ein kurzes Feedbackgespräch.',
			account: 'Ihr Konto',
			button: 'Ihr Konto öffnen',
			charge: 'Kostenlos. Antworten Sie auf diese Mail, wenn Sie den Pilot möchten.',
		},
		active: {
			subject: 'Ihr URL-Review-Überwachungspilot ist aktiv',
			lead: 'Sie können bis zu {cap} Websites {until} überwachen. {prefer} Dieser Pilot ist kostenlos, ohne Zahlung, während wir lernen, was ein bezahlter Tarif enthalten sollte.',
			prefer: 'Wir empfehlen {checks}.',
			untilDate: 'bis zum {date}',
			untilEnd: 'bis zum Ende Ihres Piloten',
		},
		reminder: {
			subjectOne: 'Ihr URL-Review-Überwachungspilot endet morgen',
			subjectMany: 'Ihr URL-Review-Überwachungspilot endet in {n} Tagen',
			lead: 'Ihr kostenloser Überwachungspilot endet {when}. Danach gilt wieder das kostenlose Limit von {freeCap} überwachten Websites; es wird nichts berechnet und nichts gelöscht. Antworten Sie auf diese Mail, wenn Sie über die nächsten Schritte sprechen oder Feedback geben möchten.',
			onDate: 'am {date}',
			soon: 'in Kürze',
		},
	},
	fr: {
		whyWaitlist: 'Liste d’attente de surveillance de QA-lab URL Review',
		whyPilot: 'Pilote de surveillance de QA-lab URL Review',
		checks: { daily: 'vérifications quotidiennes', weekly: 'vérifications hebdomadaires' },
		sites: '{n} sites',
		customSites: 'un nombre de sites personnalisé',
		manage: 'Gérer les surveillances',
		offer: {
			subject: 'Vous êtes sur la liste d’attente de surveillance d’URL Review',
			lead: 'Merci de nous avoir dit que vous souhaitez surveiller plus de trois sites. Nous avons noté {tier} ({size}, {checks}). Le tarif n’est pas encore fixé — si vous le souhaitez, nous pouvons ouvrir un pilote gratuit de 30 jours avec une limite de sites plus élevée et des vérifications quotidiennes, en échange d’un court appel de retour d’expérience.',
			account: 'Votre compte',
			button: 'Ouvrir votre compte',
			charge: 'Sans frais. Répondez à ce mail si vous voulez le pilote.',
		},
		active: {
			subject: 'Votre pilote de surveillance URL Review est activé',
			lead: 'Vous pouvez surveiller jusqu’à {cap} sites {until}. {prefer} Ce pilote est gratuit, sans paiement, pendant que nous apprenons ce qu’une offre payante devrait inclure.',
			prefer: 'Fréquence conseillée : {checks}.',
			untilDate: 'jusqu’au {date}',
			untilEnd: 'jusqu’à la fin de votre pilote',
		},
		reminder: {
			subjectOne: 'Votre pilote de surveillance URL Review se termine demain',
			subjectMany: 'Votre pilote de surveillance URL Review se termine dans {n} jours',
			lead: 'Votre pilote de surveillance gratuit se termine {when}. Ensuite, vous revenez à la limite gratuite de {freeCap} sites surveillés ; rien n’est facturé et rien n’est supprimé. Répondez à ce mail si vous voulez parler de la suite ou partager vos retours.',
			onDate: 'le {date}',
			soon: 'bientôt',
		},
	},
	it: {
		whyWaitlist: 'Lista d’attesa del monitoraggio di QA-lab URL Review',
		whyPilot: 'Pilota di monitoraggio di QA-lab URL Review',
		checks: { daily: 'controlli giornalieri', weekly: 'controlli settimanali' },
		sites: '{n} siti',
		customSites: 'un numero di siti personalizzato',
		manage: 'Gestisci i monitoraggi',
		offer: {
			subject: 'Sei nella lista d’attesa del monitoraggio di URL Review',
			lead: 'Grazie per averci detto che vuoi monitorare più di tre siti. Abbiamo annotato {tier} ({size}, {checks}). Il prezzo non è ancora definito: se vuoi, possiamo aprire un pilota gratuito di 30 giorni con un limite di siti più alto e controlli giornalieri in cambio di una breve chiamata di feedback.',
			account: 'Il tuo account',
			button: 'Apri il tuo account',
			charge: 'Nessun costo. Rispondi a questa email se vuoi il pilota.',
		},
		active: {
			subject: 'Il tuo pilota di monitoraggio di URL Review è attivo',
			lead: 'Puoi monitorare fino a {cap} siti {until}. {prefer} Questo pilota è gratuito, senza pagamento, mentre capiamo cosa dovrebbe includere un piano a pagamento.',
			prefer: 'Ti suggeriamo {checks}.',
			untilDate: 'fino al {date}',
			untilEnd: 'fino alla fine del tuo pilota',
		},
		reminder: {
			subjectOne: 'Il tuo pilota di monitoraggio di URL Review termina domani',
			subjectMany: 'Il tuo pilota di monitoraggio di URL Review termina tra {n} giorni',
			lead: 'Il tuo pilota di monitoraggio gratuito termina {when}. Dopo tornerai al limite gratuito di {freeCap} siti monitorati; non viene addebitato nulla e non viene eliminato nulla. Rispondi a questa email se vuoi parlare di cosa viene dopo o condividere un feedback.',
			onDate: 'il {date}',
			soon: 'presto',
		},
	},
};

// One pilot mail: band + lead + button (+ optional muted line) + the shared customer-mail footer with the stop link.
function watchPilotBuild(code, parts) {
	const t = mailBook(WATCH_PILOT, code, 'watch-pilot');
	const why = parts.offer ? t.whyWaitlist : t.whyPilot;
	const account = pageUrl(code, { account: 'watch', utm_campaign: parts.campaign });
	const text = [
		parts.subject,
		'',
		parts.lead,
		'',
		parts.link + ': ' + account,
		'',
		parts.note ? parts.note + '\n' : '',
		footerText(COPY[code], why, { stopUrl: parts.stopUrl }),
	]
		.join('\n')
		.replace(/\n{3,}/g, '\n\n');
	const inner =
		fusion.band('QA-lab URL Review', esc(parts.subject)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(parts.lead) +
		'</p>' +
		button(account, parts.button, true) +
		(parts.note
			? '<p style="margin:12px 0 0;font-size:13px;line-height:19px;color:' +
				TEXT.muted +
				';">' +
				esc(parts.note) +
				'</p>'
			: '') +
		'</td></tr>';
	return {
		lang: code,
		subject: parts.subject,
		text,
		html: shell(code, parts.lead, inner, footerHtml(COPY[code], why, { stopUrl: parts.stopUrl })),
	};
}

/** Waitlist confirmation + optional 30-day pilot / feedback-call offer (#4802); `options.lang` picks the language (#4824). */
function watchPilotOfferMail(options) {
	const o = options || {};
	const code = langOf(o.lang);
	const t = mailBook(WATCH_PILOT, code, 'watch-pilot');
	const cadence = o.cadencePref === 'daily' ? 'daily' : 'weekly';
	const size = o.requestedCap > 0 ? fill(t.sites, { n: o.requestedCap }) : t.customSites;
	return watchPilotBuild(code, {
		offer: true,
		campaign: 'watch-pilot-offer',
		subject: t.offer.subject,
		lead: fill(t.offer.lead, { tier: String(o.requestedTier || 'starter'), size, checks: t.checks[cadence] }),
		link: t.offer.account,
		button: t.offer.button,
		note: t.offer.charge,
		stopUrl: o.stopUrl,
	});
}

/** Desk-activated pilot confirmation (#4802, #4824). */
function watchPilotActiveMail(options) {
	const o = options || {};
	const code = langOf(o.lang);
	const t = mailBook(WATCH_PILOT, code, 'watch-pilot');
	const cadence = o.cadenceAllow === 'weekly' ? 'weekly' : 'daily';
	const date = String(o.expiresAt || '').slice(0, 10);
	return watchPilotBuild(code, {
		campaign: 'watch-pilot-active',
		subject: t.active.subject,
		lead: fill(t.active.lead, {
			cap: String(o.cap || 10),
			until: date ? fill(t.active.untilDate, { date }) : t.active.untilEnd,
			prefer: fill(t.active.prefer, { checks: t.checks[cadence] }),
		}),
		link: t.manage,
		button: t.manage,
		stopUrl: o.stopUrl,
	});
}

/** Pilot expiry reminder, sent at T-7 (and optionally T-1) days (#4813, #4824). */
function watchPilotReminderMail(options) {
	const o = options || {};
	const code = langOf(o.lang);
	const t = mailBook(WATCH_PILOT, code, 'watch-pilot');
	const left = Math.max(1, Number(o.daysLeft) || 7);
	const date = String(o.expiresAt || '').slice(0, 10);
	return watchPilotBuild(code, {
		campaign: 'watch-pilot-reminder',
		subject: left <= 1 ? t.reminder.subjectOne : fill(t.reminder.subjectMany, { n: left }),
		lead: fill(t.reminder.lead, {
			when: date ? fill(t.reminder.onDate, { date }) : t.reminder.soon,
			freeCap: String(o.freeCap || 3),
		}),
		link: t.manage,
		button: t.manage,
		stopUrl: o.stopUrl,
	});
}

function watchAlertMail(record, options) {
	const o = options || {};
	const code = langOf(record && record.lang);
	const t = mailBook(WATCH_ALERT, code, 'watch-alert');
	const host = (record && record.report && record.report.host) || o.host || '';
	const cmp = o.cmp || {};
	const subjectVars = { host, before: cmp.before, now: cmp.now };
	const lines = (o.reasons || []).map((reason) => {
		if (reason.code === 'drop') return fill(t.drop, { before: reason.before, now: reason.now });
		if (reason.code === 'area') return fill(t.area, { area: reason.area, before: reason.before, now: reason.now });
		if (reason.code === 'key')
			return fill(t.key, { label: t.groups[reason.group] || reason.group, title: reason.title });
		if (reason.code === 'payment') return t.payment;
		return fill(t.fresh, { n: reason.count, titles: (reason.titles || []).slice(0, 3).join('; ') });
	});
	const link = pageUrl(code, { report: record && record.id, utm_campaign: 'watch-alert' });
	const why = fill(COPY[code].why, { host });
	const delta = o.delta || null;
	const list = lines
		.map(
			(line) =>
				'<p style="margin:0 0 10px;font-size:15px;line-height:23px;color:' + TEXT.body + ';">' + esc(line) + '</p>'
		)
		.join('');
	const inner =
		fusion.band('QA-lab URL Review', esc(t.title)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(fill(t.lead, { host })) +
		'</p>' +
		list +
		(delta && delta.mailHtml ? '<div style="margin:6px 0 18px;">' + delta.mailHtml + '</div>' : '') +
		button(link, t.button, true) +
		'<p style="margin:6px 0 0;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(t.once) +
		'</p>' +
		'</td></tr>';
	return {
		lang: code,
		subject: fill(t.subject, subjectVars),
		text: [
			t.title,
			'',
			fill(t.lead, { host }),
			'',
			lines.join('\n'),
			delta && delta.text ? '\n' + delta.text : '',
			'',
			t.button + ': ' + link,
			'',
			t.once,
			'',
			footerText(COPY[code], why, { stopUrl: o.stopUrl }),
		].join('\n'),
		html: shell(code, fill(t.lead, { host }), inner, footerHtml(COPY[code], why, { stopUrl: o.stopUrl })),
	};
}

const RECEIPT = {
	en: {
		subject: 'Your QA-lab URL Review receipt: {item}, US${amount}',
		title: 'Payment received',
		lead: 'PayPal confirmed your payment on {date}. This is your receipt.',
		item: 'Item',
		site: 'Site',
		amount: 'Amount paid',
		list: 'List price',
		coupon: 'Coupon',
		date: 'Date',
		number: 'Receipt number',
		order: 'PayPal order',
		capture: 'PayPal transaction',
		seller: 'Seller',
		test: 'Test payment in the PayPal sandbox. No money moved.',
		notInvoice: 'This is a payment receipt, not a tax invoice (factura electrónica). Write to {mail} if you need one.',
		button: 'Open QA-lab URL Review',
		why: 'You get this receipt because you paid on QA-lab URL Review.',
		items: {
			report: 'Full report',
			'new-run': 'Review run',
			pass: 'Monthly pass',
			fixlist: 'Fix list',
			deep: 'Deep attack-source check',
			fix: 'Fix package',
			cases: 'Test case export',
			alerts: 'Change alerts',
			credentials: 'Signed-in run',
		},
	},
	es: {
		subject: 'Tu recibo de QA-lab URL Review: {item}, US${amount}',
		title: 'Pago recibido',
		lead: 'PayPal confirmó tu pago el {date}. Este es tu recibo.',
		item: 'Concepto',
		site: 'Sitio',
		amount: 'Importe pagado',
		list: 'Precio de lista',
		coupon: 'Cupón',
		date: 'Fecha',
		number: 'Número de recibo',
		order: 'Orden de PayPal',
		capture: 'Transacción de PayPal',
		seller: 'Vendedor',
		test: 'Pago de prueba en el sandbox de PayPal. No se movió dinero.',
		notInvoice: 'Este es un recibo de pago, no una factura electrónica. Escribe a {mail} si necesitas una.',
		button: 'Abrir QA-lab URL Review',
		why: 'Recibes este recibo porque pagaste en QA-lab URL Review.',
		items: {
			report: 'Informe completo',
			'new-run': 'Revisión',
			pass: 'Pase mensual',
			fixlist: 'Lista de arreglos',
			deep: 'Revisión profunda de fuentes de ataque',
			fix: 'Paquete de arreglo',
			cases: 'Exportación de casos de prueba',
			alerts: 'Alertas de cambios',
			credentials: 'Revisión con sesión iniciada',
		},
	},
	pt: {
		subject: 'Seu recibo do QA-lab URL Review: {item}, US${amount}',
		title: 'Pagamento recebido',
		lead: 'O PayPal confirmou seu pagamento em {date}. Este é o seu recibo.',
		item: 'Item',
		site: 'Site',
		amount: 'Valor pago',
		list: 'Preço de tabela',
		coupon: 'Cupom',
		date: 'Data',
		number: 'Número do recibo',
		order: 'Pedido do PayPal',
		capture: 'Transação do PayPal',
		seller: 'Vendedor',
		test: 'Pagamento de teste no sandbox do PayPal. Nenhum dinheiro foi movimentado.',
		notInvoice:
			'Este é um recibo de pagamento, não uma nota fiscal (factura electrónica). Escreva para {mail} se precisar de uma.',
		button: 'Abrir o QA-lab URL Review',
		why: 'Você recebe este recibo porque pagou no QA-lab URL Review.',
		items: {
			report: 'Relatório completo',
			'new-run': 'Revisão',
			pass: 'Passe mensal',
			fixlist: 'Lista de correções',
			deep: 'Verificação profunda de fontes de ataque',
			fix: 'Pacote de correção',
			cases: 'Exportação de casos de teste',
			alerts: 'Alertas de mudanças',
			credentials: 'Revisão com login',
		},
	},
	de: {
		subject: 'Ihre Quittung von QA-lab URL Review: {item}, US${amount}',
		title: 'Zahlung erhalten',
		lead: 'PayPal hat Ihre Zahlung am {date} bestätigt. Dies ist Ihre Quittung.',
		item: 'Leistung',
		site: 'Website',
		amount: 'Bezahlter Betrag',
		list: 'Listenpreis',
		coupon: 'Gutschein',
		date: 'Datum',
		number: 'Quittungsnummer',
		order: 'PayPal-Bestellung',
		capture: 'PayPal-Transaktion',
		seller: 'Verkäufer',
		test: 'Testzahlung in der PayPal-Sandbox. Es wurde kein Geld bewegt.',
		notInvoice:
			'Dies ist eine Zahlungsquittung, keine Steuerrechnung (factura electrónica). Schreiben Sie an {mail}, wenn Sie eine benötigen.',
		button: 'QA-lab URL Review öffnen',
		why: 'Sie erhalten diese Quittung, weil Sie bei QA-lab URL Review bezahlt haben.',
		items: {
			report: 'Vollständiger Bericht',
			'new-run': 'Prüfung',
			pass: 'Monatspass',
			fixlist: 'Korrekturliste',
			deep: 'Tiefenprüfung der Angriffsquellen',
			fix: 'Fix-Paket',
			cases: 'Export der Testfälle',
			alerts: 'Änderungsalarme',
			credentials: 'Prüfung mit Anmeldung',
		},
	},
	fr: {
		subject: 'Votre reçu QA-lab URL Review : {item}, US${amount}',
		title: 'Paiement reçu',
		lead: 'PayPal a confirmé votre paiement le {date}. Voici votre reçu.',
		item: 'Article',
		site: 'Site',
		amount: 'Montant payé',
		list: 'Prix catalogue',
		coupon: 'Coupon',
		date: 'Date',
		number: 'Numéro de reçu',
		order: 'Commande PayPal',
		capture: 'Transaction PayPal',
		seller: 'Vendeur',
		test: "Paiement de test dans la sandbox PayPal. Aucun argent n'a circulé.",
		notInvoice:
			'Ceci est un reçu de paiement, pas une facture fiscale (factura electrónica). Écrivez à {mail} si vous en avez besoin.',
		button: 'Ouvrir QA-lab URL Review',
		why: 'Vous recevez ce reçu parce que vous avez payé sur QA-lab URL Review.',
		items: {
			report: 'Rapport complet',
			'new-run': 'Revue',
			pass: 'Pass mensuel',
			fixlist: 'Liste de corrections',
			deep: 'Contrôle approfondi des sources d’attaque',
			fix: 'Forfait de correction',
			cases: 'Export des cas de test',
			alerts: 'Alertes de changement',
			credentials: 'Revue connectée',
		},
	},
	it: {
		subject: 'La tua ricevuta di QA-lab URL Review: {item}, US${amount}',
		title: 'Pagamento ricevuto',
		lead: 'PayPal ha confermato il tuo pagamento il {date}. Questa è la tua ricevuta.',
		item: 'Voce',
		site: 'Sito',
		amount: 'Importo pagato',
		list: 'Prezzo di listino',
		coupon: 'Coupon',
		date: 'Data',
		number: 'Numero di ricevuta',
		order: 'Ordine PayPal',
		capture: 'Transazione PayPal',
		seller: 'Venditore',
		test: 'Pagamento di prova nella sandbox di PayPal. Nessun denaro è stato spostato.',
		notInvoice:
			'Questa è una ricevuta di pagamento, non una fattura fiscale (factura electrónica). Scrivi a {mail} se ne hai bisogno.',
		button: 'Apri QA-lab URL Review',
		why: 'Ricevi questa ricevuta perché hai pagato su QA-lab URL Review.',
		items: {
			report: 'Report completo',
			'new-run': 'Revisione',
			pass: 'Pass mensile',
			fixlist: 'Lista delle correzioni',
			deep: 'Controllo approfondito delle fonti di attacco',
			fix: 'Pacchetto di correzione',
			cases: 'Esportazione dei casi di test',
			alerts: 'Avvisi di modifica',
			credentials: 'Revisione con accesso',
		},
	},
};

const SELLER = 'Carlos A. Muñoz, ' + POSTAL + ', ' + DEEPER;

function usd(value) {
	return (Math.round((Number(value) || 0) * 100) / 100).toFixed(2);
}

// The receipt for one confirmed payment; `p` is the checkout as closed, with the PayPal ids.
function receiptMail(p) {
	const code = langOf(p && p.lang);
	const t = RECEIPT[code];
	const item = t.items[p.purpose] || t.items['new-run'];
	const date = dateOf(p.paidAt);
	const discounted = Number(p.listUsd) > Number(p.priceUsd);
	const rows = [
		[t.item, item],
		p.host ? [t.site, p.host] : null,
		discounted ? [t.list, 'US$' + usd(p.listUsd)] : null,
		discounted && p.coupon ? [t.coupon, String(p.coupon) + (p.percent ? ' (' + p.percent + '%)' : '')] : null,
		[t.amount, 'US$' + usd(p.priceUsd)],
		[t.date, date],
		[t.number, p.reference],
		p.orderId ? [t.order, p.orderId] : null,
		p.captureId ? [t.capture, p.captureId] : null,
		[t.seller, SELLER],
	].filter((row) => row && row[1]);
	const vars = { item, amount: usd(p.priceUsd), date, mail: DEEPER };
	const link = pageUrl(code, { utm_campaign: 'receipt' });
	const why = t.why;
	const table =
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-collapse:collapse;">' +
		rows
			.map(
				(row) =>
					'<tr><td style="padding:8px 12px 8px 0;border-bottom:1px solid ' +
					fusion.LINE +
					';font-size:14px;line-height:20px;color:' +
					TEXT.muted +
					';vertical-align:top;">' +
					esc(row[0]) +
					'</td><td style="padding:8px 0;border-bottom:1px solid ' +
					fusion.LINE +
					';font-size:14px;line-height:20px;color:' +
					TEXT.strong +
					';font-weight:bold;">' +
					esc(row[1]) +
					'</td></tr>'
			)
			.join('') +
		'</table>';
	const inner =
		fusion.band('QA-lab URL Review', esc(t.title)) +
		bodyCell('22px 28px 22px', true, 'font-family:Arial,Helvetica,sans-serif;') +
		'<p style="margin:0 0 16px;font-size:16px;line-height:25px;color:' +
		TEXT.body +
		';">' +
		esc(fill(t.lead, vars)) +
		'</p>' +
		(p.test
			? '<p style="margin:0 0 16px;font-size:14px;line-height:21px;color:' +
				TEXT.risk +
				';font-weight:bold;">' +
				esc(t.test) +
				'</p>'
			: '') +
		table +
		'<p style="margin:0 0 20px;font-size:13px;line-height:19px;color:' +
		TEXT.muted +
		';">' +
		esc(fill(t.notInvoice, vars)) +
		'</p>' +
		button(link, t.button, true) +
		button(bookLink(code, p.host, p.reportId, 'receipt'), COPY[code].book, false) +
		'</td></tr>';
	return {
		lang: code,
		subject: fill(t.subject, vars),
		text: [
			t.title,
			'',
			fill(t.lead, vars),
			p.test ? '\n' + t.test : '',
			'',
			rows.map((row) => row[0] + ': ' + row[1]).join('\n'),
			'',
			fill(t.notInvoice, vars),
			'',
			t.button + ': ' + link,
			COPY[code].book + ': ' + bookLink(code, p.host, p.reportId, 'receipt'),
			'',
			footerText(COPY[code], why),
		].join('\n'),
		html: shell(code, fill(t.lead, vars), inner, footerHtml(COPY[code], why)),
	};
}

function stopPage(lang, state, email) {
	const code = langOf(lang);
	const t = COPY[code].page;
	const body =
		state === 'ask'
			? '<h1>' + esc(t[0]) + '</h1><form method="post"><button type="submit">' + esc(t[1]) + '</button></form>'
			: '<h1>' +
				esc(state === 'done' ? fill(t[2], { email }) : t[3]) +
				'</h1><p><a href="' +
				SITE +
				'/' +
				PAGE_FOR[code] +
				'">QA-lab URL Review</a></p>';
	return (
		'<!DOCTYPE html><html lang="' +
		code +
		'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>QA-lab URL Review</title>' +
		'<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:' +
		fusion.PAGE_BG +
		';font-family:Arial,Helvetica,sans-serif;color:' +
		TEXT.strong +
		'}main{background:#fff;border-radius:16px;border-top:4px solid ' +
		FUSION.teal +
		';padding:32px;max-width:440px;margin:16px;text-align:center}h1{font-size:22px;line-height:1.3;font-weight:normal}button{background:' +
		FUSION.teal +
		';color:' +
		FUSION.night +
		';border:0;border-radius:999px;padding:13px 22px;font-size:15px;font-weight:bold;cursor:pointer}a{color:' +
		TEXT.link +
		'}</style></head>' +
		'<body><main>' +
		body +
		'</main></body></html>'
	);
}

module.exports = {
	SITE,
	POSTAL,
	LANGS,
	AREAS,
	COPY,
	langOf,
	mailBook,
	esc,
	fill,
	button,
	shell,
	bodyCell,
	bookLink,
	footerHtml,
	footerText,
	brandHtml,
	brandText,
	scoreColor,
	scoreFill,
	frost,
	reportFacts,
	reportMail,
	reportPdf,
	noteMail,
	promiseClosedMail,
	promiseGivenUpMail,
	PROMISE,
	signInMail,
	sharedOpenMail,
	watchAlertMail,
	watchPilotOfferMail,
	watchPilotActiveMail,
	watchPilotReminderMail,
	receiptMail,
	stopPage,
	pageUrl,
};
