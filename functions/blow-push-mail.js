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

function copyOf(lang) {
	const code = langOf(lang);
	return COPY[code] || COPY.en;
}

function blowPushMail(lang, vars) {
	const w = copyOf(lang);
	const v = vars || {};
	const code = langOf(lang);
	const url = pageUrl(code, { utm_campaign: CAMPAIGN, utm_source: 'email', utm_medium: 'recontact' });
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
	return { subject: w.subject, preheader: w.preheader, html, text, url, campaign: CAMPAIGN };
}

module.exports = { CAMPAIGN, COPY, blowPushMail, copyOf };
