'use strict';

/* Control mapping for the paid evidence pack (#3850): which URL Review checks give an insurer or
 * auditor a dated pointer for NIS2 Art. 21(2), GDPR Art. 32, PCI DSS 4.0.1 and common cyber-insurance
 * questions. Control ids are references only; every description here is our own wording. Nothing in
 * this file may claim compliance or certification, and MFA is never reported as evidenced. */

const customerMail = require('./url-review-customer-mail');

const MAP_VERSION = '2026-12-07';
const SCHEMA = 'qa-lab.control-map.v1';
const LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
const STATUSES = ['evidenced', 'gap', 'not_checked'];

// A finding key matches a family entry when it equals it or extends it with "-..." (sec-exposed-git).
// `feeds` must be names from `sourcesRead` in url-review-targeted.js; a read feed with no hit counts as checked.
const FAMILIES = {
	transport: { keys: ['sec-http', 'sec-hsts', 'sec-tls', 'sec-mixed'], feeds: [] },
	headers: {
		keys: [
			'sec-frame',
			'sec-nosniff',
			'sec-referrer',
			'sec-permissions',
			'sec-coop',
			'sec-isolation',
			'sec-headers-uneven',
		],
		feeds: [],
	},
	scripts: { keys: ['sec-csp', 'sec-sri', 'sec-linked-script', 'sec-payment-scripts'], feeds: [] },
	cookies: { keys: ['sec-cookies'], feeds: [] },
	consent: { keys: ['an-consent', 'an-privacy'], feeds: [] },
	mail: { keys: ['sec-spf', 'sec-dkim', 'sec-dmarc', 'sec-mta-sts', 'sec-tlsrpt'], feeds: [] },
	exposure: { keys: ['sec-exposed', 'sec-leak', 'sec-version'], feeds: [] },
	components: { keys: ['sec-libraries', 'sec-wordpress', 'sec-osv', 'sec-linked-risk'], feeds: ['OSV.dev'] },
	kev: { keys: ['sec-kev'], feeds: ['CISA KEV'] },
	reputation: {
		keys: [
			'sec-blocklist',
			'sec-threatlists',
			'sec-safebrowsing',
			'sec-drop',
			'sec-feodo',
			'sec-backdoored',
			'sec-seo-spam',
			'sec-spam-links',
			'sec-cloaking',
		],
		feeds: ['Network DROP', 'Feodo Tracker'],
	},
	targeted: {
		keys: ['sec-targeted', 'sec-breach-news', 'sec-cert-anomaly', 'sec-lookalike'],
		feeds: ['GDELT Project', 'CertSpotter CT'],
	},
	disclosure: { keys: ['sec-securitytxt'], feeds: [] },
	// Not visible from outside the site. Always "not checked".
	offsite: { keys: [], feeds: [], checkable: false },
	mfa: { keys: [], feeds: [], checkable: false },
};

const NIS2 = 'NIS2';
const GDPR = 'GDPR';
const PCI = 'PCI DSS 4.0.1';
const INS = 'Cyber insurance';

// Evidence PDF views (#4796): one framework's rows from the same map. No variant means every control.
const VARIANTS = { nis2: [NIS2], insurance: [INS], pci: [PCI], gdpr: [GDPR] };

const CONTROLS = [
	{ id: 'nis2-21-2-a', framework: NIS2, ref: 'Art. 21(2)(a)', families: ['offsite'] },
	{ id: 'nis2-21-2-b', framework: NIS2, ref: 'Art. 21(2)(b)', families: ['disclosure', 'targeted'] },
	{ id: 'nis2-21-2-c', framework: NIS2, ref: 'Art. 21(2)(c)', families: ['offsite'] },
	{ id: 'nis2-21-2-d', framework: NIS2, ref: 'Art. 21(2)(d)', families: ['components', 'kev', 'scripts'] },
	{
		id: 'nis2-21-2-e',
		framework: NIS2,
		ref: 'Art. 21(2)(e)',
		families: ['components', 'kev', 'exposure', 'headers', 'disclosure'],
	},
	{ id: 'nis2-21-2-f', framework: NIS2, ref: 'Art. 21(2)(f)', families: ['offsite'] },
	{ id: 'nis2-21-2-g', framework: NIS2, ref: 'Art. 21(2)(g)', families: ['offsite'] },
	{ id: 'nis2-21-2-h', framework: NIS2, ref: 'Art. 21(2)(h)', families: ['transport'] },
	{ id: 'nis2-21-2-i', framework: NIS2, ref: 'Art. 21(2)(i)', families: ['offsite'] },
	{ id: 'nis2-21-2-j', framework: NIS2, ref: 'Art. 21(2)(j)', families: ['mfa'] },
	{ id: 'gdpr-32-1-a', framework: GDPR, ref: 'Art. 32(1)(a)', families: ['transport'] },
	{
		id: 'gdpr-32-1-b',
		framework: GDPR,
		ref: 'Art. 32(1)(b)',
		families: ['headers', 'exposure', 'components', 'cookies'],
	},
	{ id: 'gdpr-32-1-c', framework: GDPR, ref: 'Art. 32(1)(c)', families: ['offsite'] },
	{ id: 'gdpr-32-1-d', framework: GDPR, ref: 'Art. 32(1)(d)', families: ['offsite'], note: 'oneTest' },
	{ id: 'pci-4-2-1', framework: PCI, ref: 'Req. 4.2.1', families: ['transport'], note: 'pciScope' },
	{ id: 'pci-6-4-3', framework: PCI, ref: 'Req. 6.4.3', families: ['scripts'], note: 'pciScope' },
	{ id: 'pci-11-6-1', framework: PCI, ref: 'Req. 11.6.1', families: ['scripts'], note: 'pciBaseline' },
	{ id: 'ins-mfa', framework: INS, ref: 'MFA', families: ['mfa'] },
	{ id: 'ins-backups', framework: INS, ref: 'Backups', families: ['offsite'] },
	{ id: 'ins-edr', framework: INS, ref: 'EDR', families: ['offsite'] },
	{ id: 'ins-training', framework: INS, ref: 'Training', families: ['offsite'] },
	{ id: 'ins-patching', framework: INS, ref: 'Patching', families: ['components', 'kev'] },
	{ id: 'ins-encryption', framework: INS, ref: 'Encryption', families: ['transport'] },
	{ id: 'ins-email', framework: INS, ref: 'Email', families: ['mail'] },
	{ id: 'ins-exposure', framework: INS, ref: 'Exposure', families: ['exposure'] },
	{ id: 'ins-hardening', framework: INS, ref: 'Web hardening', families: ['headers', 'scripts'] },
	{ id: 'ins-reputation', framework: INS, ref: 'Reputation', families: ['reputation'] },
	{ id: 'ins-targeted', framework: INS, ref: 'Targeting', families: ['targeted'] },
	{ id: 'ins-privacy', framework: INS, ref: 'Privacy', families: ['cookies', 'consent'], note: 'consentLaw' },
];

