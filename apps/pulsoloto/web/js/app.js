(function () {
	'use strict';

	const ONBOARD_KEY = 'pl.onboard.v1';
	const DELETE_KEY = 'pl.deleteRequest.v1';

	const state = {
		route: 'splash',
		combo: null,
		ppm: 72,
		tickets: JSON.parse(localStorage.getItem('pl.tickets.v1') || '[]'),
		ticketFilterLottery: 'all',
		genLotteryId: 'baloto',
		matchTicketIndex: null,
	};

	const $ = (sel, root = document) => root.querySelector(sel);
	const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

	const GATE_ROUTES = [
		'splash',
		'explain',
		'age',
		'blocked',
		'geo-warn',
		'onboard-auth',
		'paywall',
		'rg-tips',
		'rg-paused',
		'incidence-down',
	];

	const MAIN_SCREEN_ROUTES = ['home', 'hub', 'gen', 'tickets', 'profile', 'alerts'];

	function toast(msg) {
		const el = $('#toast');
		el.textContent = msg;
		el.classList.add('on');
		setTimeout(() => el.classList.remove('on'), 2200);
	}

	function onboardingDone() {
		try {
			return !!JSON.parse(localStorage.getItem(ONBOARD_KEY) || 'null')?.completed;
		} catch {
			return false;
		}
	}

	function markOnboardingDone() {
		localStorage.setItem(ONBOARD_KEY, JSON.stringify({ completed: true, at: new Date().toISOString() }));
	}

	function continueAfterGeo() {
		if (!onboardingDone()) show('onboard-auth');
		else show('home');
	}

	function continueAfterAge() {
		if (PulsoGeo.needsWarning()) show('geo-warn');
		else continueAfterGeo();
	}

	function prefillRegDob() {
		const age = PulsoAge.load();
		const el = $('#reg-dob-year');
		if (el && age?.dobYear) el.value = String(age.dobYear);
	}

	function openModal(id) {
		const dlg = document.getElementById(id);
		const backdrop = $('#modal-backdrop');
		if (!dlg) return;
		closeModals();
		if (backdrop) backdrop.hidden = false;
		if (typeof dlg.showModal === 'function') dlg.showModal();
		else dlg.setAttribute('open', '');
	}

	function closeModals() {
		$$('.modal').forEach((d) => {
			if (typeof d.close === 'function' && d.open) d.close();
			d.removeAttribute('open');
		});
		const backdrop = $('#modal-backdrop');
		if (backdrop) backdrop.hidden = true;
		$('#reg-err').textContent = '';
		$('#login-err').textContent = '';
	}

	function syncIncidenceBanner() {
		const el = $('#incidence-banner');
		if (!el) return;
		const showBanner = PulsoIncidence.isKillOn() && MAIN_SCREEN_ROUTES.includes(state.route);
		el.hidden = !showBanner;
		if (showBanner) el.textContent = PulsoIncidence.bannerMessage();
	}

	function syncAlertsBadge() {
		const badge = $('#alerts-badge');
		if (!badge) return;
		const n = PulsoAlerts.unreadCount();
		badge.hidden = n < 1;
	}

	function show(route) {
		state.route = route;
		$$('.screen').forEach((s) => s.classList.toggle('on', s.dataset.route === route));
		$$('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.nav === route));
		const hideNav = GATE_ROUTES.includes(route) || route === 'ticket' || route === 'match';
		$('#nav').style.display = hideNav ? 'none' : 'grid';
		location.hash = route;
		if (route === 'gen') renderGen();
		if (route === 'ticket') renderTicket();
		if (route === 'tickets') renderTickets();
		if (route === 'hub') renderHub();
		if (route === 'ocr') renderOcr();
		if (route === 'match') renderMatch();
		if (route === 'profile') renderProfile();
		if (route === 'alerts') renderAlerts();
		if (route === 'rg-paused') renderRgPaused();
		if (route === 'incidence-down') renderIncidenceDown();
		if (route === 'onboard-auth') prefillRegDob();
		syncIncidenceBanner();
		syncAlertsBadge();
	}

	function hb() {
		return `<svg viewBox="0 0 40 16" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="0,8 6,8 9,3 13,13 17,5 21,11 24,8 40,8"/></svg>`;
	}

	function wordmark() {
		return `<div class="wordmark" aria-label="PulsoLoto"><span class="a">PULSO</span>${hb()}<span class="b">LOTO</span></div>`;
	}

	function tierLabel(tier) {
		if (tier === 'pro') return 'Pulso Pro (demo local)';
		return tier === 'registered' ? 'Cuenta registrada' : 'Invitado (local)';
	}

	function formatCop(n) {
		if (n == null) return '';
		return '$' + Number(n).toLocaleString('es-CO');
	}

	function renderRgPaused() {
		const el = $('#rg-pause-until');
		if (!el) return;
		const ms = PulsoRG.pauseRemainingMs();
		if (ms > 0) {
			const until = new Date(Date.now() + ms);
			el.textContent = 'Hasta: ' + until.toLocaleString('es-CO');
		} else el.textContent = '';
	}

	function guardGenerate() {
		if (PulsoIncidence.blocksGenerate()) {
			renderIncidenceDown();
			show('incidence-down');
			return false;
		}
		if (PulsoRG.blocksGenerate()) {
			renderRgPaused();
			show('rg-paused');
			return false;
		}
		return true;
	}

	function renderIncidenceDown() {
		const el = $('#incidence-down-copy');
		if (el) el.textContent = PulsoIncidence.bannerMessage();
	}

	function openTicketByIndex(idx) {
		const i = Number(idx);
		if (!state.tickets[i]) {
			show('tickets');
			return;
		}
		state.combo = state.tickets[i];
		state.matchTicketIndex = i;
		show('ticket');
	}

	function categoryLabel(cat) {
		return PulsoAlerts.CATEGORY_LABELS[cat] || cat;
	}

	function renderAlerts() {
		PulsoAlerts.ensure();
		const list = $('#alerts-list');
		const empty = $('#alerts-empty');
		if (!list) return;
		const rows = PulsoAlerts.listVisible();
		if (empty) empty.hidden = rows.length > 0;
		if (!rows.length) {
			list.innerHTML = '';
			return;
		}
		list.innerHTML = rows
			.map(
				(a) => `<button type="button" class="alert-row${a.read ? '' : ' unread'}" data-alert-id="${a.id}">
        <span class="eyebrow" style="margin:0">${categoryLabel(a.category)}</span>
        <strong>${a.title}</strong>
        <p class="sub" style="margin:4px 0 0">${a.body}</p>
        <p class="alert-meta">${new Date(a.at).toLocaleString('es-CO')}${a.read ? ' · Leída' : ''}</p>
      </button>`
			)
			.join('');
	}

	function renderNotifPrefs() {
		if (typeof PulsoPush !== 'undefined') PulsoPush.syncCategoryPrefsFromAlerts();
		$$('[data-alert-mute]').forEach((input) => {
			const cat = input.dataset.alertMute;
			input.checked = PulsoAlerts.isCategoryMuted(cat);
		});
		const pushStatus = $('#push-permission-status');
		if (pushStatus && typeof PulsoPush !== 'undefined') {
			const p = PulsoPush.permissionStatus();
			const token = PulsoPush.get().fcmToken;
			if (p === 'granted' && token) {
				pushStatus.textContent = 'Push demo activo · token stub ' + token.slice(0, 16) + '…';
			} else if (p === 'denied') {
				pushStatus.textContent = 'Permiso push denegado en el navegador.';
			} else {
				pushStatus.textContent = 'Sin permiso push aún.';
			}
		}
	}

	function processPushQueue(autoDeepLink) {
		if (typeof PulsoPush === 'undefined') return;
		const res = PulsoPush.processQueue({
			openTicketIndex: openTicketByIndex,
			navigate: (route) => show(route),
			autoDeepLinkLast: !!autoDeepLink,
		});
		if (res.ingested.length) {
			syncAlertsBadge();
			if (state.route === 'alerts') renderAlerts();
		}
		return res;
	}

	function renderProfile() {
		const s = PulsoAuth.session();
		const emailEl = $('#profile-email');
		const tierEl = $('#profile-tier');
		const logoutBtn = $('#btn-profile-logout');
		const loginBtn = $('#btn-profile-login');
		const delStatus = $('#profile-delete-status');
		if (!emailEl) return;

		const planPro = PulsoPlans.isPro();
		if (planPro || s.tier === 'pro') {
			emailEl.textContent = s.email || 'Cuenta Pro';
			tierEl.textContent = tierLabel('pro');
			logoutBtn.style.display = '';
			loginBtn.style.display = 'none';
		} else if (s.tier === 'registered' && s.email) {
			emailEl.textContent = s.email;
			tierEl.textContent = tierLabel('registered');
			logoutBtn.style.display = '';
			loginBtn.style.display = 'none';
		} else {
			emailEl.textContent = 'Sin cuenta';
			tierEl.textContent = tierLabel('guest');
			logoutBtn.style.display = 'none';
			loginBtn.style.display = '';
		}

		try {
			const dr = JSON.parse(localStorage.getItem(DELETE_KEY) || 'null');
			delStatus.textContent = dr?.at ? 'Solicitud de eliminación registrada (stub).' : '';
		} catch {
			delStatus.textContent = '';
		}

		const plan = PulsoPlans.get();
		const planName = $('#profile-plan-name');
		const planPrice = $('#profile-plan-price');
		const planSince = $('#profile-plan-since');
		const btnUp = $('#btn-upgrade-pro');
		const btnCancel = $('#btn-cancel-pro');
		if (planName) {
			planName.textContent = plan.catalog.name;
			planPrice.textContent =
				plan.planId === 'pro' ? plan.catalog.priceLabel + ' ' + plan.catalog.periodLabel : plan.catalog.priceLabel;
			planSince.textContent = plan.proSince ? 'Pro desde ' + new Date(plan.proSince).toLocaleDateString('es-CO') : '';
			const isPro = plan.planId === 'pro';
			if (btnUp) btnUp.style.display = isPro ? 'none' : '';
			if (btnCancel) btnCancel.style.display = isPro ? '' : 'none';
		}

		const rg = PulsoRG.get();
		const limitEl = $('#rg-spend-limit');
		const pauseStatus = $('#profile-rg-pause-status');
		if (limitEl && document.activeElement !== limitEl) {
			limitEl.value = rg.spendLimitCop != null ? String(rg.spendLimitCop) : '';
		}
		if (pauseStatus) {
			if (PulsoRG.isPaused()) {
				const until = new Date(rg.pauseUntil);
				pauseStatus.textContent = 'Pausa activa hasta ' + until.toLocaleString('es-CO');
			} else {
				pauseStatus.textContent =
					rg.spendLimitCop != null
						? 'Límite semanal: ' + formatCop(rg.spendLimitCop)
						: 'Sin límite de gasto configurado.';
			}
		}
		renderNotifPrefs();
	}

	function saveTickets() {
		localStorage.setItem('pl.tickets.v1', JSON.stringify(state.tickets));
	}

	async function generate(forceNew = false) {
		const at = forceNew ? new Date().toISOString() : state.combo?.at || new Date().toISOString();
		const ppm = forceNew ? 68 + Math.floor(Math.random() * 12) : state.ppm;
		state.ppm = ppm;
		state.combo = await PulsoEngine.generateCombo({ ppm, at, salt: 'pulsoloto-v1' });
		return state.combo;
	}

	function clearVerify() {
		const el = $('#gen-verify-result');
		if (!el) return;
		el.textContent = '';
		el.className = 'verify-result';
	}

	function renderGen() {
		const c = state.combo;
		if (!c) return;
		clearVerify();
		$('#gen-ppm').innerHTML = `${c.ppm} <small>PPM</small>`;
		$('#gen-hash').textContent = c.hash;
		$('#gen-balls').innerHTML = c.main.map((n) => `<i class="ball anim-ball">${n}</i>`).join('');
		$('#gen-bonus').innerHTML = `<i class="ball anim-ball">${c.bonus}</i>`;
	}

	async function verifySeed() {
		const c = state.combo;
		if (!c) return { ok: false };
		const again = await PulsoEngine.generateCombo({
			ppm: c.ppm,
			at: c.at,
			salt: 'pulsoloto-v1',
		});
		const match = again.hash === c.hash && again.main.join(',') === c.main.join(',') && again.bonus === c.bonus;
		const el = $('#gen-verify-result');
		el.textContent = match
			? 'Coincide — semilla verificada con el mismo PPM e instante.'
			: 'No coincide — revisa PPM o instante.';
		el.className = 'verify-result ' + (match ? 'ok' : 'fail');
		return { ok: match, again };
	}

	function renderTicket() {
		const c = state.combo;
		if (!c) return;
		$('#tk-hash').textContent = c.hash;
		$('#tk-nums').textContent = c.main.join(' ');
		$('#tk-bonus').innerHTML = `Complementario: <b>${c.bonus}</b>`;
		$('#tk-ppm').textContent = `Pulso cardíaco: ${c.ppm} PPM`;
		$('#tk-id').textContent = `# ${String(984571 + (state.tickets.length || 0)).slice(0, 6)}`;
	}

	function ticketLotteryLabel(id) {
		const lot = PulsoHub.getLottery?.(id);
		return lot?.shortName || id || 'Pulso';
	}

	function filteredTickets() {
		if (state.ticketFilterLottery === 'all') return state.tickets;
		return state.tickets.filter((t) => (t.lotteryId || 'baloto') === state.ticketFilterLottery);
	}

	async function ensureCatalog() {
		try {
			await PulsoHub.loadCatalog();
		} catch {
			/* hub screen shows error via renderHub */
		}
	}

	function lotteryFilterOptions() {
		const lots = PulsoHub.catalog?.lotteries || [];
		const opts = lots.map(
			(l) => `<option value="${l.id}" ${state.ticketFilterLottery === l.id ? 'selected' : ''}>${l.shortName}</option>`
		);
		return `<option value="all" ${state.ticketFilterLottery === 'all' ? 'selected' : ''}>Todas</option>${opts.join('')}`;
	}

	function renderTickets() {
		const wrap = $('#tickets-wrap');
		const list = $('#ticket-list');
		if (!list) return;

		ensureCatalog().then(() => {
			const filterEl = $('#ticket-lottery-filter');
			if (filterEl) filterEl.innerHTML = lotteryFilterOptions();

			const rows = filteredTickets();
			if (!state.tickets.length) {
				list.innerHTML = '';
				wrap?.querySelector('#tickets-empty')?.classList.add('on');
				return;
			}
			wrap?.querySelector('#tickets-empty')?.classList.remove('on');
			if (!rows.length) {
				list.innerHTML = `<p class="sub">No hay tickets para este filtro.</p>`;
				return;
			}
			list.innerHTML = rows
				.map((t, i) => {
					const idx = state.tickets.indexOf(t);
					return `<button type="button" class="card ticket-row" data-ti="${idx}" style="width:100%;text-align:left;border:0;cursor:pointer">
        <span class="eyebrow" style="margin:0">${ticketLotteryLabel(t.lotteryId || 'baloto')}</span>
        <strong class="serif">${t.main.join(' · ')}</strong> +${t.bonus}
        <div class="sub" style="margin:4px 0 0">${t.ppm} PPM · ${new Date(t.savedAt).toLocaleString('es-CO')}</div>
      </button>`;
				})
				.join('');
			list.querySelectorAll('[data-ti]').forEach((btn) => {
				btn.addEventListener('click', () => {
					const idx = Number(btn.dataset.ti);
					state.combo = state.tickets[idx];
					state.matchTicketIndex = idx;
					show('ticket');
				});
			});
		});
	}

	async function renderHub() {
		const root = $('#hub-root');
		if (!root) return;
		try {
			await PulsoHub.init(root);
		} catch (e) {
			root.innerHTML = `<p class="sub">No se pudo cargar el catálogo. ${e.message || ''}</p>`;
		}
	}

	function renderOcr() {
		const root = $('#ocr-root');
		if (!root) return;
		PulsoOcr.renderGate(root);
	}

	function renderMatch() {
		const el = $('#match-result');
		const idx = state.matchTicketIndex;
		if (!el) return;
		if (idx == null || !state.tickets[idx]) {
			el.textContent = 'Elige un ticket guardado para comparar.';
			el.className = 'verify-result';
			return;
		}
		const t = state.tickets[idx];
		const res = PulsoMatch.compareToLastDraw(t, t.lotteryId || 'baloto');
		el.textContent = res.label;
		el.className = 'verify-result ' + (res.status === 'exact' ? 'ok' : res.status === 'near' ? 'ok' : '');
		const drawEl = $('#match-draw');
		if (drawEl && res.draw) {
			drawEl.textContent = `Sorteo mock: ${res.draw.main.join(' · ')}${res.draw.bonus != null ? ' +' + res.draw.bonus : ''}`;
		}
	}

	function bootInitialRoute() {
		const hash = (location.hash || '').replace('#', '');
		if (!PulsoAge.isVerified()) {
			if (hash === 'blocked') show('blocked');
			else if (hash === 'age') show('age');
			else if (hash === 'explain') show('explain');
			else show('splash');
			return;
		}
		if (PulsoGeo.needsWarning() && hash !== 'geo-warn') {
			show('geo-warn');
			return;
		}
		if (!onboardingDone() && !['onboard-auth', 'geo-warn'].includes(hash)) {
			show('onboard-auth');
			return;
		}
		if (hash && $(`.screen[data-route="${hash}"]`)) show(hash);
		else show('home');
	}

	function boot() {
		$$('[data-wordmark]').forEach((el) => (el.innerHTML = wordmark()));
		PulsoAlerts.ensure();
		if (typeof PulsoPush !== 'undefined') {
			PulsoPush.ensure();
			PulsoPush.syncCategoryPrefsFromAlerts();
			processPushQueue(false);
		}
		syncAlertsBadge();

		bootInitialRoute();

		$('#btn-enter').addEventListener('click', () => show('explain'));
		$('#btn-explain-next').addEventListener('click', () => show('age'));
		$('#btn-explain-back').addEventListener('click', () => show('splash'));

		$('#btn-age-yes').addEventListener('click', () => {
			const year = Number($('#dob-year').value);
			const consent = $('#consent1581').checked;
			$('#age-err').textContent = '';
			if (!consent) {
				$('#age-err').textContent = 'Debes aceptar el tratamiento de datos (Ley 1581).';
				return;
			}
			const res = PulsoAge.accept({ dobYear: year });
			if (!res.ok) {
				show('blocked');
				return;
			}
			toast('Bienvenido a PulsoLoto');
			continueAfterAge();
		});
		$('#btn-age-no').addEventListener('click', () => show('blocked'));

		$('#btn-geo-confirm').addEventListener('click', () => {
			PulsoGeo.confirmNonColombia();
			continueAfterGeo();
		});
		$('#btn-geo-back').addEventListener('click', () => show('age'));

		$('#btn-guest-continue').addEventListener('click', () => {
			PulsoAuth.logout();
			markOnboardingDone();
			show('home');
		});
		$('#btn-open-register').addEventListener('click', () => {
			prefillRegDob();
			openModal('modal-register');
		});
		$('#btn-open-login').addEventListener('click', () => openModal('modal-login'));

		$('#btn-reg-submit').addEventListener('click', async () => {
			await PulsoAuth.ready;
			await PulsoFirebase.ready;
			const email = $('#reg-email').value;
			const dobYear = $('#reg-dob-year').value;
			$('#reg-err').textContent = '';
			const res = PulsoAuth.register({ email, dobYear });
			if (!res.ok) {
				$('#reg-err').textContent =
					res.reason === 'under18'
						? 'Debes ser mayor de 18 años para registrarte.'
						: 'Revisa tu correo e intenta de nuevo.';
				if (res.reason === 'under18') return;
				return;
			}
			if (PulsoFirebase.provider() === 'emulator' && res.session?.email) {
				await PulsoFirebase.signInEmail({ email: res.session.email });
			}
			const pull = await PulsoSync.pullTickets();
			if (pull.tickets) state.tickets = pull.tickets;
			closeModals();
			markOnboardingDone();
			toast('Cuenta creada');
			show('home');
		});

		$('#btn-login-submit').addEventListener('click', async () => {
			await PulsoAuth.ready;
			await PulsoFirebase.ready;
			const email = $('#login-email').value;
			$('#login-err').textContent = '';
			const res = PulsoAuth.login({ email });
			if (!res.ok) {
				$('#login-err').textContent =
					res.reason === 'not_found' ? 'No encontramos esa cuenta. Crea una primero.' : 'Revisa tu correo.';
				return;
			}
			if (PulsoFirebase.provider() === 'emulator' && res.session?.email) {
				await PulsoFirebase.signInEmail({ email: res.session.email });
			}
			const pull = await PulsoSync.pullTickets();
			if (pull.tickets) state.tickets = pull.tickets;
			closeModals();
			markOnboardingDone();
			toast('Sesión iniciada');
			show('home');
		});

		$$('[data-modal-close]').forEach((b) => b.addEventListener('click', closeModals));
		$('#modal-backdrop').addEventListener('click', closeModals);

		$('#btn-profile-logout').addEventListener('click', () => {
			PulsoAuth.logout();
			renderProfile();
			toast('Sesión cerrada — modo invitado');
		});
		$('#btn-profile-login').addEventListener('click', () => openModal('modal-login'));
		$('#btn-back-profile').addEventListener('click', () => show('home'));
		$('#btn-upgrade-pro').addEventListener('click', () => show('paywall'));
		$('#btn-cancel-pro').addEventListener('click', () => {
			PulsoPlans.cancelPro();
			renderProfile();
			toast('Pro cancelado — plan Gratis');
		});
		$('#btn-back-paywall').addEventListener('click', () => show('profile'));
		$('#btn-paywall-confirm').addEventListener('click', async () => {
			$('#paywall-err').textContent = '';
			const checkout =
				typeof PulsoPay !== 'undefined' && PulsoPay.checkoutPro
					? PulsoPay.checkoutPro.bind(PulsoPay)
					: PulsoPlans.activatePro.bind(PulsoPlans);
			const res = await checkout();
			if (!res.ok) {
				const msg =
					res.error === 'payment_declined' ? 'Pago rechazado. Intenta de nuevo.' : 'No se pudo activar el pago.';
				$('#paywall-err').textContent = msg;
				return;
			}
			toast(
				typeof PulsoPay !== 'undefined' && PulsoPay.stubEnabled()
					? 'Pro activado (Wompi stub)'
					: 'Pro activado (pago simulado)'
			);
			show('profile');
			renderProfile();
		});
		$('#btn-rg-save-limit').addEventListener('click', () => {
			PulsoRG.setSpendLimit($('#rg-spend-limit').value);
			renderProfile();
			toast('Límite guardado');
		});
		$('#btn-rg-pause-24').addEventListener('click', () => {
			PulsoRG.pause24h();
			renderProfile();
			toast('Pausa de 24 horas activada');
		});
		$('#btn-rg-tips').addEventListener('click', () => show('rg-tips'));
		$('#btn-back-rg-tips').addEventListener('click', () => show('profile'));
		$('#btn-rg-paused-back').addEventListener('click', () => show('home'));
		$('#btn-incidence-back').addEventListener('click', () => show('home'));

		const btnAlerts = $('#btn-open-alerts');
		if (btnAlerts) btnAlerts.addEventListener('click', () => show('alerts'));
		$('#btn-back-alerts').addEventListener('click', () => show('home'));
		$('#btn-profile-open-alerts').addEventListener('click', () => show('alerts'));
		$('#btn-alerts-mark-all').addEventListener('click', () => {
			PulsoAlerts.markAllRead();
			renderAlerts();
			syncAlertsBadge();
			toast('Todas marcadas como leídas');
		});
		const alertsList = $('#alerts-list');
		if (alertsList) {
			alertsList.addEventListener('click', (e) => {
				const btn = e.target.closest('[data-alert-id]');
				if (!btn) return;
				const id = btn.dataset.alertId;
				const data = PulsoAlerts.get();
				const alert = data.alerts.find((x) => x.id === id);
				if (!alert) return;
				PulsoAlerts.markRead(id);
				syncAlertsBadge();
				const route = PulsoAlerts.followDeepLink(alert, { openTicketIndex: openTicketByIndex });
				if (route) show(route);
				else renderAlerts();
			});
		}
		const btnPushEnable = $('#btn-push-enable');
		if (btnPushEnable) {
			btnPushEnable.addEventListener('click', async () => {
				const res = await PulsoPush.requestPermission();
				renderNotifPrefs();
				if (res.ok) {
					toast('Push demo activado');
					processPushQueue(true);
				} else toast('No se pudo activar push: ' + res.status);
			});
		}
		$$('[data-alert-mute]').forEach((input) => {
			input.addEventListener('change', () => {
				const cat = input.dataset.alertMute;
				PulsoPush.setCategorySubscribed(cat, !input.checked);
				syncAlertsBadge();
				if (state.route === 'alerts') renderAlerts();
				toast(input.checked ? 'Categoría silenciada' : 'Categoría activa');
			});
		});
		$('#btn-delete-request').addEventListener('click', () => {
			const s = PulsoAuth.session();
			localStorage.setItem(
				DELETE_KEY,
				JSON.stringify({
					email: s.email || null,
					tier: s.tier,
					at: new Date().toISOString(),
					status: 'pending-stub',
				})
			);
			renderProfile();
			toast('Solicitud registrada (stub)');
		});

		$('#btn-gen-cta').addEventListener('click', async () => {
			if (!guardGenerate()) return;
			await generate(true);
			show('gen');
		});
		$('#btn-gen-otro').addEventListener('click', async () => {
			if (!guardGenerate()) return;
			await generate(true);
			renderGen();
			toast('Nueva semilla generada');
		});
		$('#btn-save').addEventListener('click', async () => {
			if (!state.combo) return;
			const t = {
				...state.combo,
				lotteryId: state.genLotteryId || 'baloto',
				savedAt: new Date().toISOString(),
			};
			state.tickets.unshift(t);
			saveTickets();
			const push = await PulsoSync.pushTicket(t);
			if (push.ok === false && push.message) toast(push.message);
			else if (push.synced) toast('Ticket guardado y sincronizado');
			else toast('Ticket guardado');
			show('ticket');
		});
		$('#btn-print').addEventListener('click', () => {
			toast('Listo para imprimir (POS)');
			window.print();
		});
		$('#btn-nuevo').addEventListener('click', async () => {
			if (!guardGenerate()) return;
			await generate(true);
			show('gen');
		});
		$('#btn-back-gen').addEventListener('click', () => show('home'));
		$('#btn-back-ticket').addEventListener('click', () => show('gen'));
		$('#btn-ticket-match').addEventListener('click', () => show('match'));
		$('#btn-verify-seed').addEventListener('click', () => verifySeed());

		const ticketFilter = $('#ticket-lottery-filter');
		if (ticketFilter) {
			ticketFilter.addEventListener('change', () => {
				state.ticketFilterLottery = ticketFilter.value;
				renderTickets();
			});
		}
		const ticketsCta = $('#btn-tickets-empty-cta');
		if (ticketsCta) {
			ticketsCta.addEventListener('click', async () => {
				if (!guardGenerate()) return;
				await generate(true);
				show('gen');
			});
		}
		const hubFromHome = $('#btn-hub-home');
		if (hubFromHome) hubFromHome.addEventListener('click', () => show('hub'));
		const ocrLink = $('#btn-open-ocr');
		if (ocrLink) ocrLink.addEventListener('click', () => show('ocr'));
		const ocrHub = $('#btn-open-ocr-hub');
		if (ocrHub) ocrHub.addEventListener('click', () => show('ocr'));
		const ocrRoot = $('#ocr-root');
		if (ocrRoot) {
			ocrRoot.addEventListener('click', (e) => {
				const t = e.target;
				if (t.id === 'btn-ocr-scan') {
					const parsed = PulsoOcr.parseDemo();
					const el = $('#ocr-result');
					el.textContent = `Leído (demo): ${parsed.main.join(' · ')} + ${parsed.bonus} (${parsed.lotteryId})`;
					el.className = 'verify-result ok';
				}
				if (t.id === 'btn-ocr-upgrade') show('paywall');
			});
		}
		const backHub = $('#btn-back-hub');
		if (backHub) backHub.addEventListener('click', () => show('home'));
		const backOcr = $('#btn-back-ocr');
		if (backOcr) backOcr.addEventListener('click', () => show('hub'));
		const backMatch = $('#btn-back-match');
		if (backMatch) backMatch.addEventListener('click', () => show('tickets'));

		const profileJump = $('[data-nav-jump="profile"]');
		if (profileJump) {
			profileJump.addEventListener('click', () => {
				if (!PulsoAge.isVerified()) return show('age');
				show('profile');
			});
		}

		$$('.nav button').forEach((b) =>
			b.addEventListener('click', () => {
				if (!PulsoAge.isVerified()) return show('age');
				if (b.dataset.nav === 'gen' && !guardGenerate()) return;
				show(b.dataset.nav);
			})
		);

		window.addEventListener('hashchange', () => {
			const r = location.hash.replace('#', '');
			if (r && $(`.screen[data-route="${r}"]`)) show(r);
		});
	}

	document.addEventListener('DOMContentLoaded', boot);
	window.__PL = {
		state,
		show,
		generate,
		toast,
		verifySeed,
		continueAfterAge,
		continueAfterGeo,
		markOnboardingDone,
		openModal,
		closeModals,
		openTicketByIndex,
		ONBOARD_KEY,
		DELETE_KEY,
	};
	window.show = show;
	window.processPushQueue = processPushQueue;
})();
