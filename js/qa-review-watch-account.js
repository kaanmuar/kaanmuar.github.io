/* Account page: schedule daily/weekly re-reviews (#1135). Wires /account/watch and /account/watch/set. */
(function () {
	const COPY = {
		en: {
			title: 'Watch a site',
			intro:
				'Re-review a site on a daily or weekly cadence. You get one email only when the new run is worse than the last. Free MVP: up to three sites.',
			host: 'Site host',
			cadence: 'Cadence',
			daily: 'Daily',
			weekly: 'Weekly',
			add: 'Watch this site',
			saving: 'Saving…',
			list: 'Your watches',
			none: 'No watches yet. Add a public host above.',
			on: 'On',
			off: 'Off',
			turnOn: 'Turn on',
			turnOff: 'Turn off',
			lastRun: 'Last run',
			nextRun: 'Next due',
			lastAlert: 'Last alert',
			never: 'Never',
			plan: 'Plan',
			cap: 'You can watch up to {n} sites.',
			priceTbd: 'Pricing for watches is still free while we learn.',
			bad: 'Enter a public host name, such as shop.example.com.',
			failed: 'That did not work. Try again in a moment.',
			saved: 'Watch saved.',
			disabled: 'Watch turned off.',
			capHit: 'You already watch the maximum number of sites.',
			waitTitle: 'Need more than three sites?',
			waitIntro:
				'The free plan watches up to three sites. Pick the size you would want and join the waitlist. Nothing is charged and no plan is being sold yet.',
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} sites · Est.',
			tierCustom: 'Custom size · Est.',
			tierNote: 'Preview tiers. Sizes and pricing are estimates and may change.',
			alertPref: 'Alerts',
			alertEmail: 'Email',
			alertSlack: 'Slack (later)',
			alertRules: 'Alert when',
			alertMin: 'Minimum',
			alertMinRisk: 'Risk or fail',
			alertMinFail: 'Fail only',
			catSecrets: 'Secrets',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Payment scripts',
			catScore: 'Score drops',
			join: 'Join waitlist',
			joining: 'Joining…',
			joined: 'You are on the waitlist. We will email you when this opens. You were not charged.',
			joinFailed: 'The waitlist did not save. Try again in a moment.',
			close: 'Close',
		},
		es: {
			title: 'Vigilar un sitio',
			intro:
				'Revisa un sitio cada día o cada semana. Solo te llega un correo cuando la nueva pasada es peor que la anterior. MVP gratis: hasta tres sitios.',
			host: 'Host del sitio',
			cadence: 'Cadencia',
			daily: 'Diaria',
			weekly: 'Semanal',
			add: 'Vigilar este sitio',
			saving: 'Guardando…',
			list: 'Tus vigilancias',
			none: 'Aún no hay vigilancias. Añade un host público arriba.',
			on: 'Activa',
			off: 'Apagada',
			turnOn: 'Activar',
			turnOff: 'Apagar',
			lastRun: 'Última pasada',
			nextRun: 'Próxima',
			lastAlert: 'Última alerta',
			never: 'Nunca',
			plan: 'Plan',
			cap: 'Puedes vigilar hasta {n} sitios.',
			priceTbd: 'El precio de las vigilancias sigue gratis mientras aprendemos.',
			bad: 'Escribe un host público, por ejemplo shop.example.com.',
			failed: 'No funcionó. Inténtalo de nuevo en un momento.',
			saved: 'Vigilancia guardada.',
			disabled: 'Vigilancia apagada.',
			capHit: 'Ya vigilas el máximo de sitios.',
			waitTitle: '¿Necesitas más de tres sitios?',
			waitIntro:
				'El plan gratis vigila hasta tres sitios. Elige el tamaño que querrías y únete a la lista de espera. No se cobra nada y aún no se vende ningún plan.',
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} sitios · Est.',
			tierCustom: 'Tamaño a medida · Est.',
			tierNote: 'Niveles de vista previa. Los tamaños y precios son estimados y pueden cambiar.',
			alertPref: 'Alertas',
			alertEmail: 'Correo',
			alertSlack: 'Slack (más adelante)',
			alertRules: 'Alertar cuando',
			alertMin: 'Mínimo',
			alertMinRisk: 'Riesgo o fallo',
			alertMinFail: 'Solo fallo',
			catSecrets: 'Secretos',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Scripts de pago',
			catScore: 'Bajadas de puntuación',
			join: 'Unirme a la lista de espera',
			joining: 'Uniendo…',
			joined: 'Estás en la lista de espera. Te escribiremos cuando se abra. No se te cobró nada.',
			joinFailed: 'No se guardó la lista de espera. Inténtalo de nuevo en un momento.',
			close: 'Cerrar',
		},
		pt: {
			title: 'Vigiar um site',
			intro:
				'Reveja um site diária ou semanalmente. Você recebe um e-mail só quando a nova execução é pior que a anterior. MVP grátis: até três sites.',
			host: 'Host do site',
			cadence: 'Cadência',
			daily: 'Diária',
			weekly: 'Semanal',
			add: 'Vigiar este site',
			saving: 'Salvando…',
			list: 'Suas vigílias',
			none: 'Nenhuma vigília ainda. Adicione um host público acima.',
			on: 'Ligada',
			off: 'Desligada',
			turnOn: 'Ligar',
			turnOff: 'Desligar',
			lastRun: 'Última execução',
			nextRun: 'Próxima',
			lastAlert: 'Último alerta',
			never: 'Nunca',
			plan: 'Plano',
			cap: 'Você pode vigiar até {n} sites.',
			priceTbd: 'O preço das vigílias ainda é grátis enquanto aprendemos.',
			bad: 'Digite um host público, como shop.example.com.',
			failed: 'Não funcionou. Tente de novo em instantes.',
			saved: 'Vigília salva.',
			disabled: 'Vigília desligada.',
			capHit: 'Você já vigia o máximo de sites.',
			waitTitle: 'Precisa de mais de três sites?',
			waitIntro:
				'O plano grátis vigia até três sites. Escolha o tamanho que gostaria e entre na lista de espera. Nada é cobrado e nenhum plano está à venda ainda.',
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} sites · Est.',
			tierCustom: 'Tamanho sob medida · Est.',
			tierNote: 'Níveis de prévia. Tamanhos e preços são estimativas e podem mudar.',
			alertPref: 'Alertas',
			alertEmail: 'E-mail',
			alertSlack: 'Slack (em breve)',
			alertRules: 'Alertar quando',
			alertMin: 'Mínimo',
			alertMinRisk: 'Risco ou falha',
			alertMinFail: 'Só falha',
			catSecrets: 'Segredos',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Scripts de pagamento',
			catScore: 'Quedas de pontuação',
			join: 'Entrar na lista de espera',
			joining: 'Entrando…',
			joined: 'Você está na lista de espera. Avisaremos por e-mail quando abrir. Nada foi cobrado.',
			joinFailed: 'A lista de espera não foi salva. Tente de novo em instantes.',
			close: 'Fechar',
		},
		de: {
			title: 'Eine Site beobachten',
			intro:
				'Prüfen Sie eine Site täglich oder wöchentlich neu. Sie bekommen eine Mail nur, wenn der neue Lauf schlechter ist als der letzte. Kostenloses MVP: bis zu drei Sites.',
			host: 'Site-Host',
			cadence: 'Takt',
			daily: 'Täglich',
			weekly: 'Wöchentlich',
			add: 'Diese Site beobachten',
			saving: 'Speichern…',
			list: 'Ihre Beobachtungen',
			none: 'Noch keine Beobachtungen. Oben einen öffentlichen Host eintragen.',
			on: 'An',
			off: 'Aus',
			turnOn: 'Einschalten',
			turnOff: 'Ausschalten',
			lastRun: 'Letzter Lauf',
			nextRun: 'Als Nächstes',
			lastAlert: 'Letzte Warnung',
			never: 'Nie',
			plan: 'Plan',
			cap: 'Sie können bis zu {n} Sites beobachten.',
			priceTbd: 'Beobachtungen sind vorerst kostenlos, während wir lernen.',
			bad: 'Geben Sie einen öffentlichen Host ein, z. B. shop.example.com.',
			failed: 'Das hat nicht geklappt. Bitte gleich noch einmal versuchen.',
			saved: 'Beobachtung gespeichert.',
			disabled: 'Beobachtung ausgeschaltet.',
			capHit: 'Sie beobachten bereits die Höchstzahl an Sites.',
			waitTitle: 'Mehr als drei Sites nötig?',
			waitIntro:
				'Der kostenlose Plan beobachtet bis zu drei Sites. Wählen Sie die gewünschte Größe und tragen Sie sich in die Warteliste ein. Es wird nichts berechnet und noch kein Tarif verkauft.',
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} Sites · ca.',
			tierCustom: 'Individuelle Größe · ca.',
			tierNote: 'Vorschau-Stufen. Größen und Preise sind Schätzungen und können sich ändern.',
			alertPref: 'Benachrichtigungen',
			alertEmail: 'E-Mail',
			alertSlack: 'Slack (später)',
			alertRules: 'Alarm bei',
			alertMin: 'Minimum',
			alertMinRisk: 'Risiko oder Fail',
			alertMinFail: 'Nur Fail',
			catSecrets: 'Geheimnisse',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Zahlungsskripte',
			catScore: 'Score-Abfall',
			join: 'Auf die Warteliste',
			joining: 'Wird eingetragen…',
			joined: 'Sie stehen auf der Warteliste. Wir melden uns per E-Mail, sobald es startet. Es wurde nichts berechnet.',
			joinFailed: 'Die Warteliste wurde nicht gespeichert. Versuchen Sie es gleich noch einmal.',
			close: 'Schließen',
		},
		fr: {
			title: 'Surveiller un site',
			intro:
				'Recontrôlez un site chaque jour ou chaque semaine. Un e-mail seulement si le nouveau passage est pire que le précédent. MVP gratuit : jusqu’à trois sites.',
			host: 'Hôte du site',
			cadence: 'Cadence',
			daily: 'Quotidienne',
			weekly: 'Hebdomadaire',
			add: 'Surveiller ce site',
			saving: 'Enregistrement…',
			list: 'Vos surveillances',
			none: 'Aucune surveillance pour l’instant. Ajoutez un hôte public ci-dessus.',
			on: 'Active',
			off: 'Arrêtée',
			turnOn: 'Activer',
			turnOff: 'Arrêter',
			lastRun: 'Dernier passage',
			nextRun: 'Prochaine',
			lastAlert: 'Dernière alerte',
			never: 'Jamais',
			plan: 'Offre',
			cap: 'Vous pouvez surveiller jusqu’à {n} sites.',
			priceTbd: 'La surveillance reste gratuite le temps d’apprendre.',
			bad: 'Entrez un hôte public, par exemple shop.example.com.',
			failed: 'Échec. Réessayez dans un instant.',
			saved: 'Surveillance enregistrée.',
			disabled: 'Surveillance arrêtée.',
			capHit: 'Vous surveillez déjà le maximum de sites.',
			waitTitle: 'Besoin de plus de trois sites ?',
			waitIntro:
				"Le forfait gratuit surveille jusqu'à trois sites. Choisissez la taille souhaitée et rejoignez la liste d'attente. Rien n'est facturé et aucun forfait n'est encore vendu.",
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} sites · est.',
			tierCustom: 'Taille sur mesure · est.',
			tierNote: 'Niveaux en aperçu. Les tailles et les prix sont des estimations et peuvent changer.',
			alertPref: 'Alertes',
			alertEmail: 'E-mail',
			alertSlack: 'Slack (plus tard)',
			alertRules: 'Alerter si',
			alertMin: 'Minimum',
			alertMinRisk: 'Risque ou échec',
			alertMinFail: 'Échec seulement',
			catSecrets: 'Secrets',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Scripts de paiement',
			catScore: 'Baisse de score',
			join: "Rejoindre la liste d'attente",
			joining: 'Inscription…',
			joined: "Vous êtes sur la liste d'attente. Nous vous écrirons à l'ouverture. Rien n'a été facturé.",
			joinFailed: "La liste d'attente n'a pas été enregistrée. Réessayez dans un instant.",
			close: 'Fermer',
		},
		it: {
			title: 'Controlla un sito',
			intro:
				'Riesamina un sito ogni giorno o ogni settimana. Ricevi una mail solo quando la nuova corsa è peggiore della precedente. MVP gratis: fino a tre siti.',
			host: 'Host del sito',
			cadence: 'Cadenza',
			daily: 'Giornaliera',
			weekly: 'Settimanale',
			add: 'Controlla questo sito',
			saving: 'Salvataggio…',
			list: 'I tuoi controlli',
			none: 'Nessun controllo ancora. Aggiungi un host pubblico sopra.',
			on: 'Attivo',
			off: 'Spento',
			turnOn: 'Attiva',
			turnOff: 'Spegni',
			lastRun: 'Ultima corsa',
			nextRun: 'Prossima',
			lastAlert: 'Ultimo avviso',
			never: 'Mai',
			plan: 'Piano',
			cap: 'Puoi controllare fino a {n} siti.',
			priceTbd: 'I controlli restano gratis mentre impariamo.',
			bad: 'Inserisci un host pubblico, ad esempio shop.example.com.',
			failed: 'Non ha funzionato. Riprova tra un momento.',
			saved: 'Controllo salvato.',
			disabled: 'Controllo spento.',
			capHit: 'Controlli già il numero massimo di siti.',
			waitTitle: 'Ti servono più di tre siti?',
			waitIntro:
				"Il piano gratuito controlla fino a tre siti. Scegli la dimensione che vorresti e unisciti alla lista d'attesa. Non viene addebitato nulla e nessun piano è ancora in vendita.",
			tierStarter: 'Starter',
			tierGrowth: 'Growth',
			tierAgency: 'Agency',
			tierSites: '{n} siti · stima',
			tierCustom: 'Dimensione su misura · stima',
			tierNote: 'Livelli di anteprima. Dimensioni e prezzi sono stime e possono cambiare.',
			alertPref: 'Avvisi',
			alertEmail: 'Email',
			alertSlack: 'Slack (in futuro)',
			alertRules: 'Avvisa per',
			alertMin: 'Minimo',
			alertMinRisk: 'Rischio o fail',
			alertMinFail: 'Solo fail',
			catSecrets: 'Segreti',
			catTakeover: 'Takeover',
			catTls: 'TLS',
			catPayment: 'Script di pagamento',
			catScore: 'Calo di punteggio',
			join: "Unisciti alla lista d'attesa",
			joining: 'Iscrizione…',
			joined: "Sei nella lista d'attesa. Ti scriveremo quando si apre. Non è stato addebitato nulla.",
			joinFailed: "La lista d'attesa non è stata salvata. Riprova tra poco.",
			close: 'Chiudi',
		},
	};

	const section = document.getElementById('watch');
	if (!section || !window.ReviewAuth) return;

	let copy = COPY.en;
	let lang = 'en';
	let plan = null;
	const $ = (id) => document.getElementById(id);
	const hostEl = $('watch-host');
	const cadenceEl = $('watch-cadence');
	const statusEl = $('watch-status');
	const listEl = $('watch-list');
	const noneEl = $('watch-none');
	const planEl = $('watch-plan');
	const addBtn = $('watch-add');

	function paint() {
		section.lang = lang;
		section.querySelectorAll('[data-copy]').forEach((el) => {
			const key = el.getAttribute('data-copy');
			if (!key || key === 'cap') return;
			el.textContent = copy[key] || '';
		});
		if (cadenceEl) {
			cadenceEl.querySelectorAll('option').forEach((opt) => {
				if (opt.value === 'daily') opt.textContent = copy.daily;
				if (opt.value === 'weekly') opt.textContent = copy.weekly;
			});
		}
		paintPlan(plan);
	}

	function say(message, tone) {
		statusEl.textContent = message || '';
		statusEl.classList.toggle('bad', tone === 'bad');
		statusEl.classList.toggle('ok', tone === 'ok');
	}

	function when(iso) {
		if (!iso) return copy.never;
		const t = Date.parse(iso);
		if (!t) return copy.never;
		try {
			return new Date(t).toLocaleString(lang);
		} catch (error) {
			return new Date(t).toISOString();
		}
	}

	function paintPlan(next) {
		plan = next || null;
		if (!planEl) return;
		if (!plan) {
			planEl.textContent = '';
			return;
		}
		const bits = [copy.plan + ': ' + (plan.plan || 'mvp-free')];
		if (plan.cap) bits.push(copy.cap.replace('{n}', String(plan.cap)));
		if (plan.priceTbd) bits.push(copy.priceTbd);
		planEl.textContent = bits.join(' · ');
	}

	function paintList(watches) {
		listEl.replaceChildren();
		const rows = Array.isArray(watches) ? watches.slice() : [];
		rows.sort((a, b) => String(a.host || '').localeCompare(String(b.host || '')));
		noneEl.hidden = rows.length > 0;
		rows.forEach((row) => {
			const li = document.createElement('li');
			li.dataset.host = row.host || '';
			const head = document.createElement('div');
			head.className = 'watch-row-head';
			const strong = document.createElement('strong');
			strong.textContent = row.host || '';
			const badge = document.createElement('span');
			badge.className = 'watch-badge' + (row.enabled ? ' ok' : '');
			badge.textContent = row.enabled ? copy.on : copy.off;
			head.append(strong, badge);
			const meta = document.createElement('p');
			meta.className = 'muted small';
			meta.textContent =
				(row.cadence === 'daily' ? copy.daily : copy.weekly) +
				' · ' +
				copy.lastRun +
				' ' +
				when(row.lastRunAt) +
				' · ' +
				copy.nextRun +
				' ' +
				when(row.nextRunAt) +
				(row.lastAlertAt ? ' · ' + copy.lastAlert + ' ' + when(row.lastAlertAt) : '');
			const actions = document.createElement('div');
			actions.className = 'watch-actions';
			const cadence = document.createElement('select');
			cadence.setAttribute('aria-label', copy.cadence);
			['daily', 'weekly'].forEach((value) => {
				const opt = document.createElement('option');
				opt.value = value;
				opt.textContent = value === 'daily' ? copy.daily : copy.weekly;
				if (row.cadence === value) opt.selected = true;
				cadence.appendChild(opt);
			});
			const rules = document.createElement('div');
			rules.className = 'watch-alert-rules muted small';
			const rulesLabel = document.createElement('span');
			rulesLabel.textContent = copy.alertRules + ': ';
			rules.appendChild(rulesLabel);
			const CAT_KEYS = [
				['secrets', 'catSecrets'],
				['takeover', 'catTakeover'],
				['tls', 'catTls'],
				['payment', 'catPayment'],
				['score', 'catScore'],
			];
			const currentCats = Array.isArray(row.alertCategories) ? row.alertCategories.slice() : CAT_KEYS.map((c) => c[0]);
			const boxes = [];
			CAT_KEYS.forEach(([id, labelKey]) => {
				const lab = document.createElement('label');
				lab.className = 'watch-alert-cat';
				const box = document.createElement('input');
				box.type = 'checkbox';
				box.value = id;
				box.checked = currentCats.indexOf(id) !== -1;
				boxes.push(box);
				lab.append(box, document.createTextNode(' ' + (copy[labelKey] || id)));
				rules.appendChild(lab);
			});
			const minSel = document.createElement('select');
			minSel.setAttribute('aria-label', copy.alertMin);
			[
				['risk', copy.alertMinRisk],
				['fail', copy.alertMinFail],
			].forEach(([value, label]) => {
				const opt = document.createElement('option');
				opt.value = value;
				opt.textContent = label;
				if ((row.alertMinVerdict || 'risk') === value) opt.selected = true;
				minSel.appendChild(opt);
			});
			const selectedCats = () => {
				const picked = boxes.filter((b) => b.checked).map((b) => b.value);
				return picked.length ? picked : ['secrets', 'takeover', 'tls', 'payment', 'score'];
			};
			const saveRules = () =>
				setWatch(row.host, {
					cadence: cadence.value || row.cadence || 'weekly',
					enabled: row.enabled !== false,
					alertCategories: selectedCats(),
					alertMinVerdict: minSel.value,
				});
			cadence.addEventListener('change', saveRules);
			boxes.forEach((box) => box.addEventListener('change', saveRules));
			minSel.addEventListener('change', saveRules);
			rules.appendChild(minSel);
			const toggle = document.createElement('button');
			toggle.type = 'button';
			toggle.className = 'btn btn-ghost';
			toggle.textContent = row.enabled ? copy.turnOff : copy.turnOn;
			toggle.addEventListener('click', () =>
				setWatch(row.host, {
					cadence: cadence.value || row.cadence || 'weekly',
					enabled: !row.enabled,
					alertCategories: selectedCats(),
					alertMinVerdict: minSel.value,
				})
			);
			actions.append(cadence, toggle);
			li.append(head, meta, rules, actions);
			listEl.appendChild(li);
		});
	}

	async function call(path, extra) {
		if (typeof window.account !== 'function') {
			say(copy.failed, 'bad');
			return null;
		}
		let response;
		try {
			response = await window.account(path, extra || {});
		} catch (error) {
			say(copy.failed, 'bad');
			return null;
		}
		if (window.signedOut(response)) return null;
		const data = await response.json().catch(() => ({}));
		if (!response.ok) {
			say(data.error || (response.status === 402 ? copy.capHit : copy.failed), 'bad');
			if (response.status === 402 && path === '/account/watch/set') openWaitlist();
			return null;
		}
		return data;
	}

	// Free cap reached (#4795): preview tiers + waitlist. Stores interest only; nothing is billed.
	const TIERS = [
		{ id: 'starter', cap: 5, name: 'tierStarter' },
		{ id: 'growth', cap: 20, name: 'tierGrowth' },
		{ id: 'agency', cap: 0, name: 'tierAgency' },
	];

	function openWaitlist() {
		if ($('watch-waitlist')) return;
		const opener = document.activeElement;
		const overlay = document.createElement('div');
		overlay.id = 'watch-waitlist';
		overlay.className = 'watch-modal';
		overlay.lang = lang;
		const box = document.createElement('div');
		box.className = 'watch-modal-box';
		box.setAttribute('role', 'dialog');
		box.setAttribute('aria-modal', 'true');
		box.setAttribute('aria-labelledby', 'watch-waitlist-title');
		const title = document.createElement('h3');
		title.id = 'watch-waitlist-title';
		title.textContent = copy.waitTitle;
		const intro = document.createElement('p');
		intro.className = 'muted';
		intro.textContent = copy.waitIntro;
		const tiers = document.createElement('div');
		tiers.className = 'watch-tiers';
		TIERS.forEach((tier, i) => {
			const label = document.createElement('label');
			label.className = 'watch-tier';
			const input = document.createElement('input');
			input.type = 'radio';
			input.name = 'watch-tier';
			input.value = tier.id;
			input.checked = i === 0;
			const name = document.createElement('strong');
			name.textContent = copy[tier.name];
			const size = document.createElement('span');
			size.className = 'muted small';
			size.textContent = tier.cap ? copy.tierSites.replace('{n}', String(tier.cap)) : copy.tierCustom;
			label.append(input, name, size);
			tiers.appendChild(label);
		});
		const note = document.createElement('p');
		note.className = 'muted small';
		note.textContent = copy.tierNote;
		const prefs = document.createElement('div');
		prefs.className = 'watch-actions';
		const makeSelect = (label, options) => {
			const select = document.createElement('select');
			select.setAttribute('aria-label', label);
			options.forEach(([value, text]) => {
				const opt = document.createElement('option');
				opt.value = value;
				opt.textContent = text;
				select.appendChild(opt);
			});
			return select;
		};
		const cadencePick = makeSelect(copy.cadence, [
			['weekly', copy.weekly],
			['daily', copy.daily],
		]);
		cadencePick.value = cadenceEl && cadenceEl.value === 'daily' ? 'daily' : 'weekly';
		const alertPick = makeSelect(copy.alertPref, [
			['email', copy.alertEmail],
			['slack-later', copy.alertSlack],
		]);
		prefs.append(cadencePick, alertPick);
		const result = document.createElement('p');
		result.setAttribute('role', 'status');
		const buttons = document.createElement('div');
		buttons.className = 'watch-actions';
		const join = document.createElement('button');
		join.type = 'button';
		join.className = 'btn';
		join.textContent = copy.join;
		const close = document.createElement('button');
		close.type = 'button';
		close.className = 'btn btn-ghost';
		close.textContent = copy.close;
		buttons.append(join, close);
		box.append(title, intro, tiers, note, prefs, result, buttons);
		overlay.appendChild(box);
		document.body.appendChild(overlay);

		const shut = () => {
			document.removeEventListener('keydown', onKey);
			overlay.remove();
			if (opener && typeof opener.focus === 'function') opener.focus();
		};
		const onKey = (event) => {
			if (event.key === 'Escape') shut();
		};
		document.addEventListener('keydown', onKey);
		close.addEventListener('click', shut);
		overlay.addEventListener('click', (event) => {
			if (event.target === overlay) shut();
		});
		join.addEventListener('click', async () => {
			const picked = TIERS.find((tier) => tier.id === (box.querySelector('input:checked') || {}).value) || TIERS[0];
			join.disabled = true;
			result.textContent = copy.joining;
			result.className = '';
			let ok = false;
			try {
				const response = await window.account('/account/watch/interest', {
					requestedTier: picked.id,
					requestedCap: picked.cap,
					cadencePref: cadencePick.value,
					alertPref: alertPick.value,
					lang,
				});
				ok = !!response && response.ok;
			} catch (error) {
				ok = false;
			}
			result.textContent = ok ? copy.joined : copy.joinFailed;
			result.className = ok ? 'ok' : 'bad';
			join.disabled = ok;
			if (ok && window.SiteAnalytics) SiteAnalytics.trackEvent('qa_review_watch_waitlist', 'URL Review', picked.id);
		});
		join.focus();
	}

	async function load() {
		say('');
		const data = await call('/account/watch', {});
		if (!data) return;
		paintPlan(data.plan);
		paintList(data.watches);
	}

	async function setWatch(host, patch) {
		const bare = String(host || '').trim();
		if (!bare) {
			say(copy.bad, 'bad');
			hostEl && hostEl.focus();
			return;
		}
		addBtn.disabled = true;
		say(copy.saving);
		try {
			const body = Object.assign(
				{
					host: bare,
					cadence: (patch && patch.cadence) || cadenceEl.value || 'weekly',
					enabled: patch && patch.enabled === false ? false : true,
					lang,
				},
				patch || {}
			);
			const data = await call('/account/watch/set', body);
			if (!data) return;
			const note = body.enabled === false ? copy.disabled : copy.saved;
			if (window.SiteAnalytics) {
				SiteAnalytics.trackEvent(
					'qa_review_account_watch',
					'URL Review',
					body.enabled === false ? 'off' : body.cadence || 'on'
				);
			}
			if (
				window.ProductEvents &&
				typeof ProductEvents.monitorScheduleEnabled === 'function' &&
				body.enabled !== false
			) {
				try {
					ProductEvents.monitorScheduleEnabled({ host: bare, cadence: body.cadence });
				} catch (error) {
					/* optional */
				}
			}
			await load();
			say(note, 'ok');
		} finally {
			addBtn.disabled = false;
		}
	}

	addBtn.addEventListener('click', () => setWatch(hostEl.value, { cadence: cadenceEl.value, enabled: true }));
	hostEl.addEventListener('keydown', (event) => {
		if (event.key === 'Enter') {
			event.preventDefault();
			setWatch(hostEl.value, { cadence: cadenceEl.value, enabled: true });
		}
	});

	window.ReviewAuth.onChange(async (signed) => {
		section.hidden = !signed;
		if (!signed) return;
		await load();
		if (location.hash === '#watch') section.scrollIntoView();
	});

	paint();
	if (window.SiteI18n) {
		SiteI18n.resolve().then((resolved) => {
			const code = String(resolved || 'en').slice(0, 2);
			lang = COPY[code] ? code : 'en';
			copy = COPY[lang] || COPY.en;
			paint();
		});
	}
})();