// Our own short names, in the six URL Review languages: en, es, pt, de, fr, it.
const TOPIC = {
	'nis2-21-2-a': [
		'Risk analysis and security policies',
		'Análisis de riesgos y políticas de seguridad',
		'Análise de riscos e políticas de segurança',
		'Risikoanalyse und Sicherheitsrichtlinien',
		'Analyse des risques et politiques de sécurité',
		'Analisi dei rischi e politiche di sicurezza',
	],
	'nis2-21-2-b': [
		'Incident handling',
		'Gestión de incidentes',
		'Tratamento de incidentes',
		'Bewältigung von Sicherheitsvorfällen',
		'Gestion des incidents',
		'Gestione degli incidenti',
	],
	'nis2-21-2-c': [
		'Business continuity and backups',
		'Continuidad del negocio y copias de seguridad',
		'Continuidade do negócio e cópias de segurança',
		'Betriebskontinuität und Backups',
		'Continuité d’activité et sauvegardes',
		'Continuità operativa e backup',
	],
	'nis2-21-2-d': [
		'Supply chain security',
		'Seguridad de la cadena de suministro',
		'Segurança da cadeia de abastecimento',
		'Sicherheit der Lieferkette',
		'Sécurité de la chaîne d’approvisionnement',
		'Sicurezza della catena di fornitura',
	],
	'nis2-21-2-e': [
		'Secure maintenance and vulnerability handling',
		'Mantenimiento seguro y gestión de vulnerabilidades',
		'Manutenção segura e tratamento de vulnerabilidades',
		'Sichere Wartung und Umgang mit Schwachstellen',
		'Maintenance sécurisée et gestion des vulnérabilités',
		'Manutenzione sicura e gestione delle vulnerabilità',
	],
	'nis2-21-2-f': [
		'Assessing how well measures work',
		'Evaluar la eficacia de las medidas',
		'Avaliar a eficácia das medidas',
		'Wirksamkeit der Maßnahmen bewerten',
		'Évaluer l’efficacité des mesures',
		'Valutare l’efficacia delle misure',
	],
	'nis2-21-2-g': [
		'Cyber hygiene and training',
		'Higiene cibernética y formación',
		'Higiene cibernética e formação',
		'Cyberhygiene und Schulungen',
		'Cyberhygiène et formation',
		'Igiene informatica e formazione',
	],
	'nis2-21-2-h': [
		'Cryptography and encryption',
		'Criptografía y cifrado',
		'Criptografia e cifragem',
		'Kryptografie und Verschlüsselung',
		'Cryptographie et chiffrement',
		'Crittografia e cifratura',
	],
	'nis2-21-2-i': [
		'Staff security, access control and assets',
		'Seguridad del personal, control de acceso y activos',
		'Segurança do pessoal, controlo de acesso e ativos',
		'Personalsicherheit, Zugriffskontrolle und Assets',
		'Sécurité du personnel, contrôle d’accès et actifs',
		'Sicurezza del personale, controllo accessi e asset',
	],
	'nis2-21-2-j': [
		'Multi-factor authentication and secured communications',
		'Autenticación multifactor y comunicaciones seguras',
		'Autenticação multifator e comunicações seguras',
		'Mehr-Faktor-Authentifizierung und gesicherte Kommunikation',
		'Authentification multifacteur et communications sécurisées',
		'Autenticazione a più fattori e comunicazioni protette',
	],
	'gdpr-32-1-a': [
		'Encryption of personal data',
		'Cifrado de datos personales',
		'Cifragem de dados pessoais',
		'Verschlüsselung personenbezogener Daten',
		'Chiffrement des données personnelles',
		'Cifratura dei dati personali',
	],
	'gdpr-32-1-b': [
		'Ongoing confidentiality and integrity',
		'Confidencialidad e integridad continuas',
		'Confidencialidade e integridade contínuas',
		'Dauerhafte Vertraulichkeit und Integrität',
		'Confidentialité et intégrité permanentes',
		'Riservatezza e integrità costanti',
	],
	'gdpr-32-1-c': [
		'Restoring data after an incident',
		'Restaurar los datos tras un incidente',
		'Restaurar os dados após um incidente',
		'Wiederherstellung nach einem Vorfall',
		'Restauration des données après un incident',
		'Ripristino dei dati dopo un incidente',
	],
	'gdpr-32-1-d': [
		'Regular testing of security measures',
		'Pruebas periódicas de las medidas de seguridad',
		'Testes regulares das medidas de segurança',
		'Regelmäßige Überprüfung der Maßnahmen',
		'Tests réguliers des mesures de sécurité',
		'Verifica periodica delle misure di sicurezza',
	],
	'pci-4-2-1': [
		'Strong cryptography for card data in transit',
		'Criptografía robusta para datos de tarjeta en tránsito',
		'Criptografia forte para dados de cartão em trânsito',
		'Starke Kryptografie für Kartendaten bei der Übertragung',
		'Cryptographie robuste pour les données de carte en transit',
		'Crittografia robusta per i dati delle carte in transito',
	],
	'pci-6-4-3': [
		'Managing scripts on payment pages',
		'Gestión de scripts en páginas de pago',
		'Gestão de scripts nas páginas de pagamento',
		'Verwaltung von Skripten auf Zahlungsseiten',
		'Gestion des scripts des pages de paiement',
		'Gestione degli script nelle pagine di pagamento',
	],
	'pci-11-6-1': [
		'Detecting changes to payment pages',
		'Detección de cambios en páginas de pago',
		'Deteção de alterações nas páginas de pagamento',
		'Erkennung von Änderungen an Zahlungsseiten',
		'Détection des modifications des pages de paiement',
		'Rilevamento di modifiche alle pagine di pagamento',
	],
	'ins-mfa': [
		'MFA on email, remote access and admin accounts',
		'MFA en correo, acceso remoto y cuentas de administración',
		'MFA no e-mail, acesso remoto e contas de administração',
		'MFA für E-Mail, Fernzugriff und Admin-Konten',
		'MFA sur la messagerie, l’accès distant et les comptes admin',
		'MFA su email, accesso remoto e account amministrativi',
	],
	'ins-backups': [
		'Offline or tested backups',
		'Copias de seguridad offline o probadas',
		'Cópias de segurança offline ou testadas',
		'Offline- oder getestete Backups',
		'Sauvegardes hors ligne ou testées',
		'Backup offline o verificati',
	],
	'ins-edr': [
		'Endpoint protection (EDR)',
		'Protección de equipos (EDR)',
		'Proteção de endpoints (EDR)',
		'Endpoint-Schutz (EDR)',
		'Protection des postes (EDR)',
		'Protezione degli endpoint (EDR)',
	],
	'ins-training': [
		'Staff phishing training',
		'Formación del personal contra phishing',
		'Formação do pessoal contra phishing',
		'Phishing-Schulung für Mitarbeitende',
		'Formation du personnel au phishing',
		'Formazione del personale sul phishing',
	],
	'ins-patching': [
		'Patching of internet-facing software',
		'Parches del software expuesto a internet',
		'Atualização do software exposto à internet',
		'Patchen von aus dem Internet erreichbarer Software',
		'Mises à jour des logiciels exposés à internet',
		'Aggiornamento del software esposto su internet',
	],
	'ins-encryption': [
		'Encryption in transit',
		'Cifrado en tránsito',
		'Cifragem em trânsito',
		'Verschlüsselung bei der Übertragung',
		'Chiffrement en transit',
		'Cifratura in transito',
	],
	'ins-email': [
		'Email spoofing protection (SPF, DKIM, DMARC)',
		'Protección contra suplantación de correo (SPF, DKIM, DMARC)',
		'Proteção contra falsificação de e-mail (SPF, DKIM, DMARC)',
		'Schutz vor E-Mail-Spoofing (SPF, DKIM, DMARC)',
		'Protection contre l’usurpation d’e-mail (SPF, DKIM, DMARC)',
		'Protezione dallo spoofing email (SPF, DKIM, DMARC)',
	],
	'ins-exposure': [
		'Exposed files and leaked data',
		'Archivos expuestos y datos filtrados',
		'Ficheiros expostos e dados divulgados',
		'Offen liegende Dateien und geleakte Daten',
		'Fichiers exposés et données divulguées',
		'File esposti e dati trapelati',
	],
	'ins-hardening': [
		'Website hardening',
		'Endurecimiento del sitio web',
		'Endurecimento do site',
		'Härtung der Website',
		'Durcissement du site web',
		'Protezione del sito web',
	],
	'ins-reputation': [
		'Blocklists and signs of compromise',
		'Listas de bloqueo y señales de compromiso',
		'Listas de bloqueio e sinais de comprometimento',
		'Sperrlisten und Anzeichen einer Kompromittierung',
		'Listes de blocage et signes de compromission',
		'Blocklist e segni di compromissione',
	],
	'ins-targeted': [
		'Signs the site is being targeted',
		'Señales de que el sitio es objetivo de ataques',
		'Sinais de que o site é alvo de ataques',
		'Anzeichen, dass die Website angegriffen wird',
		'Signes que le site est ciblé',
		'Segnali che il sito è preso di mira',
	],
	'ins-privacy': [
		'Cookies and tracking consent',
		'Cookies y consentimiento de seguimiento',
		'Cookies e consentimento de rastreio',
		'Cookies und Tracking-Einwilligung',
		'Cookies et consentement au suivi',
		'Cookie e consenso al tracciamento',
	],
};

