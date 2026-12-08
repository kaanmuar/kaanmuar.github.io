/**
 * Blow-push free-first recontact (#4862 / #4864): past reviewers + prior outreach contacts.
 * No coupon — product unlocks the first full report after sign-in/create account.
 */
'use strict';

const base = require('./url-review-customer-mail');

const { SITE, esc, langOf, pageUrl } = base;
const CAMPAIGN = 'blow-push-free-first-2026-12';

const COPY = {
	en: {
		subject: 'Your first full URL Review report is free — sign in when it is ready',
		preheader: 'View, download, export and share. Soft preview can start with no account.',
		hello: 'Hi',
		lead: 'For this push only: run a public URL. When the report is ready, sign in or create an account — the full lab report opens free once: every finding shown, download, export and share.',
		cta: 'Run a free first report',
		more: 'Soft preview can start without an account. The frost lifts for your first unlocked report after you sign in. Shared links stay frosted for everyone else.',
		bye: '— Carlos, QA-lab URL Review',
	},
	es: {
		subject: 'Tu primer informe completo de URL Review es gratis — entra cuando esté listo',
		preheader: 'Ver, descargar, exportar y compartir. La vista previa suave puede empezar sin cuenta.',
		hello: 'Hola',
		lead: 'Solo en este impulso: revisa una URL pública. Cuando el informe esté listo, inicia sesión o crea una cuenta — el informe completo se abre gratis una vez: todos los hallazgos, descarga, exportación y compartir.',
		cta: 'Abrir el primer informe gratis',
		more: 'La vista previa suave puede empezar sin cuenta. La escarcha se levanta en tu primer informe desbloqueado tras iniciar sesión.',
		bye: '— Carlos, QA-lab URL Review',
	},
	pt: {
		subject: 'Seu primeiro relatório completo de URL Review é grátis — entre quando estiver pronto',
		preheader: 'Ver, baixar, exportar e compartilhar. A prévia suave pode começar sem conta.',
		hello: 'Olá',
		lead: 'Só neste impulso: revise uma URL pública. Quando o relatório estiver pronto, entre ou crie uma conta — o relatório completo abre grátis uma vez: todos os achados, download, exportação e compartilhar.',
		cta: 'Abrir o primeiro relatório grátis',
		more: 'A prévia suave pode começar sem conta. O gelo sai no seu primeiro relatório desbloqueado depois de entrar.',
		bye: '— Carlos, QA-lab URL Review',
	},
	de: {
		subject: 'Ihr erster vollständiger URL-Review-Bericht ist gratis — anmelden, sobald er fertig ist',
		preheader: 'Ansehen, herunterladen, exportieren und teilen. Soft-Preview geht ohne Konto.',
		hello: 'Hallo',
		lead: 'Nur in diesem Push: öffentliche URL prüfen. Wenn der Bericht fertig ist, anmelden oder Konto erstellen — der vollständige Lab-Bericht öffnet einmal gratis: alle Befunde, Download, Export und Teilen.',
		cta: 'Gratis-Erstbericht öffnen',
		more: 'Soft-Preview geht ohne Konto. Der Frost fällt für Ihren ersten freigeschalteten Bericht nach der Anmeldung.',
		bye: '— Carlos, QA-lab URL Review',
	},
	fr: {
		subject: 'Votre premier rapport URL Review complet est gratuit — connectez-vous dès qu’il est prêt',
		preheader: 'Voir, télécharger, exporter et partager. L’aperçu soft peut démarrer sans compte.',
		hello: 'Bonjour',
		lead: 'Pour cette campagne seulement : analysez une URL publique. Quand le rapport est prêt, connectez-vous ou créez un compte — le rapport lab complet s’ouvre gratuitement une fois : tous les constats, téléchargement, export et partage.',
		cta: 'Ouvrir le premier rapport gratuit',
		more: 'L’aperçu soft peut démarrer sans compte. Le givre tombe pour votre premier rapport débloqué après connexion.',
		bye: '— Carlos, QA-lab URL Review',
	},
	it: {
		subject: 'Il tuo primo report URL Review completo è gratis — accedi quando è pronto',
		preheader: 'Vedere, scaricare, esportare e condividere. Soft preview può partire senza account.',
		hello: 'Ciao',
		lead: 'Solo in questo push: analizza un URL pubblico. Quando il report è pronto, accedi o crea un account — il report lab completo si apre gratis una volta: tutti i rilievi, download, export e condivisione.',
		cta: 'Apri il primo report gratis',
		more: 'La soft preview può partire senza account. Il frost si toglie sul primo report sbloccato dopo l’accesso.',
		bye: '— Carlos, QA-lab URL Review',
	},
};

