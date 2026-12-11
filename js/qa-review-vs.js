/* URL Review next to other site checkers (#3330): which of the review's checks and fix offers each rival covers,
   described from the rival's own pages on CHECKED. Hand-written in six languages, so it is not left to machine translation.
   y offered, p partly or only on a paid plan, n not offered or not named on the pages checked. Keep our own row to what is live. */
(function () {
	'use strict';

	const CHECKED = '2026-11-10';
	const LANGS = ['en', 'es', 'pt', 'de', 'fr', 'it'];
	const ROWS = [
		'lists',
		'hacked',
		'lookalike',
		'linked',
		'exposed',
		'wordpress',
		'blocklists',
		'mailauth',
		'fixes',
		'recheck',
		'followup',
	];
	const TOOLS = [
		{ id: 'us', name: 'QA-lab URL Review', marks: 'yyyyypyyyyy', sources: [] },
		{
			id: 'sucuri',
			name: 'Sucuri SiteCheck',
			marks: 'yynpnypnyyn',
			sources: ['https://sitecheck.sucuri.net/', 'https://sucuri.net/website-security-platform/'],
		},
		{
			id: 'wordfence',
			name: 'Wordfence',
			marks: 'npnnnynnyyn',
			sources: ['https://www.wordfence.com/products/pricing/', 'https://www.wordfence.com/products/wordfence-care/'],
		},
		{
			id: 'mxtoolbox',
			name: 'MxToolbox',
			marks: 'nnpnnnyyppn',
			sources: [
				'https://mxtoolbox.com/c/mxtoolboxproducts',
				'https://mxtoolbox.com/emailhealth',
				'https://knowledgebase.mxtoolbox.com/home/managed-services',
			],
		},
		{
			id: 'graders',
			name: 'HTTP Observatory · SecurityHeaders.com · SSL Labs',
			marks: 'nnnnnnnnnyn',
			sources: [
				'https://developer.mozilla.org/en-US/observatory/docs/faq',
				'https://securityheaders.com/',
				'https://www.ssllabs.com/ssltest/',
			],
		},
		{
			id: 'speed',
			name: 'PageSpeed Insights · GTmetrix · Pingdom',
			marks: 'nnnnnnnnnyn',
			sources: [
				'https://developer.chrome.com/docs/lighthouse/overview',
				'https://gtmetrix.com/pricing.html',
				'https://www.pingdom.com/pricing/',
			],
		},
		{
			id: 'seo',
			name: 'Semrush · Ahrefs Site Audit',
			marks: 'nnnnnnnnnyn',
			sources: [
				'https://www.semrush.com/kb/31-site-audit',
				'https://www.semrush.com/pricing/',
				'https://ahrefs.com/webmaster-tools',
			],
		},
		{
			id: 'surface',
			name: 'Detectify · UpGuard',
			marks: 'nnynypnnnyn',
			sources: [
				'https://detectify.com/pricing',
				'https://support.detectify.com/support/solutions/articles/48001061283-what-can-i-scan-using-detectify-',
				'https://help.upguard.com/en/upguard-breach-risk-pricing',
				'https://help.upguard.com/en/articles/3824963-what-is-upguard-s-typosquatting-module',
			],
		},
		{
			id: 'hosts',
			name: 'SiteGround · Hostinger',
			marks: 'ypnpnnnnyyn',
			sources: [
				'https://my.siteground.com/support/kb/siteground-site-scanner',
				'https://docs.hostinger.com/websites/malware-scanner',
			],
		},
	];

	const COPY = {
		en: {
			title: 'URL Review next to other site checkers',
			intro:
				'How the new URL Review checks and fix packages compare with well-known free checkers and paid security services. Each rival is described from its own pages, checked on {date}. Many of these tools go deeper than URL Review in their own field; the table shows only whether each one covers the checks below.',
			glance: 'At a glance',
			caption: 'Which checks each tool covers',
			check: 'Check',
			details: 'Tool by tool',
			price: 'Price',
			sources: 'Sources, checked {date}',
			ours: 'This service',
			marks: {
				y: 'Offered',
				p: 'Partly, or only on a paid plan',
				n: 'Not offered, or not named on the pages we checked',
			},
			note: "Prices are as each vendor shows them and can change; check the vendor's page before you buy. Names are trademarks of their owners. Spotted a mistake? Write to qa@carlosandmunoz.com and we will correct it.",
			cta: 'Review a site',
			lang: 'Language',
			back: 'URL Review',
			rows: {
				lists: 'Phishing and malware lists beyond Google',
				hacked: 'Hacked-site signs: search spam, cloaking, hidden links',
				lookalike: 'Lookalike domains imitating the site',
				linked: 'Third-party hosts the site loads or links to',
				exposed: 'Exposed files such as .env, .git or backups',
				wordpress: 'WordPress core, plugin and theme vulnerabilities',
				blocklists: 'Spam and DNS blocklists',
				mailauth: 'SPF, DKIM and DMARC',
				fixes: 'Done-for-you fixes',
				recheck: 'Re-check after a fix',
				followup: "Follow-up when a scan can't finish",
			},
			short: {
				us: 'URL Review',
				graders: 'Header/TLS graders',
				speed: 'Speed testers',
				seo: 'SEO audits',
				surface: 'Detectify/UpGuard',
				hosts: 'Host scanners',
			},
			tools: {
				us: {
					kind: 'One review of the whole public site',
					summary:
						"Checks Google Web Risk and Cloudflare URL Scanner; every third-party script, frame, form and link host; spam injected into search results, cloaking for Googlebot and hidden links; lookalike domains that have a website or mail server; free DNS blocklists such as SpamCop, Mailspike and NordSpam; SPF and DMARC in depth; and the DKIM keys at the selectors mail services use by default. Exposed files are probed only after you prove the site is yours. The WordPress check matches versions against the Wordfence Intelligence feed and switches on once our copy of the feed is stored. If a review can't finish right away, the full report is emailed as soon as it is ready, usually within 48 hours.",
					price:
						'Fix packages, one-off, in USD: TLS and redirects 69, email and DNS 89, security headers 99, SEO meta 119, accessibility 169, performance 199; or ask for a quote or book a call. After the work, a free re-review marks each finding fixed, still open or needing a person.',
				},
				sucuri: {
					kind: 'Remote malware scanner, with a paid cleanup and firewall platform',
					summary:
						'SiteCheck scans the public page source for malware, spam and malicious redirects, checks blocklist status with authorities such as Google and PhishTank, and flags an outdated CMS or vulnerable plugins. It sees only what a browser sees. The paid platform adds server-side scans and monitoring for malware, blocklists, DNS, uptime, malicious redirects and SEO spam.',
					price:
						'SiteCheck free. Platform 229, 339 or 549 USD a year per site, with unlimited malware and hack removal.',
				},
				wordfence: {
					kind: 'WordPress security plugin, with paid hands-on plans',
					summary:
						'A plugin installed in WordPress: firewall, server-side malware scanner, and plugin and theme vulnerability monitoring. Care and Response add installation, monitoring, malware removal, blocklist removal and search engine cleanup after an incident, with after-action reports. WordPress sites only.',
					price:
						'Plugin free. Premium 149, Care 590, Response 1,250 USD a year per site; cleanup comes with Care and Response.',
				},
				mxtoolbox: {
					kind: 'Mail and DNS lookups, with paid monitoring',
					summary:
						'Free lookups for MX, SPF, DKIM and DMARC records and over 100 DNS blocklists, plus one Email Health check a day. Paid plans add monitoring, DMARC reports and domain impersonation protection. Managed services set up SPF, DKIM and DMARC for you.',
					price:
						'Lookups free. Delivery Center 129 USD a month, Plus 399 USD a month (5 domains); managed services by quote.',
				},
				graders: {
					kind: 'Free header and TLS graders',
					summary:
						'Each grades one layer in depth: HTTP security headers, cookies, redirects and Subresource Integrity (HTTP Observatory, SecurityHeaders.com), or the TLS setup (SSL Labs). Mozilla says the Observatory does not test outdated software or CMS plugins. You can rescan for free at any time.',
					price: 'Free.',
				},
				speed: {
					kind: 'Speed and quality testers',
					summary:
						'Lighthouse audits performance, accessibility, SEO and best practices; GTmetrix and Pingdom test and monitor speed and uptime. Their pages do not name threat lists, mail records or hacked-site checks. URL Review itself runs Lighthouse through PageSpeed Insights.',
					price: 'PageSpeed Insights free. GTmetrix PRO from 4.99 USD a month. Pingdom paid plans.',
				},
				seo: {
					kind: 'SEO crawlers',
					summary:
						'They crawl thousands of pages for 140+ (Semrush) or 170+ (Ahrefs) technical and on-page SEO issues, with scheduled re-crawls. Their pages do not name threat lists, hacked-site signs or mail records.',
					price: 'Ahrefs Site Audit free for verified sites. Semrush from 139 USD a month.',
				},
				surface: {
					kind: 'Attack-surface monitoring for security teams',
					summary:
						"Continuous discovery and testing of a company's domains, subdomains and IPs. Detectify detects exposed files, misconfigurations and known vulnerabilities; UpGuard adds vulnerability detection, dark-web monitoring and, on its Standard plan, typosquatting detection. Their pages list remediation guidance, not done-for-you fixes.",
					price:
						'Detectify Starter from 0 EUR platform fee, scanning priced per domain or target. UpGuard from 250 USD a month; typosquatting from 19,999 USD a year.',
				},
				hosts: {
					kind: 'Scanners built into a hosting plan',
					summary:
						"Only for sites they host. SiteGround checks the site's URLs for malicious links and content and the domain against blocklists every day, scans files weekly or daily, and offers one-click cleanup on Premium. Hostinger scans files for backdoors, SEO-spam injectors and phishing kits and offers a paid one-time cleanup; it does not scan the database.",
					price:
						'SiteGround: paid add-on per site. Hostinger: included with Web and Cloud hosting; cleanup priced in hPanel.',
				},
			},
		},
		es: {
			title: 'URL Review junto a otros verificadores de sitios',
			intro:
				'Cómo se comparan las nuevas comprobaciones y los paquetes de corrección de URL Review con verificadores gratuitos conocidos y servicios de seguridad de pago. Cada rival se describe según sus propias páginas, consultadas el {date}. Muchas de estas herramientas llegan más lejos que URL Review en su propio campo; la tabla solo muestra si cada una cubre las comprobaciones de abajo.',
			glance: 'De un vistazo',
			caption: 'Qué comprobaciones cubre cada herramienta',
			check: 'Comprobación',
			details: 'Herramienta por herramienta',
			price: 'Precio',
			sources: 'Fuentes, consultadas el {date}',
			ours: 'Este servicio',
			marks: {
				y: 'Incluido',
				p: 'En parte, o solo en un plan de pago',
				n: 'No incluido, o no mencionado en las páginas consultadas',
			},
			note: 'Los precios son los que muestra cada proveedor y pueden cambiar; consulta su página antes de comprar. Los nombres son marcas de sus dueños. ¿Ves un error? Escribe a qa@carlosandmunoz.com y lo corregimos.',
			cta: 'Revisar un sitio',
			lang: 'Idioma',
			back: 'URL Review',
			rows: {
				lists: 'Listas de phishing y malware además de Google',
				hacked: 'Señales de sitio hackeado: spam en buscadores, cloaking, enlaces ocultos',
				lookalike: 'Dominios parecidos que imitan el sitio',
				linked: 'Hosts de terceros que el sitio carga o enlaza',
				exposed: 'Archivos expuestos como .env, .git o copias de seguridad',
				wordpress: 'Vulnerabilidades del núcleo, plugins y temas de WordPress',
				blocklists: 'Listas de bloqueo de spam y DNS',
				mailauth: 'SPF, DKIM y DMARC',
				fixes: 'Correcciones hechas por el proveedor',
				recheck: 'Nueva comprobación tras corregir',
				followup: 'Seguimiento cuando un análisis no termina',
			},
			short: {
				us: 'URL Review',
				graders: 'Cabeceras/TLS',
				speed: 'Velocidad',
				seo: 'Auditorías SEO',
				surface: 'Detectify/UpGuard',
				hosts: 'Escáneres del hosting',
			},
			tools: {
				us: {
					kind: 'Una revisión de todo el sitio público',
					summary:
						'Consulta Google Web Risk y Cloudflare URL Scanner; cada host de terceros de scripts, marcos, formularios y enlaces; spam inyectado en los resultados de búsqueda, cloaking para Googlebot y enlaces ocultos; dominios parecidos que tienen web o servidor de correo; listas DNS gratuitas como SpamCop, Mailspike y NordSpam; SPF y DMARC a fondo; y las claves DKIM en los selectores que los servicios de correo usan por defecto. Los archivos expuestos solo se prueban después de que demuestres que el sitio es tuyo. La comprobación de WordPress cruza versiones con el feed de Wordfence Intelligence y se activa cuando quede guardada nuestra copia del feed. Si una revisión no puede terminar en el momento, el informe completo se envía por correo en cuanto esté listo, normalmente en 48 horas.',
					price:
						'Paquetes de corrección, pago único, en USD: TLS y redirecciones 69, correo y DNS 89, cabeceras de seguridad 99, metadatos SEO 119, accesibilidad 169, rendimiento 199; o pide un presupuesto o reserva una llamada. Tras el trabajo, una nueva revisión gratuita marca cada hallazgo como corregido, aún abierto o pendiente de una persona.',
				},
				sucuri: {
					kind: 'Escáner remoto de malware, con una plataforma de pago de limpieza y firewall',
					summary:
						'SiteCheck analiza el código público de la página en busca de malware, spam y redirecciones maliciosas, revisa si el sitio figura en listas de autoridades como Google y PhishTank, y señala un CMS desactualizado o plugins vulnerables. Solo ve lo que ve un navegador. La plataforma de pago añade análisis en el servidor y vigilancia de malware, listas de bloqueo, DNS, disponibilidad, redirecciones maliciosas y spam SEO.',
					price:
						'SiteCheck gratis. Plataforma 229, 339 o 549 USD al año por sitio, con eliminación ilimitada de malware y hackeos.',
				},
				wordfence: {
					kind: 'Plugin de seguridad para WordPress, con planes de pago con soporte directo',
					summary:
						'Un plugin instalado en WordPress: firewall, escáner de malware en el servidor y vigilancia de vulnerabilidades de plugins y temas. Care y Response añaden instalación, vigilancia, eliminación de malware, salida de listas de bloqueo y limpieza en buscadores tras un incidente, con informes posteriores. Solo para sitios WordPress.',
					price:
						'Plugin gratis. Premium 149, Care 590, Response 1.250 USD al año por sitio; la limpieza viene con Care y Response.',
				},
				mxtoolbox: {
					kind: 'Consultas de correo y DNS, con vigilancia de pago',
					summary:
						'Consultas gratuitas de registros MX, SPF, DKIM y DMARC y de más de 100 listas de bloqueo DNS, además de un Email Health al día. Los planes de pago añaden vigilancia, informes DMARC y protección contra suplantación de dominio. Los servicios gestionados configuran SPF, DKIM y DMARC por ti.',
					price:
						'Consultas gratis. Delivery Center 129 USD al mes, Plus 399 USD al mes (5 dominios); servicios gestionados bajo presupuesto.',
				},
				graders: {
					kind: 'Evaluadores gratuitos de cabeceras y TLS',
					summary:
						'Cada uno evalúa una capa a fondo: cabeceras de seguridad HTTP, cookies, redirecciones y Subresource Integrity (HTTP Observatory, SecurityHeaders.com), o la configuración TLS (SSL Labs). Mozilla indica que el Observatory no prueba software desactualizado ni plugins de CMS. Puedes volver a analizar gratis cuando quieras.',
					price: 'Gratis.',
				},
				speed: {
					kind: 'Pruebas de velocidad y calidad',
					summary:
						'Lighthouse audita rendimiento, accesibilidad, SEO y buenas prácticas; GTmetrix y Pingdom miden y vigilan velocidad y disponibilidad. Sus páginas no mencionan listas de amenazas, registros de correo ni señales de hackeo. URL Review ejecuta Lighthouse a través de PageSpeed Insights.',
					price: 'PageSpeed Insights gratis. GTmetrix PRO desde 4,99 USD al mes. Pingdom con planes de pago.',
				},
				seo: {
					kind: 'Rastreadores SEO',
					summary:
						'Rastrean miles de páginas en busca de más de 140 (Semrush) o 170 (Ahrefs) problemas técnicos y on-page de SEO, con rastreos programados. Sus páginas no mencionan listas de amenazas, señales de hackeo ni registros de correo.',
					price: 'Ahrefs Site Audit gratis para sitios verificados. Semrush desde 139 USD al mes.',
				},
				surface: {
					kind: 'Vigilancia de superficie de ataque para equipos de seguridad',
					summary:
						'Descubrimiento y pruebas continuas de los dominios, subdominios e IP de una empresa. Detectify detecta archivos expuestos, configuraciones erróneas y vulnerabilidades conocidas; UpGuard añade detección de vulnerabilidades, vigilancia de la dark web y, en su plan Standard, detección de typosquatting. Sus páginas ofrecen guías de corrección, no correcciones hechas por ellos.',
					price:
						'Detectify Starter desde 0 EUR de tarifa de plataforma, análisis con precio por dominio u objetivo. UpGuard desde 250 USD al mes; typosquatting desde 19.999 USD al año.',
				},
				hosts: {
					kind: 'Escáneres incluidos en un plan de hosting',
					summary:
						'Solo para los sitios que alojan. SiteGround revisa cada día las URL del sitio en busca de enlaces y contenido malicioso y el dominio en listas de bloqueo, analiza los archivos cada semana o cada día y ofrece limpieza con un clic en Premium. Hostinger analiza los archivos en busca de puertas traseras, inyectores de spam SEO y kits de phishing y ofrece una limpieza única de pago; no analiza la base de datos.',
					price:
						'SiteGround: complemento de pago por sitio. Hostinger: incluido en hosting Web y Cloud; precio de la limpieza en hPanel.',
				},
			},
		},
		pt: {
			title: 'URL Review ao lado de outros verificadores de sites',
			intro:
				'Como as novas verificações e os pacotes de correção do URL Review se comparam com verificadores gratuitos conhecidos e serviços de segurança pagos. Cada concorrente é descrito a partir das próprias páginas, consultadas em {date}. Muitas destas ferramentas vão mais fundo que o URL Review na sua área; a tabela mostra apenas se cada uma cobre as verificações abaixo.',
			glance: 'Num relance',
			caption: 'Que verificações cada ferramenta cobre',
			check: 'Verificação',
			details: 'Ferramenta a ferramenta',
			price: 'Preço',
			sources: 'Fontes, consultadas em {date}',
			ours: 'Este serviço',
			marks: {
				y: 'Incluído',
				p: 'Em parte, ou só num plano pago',
				n: 'Não incluído, ou não citado nas páginas consultadas',
			},
			note: 'Os preços são os que cada fornecedor mostra e podem mudar; confira a página dele antes de comprar. Os nomes são marcas dos seus donos. Viu um erro? Escreva para qa@carlosandmunoz.com e nós corrigimos.',
			cta: 'Revisar um site',
			lang: 'Idioma',
			back: 'URL Review',
			rows: {
				lists: 'Listas de phishing e malware além do Google',
				hacked: 'Sinais de site invadido: spam na busca, cloaking, links ocultos',
				lookalike: 'Domínios parecidos que imitam o site',
				linked: 'Hosts de terceiros que o site carrega ou aponta',
				exposed: 'Arquivos expostos como .env, .git ou backups',
				wordpress: 'Vulnerabilidades do núcleo, plugins e temas do WordPress',
				blocklists: 'Listas de bloqueio de spam e DNS',
				mailauth: 'SPF, DKIM e DMARC',
				fixes: 'Correções feitas pelo fornecedor',
				recheck: 'Nova verificação após a correção',
				followup: 'Acompanhamento quando uma análise não termina',
			},
			short: {
				us: 'URL Review',
				graders: 'Cabeçalhos/TLS',
				speed: 'Velocidade',
				seo: 'Auditorias SEO',
				surface: 'Detectify/UpGuard',
				hosts: 'Scanners da hospedagem',
			},
			tools: {
				us: {
					kind: 'Uma revisão de todo o site público',
					summary:
						'Consulta o Google Web Risk e o Cloudflare URL Scanner; cada host de terceiros de scripts, frames, formulários e links; spam injetado nos resultados de busca, cloaking para o Googlebot e links ocultos; domínios parecidos que têm site ou servidor de e-mail; listas DNS gratuitas como SpamCop, Mailspike e NordSpam; SPF e DMARC a fundo; e as chaves DKIM nos seletores que os serviços de e-mail usam por padrão. Arquivos expostos só são testados depois que você comprova que o site é seu. A verificação do WordPress cruza versões com o feed do Wordfence Intelligence e é ativada assim que a nossa cópia do feed estiver guardada. Se uma revisão não puder terminar na hora, o relatório completo é enviado por e-mail assim que estiver pronto, geralmente em até 48 horas.',
					price:
						'Pacotes de correção, pagamento único, em USD: TLS e redirecionamentos 69, e-mail e DNS 89, cabeçalhos de segurança 99, metadados SEO 119, acessibilidade 169, desempenho 199; ou peça um orçamento ou marque uma chamada. Depois do trabalho, uma nova revisão gratuita marca cada achado como corrigido, ainda aberto ou à espera de uma pessoa.',
				},
				sucuri: {
					kind: 'Scanner remoto de malware, com uma plataforma paga de limpeza e firewall',
					summary:
						'O SiteCheck analisa o código público da página em busca de malware, spam e redirecionamentos maliciosos, verifica se o site está em listas de autoridades como Google e PhishTank e aponta um CMS desatualizado ou plugins vulneráveis. Só vê o que um navegador vê. A plataforma paga acrescenta análises no servidor e monitoramento de malware, listas de bloqueio, DNS, disponibilidade, redirecionamentos maliciosos e spam de SEO.',
					price:
						'SiteCheck grátis. Plataforma 229, 339 ou 549 USD por ano por site, com remoção ilimitada de malware e invasões.',
				},
				wordfence: {
					kind: 'Plugin de segurança para WordPress, com planos pagos com suporte direto',
					summary:
						'Um plugin instalado no WordPress: firewall, scanner de malware no servidor e monitoramento de vulnerabilidades de plugins e temas. Care e Response acrescentam instalação, monitoramento, remoção de malware, saída de listas de bloqueio e limpeza nos buscadores após um incidente, com relatórios posteriores. Só para sites WordPress.',
					price:
						'Plugin grátis. Premium 149, Care 590, Response 1.250 USD por ano por site; a limpeza vem com Care e Response.',
				},
				mxtoolbox: {
					kind: 'Consultas de e-mail e DNS, com monitoramento pago',
					summary:
						'Consultas gratuitas de registros MX, SPF, DKIM e DMARC e de mais de 100 listas de bloqueio DNS, além de um Email Health por dia. Os planos pagos acrescentam monitoramento, relatórios DMARC e proteção contra falsificação de domínio. Os serviços gerenciados configuram SPF, DKIM e DMARC para você.',
					price:
						'Consultas grátis. Delivery Center 129 USD por mês, Plus 399 USD por mês (5 domínios); serviços gerenciados sob orçamento.',
				},
				graders: {
					kind: 'Avaliadores gratuitos de cabeçalhos e TLS',
					summary:
						'Cada um avalia uma camada a fundo: cabeçalhos de segurança HTTP, cookies, redirecionamentos e Subresource Integrity (HTTP Observatory, SecurityHeaders.com), ou a configuração TLS (SSL Labs). A Mozilla diz que o Observatory não testa software desatualizado nem plugins de CMS. Você pode analisar de novo, de graça, a qualquer momento.',
					price: 'Grátis.',
				},
				speed: {
					kind: 'Testes de velocidade e qualidade',
					summary:
						'O Lighthouse audita desempenho, acessibilidade, SEO e boas práticas; GTmetrix e Pingdom medem e monitoram velocidade e disponibilidade. As páginas deles não citam listas de ameaças, registros de e-mail nem sinais de invasão. O próprio URL Review roda o Lighthouse pelo PageSpeed Insights.',
					price: 'PageSpeed Insights grátis. GTmetrix PRO a partir de 4,99 USD por mês. Pingdom com planos pagos.',
				},
				seo: {
					kind: 'Rastreadores de SEO',
					summary:
						'Rastreiam milhares de páginas em busca de mais de 140 (Semrush) ou 170 (Ahrefs) problemas técnicos e on-page de SEO, com rastreamentos agendados. As páginas deles não citam listas de ameaças, sinais de invasão nem registros de e-mail.',
					price: 'Ahrefs Site Audit grátis para sites verificados. Semrush a partir de 139 USD por mês.',
				},
				surface: {
					kind: 'Monitoramento da superfície de ataque para equipes de segurança',
					summary:
						'Descoberta e testes contínuos dos domínios, subdomínios e IPs de uma empresa. O Detectify detecta arquivos expostos, configurações erradas e vulnerabilidades conhecidas; o UpGuard acrescenta detecção de vulnerabilidades, monitoramento da dark web e, no plano Standard, detecção de typosquatting. As páginas deles oferecem orientações de correção, não correções feitas por eles.',
					price:
						'Detectify Starter a partir de 0 EUR de taxa de plataforma, análises com preço por domínio ou alvo. UpGuard a partir de 250 USD por mês; typosquatting a partir de 19.999 USD por ano.',
				},
				hosts: {
					kind: 'Scanners incluídos num plano de hospedagem',
					summary:
						'Só para os sites que hospedam. A SiteGround verifica todos os dias as URLs do site em busca de links e conteúdo maliciosos e o domínio em listas de bloqueio, analisa os arquivos semanal ou diariamente e oferece limpeza com um clique no Premium. A Hostinger analisa os arquivos em busca de backdoors, injetores de spam de SEO e kits de phishing e oferece uma limpeza avulsa paga; não analisa o banco de dados.',
					price:
						'SiteGround: complemento pago por site. Hostinger: incluído na hospedagem Web e Cloud; preço da limpeza no hPanel.',
				},
			},
		},
		de: {
			title: 'URL Review neben anderen Website-Prüfern',
			intro:
				'Wie die neuen Prüfungen und Fix-Pakete von URL Review im Vergleich zu bekannten kostenlosen Prüfern und bezahlten Sicherheitsdiensten abschneiden. Jeder Anbieter wird nach seinen eigenen Seiten beschrieben, abgerufen am {date}. Viele dieser Werkzeuge gehen in ihrem eigenen Bereich tiefer als URL Review; die Tabelle zeigt nur, ob sie die Prüfungen unten abdecken.',
			glance: 'Auf einen Blick',
			caption: 'Welche Prüfungen jedes Werkzeug abdeckt',
			check: 'Prüfung',
			details: 'Werkzeug für Werkzeug',
			price: 'Preis',
			sources: 'Quellen, abgerufen am {date}',
			ours: 'Dieser Dienst',
			marks: {
				y: 'Angeboten',
				p: 'Teilweise oder nur in einem bezahlten Tarif',
				n: 'Nicht angeboten oder auf den geprüften Seiten nicht genannt',
			},
			note: 'Die Preise sind so angegeben, wie der Anbieter sie zeigt, und können sich ändern; prüfen Sie vor dem Kauf die Seite des Anbieters. Die Namen sind Marken ihrer Inhaber. Fehler entdeckt? Schreiben Sie an qa@carlosandmunoz.com, wir korrigieren ihn.',
			cta: 'Website prüfen',
			lang: 'Sprache',
			back: 'URL Review',
			rows: {
				lists: 'Phishing- und Malware-Listen über Google hinaus',
				hacked: 'Zeichen eines Hacks: Suchspam, Cloaking, versteckte Links',
				lookalike: 'Ähnliche Domains, die die Website nachahmen',
				linked: 'Drittanbieter-Hosts, die die Website lädt oder verlinkt',
				exposed: 'Offen liegende Dateien wie .env, .git oder Backups',
				wordpress: 'Schwachstellen in WordPress-Kern, Plugins und Themes',
				blocklists: 'Spam- und DNS-Sperrlisten',
				mailauth: 'SPF, DKIM und DMARC',
				fixes: 'Behebung durch den Anbieter',
				recheck: 'Erneute Prüfung nach der Behebung',
				followup: 'Nachfassen, wenn eine Prüfung nicht fertig wird',
			},
			short: {
				us: 'URL Review',
				graders: 'Header/TLS-Tests',
				speed: 'Tempotests',
				seo: 'SEO-Audits',
				surface: 'Detectify/UpGuard',
				hosts: 'Hoster-Scanner',
			},
			tools: {
				us: {
					kind: 'Eine Prüfung der ganzen öffentlichen Website',
					summary:
						'Fragt Google Web Risk und Cloudflare URL Scanner ab; jeden Drittanbieter-Host von Skripten, Frames, Formularen und Links; in Suchergebnisse eingeschleusten Spam, Cloaking für den Googlebot und versteckte Links; ähnliche Domains mit Website oder Mailserver; kostenlose DNS-Sperrlisten wie SpamCop, Mailspike und NordSpam; SPF und DMARC im Detail; und die DKIM-Schlüssel unter den Selektoren, die Maildienste standardmäßig nutzen. Offen liegende Dateien werden erst geprüft, wenn Sie nachgewiesen haben, dass die Website Ihnen gehört. Die WordPress-Prüfung gleicht Versionen mit dem Wordfence-Intelligence-Feed ab und wird aktiv, sobald unsere Kopie des Feeds gespeichert ist. Kann eine Prüfung nicht sofort abgeschlossen werden, kommt der vollständige Bericht per E-Mail, sobald er fertig ist, meist innerhalb von 48 Stunden.',
					price:
						'Fix-Pakete, einmalig, in USD: TLS und Weiterleitungen 69, E-Mail und DNS 89, Sicherheits-Header 99, SEO-Metadaten 119, Barrierefreiheit 169, Performance 199; oder ein Angebot anfragen oder einen Termin buchen. Nach der Arbeit markiert eine kostenlose erneute Prüfung jeden Befund als behoben, noch offen oder für einen Menschen.',
				},
				sucuri: {
					kind: 'Externer Malware-Scanner, mit bezahlter Plattform für Bereinigung und Firewall',
					summary:
						'SiteCheck durchsucht den öffentlichen Seitenquelltext nach Malware, Spam und bösartigen Weiterleitungen, prüft den Status auf Sperrlisten von Stellen wie Google und PhishTank und meldet ein veraltetes CMS oder verwundbare Plugins. Es sieht nur, was ein Browser sieht. Die bezahlte Plattform ergänzt serverseitige Scans und Überwachung von Malware, Sperrlisten, DNS, Verfügbarkeit, bösartigen Weiterleitungen und SEO-Spam.',
					price:
						'SiteCheck kostenlos. Plattform 229, 339 oder 549 USD im Jahr pro Website, mit unbegrenzter Malware- und Hack-Entfernung.',
				},
				wordfence: {
					kind: 'Sicherheits-Plugin für WordPress, mit bezahlten Tarifen mit persönlicher Betreuung',
					summary:
						'Ein in WordPress installiertes Plugin: Firewall, serverseitiger Malware-Scanner und Überwachung von Plugin- und Theme-Schwachstellen. Care und Response ergänzen Einrichtung, Überwachung, Malware-Entfernung, Austragung aus Sperrlisten und Suchmaschinen-Bereinigung nach einem Vorfall, mit Abschlussberichten. Nur für WordPress-Websites.',
					price:
						'Plugin kostenlos. Premium 149, Care 590, Response 1.250 USD im Jahr pro Website; Bereinigung gehört zu Care und Response.',
				},
				mxtoolbox: {
					kind: 'Mail- und DNS-Abfragen, mit bezahlter Überwachung',
					summary:
						'Kostenlose Abfragen von MX-, SPF-, DKIM- und DMARC-Einträgen und von über 100 DNS-Sperrlisten, dazu ein Email-Health-Check pro Tag. Bezahlte Tarife ergänzen Überwachung, DMARC-Berichte und Schutz vor Domain-Imitation. Managed Services richten SPF, DKIM und DMARC für Sie ein.',
					price:
						'Abfragen kostenlos. Delivery Center 129 USD im Monat, Plus 399 USD im Monat (5 Domains); Managed Services auf Anfrage.',
				},
				graders: {
					kind: 'Kostenlose Header- und TLS-Bewertungen',
					summary:
						'Jedes bewertet eine Ebene gründlich: HTTP-Sicherheits-Header, Cookies, Weiterleitungen und Subresource Integrity (HTTP Observatory, SecurityHeaders.com) oder die TLS-Einrichtung (SSL Labs). Laut Mozilla prüft das Observatory weder veraltete Software noch CMS-Plugins. Neue Scans sind jederzeit kostenlos.',
					price: 'Kostenlos.',
				},
				speed: {
					kind: 'Tempo- und Qualitätstests',
					summary:
						'Lighthouse prüft Performance, Barrierefreiheit, SEO und Best Practices; GTmetrix und Pingdom messen und überwachen Tempo und Verfügbarkeit. Ihre Seiten nennen keine Bedrohungslisten, Mail-Einträge oder Hack-Prüfungen. URL Review selbst führt Lighthouse über PageSpeed Insights aus.',
					price: 'PageSpeed Insights kostenlos. GTmetrix PRO ab 4,99 USD im Monat. Pingdom mit bezahlten Tarifen.',
				},
				seo: {
					kind: 'SEO-Crawler',
					summary:
						'Sie durchsuchen Tausende Seiten nach über 140 (Semrush) oder 170 (Ahrefs) technischen und On-Page-SEO-Problemen, mit geplanten erneuten Crawls. Ihre Seiten nennen keine Bedrohungslisten, Hack-Anzeichen oder Mail-Einträge.',
					price: 'Ahrefs Site Audit kostenlos für verifizierte Websites. Semrush ab 139 USD im Monat.',
				},
				surface: {
					kind: 'Überwachung der Angriffsfläche für Sicherheitsteams',
					summary:
						'Laufende Erkennung und Prüfung der Domains, Subdomains und IPs eines Unternehmens. Detectify erkennt offen liegende Dateien, Fehlkonfigurationen und bekannte Schwachstellen; UpGuard ergänzt Schwachstellenerkennung, Dark-Web-Überwachung und im Standard-Tarif die Erkennung von Typosquatting. Ihre Seiten nennen Anleitungen zur Behebung, keine Behebung durch den Anbieter.',
					price:
						'Detectify Starter ab 0 EUR Plattformgebühr, Scans pro Domain oder Ziel berechnet. UpGuard ab 250 USD im Monat; Typosquatting ab 19.999 USD im Jahr.',
				},
				hosts: {
					kind: 'In einen Hosting-Tarif eingebaute Scanner',
					summary:
						'Nur für Websites, die sie hosten. SiteGround prüft täglich die URLs der Website auf bösartige Links und Inhalte und die Domain auf Sperrlisten, scannt Dateien wöchentlich oder täglich und bietet in Premium eine Bereinigung mit einem Klick. Hostinger durchsucht Dateien nach Hintertüren, SEO-Spam-Injektoren und Phishing-Kits und bietet eine bezahlte einmalige Bereinigung; die Datenbank wird nicht gescannt.',
					price:
						'SiteGround: bezahlte Zusatzleistung pro Website. Hostinger: in Web- und Cloud-Hosting enthalten; Preis der Bereinigung in hPanel.',
				},
			},
		},
		fr: {
			title: 'URL Review à côté d’autres vérificateurs de sites',
			intro:
				'Comment les nouvelles vérifications et les forfaits de correction d’URL Review se comparent à des vérificateurs gratuits connus et à des services de sécurité payants. Chaque concurrent est décrit d’après ses propres pages, consultées le {date}. Beaucoup de ces outils vont plus loin qu’URL Review dans leur domaine ; le tableau indique seulement s’ils couvrent les vérifications ci-dessous.',
			glance: 'En un coup d’œil',
			caption: 'Les vérifications couvertes par chaque outil',
			check: 'Vérification',
			details: 'Outil par outil',
			price: 'Prix',
			sources: 'Sources, consultées le {date}',
			ours: 'Ce service',
			marks: {
				y: 'Proposé',
				p: 'En partie, ou seulement dans une offre payante',
				n: 'Non proposé, ou non cité sur les pages consultées',
			},
			note: 'Les prix sont ceux qu’affiche chaque éditeur et peuvent changer ; vérifiez sa page avant d’acheter. Les noms sont des marques de leurs propriétaires. Une erreur ? Écrivez à qa@carlosandmunoz.com et nous la corrigerons.',
			cta: 'Analyser un site',
			lang: 'Langue',
			back: 'URL Review',
			rows: {
				lists: 'Listes de phishing et de malware au-delà de Google',
				hacked: 'Signes de piratage : spam dans la recherche, cloaking, liens cachés',
				lookalike: 'Domaines sosies qui imitent le site',
				linked: 'Hôtes tiers que le site charge ou cite en lien',
				exposed: 'Fichiers exposés comme .env, .git ou sauvegardes',
				wordpress: 'Vulnérabilités du cœur, des extensions et des thèmes WordPress',
				blocklists: 'Listes de blocage spam et DNS',
				mailauth: 'SPF, DKIM et DMARC',
				fixes: 'Corrections faites pour vous',
				recheck: 'Nouvelle vérification après correction',
				followup: 'Suivi quand une analyse ne peut pas aboutir',
			},
			short: {
				us: 'URL Review',
				graders: 'En-têtes/TLS',
				speed: 'Vitesse',
				seo: 'Audits SEO',
				surface: 'Detectify/UpGuard',
				hosts: 'Scanners d’hébergeur',
			},
			tools: {
				us: {
					kind: 'Une analyse de tout le site public',
					summary:
						'Interroge Google Web Risk et Cloudflare URL Scanner ; chaque hôte tiers de scripts, cadres, formulaires et liens ; le spam injecté dans les résultats de recherche, le cloaking pour Googlebot et les liens cachés ; les domaines sosies qui ont un site ou un serveur de messagerie ; les listes DNS gratuites comme SpamCop, Mailspike et NordSpam ; SPF et DMARC en détail ; et les clés DKIM sous les sélecteurs que les services de messagerie utilisent par défaut. Les fichiers exposés ne sont testés qu’après la preuve que le site vous appartient. La vérification WordPress compare les versions au flux Wordfence Intelligence et s’active dès que notre copie du flux est enregistrée. Si une analyse ne peut pas aboutir tout de suite, le rapport complet est envoyé par e-mail dès qu’il est prêt, en général sous 48 heures.',
					price:
						'Forfaits de correction, paiement unique, en USD : TLS et redirections 69, e-mail et DNS 89, en-têtes de sécurité 99, métadonnées SEO 119, accessibilité 169, performance 199 ; ou demandez un devis ou réservez un appel. Après le travail, une nouvelle analyse gratuite marque chaque constat comme corrigé, encore ouvert ou à confier à une personne.',
				},
				sucuri: {
					kind: 'Scanner de malware à distance, avec une plateforme payante de nettoyage et de pare-feu',
					summary:
						'SiteCheck analyse le code public de la page à la recherche de malware, de spam et de redirections malveillantes, vérifie la présence sur des listes d’autorités comme Google et PhishTank, et signale un CMS obsolète ou des extensions vulnérables. Il ne voit que ce que voit un navigateur. La plateforme payante ajoute des analyses côté serveur et une surveillance du malware, des listes de blocage, du DNS, de la disponibilité, des redirections malveillantes et du spam SEO.',
					price:
						'SiteCheck gratuit. Plateforme 229, 339 ou 549 USD par an et par site, avec suppression illimitée des malwares et piratages.',
				},
				wordfence: {
					kind: 'Extension de sécurité WordPress, avec des offres payantes d’accompagnement',
					summary:
						'Une extension installée dans WordPress : pare-feu, scanner de malware côté serveur et surveillance des vulnérabilités des extensions et thèmes. Care et Response ajoutent installation, surveillance, suppression du malware, retrait des listes de blocage et nettoyage dans les moteurs de recherche après un incident, avec des rapports d’intervention. Sites WordPress uniquement.',
					price:
						'Extension gratuite. Premium 149, Care 590, Response 1 250 USD par an et par site ; le nettoyage est inclus dans Care et Response.',
				},
				mxtoolbox: {
					kind: 'Requêtes e-mail et DNS, avec surveillance payante',
					summary:
						'Requêtes gratuites des enregistrements MX, SPF, DKIM et DMARC et de plus de 100 listes de blocage DNS, plus un contrôle Email Health par jour. Les offres payantes ajoutent la surveillance, les rapports DMARC et la protection contre l’usurpation de domaine. Les services gérés configurent SPF, DKIM et DMARC pour vous.',
					price:
						'Requêtes gratuites. Delivery Center 129 USD par mois, Plus 399 USD par mois (5 domaines) ; services gérés sur devis.',
				},
				graders: {
					kind: 'Évaluateurs gratuits d’en-têtes et de TLS',
					summary:
						'Chacun évalue une couche en profondeur : en-têtes de sécurité HTTP, cookies, redirections et Subresource Integrity (HTTP Observatory, SecurityHeaders.com), ou la configuration TLS (SSL Labs). Mozilla précise que l’Observatory ne teste ni les logiciels obsolètes ni les extensions de CMS. On peut relancer une analyse gratuitement à tout moment.',
					price: 'Gratuit.',
				},
				speed: {
					kind: 'Tests de vitesse et de qualité',
					summary:
						'Lighthouse audite performance, accessibilité, SEO et bonnes pratiques ; GTmetrix et Pingdom mesurent et surveillent vitesse et disponibilité. Leurs pages ne citent ni listes de menaces, ni enregistrements e-mail, ni signes de piratage. URL Review exécute lui-même Lighthouse via PageSpeed Insights.',
					price: 'PageSpeed Insights gratuit. GTmetrix PRO dès 4,99 USD par mois. Pingdom avec offres payantes.',
				},
				seo: {
					kind: 'Robots d’exploration SEO',
					summary:
						'Ils explorent des milliers de pages à la recherche de plus de 140 (Semrush) ou 170 (Ahrefs) problèmes SEO techniques et on-page, avec des explorations programmées. Leurs pages ne citent ni listes de menaces, ni signes de piratage, ni enregistrements e-mail.',
					price: 'Ahrefs Site Audit gratuit pour les sites vérifiés. Semrush dès 139 USD par mois.',
				},
				surface: {
					kind: 'Surveillance de la surface d’attaque pour les équipes sécurité',
					summary:
						'Découverte et tests continus des domaines, sous-domaines et IP d’une entreprise. Detectify détecte les fichiers exposés, les erreurs de configuration et les vulnérabilités connues ; UpGuard ajoute la détection de vulnérabilités, la surveillance du dark web et, dans l’offre Standard, la détection de typosquatting. Leurs pages proposent des conseils de correction, pas des corrections faites pour vous.',
					price:
						'Detectify Starter dès 0 EUR de frais de plateforme, analyses facturées par domaine ou cible. UpGuard dès 250 USD par mois ; typosquatting dès 19 999 USD par an.',
				},
				hosts: {
					kind: 'Scanners inclus dans une offre d’hébergement',
					summary:
						'Seulement pour les sites qu’ils hébergent. SiteGround vérifie chaque jour les URL du site (liens et contenus malveillants) et le domaine sur des listes de blocage, analyse les fichiers chaque semaine ou chaque jour et propose un nettoyage en un clic en Premium. Hostinger analyse les fichiers à la recherche de portes dérobées, d’injecteurs de spam SEO et de kits de phishing et propose un nettoyage ponctuel payant ; il n’analyse pas la base de données.',
					price:
						'SiteGround : option payante par site. Hostinger : inclus dans l’hébergement Web et Cloud ; prix du nettoyage dans hPanel.',
				},
			},
		},
		it: {
			title: 'URL Review accanto ad altri strumenti di verifica dei siti',
			intro:
				'Come i nuovi controlli e i pacchetti di correzione di URL Review si confrontano con noti strumenti gratuiti e servizi di sicurezza a pagamento. Ogni concorrente è descritto dalle sue stesse pagine, consultate il {date}. Molti di questi strumenti vanno più a fondo di URL Review nel loro campo; la tabella mostra solo se coprono i controlli qui sotto.',
			glance: 'In breve',
			caption: 'Quali controlli copre ogni strumento',
			check: 'Controllo',
			details: 'Strumento per strumento',
			price: 'Prezzo',
			sources: 'Fonti, consultate il {date}',
			ours: 'Questo servizio',
			marks: {
				y: 'Offerto',
				p: 'In parte, o solo in un piano a pagamento',
				n: 'Non offerto, o non citato nelle pagine consultate',
			},
			note: 'I prezzi sono quelli mostrati da ogni fornitore e possono cambiare; controlla la sua pagina prima di acquistare. I nomi sono marchi dei rispettivi titolari. Hai notato un errore? Scrivi a qa@carlosandmunoz.com e lo correggeremo.',
			cta: 'Analizza un sito',
			lang: 'Lingua',
			back: 'URL Review',
			rows: {
				lists: 'Liste di phishing e malware oltre a Google',
				hacked: 'Segni di sito violato: spam nella ricerca, cloaking, link nascosti',
				lookalike: 'Domini simili che imitano il sito',
				linked: 'Host di terzi che il sito carica o collega',
				exposed: 'File esposti come .env, .git o backup',
				wordpress: 'Vulnerabilità di core, plugin e temi WordPress',
				blocklists: 'Liste di blocco spam e DNS',
				mailauth: 'SPF, DKIM e DMARC',
				fixes: 'Correzioni fatte per te',
				recheck: 'Nuovo controllo dopo la correzione',
				followup: "Seguito quando un'analisi non si conclude",
			},
			short: {
				us: 'URL Review',
				graders: 'Header/TLS',
				speed: 'Velocità',
				seo: 'Audit SEO',
				surface: 'Detectify/UpGuard',
				hosts: 'Scanner dell’hosting',
			},
			tools: {
				us: {
					kind: 'Una revisione di tutto il sito pubblico',
					summary:
						'Interroga Google Web Risk e Cloudflare URL Scanner; ogni host di terzi di script, frame, moduli e link; lo spam iniettato nei risultati di ricerca, il cloaking per Googlebot e i link nascosti; i domini simili che hanno un sito o un server di posta; le liste DNS gratuite come SpamCop, Mailspike e NordSpam; SPF e DMARC in dettaglio; e le chiavi DKIM nei selettori che i servizi di posta usano di default. I file esposti si controllano solo dopo che hai dimostrato che il sito è tuo. Il controllo WordPress confronta le versioni con il feed di Wordfence Intelligence e si attiva appena la nostra copia del feed è salvata. Se una revisione non può concludersi subito, il report completo arriva via e-mail appena è pronto, di solito entro 48 ore.',
					price:
						'Pacchetti di correzione, pagamento unico, in USD: TLS e reindirizzamenti 69, e-mail e DNS 89, header di sicurezza 99, metadati SEO 119, accessibilità 169, prestazioni 199; oppure chiedi un preventivo o prenota una chiamata. Dopo il lavoro, una nuova revisione gratuita segna ogni rilievo come corretto, ancora aperto o da affidare a una persona.',
				},
				sucuri: {
					kind: 'Scanner di malware remoto, con una piattaforma a pagamento di pulizia e firewall',
					summary:
						'SiteCheck analizza il codice pubblico della pagina alla ricerca di malware, spam e reindirizzamenti dannosi, verifica la presenza in liste di autorità come Google e PhishTank e segnala un CMS non aggiornato o plugin vulnerabili. Vede solo ciò che vede un browser. La piattaforma a pagamento aggiunge scansioni lato server e monitoraggio di malware, liste di blocco, DNS, disponibilità, reindirizzamenti dannosi e spam SEO.',
					price:
						'SiteCheck gratuito. Piattaforma 229, 339 o 549 USD l’anno per sito, con rimozione illimitata di malware e violazioni.',
				},
				wordfence: {
					kind: 'Plugin di sicurezza per WordPress, con piani a pagamento con assistenza diretta',
					summary:
						'Un plugin installato in WordPress: firewall, scanner di malware lato server e monitoraggio delle vulnerabilità di plugin e temi. Care e Response aggiungono installazione, monitoraggio, rimozione del malware, uscita dalle liste di blocco e pulizia nei motori di ricerca dopo un incidente, con report finali. Solo siti WordPress.',
					price:
						'Plugin gratuito. Premium 149, Care 590, Response 1.250 USD l’anno per sito; la pulizia è inclusa in Care e Response.',
				},
				mxtoolbox: {
					kind: 'Ricerche su posta e DNS, con monitoraggio a pagamento',
					summary:
						'Ricerche gratuite dei record MX, SPF, DKIM e DMARC e di oltre 100 liste di blocco DNS, più un controllo Email Health al giorno. I piani a pagamento aggiungono monitoraggio, report DMARC e protezione dall’impersonificazione del dominio. I servizi gestiti configurano SPF, DKIM e DMARC per te.',
					price:
						'Ricerche gratuite. Delivery Center 129 USD al mese, Plus 399 USD al mese (5 domini); servizi gestiti su preventivo.',
				},
				graders: {
					kind: 'Valutatori gratuiti di header e TLS',
					summary:
						'Ognuno valuta a fondo un livello: header di sicurezza HTTP, cookie, reindirizzamenti e Subresource Integrity (HTTP Observatory, SecurityHeaders.com), oppure la configurazione TLS (SSL Labs). Mozilla precisa che l’Observatory non controlla software obsoleto né plugin dei CMS. Si può rifare l’analisi gratis in qualsiasi momento.',
					price: 'Gratuito.',
				},
				speed: {
					kind: 'Test di velocità e qualità',
					summary:
						'Lighthouse verifica prestazioni, accessibilità, SEO e buone pratiche; GTmetrix e Pingdom misurano e monitorano velocità e disponibilità. Le loro pagine non citano liste di minacce, record di posta né segni di violazione. URL Review stesso esegue Lighthouse tramite PageSpeed Insights.',
					price: 'PageSpeed Insights gratuito. GTmetrix PRO da 4,99 USD al mese. Pingdom con piani a pagamento.',
				},
				seo: {
					kind: 'Crawler SEO',
					summary:
						'Scansionano migliaia di pagine alla ricerca di oltre 140 (Semrush) o 170 (Ahrefs) problemi SEO tecnici e on-page, con scansioni programmate. Le loro pagine non citano liste di minacce, segni di violazione né record di posta.',
					price: 'Ahrefs Site Audit gratuito per i siti verificati. Semrush da 139 USD al mese.',
				},
				surface: {
					kind: 'Monitoraggio della superficie d’attacco per i team di sicurezza',
					summary:
						'Scoperta e test continui di domini, sottodomini e IP di un’azienda. Detectify rileva file esposti, configurazioni errate e vulnerabilità note; UpGuard aggiunge rilevamento delle vulnerabilità, monitoraggio del dark web e, nel piano Standard, rilevamento del typosquatting. Le loro pagine offrono indicazioni per correggere, non correzioni fatte da loro.',
					price:
						'Detectify Starter da 0 EUR di canone di piattaforma, scansioni a prezzo per dominio o obiettivo. UpGuard da 250 USD al mese; typosquatting da 19.999 USD l’anno.',
				},
				hosts: {
					kind: 'Scanner inclusi in un piano di hosting',
					summary:
						'Solo per i siti che ospitano. SiteGround controlla ogni giorno gli URL del sito per link e contenuti dannosi e il dominio nelle liste di blocco, scansiona i file ogni settimana o ogni giorno e offre la pulizia con un clic in Premium. Hostinger scansiona i file alla ricerca di backdoor, iniettori di spam SEO e kit di phishing e offre una pulizia una tantum a pagamento; non scansiona il database.',
					price:
						'SiteGround: servizio aggiuntivo a pagamento per sito. Hostinger: incluso nell’hosting Web e Cloud; prezzo della pulizia in hPanel.',
				},
			},
		},
	};

	function pickLang() {
		const asked = new URLSearchParams(location.search).get('lang');
		let saved = '';
		try {
			saved = localStorage.getItem('cv-preferred-lang') || '';
		} catch (error) {
			saved = '';
		}
		const browser = (navigator.language || '').slice(0, 2);
		return (
			[asked, saved, browser]
				.map((code) =>
					String(code || '')
						.slice(0, 2)
						.toLowerCase()
				)
				.find((code) => LANGS.includes(code)) || 'en'
		);
	}

	function esc(text) {
		return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}

	function dateIn(lang) {
		return new Date(CHECKED + 'T12:00:00Z').toLocaleDateString(lang, {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC',
		});
	}

	function shortName(book, tool) {
		return book.short[tool.id] || tool.name;
	}

	function mark(book, code) {
		return (
			'<span class="vs-mark vs-' +
			code +
			'" role="img" aria-label="' +
			esc(book.marks[code]) +
			'" title="' +
			esc(book.marks[code]) +
			'"></span>'
		);
	}

	function render(lang) {
		const book = COPY[lang];
		const date = dateIn(lang);
		document.documentElement.lang = lang;
		document.title = book.title + ' · QA-lab URL Review';
		const root = document.getElementById('vs');
		const langs = LANGS.map(
			(code) =>
				'<a href="?lang=' +
				code +
				'" hreflang="' +
				code +
				'" lang="' +
				code +
				'"' +
				(code === lang ? ' aria-current="true"' : '') +
				'>' +
				code.toUpperCase() +
				'</a>'
		).join('');
		const head =
			'<tr><th scope="col" class="vs-check">' +
			esc(book.check) +
			'</th>' +
			TOOLS.map(
				(tool) =>
					'<th scope="col" class="vs-tool' +
					(tool.id === 'us' ? ' vs-us' : '') +
					'"><span>' +
					esc(shortName(book, tool)) +
					'</span></th>'
			).join('') +
			'</tr>';
		const body = ROWS.map(
			(row, index) =>
				'<tr><th scope="row">' +
				esc(book.rows[row]) +
				'</th>' +
				TOOLS.map(
					(tool) => '<td' + (tool.id === 'us' ? ' class="vs-us"' : '') + '>' + mark(book, tool.marks[index]) + '</td>'
				).join('') +
				'</tr>'
		).join('');
		const legend = ['y', 'p', 'n']
			.map((code) => '<li>' + mark(book, code) + ' ' + esc(book.marks[code]) + '</li>')
			.join('');
		const cards = TOOLS.map((tool) => {
			const copy = book.tools[tool.id];
			const covered = ROWS.filter((row, index) => tool.marks[index] !== 'n')
				.map((row) => '<li>' + mark(book, tool.marks[ROWS.indexOf(row)]) + ' ' + esc(book.rows[row]) + '</li>')
				.join('');
			const sources = tool.sources.length
				? '<p class="vs-sources">' +
					esc(book.sources.replace('{date}', date)) +
					': ' +
					tool.sources
						.map(
							(url) =>
								'<a href="' +
								esc(url) +
								'" rel="noopener nofollow" target="_blank">' +
								esc(url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')) +
								'</a>'
						)
						.join(' · ') +
					'</p>'
				: '';
			return (
				'<article class="vs-card' +
				(tool.id === 'us' ? ' vs-card-us' : '') +
				'" id="vs-' +
				tool.id +
				'"><h3>' +
				esc(tool.name) +
				(tool.id === 'us' ? ' <small>' + esc(book.ours) + '</small>' : '') +
				'</h3>' +
				'<p class="vs-kind">' +
				esc(copy.kind) +
				'</p><p>' +
				esc(copy.summary) +
				'</p>' +
				(covered ? '<ul class="vs-covered">' + covered + '</ul>' : '') +
				'<p class="vs-price"><b>' +
				esc(book.price) +
				':</b> ' +
				esc(copy.price) +
				'</p>' +
				sources +
				'</article>'
			);
		}).join('');
		root.innerHTML =
			'<nav class="vs-langs" aria-label="' +
			esc(book.lang) +
			'">' +
			langs +
			'</nav>' +
			'<h1>' +
			esc(book.title) +
			'</h1><p>' +
			esc(book.intro.replace('{date}', date)) +
			'</p>' +
			'<h2 id="vs-glance">' +
			esc(book.glance) +
			'</h2>' +
			'<div class="vs-scroll"><table class="vs-table"><caption>' +
			esc(book.caption) +
			'</caption><thead>' +
			head +
			'</thead><tbody>' +
			body +
			'</tbody></table></div>' +
			'<ul class="vs-legend">' +
			legend +
			'</ul>' +
			'<h2 id="vs-details">' +
			esc(book.details) +
			'</h2>' +
			cards +
			'<p class="vs-note">' +
			esc(book.note) +
			'</p>' +
			'<p><a class="vs-cta" href="' +
			(lang === 'en' ? 'qa-review.html' : 'qa-review-' + lang + '.html') +
			'">' +
			esc(book.cta) +
			'</a></p>';
		if (root.querySelectorAll) {
			root.querySelectorAll('.vs-langs a').forEach((link) => {
				link.addEventListener('click', () => {
					if (window.SiteAnalytics)
						window.SiteAnalytics.trackEvent('qa_review_vs_lang', 'URL Review', link.getAttribute('lang') || '');
				});
			});
		}
		const cta = root.querySelector ? root.querySelector('.vs-cta') : null;
		if (cta) {
			cta.addEventListener('click', () => {
				if (window.SiteAnalytics) window.SiteAnalytics.trackEvent('qa_review_vs_cta', 'URL Review', lang);
			});
		}
		document.querySelectorAll('[data-vs-back]').forEach((link) => {
			link.href = lang === 'en' ? 'qa-review.html' : 'qa-review-' + lang + '.html';
		});
	}

	window.QAReviewVs = { CHECKED, LANGS, ROWS, TOOLS, COPY, pickLang };
	if (document.getElementById('vs')) render(pickLang());
	const year = document.getElementById('vs-year');
	if (year) year.textContent = String(new Date().getFullYear());
})();