// What each family shows, and what it does not. Order: en, es, pt, de, fr, it.
const FAMILY_COPY = {
	transport: {
		shows: [
			'HTTPS answers, HTTP redirects to HTTPS, the HSTS header, the certificate chain and mixed content on the pages read.',
			'Respuestas HTTPS, redirección de HTTP a HTTPS, la cabecera HSTS, la cadena de certificados y el contenido mixto en las páginas leídas.',
			'Respostas HTTPS, redirecionamento de HTTP para HTTPS, o cabeçalho HSTS, a cadeia de certificados e o conteúdo misto nas páginas lidas.',
			'HTTPS-Antworten, Weiterleitung von HTTP auf HTTPS, den HSTS-Header, die Zertifikatskette und gemischte Inhalte auf den gelesenen Seiten.',
			'Réponses HTTPS, redirection de HTTP vers HTTPS, l’en-tête HSTS, la chaîne de certificats et le contenu mixte sur les pages lues.',
			'Risposte HTTPS, reindirizzamento da HTTP a HTTPS, l’intestazione HSTS, la catena dei certificati e i contenuti misti nelle pagine lette.',
		],
		not: [
			'Encryption inside your network, of stored data, of APIs or back offices we did not read, or of card data after it leaves the page.',
			'El cifrado dentro de su red, de los datos almacenados, de APIs o paneles que no leímos, ni de los datos de tarjeta tras salir de la página.',
			'A cifragem dentro da sua rede, dos dados armazenados, de APIs ou painéis que não lemos, nem dos dados de cartão depois de saírem da página.',
			'Verschlüsselung im internen Netz, gespeicherter Daten, nicht gelesener APIs oder Backoffices oder von Kartendaten nach Verlassen der Seite.',
			'Le chiffrement dans votre réseau, des données stockées, des API ou back-offices non lus, ni des données de carte après la page.',
			'La cifratura nella rete interna, dei dati archiviati, di API o back office non letti, né dei dati delle carte dopo la pagina.',
		],
	},
	headers: {
		shows: [
			'Browser security headers (framing, MIME sniffing, referrer, permissions, isolation) as served on the pages read.',
			'Cabeceras de seguridad del navegador (marcos, MIME, referrer, permisos, aislamiento) tal como se sirven en las páginas leídas.',
			'Cabeçalhos de segurança do navegador (frames, MIME, referrer, permissões, isolamento) tal como servidos nas páginas lidas.',
			'Browser-Sicherheitsheader (Framing, MIME-Sniffing, Referrer, Berechtigungen, Isolation) auf den gelesenen Seiten.',
			'Les en-têtes de sécurité du navigateur (cadres, MIME, referrer, permissions, isolation) servis sur les pages lues.',
			'Le intestazioni di sicurezza del browser (frame, MIME, referrer, permessi, isolamento) servite nelle pagine lette.',
		],
		not: [
			'Server, database or application code security, or pages behind a login.',
			'La seguridad del servidor, la base de datos o el código, ni las páginas tras un inicio de sesión.',
			'A segurança do servidor, da base de dados ou do código, nem as páginas atrás de login.',
			'Sicherheit von Server, Datenbank oder Anwendungscode sowie Seiten hinter einem Login.',
			'La sécurité du serveur, de la base de données ou du code, ni les pages derrière une connexion.',
			'La sicurezza di server, database o codice applicativo, né le pagine dietro login.',
		],
	},
	scripts: {
		shows: [
			'Whether a Content Security Policy is set and how strict it is, and whether third-party scripts carry integrity (SRI) hashes, on the pages read.',
			'Si hay una Content Security Policy y su rigor, y si los scripts de terceros llevan hashes de integridad (SRI), en las páginas leídas.',
			'Se existe uma Content Security Policy e o seu rigor, e se os scripts de terceiros têm hashes de integridade (SRI), nas páginas lidas.',
			'Ob eine Content Security Policy gesetzt ist und wie streng sie ist und ob Drittanbieter-Skripte Integritäts-Hashes (SRI) tragen, auf den gelesenen Seiten.',
			'La présence et la rigueur d’une Content Security Policy, et si les scripts tiers portent des empreintes d’intégrité (SRI), sur les pages lues.',
			'Se è impostata una Content Security Policy e quanto è rigorosa, e se gli script di terzi hanno hash di integrità (SRI), nelle pagine lette.',
		],
		not: [
			'Your script inventory, the business reason for each script, or ongoing monitoring between reviews.',
			'Su inventario de scripts, la justificación de cada uno ni la vigilancia continua entre revisiones.',
			'O seu inventário de scripts, a justificação de cada um nem a monitorização contínua entre revisões.',
			'Ihr Skript-Inventar, die Begründung je Skript oder eine laufende Überwachung zwischen den Prüfungen.',
			'Votre inventaire de scripts, la justification de chacun ni une surveillance continue entre les analyses.',
			'Il vostro inventario degli script, la motivazione di ciascuno né un monitoraggio continuo tra le revisioni.',
		],
	},
	cookies: {
		shows: [
			'Secure, HttpOnly and SameSite flags on cookies the pages set.',
			'Los atributos Secure, HttpOnly y SameSite de las cookies que fijan las páginas.',
			'Os atributos Secure, HttpOnly e SameSite dos cookies definidos pelas páginas.',
			'Die Attribute Secure, HttpOnly und SameSite der von den Seiten gesetzten Cookies.',
			'Les attributs Secure, HttpOnly et SameSite des cookies posés par les pages.',
			'Gli attributi Secure, HttpOnly e SameSite dei cookie impostati dalle pagine.',
		],
		not: [
			'How session data is stored or protected on the server.',
			'Cómo se guardan o protegen los datos de sesión en el servidor.',
			'Como os dados de sessão são guardados ou protegidos no servidor.',
			'Wie Sitzungsdaten auf dem Server gespeichert oder geschützt werden.',
			'La façon dont les données de session sont stockées ou protégées côté serveur.',
			'Come i dati di sessione sono conservati o protetti sul server.',
		],
	},
	consent: {
		shows: [
			'Whether trackers fired before a consent choice, and whether a consent banner was found, on the pages read.',
			'Si los rastreadores se activaron antes de elegir el consentimiento y si se encontró un banner, en las páginas leídas.',
			'Se os rastreadores dispararam antes da escolha de consentimento e se foi encontrado um banner, nas páginas lidas.',
			'Ob Tracker vor einer Einwilligung feuerten und ob ein Einwilligungsbanner gefunden wurde, auf den gelesenen Seiten.',
			'Si des traceurs se déclenchent avant le choix de consentement et si une bannière a été trouvée, sur les pages lues.',
			'Se i tracker partono prima della scelta di consenso e se è stato trovato un banner, nelle pagine lette.',
		],
		not: [
			'Whether your consent records, privacy notice or legal basis are adequate.',
			'Si sus registros de consentimiento, aviso de privacidad o base legal son adecuados.',
			'Se os seus registos de consentimento, aviso de privacidade ou base legal são adequados.',
			'Ob Einwilligungsnachweise, Datenschutzhinweis oder Rechtsgrundlage ausreichen.',
			'Si vos preuves de consentement, votre notice de confidentialité ou votre base légale sont adéquates.',
			'Se registri del consenso, informativa privacy o base giuridica sono adeguati.',
		],
	},
	mail: {
		shows: [
			'Published SPF, DKIM and DMARC records and the MTA-STS and TLS-RPT policies for the domain.',
			'Los registros SPF, DKIM y DMARC publicados y las políticas MTA-STS y TLS-RPT del dominio.',
			'Os registos SPF, DKIM e DMARC publicados e as políticas MTA-STS e TLS-RPT do domínio.',
			'Veröffentlichte SPF-, DKIM- und DMARC-Einträge sowie die MTA-STS- und TLS-RPT-Richtlinien der Domain.',
			'Les enregistrements SPF, DKIM et DMARC publiés et les politiques MTA-STS et TLS-RPT du domaine.',
			'I record SPF, DKIM e DMARC pubblicati e le policy MTA-STS e TLS-RPT del dominio.',
		],
		not: [
			'Mailbox security, MFA on email accounts, or phishing filtering.',
			'La seguridad de los buzones, la MFA en cuentas de correo ni el filtrado de phishing.',
			'A segurança das caixas de correio, a MFA nas contas de e-mail nem a filtragem de phishing.',
			'Postfachsicherheit, MFA für E-Mail-Konten oder Phishing-Filter.',
			'La sécurité des boîtes, la MFA sur les comptes e-mail ni le filtrage du phishing.',
			'La sicurezza delle caselle, la MFA sugli account email né il filtro antiphishing.',
		],
	},
	exposure: {
		shows: [
			'Probes for well-known sensitive files (.git, .env, backups) and leaked keys or version banners on public pages.',
			'Pruebas de archivos sensibles conocidos (.git, .env, copias) y claves filtradas o versiones visibles en páginas públicas.',
			'Testes de ficheiros sensíveis conhecidos (.git, .env, cópias) e chaves divulgadas ou versões visíveis em páginas públicas.',
			'Abfragen bekannter sensibler Dateien (.git, .env, Backups) sowie geleakte Schlüssel oder Versionsangaben auf öffentlichen Seiten.',
			'Sondes de fichiers sensibles connus (.git, .env, sauvegardes) et clés divulguées ou versions visibles sur les pages publiques.',
			'Sonde su file sensibili noti (.git, .env, backup) e chiavi trapelate o versioni visibili nelle pagine pubbliche.',
		],
		not: [
			'Files outside the probed paths, other hosts, or internal shares.',
			'Archivos fuera de las rutas probadas, otros hosts ni recursos internos.',
			'Ficheiros fora dos caminhos testados, outros hosts nem partilhas internas.',
			'Dateien außerhalb der geprüften Pfade, andere Hosts oder interne Freigaben.',
			'Les fichiers hors des chemins testés, d’autres hôtes ni les partages internes.',
			'File fuori dai percorsi verificati, altri host né condivisioni interne.',
		],
	},
	components: {
		shows: [
			'Front-end libraries and WordPress core, plugins and themes seen on the pages, matched to known vulnerabilities (OSV.dev and the WordPress feed).',
			'Bibliotecas front-end y núcleo, plugins y temas de WordPress vistos en las páginas, cruzados con vulnerabilidades conocidas (OSV.dev y el feed de WordPress).',
			'Bibliotecas front-end e núcleo, plugins e temas WordPress vistos nas páginas, cruzados com vulnerabilidades conhecidas (OSV.dev e o feed WordPress).',
			'Frontend-Bibliotheken sowie WordPress-Core, Plugins und Themes auf den Seiten, abgeglichen mit bekannten Schwachstellen (OSV.dev und WordPress-Feed).',
			'Bibliothèques front-end et cœur, extensions et thèmes WordPress vus sur les pages, comparés aux vulnérabilités connues (OSV.dev et flux WordPress).',
			'Librerie front-end e core, plugin e temi WordPress visti nelle pagine, confrontati con vulnerabilità note (OSV.dev e feed WordPress).',
		],
		not: [
			'Server-side packages, operating systems, or components that leave no trace in public pages; your patch process itself.',
			'Paquetes del servidor, sistemas operativos o componentes sin rastro en las páginas públicas; ni su proceso de parches.',
			'Pacotes do servidor, sistemas operativos ou componentes sem rasto nas páginas públicas; nem o seu processo de atualização.',
			'Serverseitige Pakete, Betriebssysteme oder Komponenten ohne Spur in öffentlichen Seiten; Ihren Patch-Prozess selbst.',
			'Les paquets serveur, systèmes d’exploitation ou composants sans trace publique ; ni votre processus de mise à jour.',
			'Pacchetti lato server, sistemi operativi o componenti senza traccia pubblica; né il vostro processo di aggiornamento.',
		],
	},
	kev: {
		shows: [
			'Whether a detected component version has a CVE in the CISA Known Exploited Vulnerabilities catalog on the date checked.',
			'Si la versión de un componente detectado tiene un CVE en el catálogo CISA KEV en la fecha de la consulta.',
			'Se a versão de um componente detetado tem um CVE no catálogo CISA KEV na data da consulta.',
			'Ob eine erkannte Komponentenversion am Prüfdatum einen CVE im CISA-KEV-Katalog hat.',
			'Si une version de composant détectée a un CVE dans le catalogue CISA KEV à la date du contrôle.',
			'Se la versione di un componente rilevato ha un CVE nel catalogo CISA KEV alla data del controllo.',
		],
		not: [
			'Whether the vulnerability is reachable or was exploited on your site.',
			'Si la vulnerabilidad es alcanzable o fue explotada en su sitio.',
			'Se a vulnerabilidade é alcançável ou foi explorada no seu site.',
			'Ob die Schwachstelle erreichbar ist oder auf Ihrer Website ausgenutzt wurde.',
			'Si la vulnérabilité est atteignable ou a été exploitée sur votre site.',
			'Se la vulnerabilità è raggiungibile o è stata sfruttata sul vostro sito.',
		],
	},
	reputation: {
		shows: [
			'Listings of the domain or its hosting IP on the blocklists and threat lists read at review time (for example DROP, Feodo Tracker, DNS blocklists), plus planted spam or backdoor signs.',
			'Presencia del dominio o su IP en las listas de bloqueo y de amenazas leídas en la revisión (p. ej. DROP, Feodo Tracker, DNSBL) y señales de spam o puertas traseras.',
			'Presença do domínio ou do seu IP nas listas de bloqueio e de ameaças lidas na revisão (p. ex. DROP, Feodo Tracker, DNSBL) e sinais de spam ou backdoors.',
			'Einträge der Domain oder ihrer Hosting-IP in den bei der Prüfung gelesenen Sperr- und Bedrohungslisten (z. B. DROP, Feodo Tracker, DNSBL) sowie Spam- oder Hintertür-Spuren.',
			'Présence du domaine ou de son IP dans les listes de blocage et de menaces lues lors de l’analyse (ex. DROP, Feodo Tracker, DNSBL) et traces de spam ou de porte dérobée.',
			'Presenza del dominio o del suo IP nelle blocklist e liste di minacce lette in revisione (es. DROP, Feodo Tracker, DNSBL) e segni di spam o backdoor.',
		],
		not: [
			'Lists we did not read, or a compromise that leaves no public trace.',
			'Listas que no leímos ni un compromiso que no deja rastro público.',
			'Listas que não lemos nem um comprometimento sem rasto público.',
			'Nicht gelesene Listen oder eine Kompromittierung ohne öffentliche Spur.',
			'Les listes non lues ni une compromission sans trace publique.',
			'Liste non lette né una compromissione senza traccia pubblica.',
		],
	},
	targeted: {
		shows: [
			'Public signals that the site is singled out: news matches, unexpected certificates in Certificate Transparency, lookalike domains.',
			'Señales públicas de que el sitio es objetivo: noticias, certificados inesperados en Certificate Transparency, dominios parecidos.',
			'Sinais públicos de que o site é alvo: notícias, certificados inesperados no Certificate Transparency, domínios semelhantes.',
			'Öffentliche Hinweise auf gezielte Angriffe: Nachrichtentreffer, unerwartete Zertifikate in Certificate Transparency, Lookalike-Domains.',
			'Signaux publics de ciblage : articles, certificats inattendus dans Certificate Transparency, domaines sosies.',
			'Segnali pubblici di attacco mirato: notizie, certificati inattesi in Certificate Transparency, domini sosia.',
		],
		not: [
			'Attacks seen only in your own logs, firewall or hosting provider.',
			'Ataques visibles solo en sus registros, cortafuegos o proveedor de hosting.',
			'Ataques visíveis apenas nos seus registos, firewall ou fornecedor de alojamento.',
			'Angriffe, die nur in Ihren Logs, Ihrer Firewall oder beim Hoster sichtbar sind.',
			'Les attaques visibles seulement dans vos journaux, pare-feu ou chez l’hébergeur.',
			'Attacchi visibili solo nei vostri log, firewall o presso il provider.',
		],
	},
	disclosure: {
		shows: [
			'Whether a security.txt with a reporting contact is published.',
			'Si se publica un security.txt con contacto para avisos.',
			'Se é publicado um security.txt com contacto para reportes.',
			'Ob eine security.txt mit Meldekontakt veröffentlicht ist.',
			'Si un security.txt avec un contact de signalement est publié.',
			'Se è pubblicato un security.txt con un contatto per le segnalazioni.',
		],
		not: [
			'Whether you have, test or follow an incident response plan.',
			'Si tiene, prueba o sigue un plan de respuesta a incidentes.',
			'Se tem, testa ou segue um plano de resposta a incidentes.',
			'Ob Sie einen Incident-Response-Plan haben, testen oder befolgen.',
			'Si vous avez, testez ou suivez un plan de réponse aux incidents.',
			'Se avete, testate o seguite un piano di risposta agli incidenti.',
		],
	},
	offsite: {
		shows: ['', '', '', '', '', ''],
		not: [
			'This depends on your internal records, people and systems. A review of public web pages cannot see it.',
			'Depende de sus registros, personas y sistemas internos. Una revisión de páginas web públicas no puede verlo.',
			'Depende dos seus registos, pessoas e sistemas internos. Uma revisão de páginas web públicas não o consegue ver.',
			'Das hängt von internen Unterlagen, Personen und Systemen ab. Eine Prüfung öffentlicher Webseiten kann das nicht sehen.',
			'Cela dépend de vos dossiers, équipes et systèmes internes. Une analyse des pages web publiques ne peut pas le voir.',
			'Dipende da documenti, persone e sistemi interni. Una revisione delle pagine web pubbliche non può vederlo.',
		],
	},
	mfa: {
		shows: ['', '', '', '', '', ''],
		not: [
			'Multi-factor authentication cannot be seen from outside. This pack never reports it as evidenced; show your own configuration instead.',
			'La autenticación multifactor no se ve desde fuera. Este paquete nunca la da por evidenciada; aporte su propia configuración.',
			'A autenticação multifator não se vê de fora. Este pacote nunca a dá como evidenciada; apresente a sua própria configuração.',
			'Mehr-Faktor-Authentifizierung ist von außen nicht sichtbar. Dieses Paket weist sie nie als belegt aus; legen Sie Ihre eigene Konfiguration vor.',
			'L’authentification multifacteur ne se voit pas de l’extérieur. Ce dossier ne la déclare jamais comme prouvée ; fournissez votre propre configuration.',
			'L’autenticazione a più fattori non è visibile dall’esterno. Questo pacchetto non la indica mai come comprovata; fornite la vostra configurazione.',
		],
	},
};