/** Day-3 nudge for people who got wave-1 mail but have not claimed (#4879). */
const DAY3 = {
	en: {
		subject: 'Your free URL Review unlock is still waiting',
		preheader: 'Soft preview now. Sign in once when the full report is ready.',
		hello: 'Hi',
		lead: 'Quick nudge: you can start a soft preview of any public URL without an account. When the full report is ready, sign in or create an account once — view, download, export and share free on this push.',
		cta: 'Run your free first report',
		more: 'Soft preview is not the free unlock. The frost lifts after sign-in on the ready full report — once per email on this campaign.',
		bye: '— Carlos, QA-lab URL Review',
	},
	es: {
		subject: 'Tu desbloqueo gratis de URL Review sigue esperando',
		preheader: 'Vista previa suave ahora. Inicia sesión una vez cuando el informe esté listo.',
		hello: 'Hola',
		lead: 'Un recordatorio: puedes empezar una vista previa suave de cualquier URL pública sin cuenta. Cuando el informe completo esté listo, inicia sesión o crea una cuenta una vez — ver, descargar, exportar y compartir gratis en este impulso.',
		cta: 'Abrir tu primer informe gratis',
		more: 'La vista previa suave no es el desbloqueo gratis. La escarcha se levanta tras iniciar sesión en el informe completo listo — una vez por correo en esta campaña.',
		bye: '— Carlos, QA-lab URL Review',
	},
	pt: {
		subject: 'Seu desbloqueio grátis de URL Review ainda espera',
		preheader: 'Prévia suave agora. Entre uma vez quando o relatório estiver pronto.',
		hello: 'Olá',
		lead: 'Lembrete rápido: você pode começar uma prévia suave de qualquer URL pública sem conta. Quando o relatório completo estiver pronto, entre ou crie uma conta uma vez — ver, baixar, exportar e compartilhar grátis neste impulso.',
		cta: 'Abrir seu primeiro relatório grátis',
		more: 'A prévia suave não é o desbloqueio grátis. O gelo sai depois de entrar no relatório completo pronto — uma vez por e-mail nesta campanha.',
		bye: '— Carlos, QA-lab URL Review',
	},
	de: {
		subject: 'Ihre Gratis-Freischaltung für URL Review wartet noch',
		preheader: 'Soft-Preview jetzt. Einmal anmelden, wenn der Bericht fertig ist.',
		hello: 'Hallo',
		lead: 'Kurzer Reminder: Soft-Preview einer öffentlichen URL geht ohne Konto. Wenn der vollständige Bericht fertig ist, einmal anmelden oder Konto erstellen — ansehen, downloaden, exportieren und teilen gratis in diesem Push.',
		cta: 'Gratis-Erstbericht starten',
		more: 'Soft-Preview ist nicht die Gratis-Freischaltung. Der Frost fällt nach Anmeldung am fertigen Vollbericht — einmal pro E-Mail in dieser Kampagne.',
		bye: '— Carlos, QA-lab URL Review',
	},
	fr: {
		subject: 'Votre déblocage gratuit URL Review vous attend encore',
		preheader: 'Aperçu soft maintenant. Connectez-vous une fois quand le rapport est prêt.',
		hello: 'Bonjour',
		lead: 'Petit rappel : vous pouvez lancer un aperçu soft d’une URL publique sans compte. Quand le rapport complet est prêt, connectez-vous ou créez un compte une fois — voir, télécharger, exporter et partager gratuitement pour cette campagne.',
		cta: 'Lancer votre premier rapport gratuit',
		more: 'L’aperçu soft n’est pas le déblocage gratuit. Le givre tombe après connexion sur le rapport complet prêt — une fois par e-mail pour cette campagne.',
		bye: '— Carlos, QA-lab URL Review',
	},
	it: {
		subject: 'Il tuo sblocco gratis di URL Review ti aspetta ancora',
		preheader: 'Soft preview ora. Accedi una volta quando il report è pronto.',
		hello: 'Ciao',
		lead: 'Promemoria: puoi avviare una soft preview di qualsiasi URL pubblica senza account. Quando il report completo è pronto, accedi o crea un account una volta — vedere, scaricare, esportare e condividere gratis in questo push.',
		cta: 'Apri il tuo primo report gratis',
		more: 'La soft preview non è lo sblocco gratis. Il frost si toglie dopo l’accesso sul report completo pronto — una volta per email in questa campagna.',
		bye: '— Carlos, QA-lab URL Review',
	},
};