const NOTE_COPY = {
	pciScope: [
		'Relevant only if this site serves or embeds a payment page; the review does not confirm a payment page was among the pages read.',
		'Solo aplica si este sitio sirve o incrusta una página de pago; la revisión no confirma que una página de pago estuviera entre las leídas.',
		'Só se aplica se este site servir ou incorporar uma página de pagamento; a revisão não confirma que uma página de pagamento estava entre as lidas.',
		'Nur relevant, wenn die Website eine Zahlungsseite ausliefert oder einbettet; die Prüfung bestätigt nicht, dass eine Zahlungsseite gelesen wurde.',
		'Pertinent seulement si ce site sert ou intègre une page de paiement ; l’analyse ne confirme pas qu’une page de paiement a été lue.',
		'Rilevante solo se il sito serve o incorpora una pagina di pagamento; la revisione non conferma che una pagina di pagamento sia stata letta.',
	],
	pciBaseline: [
		'A single review is not the change-and-tamper detection this requirement asks for; it only gives a dated baseline of headers and scripts.',
		'Una sola revisión no es la detección de cambios y manipulaciones que pide este requisito; solo da una referencia fechada de cabeceras y scripts.',
		'Uma única revisão não é a deteção de alterações e adulterações que este requisito pede; apenas dá uma referência datada de cabeçalhos e scripts.',
		'Eine einzelne Prüfung ist nicht die hier verlangte Änderungs- und Manipulationserkennung; sie liefert nur eine datierte Momentaufnahme von Headern und Skripten.',
		'Une analyse ponctuelle n’est pas la détection de modification exigée ici ; elle ne fournit qu’une référence datée des en-têtes et scripts.',
		'Una singola revisione non è il rilevamento di modifiche richiesto qui; fornisce solo una base datata di intestazioni e script.',
	],
	oneTest: [
		'This review is one dated test. Whether you test regularly is not visible from it.',
		'Esta revisión es una prueba fechada. No muestra si usted prueba con regularidad.',
		'Esta revisão é um teste datado. Não mostra se testa regularmente.',
		'Diese Prüfung ist ein einzelner datierter Test. Ob Sie regelmäßig prüfen, zeigt sie nicht.',
		'Cette analyse est un test daté. Elle ne montre pas si vous testez régulièrement.',
		'Questa revisione è un test datato. Non mostra se eseguite verifiche regolari.',
	],
	consentLaw: [
		'Consent rules come from ePrivacy and GDPR lawful-basis articles, not from Art. 32.',
		'Las normas de consentimiento vienen de ePrivacy y de la base legal del RGPD, no del art. 32.',
		'As regras de consentimento vêm da ePrivacy e da base legal do RGPD, não do art. 32.',
		'Einwilligungsregeln stammen aus ePrivacy und den Rechtsgrundlagen der DSGVO, nicht aus Art. 32.',
		'Les règles de consentement relèvent de l’ePrivacy et des bases légales du RGPD, pas de l’art. 32.',
		'Le regole sul consenso derivano da ePrivacy e dalle basi giuridiche del GDPR, non dall’art. 32.',
	],
};

const LABEL = {
	en: {
		title: 'Control mapping for auditors and insurers',
		intro:
			'Each line points a framework control at the checks this review ran, says what they show and what they cannot show.',
		reviewedUrl: 'Reviewed URL',
		reviewedAt: 'Reviewed (UTC)',
		tool: 'Tool version',
		mapVersion: 'Mapping version',
		colControl: 'Control',
		colStatus: 'Status',
		colShows: 'What the check shows',
		colNot: 'What it does not show',
		colFindings: 'Finding ids',
		feeds: 'Feeds used',
		view: 'View',
		status: { evidenced: 'Evidenced', gap: 'Gap found', not_checked: 'Not checked' },
		frameworks: { [INS]: 'Cyber insurance' },
		disclaimer:
			'This is a dated, external, read-only review of public pages. It is not an audit, a certification or a statement of compliance with NIS2, GDPR, PCI DSS or any insurance policy. Control references are pointers for your assessor; the official texts govern. "Evidenced" only means the check saw the expected signal on the pages read at that time.',
	},
	es: {
		title: 'Mapa de controles para auditores y aseguradoras',
		intro:
			'Cada línea relaciona un control con las comprobaciones de esta revisión, lo que muestran y lo que no pueden mostrar.',
		reviewedUrl: 'URL revisada',
		reviewedAt: 'Revisión (UTC)',
		tool: 'Versión de la herramienta',
		mapVersion: 'Versión del mapa',
		colControl: 'Control',
		colStatus: 'Estado',
		colShows: 'Qué muestra la comprobación',
		colNot: 'Qué no muestra',
		colFindings: 'Ids de hallazgos',
		feeds: 'Fuentes usadas',
		view: 'Vista',
		status: { evidenced: 'Evidenciado', gap: 'Brecha', not_checked: 'No comprobado' },
		frameworks: { [INS]: 'Ciberseguro' },
		disclaimer:
			'Es una revisión fechada, externa y de solo lectura de páginas públicas. No es una auditoría, una certificación ni una declaración de cumplimiento de NIS2, el RGPD, PCI DSS ni de ninguna póliza de seguro. Las referencias de control orientan a su evaluador; rigen los textos oficiales. «Evidenciado» solo significa que la comprobación vio la señal esperada en las páginas leídas en ese momento.',
	},
	pt: {
		title: 'Mapa de controlos para auditores e seguradoras',
		intro: 'Cada linha liga um controlo às verificações desta revisão, ao que mostram e ao que não conseguem mostrar.',
		reviewedUrl: 'URL revisto',
		reviewedAt: 'Revisão (UTC)',
		tool: 'Versão da ferramenta',
		mapVersion: 'Versão do mapa',
		colControl: 'Controlo',
		colStatus: 'Estado',
		colShows: 'O que a verificação mostra',
		colNot: 'O que não mostra',
		colFindings: 'Ids dos achados',
		feeds: 'Fontes usadas',
		view: 'Vista',
		status: { evidenced: 'Evidenciado', gap: 'Lacuna', not_checked: 'Não verificado' },
		frameworks: { [INS]: 'Seguro cibernético' },
		disclaimer:
			'É uma revisão datada, externa e só de leitura de páginas públicas. Não é uma auditoria, uma certificação nem uma declaração de conformidade com a NIS2, o RGPD, o PCI DSS ou qualquer apólice de seguro. As referências de controlo orientam o seu avaliador; prevalecem os textos oficiais. «Evidenciado» significa apenas que a verificação viu o sinal esperado nas páginas lidas nesse momento.',
	},
	de: {
		title: 'Kontrollzuordnung für Prüfer und Versicherer',
		intro: 'Jede Zeile ordnet eine Kontrolle den Prüfungen dieses Berichts zu und sagt, was sie zeigen und was nicht.',
		reviewedUrl: 'Geprüfte URL',
		reviewedAt: 'Prüfung (UTC)',
		tool: 'Tool-Version',
		mapVersion: 'Version der Zuordnung',
		colControl: 'Kontrolle',
		colStatus: 'Status',
		colShows: 'Was die Prüfung zeigt',
		colNot: 'Was sie nicht zeigt',
		colFindings: 'Befund-IDs',
		feeds: 'Genutzte Quellen',
		view: 'Ansicht',
		status: { evidenced: 'Belegt', gap: 'Lücke', not_checked: 'Nicht geprüft' },
		frameworks: { [INS]: 'Cyberversicherung' },
		disclaimer:
			'Dies ist eine datierte, externe, nur lesende Prüfung öffentlicher Seiten. Sie ist kein Audit, keine Zertifizierung und keine Konformitätserklärung zu NIS2, DSGVO, PCI DSS oder einer Versicherungspolice. Kontrollverweise sind Hinweise für Ihre Prüfer; maßgeblich sind die offiziellen Texte. „Belegt“ heißt nur, dass die Prüfung das erwartete Signal auf den damals gelesenen Seiten gesehen hat.',
	},
	fr: {
		title: 'Correspondance des contrôles pour auditeurs et assureurs',
		intro:
			'Chaque ligne relie un contrôle aux vérifications de cette analyse, à ce qu’elles montrent et à ce qu’elles ne peuvent pas montrer.',
		reviewedUrl: 'URL analysée',
		reviewedAt: 'Analyse (UTC)',
		tool: 'Version de l’outil',
		mapVersion: 'Version de la correspondance',
		colControl: 'Contrôle',
		colStatus: 'Statut',
		colShows: 'Ce que montre la vérification',
		colNot: 'Ce qu’elle ne montre pas',
		colFindings: 'Ids des constats',
		feeds: 'Sources utilisées',
		view: 'Vue',
		status: { evidenced: 'Constaté', gap: 'Écart', not_checked: 'Non vérifié' },
		frameworks: { [INS]: 'Cyberassurance' },
		disclaimer:
			'Il s’agit d’une analyse datée, externe et en lecture seule de pages publiques. Ce n’est ni un audit, ni une certification, ni une déclaration de conformité à NIS2, au RGPD, à PCI DSS ou à une police d’assurance. Les références de contrôle orientent votre évaluateur ; les textes officiels font foi. « Constaté » signifie seulement que la vérification a vu le signal attendu sur les pages lues à ce moment-là.',
	},
	it: {
		title: 'Mappa dei controlli per auditor e assicuratori',
		intro:
			'Ogni riga collega un controllo alle verifiche di questa revisione, a ciò che mostrano e a ciò che non possono mostrare.',
		reviewedUrl: 'URL esaminato',
		reviewedAt: 'Revisione (UTC)',
		tool: 'Versione dello strumento',
		mapVersion: 'Versione della mappa',
		colControl: 'Controllo',
		colStatus: 'Stato',
		colShows: 'Cosa mostra la verifica',
		colNot: 'Cosa non mostra',
		colFindings: 'Id dei rilievi',
		feeds: 'Fonti usate',
		view: 'Vista',
		status: { evidenced: 'Comprovato', gap: 'Lacuna', not_checked: 'Non verificato' },
		frameworks: { [INS]: 'Assicurazione cyber' },
		disclaimer:
			'È una revisione datata, esterna e in sola lettura di pagine pubbliche. Non è un audit, una certificazione né una dichiarazione di conformità a NIS2, GDPR, PCI DSS o a una polizza assicurativa. I riferimenti ai controlli orientano il vostro valutatore; fanno fede i testi ufficiali. «Comprovato» significa solo che la verifica ha visto il segnale atteso nelle pagine lette in quel momento.',
	},
};