function copyOf(lang, wave) {
	const code = langOf(lang);
	const pack = String(wave || '') === 'day3' ? DAY3 : COPY;
	return pack[code] || pack.en || COPY.en;
}

function blowPushMail(lang, vars) {
	const v = vars || {};
	const wave = v.wave || 'wave1';
	const w = copyOf(lang, wave);
	const code = langOf(lang);
	const url = pageUrl(code, {
		utm_campaign: CAMPAIGN,
		utm_content: wave === 'day3' ? 'day3' : 'recontact',
	});
	const stop = v.stopUrl || SITE + '/qa-review-legal.html';
	const title = esc(w.subject);
	const html =
		'<!DOCTYPE html><html><body style="margin:0;background:#f4fbfc;font-family:Inter,Helvetica,Arial,sans-serif;color:#0b2a30;">' +
		'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4fbfc;"><tr><td align="center" style="padding:28px 16px;">' +
		'<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #bfe4e8;border-radius:18px;padding:28px 28px 22px;">' +
		'<tr><td style="font-family:Instrument Serif,Georgia,serif;font-size:28px;line-height:1.2;color:#0b2a30;padding-bottom:12px;">' +
		title +
		'</td></tr>' +
		'<tr><td style="font-size:16px;line-height:1.5;color:#2a474d;padding-bottom:18px;">' +
		esc(w.hello) +
		(v.name ? ' ' + esc(v.name) : '') +
		',</td></tr>' +
		'<tr><td style="font-size:16px;line-height:1.55;color:#2a474d;padding-bottom:18px;">' +
		esc(w.lead) +
		'</td></tr>' +
		'<tr><td style="padding-bottom:22px;"><a href="' +
		esc(url) +
		'" style="display:inline-block;background:#0b6870;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:999px;">' +
		esc(w.cta) +
		'</a></td></tr>' +
		'<tr><td style="font-size:14px;line-height:1.5;color:#4f6970;padding-bottom:18px;">' +
		esc(w.more) +
		'</td></tr>' +
		'<tr><td style="font-size:14px;color:#4f6970;">' +
		esc(w.bye) +
		'</td></tr>' +
		'<tr><td style="font-size:12px;color:#6b8389;padding-top:22px;border-top:1px solid #e2f1f3;">' +
		'<a href="' +
		esc(stop) +
		'" style="color:#0b6870;">Unsubscribe</a></td></tr>' +
		'</table></td></tr></table></body></html>';
	const text =
		w.hello +
		(v.name ? ' ' + v.name : '') +
		',\n\n' +
		w.lead +
		'\n\n' +
		w.cta +
		': ' +
		url +
		'\n\n' +
		w.more +
		'\n\n' +
		w.bye +
		'\n\nUnsubscribe: ' +
		stop +
		'\n';
	return { subject: w.subject, preheader: w.preheader, html, text, url, campaign: CAMPAIGN, wave };
}

module.exports = { CAMPAIGN, COPY, DAY3, blowPushMail, copyOf };