function langOf(lang) {
	const code = customerMail.langOf(lang);
	return LANGS.indexOf(code) === -1 ? 'en' : code;
}

function pick(list, lang) {
	const at = LANGS.indexOf(langOf(lang));
	return (list && list[at]) || (list && list[0]) || '';
}

function label(lang, key) {
	const row = LABEL[langOf(lang)];
	return row[key] == null ? LABEL.en[key] : row[key];
}

function statusLabel(lang, status) {
	return label(lang, 'status')[status] || LABEL.en.status[status] || status;
}

function frameworkLabel(lang, framework) {
	return label(lang, 'frameworks')[framework] || framework;
}

function variantOf(value) {
	const key = String(value || '')
		.trim()
		.toLowerCase();
	return VARIANTS[key] ? key : 'all';
}

function keyInFamily(key, family) {
	const k = String(key || '');
	return (FAMILIES[family] ? FAMILIES[family].keys : []).some((p) => k === p || k.indexOf(p + '-') === 0);
}

function checkable(family) {
	return !!FAMILIES[family] && FAMILIES[family].checkable !== false;
}

function toUtcIso(value) {
	if (!value) return '';
	const when = new Date(value);
	return isNaN(when) ? '' : when.toISOString();
}

function feedBlocks(record) {
	const report = (record && record.report) || {};
	const out = [];
	if (report.targeted && typeof report.targeted === 'object') out.push(report.targeted);
	if (record && record.deep && typeof record.deep === 'object') out.push(record.deep);
	return out;
}

// Feeds of a family that were read for this review, with the time they were read.
function feedsFor(family, blocks) {
	const names = (FAMILIES[family] && FAMILIES[family].feeds) || [];
	const out = [];
	names.forEach((name) => {
		const block = blocks.find((b) => Array.isArray(b.sourcesRead) && b.sourcesRead.indexOf(name) !== -1);
		if (!block) return;
		const row = { name, checkedAt: toUtcIso(block.checkedAt) || null };
		if (name === 'CISA KEV' && Array.isArray(block.kevHits) && block.kevHits.length) {
			row.entries = block.kevHits
				.filter((hit) => hit && hit.cve)
				.map((hit) => ({ cve: String(hit.cve), added: String(hit.added || '') }));
		}
		out.push(row);
	});
	return out;
}

function reviewFindings(record) {
	const report = (record && record.report) || {};
	const base = report.insights && Array.isArray(report.insights.findings) ? report.insights.findings : [];
	const deep = record && record.deep && Array.isArray(record.deep.findings) ? record.deep.findings : [];
	return base.concat(deep).filter((row) => row && row.key);
}

function isGap(row) {
	return row.verdict === 'fail' || row.verdict === 'risk';
}

// One family's status from the findings and feeds of one review.
function familyStatus(family, findings, blocks) {
	if (!checkable(family)) return { id: family, status: 'not_checked', checkable: false, findings: [], feeds: [] };
	const hits = findings.filter((row) => keyInFamily(row.key, family));
	const feeds = feedsFor(family, blocks);
	let status = 'not_checked';
	if (hits.some(isGap)) status = 'gap';
	else if (hits.some((row) => row.verdict === 'pass') || feeds.length) status = 'evidenced';
	const seen = {};
	const ids = [];
	hits.forEach((row) => {
		const id = row.key + ':' + row.verdict;
		if (seen[id] || (row.verdict !== 'pass' && !isGap(row))) return;
		seen[id] = true;
		ids.push({ key: String(row.key), verdict: String(row.verdict), severity: String(row.severity || '') });
	});
	return { id: family, status, checkable: true, findings: ids, feeds };
}

// A gap anywhere wins; evidenced needs at least one checked family; never evidenced without a checkable family.
function controlStatus(families) {
	if (families.some((f) => f.status === 'gap')) return 'gap';
	if (families.some((f) => f.status === 'evidenced')) return 'evidenced';
	return 'not_checked';
}

function evaluate(record) {
	const findings = reviewFindings(record);
	const blocks = feedBlocks(record);
	const byFamily = {};
	Object.keys(FAMILIES).forEach((id) => {
		byFamily[id] = familyStatus(id, findings, blocks);
	});
	return CONTROLS.map((control) => {
		const families = control.families.map((id) => byFamily[id]);
		const keys = {};
		const feeds = {};
		families.forEach((f) => {
			f.findings.forEach((row) => {
				keys[row.key + ':' + row.verdict] = row;
			});
			f.feeds.forEach((row) => {
				feeds[row.name] = row;
			});
		});
		return {
			control,
			status: controlStatus(families),
			checkable: families.some((f) => f.checkable),
			families: families.map((f) => ({ id: f.id, status: f.status })),
			findings: Object.keys(keys).map((k) => keys[k]),
			feeds: Object.keys(feeds).map((k) => feeds[k]),
		};
	});
}

function paidReport(record) {
	return !!record && record.paid === true && record.status !== 'stopped';
}

function reviewedUrl(report) {
	const raw = String(report.finalUrl || report.url || '').trim();
	if (/^https?:\/\//i.test(raw)) return raw;
	const host = String(report.host || '').trim();
	return host ? 'https://' + host + '/' : '';
}

// The evidence pack for one stored review. Paid reports only: it carries the attack-source feed data.
function pack(record, opts) {
	const options = opts || {};
	if (!paidReport(record)) return { ok: false, reason: 'The control mapping is only for a paid report.', pack: null };
	const lang = langOf(options.lang || record.lang);
	const report = record.report || {};
	const variant = variantOf(options.variant);
	const only = Array.isArray(options.frameworks) && options.frameworks.length ? options.frameworks : VARIANTS[variant];
	const rows = evaluate(record).filter((row) => !only || only.indexOf(row.control.framework) !== -1);
	const summary = { evidenced: 0, gap: 0, not_checked: 0 };
	const feedsUsed = {};
	const controls = rows.map((row) => {
		summary[row.status] += 1;
		row.feeds.forEach((feed) => {
			feedsUsed[feed.name] = feed;
		});
		const shows = row.control.families.map((id) => pick(FAMILY_COPY[id].shows, lang)).filter(Boolean);
		const not = row.control.families.map((id) => pick(FAMILY_COPY[id].not, lang));
		if (row.control.note) not.push(pick(NOTE_COPY[row.control.note], lang));
		return {
			id: row.control.id,
			framework: row.control.framework,
			ref: row.control.ref,
			topic: pick(TOPIC[row.control.id], lang),
			status: row.status,
			checkable: row.checkable,
			families: row.families,
			findings: row.findings,
			feeds: row.feeds,
			shows: uniq(shows),
			notShown: uniq(not),
		};
	});
	const id = String(record.id || report.id || '')
		.replace(/[^a-z0-9]/gi, '')
		.slice(0, 32);
	return {
		ok: true,
		pack: {
			schema: SCHEMA,
			mapVersion: MAP_VERSION,
			lang,
			variant,
			frameworks: only ? only.slice() : null,
			reviewedUrl: reviewedUrl(report),
			host: String(report.host || ''),
			reportId: id || null,
			reviewedAt: toUtcIso(report.fetchedAt || record.createdAt) || null,
			generatedAt: toUtcIso(options.now || Date.now()),
			tool: { name: 'QA-lab URL Review', version: String(options.toolVersion || '') || null },
			summary,
			feeds: Object.keys(feedsUsed).map((k) => feedsUsed[k]),
			controls,
			disclaimer: label(lang, 'disclaimer'),
		},
	};
}

function uniq(list) {
	return list.filter((item, at) => item && list.indexOf(item) === at);
}

function stamp(iso) {
	const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(iso || ''));
	return m ? m[1] + ' ' + m[2] : String(iso || '');
}

const STYLE =
	'.cmap{break-before:page}.cmap table{font-size:8.5pt}.cmap td.ref{white-space:nowrap}' +
	'.cmap tr{break-inside:avoid}.st{font-weight:700;font-size:8pt;text-transform:uppercase;letter-spacing:.04em}' +
	'.st-evidenced{color:#1f6b3a}.st-gap{color:#a3361f}.st-not_checked{color:#5a7174}' +
	'.cmap ul{margin:0;padding-left:4mm}.cmap code{font-family:Menlo,Consolas,monospace;font-size:7.5pt}' +
	'.disclaimer{margin-top:4mm;padding:3mm;border:1px solid #d4e2e3;background:#fafcfc;font-size:8.5pt;color:#3f5c60}';

// The PDF section. Deterministic for one record so the manifest's HTML hash stays stable.
function html(packed, esc) {
	if (!packed) return '';
	const lang = packed.lang;
	const e = typeof esc === 'function' ? esc : customerMail.esc;
	const list = (items) => (items.length ? '<ul>' + items.map((t) => '<li>' + e(t) + '</li>').join('') + '</ul>' : '');
	const rows = packed.controls
		.map(
			(c) =>
				'<tr><td class="ref"><strong>' +
				e(frameworkLabel(lang, c.framework)) +
				'</strong><br>' +
				e(c.ref) +
				'</td><td>' +
				e(c.topic) +
				'</td><td class="st st-' +
				e(c.status) +
				'">' +
				e(statusLabel(lang, c.status)) +
				'</td><td>' +
				list(c.shows) +
				'</td><td>' +
				list(c.notShown) +
				'</td><td>' +
				c.findings.map((f) => '<code>' + e(f.key) + '</code>').join(' ') +
				'</td></tr>'
		)
		.join('');
	const view = packed.frameworks ? packed.frameworks.map((f) => frameworkLabel(lang, f)).join(', ') : '';
	const feeds = packed.feeds
		.map((f) => e(f.name) + (f.checkedAt ? ' (' + e(stamp(f.checkedAt)) + ' UTC)' : ''))
		.join(' · ');
	return (
		'<section class="cmap"><h2>' +
		e(label(lang, 'title') + (view ? ' · ' + view : '')) +
		'</h2><p class="checks">' +
		e(label(lang, 'intro')) +
		'</p><p class="meta">' +
		(view ? '<strong>' + e(label(lang, 'view')) + ':</strong> ' + e(view) + ' · ' : '') +
		'<strong>' +
		e(label(lang, 'reviewedUrl')) +
		':</strong> ' +
		e(packed.reviewedUrl) +
		' · <strong>' +
		e(label(lang, 'reviewedAt')) +
		':</strong> ' +
		e(stamp(packed.reviewedAt)) +
		' · <strong>' +
		e(label(lang, 'mapVersion')) +
		':</strong> ' +
		e(packed.mapVersion) +
		(packed.tool.version ? ' · <strong>' + e(label(lang, 'tool')) + ':</strong> ' + e(packed.tool.version) : '') +
		'</p>' +
		(feeds ? '<p class="checks"><strong>' + e(label(lang, 'feeds')) + ':</strong> ' + feeds + '</p>' : '') +
		'<table><thead><tr><th colspan="2">' +
		e(label(lang, 'colControl')) +
		'</th><th>' +
		e(label(lang, 'colStatus')) +
		'</th><th>' +
		e(label(lang, 'colShows')) +
		'</th><th>' +
		e(label(lang, 'colNot')) +
		'</th><th>' +
		e(label(lang, 'colFindings')) +
		'</th></tr></thead><tbody>' +
		rows +
		'</tbody></table><p class="disclaimer">' +
		e(packed.disclaimer) +
		'</p></section>'
	);
}

module.exports = {
	MAP_VERSION,
	SCHEMA,
	LANGS,
	STATUSES,
	VARIANTS,
	FAMILIES,
	CONTROLS,
	TOPIC,
	FAMILY_COPY,
	NOTE_COPY,
	LABEL,
	STYLE,
	variantOf,
	keyInFamily,
	familyStatus,
	controlStatus,
	evaluate,
	pack,
	html,
	paidReport,
};
