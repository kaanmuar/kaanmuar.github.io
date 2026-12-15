/**
 * This is the complete code for your functions/index.js file.
 * It handles sending emails for both message replies and rating replies
 * using your specific SendGrid Dynamic Template IDs.
 */

// Import necessary Firebase and SendGrid modules
const functions = require('firebase-functions/v1');
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp, AggregateField } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');
const sgMail = require('@sendgrid/mail');
const mailRetry = require('./mail-retry');

// Initialize Firebase Admin SDK
initializeApp();
// An optional field left undefined is dropped instead of failing the whole write, such as a finished review's report.
getFirestore().settings({ ignoreUndefinedProperties: true });
// Blindar C+ (#4922): optional remote scoring brain (Firestore review_engine/config or BLINDAR_BRAIN_JSON).
require('./url-review-config')
	.load(getFirestore())
	.catch(() => null);

// Keys and tokens are Secret Manager secrets, bound per function in ./secrets.
// Plain settings such as SENDGRID_FROM are env vars in functions/.env.
const SECRETS = require('./secrets');
const OWNER_EMAIL = 'kaanmuar@gmail.com';
const TOPIC_LABELS = {
	opportunity: 'Job Opportunity / Collaboration',
	inquiry: 'Project Inquiry',
	feedback: 'CV Feedback',
	other: 'Other',
};

const withMail = functions.runWith({ secrets: SECRETS.mail });
const withMailAndGithub = functions.runWith({ secrets: SECRETS.mailWithGithub });
const KEEP_MS = 365 * 24 * 60 * 60 * 1000;

// Rows that carry expireAt are deleted by a Firestore TTL policy once it passes.
function keepUntil() {
	return new Date(Date.now() + KEEP_MS);
}
const siteReport = require('./site-report-mail');
const cvTraffic = require('./cv-traffic');
const cvLeadEmail = require('./cv-lead-email');
const ownerLayout = require('./owner-mail');
const ops = require('./ops-schedule');
const opsLease = require('./ops-lease');
const opsAlertDedupe = require('./ops-alert-dedupe');
const opsIdem = require('./ops-idempotency');
const opsApprovals = require('./ops-approvals');
const opsKillSwitch = require('./ops-kill-switch');
const opsPushBudget = require('./ops-push-budget');
const retention = require('./retention');
const systemReview = require('./system-review');
const githubApp = require('./github-app');
const jarvisProcesses = require('./jarvis-processes');

// A process row for Jarvis's live Processes panel (#2548); a failed report never stops the work it describes.
const jarvisProcess = (rows) =>
	jarvisProcesses
		.report(jarvisLiveDeps(), rows)
		.catch((error) => console.error('Jarvis process report failed:', error));
const jarvisLog = require('./jarvis-log');
const Gemini = require('./gemini');
const jarvisLogPoll = require('./jarvis-log-poll');
jarvisLog.use(getFirestore);
const linkedRisk = require('./url-review-linked-risk');
linkedRisk.use(getFirestore, FieldValue);
require('./url-review-threat-lists').use(getFirestore, FieldValue);
const reviewThreats = require('./url-review-threats');
const reviewMap = require('./url-review-map');

// Runs a scheduled job and leaves its outcome in ops_runs/<job> for opsWatchdog. A job may return a
// short note ("12 sent") for the digest.
async function track(job, run) {
	const db = getFirestore();
	const ref = db.collection('ops_runs').doc(job);
	// #5277: transactional runId + fencingToken lease. Overlap while lease live → skip (no alert).
	let lease;
	try {
		lease = await opsLease.acquire(db, job);
	} catch (err) {
		if (err && err.code === 'LEASE_HELD') {
			await ref
				.set({ job, lastSkipAt: new Date().toISOString(), lastSkipReason: 'LEASE_HELD' }, { merge: true })
				.catch(() => {});
			await jarvisLog.log(null, {
				source: 'function',
				level: 'warn',
				ref: 'job:' + job,
				text: job + ' skipped: lease held by another run',
			});
			return 'skipped: lease held';
		}
		// Fallback: legacy start write if transactions unavailable.
		const startedAt = new Date().toISOString();
		await ref.set({ job, startedAt, status: 'running', endedAt: '' }, { merge: true }).catch((write) =>
			console.error('ops_runs/' + job + ' start was not written:', write)
		);
		lease = { runId: '', fencingToken: 0, startedAt, leaseExpiresAt: '' };
	}
	const startedAt = lease.startedAt;
	try {
		const ks = await opsKillSwitch.load(db);
		const WATCHERS = new Set(['opsCrashWatch', 'opsWatchdog', 'jarvisWatch', 'jarvisUptime']);
		if (!WATCHERS.has(job) && !opsKillSwitch.jobEnabled(ks, job)) {
			if (lease.runId) {
				await opsLease
					.release(db, job, {
						runId: lease.runId,
						fencingToken: lease.fencingToken,
						status: 'completed',
						fields: { job, startedAt, ok: true, note: 'skipped: kill switch', error: '' },
					})
					.catch(() => {});
			}
			return 'skipped: kill switch';
		}
	} catch (error) {
		console.error('kill-switch check ' + job + ':', error && error.message);
	}
	const stopHeartbeat = lease.runId
		? opsLease.startHeartbeat(db, job, lease, {
				log: (msg, detail) => console.error(msg, detail),
			})
		: () => {};
	const frequent = jarvisProcesses.frequent((ops.JOBS.find((row) => row.job === job) || {}).cron);
	let shown = null;
	const timer = setTimeout(
		() => {
			shown = jarvisProcess(jarvisProcesses.jobRow(job, 'running', { startedAt }));
		},
		frequent ? jarvisProcesses.SHOW_AFTER_MS : 0
	);
	const finish = async (ok, step) => {
		clearTimeout(timer);
		if (frequent && !shown && ok && !step) return;
		await shown;
		await jarvisProcess(jarvisProcesses.jobRow(job, ok ? 'done' : 'failed', { startedAt, step }));
	};
	const secs = () => Math.round((Date.now() - Date.parse(startedAt)) / 1000) + ' s';
	try {
		const result = await run();
		const { note, warn } = ops.outcome(result);
		const warning = warn ? { warn: true, warnSince: await warnSince(ref, startedAt) } : {};
		const fields = Object.assign(
			{
				job,
				startedAt,
				ok: true,
				note: typeof note === 'string' ? note : '',
				error: '',
			},
			warning
		);
		if (lease.runId) {
			await opsLease
				.release(db, job, {
					runId: lease.runId,
					fencingToken: lease.fencingToken,
					status: 'completed',
					fields,
				})
				.catch((write) => console.error('ops_runs/' + job + ' release failed:', write));
		} else {
			await ref.set(
				Object.assign({ endedAt: new Date().toISOString() }, fields),
				{ merge: true }
			);
		}
		if (job !== 'jarvisLogPoll')
			await jarvisLog.log(null, {
				source: 'function',
				level: warn ? 'warn' : 'info',
				ref: 'job:' + job,
				text:
					job + (warn ? ' warning in ' : ' ok in ') + secs() + (typeof note === 'string' && note ? ': ' + note : ''),
			});
		await finish(true, typeof note === 'string' ? note : '');
	} catch (error) {
		const errText = String((error && error.message) || error).slice(0, 300);
		if (lease.runId) {
			await opsLease
				.release(db, job, {
					runId: lease.runId,
					fencingToken: lease.fencingToken,
					status: 'failed',
					fields: { job, startedAt, ok: false, note: '', error: errText },
				})
				.catch((write) => console.error('ops_runs/' + job + ' was not written:', write));
		} else {
			await ref
				.set({
					job,
					startedAt,
					endedAt: new Date().toISOString(),
					ok: false,
					note: '',
					error: errText,
					status: 'failed',
				})
				.catch((write) => console.error('ops_runs/' + job + ' was not written:', write));
		}
		await jarvisLog.log(null, {
			source: 'function',
			level: 'error',
			ref: 'job:' + job,
			text: job + ' failed after ' + secs() + ': ' + errText,
		});
		await finish(false, errText.slice(0, 160));
		throw error;
	} finally {
		stopHeartbeat();
	}
	return null;
}

// When this job's run of consecutive warnings began: the earlier row's warnSince while it was still a warning, else now.
async function warnSince(ref, now) {
	const before = await ref
		.get()
		.then((snap) => (snap.exists ? snap.data() : null))
		.catch(() => null);
	return (before && before.warn && before.warnSince) || now;
}

// A v1 schedule from the ops table, on Bogotá time, tracked in ops_runs.
function scheduled(builder, job, run) {
	return builder.pubsub
		.schedule(ops.cron(job))
		.timeZone(ops.TIME_ZONE)
		.onRun(() => track(job, run));
}

function prepareMail() {
	const apiKey = process.env.SENDGRID_API_KEY;
	const from = process.env.SENDGRID_FROM;
	if (!apiKey || !from) {
		console.error('SendGrid key or from-address is not configured.');
		return null;
	}
	sgMail.setApiKey(apiKey);
	return from;
}

/**
 * This is a generic function that triggers when a new document is created in the "mail" collection.
 * It sends an email using the data from the document. This function remains the same.
 */
exports.sendEmailOnNewMail = withMail.firestore.document('mail/{docId}').onCreate(async (snap, context) => {
	const from = prepareMail();
	if (!from) return null;
	const mailData = snap.data();

	// Basic validation
	if (!mailData.to || !mailData.templateId) {
		console.error("Missing 'to' or 'templateId' in mail document:", context.params.docId);
		return null;
	}

	const msg = {
		to: mailData.to,
		from: from,
		templateId: mailData.templateId,
		dynamic_template_data: mailData.dynamicTemplateData || {},
	};

	try {
		console.log(`Sending email to ${msg.to} using template ${msg.templateId}`);
		await sgMail.send(msg);
		console.log('Email sent successfully!');
		return snap.ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp() });
	} catch (error) {
		console.error('Error sending email:', error);
		if (error.response) {
			console.error(error.response.body);
		}
		return snap.ref.update({ status: 'error', errorMessage: error.toString() });
	}
});

/**
 * UPDATED FUNCTION
 * This function triggers when an admin responds to a MESSAGE.
 * It queues an email using the specific template ID for message replies.
 */
exports.queueEmailOnMessageResponse = functions.firestore
	.document('messages/{messageId}')
	.onUpdate(async (change, context) => {
		const newData = change.after.data();
		const oldData = change.before.data();

		// Trigger only when the 'response' field is newly added
		if (newData.response && !oldData.response) {
			const newMail = {
				to: newData.email,
				// YOUR MESSAGE RESPONSE TEMPLATE ID
				templateId: 'd-44eba8ad4165473a81c1154d398ef82f',
				dynamicTemplateData: {
					subject: 'Response regarding your message',
					recipient_name: newData.name,
					original_message: newData.message,
					admin_response: newData.response,
					// The template shows its Schedule a call button only when booking_url is set (scripts/sendgrid-booking-button.js).
					booking_url: booking.bookUrl(newData.topic === 'opportunity' ? 'cv' : 'call', newData.lang, {
						from: 'cv-message-reply',
					}),
					booking_label: 'Schedule a call with me',
				},
			};

			try {
				await getFirestore()
					.collection('mail')
					.add(Object.assign({}, newMail, { expireAt: keepUntil() }));
				console.log(`Message reply to ${newData.email} has been successfully queued.`);
			} catch (error) {
				console.error('Error queueing message reply:', error);
			}
		}
		return null;
	});

/**
 * NEW FUNCTION
 * This function triggers when an admin responds to a RATING.
 * It queues an email using the specific template ID for rating replies.
 */
exports.queueEmailOnRatingResponse = functions.firestore
	.document('ratings/{ratingId}')
	.onUpdate(async (change, context) => {
		const newData = change.after.data();
		const oldData = change.before.data();

		// Trigger only when the 'response' field is newly added
		if (newData.response && !oldData.response) {
			// Logic to convert the numeric rating (e.g., 4) into stars (e.g., ★★★★☆)
			const rating = newData.rating || 0;
			const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);

			const newMail = {
				to: newData.email,
				// YOUR CV RATE RESPONSE TEMPLATE ID
				templateId: 'd-8d630958ddd4407eb0d5b2f88a87d07b',
				dynamicTemplateData: {
					subject: 'Thank you for your feedback on my CV!',
					recipient_name: newData.name,
					rating_stars: stars, // Pass the generated star string
					original_comment: newData.comment,
					admin_response: newData.response,
					booking_url: booking.bookUrl('cv', newData.lang, { from: 'cv-rating-reply' }),
					booking_label: 'Schedule a call with me',
				},
			};

			try {
				await getFirestore()
					.collection('mail')
					.add(Object.assign({}, newMail, { expireAt: keepUntil() }));
				console.log(`Rating reply to ${newData.email} has been successfully queued.`);
			} catch (error) {
				console.error('Error queueing rating reply:', error);
			}
		}
		return null;
	});

function clip(value, max) {
	const text = String(value == null ? '' : value)
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length <= max) return text;
	return text.slice(0, max) + '…';
}

function clipBlock(value, max) {
	const text = String(value == null ? '' : value)
		.replace(/\r\n/g, '\n')
		.trim();
	if (text.length <= max) return text;
	return text.slice(0, max) + '…';
}

function adminRespondUrl(type, id) {
	const docId = String(id || '').trim();
	if (!docId || (type !== 'message' && type !== 'rating')) return '';
	const url = new URL('https://kaanmuar.github.io/admin.html');
	url.searchParams.set('respond', type);
	url.searchParams.set('id', docId);
	return url.toString();
}

// An owner email that moved to Jarvis pushes sends only when its switch is on in Jarvis settings (#1672).
async function mailOn(key) {
	const settings = await jarvis.readSettings(getFirestore());
	return settings.mail[key] === true;
}

async function sendOwnerEmail({ subject, intro, rows, body, respondUrl, buttonLabel, to, replyTo, eyebrow }) {
	const from = prepareMail();
	if (!from) return false;
	const { text, html } = ownerLayout.ownerMail({
		intro,
		rows,
		body,
		respondUrl,
		buttonLabel,
		eyebrow: eyebrow || (to === REVIEW_ALERT_TO ? 'QA-lab URL Review' : ''),
	});
	await mailRetry.send(
		sgMail,
		getFirestore(),
		Object.assign(
			{
				to: to || OWNER_EMAIL,
				from: from,
				subject: clip(subject, 140),
				text: text.slice(0, 16000),
				html: html,
			},
			replyTo ? { replyTo } : {}
		)
	);
	return true;
}

exports.notifyOwnerOnMessage = withMail.firestore.document('messages/{messageId}').onCreate(async (snap) => {
	try {
		await noteFormBurst();
	} catch (error) {
		console.error('Form burst note failed:', error);
	}
	const data = snap.data() || {};
	const topic = TOPIC_LABELS[data.topic] || data.topic || '—';
	try {
		if (await mailOn('messages'))
			await sendOwnerEmail({
				subject: 'New CV message — ' + clip(topic, 60),
				intro: 'New message on your CV',
				rows: [
					{ label: 'From', value: clip(data.name, 120) },
					{ label: 'Email', value: clip(data.email, 120) },
					{ label: 'Topic', value: clip(topic, 80) },
					{ label: 'Attachment', value: data.fileURL ? 'Yes' : 'No' },
				],
				body: clipBlock(data.message, 2000),
				respondUrl: adminRespondUrl('message', snap.id),
			});
	} catch (error) {
		console.error('Owner message notification failed:', error);
	}
	await pushOwner(jarvisMailPush.messageMessage(snap.id, data, topic));
	return null;
});

exports.notifyOwnerOnRating = withMail.firestore.document('ratings/{ratingId}').onCreate(async (snap) => {
	try {
		await noteFormBurst();
	} catch (error) {
		console.error('Form burst note failed:', error);
	}
	const data = snap.data() || {};
	const score = Math.min(5, Math.max(0, Number(data.rating) || 0));
	try {
		if (await mailOn('ratings'))
			await sendOwnerEmail({
				subject: 'New CV feedback — ' + score + '/5',
				intro: 'New feedback on your CV',
				rows: [
					{ label: 'From', value: clip(data.name, 120) },
					{ label: 'Email', value: clip(data.email, 120) },
					{ label: 'Rating', value: score + ' out of 5' },
				],
				body: clipBlock(data.comment, 2000) || '(no comment)',
				respondUrl: adminRespondUrl('rating', snap.id),
			});
	} catch (error) {
		console.error('Owner rating notification failed:', error);
	}
	await pushOwner(jarvisMailPush.ratingMessage(snap.id, data));
	return null;
});

// URL Review CSAT (#3556). Push always; owner email rides reviewEvents. Low scores include a draft reply.
exports.notifyOwnerOnReviewCsat = withMail.firestore.document('url_review_csat/{csatId}').onCreate(async (snap) => {
	const data = snap.data() || {};
	const score = Math.min(5, Math.max(0, Number(data.rating) || 0));
	const nps = Number.isFinite(Number(data.nps)) ? Math.min(10, Math.max(0, Number(data.nps))) : null;
	const host = clip(data.host, 120) || 'URL Review';
	const low = data.low === true || score <= 2 || (nps != null && nps <= 6);
	try {
		if (await mailOn('reviewEvents'))
			await sendOwnerEmail({
				to: REVIEW_ALERT_TO,
				subject:
					(low ? 'Low CSAT — ' : 'URL Review CSAT — ') +
					score +
					'/5' +
					(nps != null ? ' · NPS ' + nps : '') +
					' · ' +
					host,
				intro: low ? 'Low feedback on a URL review — draft reply below' : 'New feedback on a URL review',
				rows: [
					{ label: 'Site', value: host },
					{ label: 'Email', value: clip(data.email, 120) },
					{ label: 'Run', value: score + ' out of 5' },
					{ label: 'NPS', value: nps != null ? String(nps) + ' out of 10' : '—' },
					{ label: 'Quote ok', value: data.quoteOk ? 'yes' : 'no' },
					{ label: 'Report', value: clip(data.reviewId, 80) },
				],
				body: [
					clipBlock(data.comment, 2000) || '(no comment)',
					data.draftReply ? '\n\nDraft reply:\n' + clipBlock(data.draftReply, 2000) : '',
				].join(''),
			});
	} catch (error) {
		console.error('Owner CSAT notification failed:', error);
	}
	await pushOwner(jarvisMailPush.csatMessage(snap.id, data));
	try {
		const testimonials = require('./url-review-csat-testimonials');
		const out = await testimonials.queueTestimonial(getFirestore(), snap.id, data);
		if (out.queued) console.log('CSAT testimonial queued:', snap.id, clip(data.host, 80));
	} catch (error) {
		console.error('CSAT testimonial queue failed:', error);
	}
	return null;
});

exports.notifyOwnerOnVisit = withMail.firestore.document('visits/{visitId}').onCreate(async () => null);

const CV_ORIGINS = new Set([
	'https://carlosandmunoz.com',
	'https://www.carlosandmunoz.com',
	'https://kaanmuar.github.io',
	'http://127.0.0.1:8765',
	'http://localhost:8765',
	'http://127.0.0.1:8901',
	'http://localhost:8901',
]);

function decodePlace(value) {
	const raw = String(value || '').replace(/\+/g, ' ');
	try {
		return decodeURIComponent(raw);
	} catch (error) {
		return raw;
	}
}

exports.noteCvVisit = functions.runWith({ maxInstances: 10 }).https.onRequest(async (req, res) => {
	const origin = String(req.get('origin') || '');
	const allowed = CV_ORIGINS.has(origin);
	res.set('Access-Control-Allow-Origin', allowed ? origin : 'https://carlosandmunoz.com');
	res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
	res.set('Access-Control-Allow-Headers', 'Content-Type');
	res.set('Cache-Control', 'no-store');
	if (req.method === 'OPTIONS') {
		res.status(204).send('');
		return;
	}
	if (!allowed || req.method !== 'POST') {
		res.status(allowed ? 405 : 403).json({ error: 'This page cannot note a visit.' });
		return;
	}
	const body = req.body || {};
	const query = /^[A-Za-z0-9=&%_.?+-]{0,120}$/.test(String(body.query || '')) ? String(body.query || '') : '';
	const userAgent = clip(req.get('user-agent'), 300);
	const record = {
		source: 'cv',
		site: 'cv',
		page: clip(body.page || 'index.html', 80) || 'index.html',
		query: query,
		lang: clip(body.lang || 'en', 12) || 'en',
		referrerHost: clip(body.referrerHost || '', 80),
		screen: body.screen === 'phone' ? 'phone' : 'desktop',
		timezone: clip(body.timezone || '', 60),
		languages: clip(body.languages || '', 80),
		title: clip(body.title || '', 120),
		label: siteReport.linkFromQuery(query) || 'cv',
		ip: clip(req.ip || '', 80),
		userAgent: userAgent,
		acceptLanguage: clip(req.get('accept-language'), 120),
		country: clip(req.get('x-appengine-country') || '', 8),
		region: clip(decodePlace(req.get('x-appengine-region') || ''), 80),
		city: clip(decodePlace(req.get('x-appengine-city') || ''), 80),
	};
	const testing = cvTraffic.isTestTraffic(record);
	if (testing) record.test = true;
	const stamp = FieldValue.serverTimestamp();
	const batch = getFirestore().batch();
	batch.set(getFirestore().collection('visits').doc(), Object.assign({}, record, { createdAt: stamp }));
	batch.set(getFirestore().collection('site_events').doc(), {
		site: 'cv',
		kind: 'visit',
		name: 'visit',
		label: record.label,
		lang: record.lang,
		referrerHost: record.referrerHost,
		query: query,
		screen: record.screen,
		page: record.page,
		title: record.title,
		timezone: record.timezone,
		languages: record.languages,
		ip: record.ip,
		userAgent: record.userAgent,
		acceptLanguage: record.acceptLanguage,
		country: record.country,
		region: record.region,
		city: record.city,
		test: testing || undefined,
		createdAt: stamp,
	});
	try {
		await batch.commit();
	} catch (error) {
		console.error('CV visit note failed:', error);
		res.status(500).json({ error: 'The visit was not saved.' });
		return;
	}
	res.status(204).send('');
});

const crypto = require('crypto');
const formGuard = require('./form-guard');

function cleanText(value, max) {
	return String(value == null ? '' : value)
		.trim()
		.slice(0, max);
}

function callerIp(context) {
	const req = context && context.rawRequest;
	if (!req) return '';
	const forwarded = String((req.headers && req.headers['x-forwarded-for']) || '')
		.split(',')[0]
		.trim();
	return String(req.ip || forwarded || '').slice(0, 80);
}

const issueReports = require('./issue-reports');

async function fileUserIssueReport(payload, meta) {
	const token = await githubApp.token();
	if (!token) throw new Error('GitHub is not configured to open an issue.');
	const out = await issueReports.submit(payload, meta, {
		db: getFirestore(),
		FieldValue,
		openIssue: (issue) => openBoardIssue(issue, token),
	});
	if (out.autoFix && out.prompt && out.githubIssue) {
		try {
			await jarvisGithubFix.launchAgent(jarvisGithubCtx(Date.now()), {
				prompt: out.prompt,
				pr: out.githubIssue,
				name: 'User issue #' + out.githubIssue,
				branch: 'main',
			});
			await getFirestore()
				.collection(issueReports.COLLECTION)
				.doc(out.reportId)
				.set({ status: 'agent', agentAt: FieldValue.serverTimestamp() }, { merge: true });
			out.agent = true;
		} catch (error) {
			console.error('User issue #' + out.githubIssue + ' filed, but @cursor was not asked:', error);
			out.agent = false;
			out.agentError = String((error && error.message) || error).slice(0, 200);
		}
	}
	return out;
}

exports.submitGuardedForm = functions
	.runWith({ secrets: SECRETS.turnstileWithGithub, maxInstances: 10 })
	.https.onCall(async (data, context) => {
		const payload = data || {};
		const kind =
			payload.kind === 'rating'
				? 'rating'
				: payload.kind === 'message'
					? 'message'
					: payload.kind === 'issue'
						? 'issue'
						: '';
		if (!kind) throw new functions.https.HttpsError('invalid-argument', 'Unknown form.');
		const ip = callerIp(context);
		if (!(await formGuard.takeFormSlot(getFirestore(), ip))) {
			throw new functions.https.HttpsError(
				'resource-exhausted',
				'Too many posts from this connection. Try again in a few minutes.'
			);
		}
		const check = await formGuard.verifyTurnstile({
			secret: process.env.TURNSTILE_SECRET_KEY,
			token: payload.token,
			ip,
			action: kind,
		});
		if (!check.ok) {
			if (check.reason === 'unreachable' || check.reason === 'config') {
				console.error('Form check could not run:', check.reason);
				throw new functions.https.HttpsError('unavailable', 'The bot check could not run. Try again in a minute.');
			}
			throw new functions.https.HttpsError('permission-denied', 'The bot check did not pass.');
		}

		if (kind === 'issue') {
			const email = cleanText(payload.email, 120).toLowerCase();
			if (email) {
				if (!/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email)) {
					throw new functions.https.HttpsError('invalid-argument', 'Check the email.');
				}
				const blocked = await getFirestore()
					.doc('blocked_senders/' + email)
					.get();
				if (blocked.exists) throw new functions.https.HttpsError('failed-precondition', 'Could not send.');
			}
			try {
				const out = await fileUserIssueReport(payload, {
					ip,
					email,
					name: cleanText(payload.name, 120),
					uid: cleanText(payload.uid || (context.auth && context.auth.uid) || '', 128),
					provider: cleanText(payload.provider, 40),
					ua: cleanText((context.rawRequest && context.rawRequest.headers['user-agent']) || '', 300),
					surface: cleanText(payload.surface, 40) || 'qa-lab',
					pageUrl: cleanText(payload.pageUrl, 500),
					route: cleanText(payload.route, 200),
					lang: cleanText(payload.lang, 16),
					deviceId: cleanText(payload.deviceId, 80),
					build: cleanText(payload.build, 80),
					timezone: cleanText(payload.timezone, 80),
				});
				return {
					ok: true,
					reportId: out.reportId,
					githubIssue: out.githubIssue,
					githubUrl: out.githubUrl,
					autoFix: !!out.autoFix,
					agent: !!out.agent,
				};
			} catch (error) {
				if (String((error && error.message) || '').indexOf('invalid:') === 0) {
					throw new functions.https.HttpsError('invalid-argument', 'Check the report.');
				}
				console.error('Report an issue failed:', error);
				throw new functions.https.HttpsError('internal', 'Could not file the report.');
			}
		}

		const email = cleanText(payload.email, 120).toLowerCase();
		if (!/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email)) {
			throw new functions.https.HttpsError('invalid-argument', 'Check the email.');
		}
		const blocked = await getFirestore()
			.doc('blocked_senders/' + email)
			.get();
		if (blocked.exists) throw new functions.https.HttpsError('failed-precondition', 'Could not send.');
		const name = cleanText(payload.name, 120);
		if (name.length < 2) throw new functions.https.HttpsError('invalid-argument', 'Check the name.');

		if (kind === 'message') {
			const topic = cleanText(payload.topic, 40);
			const message = cleanText(payload.message, 8000);
			const fileURL = cleanText(payload.fileURL, 2048);
			if (!['opportunity', 'inquiry', 'feedback', 'other'].includes(topic) || message.length < 10) {
				throw new functions.https.HttpsError('invalid-argument', 'Check the message.');
			}
			if (fileURL && !/^https:\/\/.+/.test(fileURL)) {
				throw new functions.https.HttpsError('invalid-argument', 'Check the attachment.');
			}
			await getFirestore().collection('messages').add({
				name,
				email,
				topic,
				message,
				fileURL,
				status: 'inbox',
				createdAt: FieldValue.serverTimestamp(),
			});
			return { ok: true };
		}

		const rating = Number(payload.rating);
		const comment = cleanText(payload.comment, 4000);
		if ([1, 2, 3, 4, 5].indexOf(rating) === -1) {
			throw new functions.https.HttpsError('invalid-argument', 'Check the rating.');
		}
		await getFirestore().collection('ratings').add({
			name,
			email,
			rating,
			comment,
			status: 'pending',
			isAnonymous: false,
			createdAt: FieldValue.serverTimestamp(),
		});
		return { ok: true };
	});

// Calls with Carlos (#1971). book.html reads the free slots and books one; Google mails the invite with the Meet
// link. Jarvis's Connect Google Calendar (op calendar-connect) sends Carlos to Google, which comes back to /callback.
const booking = require('./booking');
const bookingMail = require('./booking-mail');
const BOOKING_URL = 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/booking';
const BOOKING_REDIRECT = BOOKING_URL + '/callback';
const BOOKING_STATE_MS = 10 * 60 * 1000;
let bookingToken = { value: '', until: 0 };

function bookingKeys() {
	return {
		clientId: String(process.env.GOOGLE_CALENDAR_CLIENT_ID || '').trim(),
		secret: String(process.env.GOOGLE_CALENDAR_CLIENT_SECRET || '').trim(),
	};
}

// "" when the calendar is not connected yet, so the page says booking is closed instead of failing.
async function bookingAccess() {
	if (bookingToken.value && bookingToken.until > Date.now()) return bookingToken.value;
	const keys = bookingKeys();
	const ref = getFirestore().doc('booking_private/google');
	const snap = await ref.get();
	const refresh = snap.exists ? (snap.data() || {}).refresh : '';
	if (!keys.clientId || !keys.secret || !refresh) return '';
	try {
		const value = await booking.accessToken({ clientId: keys.clientId, secret: keys.secret, refresh });
		bookingToken = { value, until: Date.now() + 45 * 60 * 1000 };
		return value;
	} catch (error) {
		await ref
			.set({ error: clip(error.message, 200), errorAt: new Date().toISOString() }, { merge: true })
			.catch(() => null);
		throw error;
	}
}

async function loadDomainFindingFeedback(db, confidence, email, host, findings) {
	const owner = confidence.ownerHash(email);
	const domain = confidence.domainHash(host);
	const keys = confidence.findingRuleIds(findings);
	if (!owner || !domain || !keys.length) return { mutedRules: [], wontFixRules: [] };
	const col = db.collection('url_review_finding_feedback');
	const snaps = await Promise.all(keys.map((ruleId) => col.doc(confidence.docIdForDomain(ruleId, host, email)).get()));
	const mutedRules = [];
	const wontFixRules = [];
	snaps.forEach((snap, index) => {
		if (!snap.exists) return;
		const type = (snap.data() || {}).feedback_type;
		if (type === 'mute') mutedRules.push(keys[index]);
		else if (type === 'wont_fix') wontFixRules.push(keys[index]);
	});
	return { mutedRules, wontFixRules };
}

async function loadDomainFindingFeedback(db, confidence, email, host, findings) {
	const owner = confidence.ownerHash(email);
	const domain = confidence.domainHash(host);
	const keys = confidence.findingRuleIds(findings);
	if (!owner || !domain || !keys.length) return { mutedRules: [], wontFixRules: [] };
	const col = db.collection('url_review_finding_feedback');
	const snaps = await Promise.all(keys.map((ruleId) => col.doc(confidence.docIdForDomain(ruleId, host, email)).get()));
	const mutedRules = [];
	const wontFixRules = [];
	snaps.forEach((snap, index) => {
		if (!snap.exists) return;
		const type = (snap.data() || {}).feedback_type;
		if (type === 'mute') mutedRules.push(keys[index]);
		else if (type === 'wont_fix') wontFixRules.push(keys[index]);
	});
	return { mutedRules, wontFixRules };
}

async function bookingConnectUrl() {
	const { clientId } = bookingKeys();
	if (!clientId) throw new Error('Set GOOGLE_CALENDAR_CLIENT_ID in functions/.env and redeploy first.');
	const state = crypto.randomBytes(16).toString('hex');
	await getFirestore().doc('booking_private/state').set({ state, at: Date.now() });
	return { url: booking.authUrl(clientId, BOOKING_REDIRECT, state) };
}

function bookingPage(res, text, hash, label) {
	const safe = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	res
		.status(200)
		.set('Content-Type', 'text/html; charset=utf-8')
		.send(
			'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Calls · Jarvis</title>' +
				'<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1d22;font-family:Arial,Helvetica,sans-serif;color:#e6f4f5}main{max-width:440px;margin:16px;text-align:center}a{color:#5fd4dc}</style></head>' +
				'<body><main><p>' +
				safe +
				'</p><p><a href="https://carlosandmunoz.com/admin.html' +
				(hash || '#stats') +
				'">' +
				(label || 'Back to Jarvis') +
				'</a></p></main></body></html>'
		);
}

async function bookingCallback(req, res) {
	const db = getFirestore();
	const saved = await db.doc('booking_private/state').get();
	const s = saved.exists ? saved.data() || {} : {};
	const state = String(req.query.state || '');
	if (!state || state !== s.state || Date.now() - Number(s.at) > BOOKING_STATE_MS) {
		bookingPage(res, 'This link expired. Connect Google Calendar again from Jarvis.');
		return;
	}
	await db.doc('booking_private/state').delete();
	if (req.query.error) {
		bookingPage(res, 'Google did not connect the calendar: ' + clip(req.query.error, 80) + '.');
		return;
	}
	const keys = bookingKeys();
	try {
		const got = await booking.tokenFromCode({
			clientId: keys.clientId,
			secret: keys.secret,
			code: String(req.query.code || ''),
			redirect: BOOKING_REDIRECT,
		});
		await db
			.doc('booking_private/google')
			.set({
				refresh: got.refresh,
				email: got.email,
				scope: got.scope,
				connectedAt: new Date().toISOString(),
				error: '',
			});
		bookingToken = { value: '', until: 0 };
		bookingPage(
			res,
			'Google Calendar is connected' + (got.email ? ' as ' + got.email : '') + '. Visitors can book calls now.'
		);
	} catch (error) {
		console.error('Calendar connect failed:', error);
		bookingPage(res, clip(error.message, 240));
	}
}

function bookingIp(req) {
	return String(req.ip || String(req.get('x-forwarded-for') || '').split(',')[0])
		.trim()
		.slice(0, 80);
}

// The visitor's branded mail for a booked call (#3867): kind "confirm", "24h" or "1h". Google's invite is separate.
async function sendCallMail(kind, id, row) {
	const from = prepareMail();
	if (!from) return false;
	const msg = bookingMail.message(kind, row, { meet: row.meet, icalUid: row.icalUid, id }, from);
	try {
		await mailRetry.send(sgMail, getFirestore(), msg);
	} catch (error) {
		// SendGrid says why in the response body; the logged error shows only "Bad Request".
		const why = error && error.response && error.response.body ? JSON.stringify(error.response.body).slice(0, 600) : '';
		throw new Error(String((error && error.message) || error) + (why ? ' ' + why : ''));
	}
	return true;
}

// Reminder mail 24 hours and 1 hour before a call; each goes once.
async function sendCallReminders(now) {
	const db = getFirestore();
	const snap = await db
		.collection('bookings')
		.where('start', '>', new Date(now).toISOString())
		.where('start', '<=', new Date(now + 25 * 60 * 60 * 1000).toISOString())
		.get();
	const rows = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const due = bookingMail.remindersDue(rows, now);
	let sent = 0;
	for (const item of due) {
		const row = rows.find((r) => r.id === item.id);
		const field = item.kind === '1h' ? 'remind1' : 'remind24';
		// Mark first: a failed send is not retried, so nobody gets the same reminder twice.
		await db
			.collection('bookings')
			.doc(item.id)
			.update({ [field]: new Date(now).toISOString() });
		try {
			if (await sendCallMail(item.kind, item.id, row)) sent += 1;
		} catch (error) {
			console.error('Call reminder failed:', item.id, error);
		}
	}
	return { due: due.length, sent };
}

async function bookCall(body, req) {
	const db = getFirestore();
	const now = Date.now();
	const ip = bookingIp(req);
	if (!(await formGuard.takeFormSlot(db, ip, now)))
		return [
			429,
			{ ok: false, code: 'limit', error: 'Too many tries from this connection. Try again in a few minutes.' },
		];
	const check = await formGuard.verifyTurnstile({
		secret: process.env.TURNSTILE_SECRET_KEY,
		token: body.token,
		ip,
		action: 'booking',
	});
	if (!check.ok) {
		if (check.reason === 'unreachable' || check.reason === 'config')
			return [503, { ok: false, code: 'bot', error: 'The bot check could not run. Try again in a minute.' }];
		return [403, { ok: false, code: 'bot', error: 'The bot check did not pass. Reload the page and try again.' }];
	}
	const read = booking.readBooking(body, now);
	if (!read.ok) return [400, read];
	const b = read.value;
	if ((await db.doc('blocked_senders/' + b.email).get()).exists) return [403, { ok: false, error: 'Could not book.' }];
	const mine = await db.collection('bookings').where('email', '==', b.email).get();
	const ahead = mine.docs.filter(
		(d) => String((d.data() || {}).start || '') > new Date(now).toISOString() && (d.data() || {}).status !== 'cancelled'
	);
	if (ahead.length >= booking.MAX_UPCOMING_PER_EMAIL)
		return [409, { ok: false, code: 'limit', error: 'You already have calls booked. Reply to an invite to move one.' }];
	const token = await bookingAccess();
	if (!token)
		return [503, { ok: false, code: 'closed', error: 'Booking is closed right now. Write to qa@carlosandmunoz.com.' }];
	const start = Date.parse(b.start);
	const busy = await booking.busyTimes({
		token,
		timeMin: new Date(start - 60 * 60 * 1000).toISOString(),
		timeMax: new Date(Date.parse(b.end) + 60 * 60 * 1000).toISOString(),
	});
	if (!booking.freeSlots(busy, { type: b.type, now }).includes(b.start))
		return [409, { ok: false, code: 'taken', error: 'That time was just taken. Pick another one.' }];
	const ref = db.collection('bookings').doc();
	const made = await booking.createEvent({ token, booking: b, id: ref.id });
	const row = Object.assign({}, b, made, {
		status: 'booked',
		createdAt: new Date(now).toISOString(),
		expireAt: new Date(Date.parse(b.end) + 180 * 24 * 60 * 60 * 1000),
	});
	await ref.set(row);
	const label = booking.LABELS.en[b.type];
	const when = new Date(start).toLocaleString('en-US', {
		timeZone: booking.TZ,
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
	});
	// The owner mail wears the look of the call's site (#3867): URL Review Fusion for the review calls, the CV card for the rest.
	const eyebrow =
		(bookingMail.lookOf(b.type) === 'review' ? 'QA-lab URL Review' : 'Carlos Muñoz CV') + ' · Call booked';
	await Promise.all([
		sendOwnerEmail({
			subject: 'Call booked: ' + b.name + ', ' + when,
			intro:
				label + ' with ' + b.name + '. Google sent the invite, and a branded confirmation went to ' + b.email + '.',
			rows: booking.ownerRows(row),
			body: b.note,
			respondUrl: made.htmlLink,
			buttonLabel: 'Open in Google Calendar',
			eyebrow,
		}).catch((error) => console.error('Booking owner mail failed:', error)),
		sendCallMail('confirm', ref.id, row).catch((error) => console.error('Booking confirmation mail failed:', error)),
		pushOwner(jarvisMailPush.callMessage(ref.id, Object.assign({ label }, row), when)),
	]);
	return [200, { ok: true, start: b.start, end: b.end, meet: made.meet }];
}

exports.callReminders = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.booking }),
	'callReminders',
	() => sendCallReminders(Date.now())
);

exports.booking = functions.runWith({ maxInstances: 5, secrets: SECRETS.booking }).https.onRequest(async (req, res) => {
	if (req.method === 'GET' && /\/callback\/?$/.test(req.path)) {
		// Connect YouTube and Connect Mastodon (#1990) come back here too: the Google OAuth client allows this one redirect.
		const engaged = await require('./engagement-act')
			.connectCallback(engagementDeps(), req.query, BOOKING_REDIRECT, bookingKeys())
			.catch((error) => ({ ok: false, message: clip(error.message, 240) }));
		if (engaged) {
			bookingPage(res, engaged.message, '#stats/engagement/7', 'Back to Engagement');
			return;
		}
		await bookingCallback(req, res);
		return;
	}
	const origin = String(req.get('origin') || '');
	const allowed = CV_ORIGINS.has(origin);
	res.set('Access-Control-Allow-Origin', allowed ? origin : 'https://carlosandmunoz.com');
	res.set('Vary', 'Origin');
	res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
	res.set('Access-Control-Allow-Headers', 'Content-Type');
	res.set('Cache-Control', 'no-store');
	if (req.method === 'OPTIONS') {
		res.status(204).send('');
		return;
	}
	if (!allowed || req.method !== 'POST') {
		res.status(allowed ? 405 : 403).json({ ok: false, error: 'This page cannot book calls.' });
		return;
	}
	const body = req.body || {};
	try {
		if (body.op === 'slots') {
			const token = await bookingAccess();
			if (!token) {
				res.json({ ok: true, open: false, tz: booking.TZ, slots: [] });
				return;
			}
			const now = Date.now();
			const busy = await booking.busyTimes(Object.assign({ token }, booking.busyWindow(now)));
			res.json({ ok: true, open: true, tz: booking.TZ, slots: booking.freeSlots(busy, { type: body.type, now }) });
		} else if (body.op === 'book') {
			const [status, out] = await bookCall(body, req);
			res.status(status).json(out);
		} else {
			res.status(400).json({ ok: false, error: 'Unknown op.' });
		}
	} catch (error) {
		console.error('Booking failed:', error);
		res.status(502).json({ ok: false, error: 'Booking is not working right now. Write to qa@carlosandmunoz.com.' });
	}
});

function bogotaParts(date) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/Bogota',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(date);
	const read = (type) => Number(parts.find((part) => part.type === type).value);
	return { year: read('year'), month: read('month'), day: read('day') };
}

function bogotaStart(year, month, day) {
	return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

function shiftParts(parts, days) {
	const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
	return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

function dateStamp(parts) {
	return parts.year + '-' + String(parts.month).padStart(2, '0') + '-' + String(parts.day).padStart(2, '0');
}

function quarterWindow(now) {
	const endMs = now.getTime();
	const end = new Date(endMs - (endMs % (15 * 60 * 1000)));
	const start = new Date(end.getTime() - 15 * 60 * 1000);
	const clock = new Intl.DateTimeFormat('en-GB', {
		timeZone: 'America/Bogota',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
	}).format(end);
	return { start: start, end: end, label: dateStamp(bogotaParts(end)) + ' ' + clock };
}

function previousQuarter(current) {
	return {
		start: new Date(current.start.getTime() - 15 * 60 * 1000),
		end: current.start,
		phrase: 'previous 15 minutes',
	};
}

// URL-review period reports still use a 15-minute window (#4234). CV site visit mail is daily (#5158).

function reportWindow(period, now) {
	const today = bogotaParts(now);
	if (period === 'daily') {
		const start = shiftParts(today, -1);
		return {
			start: bogotaStart(start.year, start.month, start.day),
			end: bogotaStart(today.year, today.month, today.day),
			label: dateStamp(start),
		};
	}
	if (period === 'weekly') {
		const start = shiftParts(today, -7);
		return {
			start: bogotaStart(start.year, start.month, start.day),
			end: bogotaStart(today.year, today.month, today.day),
			label: dateStamp(start),
		};
	}
	const firstThis = { year: today.year, month: today.month, day: 1 };
	const firstPrev =
		today.month === 1
			? { year: today.year - 1, month: 12, day: 1 }
			: { year: today.year, month: today.month - 1, day: 1 };
	return {
		start: bogotaStart(firstPrev.year, firstPrev.month, firstPrev.day),
		end: bogotaStart(firstThis.year, firstThis.month, firstThis.day),
		label: dateStamp(firstPrev).slice(0, 7),
	};
}

const ACTION_LABELS = {
	share_cv: 'Share',
	open_simulator: 'Open studio',
	open_qa_lab: 'Open lab',
	open_contact_widget: 'Contact',
	submit_message: 'Message',
	submit_rating: 'Rating',
	sim_run_sprint: 'Sprint start',
	sim_sprint_complete: 'Sprint finish',
	site_tour_start: 'Tour',
	open_clip: 'Clip',
	company_site: 'Company site',
};

const EXPORT_LABELS = {
	export_cv: 'CV file',
	print_cv: 'Print',
	lab_report: 'Lab report',
	studio_report: 'Studio report',
};

function actionTitle(row) {
	const raw = String(row.name || 'click').slice(0, 40);
	const title = ACTION_LABELS[raw] || raw;
	const detail = String(row.label || '')
		.trim()
		.slice(0, 40);
	if ((raw === 'site_tour_start' || raw === 'open_clip' || raw === 'company_site') && detail && detail !== 'start') {
		return title + ' (' + detail + ')';
	}
	return title;
}

function bump(map, key) {
	const name = String(key || '').slice(0, 80);
	if (!name) return;
	map[name] = (map[name] || 0) + 1;
}

const PLAIN_VISIT_LABELS = { cv: true, studio: true, lab: true, popup: true, direct: true };

function linkCode(label) {
	const code = String(label || '')
		.trim()
		.toLowerCase();
	if (!code || code.length > 40 || PLAIN_VISIT_LABELS[code]) return '';
	if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)) return '';
	return code;
}

function eventDate(row) {
	const value = row && row.createdAt;
	if (!value) return null;
	if (typeof value.toDate === 'function') return value.toDate();
	if (value instanceof Date) return value;
	if (value._seconds) return new Date(value._seconds * 1000);
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function bogotaHour(date) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/Bogota',
		hour: '2-digit',
		hourCycle: 'h23',
	}).formatToParts(date);
	const hour = parts.find((part) => part.type === 'hour');
	return hour ? Number(hour.value) % 24 : 0;
}

function tallyLine(map, limit) {
	const keys = Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
	if (!keys.length) return 'None';
	return keys
		.slice(0, limit || 40)
		.map((key) => key + ' ' + map[key])
		.join(', ');
}

function peakKey(map) {
	const keys = Object.keys(map);
	if (!keys.length) return '';
	keys.sort((a, b) => map[b] - map[a] || a.localeCompare(b));
	return keys[0];
}

function hourLine(hours) {
	const key = peakKey(hours);
	if (!key) return 'None';
	const hour = Number(key);
	const next = String((hour + 1) % 24).padStart(2, '0');
	return key + ':00–' + next + ':00 (' + hours[key] + ' opens)';
}

function dayLine(days) {
	const key = peakKey(days);
	if (!key) return 'None';
	return key + ' (' + days[key] + ' opens)';
}

function screenLine(screens) {
	return 'Phone ' + screens.phone + ', desktop ' + screens.desktop + ', unrecorded ' + screens.unrecorded;
}

function linkLine(map) {
	const keys = Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
	if (!keys.length) return '';
	return keys
		.slice(0, 40)
		.map((key) => key + ' ' + map[key])
		.join(', ');
}

function summarizeEvents(rows) {
	const sites = {
		cv: { opens: 0, clicks: 0, exports: 0, runs: 0 },
		studio: { opens: 0, clicks: 0, exports: 0, runs: 0 },
		lab: { opens: 0, clicks: 0, exports: 0, runs: 0 },
		review: { opens: 0, clicks: 0, exports: 0, runs: 0 },
	};
	const exportsBy = {};
	const actions = {};
	const langs = {};
	const referrers = {};
	const days = {};
	const hours = {};
	const screens = { phone: 0, desktop: 0, unrecorded: 0 };
	const linkOpens = {};
	const pages = {};
	const countries = {};
	const cities = {};
	const zones = {};
	let opens = 0;
	let clicks = 0;
	let exportsCount = 0;
	let runs = 0;
	rows.forEach((row) => {
		const bucket = sites[row.site] || sites.cv;
		bump(pages, row.page);
		bump(countries, row.country);
		bump(cities, row.city);
		bump(zones, row.timezone);
		if (row.kind === 'visit') {
			opens += 1;
			bucket.opens += 1;
			const code = linkCode(row.label);
			if (code) bump(linkOpens, code);
			bump(langs, row.lang || 'en');
			bump(referrers, siteReport.visitSource(row));
			const screen = row.screen === 'phone' || row.screen === 'desktop' ? row.screen : 'unrecorded';
			screens[screen] += 1;
			const when = eventDate(row);
			if (when) {
				bump(days, dateStamp(bogotaParts(when)));
				bump(hours, String(bogotaHour(when)).padStart(2, '0'));
			}
		} else if (row.kind === 'export') {
			exportsCount += 1;
			bucket.exports += 1;
			const raw = String(row.name || 'export').slice(0, 40);
			const label = EXPORT_LABELS[raw] || raw;
			bump(exportsBy, row.label ? label + ' (' + String(row.label).slice(0, 40) + ')' : label);
		} else if (row.kind === 'run') {
			runs += 1;
			bucket.runs += 1;
		} else {
			clicks += 1;
			bucket.clicks += 1;
			bump(actions, actionTitle(row));
		}
	});
	return {
		opens: opens,
		clicks: clicks,
		exports: exportsCount,
		runs: runs,
		sites: sites,
		exportsBy: exportsBy,
		actions: actions,
		langs: langs,
		referrers: referrers,
		days: days,
		hours: hours,
		screens: screens,
		linkOpens: linkOpens,
		pages: pages,
		countries: countries,
		cities: cities,
		zones: zones,
		busiestDay: dayLine(days),
		busiestHour: hourLine(hours),
	};
}

function previousWindow(period, current) {
	const start = bogotaParts(current.start);
	if (period === 'daily') {
		const prev = shiftParts(start, -1);
		return { start: bogotaStart(prev.year, prev.month, prev.day), end: current.start, phrase: 'previous day' };
	}
	if (period === 'weekly') {
		const prev = shiftParts(start, -7);
		return { start: bogotaStart(prev.year, prev.month, prev.day), end: current.start, phrase: 'previous 7 days' };
	}
	const first =
		start.month === 1
			? { year: start.year - 1, month: 12, day: 1 }
			: { year: start.year, month: start.month - 1, day: 1 };
	return { start: bogotaStart(first.year, first.month, first.day), end: current.start, phrase: 'previous month' };
}

function compareLine(summary, previous, phrase) {
	return (
		'opens ' +
		summary.opens +
		' vs ' +
		previous.opens +
		', clicks ' +
		summary.clicks +
		' vs ' +
		previous.clicks +
		', exports ' +
		summary.exports +
		' vs ' +
		previous.exports +
		', lab runs ' +
		summary.runs +
		' vs ' +
		previous.runs +
		' (' +
		phrase +
		')'
	);
}

function isHubEvent(row) {
	return row.kind === 'view' || /^(hub|post)_/.test(String(row.name || ''));
}

async function loadEvents(start, end) {
	const rows = [];
	let cursor = null;
	for (;;) {
		let query = getFirestore()
			.collection('site_events')
			.where('createdAt', '>=', Timestamp.fromDate(start))
			.where('createdAt', '<', Timestamp.fromDate(end))
			.orderBy('createdAt', 'asc')
			.limit(400);
		if (cursor) query = query.startAfter(cursor);
		const snap = await query.get();
		if (snap.empty) break;
		// Social hub views and clicks are counted by refreshSocialHubStats, not in the site reports.
		snap.forEach((doc) => {
			const row = doc.data() || {};
			if (!isHubEvent(row)) rows.push(row);
		});
		cursor = snap.docs[snap.docs.length - 1];
		if (snap.size < 400 || rows.length >= 20000) break;
	}
	return rows;
}

async function countCreated(name, start, end) {
	const snap = await getFirestore()
		.collection(name)
		.where('createdAt', '>=', Timestamp.fromDate(start))
		.where('createdAt', '<', Timestamp.fromDate(end))
		.count()
		.get();
	return snap.data().count;
}

async function sendPeriodReport(period) {
	const window = reportWindow(period, new Date());
	const earlier = previousWindow(period, window);
	const id = period + '-' + window.label;
	const events = (await loadEvents(window.start, window.end)).filter((row) => row.site !== 'review');
	const previousEvents = (await loadEvents(earlier.start, earlier.end)).filter((row) => row.site !== 'review');
	const split = cvTraffic.splitTraffic(events);
	const previousSplit = cvTraffic.splitTraffic(previousEvents);
	let messageRows = [];
	let ratingRows = [];
	try {
		const startStamp = Timestamp.fromDate(window.start);
		const endStamp = Timestamp.fromDate(window.end);
		messageRows = await loadBound('messages', 'createdAt', startStamp, endStamp);
		ratingRows = await loadBound('ratings', 'createdAt', startStamp, endStamp);
	} catch (countError) {
		console.error(period + ' inbox load skipped:', countError);
	}
	const realMessages = messageRows.filter((row) => !cvTraffic.isTestTraffic(row));
	const realRatings = ratingRows.filter((row) => !cvTraffic.isTestTraffic(row));
	const ref = getFirestore().collection('site_reports').doc(id);
	const claimed = await getFirestore().runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() || {} : {};
		if (data.emailedAt) return false;
		tx.set(ref, { period: period, label: window.label, sending: true }, { merge: true });
		return true;
	});
	if (!claimed) return null;
	try {
		const summary = summarizeEvents(split.real);
		const previous = summarizeEvents(previousSplit.real);
		const testSummary = summarizeEvents(split.testing);
		const messages = realMessages.length;
		const ratings = realRatings.length;
		const siteLine = (name) => {
			const row = summary.sites[name];
			return row.opens + ' opens, ' + row.clicks + ' clicks, ' + row.exports + ' exports, ' + row.runs + ' runs';
		};
		await ref.set(
			{
				period: period,
				label: window.label,
				start: Timestamp.fromDate(window.start),
				end: Timestamp.fromDate(window.end),
				opens: summary.opens,
				clicks: summary.clicks,
				exports: summary.exports,
				runs: summary.runs,
				testing: {
					opens: testSummary.opens,
					clicks: testSummary.clicks,
					exports: testSummary.exports,
					runs: testSummary.runs,
				},
				sites: summary.sites,
				exportsBy: summary.exportsBy,
				actions: summary.actions,
				langs: summary.langs,
				referrers: summary.referrers,
				days: summary.days,
				hours: summary.hours,
				screens: summary.screens,
				linkOpens: summary.linkOpens,
				pages: summary.pages,
				countries: summary.countries,
				cities: summary.cities,
				zones: summary.zones,
				busiestDay: summary.busiestDay,
				busiestHour: summary.busiestHour,
				previous: { opens: previous.opens, clicks: previous.clicks, exports: previous.exports, runs: previous.runs },
				messages: messages,
				ratings: ratings,
				createdAt: FieldValue.serverTimestamp(),
			},
			{ merge: true }
		);
		const title = period.charAt(0).toUpperCase() + period.slice(1);
		const rows = [
			{ label: 'Real opens', value: String(summary.opens) },
			{ label: 'Real clicks', value: String(summary.clicks) },
			{ label: 'Real exports', value: String(summary.exports) },
			{ label: 'Real lab runs', value: String(summary.runs) },
			{
				label: 'Testing',
				value:
					'test opens ' +
					testSummary.opens +
					', clicks ' +
					testSummary.clicks +
					', exports ' +
					testSummary.exports +
					', runs ' +
					testSummary.runs,
			},
			{ label: 'Link opens', value: linkLine(summary.linkOpens) },
			{ label: 'Versus (real)', value: compareLine(summary, previous, earlier.phrase) },
			{ label: 'CV', value: siteLine('cv') },
			{ label: 'Studio', value: siteLine('studio') },
			{ label: 'Lab', value: siteLine('lab') },
			{ label: 'Languages', value: tallyLine(summary.langs) },
			{ label: 'Referrers', value: tallyLine(summary.referrers) },
			{ label: 'Actions', value: tallyLine(summary.actions) },
			{ label: 'Export types', value: tallyLine(summary.exportsBy) },
			{ label: 'Screen', value: screenLine(summary.screens) },
			{ label: 'Pages', value: tallyLine(summary.pages) },
			{ label: 'Countries', value: tallyLine(summary.countries) },
			{ label: 'Cities', value: tallyLine(summary.cities) },
			{ label: 'Time zones', value: tallyLine(summary.zones) },
			{ label: 'Hours', value: tallyLine(summary.hours, 24) + ' America/Bogota' },
			{ label: 'Days', value: tallyLine(summary.days, 31) },
			{ label: 'Busiest hour', value: summary.busiestHour + ' America/Bogota' },
		];
		if (period !== 'daily') rows.push({ label: 'Busiest day', value: summary.busiestDay });
		rows.push({ label: 'Messages', value: String(messages) });
		rows.push({ label: 'Ratings', value: String(ratings) });
		const sent = await sendOwnerEmail({
			subject: title + ' CV site — ' + window.label,
			intro: title + ' CV site report for ' + window.label,
			rows: rows,
			body: [
				siteReport.splitReportBody(split.real, split.testing, actionTitle),
				siteReport.inboxBody(realMessages, realRatings),
			]
				.filter(Boolean)
				.join('\n\n'),
			respondUrl: 'https://carlosandmunoz.com/admin.html',
			buttonLabel: 'Open statistics',
		});
		if (!sent) throw new Error('Site report email was not sent.');
		await ref.set({ emailedAt: FieldValue.serverTimestamp(), sending: false }, { merge: true });
	} catch (error) {
		await ref.set({ sending: false }, { merge: true });
		console.error(period + ' site report failed:', error);
		throw error;
	}
	return null;
}

exports.emailDailySiteReport = scheduled(withMail, 'emailDailySiteReport', async () =>
	(await mailOn('siteDaily')) ? sendPeriodReport('daily') : 'mail off in Jarvis settings'
);
exports.emailWeeklySiteReport = scheduled(withMail, 'emailWeeklySiteReport', () => sendPeriodReport('weekly'));
exports.emailMonthlySiteReport = scheduled(withMail, 'emailMonthlySiteReport', () => sendPeriodReport('monthly'));

async function loadCvLeads(start, end) {
	return loadBound('cv_leads', 'createdAt', Timestamp.fromDate(start), Timestamp.fromDate(end));
}

async function sendCvLeadsReport(period) {
	const window = reportWindow(period, new Date());
	const id = 'cv-leads-' + period + '-' + window.label;
	const leads = (await loadCvLeads(window.start, window.end)).filter((row) => !row.test && !cvTraffic.isTestTraffic(row));
	if (!leads.length) return null;
	const ref = getFirestore().collection('site_reports').doc(id);
	const claimed = await getFirestore().runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() || {} : {};
		if (data.emailedAt) return false;
		tx.set(ref, { period: 'cv-leads-' + period, label: window.label, sending: true }, { merge: true });
		return true;
	});
	if (!claimed) return null;
	try {
		const byAction = {};
		leads.forEach((row) => {
			const key = String(row.action || row.name || 'lead').slice(0, 40);
			byAction[key] = (byAction[key] || 0) + 1;
		});
		const title = period.charAt(0).toUpperCase() + period.slice(1);
		await ref.set(
			{
				period: 'cv-leads-' + period,
				label: window.label,
				start: Timestamp.fromDate(window.start),
				end: Timestamp.fromDate(window.end),
				leads: leads.length,
				byAction: byAction,
				createdAt: FieldValue.serverTimestamp(),
			},
			{ merge: true }
		);
		const sent = await sendOwnerEmail({
			subject: title + ' CV downloads — ' + window.label,
			intro: title + ' real CV downloads, exports, and shares for ' + window.label,
			rows: [
				{ label: 'People actions', value: String(leads.length) },
				{ label: 'By action', value: tallyLine(byAction) },
			],
			body: siteReport.leadReportBody(leads),
			respondUrl: 'https://carlosandmunoz.com/admin.html',
			buttonLabel: 'Open statistics',
		});
		if (!sent) throw new Error('CV leads report email was not sent.');
		await ref.set({ emailedAt: FieldValue.serverTimestamp(), sending: false }, { merge: true });
	} catch (error) {
		await ref.set({ sending: false }, { merge: true });
		console.error(period + ' CV leads report failed:', error);
		throw error;
	}
	return null;
}

exports.emailDailyCvLeadsReport = scheduled(withMail, 'emailDailyCvLeadsReport', async () =>
	(await mailOn('cvLeadsDaily')) ? sendCvLeadsReport('daily') : 'mail off in Jarvis settings'
);
exports.emailWeeklyCvLeadsReport = scheduled(withMail, 'emailWeeklyCvLeadsReport', async () =>
	(await mailOn('cvLeadsWeekly')) ? sendCvLeadsReport('weekly') : 'mail off in Jarvis settings'
);
exports.emailMonthlyCvLeadsReport = scheduled(withMail, 'emailMonthlyCvLeadsReport', async () =>
	(await mailOn('cvLeadsMonthly')) ? sendCvLeadsReport('monthly') : 'mail off in Jarvis settings'
);

exports.noteCvLead = functions.runWith({ maxInstances: 10, secrets: SECRETS.mail }).https.onRequest(async (req, res) => {
	const origin = String(req.get('origin') || '');
	const allowed = CV_ORIGINS.has(origin);
	res.set('Access-Control-Allow-Origin', allowed ? origin : 'https://carlosandmunoz.com');
	res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
	res.set('Access-Control-Allow-Headers', 'Content-Type');
	res.set('Cache-Control', 'no-store');
	if (req.method === 'OPTIONS') {
		res.status(204).send('');
		return;
	}
	if (!allowed || req.method !== 'POST') {
		res.status(allowed ? 405 : 403).json({ ok: false, error: 'This page cannot note a CV lead.' });
		return;
	}
	const body = req.body || {};
	const check = cvLeadEmail.isAcceptableLeadEmail(body.email);
	if (!check.ok) {
		res.status(400).json({ ok: false, error: 'Enter a real email address.', reason: check.reason });
		return;
	}
	const action = /^(export|share|download)$/.test(String(body.action || '')) ? String(body.action) : 'export';
	const record = {
		email: check.email,
		action: action,
		name: clip(body.name || (action === 'share' ? 'share_cv' : 'export_cv'), 40),
		label: clip(body.label || '', 80),
		lang: clip(body.lang || 'en', 12) || 'en',
		page: clip(body.page || 'index.html', 80) || 'index.html',
		title: clip(body.title || '', 120),
		referrerHost: clip(body.referrerHost || '', 80),
		screen: body.screen === 'phone' ? 'phone' : 'desktop',
		timezone: clip(body.timezone || '', 60),
		languages: clip(body.languages || '', 80),
		ip: clip(req.ip || '', 80),
		userAgent: clip(req.get('user-agent'), 300),
		acceptLanguage: clip(req.get('accept-language'), 120),
		country: clip(req.get('x-appengine-country') || '', 8),
		region: clip(decodePlace(req.get('x-appengine-region') || ''), 80),
		city: clip(decodePlace(req.get('x-appengine-city') || ''), 80),
		test: false,
		createdAt: FieldValue.serverTimestamp(),
	};
	if (cvTraffic.isTestTraffic(record)) {
		res.status(204).send('');
		return;
	}
	try {
		await getFirestore().collection('cv_leads').add(record);
	} catch (error) {
		console.error('CV lead note failed:', error);
		res.status(500).json({ ok: false, error: 'The lead was not saved.' });
		return;
	}
	res.status(204).send('');
});

exports.notifyOwnerOnCvLead = withMail.firestore.document('cv_leads/{leadId}').onCreate(async (snap) => {
	const data = snap.data() || {};
	if (data.test || cvTraffic.isTestTraffic(data)) return null;
	const action = String(data.action || '');
	// Instant mail only when a real person took a copy of the CV (#5158). Shares wait for digests.
	if (action !== 'download' && action !== 'export') return null;
	const email = cvLeadEmail.normalize(data.email);
	if (!email) return null;
	try {
		if (!(await mailOn('cvLeadInstant'))) return null;
		const key = crypto.createHash('sha256').update(email).digest('hex').slice(0, 32);
		const pingRef = getFirestore().collection('cv_lead_pings').doc(key);
		const now = Date.now();
		const claimed = await getFirestore().runTransaction(async (tx) => {
			const ping = await tx.get(pingRef);
			const prev = ping.exists ? ping.data() || {} : {};
			const last = prev.at && typeof prev.at.toMillis === 'function' ? prev.at.toMillis() : 0;
			if (last && now - last < 15 * 60 * 1000) return false;
			tx.set(pingRef, { email: email, at: Timestamp.fromMillis(now), leadId: snap.id }, { merge: true });
			return true;
		});
		if (!claimed) return null;
		const place = [data.city, data.region, data.country].filter(Boolean).join(', ');
		await sendOwnerEmail({
			subject: 'CV ' + clip(action || 'download', 40) + ' — ' + clip(email, 60),
			intro: 'Someone downloaded or exported your CV',
			rows: [
				{ label: 'Email', value: clip(email, 120) },
				{ label: 'Action', value: clip(action || data.name, 40) },
				{ label: 'Detail', value: clip(data.label, 80) },
				{ label: 'Page', value: clip(data.page, 80) },
				{ label: 'Place', value: clip(place, 120) },
				{ label: 'Referrer', value: clip(data.referrerHost || 'Direct', 80) },
				{ label: 'Screen', value: data.screen === 'phone' || data.screen === 'desktop' ? data.screen : '' },
				{ label: 'Time zone', value: clip(data.timezone, 60) },
				{ label: 'Browser', value: clip(data.userAgent, 300) },
			],
			respondUrl: 'https://carlosandmunoz.com/admin.html',
			buttonLabel: 'Open statistics',
		});
	} catch (error) {
		console.error('CV lead notification failed:', error);
	}
	return null;
});

const reviewMail = require('./url-review-mail');
const webhookIdem = require('./webhook-idempotency');
const stripeWebhook = require('./stripe-webhook');

async function loadBound(name, field, startVal, endVal, options) {
	const pageSize = (options && options.pageSize) || 400;
	const map = (options && options.map) || ((row) => row);
	const rows = [];
	let cursor = null;
	for (;;) {
		let query = getFirestore()
			.collection(name)
			.where(field, '>=', startVal)
			.where(field, '<', endVal)
			.orderBy(field, 'asc')
			.limit(pageSize);
		if (cursor) query = query.startAfter(cursor);
		const snap = await query.get();
		if (snap.empty) break;
		snap.forEach((doc) => rows.push(map(Object.assign({ id: doc.id }, doc.data() || {}))));
		cursor = snap.docs[snap.docs.length - 1];
		if (snap.size < pageSize || rows.length >= 5000) break;
	}
	return rows;
}

// Each url_reviews row holds its whole report, so they are read in small pages and kept slim.
function loadReviewRows(startIso, endIso) {
	return loadBound('url_reviews', 'createdAt', startIso, endIso, { pageSize: 50, map: reviewMail.slimReview });
}

function loadSummaries(name, fields, start, end) {
	return getFirestore()
		.collection(name)
		.where('at', '>=', start.toISOString())
		.where('at', '<', end.toISOString())
		.select(...fields)
		.limit(2000)
		.get()
		.then((snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())));
}

// What went out after the reviews in a period. Single-field ranges only, so no composite index is needed.
async function loadFollowUp(start, end) {
	const db = getFirestore();
	const within = (name, field, fields) =>
		db
			.collection(name)
			.where(field, '>=', start)
			.where(field, '<', end)
			.select(...fields)
			.limit(5000)
			.get()
			.then((snap) => snap.docs.map((doc) => doc.data()));
	const [notes, notices, unlisted, replies, redemptions] = await Promise.all([
		within('url_review_notes', 'createdAt', ['status']),
		within('url_review_owner_notice_log', 'sentAt', ['domain']),
		within('url_review_unlisted', 'at', ['via']),
		within('url_review_owner_replies', 'at', ['kind']),
		within('url_review_redemptions', 'at', ['test']),
	]);
	return {
		notes: notes.filter((row) => row.status === 'follow-note').length,
		stops: notes.filter((row) => row.status === 'follow-stop').length,
		notices: notices.length,
		unlisted: unlisted.length,
		replies: replies.length,
		redemptions: redemptions.filter((row) => !row.test).length,
	};
}

// A failure bug seen closed on GitHub is marked once, so only the open ones are asked about again.
async function loadFailureBugs() {
	const snap = await getFirestore().collection('url_review_failure_bugs').get();
	const token = await githubApp.token();
	return Promise.all(
		snap.docs.map(async (doc) => {
			const bug = Object.assign({ key: doc.id }, doc.data());
			if (!bug.issue || bug.closedAt) return bug;
			try {
				const res = await fetch('https://api.github.com/repos/' + BUG_REPO + '/issues/' + bug.issue, {
					headers: Object.assign(
						{
							Accept: 'application/vnd.github+json',
							'User-Agent': 'qa-lab-url-review',
							'X-GitHub-Api-Version': '2022-11-28',
						},
						token ? { Authorization: 'Bearer ' + token } : {}
					),
				});
				const issue = res.ok ? await res.json() : null;
				if (issue && issue.state === 'closed') {
					bug.closedAt = issue.closed_at || new Date().toISOString();
					await doc.ref.update({ closedAt: bug.closedAt });
				}
			} catch (error) {
				console.error('Failure bug #' + bug.issue + ' state was not read:', error);
			}
			return bug;
		})
	);
}

// Sweeps, Jarvis runs, tests and our own addresses are counted apart from the reviews people asked for (#3194).
function askedFor(rows) {
	return rows.filter((row) => !jarvisCore.reviewOrigin(row));
}

async function sendReviewPeriodReport(period) {
	const window = period === 'quarter' ? quarterWindow(new Date()) : reportWindow(period, new Date());
	const earlier = period === 'quarter' ? previousQuarter(window) : previousWindow(period, window);
	const id = 'review-' + period + '-' + window.label.replace(/[\s:]/g, '-');
	const startStamp = Timestamp.fromDate(window.start);
	const endStamp = Timestamp.fromDate(window.end);
	const [opens, allReviews, captures, alerts, pageEvents, failed, priorFailed, reruns, fixes] = await Promise.all([
		loadBound('url_review_opens', 'createdAt', startStamp, endStamp),
		loadReviewRows(window.start.toISOString(), window.end.toISOString()),
		loadBound('url_review_captures', 'at', window.start.toISOString(), window.end.toISOString()),
		loadBound('url_review_alerts', 'at', window.start.toISOString(), window.end.toISOString()),
		loadEvents(window.start, window.end).then((rows) => rows.filter((row) => row.site === 'review')),
		loadSummaries('url_review_failures', reviewFailures.SUMMARY_FIELDS, window.start, window.end),
		loadSummaries('url_review_failures', ['kind', 'cause'], earlier.start, window.start),
		loadSummaries('url_review_reruns', reviewFailures.RERUN_FIELDS, window.start, window.end),
		loadBound('url_review_fix_requests', 'createdAt', window.start.toISOString(), window.end.toISOString()).catch(
			(error) => {
				console.error('Fix requests for the review report were not read:', error);
				return [];
			}
		),
	]);
	const reviews = askedFor(allReviews);
	const ourRuns = jarvisCore.splitReviews(allReviews);
	const ours = { total: ourRuns.ours.length, kinds: ourRuns.kinds };
	// Quarter-hour: only when a real person ran a review. Opens, captures, alerts,
	// page events and our sweeps/tests alone must not mail (#4234).
	if (period === 'quarter' && !reviews.length) return null;
	const ref = getFirestore().collection('url_review_reports').doc(id);
	const claimed = await getFirestore().runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() || {} : {};
		if (data.emailedAt) return false;
		tx.set(ref, { period: period, label: window.label, sending: true }, { merge: true });
		return true;
	});
	if (!claimed) return null;
	try {
		const summary = reviewMail.summarizePeriod(opens, reviews, captures, alerts);
		const [priorOpens, priorReviews] = await Promise.all([
			loadBound('url_review_opens', 'createdAt', Timestamp.fromDate(earlier.start), startStamp),
			loadReviewRows(earlier.start.toISOString(), window.start.toISOString()).then(askedFor),
		]);
		const previous = reviewMail.summarizePeriod(priorOpens, priorReviews, [], []);
		const followUp =
			period === 'quarter' ? null : await loadFollowUp(window.start.toISOString(), window.end.toISOString());
		const quiet = period === 'quarter' && !failed.length && !reruns.length;
		const failures = reviewFailures.periodFailures({
			failures: failed,
			previous: priorFailed,
			reruns,
			bugs: quiet ? [] : await loadFailureBugs(),
			phrase: earlier.phrase,
			deskUrl: REVIEW_FN_URL + '/desk/failures',
		});
		await ref.set(
			{
				period: period,
				label: window.label,
				start: startStamp,
				end: endStamp,
				opens: summary.opens,
				reviews: summary.reviews,
				captures: summary.captures,
				alerts: summary.alerts,
				paidUsd: summary.paidUsd,
				paidCount: summary.paidCount,
				paidKinds: summary.paidKinds,
				paidRuns: summary.paidRuns,
				visitors: summary.visitors,
				claims: summary.claims,
				turnedAway: summary.turnedAway,
				averageScore: summary.averageScore,
				mailed: summary.mailed,
				followUp: followUp,
				ours: ours,
				pages: summary.pages,
				countries: summary.countries,
				cities: summary.cities,
				langs: summary.langs,
				referrers: summary.referrers,
				screens: summary.screens,
				zones: summary.zones,
				hours: summary.hours,
				statuses: summary.statuses,
				hosts: summary.hosts,
				frameworks: summary.frameworks,
				reasons: summary.reasons,
				captureKinds: summary.captureKinds,
				previous: { opens: previous.opens, reviews: previous.reviews, paidUsd: previous.paidUsd },
				failures: {
					failed: failures.failed,
					stopped: failures.stopped,
					previous: failures.previous,
					cleared: failures.cleared,
					causes: failures.causes,
					hosts: failures.hosts,
					reruns: failures.reruns,
					openBugs: failures.openBugs,
				},
				createdAt: FieldValue.serverTimestamp(),
			},
			{ merge: true }
		);
		const title = period === 'quarter' ? '15-minute' : period.charAt(0).toUpperCase() + period.slice(1);
		const pageBody = pageEvents.length ? siteReport.reportBody(pageEvents, actionTitle) : '';
		const sent = await sendOwnerEmail({
			eyebrow: 'QA-lab URL Review',
			subject: reviewMail.reportSubject(title, window.label, summary, failures.failed, ours.total),
			intro: title + ' QA-lab URL Review report for ' + window.label,
			rows: reviewMail.reportRows(summary, previous, earlier.phrase, {
				failures: quiet ? [] : failures.rows,
				followUp,
				ours,
				fixes,
				promises: failed.map((row) => row.promise).filter(Boolean),
			}),
			body: [summary.body, quiet ? '' : failures.body, pageBody].filter(Boolean).join('\n\n'),
		});
		if (!sent) throw new Error('URL review report email was not sent.');
		await ref.set({ emailedAt: FieldValue.serverTimestamp(), sending: false }, { merge: true });
		await jarvisSnap.drop(getFirestore(), ['reports']);
	} catch (error) {
		await ref.set({ sending: false }, { merge: true });
		console.error(period + ' URL review report failed:', error);
		throw error;
	}
	return null;
}

// Weekly/monthly used to inherit the 60s default and timed out every Monday (#5275).
const withReviewReport = functions.runWith({
	timeoutSeconds: 540,
	memory: '1GB',
	secrets: SECRETS.mailWithGithub,
});
exports.emailDailyReviewReport = scheduled(withReviewReport, 'emailDailyReviewReport', async () =>
	(await mailOn('reviewDaily')) ? sendReviewPeriodReport('daily') : 'mail off in Jarvis settings'
);
exports.emailWeeklyReviewReport = scheduled(withReviewReport, 'emailWeeklyReviewReport', () =>
	sendReviewPeriodReport('weekly')
);
exports.emailMonthlyReviewReport = scheduled(withReviewReport, 'emailMonthlyReviewReport', () =>
	sendReviewPeriodReport('monthly')
);
exports.emailQuarterReviewReport = scheduled(withReviewReport, 'emailQuarterReviewReport', async () =>
	(await mailOn('reviewQuarter')) ? sendReviewPeriodReport('quarter') : 'mail off in Jarvis settings'
);

async function probeFailure(url) {
	let host = '';
	try {
		host = new URL(url).hostname;
	} catch (error) {
		host = '';
	}
	const probe = { at: new Date().toISOString() };
	probe.dns = await require('dns')
		.promises.lookup(host, { all: true, verbatim: true })
		.then(
			(rows) => ({ addresses: rows.slice(0, 6).map((row) => row.address) }),
			(error) => ({ error: String(error.code || error.message || 'lookup failed').slice(0, 60) })
		);
	if (probe.dns.error) return probe;
	probe.plain = await urlReview.probeRead(url);
	const plain = probe.plain;
	const target = plain.url || reviewFailures.unreadUrl(plain, url);
	if (reviewFailures.probeNeedsTcp(plain)) probe.tcp = await urlReview.tcpCheck(target, 6000);
	if (!reviewFailures.probeNeedsBrowser(plain, probe.tcp)) return probe;
	const started = Date.now();
	const browsed = await browseForReview({ url: target, paths: [], html: true, probe: true }, null).catch((error) => ({
		ok: false,
		error: String((error && error.message) || '').slice(0, 120),
	}));
	const view = browsed && browsed.ok && browsed.start ? browsed.start : null;
	probe.browser = view
		? {
				ok: true,
				untagged: !!browsed.untagged,
				status: view.status || 0,
				docStatus: view.docStatus || 0,
				finalUrl: String(view.finalUrl || '').slice(0, 300),
				challenge: view.html ? urlReview.challengeOf(view.finalUrl || target, view.headers || {}, view.html) : '',
				words: view.renderedWords || 0,
				ms: Date.now() - started,
			}
		: { ok: false, error: browsed ? browsed.error || 'no answer' : 'no browser key', ms: Date.now() - started };
	return probe;
}

async function diagnoseReviewFailures() {
	const db = getFirestore();
	const col = db.collection('url_review_failures');
	const since = new Date(Date.now() - 3 * 86400000).toISOString();
	const [alertSnap, savedSnap] = await Promise.all([
		db.collection('url_review_alerts').where('at', '>=', since).get(),
		col.where('at', '>=', new Date(Date.now() - reviewFailures.RECHECK_DAYS * 86400000).toISOString()).get(),
	]);
	const runIds = new Set(savedSnap.docs.map((doc) => doc.get('runId')).filter(Boolean));
	const urls = new Set(savedSnap.docs.map((doc) => doc.get('url')));
	const missing = alertSnap.docs
		.map((doc) => Object.assign({ id: doc.id }, doc.data()))
		.filter((row) => row.kind === 'failed' && (row.runId ? !runIds.has(row.runId) : !urls.has(row.url)));
	await Promise.all(
		missing.map((row) => col.doc(row.runId || 'alert-' + row.id).set(reviewFailures.failureFromAlert(row)))
	);
	const now = Date.now();
	const recheck = savedSnap.docs.filter((doc) => reviewFailures.recheckDue(doc.data(), now));
	const pending = (await col.where('diagnosedAt', '==', null).limit(40).get()).docs.concat(recheck).slice(0, 40);
	const byUrl = new Map();
	pending.forEach((doc) => byUrl.set(doc.get('url'), (byUrl.get(doc.get('url')) || []).concat(doc)));
	const queue = Array.from(byUrl.entries());
	const worker = async () => {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const [url, docs] = next;
			const input = docs.every((doc) => (doc.get('cause') || {}).id === 'input');
			let probe = null;
			try {
				probe = input ? null : JSON.parse(JSON.stringify(await probeFailure(url)));
			} catch (error) {
				console.error('Failure probe failed for ' + url + ':', error);
				continue;
			}
			await Promise.all(
				docs.map((doc) =>
					doc.ref.update({
						diagnosis: input
							? {
									cause: 'input',
									causeLabel: doc.get('cause').label,
									now: 'input',
									nowLabel: 'The address itself is refused, not the site',
									cleared: false,
									rerun: false,
									summary: doc.get('cause').label + '.',
								}
							: reviewFailures.diagnose(doc.data(), probe),
						probe,
						diagnosedAt: new Date().toISOString(),
						checks: FieldValue.increment(1),
					})
				)
			);
		}
	};
	await Promise.all([worker(), worker()]);
	console.log(
		'URL review failures: ' +
			missing.length +
			' taken from alerts, ' +
			pending.length +
			' diagnosed (' +
			recheck.length +
			' checked again) across ' +
			byUrl.size +
			' addresses.'
	);
	return null;
}

exports.diagnoseReviewFailures = scheduled(
	functions.runWith({ timeoutSeconds: 540, memory: '512MB', secrets: SECRETS.diagnoseReviewFailures }),
	'diagnoseReviewFailures',
	() => diagnoseReviewFailures()
);

async function rerunFailure(group) {
	const db = getFirestore();
	const ref = db.collection('url_review_reruns').doc();
	const startedAt = Date.now();
	const lines = [];
	const log = (text) => {
		if (lines.length < 5000) lines.push({ t: Date.now() - startedAt, text });
	};
	const options = group.options || {};
	let record = null;
	let error = null;
	try {
		log('Re-run of a failed review of ' + group.url + '. ' + group.trigger.label);
		if (group.source === 'sweep') {
			record = (
				await sweepReview(group.sweep, {
					log,
					stopped: () => Date.now() - startedAt > 240000,
					readAs: group.readAs || '',
				})
			).record;
		} else {
			const report = await urlReview.reviewTarget(group.url, {
				log,
				stopped: () => Date.now() - startedAt > 240000,
				readAs: group.readAs || '',
				maxPages: options.pages || undefined,
				maxDepth: options.depth || undefined,
				pageLang: options.pageLang || '',
				section: options.section === true,
				targeted: options.targeted === false ? false : undefined,
				passive: !!(group.intake && group.intake.reasonCode === 'compare'),
				staging: !!(group.intake && group.intake.staging === true),
				indexNowKey: (group.intake && group.intake.indexNowKey) || '',
				indexNow:
					group.intake && group.intake.indexNowKey ? { key: group.intake.indexNowKey } : undefined,
				customer: true,
				browse: browseForReview,
				pagespeed: process.env.PAGESPEED_KEY ? (url) => urlReview.pageSpeed(url, process.env.PAGESPEED_KEY) : undefined,
				crux:
					process.env.CRUX_KEY || process.env.PAGESPEED_KEY
						? (url) => urlReview.cruxHistory(url, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
						: undefined,
				webrisk: process.env.WEBRISK_KEY ? (url) => urlReview.webRisk(url, process.env.WEBRISK_KEY) : undefined,
				doh: lookalikes.doh,
				places: findPlaces(),
			});
			record = urlReview.intakeRecord(
				Object.assign({}, group.intake, {
					url: group.url,
					name: group.name,
					email: group.email,
					frameworks: options.frameworks || [],
					pages: options.pages,
					depth: options.depth,
					pageLang: options.pageLang || '',
					section: options.section === true,
					targeted: options.targeted !== false,
				}),
				report,
				{ deviceId: (group.intake || {}).deviceId }
			);
		}
	} catch (caught) {
		error = caught;
	}
	const doc = reviewFailures.rerunDoc(group, { record, error, lines, startedAt, endedAt: Date.now() });
	if (group.promise) doc.promise = group.promise;
	await ref.set(doc);
	const mark = reviewFailures.rerunMark(ref.id, doc);
	await Promise.all(group.failureIds.map((id) => db.collection('url_review_failures').doc(id).update({ rerun: mark })));
	return Object.assign({ id: ref.id }, doc);
}

// A finished re-run of a failure whose asker was promised the report goes to them, unless PROMISE_AUTO_SEND is off.
async function keepPromise(doc) {
	if (!doc.promise || doc.status !== 'held') return doc;
	const col = getFirestore().collection('url_review_failures');
	if (reviewPromise.PROMISE_AUTO_SEND) {
		const out = await releaseHeldRerun(doc.id, true, 'promise');
		if (out) return Object.assign({}, doc, { status: 'sent' });
	}
	await Promise.all(doc.promise.ids.map((id) => col.doc(id).update({ 'promise.state': 'held' })));
	return doc;
}

async function sendPromiseApology(promise) {
	// A test account gets no mail, and its promise settles as if sent so it is not asked again on every run (#3799).
	if (reviewTest.isTestAccount(promise.email)) return true;
	const stopUrl = await stopLinkFor(promise.email, promise.lang);
	return sendAskerMail(
		promise.email,
		customerMail.promiseClosedMail(promise, { stopUrl }),
		stopUrl,
		'url-review-promise'
	);
}

const PROMISE_FIELDS = ['at', 'url', 'host', 'name', 'email', 'options', 'intake', 'promise'];
const openPromises = () =>
	getFirestore()
		.collection('url_review_failures')
		.where('promise.state', '==', 'open')
		.select(...PROMISE_FIELDS)
		.limit(300)
		.get()
		.then((snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())));
const pendingPromises = () =>
	getFirestore()
		.collection('url_review_failures')
		.where('promise.state', 'in', reviewPromise.PENDING)
		.select(...PROMISE_FIELDS, 'rerun')
		.limit(500)
		.get()
		.then((snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())));

// Promises past PROMISE_DEADLINE_H without a report: the asker gets an apology, keeps the code, and hears the rescue goes on.
async function closeExpiredPromises() {
	const col = getFirestore().collection('url_review_failures');
	const due = reviewPromise.apologiesDue(await openPromises(), Date.now());
	let sent = 0;
	for (const promise of due) {
		try {
			if (!(await sendPromiseApology(Object.assign({ stillDays: reviewPromise.PROMISE_GIVE_UP_DAYS }, promise))))
				continue;
			await Promise.all(promise.ids.map((id) => col.doc(id).update(reviewPromise.settled('apologized'))));
			sent += 1;
		} catch (error) {
			console.error('Promise apology to ' + promise.email + ' failed:', error);
		}
	}
	return sent;
}

// Owed reports a re-run finished since the last tick, by whatever path, sent once each: releaseHeldRerun moves the re-run
// from held to sent in a transaction, so a second tick or a desk send finds nothing to send.
async function deliverFinishedPromises() {
	if (!reviewPromise.PROMISE_AUTO_SEND) return [];
	const sent = [];
	for (const due of reviewPromise.finishedDue(await pendingPromises(), Date.now())) {
		try {
			const out = await releaseHeldRerun(due.rerunId, true, 'promise');
			if (out && out.status === 'sent')
				sent.push({ id: due.rerunId, status: 'sent', host: due.host, reportId: out.reportId });
		} catch (error) {
			console.error('Finished promised report ' + due.rerunId + ' was not sent:', error);
		}
	}
	return sent;
}

// Promises still without a report PROMISE_GIVE_UP_DAYS after the failure: the asker gets a last note and keeps the code,
// and the rescue leaves the Mac's queue.
async function giveUpPromises() {
	const db = getFirestore();
	const col = db.collection('url_review_failures');
	let sent = 0;
	for (const promise of reviewPromise.giveUpsDue(await pendingPromises(), Date.now())) {
		try {
			const stopUrl = await stopLinkFor(promise.email, promise.lang);
			if (
				!reviewTest.isTestAccount(promise.email) &&
				!(await sendAskerMail(
					promise.email,
					customerMail.promiseGivenUpMail(promise, { stopUrl }),
					stopUrl,
					'url-review-promise'
				))
			)
				continue;
			await Promise.all(promise.ids.map((id) => col.doc(id).update(reviewPromise.settled('given-up'))));
			const rescues = await db.collection('url_review_rescues').where('key', '==', promise.key).limit(3).get();
			await Promise.all(
				rescues.docs
					.filter((doc) => ['mac-wanted', 'trying'].includes(doc.data().status))
					.map((doc) => doc.ref.update({ status: 'given-up', promised: false }))
			);
			sent += 1;
		} catch (error) {
			console.error('Last promise note to ' + promise.email + ' failed:', error);
		}
	}
	return sent;
}

// The one step a promised review takes on each try: the rescue ladder of #3080, which hands back the report the Mac held,
// a new re-run read as Chrome or on the other host name, or a failed stub while the Mac has it.
async function rescuePromisedRun(group) {
	return keepPromise(await reviewRescue.rescueGroup(rescueDeps(Date.now() + 300000), group));
}

// Every 15 minutes: open promises whose next try has come run again (RESCUES_PER_TICK at most), owed reports finished by any
// path go out (late ones too), the ones past the deadline get the apology, and the ones past PROMISE_GIVE_UP_DAYS the last note.
async function rescuePromisedReviews() {
	const col = getFirestore().collection('url_review_failures');
	const due = reviewPromise.rescuesDue(await openPromises(), Date.now());
	const started = Date.now();
	const done = [];
	for (const group of due) {
		if (Date.now() - started > 200000) break;
		const triedAt = new Date().toISOString();
		await Promise.all(
			group.failureIds.map((id) => col.doc(id).update({ 'promise.tries': group.tries, 'promise.triedAt': triedAt }))
		);
		try {
			done.push(await rescuePromisedRun(group));
		} catch (error) {
			console.error('Promised re-run of ' + group.url + ' was not saved:', error);
		}
	}
	const finished = await deliverFinishedPromises();
	const apologies = await closeExpiredPromises();
	const givenUp = await giveUpPromises();
	const settledNow = done.filter((doc) => doc.status !== 'failed').concat(finished);
	if (settledNow.length) await pushOwner(jarvisMailPush.rerunMessage(settledNow, REVIEW_FN_URL + '/desk'));
	return (
		done.length +
		' promised re-runs (' +
		done.filter((doc) => doc.status === 'sent').length +
		' sent), ' +
		finished.length +
		' finished reports sent, ' +
		apologies +
		' apologies, ' +
		givenUp +
		' given up'
	);
}

exports.rescuePromisedReviews = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('rescuePromisedReviews'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 540,
		memory: '1GiB',
		maxInstances: 1,
		secrets: SECRETS.rerunReviewFailures,
	},
	() => track('rescuePromisedReviews', () => rescuePromisedReviews())
);

// What the rescue of failed reviews (#3080) runs on: the daily pass in rerunReviewFailures and each promised try above.
function rescueDeps(until) {
	return {
		db: getFirestore(),
		probeRead: urlReview.probeRead,
		rerun: (group) =>
			rerunFailure(group).catch((error) => {
				console.error('Rescue re-run of ' + group.url + ' was not saved:', error);
				return null;
			}),
		probeLines: reviewFailures.probeLines,
		gemini: (evidence) =>
			reviewRescue.diagnoseWithFallback(evidence, {
				fetch,
				key: process.env.GEMINI_API_KEY,
				model: process.env.GEMINI_MODEL,
			}),
		until,
		log: (text) => console.log(text),
	};
}

async function rerunReviewFailures() {
	const db = getFirestore();
	const col = db.collection('url_review_failures');
	const since = new Date(Date.now() - reviewFailures.RERUN_DAYS * 86400000).toISOString();
	const rows = (await col.where('at', '>=', since).get()).docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const emails = Array.from(
		new Set(rows.filter((row) => row.email && reviewFailures.rerunTrigger(row)).map((row) => row.email))
	);
	const reviewed = [];
	for (const email of emails) {
		const snap = await db
			.collection('url_reviews')
			.where('email', '==', email)
			.select('email', 'createdAt', 'status', 'report.host')
			.limit(60)
			.get();
		snap.docs.forEach((doc) => reviewed.push(doc.data()));
	}
	const plan = reviewFailures.rerunPlan(rows, reviewed, 8);
	plan.runs.concat(plan.skipped).forEach((group) => {
		group.promise = reviewPromise.groupPromise(group, rows);
	});
	const at = new Date().toISOString();
	await Promise.all(
		plan.skipped.flatMap((group) =>
			group.failureIds.map((id) =>
				col
					.doc(id)
					.update(
						Object.assign(
							{ rerun: { at, status: 'skipped', reason: group.skip } },
							group.promise && group.promise.ids.includes(id) ? reviewPromise.settled('own-run') : {}
						)
					)
			)
		)
	);
	const started = Date.now();
	const done = [];
	for (const group of plan.runs) {
		if (Date.now() - started > 1500000) break;
		try {
			done.push(await keepPromise(await rerunFailure(group)));
		} catch (error) {
			console.error('Re-run of ' + group.url + ' was not saved:', error);
		}
	}
	console.log(
		'URL review re-runs: ' + done.length + ' of ' + plan.runs.length + ' ran, ' + plan.skipped.length + ' skipped.'
	);
	const fresh = (await col.where('at', '>=', since).get()).docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const rescued = await reviewRescue
		.runRescues(Object.assign(rescueDeps(started + 1650000), { rows: fresh }))
		.catch((error) => {
			console.error('URL review rescues failed:', error);
			return { done: [], notes: [], planned: 0, ai: 0 };
		});
	console.log(
		'URL review rescues: ' +
			rescued.planned +
			' planned, ' +
			rescued.ai +
			' Gemini diagnoses' +
			(rescued.notes.length ? ': ' + rescued.notes.join('; ') : '') +
			'.'
	);
	done.push(...rescued.done);
	if (!done.length) return null;
	const mail = reviewFailures.rerunMail(done);
	await pushOwner(jarvisMailPush.rerunMessage(done, REVIEW_FN_URL + '/desk'));
	if (await mailOn('reruns'))
		await sendOwnerEmail({
			to: REVIEW_ALERT_TO,
			subject: mail.subject,
			intro: mail.intro,
			rows: mail.rows,
			body: mail.body,
			respondUrl: REVIEW_FN_URL + '/desk',
			buttonLabel: 'Open the review desk',
		});
	return null;
}

exports.rerunReviewFailures = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('rerunReviewFailures'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 1800,
		memory: '1GiB',
		secrets: SECRETS.rerunReviewFailures,
	},
	() => track('rerunReviewFailures', () => rerunReviewFailures())
);

const BUG_REPO = 'kaanmuar/kaanmuar.github.io';
const BUG_TICKET = 320;
const BOARD = { project: 'PVT_kwDOFLbZIM4BokiS', status: 'PVTSSF_lADOFLbZIM4BokiSzhnEBTE', backlog: '3f4ac4fe' };

async function github(path, body, token) {
	const res = await fetch(
		'https://api.github.com' + path,
		Object.assign(
			{
				method: body === undefined ? 'GET' : 'POST',
				headers: {
					Authorization: 'Bearer ' + token,
					Accept: 'application/vnd.github+json',
					'Content-Type': 'application/json',
					'User-Agent': 'qa-lab-url-review',
					'X-GitHub-Api-Version': '2022-11-28',
				},
			},
			body === undefined ? {} : { body: JSON.stringify(body) }
		)
	);
	const data = await res.json().catch(() => ({}));
	if (!res.ok || (data.errors && data.errors.length))
		throw new Error(
			'GitHub ' +
				path +
				' answered ' +
				res.status +
				': ' +
				JSON.stringify(data.errors || data.message || '').slice(0, 300)
		);
	return data;
}

// Opens an issue in Backlog on the board, as a sub-issue of parent.
async function openBoardIssue({ title, body, labels, parent }, token) {
	const issue = await github('/repos/' + BUG_REPO + '/issues', { title, body, labels }, token);
	const boardToken = await githubApp.token('board');
	const board = github(
		'/graphql',
		{
			query: 'mutation($p:ID!,$c:ID!){addProjectV2ItemById(input:{projectId:$p,contentId:$c}){item{id}}}',
			variables: { p: BOARD.project, c: issue.node_id },
		},
		boardToken
	).then((added) =>
		github(
			'/graphql',
			{
				query:
					'mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}',
				variables: { p: BOARD.project, i: added.data.addProjectV2ItemById.item.id, f: BOARD.status, o: BOARD.backlog },
			},
			boardToken
		)
	);
	const under = github('/repos/' + BUG_REPO + '/issues/' + parent + '/sub_issues', { sub_issue_id: issue.id }, token);
	(await Promise.allSettled([board, under]))
		.filter((step) => step.status === 'rejected')
		.forEach((step) =>
			console.error(
				'#' + issue.number + ' was opened, but not filed on the board or under #' + parent + ':',
				step.reason
			)
		);
	return issue;
}

function openFailureBug(bug, token) {
	return openBoardIssue({ title: bug.title, body: bug.body, labels: ['bug', 'area:be'], parent: BUG_TICKET }, token);
}

async function fileReviewFailureBugs() {
	const token = await githubApp.token();
	if (!token) {
		console.log('URL review failure bugs: no GitHub token is set, so no bug was opened.');
		return null;
	}
	const db = getFirestore();
	const since = new Date(Date.now() - reviewFailures.RERUN_DAYS * 86400000).toISOString();
	const read = (name) =>
		db
			.collection(name)
			.where('at', '>=', since)
			.get()
			.then((snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())));
	const filed = db.collection('url_review_failure_bugs');
	const [failed, reruns, known] = await Promise.all([
		read('url_review_failures'),
		read('url_review_reruns'),
		filed.get(),
	]);
	const rows = known.docs.map((doc) => Object.assign({ key: doc.id }, doc.data()));
	const bugs = reviewFailures.bugPlan(
		failed,
		reruns,
		rows.map((row) => row.key)
	);
	const opened = [];
	for (const bug of bugs) {
		const ref = filed.doc(bug.key);
		try {
			await ref.create({
				cause: bug.cause,
				fix: bug.fix,
				title: bug.title,
				runs: bug.runs,
				hosts: bug.hosts.slice(0, 40),
				ids: bug.ids,
				firstAt: bug.firstAt,
				lastAt: bug.lastAt,
				openedAt: new Date().toISOString(),
				issue: null,
			});
		} catch (error) {
			if (error.code !== 6) console.error('Failure bug for ' + bug.key + ' could not be claimed:', error);
			continue;
		}
		try {
			const issue = await openFailureBug(bug, token);
			await ref.update({ issue: issue.number, url: issue.html_url });
			opened.push('#' + issue.number + ' ' + bug.key);
		} catch (error) {
			console.error('Failure bug for ' + bug.key + ' was not opened:', error);
			await ref.delete();
		}
	}
	const commented = [];
	for (const note of reviewFailures.bugFollowUps(failed, reruns, rows)) {
		const ref = filed.doc(note.key);
		const bug = rows.find((row) => row.key === note.key) || {};
		try {
			const issue = await github('/repos/' + BUG_REPO + '/issues/' + note.issue, undefined, token);
			if (issue.state === 'closed') {
				await ref.update({ closedAt: issue.closed_at || new Date().toISOString() });
				continue;
			}
			await github('/repos/' + BUG_REPO + '/issues/' + note.issue + '/comments', { body: note.body }, token);
			await ref.update({
				runs: FieldValue.increment(note.runs),
				hosts: Array.from(new Set((bug.hosts || []).concat(note.hosts))).slice(0, 40),
				ids: FieldValue.arrayUnion(...note.ids),
				lastAt: note.lastAt,
				commentedAt: new Date().toISOString(),
			});
			commented.push('#' + note.issue + ' +' + note.runs);
		} catch (error) {
			console.error('Failure bug #' + note.issue + ' was not updated with ' + note.runs + ' new runs:', error);
		}
	}
	console.log(
		'URL review failure bugs: ' +
			opened.length +
			' of ' +
			bugs.length +
			' new cause classes opened' +
			(opened.length ? ' (' + opened.join(', ') + ')' : '') +
			', ' +
			commented.length +
			' open bugs updated' +
			(commented.length ? ' (' + commented.join(', ') + ')' : '') +
			'.'
	);
	return null;
}

exports.fileReviewFailureBugs = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '512MB', secrets: SECRETS.fileReviewFailureBugs }),
	'fileReviewFailureBugs',
	() => fileReviewFailureBugs()
);

// GitHub starts scheduled runs hours late or skips them, so Cloud Scheduler starts the Live Reports batch:
// when today's batch (auto-YYYY-MM-DD, dated in UTC) is neither on main nor underway, it dispatches the
// workflow. The workflow's own schedule slots are the backups.
const LIVE_REPORTS_WORKFLOW = 'auto-live-reports.yml';

async function githubGet(path, token) {
	const res = await fetch('https://api.github.com' + path, {
		headers: {
			Authorization: 'Bearer ' + token,
			Accept: 'application/vnd.github+json',
			'User-Agent': 'qa-lab-url-review',
			'X-GitHub-Api-Version': '2022-11-28',
		},
	});
	if (!res.ok) throw new Error('GitHub ' + path + ' answered ' + res.status);
	return res.json();
}

const liveReportsBatch = require('./live-reports-batch');
const liveReportsScout = require('./live-reports-scout');

async function ensureLiveReportsBatch() {
	const token = await githubApp.token();
	if (!token) {
		console.log('Live Reports watchdog: no GitHub token is set, so the batch was not checked.');
		return null;
	}
	const today = new Date().toISOString().slice(0, 10);
	const repo = '/repos/' + BUG_REPO;
	const commits = await githubGet(repo + '/commits?sha=main&per_page=100&since=' + today + 'T00:00:00Z', token);
	const hasCards = commits.some((c) => c.commit.message.includes('(auto-' + today + ')'));
	let state = {};
	try {
		const file = await githubGet(repo + '/contents/scripts/auto-live-reports.state.json?ref=main', token);
		state = JSON.parse(Buffer.from(file.content || '', 'base64').toString('utf8'));
	} catch (error) {
		state = {};
	}
	const runsToday = await githubGet(
		repo + '/actions/workflows/' + LIVE_REPORTS_WORKFLOW + '/runs?per_page=20&created=%3E%3D' + today,
		token
	);
	const underway = (runsToday.workflow_runs || []).filter((run) => run.status !== 'completed');
	const recent = await githubGet(repo + '/actions/workflows/' + LIVE_REPORTS_WORKFLOW + '/runs?per_page=10', token);
	const verdict = liveReportsBatch.diagnose({
		state,
		runs: recent.workflow_runs || [],
		hasCardsToday: hasCards,
		underway,
	});
	const inputs = liveReportsBatch.dispatchInputs(verdict.action);
	if (!inputs) {
		console.log(
			'Live Reports watchdog: ' +
				verdict.why +
				(verdict.action === 'wait' ? ' (' + (underway[0] && underway[0].html_url) + ')' : '') +
				'.'
		);
		return null;
	}
	await github(repo + '/actions/workflows/' + LIVE_REPORTS_WORKFLOW + '/dispatches', { ref: 'main', inputs }, token);
	const finished = (runsToday.workflow_runs || []).map((run) => run.event + ' ' + run.conclusion).join(', ') || 'none';
	console.log(
		'Live Reports watchdog: dispatched ' +
			verdict.action +
			' for auto-' +
			today +
			' — ' +
			verdict.why +
			" (today's earlier runs: " +
			finished +
			').'
	);
	return null;
}

exports.ensureLiveReportsBatch = scheduled(withMailAndGithub, 'ensureLiveReportsBatch', () => ensureLiveReportsBatch());

// Daytime Live Reports scout (#4723): watch public index + cursor + CI, dispatch when quiet/stuck, learn privately.
async function liveReportsScoutJob() {
	const token = await githubApp.token();
	if (!token) {
		console.log('Live Reports scout: no GitHub token is set.');
		return null;
	}
	const out = await liveReportsScout.run({
		token,
		fetchImpl: fetch,
		githubGet: (path) => githubGet(path, token),
		dispatch: (inputs) =>
			github(
				'/repos/' + BUG_REPO + '/actions/workflows/' + LIVE_REPORTS_WORKFLOW + '/dispatches',
				{ ref: 'main', inputs },
				token
			),
		db: getFirestore(),
		now: Date.now(),
	});
	console.log('Live Reports scout: ' + (out && out.summary ? out.summary : JSON.stringify(out)));
	return out;
}

exports.liveReportsScout = scheduled(withMailAndGithub, 'liveReportsScout', () => liveReportsScoutJob());

const pagesWeightScout = require('./pages-weight-scout');
const PAGES_WEIGHT_TICKET = 4740;

// Pages weight scout (#4740): warn before the 1 GiB cap, name the Release offload, learn privately.
async function pagesWeightScoutJob() {
	const token = await githubApp.token();
	if (!token) {
		console.log('Pages weight scout: no GitHub token is set.');
		return null;
	}
	const out = await pagesWeightScout.run({
		fetchImpl: fetch,
		githubGet: (path) => githubGet(path, token),
		fileIssue: (issue) => openBoardIssue(Object.assign({ parent: PAGES_WEIGHT_TICKET }, issue), token),
		db: getFirestore(),
		now: Date.now(),
	});
	console.log('Pages weight scout: ' + out.summary);
	return out;
}

exports.pagesWeightScout = scheduled(withMailAndGithub, 'pagesWeightScout', () => pagesWeightScoutJob());

const urlRunScout = require('./url-run-scout');
const URL_RUN_SCOUT_TICKET = 5044;
const withUrlRunScout = functions.runWith({
	timeoutSeconds: 300,
	memory: '1GB',
	secrets: SECRETS.urlRunScout,
});

// URL-run health scout (#5044): canary plain/Chrome probe + soft preview; alert on 403/bot-protection.
async function urlRunScoutJob() {
	const token = await githubApp.token();
	if (!token) {
		console.log('URL run scout: no GitHub token is set.');
		return null;
	}
	const out = await urlRunScout.run({
		probeRead: (url) => urlReview.probeRead(url),
		browseProbe: async (url) => {
			const browsed = await urlReview.probeRead(url, { readAs: 'chrome' });
			return {
				ok: !browsed.error && Number(browsed.status) < 400,
				docStatus: browsed.status,
				status: browsed.status,
				challenge: !!browsed.challenge,
				error: browsed.error || '',
			};
		},
		softPreview: async (url) => {
			const report = await urlReview.reviewTarget(url, {
				softPreview: true,
				asker: { reasonCode: 'url-run-scout' },
				maxPages: urlReview.SOFT_PREVIEW_PAGES,
				maxDepth: urlReview.SOFT_PREVIEW_DEPTH,
			});
			return {
				report: report || {},
				record: { status: (report && report.status) || 'complete', error: (report && report.error) || '' },
			};
		},
		githubGet: (path) => githubGet(path, token),
		fileIssue: (issue) => openBoardIssue(Object.assign({ parent: URL_RUN_SCOUT_TICKET }, issue), token),
		db: getFirestore(),
		canary: process.env.URL_RUN_SCOUT_CANARY || urlRunScout.DEFAULT_CANARY,
		now: Date.now(),
	});
	console.log('URL run scout: ' + (out && out.summary ? out.summary : JSON.stringify(out)));
	return out;
}

exports.urlRunScout = scheduled(withUrlRunScout, 'urlRunScout', () => urlRunScoutJob());

// The same for the Facebook queue: Cloud Scheduler starts it unless today's run (UTC) succeeded or is underway.
const FACEBOOK_WORKFLOW = 'facebook-page.yml';

async function dispatchFacebookQueue() {
	const token = await githubApp.token();
	if (!token) {
		console.log('Facebook queue: no GitHub token is set, so the workflow was not started.');
		return null;
	}
	const today = new Date().toISOString().slice(0, 10);
	const path = '/repos/' + BUG_REPO + '/actions/workflows/' + FACEBOOK_WORKFLOW;
	const runs = (await githubGet(path + '/runs?per_page=20&created=%3E%3D' + today, token)).workflow_runs || [];
	const ran = runs.find((run) => run.status !== 'completed' || run.conclusion === 'success');
	if (ran) {
		console.log('Facebook queue: run ' + ran.html_url + ' is ' + (ran.conclusion || ran.status) + ' today.');
		return null;
	}
	await github(path + '/dispatches', { ref: 'main' }, token);
	console.log(
		'Facebook queue: dispatched ' +
			FACEBOOK_WORKFLOW +
			" (today's earlier runs: " +
			(runs.map((run) => run.event + ' ' + run.conclusion).join(', ') || 'none') +
			').'
	);
	return null;
}

exports.dispatchFacebookQueue = scheduled(withMailAndGithub, 'dispatchFacebookQueue', () => dispatchFacebookQueue());

exports.refreshSocialHubStats = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '512MB' }),
	'refreshSocialHubStats',
	() => require('./social-hub-stats').refresh(getFirestore())
);

exports.exportFirestoreWeekly = scheduled(withMail, 'exportFirestoreWeekly', async () => {
	const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'carlosm-interactive-cv';
	const stamp = dateStamp(bogotaParts(new Date()));
	try {
		const firestore = require('@google-cloud/firestore');
		const client = new firestore.v1.FirestoreAdminClient();
		const [operation] = await client.exportDocuments({
			name: client.databasePath(projectId, '(default)'),
			outputUriPrefix: 'gs://' + projectId + '-backups/firestore/' + stamp,
		});
		console.log('Firestore export started:', operation && operation.name ? operation.name : stamp);
	} catch (error) {
		console.error('Firestore export failed:', error);
		await pushOwner(jarvisMailPush.backupMessage(stamp, error && error.message));
		try {
			await sendOwnerEmail({
				subject: 'Firestore backup did not start',
				intro: 'The weekly Firestore backup did not start',
				rows: [{ label: 'Day', value: stamp }],
				body: clip(error && error.message ? error.message : 'Export failed', 500),
			});
		} catch (mailError) {
			console.error('Backup failure email failed:', mailError);
		}
		throw error;
	}
	return null;
});

async function noteReviewOpen(req) {
	const record = reviewMail.openRecord(req.body || {}, {
		ip: req.ip || '',
		userAgent: req.get('user-agent'),
		acceptLanguage: req.get('accept-language'),
		country: req.get('x-appengine-country') || '',
		region: req.get('x-appengine-region') || '',
		city: req.get('x-appengine-city') || '',
	});
	if (!record) return;
	await getFirestore()
		.collection('url_review_opens')
		.add(
			Object.assign({}, record, {
				createdAt: FieldValue.serverTimestamp(),
				expireAt: keepUntil(),
			})
		);
}

async function mailReviewedSites(ip, source) {
	const urls = reviewMail.reviewUrls(source);
	if (!urls.length) return;
	let record = null;
	const address = clip(ip, 80);
	if (address) {
		const snap = await getFirestore().collection('url_review_opens').where('ip', '==', address).limit(8).get();
		let newest = null;
		snap.docs.forEach((doc) => {
			const data = doc.data() || {};
			const when = data.createdAt && data.createdAt.toMillis ? data.createdAt.toMillis() : 0;
			if (!newest || when >= newest.when) newest = { when, data, ref: doc.ref };
		});
		if (newest) {
			record = newest.data;
			await newest.ref.set({ urls }, { merge: true });
		}
	}
	const merged = Object.assign({}, record || {}, {
		name: (source && source.name) || '',
		email: (source && source.email) || '',
		requestedUrl: source && source.requestedUrl,
		clientUrl: source && source.clientUrl,
		report: source && source.report,
		urls,
	});
	if (await mailOn('reviewOpened'))
		await sendOwnerEmail({
			eyebrow: 'QA-lab URL Review',
			subject: 'QA-lab URL Review was opened',
			intro: 'Someone opened the QA-lab URL Review',
			rows: reviewMail.openRows(merged, 0),
		});
}

// A comparison notice carries the scores, problems, and market presence. A mail failure still leaves the comparison saved.
async function mailComparison(notice) {
	if (!notice) return;
	await pushOwner(jarvisMailPush.comparisonMessage(notice));
	if (!(await mailOn('comparisons'))) return;
	try {
		await sendOwnerEmail({
			eyebrow: 'QA-lab URL Review',
			subject: notice.subject,
			intro: notice.intro,
			rows: notice.rows,
			respondUrl: notice.respondUrl,
			buttonLabel: notice.buttonLabel || 'Open the comparison',
		});
	} catch (error) {
		console.error('Comparison notice failed:', error);
	}
}

// Bulk batch finished (#3737): owner desk notice plus asker summary. A mail failure still leaves the batch saved.
async function mailBatchFinished(id, doc, meta) {
	const notice = batchMail.ownerNotice(id, doc, meta);
	if (notice) {
		try {
			await pushOwner(jarvisMailPush.comparisonMessage(notice));
		} catch (error) {
			console.error('Batch owner push failed:', error);
		}
		if (await mailOn('comparisons')) {
			try {
				await sendOwnerEmail({
					eyebrow: 'QA-lab URL Review',
					subject: notice.subject,
					intro: notice.intro,
					rows: notice.rows,
					respondUrl: notice.respondUrl,
					buttonLabel: notice.buttonLabel || 'Open the batch',
				});
			} catch (error) {
				console.error('Batch owner notice failed:', error);
			}
		}
	}
	const asker = batchMail.askerMail(id, doc, meta);
	if (asker && asker.to) {
		try {
			await sendAskerMail(
				asker.to,
				{ subject: asker.subject, text: asker.text, html: asker.html, lang: asker.lang },
				'',
				'url-review-batch'
			);
		} catch (error) {
			console.error('Batch asker mail failed:', error);
		}
	}
}

const urlReview = require('./url-review-core');
const gscLiveFetch = require('./url-review-gsc-fetch');
const fixDiffWire = require('./url-review-fix-diff-wire');
const softQuota = require('./url-review-soft-quota');
const egressCooldown = require('./url-review-egress-cooldown');
const scrapeGuard = require('./url-review-scrape-guard');
const reviewRunGuard = require('./url-review-run-guard');
const evidenceDownload = require('./url-review-evidence-download');
const reviewShare = require('./url-review-share');
const agencyOutcomeBrief = require('./url-review-agency-outcome-brief');
const lookalikes = require('./url-review-lookalikes');
const newsWire = require('./news-wire');
const reviewDesk = require('./url-review-desk');
const reviewFailures = require('./url-review-failures');
const reviewPromise = require('./url-review-promise');
const reviewRescue = require('./url-review-rescue');
const reviewPublish = require('./url-review-publish');

// Prefer platform-trusted req.ip (#4446). Leftmost X-Forwarded-For is client-spoofable and must not
// reset the anon soft-preview quota; fall back to it only when req.ip is empty (same order as bookingIp).
function reviewClientIp(req) {
	const forwarded = String(
		(req.headers && (req.headers['x-forwarded-for'] || (req.get && req.get('x-forwarded-for')))) || ''
	)
		.split(',')[0]
		.trim();
	return String(req.ip || forwarded || '')
		.trim()
		.slice(0, 80);
}

async function guardEgressCrawl(url, source) {
	if (egressCooldown.skipSource(source)) return;
	const gate = await egressCooldown.assertCanCrawl(getFirestore(), egressCooldown.hostOfUrl(url), {
		env: process.env,
	});
	if (!gate.ok) {
		const err = new Error(gate.message);
		err.status = 429;
		err.code = gate.code;
		err.retryAfterSec = gate.retryAfterSec;
		throw err;
	}
}

async function recordEgressCrawl(url, source, reportId) {
	if (egressCooldown.skipSource(source)) return;
	const host = egressCooldown.hostOfUrl(url);
	if (!host) return;
	await egressCooldown.markCrawled(getFirestore(), host, reportId, { env: process.env });
}

function reviewFnBase() {
	return String(process.env.REVIEW_FN_URL || 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/reviewUrl').replace(
		/\/$/,
		''
	);
}

// The Places lookup of the Local check (#2067), counted per UTC day in url_review_places for Jarvis > Local (#2118).
function findPlaces() {
	const key = process.env.PLACES_KEY;
	if (!key) return undefined;
	return async (request) => {
		const res = await urlReview
			.placesSearch(request, key)
			.catch((error) => ({ ok: false, error: String((error && error.message) || error).slice(0, 120) }));
		const day = new Date().toISOString().slice(0, 10);
		const ok = !!(res && res.ok);
		const row = { day, calls: FieldValue.increment(1), [ok ? 'ok' : 'errors']: FieldValue.increment(1) };
		if (!ok)
			Object.assign(row, { lastError: (res && res.error) || 'no answer', lastErrorAt: new Date().toISOString() });
		await getFirestore()
			.collection('url_review_places')
			.doc(day)
			.set(row, { merge: true })
			.catch((error) => console.warn('Places count failed:', error.message));
		return res;
	};
}

const REVIEW_ALERT_TO = 'qa@carlosandmunoz.com';
const customerMail = require('./url-review-customer-mail');
const reviewAgency = require('./url-review-agency');
const agencyRollup = require('./url-review-agency-rollup');
const localRollup = require('./url-review-local-rollup');
const reviewApiToken = require('./url-review-api-token');
const launchMail = require('./launch-mail');
const reviewOffers = require('./url-review-offers');
const reviewPass = require('./url-review-pass');
const reviewCompare = require('./url-review-compare');
const compareMail = require('./url-review-compare-mail');
const reviewMulti = require('./url-review-multi');
const evidencePdf = require('./url-review-evidence-pdf');
const evidenceSarif = require('./url-review-evidence-sarif');
const reviewDeep = require('./url-review-deep');
const reviewBatch = require('./url-review-batch');
const batchMail = require('./url-review-batch-mail');
const reviewPeers = require('./url-review-peers');
const reviewMarket = require('./url-review-market');
const ownerNotice = require('./url-review-owner-notice');
const ownerNoticeOffer = require('./url-review-owner-notice-offer');
const engagementReports = require('./engagement-reports');
const ownerMail = require('./url-review-owner-mail');
const mailFace = require('./mail-face');
const accountData = require('./url-review-account-data');
const ownerProofs = require('./url-review-owner-proof');
const verifyAudit = require('./url-review-verify-audit');
const dmarcConsent = require('./url-review-dmarc-consent');
const dmarcStore = require('./url-review-dmarc-store');
const dmarcInbound = require('./url-review-dmarc-inbound');
const domainOffer = require('./url-review-domain-offer');
const outreachTrials = require('./outreach-trials');
const outreachSend = require('./outreach-send');
const campaignClaim = require('./url-review-campaign-claim');
const fixRequests = require('./url-review-fix-requests');
const fixDiffDesk = require('./url-review-fix-diff-desk');
const findingFeedbackRollup = require('./url-review-finding-feedback-rollup');
const indexnowDeskWire = require('./url-review-indexnow-desk-wire');
const fixCheckout = require('./url-review-fix-checkout');
const fixRereview = require('./url-review-fix-rereview');
const watchCases = require('./url-review-watch');
const watchMailDelta = require('./url-review-watch-mail-delta');
const watchMailIdem = require('./url-review-watch-mail-idem');
const fixMail = require('./url-review-fix-mail');
// Review mail goes only to real users: no mail to a test account or its alias, nor a notice for its review (#3799).
const reviewTest = require('./url-review-test-accounts');

// A fix request opens for the account that ran the report, paid or not; the free re-check only on a paid report.
function fixDeps() {
	return {
		db: getFirestore(),
		access: (body, row) => reviewAuth.askAccess(reviewAuth.firestoreStore(getFirestore()), body, row, true),
		paidAccess: (body, row) => reviewAuth.askAccess(reviewAuth.firestoreStore(getFirestore()), body, row, false),
		mailOwner: (notice) => sendOwnerEmail(Object.assign({ to: REVIEW_ALERT_TO }, notice)),
		mailCustomer: (lang, email, mail, category) => sendFaceMail(lang, email, mail, null, category),
		deskUrl: REVIEW_FN_URL + '/desk',
	};
}

async function ownerProofRows(email) {
	if (!ownerProofs.emailOf(email)) return [];
	try {
		const snap = await getFirestore()
			.collection(ownerProofs.COLLECTION)
			.where('email', '==', ownerProofs.emailOf(email))
			.limit(50)
			.get();
		return snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	} catch (error) {
		console.error('Owner proofs read failed:', error);
		return [];
	}
}

// Owner DMARC / TLS-RPT verdicts for a review of the asker's own proven host (#3777); null without consent or data.
function ownerReportsLoader(email) {
	return (host, kind) => dmarcStore.ownerReportsFor(reviewAuth.firestoreStore(getFirestore()), email, host, kind, Date.now());
}

// Site verification is off until REVIEW_VERIFY_KEY is set: no token is issued or checked.
function siteTokenFor(email) {
	const key = process.env.REVIEW_VERIFY_KEY || '';
	return key ? (host) => ownerProofs.siteToken(key, email, host) : null;
}

async function rememberSiteProof(email, host, how, source) {
	const row = ownerProofs.siteRecord({ email, host, how });
	if (!row.email || !row.host) return null;
	await getFirestore()
		.collection(ownerProofs.COLLECTION)
		.doc(ownerProofs.docId('site', row.email, row.host))
		.set(row);
	const tokenFor = siteTokenFor(row.email);
	await verifyAudit.appendAudit(getFirestore(), {
		event: 'verified',
		method: row.how,
		source,
		host: row.host,
		email: row.email,
		token: tokenFor ? tokenFor(row.host) : '',
		txtNames: [row.host, urlReview.registrable(row.host)],
	});
	return row;
}

// Owner-gated active probes (#4779) write one audit row each; a review without this callback sends none.
function probeAuditFor(email) {
	return (row) =>
		verifyAudit.appendAudit(getFirestore(), Object.assign({}, row, { event: 'probe', source: 'review', email }));
}
const ownerContactSearch = require('./url-review-owner-contacts');
const REVIEW_FN_URL =
	process.env.REVIEW_FN_URL || 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/reviewUrl';

async function stopLinkFor(email, lang) {
	const token = crypto.randomBytes(16).toString('hex');
	await getFirestore()
		.collection('url_review_stop_links')
		.doc(token)
		.set({
			email: String(email || '')
				.trim()
				.toLowerCase(),
			lang: customerMail.langOf(lang),
			createdAt: new Date().toISOString(),
			expireAt: keepUntil(),
		});
	return REVIEW_FN_URL + '/notes/stop?t=' + token;
}

// One-time CSAT link for a finished report (#3556).
async function csatLinkFor(record) {
	const email = String((record && record.email) || '')
		.trim()
		.toLowerCase();
	const reviewId = String((record && record.id) || '').trim();
	if (!email || !reviewId) return '';
	const token = crypto.randomBytes(16).toString('hex');
	let host = String((record && record.host) || '').trim();
	if (!host && record && record.url) {
		try {
			host = new URL(record.url).hostname;
		} catch (error) {
			host = '';
		}
	}
	await getFirestore()
		.collection('url_review_csat_links')
		.doc(token)
		.set({
			email,
			reviewId,
			host,
			lang: customerMail.langOf(record && record.lang),
			createdAt: new Date().toISOString(),
			expireAt: keepUntil(),
		});
	return REVIEW_FN_URL + '/csat?t=' + token;
}

async function sendAskerMail(email, mail, stopUrl, category, attachments, replyTo) {
	if (reviewTest.skipsMail(email, category)) return false;
	const from = prepareMail();
	if (!from) return false;
	await sgMail.send(
		askerMessage(email, mail, stopUrl, category, attachments, { from, replyTo: replyTo || REVIEW_ALERT_TO })
	);
	return true;
}

// Owner notices, the reports owners claim and the notes go out as the brand face of their language (#2312), through
// mailRetry while SendGrid's shared IPs can be blocklisted (#2314).
async function sendFaceMail(lang, email, mail, stopUrl, category, attachments, replyTo) {
	if (reviewTest.skipsMail(email, category)) return false;
	const from = prepareMail();
	if (!from) return false;
	await mailRetry.send(
		sgMail,
		getFirestore(),
		askerMessage(email, mail, stopUrl, category, attachments, mailFace.envelope(lang, from, replyTo, REVIEW_ALERT_TO))
	);
	return true;
}

function askerMessage(email, mail, stopUrl, category, attachments, sender) {
	return Object.assign(
		{
			to: email,
			from: sender.from,
			replyTo: sender.replyTo,
			subject: mail.subject,
			text: mail.text,
			html: mail.html,
			categories: [category],
			trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
		},
		stopUrl
			? {
					headers: {
						'List-Unsubscribe': '<' + stopUrl + '>',
						'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
					},
				}
			: {},
		attachments && attachments.length ? { attachments } : {}
	);
}

// The browser function prints the HTML with no script and no network; the answer is the PDF in base64.
const PDF_INLINE_MAX = 7000000;
const PDF_STORED_MAX = 40000000;
const PDF_BUCKET = 'carlosm-interactive-cv.firebasestorage.app';

// max: the longest base64 PDF accepted. A reply from this function is capped at 10 MB, so a larger PDF is
// stored and fetched by its link.
async function printHtml(html, max) {
	const key = process.env.BROWSER_KEY;
	if (!key) return null;
	try {
		const res = await fetch(BROWSER_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'x-review-key': key },
			body: JSON.stringify({ kind: 'pdf', html }),
			signal: AbortSignal.timeout(60000),
		});
		const body = res.ok ? await res.json() : null;
		if (!body || !body.ok || !body.pdf || body.pdf.length > (max || PDF_INLINE_MAX)) return null;
		return body.pdf;
	} catch (error) {
		console.error('PDF print failed:', error && error.message);
		return null;
	}
}

// A non-review job for reviewBrowser (kind "brave-submit"), answered as JSON within its 120 s timeout.
async function browserJob(job) {
	const key = process.env.BROWSER_KEY;
	if (!key) throw new Error('BROWSER_KEY is not set.');
	const res = await fetch(BROWSER_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-review-key': key },
		body: JSON.stringify(job),
		signal: AbortSignal.timeout(125000),
	});
	if (!res.ok) throw new Error('reviewBrowser answered ' + res.status);
	return res.json();
}

// A PDF too large to send back, kept under comparison-pdfs/ (deleted after a day by the bucket's lifecycle rule)
// and fetched by its download-token link, which is unguessable and needs no signing.
async function storePdf(base64, filename) {
	const token = crypto.randomUUID();
	const file = getStorage()
		.bucket(PDF_BUCKET)
		.file('comparison-pdfs/' + token + '.pdf');
	await file.save(Buffer.from(base64, 'base64'), {
		resumable: false,
		contentType: 'application/pdf',
		metadata: {
			contentDisposition: 'attachment; filename="' + String(filename).replace(/[^\w.-]/g, '') + '"',
			cacheControl: 'private, max-age=3600',
			metadata: { firebaseStorageDownloadTokens: token },
		},
	});
	return (
		'https://firebasestorage.googleapis.com/v0/b/' +
		PDF_BUCKET +
		'/o/' +
		encodeURIComponent(file.name) +
		'?alt=media&token=' +
		token
	);
}

async function evidencePdfForAccount(data, lang, variant, audience) {
	const gate = evidencePdf.meta(data);
	if (!gate.ok) return { status: 404, error: gate.reason };
	if (!evidencePdf.paidReport(data)) {
		return { status: 402, error: 'This evidence PDF is only for a paid report.', paymentRequired: true };
	}
	const audienceNorm = evidencePdf.normalizeAudience(audience);
	const built = evidencePdf.page(data, { lang: lang || data.lang, variant, audience: audienceNorm });
	const pdf = await printHtml(built.html);
	if (!pdf) {
		return { status: 503, error: 'The evidence PDF did not print. Try again in a moment.' };
	}
	let pdfBytes = null;
	try {
		pdfBytes = Buffer.from(String(pdf), 'base64');
	} catch (_) {
		pdfBytes = null;
	}
	const pack = evidencePdf.manifest(data, {
		lang: lang || data.lang,
		variant,
		audience: audienceNorm,
		pdfBytes: pdfBytes || undefined,
	});
	return {
		status: 200,
		ok: true,
		pdf,
		filename: built.filename,
		manifest: pack.ok ? pack.pack : null,
		manifestFilename: pack.ok ? pack.filename : null,
	};
}

/** Resolve url_review_accounts by apiToken.id for MCP auth (#3626). */
async function lookupApiTokenAccount(tokenId) {
  const id = String(tokenId || "").replace(/[^a-f0-9]/g, "").slice(0, 16);
  if (!reviewApiToken.ID_RE.test(id)) return null;
  const snap = await getFirestore().collection("url_review_accounts").where("apiToken.id", "==", id).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { email: doc.id, row: Object.assign({ email: doc.id }, doc.data() || {}) };
}

function apiTokenAuthOpts(req) {
  return { lookup: lookupApiTokenAccount, headers: req.headers || {} };
}

async function brandingForEmail(email) {
	const address = String(email || '')
		.trim()
		.toLowerCase();
	if (!address) return null;
	try {
		const snap = await getFirestore().collection('url_review_accounts').doc(address).get();
		return reviewAgency.pdfBrand(reviewAgency.brandingOf(snap.exists ? snap.data() : null));
	} catch (error) {
		console.error('Agency branding load failed:', error && error.message);
		return null;
	}
}

async function reportPdfFor(record, options) {
	if (!process.env.BROWSER_KEY) return null;
	let page = null;
	try {
		const brand = (options && options.brand) || (await brandingForEmail(record && record.email));
		page = customerMail.reportPdf(record, Object.assign({}, options || {}, brand ? { brand } : {}));
	} catch (error) {
		console.error('Report PDF failed:', error && error.message);
		return null;
	}
	const pdf = await printHtml(page.html);
	return pdf ? { content: pdf, filename: page.filename, type: 'application/pdf', disposition: 'attachment' } : null;
}

// `promise` is the inconclusive promise a re-run keeps, so the mail reminds the asker of their code. True once the mail went out.
async function mailReportToAsker(record, promise) {
	if (!record || !record.email || !record.report) return false;
	if (record.status !== 'complete' && record.status !== 'stopped') return false;
	if (reviewTest.isTestRecord(record)) return false;
	const priorId = watchMailDelta.priorIdOf(record);
	const priorFetch = priorId
		? getFirestore()
				.collection('url_reviews')
				.doc(priorId)
				.get()
				.catch((error) => {
					console.error('Watch prior report read failed:', error && error.message);
					return null;
				})
		: null;
	const [stopUrl, priorSnap, csatUrl] = await Promise.all([
		stopLinkFor(record.email, record.lang),
		priorFetch,
		csatLinkFor(record),
	]);
	const prior = priorSnap && priorSnap.exists ? priorSnap.data() : null;
	const watchPayload = watchMailDelta.mailPayloadAttach(prior, record, record.lang);
	const pdf = await reportPdfFor(record, watchPayload);
	const mail = customerMail.reportMail(record, Object.assign({ stopUrl, attached: !!pdf, promise, csatUrl }, watchPayload));
	const attachments = pdf ? [pdf] : [];
	let sent;
	if (watchMailIdem.isWatchRerun(record)) {
		const idem = await watchMailIdem.sendOnce({
			db: getFirestore(),
			record,
			stopUrl,
			env: process.env,
			send: async ({ mergeMailHeaders }) => {
				const merged = mergeMailHeaders(mail);
				return sendAskerMail(record.email, merged, stopUrl, 'url-review-report', attachments);
			},
		});
		sent = watchMailIdem.mailedFromIdem(idem);
		if (sent)
			await sendReportMail(record.id, () => Promise.resolve(true), !!pdf);
	} else {
		sent = await sendReportMail(
			record.id,
			() => sendAskerMail(record.email, mail, stopUrl, 'url-review-report', attachments),
			!!pdf
		);
	}
	if (sent)
		await mailFixableFollowup(record, stopUrl).catch((error) => console.error('Fixable follow-up failed:', error));
	return sent;
}

// After a report whose findings a fix package covers, once per report, unless the address stopped follow-up notes.
// Off until FIXABLE_FOLLOWUP_MAIL=on (#3393).
async function mailFixableFollowup(record, stopUrl) {
	if (!launchMail.fixableOn(process.env)) return false;
	const mail = launchMail.fixableMail(record, { stopUrl });
	if (!mail) return false;
	const db = getFirestore();
	const stopped = await db
		.collection('url_review_notes')
		.where('email', '==', record.email)
		.where('status', '==', 'follow-stop')
		.limit(1)
		.get();
	if (!stopped.empty) return false;
	const claimed = await db
		.collection('url_review_fixable_mails')
		.doc(String(record.id || '-'))
		.create({ at: new Date().toISOString(), count: mail.count, expireAt: keepUntil() })
		.then(
			() => true,
			() => false
		);
	return claimed ? sendAskerMail(record.email, mail, stopUrl, 'url-review-fixable') : false;
}

// The period report counts report mails from this mark, so a report that never reached the asker shows there.
async function sendReportMail(id, send, pdf) {
	const mark = { at: new Date().toISOString(), sent: false, pdf };
	try {
		mark.sent = (await send()) === true;
		if (!mark.sent) mark.error = 'mail is not configured';
		return mark.sent;
	} catch (error) {
		mark.error = String((error && error.message) || 'mail failed').slice(0, 200);
		throw error;
	} finally {
		if (id)
			await getFirestore()
				.collection('url_reviews')
				.doc(id)
				.set({ mail: mark }, { merge: true })
				.catch((error) => console.error('Report mail mark failed:', error));
	}
}

async function noteSharedOpen(ref, record) {
	const at = new Date().toISOString();
	const step = await getFirestore().runTransaction(async (tx) => {
		const next = reviewAuth.sharedOpenStep((await tx.get(ref)).data(), at);
		tx.set(ref, { sharedOpen: next.sharedOpen }, { merge: true });
		return next;
	});
	if (!step.notify) return;
	let sent = false;
	try {
		sent = await sendAskerMail(record.email, customerMail.sharedOpenMail(record, at), '', 'url-review-shared-open');
	} finally {
		// The next open by another account tries the notice again.
		if (!sent) await ref.set({ sharedOpen: { noticeAt: '' } }, { merge: true });
	}
}

async function ownerStops(emails, domain) {
	const db = getFirestore();
	const keys = [].concat(emails || [], '@' + domain).filter((key) => key && key !== '@');
	const snaps = await Promise.all(keys.map((key) => db.collection('url_review_owner_stops').doc(key).get()));
	return new Set(keys.filter((key, i) => snaps[i].exists));
}

async function unlistedHosts() {
	const snap = await getFirestore().collection('url_review_unlisted').get();
	return snap.docs.map((doc) => doc.id);
}

function searchOwnerContacts(report, options) {
	const search = options && options.search === false ? async () => [] : urlReview.webSearch;
	return ownerContactSearch.discover(report, {
		fetchPage: (url) => urlReview.fetchExtra(url, () => false),
		analyze: urlReview.analyzeHtml,
		github: async (name) => {
			const res = await fetch('https://api.github.com/users/' + encodeURIComponent(name), {
				headers: { accept: 'application/vnd.github+json', 'user-agent': 'qa-lab-url-review' },
				signal: AbortSignal.timeout(6000),
			});
			return res.ok ? res.json() : null;
		},
		search,
		emailsInText: urlReview.emailsInText,
		registrable: urlReview.registrable,
	});
}

// options.search === false skips the web search, so no Brave or Tavily credit is spent.
async function queueOwnerNotice(record, options) {
	const report = record && record.report;
	if (!report || !report.host) return;
	if (reviewTest.isTestRecord(record)) return;
	const domain = ownerNotice.domainOf(report.host);
	const ref = getFirestore().collection('url_review_owner_notices').doc(domain);
	const [unlisted, domainStop, last] = await Promise.all([unlistedHosts(), ownerStops([], domain), ref.get()]);
	if (ownerNotice.heldBack(record, { unlisted, stopped: domainStop, notice: last.exists ? last.data() : null })) return;
	let more = [];
	try {
		more = await searchOwnerContacts(report, options);
	} catch (error) {
		console.error('Owner contact search failed:', error && error.message);
	}
	const ranked = ownerNotice.rankContacts(((report.contacts && report.contacts.found) || []).concat(more), report.host);
	const stopped = await ownerStops(
		ranked.slice(0, 12).map((row) => row.email),
		domain
	);
	const usable = ownerNotice.usableContacts(record, ranked, stopped);
	if (usable.length) await ref.set(Object.assign(ownerNotice.noticeRow(record, usable), { expireAt: keepUntil() }));
}

// Send or Drop on a pending owner notice, from the desk or Jarvis. email is one address or several; each gets its own
// email. Returns { status, email, emails, failed } once any went out, else { error }.
async function decideOwnerNotice(rawDomain, send, email, operator) {
	const domain = String(rawDomain || '')
		.toLowerCase()
		.replace(/[^a-z0-9.-]/g, '')
		.slice(0, 120);
	const db = getFirestore();
	const ref = db.collection('url_review_owner_notices').doc(domain || '-');
	const decidedAt = new Date().toISOString();
	let notice = null;
	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() : null;
		if (!data || data.status !== 'pending') return;
		notice = data;
		tx.update(ref, send ? { status: 'sending' } : { status: 'dropped', decidedAt, by: operator });
	});
	if (!notice) return { error: 'That notice is not waiting for a decision.' };
	if (!send) return { status: 'dropped' };
	const shared = {};
	const sent = [];
	const failed = [];
	for (const address of ownerNotice.pickedEmails(notice, email)) {
		let result;
		try {
			result = await sendOwnerNotice(notice, address, shared);
		} catch (error) {
			console.error('Owner notice failed:', error);
			result = { error: String((error && error.message) || 'The notice failed.').slice(0, 200) };
		}
		if (result.error) failed.push({ email: address, error: result.error });
		else sent.push(result);
	}
	const reasons = failed.map((row) => row.error).filter((reason, i, all) => all.indexOf(reason) === i);
	const failText = reasons.length === 1 ? reasons[0] : failed.map((row) => row.email + ': ' + row.error).join(' ');
	if (!sent.length) {
		await ref.update({ status: 'pending', lastError: failText });
		return { error: failText };
	}
	const first = sent[0];
	await ref.update({
		status: 'sent',
		sentAt: decidedAt,
		decidedAt,
		by: operator,
		cardId: first.card.id,
		email: first.notice.email,
		emails: sent.map((row) => row.notice.email),
		failed,
		source: first.notice.source,
		sourceUrl: first.notice.sourceUrl || '',
		lastError: failed.length ? failText : '',
		expireAt: keepUntil(),
	});
	await Promise.all(
		sent.map((row) =>
			db.collection('url_review_owner_notice_log').add({
				domain: notice.domain,
				host: notice.host,
				email: row.notice.email,
				source: row.notice.source,
				sourceUrl: row.notice.sourceUrl || '',
				reviewId: notice.reviewId,
				cardId: row.card.id,
				sentAt: decidedAt,
				by: operator,
				expireAt: keepUntil(),
			})
		)
	);
	return { status: 'sent', email: first.notice.email, emails: sent.map((row) => row.notice.email), failed };
}

async function liveReportIndex() {
	const res = await fetch(customerMail.SITE + '/assets/live-reports/index.json', {
		cache: 'no-store',
		signal: AbortSignal.timeout(10000),
	});
	if (!res.ok) throw new Error('Live Reports index answered ' + res.status);
	return res.json();
}

// Sends a pending notice once its card is public. Returns { error } or { card, notice }.
// shared ({} kept across calls) reads the unlisted hosts, Live Reports index and review once for several addresses.
async function sendOwnerNotice(queued, email, shared) {
	const notice = ownerNotice.addressed(queued, email);
	if (!notice) return { error: 'That address is not one of the contacts found for this site.' };
	const memo = shared || {};
	const once = (key, load) => memo[key] || (memo[key] = load());
	const [unlisted, stopped, index, reviewSnap, answered] = await Promise.all([
		once('unlisted', unlistedHosts),
		ownerStops([notice.email], notice.domain),
		once('index', liveReportIndex),
		once('review', () =>
			getFirestore()
				.collection('url_reviews')
				.doc(notice.reviewId || '-')
				.get()
		),
		once('answered', () => engagementReports.answeredHosts(getFirestore(), [notice.host, notice.domain], Date.now())),
	]);
	const card = ownerNotice.liveCard(index, notice.host);
	const blocked = ownerNotice.sendBlock(notice, { stopped, unlisted, card, answered });
	if (blocked) return { error: blocked };
	const review = reviewSnap.exists ? reviewSnap.data() : null;
	const score = review && review.report && review.report.insights ? review.report.insights.score : null;
	const token = crypto.randomBytes(16).toString('hex');
	await getFirestore().collection('url_review_owner_links').doc(token).set({
		domain: notice.domain,
		host: notice.host,
		email: notice.email,
		lang: notice.lang,
		reviewId: notice.reviewId,
		cardId: card.id,
		claims: 0,
		createdAt: new Date().toISOString(),
		expireAt: keepUntil(),
	});
	const link = REVIEW_FN_URL + '/owner?t=' + token + '&do=';
	const links = {
		claim: link + 'claim',
		unlist: link + 'unlist',
		stop: link + 'stop',
		live: customerMail.pageUrl(notice.lang, { live: card.id, utm_campaign: 'owner-notice' }),
	};
	const sent = await sendFaceMail(
		notice.lang,
		notice.email,
		ownerMail.noticeMail(notice, card, links, score),
		links.stop,
		'url-review-owner-notice',
		null,
		ownerReplyTo(token)
	);
	return sent ? { card, notice } : { error: 'SendGrid is not configured, so nothing was sent.' };
}

// A pass reminder is about a purchase, not a follow-up note, so it goes out whether or not notes are live.
async function sendReviewNotes() {
	try {
		await sendPassRenewals();
	} catch (error) {
		console.error('Pass renewals failed:', error);
	}
	if (process.env.REVIEW_NOTES_LIVE !== '1') return null;
	const db = getFirestore();
	const now = Date.now();
	const since = new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString();
	const [runSnap, passSnap, stopSnap, noteSnap] = await Promise.all([
		db
			.collection('url_reviews')
			.where('createdAt', '>', since)
			.select(
				'email',
				'status',
				'createdAt',
				'report.host',
				'name',
				'lang',
				'acceptLanguage',
				'country',
				'paid',
				'followUp'
			)
			.limit(2000)
			.get(),
		db
			.collection('url_reviews')
			.where('status', '==', 'monthly-pass')
			.select('email', 'status', 'paidUntil')
			.limit(500)
			.get(),
		db.collection('url_review_notes').where('status', '==', 'follow-stop').select('email', 'status').limit(5000).get(),
		db
			.collection('url_review_notes')
			.where('createdAt', '>', since)
			.select('email', 'status', 'createdAt')
			.limit(5000)
			.get(),
	]);
	const rows = (snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const records = rows(runSnap).concat(rows(passSnap), rows(stopSnap), rows(noteSnap));
	const due = reviewOffers
		.queue(records, now)
		.filter((note) => note.due)
		.slice(0, 60);
	for (const note of due) {
		try {
			const stopUrl = await stopLinkFor(note.email, note.lang);
			const coupon = await mintReturnCoupon(note);
			const sent = await sendFaceMail(
				note.lang,
				note.email,
				customerMail.noteMail(note, { stopUrl, coupon }),
				stopUrl,
				'url-review-note'
			);
			if (sent) {
				await db.collection('url_review_notes').add({
					status: 'follow-note',
					email: note.email,
					kind: note.kind,
					scene: note.scene,
					reportId: note.reportId || '',
					createdAt: new Date().toISOString(),
					expireAt: keepUntil(),
				});
			}
		} catch (error) {
			console.error('Review note failed:', error);
		}
	}
	return null;
}

// Monday to Saturday at 10:00 Bogotá: Ley 2300 de 2023 keeps commercial contact off Sundays and outside daytime hours.
exports.sendReviewNotes = scheduled(withMail, 'sendReviewNotes', () => sendReviewNotes());

// CSAT mail window: range-only on mail.at so no composite index is needed (#4664). Equality on
// mail.sent plus a range on mail.at throws 9 FAILED_PRECONDITION without firestore.indexes.json.
async function loadCsatMailWindow(db, after, before) {
	const snap = await db
		.collection('url_reviews')
		.where('mail.at', '>=', after)
		.where('mail.at', '<=', before)
		.limit(80)
		.get();
	return snap.docs.filter((doc) => {
		const mail = (doc.data() || {}).mail;
		return !!(mail && mail.sent);
	});
}

// 24–48h after a report mail, nudge for CSAT if they have not answered (#3556). Same daytime window as notes.
async function sendCsatReminders() {
	const csat = require('./url-review-csat');
	const db = getFirestore();
	const window = csat.remindWindow(new Date());
	const docs = await loadCsatMailWindow(db, window.after, window.before);
	let sent = 0;
	for (const doc of docs) {
		const record = Object.assign({ id: doc.id }, doc.data() || {});
		if (!record.email) continue;
		const mailedAt = record.mail && record.mail.at ? Date.parse(record.mail.at) : 0;
		const remindedAt = record.csatRemindedAt ? Date.parse(record.csatRemindedAt) : 0;
		if (remindedAt && (!mailedAt || remindedAt >= mailedAt)) continue;
		if (record.status !== 'complete' && record.status !== 'stopped') continue;
		const stopped = await db
			.collection('url_review_notes')
			.where('email', '==', record.email)
			.where('status', '==', 'follow-stop')
			.limit(1)
			.get();
		if (!stopped.empty) continue;
		const prior = await db.collection('url_review_csat').where('reviewId', '==', doc.id).limit(1).get();
		if (!prior.empty) {
			await doc.ref.set({ csatRemindedAt: new Date().toISOString(), csatSkipped: 'answered' }, { merge: true });
			continue;
		}
		const [stopUrl, csatUrl] = await Promise.all([stopLinkFor(record.email, record.lang), csatLinkFor(record)]);
		if (!csatUrl) continue;
		let host = String(record.host || '').trim();
		if (!host && record.url) {
			try {
				host = new URL(record.url).hostname;
			} catch (error) {
				host = '';
			}
		}
		const parts = csat.remindMail(record.lang, host || 'your site', csatUrl);
		const t = customerMail.COPY[customerMail.langOf(record.lang)];
		const mail = {
			lang: parts.lang,
			subject: parts.subject,
			text:
				parts.text +
				'\n\n' +
				customerMail.footerText(t, customerMail.fill(t.why, { host: host || 'your site' }), { stopUrl }),
			html: customerMail.shell(
				parts.lang,
				parts.subject,
				parts.html,
				customerMail.footerHtml(t, customerMail.fill(t.why, { host: host || 'your site' }), { stopUrl })
			),
		};
		const ok = await sendAskerMail(record.email, mail, stopUrl, 'url-review-csat-remind');
		if (ok) {
			sent += 1;
			await doc.ref.set({ csatRemindedAt: new Date().toISOString() }, { merge: true });
		}
	}
	return { sent, scanned: docs.length };
}

exports.sendCsatReminders = scheduled(withMail, 'sendCsatReminders', () => sendCsatReminders());

// 7–8d after report mail: second CSAT nudge when the first remind did not land an answer (#3557).
async function sendCsatRecurrence() {
	const csat = require('./url-review-csat');
	const db = getFirestore();
	const window = csat.recurWindow(new Date());
	const docs = await loadCsatMailWindow(db, window.after, window.before);
	let sent = 0;
	for (const doc of docs) {
		const record = Object.assign({ id: doc.id }, doc.data() || {});
		if (!record.email || !record.csatRemindedAt) continue;
		if (record.csatRecurAt) continue;
		if (record.status !== 'complete' && record.status !== 'stopped') continue;
		const stopped = await db
			.collection('url_review_notes')
			.where('email', '==', record.email)
			.where('status', '==', 'follow-stop')
			.limit(1)
			.get();
		if (!stopped.empty) continue;
		const prior = await db.collection('url_review_csat').where('reviewId', '==', doc.id).limit(1).get();
		if (!prior.empty) continue;
		const [stopUrl, csatUrl] = await Promise.all([stopLinkFor(record.email, record.lang), csatLinkFor(record)]);
		if (!csatUrl) continue;
		let host = String(record.host || '').trim();
		if (!host && record.url) {
			try {
				host = new URL(record.url).hostname;
			} catch (error) {
				host = '';
			}
		}
		const parts = csat.recurMail(record.lang, host || 'your site', csatUrl);
		const t = customerMail.COPY[customerMail.langOf(record.lang)];
		const mail = {
			lang: parts.lang,
			subject: parts.subject,
			text:
				parts.text +
				'\n\n' +
				customerMail.footerText(t, customerMail.fill(t.why, { host: host || 'your site' }), { stopUrl }),
			html: customerMail.shell(
				parts.lang,
				parts.subject,
				parts.html,
				customerMail.footerHtml(t, customerMail.fill(t.why, { host: host || 'your site' }), { stopUrl })
			),
		};
		const ok = await sendAskerMail(record.email, mail, stopUrl, 'url-review-csat-recur');
		if (ok) {
			sent += 1;
			await doc.ref.set({ csatRecurAt: new Date().toISOString() }, { merge: true });
		}
	}
	return { sent, scanned: docs.length };
}

exports.sendCsatRecurrence = scheduled(withMail, 'sendCsatRecurrence', () => sendCsatRecurrence());

// Ended outreach trials get their AFTER code (#3136); the note to the person goes out only with the follow-up notes' switch.
async function outreachTrialsRun() {
	const db = getFirestore();
	return outreachTrials.endTrials(db, {
		mail: async (row, note) => {
			if (process.env.REVIEW_NOTES_LIVE !== '1' || !row.email) return false;
			const stopped = await db
				.collection('url_review_notes')
				.where('email', '==', row.email)
				.where('status', '==', 'follow-stop')
				.limit(1)
				.get();
			if (!stopped.empty) return false;
			const stopUrl = await stopLinkFor(row.email, note.lang);
			return sendFaceMail(
				note.lang,
				row.email,
				outreachTrials.followupNote(note.lang, Object.assign({}, note.vars, { stop: stopUrl })),
				stopUrl,
				'url-review-trial-followup'
			);
		},
	});
}

exports.outreachTrials = scheduled(withMail, 'outreachTrials', () => outreachTrialsRun());

// Claims one pending owner notice, sends it, and records the outcome. Shared by sendOwnerNotices and
// scripts/owner-notice-send-all.js. Returns { outcome, reason, email, source, sourceUrl, sentAt }.
async function sendQueuedNotice(ref, by) {
	const db = getFirestore();
	let notice = null;
	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() : null;
		if (!data || data.status !== 'pending') return;
		notice = data;
		tx.update(ref, { status: 'sending' });
	});
	if (!notice) {
		const snap = await ref.get();
		return { outcome: 'skipped', reason: snap.exists ? 'already-' + snap.data().status : 'no-contact' };
	}
	let result;
	try {
		result = await sendOwnerNotice(notice, notice.email);
	} catch (error) {
		result = { error: String((error && error.message) || 'The notice failed.').slice(0, 200) };
	}
	if (result.error) {
		await ref.update({ status: 'pending', lastError: result.error, tries: FieldValue.increment(1) });
		return { outcome: 'failed', reason: result.error, email: notice.email };
	}
	const at = new Date().toISOString();
	const sent = result.notice;
	await ref.update({
		status: 'sent',
		sentAt: at,
		decidedAt: at,
		by,
		cardId: result.card.id,
		email: sent.email,
		source: sent.source,
		sourceUrl: sent.sourceUrl || '',
		lastError: '',
		expireAt: keepUntil(),
	});
	await db.collection('url_review_owner_notice_log').add({
		domain: notice.domain,
		host: notice.host,
		email: sent.email,
		source: sent.source,
		sourceUrl: sent.sourceUrl || '',
		reviewId: notice.reviewId,
		cardId: result.card.id,
		sentAt: at,
		by,
		expireAt: keepUntil(),
	});
	return { outcome: 'sent', email: sent.email, source: sent.source, sourceUrl: sent.sourceUrl || '', sentAt: at };
}

// Sends (or drops) one held re-run: the desk's Send button and Jarvis's rerun-held action. Null when it is no longer held.
async function releaseHeldRerun(id, send, by) {
	const db = getFirestore();
	const ref = db.collection('url_review_reruns').doc(String(id || '-'));
	const decidedAt = new Date().toISOString();
	let doc = null;
	await db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const data = snap.exists ? snap.data() : null;
		if (!data || data.status !== 'held' || !data.record) return;
		doc = data;
		tx.update(ref, { status: send ? 'sent' : 'dropped', decidedAt, by });
	});
	if (!doc) return null;
	const failures = db.collection('url_review_failures');
	const rows = await rerunFailures(doc);
	const promise = reviewPromise.pendingPromise(rows, Date.now());
	const settle = (fields) =>
		Promise.all((promise ? promise.ids || [] : []).map((failureId) => failures.doc(failureId).update(fields)));
	await Promise.all(
		rows
			.filter((row) => row.rerun && row.rerun.id === String(id))
			.map((row) => failures.doc(row.id).update({ 'rerun.status': send ? 'sent' : 'dropped' }))
	);
	// A dropped promised re-run still owes the asker word: the apology, as when the window closes. One that already had it
	// gets the last note when PROMISE_GIVE_UP_DAYS pass.
	if (!send) {
		if (promise && promise.state !== 'apologized') {
			try {
				if (await sendPromiseApology(Object.assign({ hours: reviewPromise.PROMISE_DEADLINE_H }, promise)))
					await settle(reviewPromise.settled('given-up', { 'promise.dropped': true }));
			} catch (error) {
				console.error('Promise apology after a drop failed:', error);
			}
		}
		return { status: 'dropped' };
	}
	const record = reviewFailures.sentRecord(doc, decidedAt);
	await db.collection('url_reviews').doc(record.id).set(record);
	await countReviewed(record.report);
	await saveReviewThreats(record);
	try {
		await queueOwnerNotice(record);
	} catch (error) {
		console.error('Owner notice queue failed:', error);
	}
	let mailed = false;
	try {
		mailed = await mailReportToAsker(record, promise);
		if (!mailed) await ref.update({ mailError: 'mail is not configured' });
	} catch (error) {
		mailed = false;
		console.error('Re-run mail to the asker failed:', error);
		await ref.update({ mailError: String((error && error.message) || 'mail failed').slice(0, 200) });
	}
	if (promise) {
		await settle(
			mailed
				? reviewPromise.settled(reviewPromise.reportState(promise), { 'promise.reportId': record.id })
				: promise.state === 'apologized'
					? { 'promise.mailError': 'the report mail failed' }
					: { 'promise.state': 'held' }
		);
	}
	return { status: 'sent', reportId: record.id, mailed };
}

// A re-run's failures, and the others that share their promise's code, so the promise is read where it is kept: a Mac
// rescue or a re-run from the desk saves the re-run without it, and a re-run's own copy may predate the apology.
async function rerunFailures(doc) {
	const col = getFirestore().collection('url_review_failures');
	const ids = Array.from(
		new Set((doc.failureIds || []).concat((doc.promise && doc.promise.ids) || []).map(String))
	).slice(0, 40);
	const rows = (await Promise.all(ids.map((id) => col.doc(id).get())))
		.filter((snap) => snap.exists)
		.map((snap) => Object.assign({ id: snap.id }, snap.data()));
	const coded = rows.find((row) => row.promise && row.promise.coupon);
	if (!coded) return rows;
	const same = await col.where('promise.coupon', '==', coded.promise.coupon).limit(40).get();
	same.docs.forEach((snap) => {
		if (!ids.includes(snap.id)) rows.push(Object.assign({ id: snap.id }, snap.data()));
	});
	return rows;
}

const NOTICE_TRIES = 3;

// Monday to Saturday late morning: pending notices whose site is now on Live Reports, up to the daily cap.
async function sendOwnerNotices() {
	if (process.env.OWNER_NOTICES_LIVE !== '1') return 'off: OWNER_NOTICES_LIVE is not 1';
	const cap = ops.budget('ownerNoticesPerDay', process.env);
	const [pending, index] = await Promise.all([
		getFirestore().collection('url_review_owner_notices').where('status', '==', 'pending').limit(300).get(),
		liveReportIndex(),
	]);
	const ready = pending.docs.filter(
		(doc) => (doc.data().tries || 0) < NOTICE_TRIES && ownerNotice.liveCard(index, doc.data().host)
	);
	const tally = { sent: 0, failed: 0, skipped: 0 };
	for (const doc of ready) {
		if (tally.sent >= cap) break;
		const row = await sendQueuedNotice(doc.ref, 'sendOwnerNotices');
		tally[row.outcome] = (tally[row.outcome] || 0) + 1;
		if (row.outcome === 'failed') console.error('Owner notice to ' + doc.id + ' failed: ' + row.reason);
		if (row.outcome === 'sent') await new Promise((resolve) => setTimeout(resolve, 1500));
	}
	return tally.sent + ' sent, ' + tally.failed + ' failed, ' + (pending.size - ready.length) + ' waiting for a card';
}

exports.sendOwnerNotices = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '512MB', secrets: SECRETS.mail }),
	'sendOwnerNotices',
	() => sendOwnerNotices()
);

const sweep = require('./url-review-sweep');
const pastRerun = require('./url-review-rerun-past');

async function sweepJson(name) {
	const res = await fetch(customerMail.SITE + '/assets/sweep/' + name, {
		cache: 'no-store',
		signal: AbortSignal.timeout(10000),
	});
	if (!res.ok) throw new Error('Sweep seeds ' + name + ' answered ' + res.status);
	return res.json();
}

// Reviewed by anyone (or the sweep, which may have landed on another host) within REVISIT_DAYS.
async function reviewedLately(host) {
	const since = new Date(Date.now() - sweep.REVISIT_DAYS * 864e5).toISOString();
	const reviews = getFirestore().collection('url_reviews');
	const snaps = await Promise.all([
		reviews.where('report.host', '==', host).select('createdAt').limit(20).get(),
		reviews.where('sweep.host', '==', host).select('createdAt').limit(20).get(),
	]);
	return snaps.some((snap) => snap.docs.some((doc) => String(doc.get('createdAt') || '') > since));
}

// Up to sweep.PER_TICK sites a tick, sweepConcurrency at once, at night, without web search. SWEEP_LIVE=1 turns it on.
async function sweepReviews() {
	if (process.env.SWEEP_LIVE !== '1') return 'off: SWEEP_LIVE is not 1';
	const tickStarted = Date.now();
	const db = getFirestore();
	const ref = db.collection('url_review_sweep').doc('state');
	const day = new Date().toISOString().slice(0, 10);
	const cap = ops.budget('sweepPerDay', process.env);
	const state = (await ref.get()).data() || {};
	if (sweep.doneOn(state, day) >= cap) return 'daily cap reached';
	const [index, unlisted] = await Promise.all([sweepJson('index.json'), unlistedHosts()]);
	const countries = Object.keys(index.countries || {}).filter((cc) => index.countries[cc] > 0);
	if (!countries.length) return 'no seeds';
	const seeds = new Map();
	const next = async (at) => {
		const slot = sweep.nextSlot(at, countries);
		if (!seeds.has(slot.cc)) seeds.set(slot.cc, (await sweepJson(slot.cc + '.json')).hosts || []);
		const hosts = seeds.get(slot.cc);
		return {
			state: slot.state,
			target: hosts.length
				? {
						host: hosts[slot.at % hosts.length],
						cc: slot.cc,
						month: index.month || '',
						rank: (slot.at % hosts.length) + 1,
					}
				: null,
		};
	};
	const hold = { state, save: (moved) => ref.set(moved) };
	const full = (at, running) => sweep.doneOn(at, day) + running >= cap;
	return sweepTick(hold, {
		slots: ops.budget('sweepConcurrency', process.env),
		tickStarted,
		day,
		unlisted,
		next,
		full,
	});
}

// One tick of a lane: the next sites from next(state) (the lap's, or the outreach lane's), `slots` reviews at once,
// each tallied and saved as it ends. hold: { state, save(state) }. full(state, running) stops new picks at the cap.
async function sweepTick(hold, { slots, tickStarted, day, unlisted, next, full }) {
	const busy = new Set();
	let dirty = false;
	const notes = await sweep.runTick({
		slots,
		room: () => sweep.roomForReview(Date.now() - tickStarted),
		pick: async () => {
			if (full(hold.state, busy.size)) return { note: 'daily cap reached' };
			const pick = await sweepPick(hold.state, day, unlisted, next, busy);
			hold.state = pick.state;
			dirty = true;
			if (!pick.target) return { note: 'nothing to review' };
			busy.add(reviewPublish.bare(pick.target.host));
			return { target: pick.target };
		},
		review: (target) => sweepRun(target),
		settle: async (target, run) => {
			busy.delete(reviewPublish.bare(target.host));
			hold.state = sweep.tally(
				hold.state,
				day,
				run.outcome,
				Object.assign(
					{},
					target,
					{ at: new Date().toISOString(), outcome: run.outcome, note: run.note },
					run.reason ? { reason: run.reason } : {}
				)
			);
			await hold.save(hold.state);
			dirty = false;
			return run.note;
		},
	});
	if (dirty) await hold.save(hold.state);
	return notes.join('; ');
}

// The next site from next(state) that nobody reviewed lately and no review of this tick is on (busy: bare hosts).
// Returns the moved-on state, with the skipped sites tallied, and the target or null.
async function sweepPick(state, day, unlisted, next, busy) {
	for (let tries = 0; tries < 8; tries += 1) {
		const pick = await next(state);
		if (!pick) break;
		state = pick.state;
		const candidate = pick.target;
		if (!candidate) continue;
		const bare = reviewPublish.bare(candidate.host);
		if (
			!candidate.host ||
			busy.has(bare) ||
			unlisted.some((u) => bare === u || bare.endsWith('.' + u)) ||
			(await reviewedLately(candidate.host))
		) {
			state = sweep.tally(
				state,
				day,
				'skipped',
				Object.assign({}, candidate, { at: new Date().toISOString(), outcome: 'skipped' })
			);
			continue;
		}
		return { state, target: candidate };
	}
	return { state, target: null };
}

// One sweep review run to its outcome; a failure is logged and saved, never thrown.
async function sweepRun(target) {
	const startedAt = Date.now();
	const lines = [];
	const log = (text) => {
		if (lines.length < 5000) lines.push({ t: Date.now() - startedAt, text });
	};
	const stopped = () => Date.now() - startedAt > sweep.REVIEW_MS;
	try {
		const { record, report } = await sweepReview(target, {
			log,
			stopped,
			browse: sweep.patientBrowse(browseForReview, stopped),
		});
		return {
			outcome: 'done',
			note:
				target.host +
				' (' +
				target.cc +
				') ' +
				record.status +
				', ' +
				((report.limits && report.limits.pagesRead) || 0) +
				' pages',
		};
	} catch (error) {
		const reason = String((error && error.message) || error).slice(0, 160);
		const note = target.host + ' (' + target.cc + ') failed: ' + reason;
		console.error('Sweep review of ' + note);
		await saveSweepFailure(target, error, lines, startedAt);
		return { outcome: 'failed', reason, note };
	}
}

// The outreach lane (#2363): prospects and peer-group sites from url_review_sweep/outreach, all day, apart from the
// country lap's night cap. Its cursor and tallies live in url_review_sweep/lane.
async function outreachSweep() {
	if (process.env.SWEEP_LIVE !== '1') return 'off: SWEEP_LIVE is not 1';
	const tickStarted = Date.now();
	const col = getFirestore().collection('url_review_sweep');
	const day = new Date().toISOString().slice(0, 10);
	const cap = ops.budget('outreachPerDay', process.env);
	const [laneDoc, stateDoc, listDoc, unlisted] = await Promise.all([
		col.doc('lane').get(),
		col.doc('state').get(),
		col.doc('outreach').get(),
		unlistedHosts(),
	]);
	const hold = { state: sweep.laneStart(laneDoc.data(), stateDoc.data()), save: (moved) => col.doc('lane').set(moved) };
	const list = (listDoc.data() || {}).hosts || [];
	const next = (at) => sweep.nextOutreach(at, list, day, cap);
	const full = (at, running) => (Number((((at || {}).days || {})[day] || {}).outreach) || 0) + running >= cap;
	return sweepTick(hold, {
		slots: ops.budget('outreachConcurrency', process.env),
		tickStarted,
		day,
		unlisted,
		next,
		full,
	});
}

// One sweep review, saved like any other: its url_reviews row, the counts, and its queued owner notice.
// Also the path a re-run of a failed sweep review takes, so it has no asker to email.
// Outreach reviews queue no notice: the campaign's own mail reaches those owners.
async function sweepReview(target, controls) {
	const value = sweep.intake(target);
	const report = await urlReview.reviewTarget(
		value.url,
		Object.assign(
			{
				mentions: false,
				browse: browseForReview,
				pagespeed: process.env.PAGESPEED_KEY
					? (page) => urlReview.pageSpeed(page, process.env.PAGESPEED_KEY)
					: undefined,
				crux:
					process.env.CRUX_KEY || process.env.PAGESPEED_KEY
						? (page) => urlReview.cruxHistory(page, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
						: undefined,
				webrisk: process.env.WEBRISK_KEY ? (page) => urlReview.webRisk(page, process.env.WEBRISK_KEY) : undefined,
				doh: lookalikes.doh,
				places: findPlaces(),
			},
			controls
		)
	);
	const record = Object.assign(urlReview.intakeRecord(value, report, { country: target.cc.toUpperCase() }), {
		source: 'sweep',
		sweep: target,
	});
	await getFirestore().collection('url_reviews').doc(record.id).set(record);
	await countReviewed(record.report);
	await saveReviewThreats(record);
	if (target.outreach) return { record, report };
	try {
		await queueOwnerNotice(record, { search: false });
	} catch (error) {
		console.error('Owner notice queue failed for ' + target.host + ':', error);
	}
	return { record, report };
}

async function saveSweepFailure(target, error, lines, startedAt) {
	try {
		const col = getFirestore().collection('url_review_failures');
		const runId = 'sweep-' + col.doc().id;
		const run = Object.assign({}, sweep.intake(target), {
			kind: 'failed',
			runId,
			error,
			lines,
			startedAt,
			endedAt: Date.now(),
			source: 'sweep',
			sweep: target,
		});
		await col.doc(runId).set(reviewFailures.failureRecord(run));
	} catch (saveError) {
		console.error('Sweep failure log save failed for ' + target.host + ':', saveError);
	}
}

exports.sweepReviews = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('sweepReviews'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: sweep.TICK_SECONDS,
		memory: '2GiB',
		maxInstances: 1,
		secrets: SECRETS.sweep,
	},
	() => track('sweepReviews', () => sweepReviews())
);

// Retention (#3823 #4026): weekly. Dry run unless RETENTION_APPLY=on in functions/.env; the counts go to retention_runs.
exports.retentionSweep = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('retentionSweep'),
		timeZone: ops.TIME_ZONE,
		// Large collections can hang a single page read past 540s (#5275); finish early with warn instead.
		timeoutSeconds: 900,
		memory: '1GiB',
		maxInstances: 1,
	},
	() =>
		track('retentionSweep', async () => {
			const report = await retention.sweep(getFirestore(), {
				apply: process.env.RETENTION_APPLY === 'on',
				budgetMs: 780000,
			});
			const note = retention.summary(report);
			return report.truncated || report.queryError ? { note, warn: true } : note;
		})
);

// Legal watch (#4004): weekly, fetches the official pages legal/clauses.json cites and files ONE issue under #4004 when a page's
// text changed since last week. It only reads: it never edits the clauses, the sign-off or the legal page (functions/legal-watch.js).
exports.legalWatch = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('legalWatch'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 540,
		memory: '512MiB',
		maxInstances: 1,
		retryConfig: { retryCount: 0 },
		secrets: SECRETS.legalWatch,
	},
	() =>
		track('legalWatch', async () => {
			const legalWatch = require('./legal-watch');
			const token = await githubApp.token();
			return legalWatch.run({
				db: getFirestore(),
				fetchImpl: fetch,
				clauses: await legalWatch.loadClauses(fetch),
				openIssue: token
					? (issue) =>
							openBoardIssue({ title: issue.title, body: issue.body, labels: ['area:be'], parent: 4004 }, token)
					: null,
			});
		})
);

// Place ID drift (#5192): weekly Place Details vs owner-approved canonical profile. Dry run until PLACE_DRIFT_WATCH_LIVE=1.
exports.placeDriftWatch = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('placeDriftWatch'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 540,
		memory: '256MiB',
		maxInstances: 1,
		retryConfig: { retryCount: 0 },
		secrets: SECRETS.placeDriftWatch,
	},
	() =>
		track('placeDriftWatch', async () => {
			const placeDrift = require('./url-review-place-drift');
			return placeDrift.run({
				db: getFirestore(),
				key: process.env.PLACES_KEY,
				fetchImpl: fetch,
				live: placeDrift.live(process.env),
			});
		})
);

const checkoutReconcile = require('./checkout-reconcile');

// Checkout reconcile (#3837): daily compare of recent PayPal payment rows vs provider captures.
async function runCheckoutReconcile() {
	const keys = paypalKeys('live');
	let ready = false;
	try {
		urlReview.paypalCredentials(keys);
		ready = true;
	} catch (error) {
		ready = false;
	}
	const provider = ready
		? {
				ready: true,
				async getCapture(captureId) {
					const creds = urlReview.paypalCredentials(keys);
					const token = await urlReview.paypalAccessToken(creds);
					const res = await fetch('https://' + creds.host + '/v2/payments/captures/' + captureId, {
						headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
						signal: AbortSignal.timeout(12000),
					});
					if (!res.ok) return null;
					return res.json();
				},
				async getOrder(orderId) {
					const creds = urlReview.paypalCredentials(keys);
					const token = await urlReview.paypalAccessToken(creds);
					const res = await fetch('https://' + creds.host + '/v2/checkout/orders/' + orderId, {
						headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
						signal: AbortSignal.timeout(12000),
					});
					if (!res.ok) return null;
					return res.json();
				},
			}
		: { ready: false };
	return checkoutReconcile.run({
		store: checkoutReconcile.firestoreStore(getFirestore()),
		provider,
		log: (text) => console.log(text),
	});
}

exports.checkoutReconcile = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('checkoutReconcile'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 300,
		memory: '512MiB',
		maxInstances: 1,
		retryConfig: { retryCount: 0 },
		secrets: SECRETS.checkoutReconcile,
	},
	() => track('checkoutReconcile', () => runCheckoutReconcile())
);


exports.outreachSweep = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('outreachSweep'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: sweep.TICK_SECONDS,
		memory: '2GiB',
		maxInstances: 1,
		secrets: SECRETS.sweep,
	},
	() => track('outreachSweep', () => outreachSweep())
);

// One passive review with every optional check the deployment has a key for; the past-report re-run (#3458) and the
// scheduled watch (#1135) both run it.
function reviewSiteOnce(url) {
	return urlReview.reviewTarget(url, {
		mentions: false,
		browse: browseForReview,
		pagespeed: process.env.PAGESPEED_KEY ? (page) => urlReview.pageSpeed(page, process.env.PAGESPEED_KEY) : undefined,
		crux:
			process.env.CRUX_KEY || process.env.PAGESPEED_KEY
				? (page) => urlReview.cruxHistory(page, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
				: undefined,
		webrisk: process.env.WEBRISK_KEY ? (page) => urlReview.webRisk(page, process.env.WEBRISK_KEY) : undefined,
		doh: lookalikes.doh,
		places: findPlaces(),
	});
}

// Finished-report re-run (#3458): daytime ticks so the night country sweep keeps the browser first; both share
// sweepPerDay via url_review_sweep/state. Off until PAST_RERUN_LIVE=1 and the campaign doc is status running.
async function pastRerunReviews() {
	if (process.env.SWEEP_LIVE !== '1') return 'off: SWEEP_LIVE is not 1';
	const db = getFirestore();
	const campRef = pastRerun.campaignRef(db);
	const sweepRef = db.collection('url_review_sweep').doc('state');
	const day = new Date().toISOString().slice(0, 10);
	const cap = ops.budget('sweepPerDay', process.env);
	const [campSnap, sweepSnap, pendingSnap, stopNotes, ownerStops] = await Promise.all([
		campRef.get(),
		sweepRef.get(),
		campRef.collection('hosts').where('state', '==', 'pending').limit(40).get(),
		db.collection('url_review_notes').where('status', '==', 'follow-stop').select('email').limit(500).get(),
		db.collection('url_review_owner_stops').select().limit(500).get(),
	]);
	const progress = campSnap.data() || {};
	const opened = pastRerun.gate({ env: process.env, progress });
	if (!opened.ok) return opened.why;
	let sweepState = sweepSnap.data() || {};
	let room = pastRerun.roomLeft(sweep.doneOn(sweepState, day), cap);
	if (!room) return 'daily cap reached';
	if (pendingSnap.empty) return progress.hosts ? 'queue empty' : 'bootstrap needed';

	const stops = new Set();
	stopNotes.docs.forEach((doc) => {
		const e = pastRerun.emailOf(doc.get('email'));
		if (e) stops.add(e);
	});
	ownerStops.docs.forEach((doc) => stops.add(String(doc.id).toLowerCase()));

	const KIND_RANK = { visitor: 0, rival: 1, sweep: 2 };
	const pending = pendingSnap.docs
		.map((doc) => Object.assign({ id: doc.id }, doc.data()))
		.sort(
			(a, b) => (KIND_RANK[a.kind] || 9) - (KIND_RANK[b.kind] || 9) || String(a.bare).localeCompare(String(b.bare))
		);

	const tickStarted = Date.now();
	const notes = [];
	for (const entry of pending) {
		if (room <= 0) break;
		if (!sweep.roomForReview(Date.now() - tickStarted)) break;
		const bare = pastRerun.bareOf(entry.bare || entry.host || entry.id);
		if (!bare) continue;
		const hostDoc = pastRerun.hostRef(db, bare);
		const claimed = await db.runTransaction(async (tx) => {
			const snap = await tx.get(hostDoc);
			if (!snap.exists || snap.get('state') !== 'pending') return null;
			tx.set(hostDoc, { state: 'running', startedAt: new Date().toISOString() }, { merge: true });
			return Object.assign({ bare }, snap.data(), { bare });
		});
		if (!claimed) continue;

		const contacted = new Set([claimed.contacted === true ? pastRerun.emailOf(claimed.email) : ''].filter(Boolean));
		if (claimed.contactedEmail) contacted.add(pastRerun.emailOf(claimed.contactedEmail));
		const to = pastRerun.mailAddress(claimed, {
			stops,
			contacted: claimed.kind === 'visitor' ? new Set([pastRerun.emailOf(claimed.email)]) : contacted,
		});
		let outcome = 'skipped';
		let reviewId = '';
		let code = '';
		let error = '';
		try {
			const value = {
				url: 'https://' + bare + '/',
				name: 'Past re-run',
				email: to || '',
				reason: 'Finished-report re-run (#3458): new checks on a site that already had a report',
				reasonCode: 'rerun-past',
				frameworks: ['Playwright'],
				lang: claimed.lang || 'en',
			};
			const report = await reviewSiteOnce(value.url);
			const record = Object.assign(urlReview.intakeRecord(value, report, {}), {
				source: 'rerun-past',
				pastRerun: { priorId: claimed.priorId || '', bare, kind: claimed.kind || '' },
			});
			await db.collection('url_reviews').doc(record.id).set(record);
			await countReviewed(record.report);
			await saveReviewThreats(record);
			reviewId = record.id;
			outcome = 'reviewed';
			room -= 1;
			sweepState = sweep.tally(sweepState, day, 'done', {
				host: bare,
				at: new Date().toISOString(),
				outcome: 'done',
				pastRerun: true,
			});
			await sweepRef.set(sweepState);

			if (to && record.status === 'complete') {
				code = await pastRerun.mintFor(db, { email: to, host: bare }, Date.now());
				const stopUrl = await stopLinkFor(to, record.lang);
				const mail = pastRerun.mailFor(record, { code, stopUrl });
				const sent = await sendAskerMail(to, mail, stopUrl, 'url-review-rerun-past');
				if (sent) {
					outcome = 'mailed';
					await campRef
						.collection('sends')
						.doc(pastRerun.hashOf(to))
						.set(
							{
								emailHash: pastRerun.hashOf(to),
								code,
								host: bare,
								reviewId,
								state: 'sent',
								at: new Date().toISOString(),
							},
							{ merge: true }
						);
				}
			}
		} catch (err) {
			error = String((err && err.message) || err).slice(0, 160);
			outcome = 'failed';
			room -= 1;
			sweepState = sweep.tally(sweepState, day, 'failed', {
				host: bare,
				at: new Date().toISOString(),
				outcome: 'failed',
				reason: error,
				pastRerun: true,
			});
			await sweepRef.set(sweepState);
			console.error('Past re-run of ' + bare + ' failed: ' + error);
		}

		const nextProgress = pastRerun.progressAfter(progress, outcome === 'failed' ? 'failed' : outcome, Date.now());
		Object.assign(progress, nextProgress);
		await hostDoc.set(
			{
				state: outcome === 'failed' ? 'failed' : 'done',
				reviewId,
				code: code || '',
				mailedAt: outcome === 'mailed' ? new Date().toISOString() : '',
				error,
				finishedAt: new Date().toISOString(),
			},
			{ merge: true }
		);
		await campRef.set(progress, { merge: true });
		notes.push(bare + ' ' + outcome + (error ? ' (' + error + ')' : ''));
	}
	return notes.join('; ') || 'nothing to review';
}

exports.pastRerunReviews = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('pastRerunReviews'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: sweep.TICK_SECONDS,
		memory: '2GiB',
		maxInstances: 1,
		secrets: SECRETS.pastRerunReviews,
	},
	() => track('pastRerunReviews', () => pastRerunReviews())
);

// Scheduled watches (#1135): re-review what signed-in owners watch and mail only a change for the worse. A dry run
// (lists what is due, no crawl) until WATCH_LIVE=1; the mail has its own switch, CONTINUOUS_WATCH_MAIL_SEND=on.
const watchSchedule = require('./url-review-watch-schedule');

async function sendWatchAlert(db, { row, record, prior, cmp, gate }) {
	const email = row.alertEmail;
	const open = watchMailIdem.cronGate({ env: process.env, email });
	if (!open.ok) return { sent: false, why: open.why };
	const stopped = await db
		.collection('url_review_notes')
		.where('email', '==', email)
		.where('status', '==', 'follow-stop')
		.limit(1)
		.get();
	if (!stopped.empty) return { sent: false, why: 'stopped' };
	const stopUrl = await stopLinkFor(email, record.lang);
	const delta = watchMailDelta.attachSections(prior, record, record.lang);
	const mail = customerMail.watchAlertMail(record, { cmp, reasons: gate.reasons, delta, stopUrl, host: row.host });
	const idem = await watchMailIdem.sendOnce({
		db,
		email,
		watchId: row.id,
		windowKey: record.id,
		stopUrl,
		env: process.env,
		send: ({ mergeMailHeaders }) => sendAskerMail(email, mergeMailHeaders(mail), stopUrl, 'url-review-watch-alert'),
	});
	return { sent: watchMailIdem.mailedFromIdem(idem), why: idem.why || idem.state || '' };
}

// Concierge pilot desk list + expiry reminders (#4813). No billing; reminder mail uses the watch-mail gate.
async function readWatchPilots(db, now) {
	const [interestSnap, accountSnap] = await Promise.all([
		db.collection(watchSchedule.INTEREST_COLLECTION).limit(500).get(),
		db.collection('url_review_accounts').where('watchPilot', '==', true).limit(200).get(),
	]);
	const interest = interestSnap.docs.map((doc) => doc.data() || {});
	const accounts = accountSnap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	return watchSchedule.pilotDeskRows(interest, accounts, now);
}

async function sendPilotReminders(db, now) {
	const rows = await readWatchPilots(db, now);
	const due = watchSchedule.pilotsNeedingReminder(rows, now, { windows: [7, 1] });
	let sent = 0;
	for (const item of due) {
		try {
			if (!watchMailIdem.cronGate({ env: process.env, email: item.email }).ok) continue;
			const stopped = await db
				.collection('url_review_notes')
				.where('email', '==', item.email)
				.where('status', '==', 'follow-stop')
				.limit(1)
				.get();
			if (!stopped.empty) continue;
			const stopUrl = await stopLinkFor(item.email, item.lang);
			const mail = customerMail.watchPilotReminderMail({
				email: item.email,
				lang: item.lang,
				daysLeft: item.daysLeft,
				expiresAt: item.expiresAt,
				freeCap: watchSchedule.MAX_PER_OWNER,
				stopUrl,
			});
			const idem = await watchMailIdem.sendOnce({
				db,
				email: item.email,
				watchId: 'pilot-' + item.email,
				windowKey: item.key,
				stopUrl,
				env: process.env,
				send: ({ mergeMailHeaders }) =>
					sendAskerMail(item.email, mergeMailHeaders(mail), stopUrl, 'url-review-watch-pilot-reminder'),
			});
			if (!watchMailIdem.mailedFromIdem(idem)) continue;
			sent += 1;
			await db
				.collection(watchSchedule.INTEREST_COLLECTION)
				.doc(watchSchedule.interestIdOf(item.email))
				.set(
					{ email: item.email, pilotReminders: FieldValue.arrayUnion(item.key), pilotRemindedAt: new Date(now).toISOString() },
					{ merge: true }
				);
		} catch (error) {
			console.error('Watch pilot reminder failed:', error);
		}
	}
	return { due: due.length, sent };
}

async function watchReviews() {
	const db = getFirestore();
	const live = process.env.WATCH_LIVE === '1' && process.env.SWEEP_LIVE === '1';
	const stateRef = db.collection('url_review_watch_state').doc('daily');
	const day = new Date().toISOString().slice(0, 10);
	const snap = await db.collection(watchSchedule.COLLECTION).where('enabled', '==', true).limit(500).get();
	const rows = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const state = (await stateRef.get()).data() || {};
	const done = state.day === day ? Number(state.done) || 0 : 0;
	const room = Math.max(0, ops.budget('watchPerDay', process.env) - done);
	const started = Date.now();
	let ran = 0;
	const result = await watchSchedule.tick(
		rows,
		{
			room: () => ran < room && sweep.roomForReview(Date.now() - started),
			claim: (row) =>
				db.runTransaction(async (tx) => {
					const ref = db.collection(watchSchedule.COLLECTION).doc(row.id);
					const fresh = await tx.get(ref);
					if (!fresh.exists || !watchSchedule.isDue(Object.assign({ id: row.id }, fresh.data()), Date.now())) return false;
					tx.set(ref, { leaseUntil: new Date(Date.now() + watchSchedule.LEASE_MS).toISOString() }, { merge: true });
					return true;
				}),
			finish: async (row, patch) => {
				ran += 1;
				await db.collection(watchSchedule.COLLECTION).doc(row.id).set(patch, { merge: true });
				await stateRef.set({ day, done: done + ran }, { merge: true });
			},
			review: async (host, row) => {
				const value = {
					url: 'https://' + host + '/',
					name: 'Scheduled watch',
					email: row.alertEmail,
					reason: 'Scheduled watch (#1135): the owner asked for a ' + row.cadence + ' re-review',
					reasonCode: 'watch',
					frameworks: ['Playwright'],
					lang: row.lang || 'en',
				};
				const report = await reviewSiteOnce(value.url);
				// Free while pricing is TBD: paid/free only open the report in full for its owner.
				return Object.assign(urlReview.intakeRecord(value, report, {}), {
					source: 'watch',
					paid: true,
					free: true,
					priceUsd: 0,
				});
			},
			save: async (record) => {
				await db.collection('url_reviews').doc(record.id).set(record);
				await countReviewed(record.report);
				await saveReviewThreats(record);
			},
			loadPrior: async (id) => {
				const prior = await db.collection('url_reviews').doc(id).get();
				return prior.exists ? prior.data() : null;
			},
			compare: (prior, report) => urlReview.compareRuns(prior, report),
			sendAlert: (input) => sendWatchAlert(db, input),
		},
		{ live, limit: Math.min(2, room || 0) }
	);
	const head = (live ? 'live' : 'dry run (set WATCH_LIVE=1 and SWEEP_LIVE=1)') + ': ' + result.due + ' due';
	const notes = result.notes.slice();
	try {
		// Pilot expiry reminders ride the watch tick; the mail is gated by CONTINUOUS_WATCH_MAIL_SEND=on (#4813).
		const reminders = await sendPilotReminders(db, Date.now());
		if (reminders.due) notes.push('pilot reminders: ' + reminders.sent + '/' + reminders.due + ' sent');
	} catch (error) {
		console.error('Watch pilot reminders failed:', error);
	}
	return [head].concat(notes).join('; ');
}

exports.watchReviews = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('watchReviews'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: sweep.TICK_SECONDS,
		memory: '2GiB',
		maxInstances: 1,
		secrets: SECRETS.watchReviews,
		retryConfig: { retryCount: 0 },
	},
	() => track('watchReviews', () => watchReviews())
);

// Local-business prospects from Google Maps for tonight's sweep (#2120); see functions/url-review-prospects.js.
async function placesProspects() {
	const key = process.env.PLACES_KEY;
	if (!key) return 'no PLACES_KEY';
	const db = getFirestore();
	const sweepRef = db.collection('url_review_sweep');
	const [stateSnap, outreachSnap, sweepSnap, laneSnap] = await Promise.all(
		['places', 'outreach', 'state', 'lane'].map((name) => sweepRef.doc(name).get())
	);
	const hosts = (outreachSnap.data() || {}).hosts || [];
	const waiting = Math.max(0, hosts.length - sweep.outreachView(sweepSnap.data(), laneSnap.data()).outreachAt);
	const day = new Date().toISOString().slice(0, 10);
	const out = await prospects.night({
		state: stateSnap.data(),
		known: new Set(hosts.map((h) => h.host)),
		waiting,
		day,
		search: (body) => prospects.placesSearch(body, key),
	});
	if (out.calls) {
		await db
			.collection('url_review_places')
			.doc(day)
			.set(
				{
					day,
					calls: FieldValue.increment(out.calls),
					prospectCalls: FieldValue.increment(out.calls),
					errors: FieldValue.increment(out.errors),
					ok: FieldValue.increment(out.calls - out.errors),
				},
				{ merge: true }
			);
	}
	let added = 0;
	if (out.rows.length) {
		added = await db.runTransaction(async (tx) => {
			const ref = sweepRef.doc('outreach');
			const list = ((await tx.get(ref)).data() || {}).hosts || [];
			const known = new Set(list.map((h) => String(h.host || '').replace(/^www\./, '')));
			const fresh = out.rows.filter((r) => !known.has(r.host.replace(/^www\./, '')));
			if (fresh.length) tx.set(ref, { hosts: list.concat(fresh), updated: new Date().toISOString() }, { merge: true });
			return fresh.length;
		});
	}
	await sweepRef.doc('places').set(out.state);
	return out.state.last.skipped
		? 'skipped: ' + out.state.last.waiting + ' prospects still waiting'
		: out.calls + ' Places searches, ' + added + ' prospects added' + (out.errors ? ', ' + out.errors + ' errors' : '');
}

const prospects = require('./url-review-prospects');
exports.placesProspects = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('placesProspects'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 300,
		memory: '256MiB',
		maxInstances: 1,
		secrets: SECRETS.prospects,
	},
	() => track('placesProspects', () => placesProspects())
);

// The Wordfence vulnerability feed for the reviews' WordPress check (#3086); see functions/url-review-wordpress.js.
// No Cloud Scheduler retries: a retry is a second call to a key that Wordfence may suspend (#3808).
exports.wordfenceFeed = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('wordfenceFeed'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 540,
		memory: '1GiB',
		maxInstances: 1,
		retryConfig: { retryCount: 0 },
		secrets: SECRETS.wordfenceFeed,
	},
	() =>
		track('wordfenceFeed', async () => {
			const out = await require('./url-review-wordpress').refreshFeed({ key: process.env.WORDFENCE_KEY });
			if (out.skipped === 'rate limited' || out.skipped === 'backoff')
				return {
					warn: true,
					note:
						'skipped: ' + (out.skipped === 'backoff' ? 'rate limited, backing off until ' + out.until : 'rate limited'),
				};
			return out.skipped ? 'skipped: ' + out.skipped : out.count + ' records, ' + out.slugs + ' slugs stored';
		})
);

// Commercial-safe threat feeds (CISA KEV, DROP, Feodo, Tor, GDELT) + monthly DB-IP Lite index (#3816).
exports.threatFeeds = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('threatFeeds'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 300,
		memory: '1GiB',
		maxInstances: 1,
		secrets: SECRETS.threatFeeds,
	},
	() =>
		track('threatFeeds', async () => {
			const [feeds, geo] = await Promise.all([
				require('./url-review-targeted').refreshFeeds(),
				require('./url-review-host-geo').refreshDbipIndex(),
			]);
			// Cloudflare Radar, internal use only (#3935): a failure is reported, never fails the other feeds.
			const radar = await require('./url-review-radar')
				.refreshRadar({
					token: process.env.CLOUDFLARE_API_TOKEN,
					storage: require('firebase-admin/storage').getStorage(),
					bucket: require('./url-review-host-geo').BUCKET,
					now: Date.now(),
				})
				.catch((error) => ({ ok: false, error: String((error && error.message) || error).slice(0, 120) }));
			return [
				feeds.skipped ? 'feeds ' + feeds.skipped : 'kev ' + feeds.kev + ', gdelt ' + feeds.gdeltMentions,
				geo.skipped ? 'geo ' + geo.skipped : 'geo ' + geo.version,
				radar.ok
					? 'radar ' +
						radar.layer3Origin +
						' origins, ' +
						(radar.failed.length ? 'failed ' + radar.failed.join(',') : 'all lists')
					: 'radar ' + radar.error,
			].join('; ');
		})
);

const rivals = require('./url-review-rivals');
const placesNearby = require('./url-review-nearby');

// Reviews of a host (with or without www.) that could go public; the newest recent one, or null.
async function latestPublicReview(host, unlisted) {
	const reviews = getFirestore().collection('url_reviews');
	const name = rivals.bare(host);
	const snaps = await Promise.all(
		[name, 'www.' + name].map((value) => reviews.where('report.host', '==', value).limit(20).get())
	);
	const records = [].concat(...snaps.map((snap) => snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()))));
	return rivals.latestPublic(records, unlisted);
}

function findRivals(host, field, lang) {
	return rivals.findRivals(
		host,
		{
			search: (query) => urlReview.webSearch(query),
			ranker: (domains) => reviewMarket.trancoRanks(domains),
			registrable: urlReview.registrable,
		},
		field,
		lang
	);
}

// Looks up a report's natural competitors once per kind of competition and stores them on the record:
// the site's own field in report.rivals, a picked field or topic in report.rivalsBy.<key>.
async function rivalsOf(ref, data, field) {
	const stored = rivals.storedFor(data.report, field);
	if (stored) return stored;
	// Maps nearby rivals (#5190): engaged reports with a place ID seed hosts before web search.
	if (!field && data.report && data.report.mapsPlaceId && process.env.PLACES_KEY) {
		const rows = await placesNearby.nearbyRivals({
			placeId: data.report.mapsPlaceId,
			key: process.env.PLACES_KEY,
			ownHost: data.report.host,
			fetch,
		});
		const seed = placesNearby.rivalsSeed(rows);
		if (seed) {
			await ref.update({ 'report.rivals': seed, rivalsAt: seed.at });
			return seed;
		}
	}
	const found = await findRivals(data.report.host, field, data.report.observed && data.report.observed.lang);
	const value = { at: new Date().toISOString(), ownRank: found.ownRank, list: found.list };
	if (field) await ref.update({ ['report.rivalsBy.' + field.key]: Object.assign({ term: field.term }, value) });
	else await ref.update({ 'report.rivals': value, rivalsAt: value.at });
	return value;
}

async function seedNearbyRivalsOnReport(report, ref) {
	if (!report || report.rivals || !report.mapsPlaceId || !process.env.PLACES_KEY) return null;
	const rows = await placesNearby.nearbyRivals({
		placeId: report.mapsPlaceId,
		key: process.env.PLACES_KEY,
		ownHost: report.host,
		fetch,
	});
	const seed = placesNearby.rivalsSeed(rows);
	if (!seed) return null;
	report.rivals = seed;
	if (ref)
		await ref.update({ 'report.rivals': seed, rivalsAt: seed.at }).catch((error) => console.warn('Nearby rivals save failed:', error.message));
	return seed;
}

/* Rival sweep: after the country sweep, each tick takes one step for one country-sweep site: find its
   2-3 natural competitors (web search + Tranco), then review each competitor passively unless a recent
   public review exists, then store the comparison in url_review_rivals/<baseId> for /publishable.
   SWEEP_LIVE=1 turns it on, like the country sweep. */
async function rivalSweep() {
	if (process.env.SWEEP_LIVE !== '1') return 'off: SWEEP_LIVE is not 1';
	const db = getFirestore();
	const ref = db.collection('url_review_sweep').doc('rivals');
	const day = new Date().toISOString().slice(0, 10);
	let state = (await ref.get()).data() || {};
	const unlisted = await unlistedHosts();
	if (!state.job) {
		if (rivals.doneOn(state, day) >= ops.budget('rivalsPerDay', process.env)) return 'daily cap reached';
		const recent = await db.collection('url_reviews').orderBy('createdAt', 'desc').limit(120).get();
		const base = rivals.pickBase(
			recent.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			state,
			unlisted
		);
		if (!base) return 'no country-sweep site waiting';
		let found = { list: [] };
		try {
			const value = await rivalsOf(db.collection('url_reviews').doc(base.id), base);
			found = { list: value.list || [] };
		} catch (error) {
			console.error('Rival lookup failed for ' + base.report.host + ':', error);
		}
		state = rivals.started(state, base, found, day);
		await ref.set(state);
		return base.report.host + ': ' + (found.list.map((row) => row.host).join(', ') || 'no competitors found');
	}
	const job = state.job;
	const next = job.list.find((row) => !row.done);
	let note = '';
	if (next) {
		const fresh = unlisted.some((u) => next.host === u || next.host.endsWith('.' + u))
			? 'unlisted'
			: (await latestPublicReview(next.host, unlisted))
				? 'fresh'
				: '';
		next.outcome = fresh || 'done';
		if (!fresh) {
			const startedAt = Date.now();
			try {
				const value = rivals.intake(next.host, job.host, sweep.langOf(job.cc));
				const report = await urlReview.reviewTarget(value.url, {
					stopped: () => Date.now() - startedAt > 240000,
					mentions: false,
					passive: true,
					browse: browseForReview,
					pagespeed: process.env.PAGESPEED_KEY
						? (page) => urlReview.pageSpeed(page, process.env.PAGESPEED_KEY)
						: undefined,
					crux:
						process.env.CRUX_KEY || process.env.PAGESPEED_KEY
							? (page) => urlReview.cruxHistory(page, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
							: undefined,
					webrisk: process.env.WEBRISK_KEY ? (page) => urlReview.webRisk(page, process.env.WEBRISK_KEY) : undefined,
					places: findPlaces(),
				});
				const record = Object.assign(urlReview.intakeRecord(value, report, { country: job.cc.toUpperCase() }), {
					source: 'rivals',
					rivalOf: job.baseId,
				});
				await db.collection('url_reviews').doc(record.id).set(record);
				await countReviewed(record.report);
				await saveReviewThreats(record);
				try {
					await queueOwnerNotice(record, { search: false });
				} catch (error) {
					console.error('Owner notice queue failed for ' + next.host + ':', error);
				}
			} catch (error) {
				next.outcome = 'failed';
				console.error('Rival review failed for ' + next.host + ':', error);
			}
		}
		next.done = true;
		note = next.host + ' ' + next.outcome;
	}
	if (job.list.every((row) => row.done)) {
		const baseSnap = await db.collection('url_reviews').doc(job.baseId).get();
		const base = Object.assign({ id: job.baseId }, baseSnap.data() || {});
		const records = await Promise.all(job.list.map((row) => latestPublicReview(row.host, unlisted)));
		const summary =
			base.report && base.report.insights ? rivals.socialSummary(base, records, base.report.rivals) : null;
		const outcome = summary && summary.rivals.length ? 'done' : 'failed';
		if (outcome === 'done')
			await db
				.collection('url_review_rivals')
				.doc(job.baseId)
				.set(Object.assign({ createdAt: new Date().toISOString() }, summary));
		state = Object.assign(
			rivals.tally(state, day, outcome, {
				host: job.host,
				at: new Date().toISOString(),
				outcome,
				rivals: job.list.map((row) => row.host + ' ' + row.outcome),
			}),
			{ job: null }
		);
		note =
			(note ? note + '; ' : '') +
			job.host +
			' compared with ' +
			((summary && summary.rivals.map((row) => row.host).join(', ')) || 'none');
	} else {
		state = Object.assign({}, state, { job });
	}
	await ref.set(state);
	return note;
}

exports.rivalSweep = require('firebase-functions/v2/scheduler').onSchedule(
	{
		schedule: ops.cron('rivalSweep'),
		timeZone: ops.TIME_ZONE,
		timeoutSeconds: 540,
		memory: '1GiB',
		maxInstances: 1,
		secrets: SECRETS.sweep,
	},
	() => track('rivalSweep', () => rivalSweep())
);

// Each morning: any job that failed or went quiet past its gap is mailed at once; on Mondays the mail
// goes out anyway, with last week's sweep, notices and re-runs against their budgets.
async function opsWatchdog() {
	const db = getFirestore();
	const now = Date.now();
	const metaRef = db.collection('ops_state').doc('watchdog');
	const meta = (await metaRef.get()).data() || {};
	const since = meta.since || new Date(now).toISOString();
	if (!meta.since) await metaRef.set({ since });
	const runs = {};
	(await db.collection('ops_runs').get()).forEach((doc) => {
		runs[doc.id] = doc.data();
	});
	const problems = ops.overdue(runs, now, since);
	const sweepState = (await db.collection('url_review_sweep').doc('state').get()).data() || {};
	const sweepCap = ops.budget('sweepPerDay', process.env);
	const lastNight = sweep.night(sweepState, new Date(now).toISOString().slice(0, 10), sweepCap);
	if (process.env.SWEEP_LIVE === '1' && lastNight.short)
		problems.push({
			job: 'sweepReviews',
			why: 'last night reviewed ' + (lastNight.done + lastNight.failed) + ' of ' + sweepCap,
		});
	const token = await githubApp.token();
	for (const row of ops.JOBS.filter((item) => item.host === 'github')) {
		if (!token) break;
		try {
			const data = await githubGet(
				'/repos/' + BUG_REPO + '/actions/workflows/' + row.job + '/runs?per_page=1&status=success',
				token
			);
			const last = (data.workflow_runs || [])[0];
			const quietSince = last ? Date.parse(last.updated_at) : Date.parse(since);
			if (now - quietSince > row.gap * 3600000)
				problems.push({ job: row.job, why: last ? 'last success ' + last.updated_at : 'no successful run' });
		} catch (error) {
			problems.push({ job: row.job, why: 'could not be checked: ' + error.message });
		}
	}
	const review = await systemReview
		.run({ fetch, token, now })
		.catch((error) => ({
			problems: [],
			rows: [{ label: 'System review', value: 'could not run: ' + String(error.message || error).slice(0, 160) }],
		}));
	const jobProblems = problems.length;
	problems.push(...review.problems.filter((p) => !problems.some((q) => q.job === p.job)));
	const monday = new Date(now).getUTCDay() === 1;
	if (!problems.length && !monday) return 'all ' + ops.JOBS.length + ' jobs on time';
	const weekAgo = new Date(now - 7 * 864e5).toISOString();
	const [notices, reruns, replies, waiting] = await Promise.all([
		db.collection('url_review_owner_notice_log').where('sentAt', '>=', weekAgo).count().get(),
		db.collection('url_review_reruns').where('at', '>=', weekAgo).count().get(),
		db.collection('url_review_owner_replies').where('at', '>=', weekAgo).count().get(),
		db.collection('url_review_owner_replies').where('status', '==', 'waiting').count().get(),
	]);
	const swept = sweep.totals(sweepState, weekAgo.slice(0, 10));
	const rows = problems
		.map((p) => ({ label: p.job, value: p.why }))
		.concat(
			[
				{
					label: 'Country sweep, last night',
					value:
						lastNight.done +
						' reviewed, ' +
						lastNight.failed +
						' failed, ' +
						lastNight.skipped +
						' skipped (cap ' +
						sweepCap +
						')',
				},
				{
					label: 'Country sweep, 7 days',
					value:
						swept.done +
						' reviewed, ' +
						swept.failed +
						' failed, ' +
						swept.skipped +
						' skipped (cap ' +
						sweepCap +
						'/day' +
						(process.env.SWEEP_LIVE === '1' ? '' : ', off') +
						')',
				},
				{
					label: 'Owner notices, 7 days',
					value:
						notices.data().count +
						' sent (cap ' +
						ops.budget('ownerNoticesPerDay', process.env) +
						'/day' +
						(process.env.OWNER_NOTICES_LIVE === '1' ? '' : ', off') +
						')',
				},
				{ label: 'Failure re-runs, 7 days', value: String(reruns.data().count) },
				{
					label: 'Owner replies, 7 days',
					value: replies.data().count + ' in, ' + waiting.data().count + ' waiting for a decision',
				},
			],
			review.rows
		);
	await pushOwner(
		jarvisMailPush.opsMessage(
			problems,
			ops.JOBS.filter((row) => row.host !== 'github').map((row) => row.job),
			jobProblems
		)
	);
	if (!problems.length || (await mailOn('ops')))
		await sendOwnerEmail({
			to: REVIEW_ALERT_TO,
			subject: problems.length
				? 'Ops: ' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ' need a look'
				: 'Ops: weekly digest, every job on time',
			intro: problems.length
				? [
						jobProblems
							? jobProblems +
								' scheduled job' +
								(jobProblems === 1 ? '' : 's') +
								' failed or went quiet for longer than the schedule allows.'
							: '',
						problems.length > jobProblems
							? 'The system review found ' +
								(problems.length - jobProblems) +
								' more, each with its fix: workflows failing on main, read from their logs, and security alerts.'
							: '',
					]
						.filter(Boolean)
						.join(' ')
				: 'Every scheduled job ran on time last week.',
			rows,
			respondUrl: 'https://console.cloud.google.com/logs/query?project=carlosm-interactive-cv',
			buttonLabel: 'Open the logs',
		});
	return problems.length + ' problems mailed';
}

exports.opsWatchdog = scheduled(withMailAndGithub, 'opsWatchdog', () => opsWatchdog());

// Hourly crash watch (#5275): alerts when a job's startedAt outlives endedAt (OOM/timeout), even if jarvisWatch is dead.
const opsCrashWatch = require('./ops-crash-watch');
async function opsCrashWatchRun() {
	const db = getFirestore();
	const runs = {};
	(await db.collection('ops_runs').get()).forEach((doc) => {
		runs[doc.id] = doc.data();
	});
	const jobs = ops.JOBS.filter((row) => row.host !== 'github').map((row) => row.job);
	const now = Date.now();
	const out = opsCrashWatch.run({ runs, now, jobs, crashAfterMs: ops.CRASH_AFTER });
	if (!out.crashed.length) return out.note;
	// #5284: fingerprint + per-job cooldown before push/mail
	const store = opsAlertDedupe.firestoreStore(db);
	const toAlert = [];
	for (const c of out.crashed) {
		const fp = c.fingerprint || opsAlertDedupe.crashFingerprint(c.job, c.runId, c.fencingToken);
		const gate = await opsAlertDedupe.gate(store, {
			fingerprint: fp,
			jobKey: opsAlertDedupe.jobCooldownKey('crash', c.job),
			kind: 'crash',
			job: c.job,
			runId: c.runId,
			fencingToken: c.fencingToken,
			why: c.why,
			now,
		});
		if (gate.send) toAlert.push(c);
	}
	for (const c of out.crashed) {
		const ref = db.collection('ops_runs').doc(c.job);
		await db
			.runTransaction(async (tx) => {
				const snap = await tx.get(ref);
				const d = snap.exists ? snap.data() || {} : {};
				// Fenced: never overwrite a newer live lease with a stale crash mark.
				if (c.runId && d.runId && d.runId !== c.runId) return;
				if (c.fencingToken != null && d.fencingToken != null && Number(d.fencingToken) !== Number(c.fencingToken))
					return;
				if (d.status === 'running' || !d.status || legacyOpen(d)) {
					tx.set(
						ref,
						{
							status: 'crashed',
							crashDetectedAt: new Date(now).toISOString(),
							crashWhy: String(c.why || '').slice(0, 200),
						},
						{ merge: true }
					);
				}
			})
			.catch((error) => console.error('opsCrashWatch crash-mark ' + c.job + ':', error && error.message ? error.message : error));
	}
	function legacyOpen(d) {
		return d.startedAt && (!d.endedAt || d.startedAt > d.endedAt);
	}
	if (!toAlert.length) return out.note + ' (suppressed by cooldown)';
	const budget = await opsPushBudget.gate(db, { kind: 'alert', now });
	if (budget.send) {
		const phones = await jarvisPush.targets(db, 'alerts');
		await jarvisPush
			.send(
				getMessaging(),
				db,
				phones,
				jarvisPush.alertMessage(
					toAlert.map((c) => ({
						level: 'alert',
						product: 'systems',
						text: c.job + ' crashed: ' + c.why,
						key: 'crash:' + c.job,
					}))
				)
			)
			.catch((error) => console.error('opsCrashWatch push failed:', error));
	} else {
		console.warn('opsCrashWatch push deferred to opsWatchdog (alert cap)');
	}
	if (await mailOn('ops'))
		await sendOwnerEmail({
			to: REVIEW_ALERT_TO,
			subject:
				'Ops crash: ' +
				toAlert.length +
				' job' +
				(toAlert.length === 1 ? '' : 's') +
				' never finished',
			intro:
				'A scheduled job lost its ops_runs lease (usually OOM or timeout). jarvisWatch is included so a dead hourly watch cannot hide itself.',
			rows: toAlert.map((c) => ({ label: c.job, value: c.why })),
			respondUrl: 'https://console.cloud.google.com/logs/query?project=carlosm-interactive-cv',
			buttonLabel: 'Open the logs',
		});
	return out.note;
}
exports.opsCrashWatch = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.mailWithGithub }),
	'opsCrashWatch',
	() => opsCrashWatchRun()
);

const issueReportsScout = require('./issue-reports-scout');
const scoutLearn = require('./scout-learn');
async function issueReportsScoutRun() {
	const db = getFirestore();
	const out = await issueReportsScout.run({
		db,
		now: Date.now(),
		FieldValue,
		launchAgent: (args) => jarvisGithubFix.launchAgent(jarvisGithubCtx(Date.now()), args),
		learnDb: (scout, stats, now) => scoutLearn.learnDb(db, scout, stats, now),
	});
	return out.note;
}
exports.issueReportsScout = scheduled(
	functions.runWith({ timeoutSeconds: 180, memory: '512MB', secrets: SECRETS.mailWithGithub }),
	'issueReportsScout',
	() => issueReportsScoutRun()
);

const outreachQueueScout = require('./outreach-queue-scout');
async function outreachQueueScoutRun() {
	const db = getFirestore();
	const out = await outreachQueueScout.run({
		db,
		now: Date.now(),
		pushOwner: async ({ title, body }) => {
			const phones = await jarvisPush.targets(db, 'alerts');
			await jarvisPush.send(
				getMessaging(),
				db,
				phones,
				jarvisPush.alertMessage([
					{
						level: 'warn',
						product: 'systems',
						text: String(title || 'Outreach queue') + ': ' + String(body || '').slice(0, 160),
						key: 'outreach-queue',
					},
				])
			);
		},
	});
	console.log('Outreach queue scout: ' + (out && out.summary ? out.summary : JSON.stringify(out)));
	return out;
}
exports.outreachQueueScout = scheduled(
	functions.runWith({ timeoutSeconds: 180, memory: '512MB', secrets: SECRETS.mailWithGithub }),
	'outreachQueueScout',
	() => outreachQueueScoutRun()
);

const ownerReplies = require('./url-review-owner-replies');
const headsUpSend = require('./url-review-heads-up-send');
const OWNER_REPLIES_URL =
	process.env.OWNER_REPLIES_URL || 'https://us-central1-carlosm-interactive-cv.cloudfunctions.net/ownerReplies';

// Until the reply subdomain's MX points at SendGrid Inbound Parse, owners reply to the notice's face address.
function ownerReplyTo(token) {
	const domain = process.env.OWNER_REPLY_DOMAIN || '';
	return domain && token ? 'reply+' + token + '@' + domain : '';
}

// Plain text of an HTML-only reply, for reading: no tag survives, and no angle bracket is decoded back.
function htmlText(html) {
	let text = String(html || '').replace(/<(br|\/p|\/div|\/tr)[^>]*(>|$)/gi, (tag, name, close) => (close ? '\n' : tag));
	let before;
	do {
		before = text;
		text = text.replace(/<[^<>]*>/g, '');
	} while (text !== before);
	return text
		.replace(/[<>]/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&(lt|gt);/g, '')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&');
}

async function applyReplyAction(action, row) {
	const db = getFirestore();
	const at = new Date().toISOString();
	const domain = row.noticeDomain || row.domain;
	if (action === 'stop-address' && row.noticeEmail) {
		await db.collection('url_review_owner_stops').doc(row.noticeEmail).set({ at, via: 'reply-bounce', domain });
	}
	if (action === 'stop-domain' && domain) {
		await Promise.all(
			[row.from, '@' + domain].filter(Boolean).map((key) =>
				db
					.collection('url_review_owner_stops')
					.doc(key)
					.set({ at, via: 'reply-' + row.kind, domain })
			)
		);
	}
	if (action === 'false-positive' && row.threatId) {
		await db.collection('url_review_threats').doc(row.threatId).set(headsUpSend.FALSE_POSITIVE_PATCH, { merge: true });
	}
	if (action === 'unlist' && row.host) {
		await db
			.collection('url_review_unlisted')
			.doc(reviewPublish.bare(row.host))
			.set({ at, via: 'owner-reply', domain });
		await db.collection('url_review_owner_notices').doc(domain).set({ unlistedAt: at }, { merge: true });
	}
}

// Points the domain's notice at the address the owner gave, and sends it now. Returns "" or why not.
async function resendNotice(row, email) {
	if (!urlReview.emailSyntax(email)) return 'That is not an email address.';
	if (!row.noticeDomain) return 'This reply matched no owner notice, so there is nothing to send.';
	const ref = getFirestore().collection('url_review_owner_notices').doc(row.noticeDomain);
	const snap = await ref.get();
	if (!snap.exists) return 'The notice for ' + row.noticeDomain + ' is gone.';
	const notice = snap.data();
	if (notice.status === 'sending') return 'That notice is being sent right now.';
	const candidates = [
		{ email, sources: ['owner-reply'], url: '', onDomain: urlReview.mailboxMatchesHost(email, notice.host) },
	].concat((notice.candidates || []).filter((item) => item.email !== email));
	await ref.update({
		status: 'pending',
		email,
		candidates,
		tries: 0,
		lastError: '',
		redirectedFrom: row.from,
		redirectedAt: new Date().toISOString(),
	});
	const sent = await sendQueuedNotice(ref, 'owner-reply');
	return sent.outcome === 'sent' ? '' : 'Saved, but not sent yet: ' + (sent.reason || sent.outcome);
}

async function noticeForReply(reply) {
	const db = getFirestore();
	const link = reply.token
		? (await db.collection('url_review_owner_links').doc(reply.token).get()).data() || null
		: null;
	const notices = db.collection('url_review_owner_notices');
	let snap = null;
	const byDomain = (link && link.domain) || (reply.domain ? ownerNotice.domainOf(reply.domain) : '');
	if (byDomain) snap = await notices.doc(byDomain).get();
	if ((!snap || !snap.exists) && reply.from) {
		const hit = await notices.where('email', '==', reply.from).limit(1).get();
		snap = hit.empty ? null : hit.docs[0];
	}
	// A bounce comes from the receiving server, so its notice is found by the address it names.
	if ((!snap || !snap.exists) && reply.kind === 'bounce' && (reply.mentioned || []).length) {
		const hit = await notices.where('email', 'in', reply.mentioned.slice(0, 10)).limit(1).get();
		snap = hit.empty ? null : hit.docs[0];
	}
	return { link, ref: snap && snap.exists ? snap.ref : null, notice: snap && snap.exists ? snap.data() : null };
}

/** Gemini draft for an interested / other owner reply (#3670). Empty fields when Gemini is off or fails. */
async function draftOwnerAnswer(reply, notice) {
	if (!ownerReplies.needsAnswer(reply && reply.kind)) return {};
	if (!Gemini.ready(process.env)) return {};
	try {
		const { data } = await Gemini.generate(
			fetch,
			process.env,
			{
				contents: [{ role: 'user', parts: [{ text: ownerReplies.answerPrompt(reply, notice) }] }],
				generationConfig: { temperature: 0.4, maxOutputTokens: 900, thinkingConfig: { thinkingLevel: 'low' } },
			},
			{ timeoutMs: 45000 }
		);
		const parsed = ownerReplies.parseAnswerDraft(Gemini.text(data));
		if (!parsed) return {};
		return { draft: parsed.draft, draftLang: parsed.lang, draftEnglish: parsed.english, draftSummary: parsed.summary };
	} catch (error) {
		console.error('Owner reply draft failed:', error.message || error);
		return {};
	}
}

async function sendOwnerAnswer(row, text) {
	const from = prepareMail();
	if (!from) return 'SendGrid is not configured.';
	const body = String(text || '')
		.trim()
		.slice(0, 8000);
	if (body.length < 5) return 'Write the answer first.';
	if (!row.from || ownerReplies.OPERATORS.includes(String(row.from).toLowerCase()))
		return 'That reply has no owner address to answer.';
	const subject = /^re:/i.test(String(row.subject || ''))
		? String(row.subject)
		: 'Re: ' + String(row.subject || row.host || 'your note');
	const mid = String(row.messageId || '').trim();
	const headers = mid
		? {
				'In-Reply-To': mid.startsWith('<') ? mid : '<' + mid + '>',
				References: mid.startsWith('<') ? mid : '<' + mid + '>',
			}
		: undefined;
	await mailRetry.send(
		sgMail,
		getFirestore(),
		Object.assign(
			{
				to: row.from,
				from,
				replyTo: REVIEW_ALERT_TO,
				subject: clip(subject, 140),
				text: body,
				html: body
					.split(/\n/)
					.map((l) => '<div>' + (l.trim() ? ownerLayout.escapeHtml(l) : '<br>') + '</div>')
					.join(''),
			},
			headers ? { headers } : {}
		)
	);
	return '';
}

// The Decide page's buttons and Jarvis's notification buttons: answer, resend, stop, unlist, done, or draft again (#3670).
async function decideOwnerReply(ref, row, action, rawEmail, rawText) {
	if (row.status !== 'waiting') return { conflict: true, row };
	if (action === 'draft') {
		const drafted = await draftOwnerAnswer(row, { host: row.host, email: row.noticeEmail });
		if (!drafted.draft) return { problem: 'Gemini did not return a draft; try again or write one.', saved: false, row };
		await ref.update(drafted);
		return { problem: 'Draft ready.', saved: true, row: Object.assign({}, row, drafted) };
	}
	if (['answer', 'resend', 'stop', 'unlist', 'done'].indexOf(action) === -1) return { conflict: true, row };
	const email = String(rawEmail || '')
		.trim()
		.toLowerCase()
		.slice(0, 200);
	const text = String(rawText || '')
		.trim()
		.slice(0, 8000);
	let problem = '';
	if (action === 'answer') problem = await sendOwnerAnswer(row, text || row.draft || '');
	else if (action === 'resend')
		problem = ownerReplies.resendChoices(row).includes(email)
			? await resendNotice(row, email)
			: 'Pick one of the addresses in the reply.';
	else if (action !== 'done') await applyReplyAction(action === 'stop' ? 'stop-domain' : 'unlist', row);
	const decided = {
		status: 'decided',
		decision: action,
		decidedAt: new Date().toISOString(),
		decidedEmail: action === 'resend' ? email : '',
		answeredText: action === 'answer' ? (text || row.draft || '').slice(0, 8000) : '',
	};
	const saved = !problem || problem.startsWith('Saved');
	if (saved) await ref.update(decided);
	return { problem, saved, row: Object.assign({}, row, saved ? decided : {}) };
}

// Files one reply and returns { id, outcome }: "taken", "seen" (this mail is already filed), "operator" or
// "unmatched". matchedOnly is for mail to qa@, where only mail that matches a notice is an owner's reply.
async function takeOwnerReply(mail, auth, matchedOnly) {
	const reply = ownerReplies.read(mail);
	if (matchedOnly && ownerReplies.OPERATORS.includes(reply.from)) return { id: '', outcome: 'operator' };
	const { link, ref, notice } = await noticeForReply(reply);
	if (matchedOnly && !ref && !link) return { id: '', outcome: 'unmatched' };
	// A reply to a security heads-up (#3997) that is only STOP or FALSE POSITIVE is read by that word, not by the owner-notice rules.
	const headsUpKind =
		link && link.kind === 'heads-up' && !ownerReplies.OPERATORS.includes(reply.from)
			? headsUpSend.replyKind(reply.words)
			: '';
	if (headsUpKind) reply.kind = headsUpKind;
	const decision = ownerReplies.plan(reply, notice);
	const id = ownerReplies.replyId(mail.messageId) || crypto.randomBytes(16).toString('hex');
	const host = (notice && notice.host) || (link && link.host) || '';
	const drafted =
		decision.status === 'waiting' ? await draftOwnerAnswer(Object.assign({}, reply, { host }), notice || { host }) : {};
	const row = Object.assign(
		{},
		reply,
		{
			at: new Date().toISOString(),
			noticeDomain: ref ? ref.id : (link && link.domain) || '',
			threatId: (link && link.kind === 'heads-up' && link.threatId) || '',
			host,
			noticeEmail: (link && link.email) || (notice && notice.email) || '',
			messageId: String(mail.messageId || '')
				.trim()
				.slice(0, 200),
			spf: clip(auth.spf, 40),
			dkim: clip(auth.dkim, 200),
			status: decision.status,
			propose: decision.propose,
			applied: decision.apply,
			expireAt: keepUntil(),
		},
		drafted
	);
	try {
		await getFirestore().collection('url_review_owner_replies').doc(id).create(row);
	} catch (error) {
		if (error && (error.code === 6 || /already exists/i.test(error.message || ''))) return { id, outcome: 'seen' };
		throw error;
	}
	for (const action of decision.apply) await applyReplyAction(action, row);
	if (ref) await ref.set({ lastReplyAt: row.at, lastReplyKind: row.kind }, { merge: true });
	if (row.kind !== 'auto' && row.kind !== 'bounce') {
		await pushOwner(
			jarvisMailPush.ownerReplyMessage(
				id,
				row,
				ownerReplies.summary(row, decision),
				OWNER_REPLIES_URL + '/decide?t=' + id
			)
		);
		if (await mailOn('ownerReplies'))
			await sendOwnerEmail({
				to: REVIEW_ALERT_TO,
				replyTo: row.from,
				subject: 'Owner reply: ' + ownerReplies.summary(row, decision),
				intro: ownerReplies.summary(row, decision),
				rows: [
					{ label: 'From', value: row.from },
					{ label: 'Site', value: row.host || 'no notice matched' },
					{ label: 'Subject', value: row.subject },
					{ label: 'Mail checks', value: 'SPF ' + (row.spf || 'none') + ', DKIM ' + (row.dkim || 'none') },
					{ label: 'Forwarded by', value: row.forwardedBy },
				],
				body: (row.draft ? 'Gemini draft:\n' + row.draft + '\n\n---\nTheir words:\n' : '') + row.words,
				respondUrl: OWNER_REPLIES_URL + '/decide?t=' + id,
				buttonLabel: row.status === 'waiting' ? 'Decide' : 'See what was done',
			});
	}
	return { id, outcome: 'taken' };
}

function replyPage(id, row, message) {
	const esc = ownerLayout.escapeHtml;
	const action = OWNER_REPLIES_URL + '/decide?t=' + id;
	const button = (value, label, extra) =>
		'<form method="post" action="' +
		esc(action) +
		'" style="margin:10px 0"><input type="hidden" name="do" value="' +
		value +
		'">' +
		(extra || '') +
		'<button style="padding:10px 16px;border-radius:8px;border:0;background:#0e7490;color:#fff;font-size:14px">' +
		esc(label) +
		'</button></form>';
	const choices = ownerReplies.resendChoices(row);
	const proposed =
		String(row.propose || '').startsWith('resend:') && choices.includes(row.propose.slice(7))
			? row.propose.slice(7)
			: choices[0];
	const radios = choices
		.map(
			(email) =>
				'<label style="display:block;margin:6px 0"><input type="radio" name="email" value="' +
				esc(email) +
				'" required' +
				(email === proposed ? ' checked' : '') +
				'> ' +
				esc(email) +
				'</label>'
		)
		.join('');
	const open = row.status === 'waiting';
	const answer = ownerReplies.needsAnswer(row.kind);
	const answerForm = answer
		? '<form method="post" action="' +
			esc(action) +
			'" style="margin:16px 0">' +
			'<input type="hidden" name="do" value="answer">' +
			(row.draftSummary ? '<p style="color:#52606d">' + esc(row.draftSummary) + '</p>' : '') +
			(row.draftEnglish
				? '<p style="color:#52606d;font-size:13px"><b>In English:</b> ' + esc(row.draftEnglish) + '</p>'
				: '') +
			'<label style="display:block;margin:8px 0 4px;font-size:13px">Answer to ' +
			esc(row.from) +
			'</label>' +
			'<textarea name="text" rows="8" required style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font:14px/1.4 Arial,sans-serif">' +
			esc(row.draft || '') +
			'</textarea>' +
			'<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
			'<button style="padding:10px 16px;border-radius:8px;border:0;background:#0e7490;color:#fff;font-size:14px">Send answer</button>' +
			'</div></form>' +
			button('draft', row.draft ? 'Draft again with Gemini' : 'Draft with Gemini')
		: '';
	return (
		'<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Owner reply</title></head>' +
		'<body style="font-family:Arial,sans-serif;max-width:640px;margin:24px auto;padding:0 16px;color:#1c2833">' +
		'<h1 style="font-size:20px">' +
		esc(ownerReplies.KIND_LABELS[row.kind] || row.kind) +
		'</h1>' +
		(message ? '<p style="padding:12px;background:#fef3c7;border-radius:8px">' + esc(message) + '</p>' : '') +
		'<p><b>' +
		esc(row.from) +
		'</b> about ' +
		esc(row.host || 'no matched notice') +
		' · ' +
		esc(row.at) +
		'</p>' +
		'<pre style="white-space:pre-wrap;background:#f4f7f8;padding:12px;border-radius:8px">' +
		esc(row.words) +
		'</pre>' +
		(open
			? answerForm +
				(choices.length ? button('resend', 'Send the notice to the chosen address', radios) : '') +
				button('stop', 'Stop notices to ' + (row.noticeDomain || row.domain)) +
				(row.host ? button('unlist', 'Take ' + row.host + ' off Live Reports') : '') +
				button('done', 'Handled, nothing to do')
			: '<p>Status: ' +
				esc(row.status) +
				(row.decision ? ' (' + esc(row.decision) + ')' : '') +
				(row.applied && row.applied.length ? ' · applied: ' + esc(row.applied.join(', ')) : '') +
				'</p>' +
				(row.answeredText
					? '<pre style="white-space:pre-wrap;background:#ecfdf5;padding:12px;border-radius:8px">' +
						esc(row.answeredText) +
						'</pre>'
					: '')) +
		'</body></html>'
	);
}

exports.ownerReplies = functions
	.runWith({ timeoutSeconds: 60, memory: '256MB', secrets: SECRETS.ownerReplies })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		try {
			if (req.path.startsWith('/inbound')) {
				const key = process.env.OWNER_REPLY_KEY || '';
				const given = String(req.query.key || '');
				if (!key || given.length !== key.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key))) {
					res.status(403).send('Forbidden');
					return;
				}
				if (req.method !== 'POST' || !req.rawBody || req.rawBody.length > 8e6) {
					res.status(400).send('Expected an Inbound Parse POST');
					return;
				}
				const form = await new Response(req.rawBody, {
					headers: { 'content-type': req.get('content-type') || '' },
				}).formData();
				const field = (name) => String(form.get(name) || '');
				const out = await takeOwnerReply(
					{
						from: field('from'),
						to: field('to') + ' ' + field('envelope'),
						subject: field('subject'),
						text: field('text') || htmlText(field('html')),
						headers: field('headers'),
						messageId: ownerReplies.messageIdOf(field('headers')),
					},
					{ spf: field('SPF'), dkim: field('dkim') }
				);
				res.status(200).send((out.outcome === 'seen' ? 'seen ' : 'ok ') + out.id);
				return;
			}
			if (req.path.startsWith('/decide')) {
				res.set('Content-Type', 'text/html; charset=utf-8');
				const id = String(req.query.t || '')
					.replace(/[^a-f0-9]/g, '')
					.slice(0, 32);
				const ref = id.length === 32 ? getFirestore().collection('url_review_owner_replies').doc(id) : null;
				const snap = ref ? await ref.get() : null;
				if (!snap || !snap.exists) {
					res.status(404).send('<p>This reply is gone or the link is wrong.</p>');
					return;
				}
				const row = snap.data();
				if (req.method !== 'POST') {
					res.status(200).send(replyPage(id, row, ''));
					return;
				}
				const out = await decideOwnerReply(
					ref,
					row,
					String((req.body && req.body.do) || ''),
					(req.body && req.body.email) || '',
					(req.body && req.body.text) || ''
				);
				if (out.conflict) {
					res.status(409).send(replyPage(id, row, 'This reply was already decided.'));
					return;
				}
				res.status(200).send(replyPage(id, out.row, out.problem || (out.saved ? 'Done.' : '')));
				return;
			}
			res.status(404).send('Not found');
		} catch (error) {
			console.error('ownerReplies failed:', error);
			res.status(500).send('Something failed; Inbound Parse will try again.');
		}
	});

// Weekday mornings: replies still waiting for a decision after a day, in one mail.
async function remindOwnerReplies() {
	const snap = await getFirestore()
		.collection('url_review_owner_replies')
		.where('status', '==', 'waiting')
		.limit(50)
		.get();
	const old = snap.docs.filter((doc) => Date.now() - Date.parse(doc.get('at') || '') > 20 * 3600000);
	if (!old.length) return 'nothing waiting';
	await sendOwnerEmail({
		to: REVIEW_ALERT_TO,
		subject: 'Owner replies: ' + old.length + ' waiting for a decision',
		intro: old.length + ' owner repl' + (old.length === 1 ? 'y is' : 'ies are') + ' still waiting for a decision.',
		rows: old.map((doc) => ({
			label: doc.get('domain') || doc.get('from'),
			value:
				(ownerReplies.KIND_LABELS[doc.get('kind')] || doc.get('kind')) +
				' · ' +
				OWNER_REPLIES_URL +
				'/decide?t=' +
				doc.id,
		})),
		respondUrl: OWNER_REPLIES_URL + '/decide?t=' + old[0].id,
		buttonLabel: 'Decide the oldest',
	});
	return old.length + ' waiting';
}

exports.remindOwnerReplies = scheduled(withMail, 'remindOwnerReplies', async () =>
	(await mailOn('ownerRemind')) ? remindOwnerReplies() : 'in the evening digest (mail off in Jarvis settings)'
);

// Refunds, disputes and unmatched payments stay instant email; the other review events wait for the evening digest (#1672).
const INSTANT_REVIEW_MAIL = new Set(['payment-refunded', 'payment-disputed', 'payment-unmatched']);

async function rememberReview(kind, source) {
	const note = reviewDesk.alertFrom(kind, source || {});
	try {
		await getFirestore().collection('url_review_alerts').add({
			at: note.at,
			kind: note.kind,
			title: note.title,
			detail: note.detail,
			runId: note.runId,
			url: note.url,
			name: note.name,
			email: note.email,
			status: note.status,
			priceUsd: note.priceUsd,
			paid: note.paid,
			expireAt: keepUntil(),
		});
	} catch (error) {
		console.error('Review alert record failed:', error);
	}
	try {
		if (INSTANT_REVIEW_MAIL.has(kind) || (await mailOn('reviewEvents')))
			await sendOwnerEmail({
				to: REVIEW_ALERT_TO,
				subject: note.subject,
				intro: note.title,
				rows: note.rows,
				body: note.detail,
			});
	} catch (error) {
		console.error('Review alert mail failed:', error);
	}
	await pushOwner(
		jarvisNotify.paymentMessage(kind, source || {}, note) ||
			jarvisNotify.reviewMessage(kind, source || {}) ||
			jarvisMailPush.runMessage(source || {}, note)
	);
}
const reviewOrigins = require('./url-review-origins');
const REVIEW_ORIGINS = reviewOrigins.set();

function reviewOrigin(req) {
	return reviewOrigins.pick(req);
}

function freeRunKey(email) {
	const key = String(email || '')
		.trim()
		.toLowerCase();
	if (!key || key.length > 160 || key.indexOf('@') === -1 || key.indexOf('/') !== -1) return '';
	return key;
}

async function hasFreeRuns(email) {
	const key = freeRunKey(email);
	if (!key) return false;
	// Operator account: every report opens in full (paid disclosure) without a per-report unlock.
	if (key === OWNER_EMAIL) return true;
	const listed = String(process.env.FREE_RUN_EMAILS || '')
		.split(',')
		.map(freeRunKey)
		.filter(Boolean);
	if (listed.indexOf(key) !== -1) return true;
	try {
		const snap = await getFirestore().collection('url_review_free_runs').doc(key).get();
		return snap.exists;
	} catch (error) {
		console.error('Free-run lookup failed:', error);
		return false;
	}
}

async function reviewRowsFor(deviceId, ip) {
	const col = getFirestore().collection('url_reviews');
	const none = Promise.resolve({ docs: [] });
	// Credits and their use are read on their own, so a device with many runs cannot push a paid credit out of the 20 rows.
	const [byDevice, byIp, credits, spent] = await Promise.all([
		deviceId ? col.where('deviceId', '==', deviceId).limit(20).get() : none,
		ip ? col.where('ip', '==', ip).limit(20).get() : none,
		deviceId ? col.where('deviceId', '==', deviceId).where('status', '==', 'run-credit').limit(100).get() : none,
		deviceId ? col.where('deviceId', '==', deviceId).where('status', '==', 'run-credit-used').limit(200).get() : none,
	]);
	const map = new Map();
	byDevice.docs
		.concat(byIp.docs, credits.docs, spent.docs)
		.forEach((doc) => map.set(doc.id, Object.assign({ id: doc.id }, doc.data())));
	return Array.from(map.values()).map((row) =>
		Object.assign({}, row, {
			createdAt: row.createdAt && row.createdAt.toDate ? row.createdAt.toDate().toISOString() : row.createdAt,
		})
	);
}

// The signed-in account a checkout body carries, with what a domain offer asks of it, or null when signed out.
async function offerHolder(input) {
	const signedIn = await reviewAuth
		.checkSession(reviewAuth.firestoreStore(getFirestore()), Object.assign({}, input || {}, { touch: false }))
		.catch(() => null);
	return signedIn && signedIn.ok ? { email: signedIn.email } : null;
}

// A domain offer (#2615) opens only for an address on its host's domain or one that proved the host, on its first payment.
async function domainLock(coupon, email) {
	const address = ownerProofs.emailOf(email);
	const [rows, paid] = address
		? await Promise.all([
				ownerProofRows(address),
				getFirestore()
					.collection('url_reviews')
					.where('email', '==', address)
					.where('paid', '==', true)
					.limit(1)
					.get()
					.then((s) => !s.empty)
					.catch(() => true),
			])
		: [[], false];
	return domainOffer.lockOpen(
		coupon,
		{ email: address, proofs: rows, paidBefore: paid },
		Date.now(),
		urlReview.mailboxMatchesHost
	);
}

// A code with perEmail is counted against the redemptions of the payer's address; without an address it stays closed.
async function couponFor(code, purpose, reportId, email) {
	const key = reviewOffers.cleanCode(code);
	if (!key) return null;
	try {
		const snap = await getFirestore().collection('url_review_coupons').doc(key).get();
		let coupon = snap.exists ? Object.assign({ code: key }, snap.data()) : null;
		if (coupon && coupon.host) {
			if (!(await domainLock(coupon, email)).ok) return null;
			coupon = Object.assign(coupon, { validUntil: new Date(domainOffer.endsAt(coupon)).toISOString() });
		}
		const address = String(email || '')
			.trim()
			.toLowerCase();
		let used = null;
		if (coupon && Number(coupon.perEmail) > 0 && address) {
			const prior = await getFirestore()
				.collection('url_review_redemptions')
				.where('code', '==', key)
				.where('email', '==', address)
				.limit(Number(coupon.perEmail))
				.get();
			used = prior.size;
		}
		return reviewOffers.couponOpen(coupon, purpose, reportId, null, used) ? coupon : null;
	} catch (error) {
		console.error('Coupon lookup failed:', error);
		return null;
	}
}

async function runsForEmail(email) {
	if (!email) return [];
	const snap = await getFirestore()
		.collection('url_reviews')
		.where('email', '==', email)
		.select('status', 'createdAt')
		.limit(60)
		.get();
	return snap.docs.map((doc) => doc.data());
}

// A domain offer as the splash and the pay page show it ({ offer }), or {} when the code is not one. seen starts its window.
async function offerNote(code, seen) {
	const key = reviewOffers.cleanCode(code);
	if (!key) return {};
	const ref = getFirestore().collection('url_review_coupons').doc(key);
	const snap = await ref.get().catch(() => null);
	const coupon = snap && snap.exists ? snap.data() : null;
	const start = seen ? domainOffer.opening(coupon, Date.now()) : null;
	if (start && domainOffer.publicView(key, coupon, Date.now())) {
		await ref.set(start, { merge: true }).catch((error) => console.error('Offer window start failed:', error));
		Object.assign(coupon, start);
	}
	const view = domainOffer.publicView(key, coupon, Date.now());
	return view ? { offer: view } : {};
}

// A first run's wider read and a comparison keep their list price: no return step and no code.
async function returnPrice(priced, opts) {
	const cents = Math.round(Number(priced.usd) * 100);
	if (priced.billing === 'scope' || priced.billing === 'compare')
		return reviewOffers.discountFor(cents, priced.count, {});
	const holder = !opts.email && opts.input && opts.coupon ? await offerHolder(opts.input) : null;
	const coupon = await couponFor(opts.coupon, opts.purpose, opts.reportId, opts.email || (holder && holder.email));
	const rows =
		opts.rows ||
		(opts.purpose === 'report' ? await runsForEmail(opts.email) : await reviewRowsFor(opts.deviceId, opts.ip));
	return reviewOffers.discountFor(cents, priced.count, {
		returns: reviewOffers.returnsBefore(rows, opts.before),
		coupon,
	});
}

// A pass takes no return step; a code whose purposes allow passes takes its percent off, down to half the price.
async function passDeal(cents, code, email) {
	const coupon = code ? await couponFor(code, 'pass', '', email) : null;
	return reviewOffers.discountFor(cents, 1, { coupon });
}

// purpose=pass&plan= prices a pass, with the code a pass takes when the buyer's address opens it (`email`);
// pass=<plan> with a run's choices prices only what the run asks beyond that plan, with no return step and no code.
// null for every other quote.
async function quotePass(query, email) {
	const q = query || {};
	if (q.purpose === 'pass') {
		const chosen = reviewOffers.knownPlan(String(q.plan || ''));
		if (!chosen) {
			const error = new Error('Choose the Freelancer, Team, or Pro pass.');
			error.status = 400;
			throw error;
		}
		const deal = await passDeal(Math.round(chosen.usd * 100), q.coupon, email);
		const quote = await urlReview.copQuote(deal.usd);
		return Object.assign(
			{
				usd: deal.usd,
				cop: quote.pesos,
				rate: quote.rate,
				count: 1,
				frameworks: [],
				tools: [],
				plan: chosen.id,
				pass: reviewOffers.passPlans().find((row) => row.id === chosen.id),
			},
			dealFields(deal)
		);
	}
	if (!q.pass) return null;
	const chosen = reviewOffers.knownPlan(String(q.pass));
	if (!chosen) {
		const error = new Error('That pass is not a QA-lab pass.');
		error.status = 400;
		throw error;
	}
	const priced = urlReview.priceForPassExtras(chosen, {
		frameworks: String(q.frameworks || ''),
		tools: String(q.tools || ''),
		pages: q.pages,
		depth: q.depth,
	});
	const quote = priced.cents ? await urlReview.copQuote(priced.usd) : { pesos: 0, rate: 0 };
	return {
		usd: priced.usd,
		cop: quote.pesos,
		rate: quote.rate,
		count: priced.count,
		frameworks: priced.frameworks,
		tools: priced.tools,
		discount: priced.discount,
		extra: priced.extra,
		pages: priced.pages,
		depth: priced.depth,
		billing: 'pass',
		plan: chosen.id,
		frameworkUsd: priced.frameworkUsd,
		scopeUsd: priced.scopeUsd,
		pageUsd: priced.pageUsd,
		depthUsd: priced.depthUsd,
	};
}

function dealFields(deal) {
	return deal && deal.percent
		? { listUsd: deal.listUsd, percent: deal.percent, discountSource: deal.source, coupon: deal.code }
		: {};
}

async function mintReturnCoupon(note) {
	const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
	const code = 'BACK-' + Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
	await getFirestore().collection('url_review_coupons').doc(code).set(reviewOffers.returnCoupon(note));
	return code;
}

// The inconclusive promise of a failed run, with its apology code; a retry of the same address keeps the first failure's code.
async function promiseFor(record) {
	if (!reviewPromise.promised(record)) return null;
	const db = getFirestore();
	try {
		const prior = await db
			.collection('url_review_failures')
			.where('email', '==', record.email)
			.where('promise.state', '==', 'open')
			.limit(20)
			.get();
		const open = reviewPromise.openPromiseFor(
			prior.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			record.url
		);
		if (open)
			return reviewPromise.promiseOf(record, { code: open.coupon, percent: open.percent, validUntil: open.validUntil });
		const code = reviewPromise.couponCode(crypto.randomInt);
		const coupon = reviewPromise.apologyCoupon(record);
		await db.collection('url_review_coupons').doc(code).create(coupon);
		return reviewPromise.promiseOf(record, Object.assign({ code }, coupon));
	} catch (error) {
		console.error('Inconclusive promise failed:', error);
		return null;
	}
}

async function redeemCoupon(code, record) {
	const key = reviewOffers.cleanCode(code);
	if (!key) return;
	const db = getFirestore();
	try {
		await db.runTransaction(async (tx) => {
			const ref = db.collection('url_review_coupons').doc(key);
			const redemption =
				record && record.reference
					? db.collection('url_review_redemptions').doc('ref-' + record.reference)
					: db.collection('url_review_redemptions').doc();
			const [snap, done] = await Promise.all([tx.get(ref), tx.get(redemption)]);
			if (!snap.exists || done.exists) return;
			tx.update(ref, { uses: Number((snap.data() || {}).uses || 0) + 1, lastUsedAt: new Date().toISOString() });
			tx.set(
				redemption,
				Object.assign({ code: key, at: new Date().toISOString(), expireAt: urlReview.paymentExpireAt() }, record)
			);
		});
	} catch (error) {
		console.error('Coupon redemption failed:', error);
	}
}

const UNMATCHED = 'This payment does not match an open checkout.';

// The confirm page and the PayPal webhook can arrive together. Only the one that claims the checkout fulfils it;
// a claim older than two minutes was left by a call that failed part way, so the next one finishes it.
async function claimCheckout(result, testRun) {
	const db = getFirestore();
	const ref = db.collection('url_reviews').doc(result.reference);
	return db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		const open = snap.exists ? snap.data() || {} : null;
		const sameLink = !result.linkId || (open && open.externalId === result.linkId);
		if (
			!open ||
			open.provider !== result.provider ||
			open.amount !== result.amount ||
			!sameLink ||
			(open.test === true) !== testRun
		)
			return { state: 'unmatched', open };
		if (open.status === 'paid') return { state: 'done', open };
		const claimedAt = Date.parse(open.claimedAt || '') || 0;
		if (open.status === 'claimed' && Date.now() - claimedAt < 120000) return { state: 'busy', open };
		if (open.status !== 'checkout-open' && open.status !== 'claimed') return { state: 'unmatched', open };
		tx.update(ref, { status: 'claimed', claimedAt: new Date().toISOString(), paidOrderId: result.sessionId });
		return { state: 'claimed', open };
	});
}

async function noteUnmatchedPayment(result, testRun, reason) {
	const order = String(result.sessionId || '')
		.replace(/[^A-Z0-9]/g, '')
		.slice(0, 22);
	const row = {
		status: 'payment-unmatched',
		provider: result.provider,
		sessionId: order,
		captureId: result.captureId || '',
		reference: result.reference || '',
		amount: result.capturedAmount || result.amount || 0,
		currency: result.capturedCurrency || result.currency || '',
		reason,
		test: testRun,
		createdAt: new Date().toISOString(),
		expireAt: urlReview.paymentExpireAt(),
	};
	try {
		const ref = getFirestore()
			.collection('url_reviews')
			.doc('unmatched-' + order);
		if ((await ref.get()).exists) return;
		await ref.set(row);
	} catch (error) {
		console.error('Unmatched payment record failed:', error);
	}
	await rememberReview('payment-unmatched', Object.assign({ priceUsd: row.amount }, row));
}

// The address's passes and its unspent extras credits: all a run on a pass and the standing read.
async function passRowsFor(email) {
	if (!email) return [];
	const col = getFirestore().collection('url_reviews');
	const [passes, credits] = await Promise.all([
		col.where('email', '==', email).where('status', '==', 'monthly-pass').limit(40).get(),
		col.where('email', '==', email).where('passExtra', '==', true).where('usedAt', '==', '').limit(40).get(),
	]);
	return passes.docs.concat(credits.docs).map((doc) => Object.assign({ id: doc.id }, doc.data()));
}

async function giveBackPassRun(passId, creditId) {
	try {
		await reviewPass.giveBackPassRun(getFirestore(), passId, creditId);
	} catch (error) {
		console.error('Pass run give-back failed:', error);
	}
}

// A run on an open pass with a run left: no charge within the plan, and the options over it once they are paid.
// null when the run is not a pass run, or when a parallel run took the pass's last run first.
async function passDecision(email, value) {
	const rows = await passRowsFor(email);
	const run = reviewOffers.passRun(rows, email, value, Date.now());
	if (!run) return null;
	const extras = run.extras || { usd: 0 };
	const left = reviewOffers.passLeft(run.row);
	if (run.due) {
		return {
			ok: false,
			code: 'payment',
			pass: run.plan.id,
			message:
				'This run uses one of your ' +
				run.plan.name +
				' pass runs. The options over the plan ask for payment before it starts.',
			priceUsd: extras.usd,
			count: extras.count,
			frameworks: extras.frameworks,
			tools: extras.tools,
			pages: extras.pages,
			depth: extras.depth,
			billing: 'pass',
			frameworkUsd: extras.frameworkUsd,
			scopeUsd: extras.scopeUsd,
			pageUsd: extras.pageUsd,
			depthUsd: extras.depthUsd,
			runsLeft: left,
		};
	}
	if (!(await reviewPass.takePassRun(getFirestore(), run.row.id, run.credit && run.credit.id))) return null;
	return {
		ok: true,
		consumeId: run.credit ? run.credit.id : '',
		pass: { id: run.row.id, plan: run.plan.id, name: run.plan.name, left: left - 1, extrasUsd: extras.usd },
	};
}

async function sendPassRenewals() {
	const db = getFirestore();
	const now = Date.now();
	const snap = await db.collection('url_reviews').where('status', '==', 'monthly-pass').limit(500).get();
	const due = reviewOffers.renewalsDue(
		snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
		now
	);
	for (const row of due) {
		const ref = db.collection('url_reviews').doc(row.id);
		try {
			const claimed = await db.runTransaction(async (tx) => {
				const fresh = await tx.get(ref);
				if (!fresh.exists || fresh.get('renewalSentAt')) return false;
				tx.update(ref, { renewalSentAt: new Date(now).toISOString() });
				return true;
			});
			if (!claimed) continue;
			const sent = await sendAskerMail(row.email, reviewOffers.renewalMail(row), '', 'url-review-pass-renewal');
			if (!sent) await ref.update({ renewalSentAt: FieldValue.delete() });
		} catch (error) {
			console.error('Pass renewal note failed:', error);
		}
	}
}

async function fulfillPayment(result, ctx) {
	const { choice, testRun, deviceId, via } = ctx;
	if (!result.paid) {
		if (result.captured) {
			await noteUnmatchedPayment(
				result,
				testRun,
				'PayPal captured ' + result.capturedAmount + ' ' + result.capturedCurrency + ', which is not a QA-lab price.'
			);
			return { code: 402, body: { paid: false, error: UNMATCHED } };
		}
		return {
			code: 402,
			body: {
				paid: false,
				pending: !!result.pending,
				error: result.pending
					? 'The payment is still pending. Nothing was unlocked.'
					: 'The payment is not confirmed. No charge was recorded here.',
			},
		};
	}
	if (!result.reference) {
		await noteUnmatchedPayment(result, testRun, 'The PayPal order carries no checkout reference.');
		return { code: 402, body: { paid: false, error: UNMATCHED } };
	}
	const claim = await claimCheckout(result, testRun);
	if (claim.state === 'unmatched') {
		await noteUnmatchedPayment(
			result,
			testRun,
			claim.open
				? 'The open checkout differs in amount, provider, mode or status.'
				: 'No open checkout has this reference.'
		);
		return { code: 402, body: { paid: false, error: UNMATCHED } };
	}
	const open = claim.open;
	const paidBody = (purpose) =>
		Object.assign(
			{
				paid: true,
				purpose,
				priceUsd: Number(open.priceUsd || result.amount) || 0,
				reference: result.reference,
				test: testRun,
			},
			purpose === 'report' || purpose === 'fix' ? { reportId: String(open.reportId || '') } : {}
		);
	if (claim.state !== 'claimed') {
		const purpose = open.paidPurpose || reviewOffers.paidPurpose(open.purpose);
		return { code: 200, body: paidBody(purpose) };
	}
	const checkoutRef = getFirestore().collection('url_reviews').doc(result.reference);
	const closeCheckout = (paidPurpose) =>
		checkoutRef.update({
			status: 'paid',
			paidAt: new Date().toISOString(),
			paidPurpose,
			expireAt: urlReview.paymentExpireAt(),
		});
	if (open.status === 'checkout-open') {
		// Checkouts confirmed before claims existed stayed open; their payment rows carry the order id.
		const existing = await getFirestore()
			.collection('url_reviews')
			.where('sessionId', '==', result.sessionId)
			.limit(1)
			.get();
		if (!existing.empty) {
			const prior = existing.docs[0].data() || {};
			const purpose = prior.report ? 'report' : reviewOffers.paidPurpose(prior.purpose);
			await closeCheckout(purpose);
			return { code: 200, body: paidBody(purpose) };
		}
	}
	const paidPurpose = reviewOffers.paidPurpose(open.purpose);
	const paidReport = String(open.reportId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const payer = String(open.deviceId || deviceId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const paidFrameworks = open.frameworks || [];
	const paidTools = open.tools || [];
	const paidLayers = open.layers || [];
	const paidAlerts = Number(open.alertCount) || 0;
	const paidPrice = open.priceUsd || result.amount;
	const paidCompare = reviewCompare.cleanId(open.compareWith);
	const captureId = result.captureId || '';
	const payerEmail = result.payerEmail || '';
	const payerName = result.payerName || '';
	const who = { name: payerName, email: String(open.email || '') || payerEmail };
	if (open.coupon) {
		const owner = paidReport ? await getFirestore().collection('url_reviews').doc(paidReport).get() : null;
		const email = String((owner && owner.exists && owner.get('email')) || open.email || '')
			.trim()
			.toLowerCase();
		await redeemCoupon(open.coupon, {
			reference: result.reference,
			purpose: paidPurpose,
			reportId: paidReport,
			email,
			priceUsd: paidPrice,
			listUsd: open.listUsd || null,
			percent: open.percent || 0,
			test: testRun,
		});
		if (!testRun)
			await outreachTrials
				.afterPaid(getFirestore(), open.coupon)
				.catch((error) => console.error('Ledger payment failed:', error));
	}
	if (paidPurpose === 'report' && paidReport) {
		const runRef = getFirestore().collection('url_reviews').doc(paidReport);
		await runRef.set(
			{
				paid: true,
				sessionId: result.sessionId,
				provider: result.provider,
				test: testRun,
			},
			{ merge: true }
		);
		// The run and its report go after 12 months; the payment is tax support for five years.
		const run = (await runRef.get()).data() || {};
		await getFirestore()
			.collection('url_reviews')
			.doc('paid-report-' + paidReport)
			.set(
				reviewOffers.reportPayment(run, {
					reportId: paidReport,
					provider: result.provider,
					method: choice,
					sessionId: result.sessionId,
					captureId,
					payerEmail,
					payerName,
					reference: result.reference,
					test: testRun,
					priceUsd: paidPrice,
					amount: result.amount,
					currency: result.currency,
					createdAt: new Date().toISOString(),
					expireAt: urlReview.paymentExpireAt(),
				})
			);
		await rememberReview('paid', {
			via,
			name: payerName,
			email: run.email || who.email,
			id: paidReport,
			status: 'paid-report',
			paid: true,
			test: testRun,
			priceUsd: paidPrice,
			provider: result.provider,
			purpose: paidPurpose,
			frameworks: paidFrameworks,
			sessionId: result.sessionId,
		});
	} else if (paidPurpose === 'pass') {
		const passEmail = String(open.email || '')
			.trim()
			.toLowerCase();
		const made = await reviewPass.writePass(
			getFirestore(),
			open,
			{
				provider: result.provider,
				method: choice,
				deviceId: payer,
				sessionId: result.sessionId,
				captureId,
				reference: result.reference,
				test: testRun,
				amount: result.amount,
				currency: result.currency,
				lang: open.lang || '',
				createdAt: new Date().toISOString(),
				expireAt: urlReview.paymentExpireAt(),
			},
			await passRowsFor(passEmail)
		);
		if (made) await rememberReview('pass-paid', Object.assign({ via }, made));
	} else if (paidPurpose === 'fix') {
		const fixPaid = await fixCheckout.recordPayment(
			getFirestore(),
			open,
			{
				provider: result.provider,
				method: choice,
				deviceId: payer,
				sessionId: result.sessionId,
				captureId,
				payerEmail,
				payerName,
				reference: result.reference,
				test: testRun,
				priceUsd: paidPrice,
				amount: result.amount,
				currency: result.currency,
				createdAt: new Date().toISOString(),
				expireAt: urlReview.paymentExpireAt(),
			},
			fixDeps()
		);
		await rememberReview(
			'addon-paid',
			Object.assign({ id: paidReport, via }, fixPaid, { name: payerName, email: fixPaid.email || who.email })
		);
	} else if (reviewOffers.ADDONS.indexOf(paidPurpose) !== -1) {
		const runRef = paidReport ? getFirestore().collection('url_reviews').doc(paidReport) : null;
		const runSnap = runRef ? await runRef.get() : null;
		const run = runSnap && runSnap.exists ? runSnap.data() || {} : {};
		if (runSnap && runSnap.exists) {
			const opened = { addons: FieldValue.arrayUnion(paidPurpose) };
			if (paidPurpose === 'cases' && paidLayers.length) opened.addonLayers = FieldValue.arrayUnion(...paidLayers);
			await runRef.update(opened);
		}
		const addon = reviewOffers.addonPayment(run, {
			purpose: paidPurpose,
			reportId: paidReport,
			layers: paidPurpose === 'cases' ? paidLayers : undefined,
			alertCount: paidPurpose === 'alerts' ? paidAlerts : undefined,
			provider: result.provider,
			method: choice,
			deviceId: payer,
			sessionId: result.sessionId,
			captureId,
			payerEmail,
			payerName,
			reference: result.reference,
			test: testRun,
			priceUsd: paidPrice,
			amount: result.amount,
			currency: result.currency,
			createdAt: new Date().toISOString(),
			expireAt: urlReview.paymentExpireAt(),
		});
		await getFirestore()
			.collection('url_reviews')
			.doc(
				'paid-' +
					paidPurpose +
					'-' +
					String(result.reference || result.sessionId)
						.replace(/[^A-Za-z0-9-]/g, '')
						.slice(0, 64)
			)
			.set(addon);
		await rememberReview(
			'addon-paid',
			Object.assign({ id: paidReport, via }, addon, { name: payerName, email: addon.email || who.email })
		);
	} else {
		const credit = {
			status: 'run-credit',
			paid: true,
			test: testRun,
			provider: result.provider,
			method: choice,
			deviceId: payer,
			email: String(open.email || ''),
			payerEmail,
			payerName,
			sessionId: result.sessionId,
			captureId,
			reference: result.reference,
			purpose: paidPurpose,
			frameworks: paidFrameworks,
			tools: paidTools,
			pages: open.pages || urlReview.INCLUDED_PAGES,
			depth: open.depth || urlReview.INCLUDED_DEPTH,
			billing: open.billing || 'run',
			compareWith: paidCompare,
			createdAt: new Date().toISOString(),
			priceUsd: paidPrice,
			amount: result.amount,
			currency: result.currency,
			expireAt: urlReview.paymentExpireAt(),
		};
		// The options over a pass belong to the signed-in address that runs on it, on any device.
		if (open.passExtra === true)
			Object.assign(credit, { passExtra: true, plan: open.plan || '', email: open.email || '', usedAt: '' });
		// One comparison checkout pays for each competitor run: one credit per competitor, each tied to the base review.
		// The first credit carries the payment; the others name it, so the amount is counted once.
		const competitors =
			paidCompare && open.billing === 'compare'
				? Math.max(1, Math.min(urlReview.MAX_COMPETITORS, Number(open.competitors) || 1))
				: 1;
		await getFirestore()
			.collection('url_reviews')
			.doc('credit-' + result.reference)
			.set(competitors > 1 ? Object.assign({}, credit, { competitors }) : credit);
		for (let n = 2; n <= competitors; n += 1) {
			await getFirestore()
				.collection('url_reviews')
				.doc('credit-' + result.reference + '-' + n)
				.set(
					Object.assign({}, credit, { priceUsd: 0, amount: 0, paidWith: 'credit-' + result.reference, competitors })
				);
		}
		await rememberReview('run-paid', Object.assign({ via }, credit, competitors > 1 ? { competitors } : {}, who));
	}
	await closeCheckout(paidPurpose);
	await mailAfterPayment(open, result, {
		purpose: paidPurpose,
		reportId: paidReport,
		priceUsd: paidPrice,
		captureId,
		test: testRun,
	});
	return { code: 200, body: paidBody(paidPurpose) };
}

// The receipt, and the full report when a report is bought after its run; a mail that fails never undoes the payment.
async function mailAfterPayment(open, result, paid) {
	const db = getFirestore();
	const runSnap = paid.reportId
		? await db
				.collection('url_reviews')
				.doc(paid.reportId)
				.get()
				.catch(() => null)
		: null;
	const run = runSnap && runSnap.exists ? Object.assign({ id: runSnap.id }, runSnap.data()) : null;
	const to = String(open.email || (run && run.email) || result.payerEmail || '')
		.trim()
		.toLowerCase();
	const receipt = async () => {
		const mark = { at: new Date().toISOString(), sent: false };
		try {
			mark.sent =
				(await sendAskerMail(
					to,
					customerMail.receiptMail({
						lang: open.lang || (run && run.lang),
						purpose: paid.purpose,
						host: (run && run.report && run.report.host) || '',
						reportId: paid.reportId || '',
						priceUsd: paid.priceUsd,
						listUsd: open.listUsd,
						coupon: open.coupon,
						percent: open.percent,
						reference: result.reference,
						orderId: result.sessionId,
						captureId: paid.captureId,
						paidAt: mark.at,
						test: paid.test,
					}),
					'',
					'url-review-receipt'
				)) === true;
			if (!mark.sent) mark.error = 'mail is not configured';
		} catch (error) {
			mark.error = String((error && error.message) || 'mail failed').slice(0, 200);
			console.error('Receipt mail failed:', error);
		}
		await db
			.collection('url_reviews')
			.doc(result.reference)
			.set({ receipt: mark }, { merge: true })
			.catch((error) => console.error('Receipt mark failed:', error));
	};
	await Promise.all([
		to ? receipt() : null,
		paid.purpose === 'report' && run
			? mailReportToAsker(run).catch((error) => console.error('Paid report mail failed:', error))
			: null,
	]);
}

function paypalKeys(mode) {
	const sandbox = mode === 'sandbox';
	return {
		provider: 'paypal',
		paypalClientId: (sandbox ? process.env.PAYPAL_SANDBOX_CLIENT_ID : process.env.PAYPAL_CLIENT_ID) || '',
		paypalSecret: (sandbox ? process.env.PAYPAL_SANDBOX_CLIENT_SECRET : process.env.PAYPAL_CLIENT_SECRET) || '',
		paypalMode: sandbox ? 'sandbox' : process.env.PAYPAL_MODE || '',
		webhookId: (sandbox ? process.env.PAYPAL_SANDBOX_WEBHOOK_ID : process.env.PAYPAL_WEBHOOK_ID) || '',
	};
}

async function reversePayment(ids, keys, testRun) {
	let orderId = ids.orderId;
	let captureStatus = '';
	if (ids.captureId) {
		const capture = await urlReview.paypalCapture(keys, ids.captureId);
		if (capture) {
			orderId = orderId || capture.orderId;
			captureStatus = capture.status;
		}
	}
	if (!orderId) return false;
	const db = getFirestore();
	const snap = await db.collection('url_reviews').where('sessionId', '==', orderId).limit(20).get();
	const rows = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	let kind = 'dispute';
	if (ids.type === 'PAYMENT.CAPTURE.REVERSED') kind = 'refund';
	if (ids.type === 'PAYMENT.CAPTURE.REFUNDED')
		kind = captureStatus === 'PARTIALLY_REFUNDED' ? 'partial-refund' : 'refund';
	const updates = reviewOffers.reversalUpdates(rows, {
		kind,
		status: ids.disputeStatus,
		disputeId: ids.disputeId,
		outcome: ids.disputeOutcome,
		refundedUsd: ids.refundAmount,
	});
	for (const update of updates) {
		const ref = db.collection('url_reviews').doc(update.id);
		if (update.removeAddon) {
			await ref.update({ addons: FieldValue.arrayRemove(update.removeAddon) }).catch(() => {});
		} else {
			await ref.set(update.set, { merge: true });
		}
	}
	const payment =
		rows.find(
			(row) =>
				['paid-report', 'paid-addon', 'run-credit', 'run-credit-refunded', 'monthly-pass'].indexOf(row.status) !== -1
		) ||
		rows[0] ||
		{};
	await rememberReview(kind === 'dispute' ? 'payment-disputed' : 'payment-refunded', {
		id: payment.reportId || payment.id || '',
		email: payment.email || '',
		status: kind === 'dispute' ? 'disputed' : kind,
		purpose: payment.purpose || '',
		priceUsd: payment.priceUsd,
		test: testRun,
		sessionId: orderId,
		refundedUsd: kind === 'partial-refund' ? ids.refundAmount : kind === 'refund' ? payment.priceUsd : 0,
		disputeStatus: ids.disputeStatus,
		disputeOutcome: ids.disputeOutcome,
		reason: rows.length ? '' : 'No payment row carries this PayPal order.',
	});
	return true;
}


// Stripe posts each event to /stripe-webhook/live or /stripe-webhook/test. Stub: verify + claim-once ack only (#3837).
async function handleStripeWebhook(req, res, mode) {
	await stripeWebhook.handle(req, res, {
		mode,
		store: webhookIdem.firestoreStore(getFirestore()),
		rawBody: req.rawBody,
	});
}

// PayPal posts each event to /paypal-webhook/live or /paypal-webhook/sandbox. A non-2xx answer makes PayPal retry for three days.
async function handlePayPalWebhook(req, res, mode) {
	const keys = paypalKeys(mode);
	const testRun = mode === 'sandbox';
	const event = req.body || {};
	let verified = false;
	try {
		verified = await urlReview.verifyPayPalWebhook(keys, req.headers || {}, event);
	} catch (error) {
		console.error('PayPal webhook verification failed:', error);
		res.status(503).json({ error: 'Verification is unavailable.' });
		return;
	}
	if (!verified) {
		res.status(400).json({ error: 'The event signature did not verify.' });
		return;
	}
	const ids = urlReview.paypalEventIds(event);
	// PayPal delivers at least once. Each verified event id is applied once (#3837): a repeat answers 200 and does
	// nothing, a second delivery while the first runs answers 409 so PayPal retries, a failed apply is retried.
	const apply = async () => {
		if (ids.type === 'CHECKOUT.ORDER.APPROVED' || ids.type === 'PAYMENT.CAPTURE.COMPLETED') {
			let orderId = ids.orderId;
			if (!orderId && ids.captureId)
				orderId = ((await urlReview.paypalCapture(keys, ids.captureId)) || {}).orderId || '';
			if (orderId) {
				const result = await urlReview.inspectPayment(Object.assign({}, keys, { sessionId: orderId }));
				if (result.paid || result.captured)
					await fulfillPayment(result, { choice: 'paypal', testRun, deviceId: '', via: 'PayPal webhook' });
			}
		} else if (
			ids.type === 'PAYMENT.CAPTURE.REFUNDED' ||
			ids.type === 'PAYMENT.CAPTURE.REVERSED' ||
			ids.type.indexOf('CUSTOMER.DISPUTE.') === 0
		) {
			await reversePayment(ids, keys, testRun);
		}
	};
	try {
		const outcome = await webhookIdem.runOnce(
			webhookIdem.firestoreStore(getFirestore()),
			webhookIdem.eventKey('paypal', mode, event, req.headers),
			apply
		);
		if (outcome.state === 'busy') {
			res.status(409).json({ error: 'This event is being applied.' });
			return;
		}
	} catch (error) {
		console.error('PayPal webhook ' + ids.type + ' failed:', error);
		res.status(500).json({ error: 'The event could not be applied.' });
		return;
	}
	res.status(200).json({ ok: true });
}

const BROWSER_URL =
	process.env.BROWSER_URL || 'https://europe-west1-carlosm-interactive-cv.cloudfunctions.net/reviewBrowser';
// Longer than the browser pass may run (BUDGET_MAX_MS, 110 s, in url-review-browser.js), shorter than reviewBrowser's 120 s timeout.
const BROWSER_WAIT_MS = 116000;

async function browseForReview(job, log, onStart) {
	const key = process.env.BROWSER_KEY;
	if (!key) return null;
	const res = await fetch(BROWSER_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/json', 'x-review-key': key },
		body: JSON.stringify(Object.assign({}, job, { stream: true })),
		signal: AbortSignal.timeout(BROWSER_WAIT_MS),
	});
	if (!res.ok) return { ok: false, error: res.status === 429 ? 'the browser was busy' : 'status ' + res.status };
	if (!/ndjson/i.test(res.headers.get('content-type') || '')) return res.json();
	return readBrowserStream(res.body, log, onStart);
}

async function readBrowserStream(body, log, onStart) {
	const decoder = new TextDecoder();
	let buf = '';
	let result = null;
	const take = (part) => {
		if (!part.trim()) return;
		let msg;
		try {
			msg = JSON.parse(part);
		} catch (error) {
			return;
		}
		if (msg.type === 'log' && typeof log === 'function') log(String(msg.text || '').slice(0, 400));
		if (msg.type === 'start' && msg.start && typeof onStart === 'function') onStart(msg.start);
		if (msg.type === 'done') result = msg.result;
	};
	for await (const chunk of body) {
		buf += decoder.decode(chunk, { stream: true });
		const parts = buf.split('\n');
		buf = parts.pop();
		parts.forEach(take);
	}
	take(buf + decoder.decode());
	return result || { ok: false, error: 'the browser stream ended before its result' };
}

const reviewAuth = require('./url-review-auth');
const stagingAccess = require('./url-review-staging-auth');
const reviewVisits = require('./url-review-visits');
const reviewPhrase = require('./url-review-phrase');
const reviewOAuth = require('./url-review-oauth');
const reviewGscOauth = require('./url-review-gsc-oauth');
// Product home (#5148). Providers must also keep the legacy carlosandmunoz URI registered during cutover.
const REVIEW_OAUTH_PAGE = 'https://qalabreview.com/qa-review.html';
const REVIEW_OAUTH_LEGACY_PAGE = 'https://carlosandmunoz.com/qa-review.html';
const REVIEW_AGENCY_BRIEF_PAGE = 'https://carlosandmunoz.com/agency-outcome-brief.html';

function oauthRedirectPage(req) {
	const origin = reviewOrigin(req);
	if (origin === 'https://carlosandmunoz.com' || origin === 'https://www.carlosandmunoz.com') {
		return REVIEW_OAUTH_LEGACY_PAGE;
	}
	return origin.replace(/\/$/, '') + '/qa-review.html';
}

// TTL deletes an account 12 months after its last sign-in; a manual delete counts too.
exports.dropReviewAuthUser = functions.firestore
	.document('url_review_accounts/{email}')
	.onDelete(async (snap, context) => {
		const email = (snap.data() || {}).email || context.params.email;
		const dropped = await reviewAuth.dropAuthUsers(getAuth(), email);
		if (dropped) console.log('Dropped ' + dropped + ' Firebase Auth user(s) for a deleted review account.');
		return null;
	});

async function mailSignIn(started, lang, page) {
	const from = prepareMail();
	if (!from) return false;
	const mail = customerMail.signInMail(lang, started, page);
	await sgMail.send({
		to: started.email,
		from: from,
		replyTo: REVIEW_ALERT_TO,
		subject: mail.subject,
		text: mail.text,
		html: mail.html,
		categories: ['url-review-sign-in'],
		trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
	});
	return true;
}

async function sendSignIn(res, store, input) {
	const started = await reviewAuth.startEmail(store, input);
	if (!started.ok) {
		res.status(started.status).json({ error: started.error, field: started.field || '' });
		return;
	}
	if (!(await mailSignIn(started, input.lang, input.page))) {
		res.status(503).json({ error: 'Sign-in email is not available right now. Try again later.' });
		return;
	}
	res.status(200).json({ ok: true, id: started.id, sentTo: reviewAuth.maskEmail(started.email) });
}

async function reviewSignIn(req, res, pathName) {
	const store = reviewAuth.firestoreStore(getFirestore());
	const body = req.body || {};
	const enabled = process.env.REVIEW_SIGN_IN_PROVIDERS;
	if (req.method === 'GET' && pathName.endsWith('/auth/providers')) {
		res.status(200).json({ providers: reviewAuth.enabledProviders(enabled, reviewOAuth.ready(process.env)) });
		return;
	}
	if (req.method !== 'POST') {
		res.status(405).json({ error: 'Use POST.' });
		return;
	}
	const answer = (result) => {
		if (result.ok)
			res
				.status(200)
				.json({
					ok: true,
					session: result.session,
					email: result.email,
					provider: result.provider,
					name: result.name || '',
					picture: result.picture || '',
				});
		else res.status(result.status).json({ error: result.error, code: result.code || '' });
	};
	if (pathName.endsWith('/auth/email')) {
		const human = urlReview.humanCheck(body, req.headers);
		if (!human.ok) {
			res.status(400).json({ error: human.message });
			return;
		}
		const email = reviewAuth.cleanEmail(body.email);
		if (email && !(await urlReview.emailCanReceive(email))) {
			res.status(400).json({ error: 'This address cannot receive email. Check it for typos.', field: 'email' });
			return;
		}
		await sendSignIn(res, store, { email, deviceKey: body.deviceKey, ip: req.ip, lang: body.lang, page: body.page });
		return;
	}
	if (pathName.endsWith('/auth/email/finish')) {
		answer(await reviewAuth.finishEmail(store, body));
		return;
	}
	if (pathName.endsWith('/auth/provider')) {
		let decoded = null;
		try {
			decoded = await getAuth().verifyIdToken(String(body.idToken || ''));
		} catch (error) {
			res.status(401).json({ error: 'That sign-in was not accepted. Try again.' });
			return;
		}
		const result = await reviewAuth.providerSignIn(store, decoded, {
			deviceKey: body.deviceKey,
			profile: body.profile,
			googleAccessToken: body.googleAccessToken,
			enabled,
		});
		if (result.verifyEmail) {
			await sendSignIn(res, store, {
				email: result.email,
				provider: result.provider,
				uid: result.uid,
				deviceKey: body.deviceKey,
				ip: req.ip,
				lang: body.lang,
				page: body.page,
			});
			return;
		}
		answer(result);
		return;
	}
	const oauthStart = pathName.match(/\/auth\/oauth\/([a-z]+)\/start$/);
	if (oauthStart) {
		const result = await reviewOAuth.startOAuth(store, {
			provider: oauthStart[1],
			deviceKey: body.deviceKey,
			ip: req.ip,
			enabled,
			env: process.env,
			redirectUri: oauthRedirectPage(req),
		});
		if (result.ok) res.status(200).json({ ok: true, url: result.url });
		else res.status(result.status).json({ error: result.error });
		return;
	}
	if (pathName.endsWith('/auth/oauth/finish')) {
		const result = await reviewOAuth.finishOAuth(store, {
			state: body.state,
			code: body.code,
			error: body.error,
			deviceKey: body.deviceKey,
			enabled,
			env: process.env,
		});
		if (result.verifyEmail) {
			await sendSignIn(res, store, {
				email: result.email,
				provider: result.provider,
				uid: result.uid,
				deviceKey: body.deviceKey,
				ip: req.ip,
				lang: body.lang,
				page: body.page,
			});
			return;
		}
		answer(result);
		return;
	}
	if (pathName.endsWith('/auth/session')) {
		const result = await reviewAuth.checkSession(store, Object.assign({}, body, { touch: false }));
		if (result.ok) res.status(200).json({ ok: true, email: result.email, provider: result.provider });
		else res.status(result.status).json({ error: result.error, signIn: true });
		return;
	}
	if (pathName.endsWith('/auth/signout')) {
		await reviewAuth.closeSession(store, body.session);
		res.status(200).json({ ok: true });
		return;
	}
	res.status(404).json({ error: 'Not found.' });
}

async function reviewEvidenceDownloadGet(req, res) {
	const id = String((req.query && req.query.id) || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const token = String((req.query && req.query.token) || '').slice(0, 120);
	if (!id || !token) {
		res.status(400).json({ error: 'Missing report id or download token.' });
		return;
	}
	const snap = await getFirestore().collection('url_reviews').doc(id).get();
	if (!snap.exists) {
		res.status(404).json({ error: 'That report was not found.' });
		return;
	}
	const data = Object.assign({ id }, snap.data() || {});
	const verified = evidenceDownload.verifyDownloadToken(token, id, data.email, { env: process.env });
	if (!verified.ok) {
		res.status(403).json({ error: 'This evidence link expired or is not valid. Request a new one from your account.' });
		return;
	}
	const lang = (req.query && req.query.lang) || data.lang;
	const out = await evidencePdfForAccount(
		data,
		lang,
		req.query && req.query.variant,
		req.query && req.query.audience
	);
	if (!out.ok) {
		res.status(out.status || 500).json({ error: out.error, paymentRequired: out.paymentRequired || false });
		return;
	}
	res.status(200).json({
		ok: true,
		pdf: out.pdf,
		filename: out.filename,
		manifest: out.manifest,
		manifestFilename: out.manifestFilename,
		expiresAt: verified.expiresAt,
	});
}

async function loadVerifiedShare(req) {
	const id = String((req.query && req.query.id) || (req.body && req.body.id) || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const token = String((req.query && req.query.token) || (req.body && req.body.token) || '').slice(0, 200);
	if (!id || !token) return { error: 'Missing report id or share token.', status: 400 };
	const verified = reviewShare.verifyShareToken(token, id, { env: process.env });
	if (!verified.ok) return { error: 'This share link expired or is not valid.', status: 403 };
	const db = getFirestore();
	const shareSnap = await db.collection('url_review_shares').doc(verified.jti).get();
	if (!shareSnap.exists) return { error: 'This share link expired or is not valid.', status: 403 };
	const shareRow = shareSnap.data() || {};
	if (reviewShare.shareRevoked(shareRow)) return { error: 'This share link was revoked.', status: 403 };
	if (String(shareRow.reportId || '') !== id) return { error: 'This share link is not valid for this report.', status: 403 };
	const reviewSnap = await db.collection('url_reviews').doc(id).get();
	if (!reviewSnap.exists) return { error: 'That report was not found.', status: 404 };
	const data = reviewSnap.data() || {};
	if (!data.report) return { error: 'That report was not found.', status: 404 };
	return { ok: true, id, verified, data, shareRow };
}

async function reviewShareGet(req, res) {
	const loaded = await loadVerifiedShare(req);
	if (!loaded.ok) {
		res.status(loaded.status).json({ error: loaded.error });
		return;
	}
	res.status(200).json({
		ok: true,
		shared: true,
		id: loaded.id,
		expiresAt: loaded.verified.expiresAt,
		report: reviewPublish.publicReport(Object.assign({ id: loaded.id }, loaded.data.report)),
	});
}

async function reviewAgencyBriefGet(req, res) {
	const loaded = await loadVerifiedShare(req);
	if (!loaded.ok) {
		res.status(loaded.status).json({ error: loaded.error });
		return;
	}
	const report = Object.assign({ id: loaded.id }, loaded.data.report);
	const ownerEmail = String(loaded.shareRow.ownerEmail || loaded.data.email || '').toLowerCase();
	const accountSnap = ownerEmail ? await getFirestore().collection('url_review_accounts').doc(ownerEmail).get() : null;
	const brand = reviewAgency.pdfBrand(
		reviewAgency.brandingOf(accountSnap && accountSnap.exists ? accountSnap.data() : null)
	);
	const briefData = agencyOutcomeBrief.payload(report);
	res.status(200).json({
		ok: true,
		id: loaded.id,
		expiresAt: loaded.verified.expiresAt,
		html: agencyOutcomeBrief.html(briefData, brand),
	});
}

function briefPageBase(body) {
	const raw = String((body && body.briefPage) || REVIEW_AGENCY_BRIEF_PAGE).trim();
	if (/^https:\/\/carlosandmunoz\.com\/agency-outcome-brief\.html$/i.test(raw)) return raw;
	if (/^https:\/\/[^/]+\/agency-outcome-brief\.html$/i.test(raw)) return raw;
	return REVIEW_AGENCY_BRIEF_PAGE;
}

// The account page signs in through /auth/*; the session and device key come in the body.
async function reviewAccount(req, res, pathName) {
	if (req.method !== 'POST') {
		res.status(405).json({ error: 'Use POST.' });
		return;
	}
	const db = getFirestore();
	const signedIn = await reviewAuth.checkSession(
		reviewAuth.firestoreStore(db),
		Object.assign({}, req.body || {}, { touch: false })
	);
	if (!signedIn.ok) {
		res.status(signedIn.status).json({ error: signedIn.error, signIn: true });
		return;
	}
	if (pathName.endsWith('/account/runs')) {
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const freeAccount = await hasFreeRuns(signedIn.email);
		const file = reviewOffers.accountFile(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			signedIn.email,
			Date.now(),
			{ freeAccount }
		);
		const account = await db.collection('url_review_accounts').doc(signedIn.email).get();
		const accountRow = account.exists ? account.data() : null;
		const agencyOk = reviewAgency.agencyEligible(file.passDetail);
		res.status(200).json(
			Object.assign(file, {
				comparisons: await savedComparisons(db, signedIn.email),
				batches: await savedBatches(db, signedIn.email),
				agency: agencyOk,
				branding: reviewAgency.publicBranding(accountRow),
				agencyCi: agencyOk ? reviewAgency.publicWebhook(accountRow) : null,
			apiToken: reviewApiToken.publicToken(accountRow),
				bundles: Object.keys(urlReview.FULL_STACK_BUNDLES).map((id) => {
					const row = urlReview.FULL_STACK_BUNDLES[id];
					return { id: row.id, name: row.name, usd: row.cents / 100, frameworks: row.frameworks, tools: row.tools };
				}),
			})
		);
		return;
	}
	if (pathName.endsWith('/account/watch') || pathName.endsWith('/account/watch/set')) {
		const mine = (
			await db.collection(watchSchedule.COLLECTION).where('email', '==', signedIn.email).limit(50).get()
		).docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
		const accountSnap = await db.collection('url_review_accounts').doc(signedIn.email).get();
		const accountRow = accountSnap.exists ? accountSnap.data() : null;
		const list = () => ({
			watches: mine.map(watchSchedule.publicWatch),
			plan: watchSchedule.entitlement(mine, '', process.env, accountRow),
			cadences: watchSchedule.CADENCES,
		});
		if (pathName.endsWith('/account/watch')) {
			res.status(200).json(list());
			return;
		}
		const input = watchSchedule.clean(req.body, signedIn);
		if (!input.ok) {
			res.status(400).json({ error: input.error });
			return;
		}
		const existing = mine.find((row) => row.id === input.id) || null;
		if (input.enabled) {
			const plan = watchSchedule.entitlement(mine, input.host, process.env, accountRow);
			if (!plan.ok) {
				res.status(402).json({ error: plan.why, plan });
				return;
			}
		} else if (!existing) {
			res.status(404).json({ error: 'No watch for that site.' });
			return;
		}
		const next = watchSchedule.upsert(existing, input, Date.now());
		await db.collection(watchSchedule.COLLECTION).doc(input.id).set(next, { merge: true });
		res.status(200).json({ ok: true, watch: watchSchedule.publicWatch(Object.assign({ id: input.id }, next)) });
		return;
	}
	if (pathName.endsWith('/account/watch/interest')) {
		// Waitlist for bigger watch tiers (#4795 / #4802): stores interest only, no billing; may mail a pilot offer.
		const input = watchSchedule.cleanInterest(req.body, signedIn);
		if (!input.ok) {
			res.status(400).json({ error: input.error });
			return;
		}
		const ref = db.collection(watchSchedule.INTEREST_COLLECTION).doc(input.id);
		const prior = await ref.get();
		const row = watchSchedule.interestRow(prior.exists ? prior.data() : null, input, Date.now());
		await ref.set(row, { merge: true });
		let invited = false;
		if (row.pilotStatus === 'waitlisted') {
			try {
				const gate = watchMailIdem.cronGate({ env: process.env, email: input.email });
				if (gate.ok) {
					const stopUrl = await stopLinkFor(input.email, row.lang || 'en');
					const mail = customerMail.watchPilotOfferMail({
						email: input.email,
						lang: row.lang || 'en',
						requestedTier: input.requestedTier,
						requestedCap: input.requestedCap,
						cadencePref: input.cadencePref,
						stopUrl,
					});
					await sendAskerMail(input.email, mail, stopUrl, 'url-review-watch-pilot-offer');
					await ref.set(watchSchedule.interestInvitedPatch(Date.now()), { merge: true });
					invited = true;
				}
			} catch (error) {
				console.error('Watch pilot offer mail failed:', error);
			}
		}
		res.status(200).json({ ok: true, requestedTier: input.requestedTier, invited });
		return;
	}
	if (pathName.endsWith('/account/branding') && req.method === 'POST') {
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const file = reviewOffers.accountFile(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			signedIn.email,
			Date.now(),
			{}
		);
		if (!reviewAgency.agencyEligible(file.passDetail)) {
			res.status(403).json({ error: 'White-label branding is on the Team and Pro passes.' });
			return;
		}
		const next = reviewAgency.sanitizeBranding(req.body || {});
		const patch = next.cleared
			? { branding: FieldValue.delete() }
			: {
					branding: {
						companyName: next.companyName,
						logoDataUrl: next.logoDataUrl,
						updatedAt: new Date().toISOString(),
					},
				};
		await db.collection('url_review_accounts').doc(signedIn.email).set(patch, { merge: true });
		res
			.status(200)
			.json({
				ok: true,
				branding: next.cleared ? null : { companyName: next.companyName, logoDataUrl: next.logoDataUrl },
			});
		return;
	}
	if (pathName.endsWith('/account/agency-ci') && req.method === 'POST') {
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const file = reviewOffers.accountFile(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			signedIn.email,
			Date.now(),
			{}
		);
		if (!reviewAgency.agencyEligible(file.passDetail)) {
			res.status(403).json({ error: 'The Agency CI webhook is on the Team and Pro passes.' });
			return;
		}
		const made = reviewAgency.newWebhookSecret();
		await db.collection('url_review_accounts').doc(signedIn.email).set({ agencyCi: made }, { merge: true });
		const pub = reviewAgency.publicWebhook({ agencyCi: made });
		res.status(200).json({ ok: true, agencyCi: Object.assign({}, pub, { secret: made.secret }) });
		return;
	}
	if (pathName.endsWith('/account/agency/rollup')) {
		// Agency lite (#4814): one CSV / printable summary across watched sites and recent paid reports. Team/Pro only.
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const records = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
		const file = reviewOffers.accountFile(records, signedIn.email, Date.now(), {});
		if (!reviewAgency.agencyEligible(file.passDetail)) {
			res.status(403).json({ error: 'The multi-site summary is on the Team and Pro passes.' });
			return;
		}
		const watchRows = (
			await db.collection(watchSchedule.COLLECTION).where('email', '==', signedIn.email).limit(50).get()
		).docs.map((doc) => doc.data());
		const accountSnap = await db.collection('url_review_accounts').doc(signedIn.email).get();
		const brand = reviewAgency.pdfBrand(reviewAgency.brandingOf(accountSnap.exists ? accountSnap.data() : null));
		const body = req.body || {};
		const only = body.scope === 'recent';
		const batchScope = body.scope === 'batch';
		let hosts;
		if (batchScope && Array.isArray(body.hosts) && body.hosts.length) {
			hosts = body.hosts.map((value) => String(value || '')).filter(Boolean);
		} else {
			hosts = only ? [] : watchRows.filter((row) => row.enabled === true).map((row) => row.host);
		}
		const pickOpts = {};
		if (batchScope && Array.isArray(body.reportIds) && body.reportIds.length) {
			pickOpts.reportIds = body.reportIds;
		}
		const rows = agencyRollup.pick(records, hosts, pickOpts);
		const format = ['csv', 'pdf', 'html', 'json'].includes(body.format) ? body.format : 'json';
		const out = { ok: true, sites: rows.length, rows };
		if (format === 'csv' || format === 'json') {
			out.csv = agencyRollup.csv(rows);
			out.csvFilename = agencyRollup.filename(brand, 'csv');
		}
		if (format === 'html' || format === 'pdf') {
			const page = agencyRollup.html(rows, { brand });
			out.filename = agencyRollup.filename(brand, format);
			if (format === 'html') out.html = page;
			else {
				const pdf = await printHtml(page);
				if (!pdf) {
					res.status(503).json({ error: 'The PDF is not ready. Download the CSV or try again in a moment.' });
					return;
				}
				out.pdf = pdf;
			}
		}
		res.status(200).json(out);
		return;
	}
	if (pathName.endsWith('/account/agency/local-rollup')) {
		// Multi-location Local QA matrix (#5193). Team/Pro; keys and place IDs only in the answer.
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const records = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
		const file = reviewOffers.accountFile(records, signedIn.email, Date.now(), {});
		if (!reviewAgency.agencyEligible(file.passDetail)) {
			res.status(403).json({ error: 'The multi-location Local summary is on the Team and Pro passes.' });
			return;
		}
		const watchRows = (
			await db.collection(watchSchedule.COLLECTION).where('email', '==', signedIn.email).limit(50).get()
		).docs.map((doc) => doc.data());
		const body = req.body || {};
		const batchScope = body.scope === 'batch';
		let hosts;
		if (batchScope && Array.isArray(body.hosts) && body.hosts.length) {
			hosts = body.hosts.map((value) => String(value || '')).filter(Boolean);
		} else {
			hosts = body.scope === 'recent' ? [] : watchRows.filter((row) => row.enabled === true).map((row) => row.host);
		}
		const pickOpts = {};
		if (batchScope && Array.isArray(body.reportIds) && body.reportIds.length) {
			pickOpts.reportIds = body.reportIds;
		}
		const picked = localRollup.pick(records, hosts, pickOpts);
		const rolled = localRollup.rollup(picked);
		const jarvis = body.jarvis === true;
		res.status(200).json(
			jarvis ? localRollup.jarvisPayload(rolled, { shown: body.shown }) : Object.assign({ ok: true }, rolled)
		);
		return;
	}
	if (pathName.endsWith('/account/report/share/revoke')) {
		const body = req.body || {};
		const jti = String(body.jti || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32);
		if (!jti) {
			res.status(400).json({ error: 'Missing share id.' });
			return;
		}
		const ref = db.collection('url_review_shares').doc(jti);
		const shareSnap = await ref.get();
		if (!shareSnap.exists) {
			res.status(404).json({ error: 'That share link was not found.' });
			return;
		}
		const row = shareSnap.data() || {};
		if (String(row.ownerEmail || '') !== String(signedIn.email).toLowerCase()) {
			res.status(404).json({ error: 'That share link was not found.' });
			return;
		}
		const patch = reviewShare.revokeSharePatch(Date.now());
		await ref.set(patch, { merge: true });
		res.status(200).json({ ok: true, jti, revokedAt: patch.revokedAt });
		return;
	}
	if (pathName.endsWith('/account/report/share')) {
		const body = req.body || {};
		const id = String(body.id || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32);
		if (!id) {
			res.status(400).json({ error: 'Missing report id.' });
			return;
		}
		const snap = await db.collection('url_reviews').doc(id).get();
		if (!snap.exists) {
			res.status(404).json({ error: 'That report was not found.' });
			return;
		}
		const data = Object.assign({ id }, snap.data() || {});
		if (String(data.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
			res.status(404).json({ error: 'That report is not under this account.' });
			return;
		}
		const status = String(data.status || '');
		if (status !== 'done' && status !== 'stopped') {
			res.status(422).json({ error: 'Share links are only for a finished report.' });
			return;
		}
		const minted = reviewShare.mintShareToken(id, signedIn.email, {
			env: process.env,
			ttlDays: body.ttlDays != null ? body.ttlDays : body.ttl,
		});
		if (!minted.ok) {
			res.status(503).json({ error: 'Share links are not available right now. Try again in a moment.' });
			return;
		}
		const row = reviewShare.shareRow(minted);
		if (!row) {
			res.status(500).json({ error: 'The share link did not save. Try again in a moment.' });
			return;
		}
		await db.collection('url_review_shares').doc(minted.jti).set(row);
		const shareUrl = reviewShare.sharePagePath(REVIEW_OAUTH_PAGE, id, minted.token);
		res.status(200).json({
			ok: true,
			jti: minted.jti,
			shareUrl,
			apiUrl: reviewShare.sharePath(reviewFnBase(), id, minted.token),
			expiresAt: minted.expiresAt,
			ttlDays: minted.ttlDays,
		});
		return;
	}
	if (pathName.endsWith('/account/report/agency-brief')) {
		const body = req.body || {};
		const id = String(body.id || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32);
		if (!id) {
			res.status(400).json({ error: 'Missing report id.' });
			return;
		}
		const snap = await db.collection('url_reviews').doc(id).get();
		if (!snap.exists) {
			res.status(404).json({ error: 'That report was not found.' });
			return;
		}
		const data = Object.assign({ id }, snap.data() || {});
		if (String(data.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
			res.status(404).json({ error: 'That report is not under this account.' });
			return;
		}
		const runStatus = String(data.status || '');
		if (runStatus !== 'done' && runStatus !== 'stopped') {
			res.status(422).json({ error: 'Outcome briefs are only for a finished report.' });
			return;
		}
		if (data.paid !== true) {
			res.status(422).json({ error: 'The full report must be open before exporting the agency outcome brief.' });
			return;
		}
		const accountSnap = await db.collection('url_review_accounts').doc(signedIn.email).get();
		const brand = reviewAgency.pdfBrand(reviewAgency.brandingOf(accountSnap.exists ? accountSnap.data() : null));
		const report = data.report || {};
		const briefData = agencyOutcomeBrief.payload(Object.assign({ id }, report));
		const out = {
			ok: true,
			filename: agencyOutcomeBrief.filename(briefData.host, 'html'),
			html: agencyOutcomeBrief.html(briefData, brand),
			payload: briefData,
		};
		if (body.mintShare === true) {
			const minted = reviewShare.mintShareToken(id, signedIn.email, {
				env: process.env,
				ttlDays: body.ttlDays != null ? body.ttlDays : 30,
			});
			if (minted.ok) {
				const row = reviewShare.shareRow(minted);
				if (row) await db.collection('url_review_shares').doc(minted.jti).set(row);
				out.shareUrl = agencyOutcomeBrief.briefPagePath(briefPageBase(body), id, minted.token);
				out.expiresAt = minted.expiresAt;
			}
		}
		res.status(200).json(out);
		return;
	}
	if (pathName.endsWith('/account/evidence/pdf')) {
		const body = req.body || {};
		const id = String(body.id || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32);
		if (!id) {
			res.status(400).json({ error: 'Missing report id.' });
			return;
		}
		const snap = await db.collection('url_reviews').doc(id).get();
		if (!snap.exists) {
			res.status(404).json({ error: 'That report was not found.' });
			return;
		}
		const data = Object.assign({ id }, snap.data() || {});
		if (String(data.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
			res.status(404).json({ error: 'That report is not under this account.' });
			return;
		}
		const out = await evidencePdfForAccount(data, body.lang, body.variant, body.audience);
		if (!out.ok) {
			res.status(out.status || 500).json({
				error: out.error,
				paymentRequired: out.paymentRequired || false,
			});
			return;
		}
		const minted = evidenceDownload.mintDownloadToken(id, signedIn.email, { env: process.env });
		const downloadUrl = minted.ok
			? evidenceDownload.downloadPath(reviewFnBase(), id, minted.token)
			: '';
		const sarifOut = evidenceSarif.sarif(data, { lang: body.lang || data.lang });
		res.status(200).json({
			ok: true,
			pdf: out.pdf,
			filename: out.filename,
			manifest: out.manifest,
			manifestFilename: out.manifestFilename,
			sarif: sarifOut.ok ? sarifOut.log : null,
			sarifFilename: sarifOut.ok ? sarifOut.filename : null,
			downloadUrl: downloadUrl || undefined,
			downloadExpiresAt: minted.ok ? minted.expiresAt : undefined,
			downloadTtlSec: minted.ok ? minted.ttlSec : undefined,
		});
		return;
	}
	if (pathName.endsWith('/account/deep/run')) {
		// The Deep check (#3946): bought once on a paid report of this account, run once, kept on the report.
		const body = req.body || {};
		const id = String(body.id || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32);
		if (!id) {
			res.status(400).json({ error: 'Missing report id.' });
			return;
		}
		const ref = db.collection('url_reviews').doc(id);
		const snap = await ref.get();
		if (!snap.exists) {
			res.status(404).json({ error: 'That report was not found.' });
			return;
		}
		const data = Object.assign({ id }, snap.data() || {});
		if (String(data.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
			res.status(404).json({ error: 'That report is not under this account.' });
			return;
		}
		if (!reviewDeep.bought(data) || !evidencePdf.paidReport(data)) {
			res
				.status(402)
				.json({ error: 'The Deep check is not on this report. Add it to a paid report first.', paymentRequired: true });
			return;
		}
		if (reviewDeep.done(data)) {
			res.status(200).json({ ok: true, deep: data.deep, ran: false });
			return;
		}
		const result = await reviewDeep.run(data, { env: process.env, certspotterKey: process.env.CERTSPOTTER_KEY || '' });
		if (!result) {
			res.status(422).json({ error: 'This report has no site the Deep check can read.' });
			return;
		}
		await ref.update({ deep: result });
		res.status(200).json({ ok: true, deep: result, ran: true });
		return;
	}
	if (pathName.indexOf('/account/comparison/') !== -1) {
		await reviewComparison(req, res, pathName, db, signedIn.email);
		return;
	}
	if (pathName.indexOf('/account/batch/') !== -1) {
		await reviewBatchRoutes(req, res, pathName, db, signedIn);
		return;
	}
	if (pathName.endsWith('/account/compare')) {
		const snap = await db.collection('url_reviews').where('email', '==', signedIn.email).limit(200).get();
		const records = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
		const file = reviewOffers.accountFile(records, signedIn.email, Date.now(), {
			freeAccount: await hasFreeRuns(signedIn.email),
		});
		const open = new Set(file.runs.filter((run) => run.open).map((run) => run.id));
		const made = reviewCompare.savedComparison(records, signedIn.email, req.body && req.body.ids, (row) =>
			open.has(row.id)
		);
		if (!made.error) {
			const base = records.find((row) => reviewCompare.cleanId(row.id) === made.base.id);
			await mailComparison(compareMail.accountNotice(made, { email: signedIn.email, name: base && base.name }));
		}
		res.status(made.error ? 400 : 200).json(made);
		return;
	}
	if (pathName.endsWith('/account/stop')) {
		await db.collection('url_review_notes').add({
			status: 'follow-stop',
			email: signedIn.email,
			via: 'account',
			createdAt: new Date().toISOString(),
		});
		await rememberReview('follow-stop', { status: 'follow-stop', email: signedIn.email });
		res.status(200).json({ ok: true });
		return;
	}
	if (pathName.endsWith('/account/export')) {
		const data = await accountData.exportAccount(reviewAuth.firestoreStore(db), signedIn.email);
		res.status(200).json(data);
		return;
	}
	if (pathName.endsWith('/account/delete-runs')) {
		const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 200) : [];
		if (!ids.length) {
			res.status(400).json({ error: 'Pick at least one review to delete.' });
			return;
		}
		const counts = await accountData.deleteRuns(reviewAuth.firestoreStore(db), signedIn.email, ids);
		console.log('Review runs deleted on request:', JSON.stringify(counts));
		res.status(200).json(Object.assign({ ok: true }, counts));
		return;
	}
	if (pathName.endsWith('/account/delete')) {
		const confirm = String((req.body && req.body.confirm) || '')
			.trim()
			.toLowerCase();
		if (confirm !== String(signedIn.email).toLowerCase()) {
			res.status(400).json({ error: 'Type the address you are signed in with to confirm.' });
			return;
		}
		const counts = await accountData.deleteAccount(reviewAuth.firestoreStore(db), signedIn.email, {
			authApi: getAuth(),
		});
		console.log('Review account deleted on request:', JSON.stringify(counts));
		res.status(200).json({ ok: true, paymentsKept: counts.paymentsKept || 0 });
		return;
	}
	if (pathName.endsWith('/account/verify') || pathName.endsWith('/account/verify-check')) {
		const tokenFor = siteTokenFor(signedIn.email);
		const host = ownerProofs.hostOf(req.body && req.body.host);
		const proofs = async () =>
			(await ownerProofRows(signedIn.email))
				.map((row) => {
					const shown = ownerProofs.publicRow(row.id, row);
					delete shown.by;
					return shown;
				})
				.filter((row) => row.until > new Date().toISOString());
		if (!tokenFor) {
			res.status(200).json({ available: false, proofs: await proofs() });
			return;
		}
		if (req.body && req.body.host && !host) {
			res.status(400).json({ error: 'Enter a public host name, such as shop.example.com.' });
			return;
		}
		const token = host ? tokenFor(host) : '';
		const given = host
			? { host, token, txt: ownerProofs.PREFIX + token, meta: '<meta name="qa-lab-verify" content="' + token + '">' }
			: {};
		if (pathName.endsWith('/account/verify-check') && host) {
			const found = await urlReview.proveOwner({ email: signedIn.email, siteToken: tokenFor }, host);
			if (found.kind === 'site') await rememberSiteProof(signedIn.email, host, found.how, 'account');
			res
				.status(200)
				.json(
					Object.assign({ available: true, ok: found.kind === 'site', how: found.how || '' }, given, {
						proofs: await proofs(),
					})
				);
			return;
		}
		res.status(200).json(Object.assign({ available: true }, given, { proofs: await proofs() }));
		return;
	}
	// DMARC / TLS-RPT consent on/off for an owner-proven host (#3777). Session required; turning on needs a live proof.
	if (pathName.endsWith('/account/dmarc-consent') || pathName.endsWith('/account/dmarc-consent-set')) {
		const store = reviewAuth.firestoreStore(db);
		const host = ownerProofs.hostOf(req.body && req.body.host);
		const proofRows = await ownerProofRows(signedIn.email);
		const proofKind = host ? dmarcStore.proofKindOf(proofRows, signedIn.email, host, Date.now()) : '';
		if (pathName.endsWith('/account/dmarc-consent-set')) {
			if (!host) {
				res.status(400).json({ error: 'Enter a public host name, such as shop.example.com.' });
				return;
			}
			const result = await dmarcStore.setConsent(
				store,
				{
					email: signedIn.email,
					host,
					accept: !!(req.body && req.body.accept === true),
					noticeVersion: req.body && req.body.noticeVersion,
				},
				proofRows,
				Date.now()
			);
			if (!result.ok) {
				res.status(result.status).json({
					error: result.error,
					notice: dmarcConsent.NOTICE,
					mailbox: dmarcConsent.RUA_MAILBOX,
					proofKind,
				});
				return;
			}
			res.status(200).json({
				ok: true,
				notice: dmarcConsent.NOTICE,
				mailbox: dmarcConsent.RUA_MAILBOX,
				consent: result.consent,
				proofKind: result.proofKind,
				deleted: result.deleted || 0,
			});
			return;
		}
		const row = host ? await dmarcStore.getConsent(store, signedIn.email, host) : null;
		res.status(200).json({
			ok: true,
			notice: dmarcConsent.NOTICE,
			mailbox: dmarcConsent.RUA_MAILBOX,
			host: host || '',
			proofKind,
			consent: dmarcStore.publicConsent(row),
			on: !!(row && dmarcConsent.consentOn(row, proofKind, Date.now())),
		});
		return;
	}
	// Account API token for MCP full crawl (#3626). Any signed-in account; mint rotates the prior secret.
	if (pathName.endsWith("/account/api-token") && req.method === "POST") {
		const body = req.body || {};
		if (body.termsAccepted !== true || (body.termsVersion !== urlReview.TERMS_VERSION && body.termsVersion !== urlReview.PREVIOUS_TERMS_VERSION)) {
			res.status(400).json({ error: "Accept the current terms to mint an API token." });
			return;
		}
		const made = reviewApiToken.mint(body.termsVersion || urlReview.TERMS_VERSION);
		await db.collection("url_review_accounts").doc(signedIn.email).set({ apiToken: reviewApiToken.storedRow(made) }, { merge: true });
		res.status(200).json({
			ok: true,
			apiToken: Object.assign(reviewApiToken.publicToken({ apiToken: reviewApiToken.storedRow(made) }), { token: made.token })
		});
		return;
	}
	// Customer Search Console connect (#4389). Off until REVIEW_GSC_OAUTH_* secrets are set.
	if (pathName.indexOf('/account/gsc/') !== -1) {
		const store = reviewAuth.firestoreStore(db);
		const body = req.body || {};
		const gscInput = { email: signedIn.email, deviceKey: body.deviceKey, env: process.env };
		const answerGsc = (result) => {
			if (result.ok) res.status(200).json(result);
			else res.status(result.status).json({ error: result.error, code: result.code || '' });
		};
		if (pathName.endsWith('/account/gsc/connect/start')) {
			answerGsc(
				await reviewGscOauth.startConnect(
					store,
					Object.assign(gscInput, { redirectUri: body.redirectUri || REVIEW_OAUTH_PAGE })
				)
			);
			return;
		}
		if (pathName.endsWith('/account/gsc/connect/finish')) {
			answerGsc(
				await reviewGscOauth.finishConnect(
					store,
					Object.assign(gscInput, { state: body.state, code: body.code, error: body.error })
				)
			);
			return;
		}
		if (pathName.endsWith('/account/gsc/status')) {
			answerGsc(
				await reviewGscOauth.connectStatus(
					store,
					Object.assign(gscInput, { reviewUrl: body.reviewUrl, reviewHost: body.reviewHost })
				)
			);
			return;
		}
		if (pathName.endsWith('/account/gsc/sites')) {
			answerGsc(await reviewGscOauth.listSites(store, gscInput));
			return;
		}
		if (pathName.endsWith('/account/gsc/bind')) {
			answerGsc(await reviewGscOauth.bindProperty(store, Object.assign(gscInput, { siteUrl: body.siteUrl })));
			return;
		}
		if (pathName.endsWith('/account/gsc/disconnect')) {
			answerGsc(await reviewGscOauth.disconnectConnect(store, gscInput));
			return;
		}
	}
	res.status(404).json({ error: 'Not found.' });
}

async function accountOpenRuns(db, email) {
	const snap = await db.collection('url_reviews').where('email', '==', email).limit(200).get();
	const records = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
	const file = reviewOffers.accountFile(records, email, Date.now(), { freeAccount: await hasFreeRuns(email) });
	return { records, open: new Set(file.runs.filter((run) => run.open).map((run) => run.id)) };
}

async function savedComparisons(db, email) {
	try {
		const snap = await db
			.collection('url_review_comparisons')
			.where('email', '==', email)
			.limit(reviewMulti.LISTED_MAX * 2)
			.get();
		return reviewMulti.listOf(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			email
		);
	} catch (error) {
		console.error('Saved comparisons did not load:', error);
		return [];
	}
}

async function savedBatches(db, email) {
	try {
		const snap = await db
			.collection(reviewBatch.COLLECTION)
			.where('email', '==', email)
			.limit(reviewBatch.LISTED_MAX * 2)
			.get();
		return reviewBatch.listOf(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			email
		);
	} catch (error) {
		console.error('Saved batches did not load:', error);
		return [];
	}
}

// A peer group's comparison (#2363), opened with no account from the link its outreach email carries.
async function openPeerGroup(req, res) {
	if (req.method !== 'POST') {
		res.status(405).json({ error: 'Use POST.' });
		return;
	}
	const body = req.body || {};
	const db = getFirestore();
	const id = reviewMulti.docId(body.id);
	const snap = id ? await db.collection(reviewPeers.COLLECTION).doc(id).get() : null;
	const doc = snap && snap.exists ? snap.data() || {} : null;
	const viewer = doc ? reviewPeers.viewerOf(doc, body.t) : '';
	if (!doc || !viewer) {
		res.status(404).json({ error: 'This comparison link is not valid.', code: 'comparisonNotSaved' });
		return;
	}
	const ids = (doc.ids || []).map((value) => reviewCompare.cleanId(value)).filter(Boolean);
	const snaps = ids.length ? await db.getAll(...ids.map((value) => db.collection('url_reviews').doc(value))) : [];
	const rows = {};
	snaps.forEach((row) => {
		if (row.exists) rows[row.id] = row.data();
	});
	res.status(200).json(reviewPeers.payloadOf(id, doc, rows, viewer));
}

async function accountBatchLimits(db, email, now) {
	const at = Number(now) || Date.now();
	const accountSnap = await db.collection('url_review_accounts').doc(email).get();
	const account = accountSnap.exists ? accountSnap.data() : null;
	const free = await hasFreeRuns(email);
	let passDetail = null;
	if (!free) {
		passDetail = reviewOffers.passFor(await passRowsFor(email), email, at);
	}
	const batchMax = reviewBatch.maxForAccount(account, passDetail, at);
	const agency = reviewAgency.agencyEligible(passDetail);
	return { account, batchMax, agency };
}

// Bulk URL review batches (#3737): create from a pasted/file list, patch each row, stop, open, list.
async function reviewBatchRoutes(req, res, pathName, db, signedIn) {
	const body = req.body || {};
	const email = signedIn.email;
	const limits = await accountBatchLimits(db, email);
	if (pathName.endsWith('/account/batch/parse')) {
		const parsed = reviewBatch.parseList(body.text, { leadUrl: body.leadUrl, max: limits.batchMax });
		if (!parsed.error) Object.assign(parsed, { batchMax: limits.batchMax, agency: limits.agency });
		res.status(parsed.error ? 400 : 200).json(parsed);
		return;
	}
	if (pathName.endsWith('/account/batch/limits')) {
		res.status(200).json({ ok: true, batchMax: limits.batchMax, agency: limits.agency });
		return;
	}
	if (pathName.endsWith('/account/batch/start')) {
		const parsed = reviewBatch.parseList(body.text, { leadUrl: body.leadUrl, max: limits.batchMax });
		if (parsed.error) {
			res.status(400).json(parsed);
			return;
		}
		// A free-runs address runs every review free (#3972), so its batch needs no pass; anyone else needs a run per URL.
		const free = await hasFreeRuns(email);
		const pass = free ? null : reviewOffers.passView(reviewOffers.passFor(await passRowsFor(email), email, Date.now()));
		const credit = free ? null : reviewBatch.creditProblem(pass && pass.runsLeft, parsed.urls.length);
		if (credit) {
			res.status(402).json(credit);
			return;
		}
		const saved = reviewBatch.savedRecord(email, parsed, {
			frameworks: body.frameworks,
			tools: body.tools,
			pages: body.pages,
			depth: body.depth,
			lang: body.lang || signedIn.lang,
			name: body.name || signedIn.name,
			leadFromReport: body.leadFromReport === true,
			leadReportId: body.leadReportId,
		});
		const ref = await db.collection(reviewBatch.COLLECTION).add(saved);
		res.status(200).json({
			ok: true,
			batch: reviewBatch.payloadOf(ref.id, saved, { batchMax: limits.batchMax }),
			batchMax: limits.batchMax,
			agency: limits.agency,
		});
		return;
	}
	if (pathName.endsWith('/account/batch/list')) {
		try {
			const snap = await db
				.collection(reviewBatch.COLLECTION)
				.where('email', '==', email)
				.limit(reviewBatch.LISTED_MAX * 2)
				.get();
			res.status(200).json({
				ok: true,
				batches: reviewBatch.listOf(
					snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
					email
				),
			});
		} catch (error) {
			console.error('Batch list failed:', error);
			res.status(200).json({ ok: true, batches: [] });
		}
		return;
	}
	const id = reviewBatch.docId(body.id);
	const snap = id ? await db.collection(reviewBatch.COLLECTION).doc(id).get() : null;
	const doc = snap && snap.exists ? snap.data() || {} : null;
	if (!doc || String(doc.email || '').toLowerCase() !== String(email).toLowerCase()) {
		res.status(404).json({ error: 'That batch is not saved under this account.', code: 'batchNotSaved' });
		return;
	}
	if (pathName.endsWith('/account/batch/open')) {
		const stuck = (doc.rows || []).some((row) => row.state === 'running');
		if (stuck && doc.status === 'running') {
			const next = reviewBatch.resetStuck(doc);
			await snap.ref.update({ rows: next.rows, status: next.status, hosts: next.hosts, updatedAt: next.updatedAt });
			res.status(200).json(reviewBatch.payloadOf(id, Object.assign({}, doc, next)));
			return;
		}
		res.status(200).json(reviewBatch.payloadOf(id, doc));
		return;
	}
	if (pathName.endsWith('/account/batch/row')) {
		const index = Number(body.index);
		const patch = {
			state: body.state,
			reviewId: body.reviewId,
			note: body.note,
			overall: body.overall,
		};
		Object.keys(patch).forEach((key) => {
			if (patch[key] === undefined) delete patch[key];
		});
		const next = reviewBatch.applyRow(doc, index, patch);
		if (next.error) {
			res.status(400).json(next);
			return;
		}
		const mailedAt = doc.mailedAt || '';
		const update = { rows: next.rows, status: next.status, hosts: next.hosts, updatedAt: next.updatedAt };
		if (reviewBatch.finished(update) && !mailedAt) {
			update.mailedAt = next.updatedAt;
			await snap.ref.update(update);
			const fresh = Object.assign({}, doc, update);
			await mailBatchFinished(id, fresh, { email, name: doc.name || signedIn.name, lang: doc.lang });
			res.status(200).json(reviewBatch.payloadOf(id, fresh));
			return;
		}
		await snap.ref.update(update);
		res.status(200).json(reviewBatch.payloadOf(id, Object.assign({}, doc, update)));
		return;
	}
	if (pathName.endsWith('/account/batch/stop')) {
		const next = reviewBatch.stopBatch(doc);
		const mailedAt = doc.mailedAt || '';
		const update = { rows: next.rows, status: next.status, hosts: next.hosts, updatedAt: next.updatedAt };
		if (!mailedAt) update.mailedAt = next.updatedAt;
		await snap.ref.update(update);
		const fresh = Object.assign({}, doc, update);
		if (!mailedAt) await mailBatchFinished(id, fresh, { email, name: doc.name || signedIn.name, lang: doc.lang });
		res.status(200).json(reviewBatch.payloadOf(id, fresh));
		return;
	}
	res.status(404).json({ error: 'Not found.' });
}

// A many-URL comparison: saved from the account page or the review page, opened, deleted, and printed to PDF.
async function reviewComparison(req, res, pathName, db, email) {
	const body = req.body || {};
	const { records, open } = await accountOpenRuns(db, email);
	if (pathName.endsWith('/account/comparison/save')) {
		const picked = reviewMulti.pickProblem(records, email, body.ids);
		if (picked.error) {
			res.status(400).json(picked);
			return;
		}
		const saved = reviewMulti.savedRecord(email, picked, body.from);
		const ref = await db.collection('url_review_comparisons').add(saved);
		await mailComparison(compareMail.savedNotice(ref.id, saved, records, { email, open }));
		res.status(200).json({ ok: true, id: ref.id });
		return;
	}
	const id = reviewMulti.docId(body.id);
	const snap = id ? await db.collection('url_review_comparisons').doc(id).get() : null;
	const doc = snap && snap.exists ? snap.data() || {} : null;
	if (!doc || String(doc.email || '').toLowerCase() !== String(email).toLowerCase()) {
		res.status(404).json({ error: 'That comparison is not saved under this account.', code: 'comparisonNotSaved' });
		return;
	}
	if (pathName.endsWith('/account/comparison/delete')) {
		await snap.ref.delete();
		res.status(200).json({ ok: true });
		return;
	}
	const made = reviewMulti.payloadOf(id, doc, records, (row) => open.has(row.id));
	if (pathName.endsWith('/account/comparison/open')) {
		res.status(200).json(made);
		return;
	}
	if (pathName.endsWith('/account/comparison/pdf')) {
		const problem = reviewMulti.pdfProblem(made, body.html);
		if (problem) {
			res.status(made.paid ? 400 : 402).json({ error: problem, paymentRequired: !made.paid });
			return;
		}
		const logos = await Promise.all(made.columns.map((col) => (col.icon ? urlReview.iconData(col.icon) : '')));
		const pdf = await printHtml(reviewMulti.withLogos(body.html, logos), PDF_STORED_MAX);
		const filename = reviewMulti.pdfName(made);
		const url =
			pdf && pdf.length > PDF_INLINE_MAX
				? await storePdf(pdf, filename).catch((error) => {
						console.error('Comparison PDF was not stored:', error && error.message);
						return '';
					})
				: '';
		if (!pdf || (pdf.length > PDF_INLINE_MAX && !url)) {
			res.status(503).json({ error: 'The PDF did not print. Try again in a moment, or use Print.' });
			return;
		}
		res.status(200).json(url ? { ok: true, url, filename } : { ok: true, pdf, filename });
		return;
	}
	res.status(404).json({ error: 'Not found.' });
}

function reviewHeaders(req, res) {
	res.set('Access-Control-Allow-Origin', reviewOrigin(req));
	res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
	res.set('Access-Control-Allow-Headers', 'Content-Type');
	res.set('Access-Control-Allow-Credentials', 'true');
	res.set('Cache-Control', 'no-store');
}

exports.reviewUrl = functions
	.runWith({ timeoutSeconds: 180, memory: '512MB', maxInstances: 20, secrets: SECRETS.reviewUrl })
	.https.onRequest(async (req, res) => {
		reviewHeaders(req, res);
		if (req.method === 'OPTIONS') {
			res.status(204).send('');
			return;
		}
		const pathName = String(req.path || '/');
		if (
			req.method === 'POST' &&
			(pathName.endsWith('/paypal-webhook/live') || pathName.endsWith('/paypal-webhook/sandbox'))
		) {
			await handlePayPalWebhook(req, res, pathName.endsWith('/sandbox') ? 'sandbox' : 'live');
			return;
		}
		if (
			req.method === 'POST' &&
			(pathName.endsWith('/stripe-webhook/live') || pathName.endsWith('/stripe-webhook/test'))
		) {
			await handleStripeWebhook(req, res, pathName.endsWith('/test') ? 'test' : 'live');
			return;
		}
		if (pathName.indexOf('/auth/') !== -1) {
			try {
				await reviewSignIn(req, res, pathName);
			} catch (error) {
				console.error('Review sign-in failed:', error);
				if (!res.headersSent) res.status(500).json({ error: 'Sign-in failed. Try again in a moment.' });
			}
			return;
		}
		if (pathName.endsWith('/peers/open')) {
			try {
				await openPeerGroup(req, res);
			} catch (error) {
				console.error('Peer comparison failed:', error);
				if (!res.headersSent) res.status(500).json({ error: 'The comparison did not load. Try again in a moment.' });
			}
			return;
		}
		if (pathName.indexOf('/account/') !== -1) {
			if (req.method === 'GET' && pathName.endsWith('/account/evidence/download')) {
				try {
					await reviewEvidenceDownloadGet(req, res);
				} catch (error) {
					console.error('Evidence download failed:', error);
					if (!res.headersSent) res.status(500).json({ error: 'The evidence PDF did not download.' });
				}
				return;
			}
			try {
				await reviewAccount(req, res, pathName);
			} catch (error) {
				console.error('Review account failed:', error);
				const failed = pathName.endsWith('/account/delete')
					? 'The account was not fully deleted. Try again in a moment.'
					: pathName.endsWith('/account/delete-runs')
						? 'The reviews were not all deleted. Try again in a moment.'
						: pathName.endsWith('/account/export')
							? 'Your data did not download. Try again in a moment.'
							: pathName.indexOf('/account/comparison/') !== -1
								? 'The comparison did not load. Try again in a moment.'
								: 'Your runs did not load. Try again in a moment.';
				if (!res.headersSent) res.status(500).json({ error: failed });
			}
			return;
		}
		const deskRoutes = [
			['/desk/failures/data', 'failures-data'],
			['/desk/threats/data', 'threats-data'],
			['/desk/threats', 'threats'],
			['/desk/map/data', 'map-data'],
			['/desk/data', 'data'],
			['/desk/pass', 'pass'],
			['/desk/free', 'free'],
			['/desk/watch-pilot/data', 'watch-pilot-data'],
			['/desk/watch-pilot', 'watch-pilot'],
			['/desk/rerun', 'rerun'],
			['/desk/unlist', 'unlist'],
			['/desk/notice', 'notice'],
			['/desk/proof', 'proof'],
			['/desk/fix', 'fix'],
			['/desk/finding-feedback/data', 'finding-feedback-data'],
			['/desk/fix-diff/indexnow', 'fix-diff-indexnow'],
			['/desk/fix-diff/rereview', 'fix-diff-rereview'],
			['/desk/fix-diff/data', 'fix-diff-data'],
			['/desk/fix-diff', 'fix-diff'],
		];
		const routed = deskRoutes.find(([part]) => pathName.indexOf(part) !== -1);
		const deskName = routed
			? routed[1]
			: pathName.endsWith('/desk/failures')
				? 'failures-page'
				: pathName === '/desk' || pathName.endsWith('/desk')
					? 'page'
					: '';
		if (deskName) {
			res.set('X-Robots-Tag', 'noindex');
			if (deskName === 'page' && req.method === 'GET') {
				res.set('Content-Type', 'text/html; charset=utf-8');
				res.status(200).send(reviewDesk.PAGE);
				return;
			}
			if (deskName === 'failures-page' && req.method === 'GET') {
				res.set('Content-Type', 'text/html; charset=utf-8');
				res.status(200).send(reviewDesk.FAILURES_PAGE);
				return;
			}
			const presented = String(req.get('authorization') || '');
			const bearer = presented.toLowerCase().startsWith('bearer ') ? presented.slice(7).trim() : '';
			let operator = null;
			if (bearer) {
				try {
					operator = await reviewDesk.verifyOperator(bearer);
				} catch (error) {
					operator = null;
				}
			}
			if (!operator) {
				res
					.status(bearer ? 403 : 401)
					.json({ error: bearer ? 'This account cannot open the desk.' : 'Sign in with the operator account.' });
				return;
			}
			if (deskName === 'threats-data' && req.method === 'GET') {
				try {
					const out = await reviewThreats.readThreats(getFirestore(), req.query || {});
					res.status(200).json(out);
				} catch (error) {
					console.error('Desk threats read failed:', error);
					res.status(500).json({ error: 'Could not read the threat list.' });
				}
				return;
			}
			if (deskName === 'threats' && req.method === 'POST') {
				const body = req.body || {};
				if (body.action === 'backfill') {
					const out = await reviewThreats.backfillFromReviews(getFirestore(), { limit: body.limit || 200 });
					res.status(200).json(Object.assign({ ok: true }, out));
					return;
				}
				const out = await reviewThreats.updateThreat(getFirestore(), body, operator);
				res.status(out.status || 200).json(out.ok ? out : { error: out.error });
				return;
			}
			if (deskName === 'map-data' && req.method === 'GET') {
				try {
					const stamp = (value) => (value && value.toDate ? value.toDate().toISOString() : value);
					const readReviews = async () => {
						const rows = [];
						for await (const doc of getFirestore().collection('url_reviews').limit(400).stream()) {
							const d = doc.data() || {};
							const rep = d.report && typeof d.report === 'object' ? d.report : null;
							rows.push({
								id: doc.id,
								createdAt: stamp(d.createdAt),
								host: d.host || '',
								requestedUrl: d.requestedUrl || '',
								hostIp: d.hostIp || '',
								hostingCountry: d.hostingCountry || '',
								report: rep
									? {
											id: rep.id || doc.id,
											host: rep.host || '',
											finalUrl: rep.finalUrl || '',
											fetchedAt: rep.fetchedAt || '',
											targeted: rep.targeted ? { hosting: rep.targeted.hosting || null } : null,
											insights:
												rep.insights && rep.insights.score ? { score: { overall: rep.insights.score.overall } } : null,
										}
									: null,
							});
						}
						return rows;
					};
					const [threatOut, reviewRows] = await Promise.all([
						reviewThreats.readThreats(getFirestore(), { limit: 1000 }),
						readReviews(),
					]);
					res.status(200).json(reviewMap.buildDeskMapData(threatOut.items, reviewRows, req.query || {}));
				} catch (error) {
					console.error('Desk map data failed:', error);
					res.status(500).json({ error: 'Could not load map data.' });
				}
				return;
			}
			if (deskName === 'data' && req.method === 'GET') {
				const stamp = (value) => (value && value.toDate ? value.toDate().toISOString() : value);
				const readRecords = async () => {
					const rows = [];
					for await (const doc of getFirestore().collection('url_reviews').limit(400).stream()) {
						const data = doc.data() || {};
						rows.push(reviewDesk.deskRecord(Object.assign({ id: doc.id }, data, { createdAt: stamp(data.createdAt) })));
					}
					return rows;
				};
				const [records, alertSnap, freeSnap, noteSnap, rerunSnap, unlistedSnap, noticeSnap, proofSnap, fixRows] =
					await Promise.all([
						readRecords(),
						getFirestore().collection('url_review_alerts').limit(80).get(),
						getFirestore().collection('url_review_free_runs').limit(200).get(),
						getFirestore().collection('url_review_notes').limit(1000).get(),
						getFirestore().collection('url_review_reruns').orderBy('at', 'desc').limit(30).get(),
						getFirestore().collection('url_review_unlisted').get(),
						getFirestore().collection('url_review_owner_notices').where('status', '==', 'pending').limit(100).get(),
						getFirestore().collection(ownerProofs.COLLECTION).limit(200).get(),
						fixRequests.deskRows(getFirestore()).catch((error) => {
							console.error('Fix requests read failed:', error);
							return [];
						}),
					]);
				const ownerProofList = proofSnap.docs
					.map((doc) => ownerProofs.publicRow(doc.id, doc.data() || {}))
					.sort((a, b) => String(b.at).localeCompare(String(a.at)));
				const ownerNotices = noticeSnap.docs
					.map((doc) => Object.assign({ domain: doc.id }, doc.data()))
					.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
				const alerts = alertSnap.docs.map((doc) => {
					const data = doc.data() || {};
					return Object.assign({ id: doc.id }, data, { at: stamp(data.at) });
				});
				const freeRuns = freeSnap.docs.map((doc) => {
					const data = doc.data() || {};
					return { email: doc.id, note: data.note || '', at: stamp(data.at) };
				});
				const notes = noteSnap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
				const reruns = reviewDesk.rerunRows(rerunSnap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())));
				res.status(200).json(
					Object.assign(
						reviewDesk.snapshot(
							records,
							alerts,
							[],
							notes,
							unlistedSnap.docs.map((doc) => doc.id)
						),
						{
							freeRuns,
							reruns,
							ownerNotices,
							ownerProofs: ownerProofList,
							fixRequests: fixRows,
						}
					)
				);
				return;
			}
			if (deskName === 'fix' && req.method === 'POST') {
				await fixRequests.deskUpdate(req, res, operator, fixDeps());
				return;
			}
			if (deskName === 'finding-feedback-data' && req.method === 'GET') {
				try {
					const out = await findingFeedbackRollup.readRollup(getFirestore(), req.query || {});
					res.status(200).json(out);
				} catch (error) {
					console.error('Desk finding-feedback rollup failed:', error);
					res.status(500).json({ error: 'Could not read finding feedback rollup.' });
				}
				return;
			}
			if (deskName === 'fix-diff-data' && req.method === 'GET') {
				try {
					const db = getFirestore();
					const items = await fixDiffDesk.deskRows(db, {
						enrich: true,
						env: process.env,
						fixRequestForPack: (firestore, packId) => fixDiffDesk.findRereviewForPack(firestore, packId),
					});
					res.status(200).json({ summary: fixDiffDesk.summarize(items), items });
				} catch (error) {
					console.error('Desk fix-diff read failed:', error);
					res.status(500).json({ error: 'Could not read fix packs.' });
				}
				return;
			}
			if (deskName === 'fix-diff-indexnow' && req.method === 'POST') {
				await indexnowDeskWire.handleFixDiffIndexNow(req, res, operator, {
					db: getFirestore(),
					fetch,
					env: process.env,
					nowMs: Date.now(),
				});
				return;
			}
			if (deskName === 'fix-diff-rereview' && req.method === 'POST') {
				await fixDiffDesk.deskQueueRereview(req, res, operator, {
					db: getFirestore(),
					nowMs: Date.now(),
					env: process.env,
				});
				return;
			}
			if (deskName === 'fix-diff' && req.method === 'POST') {
				await fixDiffDesk.deskDecide(req, res, operator, {
					db: getFirestore(),
					nowMs: Date.now(),
					env: process.env,
				});
				return;
			}
			if (deskName === 'proof' && req.method === 'POST') {
				const body = req.body || {};
				const ref = (id) => getFirestore().collection(ownerProofs.COLLECTION).doc(id);
				if (body.on === false) {
					const id = String(body.id || '')
						.replace(/[^a-z0-9-]/g, '')
						.slice(0, 60);
					if (!id) {
						res.status(400).json({ error: 'Which proof?' });
						return;
					}
					const gone = await ref(id).get();
					await ref(id).delete();
					if (gone.exists) {
						const was = gone.data() || {};
						await verifyAudit.appendAudit(getFirestore(), {
							event: 'revoked',
							method: was.kind === 'operator' ? 'operator' : was.how === 'meta' ? 'meta' : 'dns',
							source: 'desk',
							host: was.host,
							email: was.email,
							by: operator,
						});
					}
					res.status(200).json({ ok: true, id, on: false });
					return;
				}
				const row = ownerProofs.operatorRecord({ email: body.email, host: body.host, by: operator });
				if (!row.email || !row.host) {
					res.status(400).json({ error: "Enter the account email and the site's host." });
					return;
				}
				const id = ownerProofs.docId('operator', row.email, row.host);
				await ref(id).set(row);
				await verifyAudit.appendAudit(getFirestore(), {
					event: 'verified',
					method: 'operator',
					source: 'desk',
					host: row.host,
					email: row.email,
					by: operator,
				});
				res.status(200).json({ ok: true, proof: ownerProofs.publicRow(id, row) });
				return;
			}
			if (deskName === 'notice' && req.method === 'POST') {
				const out = await decideOwnerNotice(
					req.body && req.body.domain,
					req.body && req.body.send === true,
					req.body && req.body.email,
					operator
				);
				if (out.error) res.status(409).json({ error: out.error });
				else res.status(200).json({ ok: true, status: out.status });
				return;
			}
			if (deskName === 'failures-data' && req.method === 'GET') {
				const db = getFirestore();
				const id = String(req.query.id || '')
					.replace(/[^A-Za-z0-9_.:-]/g, '')
					.slice(0, 60);
				if (id) {
					const snap = await db.collection('url_review_failures').doc(id).get();
					if (!snap.exists) {
						res.status(404).json({ error: 'That failure is not saved.' });
						return;
					}
					const data = Object.assign({ id }, snap.data());
					const rerunId = data.rerun && data.rerun.id ? String(data.rerun.id) : '';
					const rerun = rerunId ? await db.collection('url_review_reruns').doc(rerunId).get() : null;
					res
						.status(200)
						.json(
							reviewFailures.failureDetail(
								data,
								rerun && rerun.exists ? Object.assign({ id: rerunId }, rerun.data()) : null
							)
						);
					return;
				}
				const since = new Date(Date.now() - reviewFailures.KEEP_DAYS * 86400000).toISOString();
				const [failSnap, bugSnap] = await Promise.all([
					db
						.collection('url_review_failures')
						.where('at', '>=', since)
						.orderBy('at', 'desc')
						.select(...reviewFailures.SUMMARY_FIELDS)
						.limit(500)
						.get(),
					db.collection('url_review_failure_bugs').get(),
				]);
				res.status(200).json({
					failures: failSnap.docs.map((doc) => reviewFailures.failureRow(Object.assign({ id: doc.id }, doc.data()))),
					bugs: bugSnap.docs
						.map((doc) => Object.assign({ key: doc.id }, doc.data()))
						.filter((bug) => bug.issue)
						.sort((a, b) => b.issue - a.issue)
						.map((bug) => ({
							key: bug.key,
							issue: bug.issue,
							url: bug.url || '',
							title: bug.title || '',
							cause: bug.cause || '',
							runs: bug.runs || 0,
							hosts: (bug.hosts || []).slice(0, 12),
							lastAt: bug.lastAt || '',
							closedAt: bug.closedAt || '',
						})),
					fixes: reviewFailures.FIXES,
				});
				return;
			}
			if (deskName === 'rerun' && req.method === 'POST') {
				const id = String((req.body && req.body.id) || '')
					.replace(/[^A-Za-z0-9]/g, '')
					.slice(0, 40);
				const out = await releaseHeldRerun(id, req.body && req.body.send === true, operator);
				if (!out) {
					res.status(409).json({ error: 'That re-run is not waiting for a decision.' });
					return;
				}
				res.status(200).json(Object.assign({ ok: true }, out));
				return;
			}
			if (deskName === 'unlist' && req.method === 'POST') {
				const host = reviewPublish.bare(req.body && req.body.host);
				if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || host.length > 200) {
					res.status(400).json({ error: 'That is not a host name.' });
					return;
				}
				await getFirestore()
					.collection('url_review_unlisted')
					.doc(host)
					.set({ at: new Date().toISOString(), by: operator, from: 'desk' });
				res.status(200).json({ ok: true, host });
				return;
			}
			if (deskName === 'free' && req.method === 'POST') {
				const key = freeRunKey(req.body && req.body.email);
				if (!key) {
					res.status(400).json({ error: 'That address is missing.' });
					return;
				}
				const ref = getFirestore().collection('url_review_free_runs').doc(key);
				if (req.body && req.body.on === false) {
					await ref.delete();
				} else {
					await ref.set({
						note: String((req.body && req.body.note) || '')
							.trim()
							.slice(0, 120),
						at: FieldValue.serverTimestamp(),
						by: operator,
					});
				}
				res.status(200).json({ ok: true, email: key, on: !(req.body && req.body.on === false) });
				return;
			}
			if (deskName === 'watch-pilot-data' && req.method === 'GET') {
				try {
					const now = Date.now();
					const rows = (await readWatchPilots(getFirestore(), now)).map((row) =>
						Object.assign({}, row, {
							activateDefaults: row.pilot ? null : watchSchedule.pilotDeskActivateDefaults(row),
						})
					);
					res.status(200).json({
						now: new Date(now).toISOString(),
						counts: {
							waitlisted: rows.filter((r) => r.status === 'waitlisted').length,
							invited: rows.filter((r) => r.status === 'invited').length,
							active: rows.filter((r) => r.pilot).length,
						},
						reminders: watchSchedule.pilotsNeedingReminder(rows, now, { windows: [7, 1] }).length,
						rows,
					});
				} catch (error) {
					console.error('Desk watch pilot read failed:', error);
					res.status(500).json({ error: 'Could not read the watch pilot list.' });
				}
				return;
			}
			if (deskName === 'watch-pilot' && req.method === 'POST') {
				// Concierge 30-day watch pilot (#4802): raises per-account cap; no Stripe.
				const input = watchSchedule.cleanPilotActivate(req.body);
				if (!input.ok) {
					res.status(400).json({ error: input.error });
					return;
				}
				const patch = watchSchedule.pilotActivatePatch(input, Date.now());
				const accountRef = getFirestore().collection('url_review_accounts').doc(input.email);
				const accountWrite = Object.assign({}, patch.account);
				(patch.clear || []).forEach((key) => {
					accountWrite[key] = FieldValue.delete();
				});
				accountWrite.watchPilotBy = operator;
				accountWrite.watchPilotNote = String((req.body && req.body.note) || '')
					.trim()
					.slice(0, 120);
				await accountRef.set(accountWrite, { merge: true });
				const interestId = require('crypto')
					.createHash('sha256')
					.update(input.email)
					.digest('hex')
					.slice(0, 32);
				await getFirestore()
					.collection(watchSchedule.INTEREST_COLLECTION)
					.doc(interestId)
					.set(Object.assign({ email: input.email }, patch.interest), { merge: true });
				if (input.on) {
					try {
						const gate = watchMailIdem.cronGate({ env: process.env, email: input.email });
						if (gate.ok) {
							// Language the owner picked on the waitlist (#4824); the desk request may override it.
							const interestSnap = await getFirestore()
								.collection(watchSchedule.INTEREST_COLLECTION)
								.doc(interestId)
								.get();
							const pilotLang = customerMail.langOf(
								(req.body && req.body.lang) || (interestSnap.exists && interestSnap.data().lang) || 'en'
							);
							const stopUrl = await stopLinkFor(input.email, pilotLang);
							const mail = customerMail.watchPilotActiveMail({
								email: input.email,
								lang: pilotLang,
								cap: input.watchSiteLimit,
								cadenceAllow: input.cadenceAllow,
								expiresAt: patch.expiresAt,
								stopUrl,
							});
							await sendAskerMail(input.email, mail, stopUrl, 'url-review-watch-pilot-active');
						}
					} catch (error) {
						console.error('Watch pilot active mail failed:', error);
					}
				}
				res.status(200).json({
					ok: true,
					email: input.email,
					on: input.on,
					cap: input.on ? input.watchSiteLimit : watchSchedule.MAX_PER_OWNER,
					expiresAt: patch.expiresAt || '',
				});
				return;
			}
			if (deskName === 'pass' && req.method === 'POST') {
				const email = String((req.body && req.body.email) || '')
					.trim()
					.toLowerCase();
				const offers = require('./url-review-offers');
				const chosen = offers.planById((req.body && req.body.plan) || 'freelancer');
				if (!email || email.indexOf('@') === -1) {
					res.status(400).json({ error: 'That address is missing.' });
					return;
				}
				const until = new Date(Date.now() + chosen.days * 24 * 60 * 60 * 1000).toISOString();
				const record = {
					status: 'monthly-pass',
					email,
					plan: chosen.id,
					priceUsd: chosen.usd,
					paid: false,
					localPass: true,
					paidUntil: until,
					createdAt: new Date().toISOString(),
					expireAt: urlReview.paymentExpireAt(),
				};
				await getFirestore().collection('url_reviews').add(record);
				await rememberReview('monthly', record);
				res.status(200).json({ ok: true, paidUntil: until, charged: false });
				return;
			}
			res.status(405).json({ error: 'Use the desk sign-in.' });
			return;
		}
		const publishKeyOk = () => {
			const key = process.env.PUBLISH_KEY || '';
			const given = String(req.get('x-publish-key') || '');
			return !!key && given.length === key.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
		};
		// The Live Report countries Carlos chose in Jarvis (#3009), for the daily job's scripts/live-report-countries.js --decisions.
		if (req.method === 'GET' && pathName.indexOf('/country-decisions') !== -1) {
			if (!publishKeyOk()) {
				res.status(403).json({ error: 'Not allowed.' });
				return;
			}
			try {
				const snap = await getFirestore().collection('jarvis_settings').doc('live_report_countries').get();
				const data = snap.exists ? snap.data() : {};
				res.status(200).json({ decisions: data.decisions || {}, skipped: data.skipped || {} });
			} catch (error) {
				console.error('Country decisions failed:', error);
				res.status(503).json({ error: 'The decisions are not available right now.' });
			}
			return;
		}
		if (req.method === 'GET' && /\/live-reports\/index\.json$/.test(pathName)) {
			const scrape = await scrapeGuard.takeAnonRead(getFirestore(), reviewClientIp(req), {
				kind: 'live-index',
				env: process.env,
			});
			if (!scrape.ok) {
				res.set('Retry-After', String(scrape.retryAfterSec || 60));
				res.status(429).json({
					error: scrapeGuard.throttleMessage(scrape.retryAfterSec),
					code: scrape.code || 'scrape-throttle',
				});
				return;
			}
			try {
				const index = await liveReportIndex();
				res.status(200).json(index || { reports: [] });
			} catch (error) {
				console.error('Live reports index failed:', error);
				res.status(503).json({ error: 'The Live Reports index is not available right now.' });
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/publishable') !== -1) {
			if (!publishKeyOk()) {
				res.status(403).json({ error: 'Not allowed.' });
				return;
			}
			const since = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(String(req.query.since || ''))
				? String(req.query.since)
				: new Date(Date.now() - 864e5).toISOString();
			// Whole reports are large: 500 of them went over the 512 MiB (#2038), so the caller pages with since=until.
			const limit = Math.min(200, Math.max(20, Number(req.query.limit) || 100));
			try {
				const [reviewSnap, unlistedSnap, rivalSnap] = await Promise.all([
					getFirestore()
						.collection('url_reviews')
						.where('createdAt', '>', since)
						.orderBy('createdAt')
						.limit(limit)
						.get(),
					getFirestore().collection('url_review_unlisted').get(),
					getFirestore()
						.collection('url_review_rivals')
						.where('createdAt', '>', since)
						.orderBy('createdAt')
						.limit(50)
						.get(),
				]);
				const unlisted = unlistedSnap.docs.map((doc) => doc.id);
				const records = reviewSnap.docs.map((doc) => doc.data());
				const picked = reviewPublish.selectPublishable(records, unlisted);
				const until = records.length ? records[records.length - 1].createdAt : since;
				const comparisons = reviewPublish
					.publicComparisons(
						rivalSnap.docs.map((doc) => doc.data()),
						unlisted
					)
					.filter((row) => !rivals.shady(row.host))
					.map((row) => Object.assign(row, { rivals: row.rivals.filter((rival) => !rivals.shady(rival.host)) }))
					.filter((row) => row.rivals.length);
				res
					.status(200)
					.json({
						since,
						until,
						read: records.length,
						held: picked.held,
						unlisted,
						reports: picked.reports,
						comparisons,
					});
			} catch (error) {
				console.error('Publishable reviews failed:', error);
				res.status(503).json({ error: 'The reviews are not available right now.' });
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/paths') !== -1) {
			try {
				const data = await urlReview.sitePaths(req.query.host);
				res.set('Cache-Control', 'public, max-age=3600');
				res.status(200).json({ host: data.host, paths: data.paths });
			} catch (error) {
				if (error && error.code === 'BAD_HOST') {
					res.status(400).json({ error: error.message, paths: [] });
					return;
				}
				console.error('Review paths failed:', error);
				res.status(200).json({ paths: [] });
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/stats') !== -1) {
			try {
				const data = await reviewTotals();
				res.set('Cache-Control', 'public, max-age=60');
				res.status(200).json({ pages: Number(data.pages) || 0, reviews: Number(data.reviews) || 0 });
			} catch (error) {
				console.error('Review totals failed:', error);
				res.status(503).json({ error: 'The totals are not available right now.' });
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/threats/global') !== -1) {
			try {
				const payload = await reviewMap.loadGlobalMapPayload({
					storage: getStorage(),
					query: req.query || {},
				});
				res.set('Cache-Control', 'public, max-age=120');
				res.status(200).json(payload);
			} catch (error) {
				console.error('Global map feed failed:', error);
				res.status(200).json(reviewMap.buildGlobalMapPayload(null, req.query || {}));
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/news') !== -1) {
			try {
				const news = await newsWire.loadNews({
					country: req.query.country,
					lang: req.query.lang,
					city: req.query.city,
				});
				res.status(200).json(news);
			} catch (error) {
				res.status(200).json({ country: '', lang: 'en', items: [] });
			}
			return;
		}
		if (pathName.indexOf('/notes/stop') !== -1) {
			res.set('X-Robots-Tag', 'noindex');
			res.set('Content-Type', 'text/html; charset=utf-8');
			const token = String(req.query.t || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const linkSnap =
				token.length === 32 ? await getFirestore().collection('url_review_stop_links').doc(token).get() : null;
			const link = linkSnap && linkSnap.exists ? linkSnap.data() : null;
			if (!link || !link.email) {
				res.status(404).send(customerMail.stopPage('en', 'gone'));
				return;
			}
			if (req.method !== 'POST') {
				res.status(200).send(customerMail.stopPage(link.lang, 'ask'));
				return;
			}
			await getFirestore().collection('url_review_notes').add({
				status: 'follow-stop',
				email: link.email,
				via: 'link',
				createdAt: new Date().toISOString(),
			});
			await rememberReview('follow-stop', { status: 'follow-stop', email: link.email });
			res.status(200).send(customerMail.stopPage(link.lang, 'done', link.email));
			return;
		}
		if (pathName.endsWith('/finding-feedback')) {
			// Signed-in report page: mark one finding not accurate, helpful, won't fix or muted (#4694). Keeps the rule id,
			// the feedback type and a hash of the host; never the email or the URL.
			if (req.method !== 'POST') {
				res.status(405).json({ error: 'POST only.' });
				return;
			}
			try {
				const confidence = require('./url-review-confidence');
				const db = getFirestore();
				const body = req.body || {};
				const signedIn = await reviewAuth.checkSession(
					reviewAuth.firestoreStore(db),
					Object.assign({}, body, { touch: false })
				);
				if (!signedIn || !signedIn.email) {
					res.status(401).json({ error: 'Sign in to send feedback on a finding.' });
					return;
				}
				const reviewId = String(body.reportId || body.reviewId || '')
					.replace(/[^A-Za-z0-9]/g, '')
					.slice(0, 40);
				const parsed = confidence.readFeedback(body);
				if (!reviewId || !parsed) {
					res.status(400).json({ error: 'Pick a finding and a feedback type.' });
					return;
				}
				const reviewSnap = await db.collection('url_reviews').doc(reviewId).get();
				const review = reviewSnap.exists ? reviewSnap.data() : null;
				if (!review || String(review.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
					res.status(403).json({ error: 'Only the account that ran this review can send feedback on it.' });
					return;
				}
				const insights = (review.report && review.report.insights) || {};
				const finding = (insights.findings || []).find((item) => item && item.key === parsed.ruleId);
				if (!finding) {
					res.status(400).json({ error: 'That finding is not in this review.' });
					return;
				}
				const host = (review.report && review.report.host) || review.host;
				const row = confidence.recordFrom(parsed, {
					host,
					confidence: finding.confidence,
					lang: body.lang || review.lang,
					email: signedIn.email,
				});
				const docId = confidence.docIdForStore(parsed, { reviewId, host, email: signedIn.email });
				if (!docId) {
					res.status(400).json({ error: 'Pick a finding and a feedback type.' });
					return;
				}
				await db.collection('url_review_finding_feedback').doc(docId).set(row);
				res.status(200).json({ ok: true, rule_id: row.rule_id, feedback_type: row.feedback_type });
			} catch (error) {
				console.error('Finding feedback failed:', error);
				res.status(500).json({ error: 'Feedback did not save. Try again in a moment.' });
			}
			return;
		}
		if (pathName.indexOf('/csat/session') !== -1) {
			// Signed-in report page submit (#3556).
			if (req.method !== 'POST') {
				res.status(405).json({ error: 'POST only.' });
				return;
			}
			try {
				const csat = require('./url-review-csat');
				const db = getFirestore();
				const body = req.body || {};
				const signedIn = await reviewAuth.checkSession(
					reviewAuth.firestoreStore(db),
					Object.assign({}, body, { touch: false })
				);
				if (!signedIn || !signedIn.email) {
					res.status(401).json({ error: 'Sign in to rate this review.' });
					return;
				}
				const reviewId = String(body.reportId || body.reviewId || '')
					.replace(/[^A-Za-z0-9]/g, '')
					.slice(0, 40);
				if (!reviewId) {
					res.status(400).json({ error: 'Missing report.' });
					return;
				}
				const reviewSnap = await db.collection('url_reviews').doc(reviewId).get();
				const review = reviewSnap.exists ? reviewSnap.data() : null;
				if (!review || String(review.email || '').toLowerCase() !== String(signedIn.email).toLowerCase()) {
					res.status(403).json({ error: 'Only the account that ran this review can rate it.' });
					return;
				}
				const submitted = csat.readSubmit(body);
				if (!csat.isComplete(submitted)) {
					res.status(400).json({ error: 'Pick a run rating (1–5) and an NPS (0–10).' });
					return;
				}
				const prior = await db.collection('url_review_csat').where('reviewId', '==', reviewId).limit(1).get();
				if (!prior.empty) {
					res.status(200).json({ ok: true, already: true });
					return;
				}
				let host = String(review.host || '').trim();
				if (!host && review.url) {
					try {
						host = new URL(review.url).hostname;
					} catch (error) {
						host = '';
					}
				}
				const row = csat.recordFrom(submitted, {
					reviewId,
					email: signedIn.email,
					host,
					lang: review.lang || body.lang,
					via: 'session',
				});
				const ref = await db.collection('url_review_csat').add(row);
				const urls = csat.thanksUrls(row.lang, host, reviewId);
				res.status(200).json({ ok: true, id: ref.id, low: row.low, bookUrl: urls.bookUrl, rerunUrl: urls.rerunUrl });
			} catch (error) {
				console.error('CSAT session failed:', error);
				res.status(500).json({ error: 'Feedback did not save. Try again in a moment.' });
			}
			return;
		}
		if (pathName.indexOf('/csat') !== -1) {
			res.set('X-Robots-Tag', 'noindex');
			res.set('Content-Type', 'text/html; charset=utf-8');
			const csat = require('./url-review-csat');
			const token = String(req.query.t || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const db = getFirestore();
			const linkRef = token.length === 32 ? db.collection('url_review_csat_links').doc(token) : null;
			const linkSnap = linkRef ? await linkRef.get() : null;
			const link = linkSnap && linkSnap.exists ? linkSnap.data() : null;
			if (!link || !link.email || !link.reviewId) {
				res.status(404).send(csat.csatPage('en', 'gone'));
				return;
			}
			const lang = csat.langOf(link.lang);
			const host = String(link.host || '').trim() || 'your site';
			const urls = csat.thanksUrls(lang, host, link.reviewId);
			if (link.usedAt) {
				res.status(200).send(csat.csatPage(lang, 'used', { host }));
				return;
			}
			const preset = csat.parseRating(req.query.rating);
			if (req.method !== 'POST') {
				res.status(200).send(csat.csatPage(lang, 'ask', { host, rating: preset || undefined }));
				return;
			}
			let form = req.body && typeof req.body === 'object' ? req.body : {};
			if (
				!form.rating &&
				form.nps == null &&
				!form.comment &&
				req.rawBody &&
				req.rawBody.length &&
				req.rawBody.length < 2e5
			) {
				try {
					const params = new URLSearchParams(String(req.rawBody));
					form = {
						rating: params.get('rating'),
						nps: params.get('nps'),
						comment: params.get('comment'),
						quote: params.get('quote'),
					};
				} catch (error) {
					/* keep form */
				}
			}
			const submitted = csat.readSubmit(form);
			if (!csat.isComplete(submitted)) {
				res.status(400).send(
					csat.csatPage(lang, 'bad', {
						host,
						rating: submitted.rating || preset || undefined,
						nps: submitted.nps >= 0 ? submitted.nps : undefined,
						comment: submitted.comment,
						quoteOk: submitted.quoteOk,
					})
				);
				return;
			}
			const claimed = await db.runTransaction(async (tx) => {
				const fresh = await tx.get(linkRef);
				const row = fresh.exists ? fresh.data() : null;
				if (!row || row.usedAt) return false;
				tx.set(
					linkRef,
					{ usedAt: new Date().toISOString(), rating: submitted.rating, nps: submitted.nps },
					{ merge: true }
				);
				return true;
			});
			if (!claimed) {
				res.status(200).send(csat.csatPage(lang, 'used', { host }));
				return;
			}
			const saved = csat.recordFrom(submitted, {
				reviewId: link.reviewId,
				email: link.email,
				host,
				lang,
				via: 'email-link',
			});
			await db.collection('url_review_csat').add(saved);
			res.status(200).send(csat.csatPage(lang, 'thanks', Object.assign({ host, low: saved.low }, urls)));
			return;
		}
		if (pathName.indexOf('/owner') !== -1) {
			res.set('X-Robots-Tag', 'noindex');
			res.set('Content-Type', 'text/html; charset=utf-8');
			const db = getFirestore();
			const token = String(req.query.t || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const action = ['claim', 'unlist', 'stop'].indexOf(String(req.query.do || '')) === -1 ? '' : String(req.query.do);
			const ref = token.length === 32 ? db.collection('url_review_owner_links').doc(token) : null;
			const linkSnap = ref ? await ref.get() : null;
			const link = linkSnap && linkSnap.exists ? linkSnap.data() : null;
			if (!link || !action) {
				res.status(404).send(ownerMail.ownerPage('en', 'gone'));
				return;
			}
			if (req.method !== 'POST') {
				res.status(200).send(ownerMail.ownerPage(link.lang, action, link));
				return;
			}
			const at = new Date().toISOString();
			if (action === 'unlist') {
				await db.collection('url_review_unlisted').doc(link.host).set({ at, via: 'owner-notice', domain: link.domain });
				await db.collection('url_review_owner_notices').doc(link.domain).set({ unlistedAt: at }, { merge: true });
				res.status(200).send(ownerMail.ownerPage(link.lang, 'unlisted', link));
				return;
			}
			if (action === 'stop') {
				await Promise.all(
					[link.email, '@' + link.domain].map((key) =>
						db.collection('url_review_owner_stops').doc(key).set({ at, via: 'link', domain: link.domain })
					)
				);
				res.status(200).send(ownerMail.ownerPage(link.lang, 'stopped', link));
				return;
			}
			const email = String((req.body && req.body.email) || '')
				.trim()
				.toLowerCase()
				.slice(0, 200);
			if (!urlReview.emailSyntax(email) || !urlReview.mailboxMatchesHost(email, link.host)) {
				res.status(400).send(ownerMail.ownerPage(link.lang, 'claim', Object.assign({}, link, { wrong: true })));
				return;
			}
			if ((Number(link.claims) || 0) >= 3) {
				res.status(429).send(ownerMail.ownerPage(link.lang, 'claim-limit', link));
				return;
			}
			const reviewSnap = await db
				.collection('url_reviews')
				.doc(String(link.reviewId || '-'))
				.get();
			const review = reviewSnap.exists ? reviewSnap.data() : null;
			if (!review || !review.report) {
				res.status(410).send(ownerMail.ownerPage(link.lang, 'gone'));
				return;
			}
			// A copy under a new id, so a paid unlock by the asker does not open it and the owner's own unlock is theirs.
			const id = crypto.randomBytes(9).toString('hex');
			const report = Object.assign({}, review.report, { id });
			delete report.history;
			const copy = {
				id,
				status: 'owner-claim',
				email,
				reasonCode: 'own',
				frameworks: review.frameworks || [],
				claimedFrom: link.reviewId,
				lang: link.lang,
				createdAt: at,
				retainUntil: keepUntil().toISOString(),
				expireAt: keepUntil(),
				report,
			};
			await db.collection('url_reviews').doc(id).set(copy);
			await ref.update({ claims: FieldValue.increment(1), claimedAt: at });
			const face = mailFace.faceOf(link.lang);
			const pdf = await reportPdfFor(copy, { face });
			const mail = customerMail.reportMail(copy, {
				lang: link.lang,
				attached: !!pdf,
				why: ownerMail.claimWhy(link.lang, link.host),
				face,
			});
			await sendReportMail(
				id,
				() => sendFaceMail(link.lang, email, mail, '', 'url-review-owner-claim', pdf ? [pdf] : []),
				!!pdf
			);
			res.status(200).send(ownerMail.ownerPage(link.lang, 'claimed', Object.assign({}, link, { email })));
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/visit')) {
			if (!REVIEW_ORIGINS.has(String(req.get('origin') || ''))) {
				res.status(403).json({ error: 'This page cannot note a visit.' });
				return;
			}
			let result = { ok: true };
			try {
				result = await reviewVisits.note(reviewAuth.firestoreStore(getFirestore()), req.body || {});
			} catch (error) {
				console.error('URL review visit note failed:', error);
			}
			res.status(result.ok ? 204 : 401).send('');
			return;
		}
		if (req.method === 'POST' && pathName.indexOf('/opened') !== -1) {
			const originHeader = String(req.get('origin') || '');
			if (!REVIEW_ORIGINS.has(originHeader)) {
				res.status(403).json({ error: 'This page cannot note an open.' });
				return;
			}
			try {
				await noteReviewOpen(req);
			} catch (error) {
				console.error('URL review open note failed:', error);
			}
			res.status(204).send('');
			return;
		}
		if (req.method === 'POST' && (pathName.endsWith('/review/run/sample') || pathName.endsWith('/review/run/status'))) {
		const body = req.body || {};
		const db = getFirestore();
		const id = String(body.id || '').replace(/[^a-f0-9]/g, '').slice(0, 32);
		const snap = id ? await db.collection('url_reviews').doc(id).get() : null;
		const row = snap && snap.exists ? snap.data() || {} : null;
		const access = await reviewAuth.runAccess(reviewAuth.firestoreStore(db), body, row);
		if (!access.ok) {
			res.status(access.status).json({ error: access.error, code: access.code || '', signIn: !!access.signIn });
			return;
		}
		const now = Date.now();
		try {
			if (pathName.endsWith('/sample')) {
				const started = await cube.startSample(db, { reviewId: id, host: row.report.host, email: access.email }, now);
				if (started.used) {
					res.status(429).json({ error: 'The free sample for this site already ran today.', code: 'sample-used', next: started.next });
					return;
				}
			}
			res.status(200).json({ run: await cube.latestFor(db, id), sample: await cube.sampleState(db, row.report.host, now), size: cube.SAMPLE_SIZE });
		} catch (error) {
			console.error('Run tab failed for ' + id + ':', error);
			res.status(500).json({ error: 'The run did not load. Try again in a moment.', code: 'failed' });
		}
		return;
	}
		if (req.method === 'GET' && pathName.endsWith('/review/share')) {
			try {
				await reviewShareGet(req, res);
			} catch (error) {
				console.error('Report share failed:', error);
				if (!res.headersSent) res.status(500).json({ error: 'The shared report did not load.' });
			}
			return;
		}
		if (req.method === 'GET' && pathName.endsWith('/review/agency-brief')) {
			try {
				await reviewAgencyBriefGet(req, res);
			} catch (error) {
				console.error('Agency outcome brief failed:', error);
				if (!res.headersSent) res.status(500).json({ error: 'The outcome brief did not load.' });
			}
			return;
		}
		if (pathName.indexOf('/review/fix/') !== -1 && (await fixRequests.route(req, res, pathName, fixDeps()))) return;
		if (req.method === 'POST' && pathName.endsWith('/review/owner-notice')) {
			const body = req.body || {};
			const clientOffer = body.clientOwnerNotice === true;
			const attackOffer = body.attackOffer === true;
			if (!clientOffer && !attackOffer) {
				res.status(400).json({
					error: 'Set attackOffer or clientOwnerNotice to true to send the owner notice from this report.',
				});
				return;
			}
			if (clientOffer && attackOffer) {
				res.status(400).json({ error: 'Send either the attack owner notice or the client owner notice, not both.' });
				return;
			}
			const id = String(body.id || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const snap = id ? await getFirestore().collection('url_reviews').doc(id).get() : null;
			const row = snap && snap.exists ? Object.assign({ id }, snap.data() || {}) : null;
			const free = !!row && (row.free === true || (await hasFreeRuns(row.email)));
			const access = await reviewAuth.reportAccess(reviewAuth.firestoreStore(getFirestore()), body, row, free);
			if (!access.ok) {
				res.status(access.status).json({ error: access.error, signIn: !!access.signIn });
				return;
			}
			const deps = {
				db: getFirestore(),
				queueOwnerNotice,
				decideOwnerNotice,
			};
			const out = clientOffer
				? await ownerNoticeOffer.sendClientFromAsker(row, access.email, Object.assign(deps, {
						markSent: (reviewId) =>
							getFirestore()
								.collection('url_reviews')
								.doc(reviewId)
								.set({ clientOwnerNoticeSentAt: new Date().toISOString() }, { merge: true }),
					}))
				: await ownerNoticeOffer.sendFromAsker(row, access.email, Object.assign(deps, {
						markSent: (reviewId) =>
							getFirestore()
								.collection('url_reviews')
								.doc(reviewId)
								.set({ attackOwnerNoticeSentAt: new Date().toISOString() }, { merge: true }),
					}));
			if (out.error) {
				const status = /Only the account that ran this review/.test(out.error) ? 403 : 409;
				res.status(status).json({ error: out.error });
				return;
			}
			res.status(200).json({ ok: true, status: out.status, email: out.email });
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/review/ask')) {
			const body = req.body || {};
			const id = String(body.id || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const snap = id ? await getFirestore().collection('url_reviews').doc(id).get() : null;
			const row = snap && snap.exists ? snap.data() || {} : null;
			const free = !!row && (row.free === true || (await hasFreeRuns(row.email)));
			const access = await reviewAuth.askAccess(reviewAuth.firestoreStore(getFirestore()), body, row, free);
			if (!access.ok) {
				res.status(access.status).json({ error: access.error, code: access.code || '', signIn: !!access.signIn });
				return;
			}
			res.status(200).json({ ok: true, phrase: !!process.env.GEMINI_API_KEY });
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/review/ask/phrase')) {
			const body = req.body || {};
			const id = String(body.id || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const store = reviewAuth.firestoreStore(getFirestore());
			const snap = id ? await getFirestore().collection('url_reviews').doc(id).get() : null;
			const row = snap && snap.exists ? snap.data() || {} : null;
			const free = !!row && (row.free === true || (await hasFreeRuns(row.email)));
			const access = await reviewAuth.askAccess(store, body, row, free);
			if (!access.ok) {
				res.status(access.status).json({ error: access.error, code: access.code || '', signIn: !!access.signIn });
				return;
			}
			const result = await reviewPhrase.phrase({
				key: process.env.GEMINI_API_KEY,
				model: process.env.GEMINI_MODEL,
				store,
				id,
				input: body,
			});
			res
				.status(result.ok ? 200 : result.status)
				.json(result.ok ? { text: result.text } : { error: result.error, code: result.code });
			return;
		}
		if (req.method === 'POST' && pathName.indexOf('/stop') !== -1) {
			const stop = await reviewAuth.stopRun(reviewAuth.firestoreStore(getFirestore()), req.body || {});
			if (!stop.ok) {
				res.status(stop.status).json({ error: stop.error, signIn: !!stop.signIn });
				return;
			}
			res.status(200).json({ ok: true });
			return;
		}
		if (req.method === 'POST' && placesNearby.isRunPlacePingPath(pathName)) {
			const runId = String((req.body && req.body.runId) || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			if (!runId) {
				res.status(400).json({ error: 'Missing run id.' });
				return;
			}
			await getFirestore()
				.collection('url_review_places')
				.doc(runId)
				.set(
					Object.assign(requestPlace(req), {
						at: new Date().toISOString(),
						expireAt: new Date(Date.now() + 864e5),
					})
				);
			res.status(204).send('');
			return;
		}
		if (req.method === 'POST' && pathName.indexOf('/capture') !== -1) {
			const reportId = String((req.body && req.body.reportId) || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const kind =
				['print', 'printscreen', 'copy', 'case-print'].indexOf(String((req.body && req.body.kind) || '')) === -1
					? ''
					: String(req.body.kind);
			const deviceId = String((req.body && req.body.deviceId) || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 16);
			if (!reportId || !kind) {
				res.status(400).json({ error: 'The capture note was incomplete.' });
				return;
			}
			await getFirestore().collection('url_review_captures').add({
				reportId,
				kind,
				deviceId,
				at: new Date().toISOString(),
				expireAt: keepUntil(),
			});
			await rememberReview('capture', { id: reportId, reportId, kind, status: 'capture', deviceId });
			res.status(200).json({ ok: true });
			return;
		}
		// How this browser's next run is billed, read once on load and on each sign-in change; it prices nothing.
		if (req.method === 'POST' && pathName.indexOf('/standing') !== -1) {
			try {
				const body = req.body || {};
				const signedIn = body.session
					? await reviewAuth.checkSession(
							reviewAuth.firestoreStore(getFirestore()),
							Object.assign({}, body, { touch: false })
						)
					: { ok: false };
				const free = signedIn.ok ? await hasFreeRuns(signedIn.email) : false;
				const deviceId = String(body.deviceId || '')
					.replace(/[^a-f0-9]/g, '')
					.slice(0, 32);
				const ip = reviewClientIp(req);
				const rows = free ? [] : await reviewRowsFor(deviceId, ip);
				const standing = urlReview.standingFor(rows, { deviceId, ip });
				const passes = signedIn.ok && !free ? await passRowsFor(signedIn.email) : [];
				const soft = await softQuota.peekSoftQuota(getFirestore(), { ip, email: signedIn.ok ? signedIn.email : '' });
				let batchMax = reviewBatch.BATCH_MAX_FREE;
				let agency = false;
				if (signedIn.ok) {
					const limits = await accountBatchLimits(getFirestore(), signedIn.email);
					batchMax = limits.batchMax;
					agency = limits.agency;
				}
				res.status(200).json({
					billing: standing.billing,
					free,
					percent:
						!free && standing.billing === 'run' ? reviewOffers.returnPercent(reviewOffers.returnsBefore(rows)) : 0,
					compareUsd: urlReview.COMPARE_CENTS / 100,
					pass: reviewOffers.passView(reviewOffers.passFor(passes, signedIn.email, Date.now())),
					lastPlan: signedIn.ok ? reviewOffers.lastPassPlan(passes, signedIn.email) : '',
					plans: reviewOffers.passPlans(),
					softLeft: soft.left,
					softCap: soft.cap,
					softSignedIn: soft.signedIn,
					batchMax,
					agency,
				});
			} catch (error) {
				console.error('Standing lookup failed:', error);
				res.status(502).json({ error: 'How this run is billed could not be read.' });
			}
			return;
		}
		// The splash's domain offer (#2615): what it is and until when; seen=1 starts its window. Nothing about who holds it.
		if (req.method === 'GET' && /\/offer$/.test(pathName)) {
			const note = await offerNote(req.query.code, req.query.seen === '1').catch(() => ({}));
			res.status(note.offer ? 200 : 404).json(note.offer ? note : { error: 'That offer was not found.' });
			return;
		}
		// An outreach trial link (#3136, ?trial=TRY-...): GET says what it is; POST { op: "trial-redeem", session } claims it.
		if (/\/trial$/.test(pathName) && (req.method === 'GET' || req.method === 'POST')) {
			try {
				const db = getFirestore();
				const body = req.body || {};
				if (req.method === 'GET' || body.op !== 'trial-redeem') {
					const trial = await outreachTrials.view(db, req.method === 'GET' ? req.query.code : body.code);
					res.status(trial ? 200 : 404).json(trial ? { trial } : { error: 'That trial was not found.' });
					return;
				}
				const signedIn = body.session
					? await reviewAuth
							.checkSession(reviewAuth.firestoreStore(db), Object.assign({}, body, { touch: false }))
							.catch(() => null)
					: null;
				if (!signedIn || !signedIn.ok) {
					res.status(401).json({ ok: false, why: 'sign-in' });
					return;
				}
				const out = await outreachTrials.redeemTrial(db, {
					code: body.code,
					email: signedIn.email,
					rows: await passRowsFor(signedIn.email),
					matches: urlReview.mailboxMatchesHost,
					expireAt: urlReview.paymentExpireAt(),
				});
				res.status(out.ok ? 200 : 409).json(out);
			} catch (error) {
				console.error('Trial claim failed:', error);
				res.status(502).json({ ok: false, why: 'error' });
			}
			return;
		}
		if (req.method === 'GET' && pathName.indexOf('/checkout/quote') !== -1) {
			try {
				const passQuote = await quotePass(req.query);
				if (passQuote) {
					res.status(200).json(passQuote);
					return;
				}
				if (req.query.purpose === 'fix') {
					const fixQuote = fixCheckout.quote(String(req.query.package || ''));
					if (!fixQuote) {
						res.status(400).json({ error: 'That fix package is not offered.' });
						return;
					}
					const fixCop = await urlReview.copQuote(fixQuote.usd);
					res.status(200).json(Object.assign(fixQuote, { cop: fixCop.pesos, rate: fixCop.rate }));
					return;
				}
				let priced =
					req.query.purpose === 'fixlist'
						? urlReview.priceForFixList()
						: req.query.purpose === 'local-fixpack'
							? urlReview.priceForLocalFixPack()
						: req.query.purpose === 'deep'
							? urlReview.priceForDeep()
							: req.query.purpose === 'credentials'
								? urlReview.priceForCredentials()
								: req.query.purpose === 'alerts'
									? urlReview.priceForAlerts(req.query.count)
									: req.query.layers
										? urlReview.priceForLayers(String(req.query.layers || ''))
										: req.query.pages
											? urlReview.priceForRun({
													frameworks: String(req.query.frameworks || ''),
													tools: String(req.query.tools || ''),
													pages: req.query.pages,
													depth: req.query.depth,
													billing: String(req.query.billing || ''),
													compareWith: reviewCompare.cleanId(req.query.compareWith),
													competitors: req.query.competitors,
													bundle: String(req.query.bundle || ''),
												})
											: urlReview.normalizeBundle(req.query.bundle)
												? urlReview.priceForBundle(req.query.bundle)
												: urlReview.priceFor(String(req.query.frameworks || ''), String(req.query.tools || ''));
				const quotePurpose =
					req.query.purpose === 'report' ? 'report' : req.query.pages && !req.query.layers ? 'new-run' : '';
				let deal = null;
				if (quotePurpose) {
					const quoteReport = String(req.query.reportId || '')
						.replace(/[^a-f0-9]/g, '')
						.slice(0, 32);
					let owner = {};
					if (quotePurpose === 'report' && quoteReport) {
						const ownerSnap = await getFirestore().collection('url_reviews').doc(quoteReport).get();
						owner = ownerSnap.exists ? ownerSnap.data() : {};
						priced = urlReview.priceForReport(
							priced.frameworks,
							priced.tools,
							urlReview.creditFor(owner),
							urlReview.normalizeBundle(req.query.bundle) ? { bundle: String(req.query.bundle) } : null
						);
					}
					const quoteDevice = String(req.query.deviceId || '')
						.replace(/[^a-f0-9]/g, '')
						.slice(0, 32);
					deal = await returnPrice(priced, {
						purpose: quotePurpose,
						reportId: quoteReport,
						email: owner.email,
						before: owner.createdAt,
						coupon: req.query.coupon,
						deviceId: quoteDevice,
						ip: req.ip || '',
					});
				}
				const quote = await urlReview.copQuote(deal ? deal.usd : priced.usd);
				res.status(200).json(
					Object.assign(
						{
							usd: deal ? deal.usd : priced.usd,
							cop: quote.pesos,
							rate: quote.rate,
							count: priced.count,
							frameworks: priced.frameworks,
							tools: priced.tools || [],
							discount: priced.discount || [],
							pages: priced.pages,
							depth: priced.depth,
							billing: priced.billing,
							frameworkUsd: priced.frameworkUsd,
							scopeUsd: priced.scopeUsd,
							pageUsd: priced.pageUsd,
							depthUsd: priced.depthUsd,
							competitors: priced.competitors,
							eachUsd: priced.eachUsd,
							perFramework: priced.each,
							creditUsd: priced.creditUsd || 0,
						},
						dealFields(deal),
						quotePurpose && !(deal && deal.source === 'coupon') ? await offerNote(req.query.coupon) : {}
					)
				);
			} catch (error) {
				res.status(error.status || 502).json({ error: error.message || 'The peso price could not be loaded.' });
			}
			return;
		}
		// A pass quote with a code: posted, so the sign-in that a per-address code is checked against stays out of the URL.
		if (req.method === 'POST' && pathName.indexOf('/checkout/quote') !== -1) {
			try {
				const body = req.body || {};
				if (body.purpose !== 'pass') {
					res.status(400).json({ error: 'Only a pass is quoted with a posted code.' });
					return;
				}
				const holder = body.coupon ? await offerHolder(body) : null;
				res
					.status(200)
					.json(await quotePass({ purpose: 'pass', plan: body.plan, coupon: body.coupon }, holder && holder.email));
			} catch (error) {
				res.status(error.status || 502).json({ error: error.message || 'The peso price could not be loaded.' });
			}
			return;
		}
		if (req.method === 'POST' && pathName.indexOf('/checkout') !== -1) {
			const purpose =
				['report', 'fixlist', 'local-fixpack', 'deep', 'fix', 'cases', 'credentials', 'alerts', 'pass'].indexOf(
					req.body && req.body.purpose
				) === -1
					? 'new-run'
					: req.body.purpose;
			const reportId = String((req.body && req.body.reportId) || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const deviceId = String((req.body && req.body.deviceId) || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 16);
			const choice = urlReview.paymentChoice((req.body && req.body.provider) || 'paypal');
			if (!choice) {
				res.status(400).json({ error: 'PayPal is the payment method for this review. No charge was made.' });
				return;
			}
			const testRun = urlReview.testKeyMatches(req.body && req.body.testKey, process.env.QA_TEST_KEY);
			const keys = {
				secret: process.env.STRIPE_SECRET_KEY || '',
				wompiKey: process.env.WOMPI_PRIVATE_KEY || '',
				mercadoPagoToken: process.env.MERCADOPAGO_ACCESS_TOKEN || '',
				paypalClientId: (testRun ? process.env.PAYPAL_SANDBOX_CLIENT_ID : process.env.PAYPAL_CLIENT_ID) || '',
				paypalSecret: (testRun ? process.env.PAYPAL_SANDBOX_CLIENT_SECRET : process.env.PAYPAL_CLIENT_SECRET) || '',
				paypalMode: testRun ? 'sandbox' : process.env.PAYPAL_MODE || '',
			};
			try {
				if (pathName.indexOf('/confirm') !== -1) {
					const result = await urlReview.inspectPayment(
						Object.assign(
							{
								provider: choice,
								sessionId: String((req.body && req.body.sessionId) || ''),
							},
							keys
						)
					);
					const done = await fulfillPayment(result, { choice, testRun, deviceId });
					res.status(done.code).json(done.body);
					return;
				}
				const reference = crypto.randomBytes(8).toString('hex');
				let priced = null;
				let reportData = {};
				let creditCents = 0;
				if (purpose === 'fixlist' && !reportId) {
					res
						.status(400)
						.json({ error: 'A fix list belongs to one report. Open the report first. No charge was made.' });
					return;
				}
				if (purpose === 'local-fixpack' && !reportId) {
					res
						.status(400)
						.json({
							error: 'The Local fix pack belongs to one report. Open the report first. No charge was made.',
						});
					return;
				}
				if (purpose === 'deep' && !reviewDeep.available(process.env)) {
					res.status(503).json({ error: 'The Deep check is not open yet. No charge was made.' });
					return;
				}
				if (purpose === 'deep' && !reportId) {
					res
						.status(400)
						.json({ error: 'The Deep check belongs to one report. Open the report first. No charge was made.' });
					return;
				}
				let fixPay = null;
				if (purpose === 'fix') {
					const fixSnap = await getFirestore()
						.collection(fixRereview.COLLECTION)
						.doc(fixCheckout.cleanId(req.body.fixId) || '-')
						.get();
					const signed = await reviewAuth
						.checkSession(
							reviewAuth.firestoreStore(getFirestore()),
							Object.assign({}, req.body || {}, { touch: false })
						)
						.catch(() => null);
					fixPay = fixCheckout.payable(
						fixSnap.exists ? fixSnap.data() : null,
						signed && signed.ok ? signed.email : '',
						reportId
					);
					if (!fixPay.ok) {
						res.status(fixPay.status).json({ error: fixPay.error, signIn: !!fixPay.signIn });
						return;
					}
					fixPay.fixId = fixSnap.id;
					priced = urlReview.priceForFix(fixPay.package, fixPay.host);
				}
				if (purpose === 'report' || purpose === 'fixlist' || purpose === 'local-fixpack' || purpose === 'deep') {
					const reportSnap = await getFirestore().collection('url_reviews').doc(reportId).get();
					reportData = reportSnap.exists ? reportSnap.data() : {};
					const access = await reviewAuth.reportAccess(
						reviewAuth.firestoreStore(getFirestore()),
						req.body || {},
						reportData,
						false,
						apiTokenAuthOpts(req)
					);
					if (!access.ok && access.status !== 402) {
						res
							.status(access.status)
							.json({
								error: access.locked
									? 'Only the account that ran this report can unlock it. Sign in with that account. No charge was made.'
									: access.error,
								signIn: !!access.signIn,
							});
						return;
					}
				}
				if (purpose === 'local-fixpack') {
					if (!urlReview.localSummary(reportData.report || {})) {
						res
							.status(400)
							.json({
								error: 'This report has no local Maps checks to fix. No charge was made.',
							});
						return;
					}
					if ((reportData.addons || []).indexOf('local-fixpack') !== -1 || reportData.paid === true) {
						res
							.status(409)
							.json({ error: 'This report already has the Local fix pack. No charge was made.' });
						return;
					}
				}
				if (purpose === 'deep') {
					// Deep is added to a report already paid for, once; the free preview is not a report to deepen.
					if (reportData.paid !== true || reportData.status === 'stopped') {
						res
							.status(402)
							.json({
								error: 'The Deep check is added to a paid report. Unlock the report first. No charge was made.',
							});
						return;
					}
					if ((reportData.addons || []).indexOf('deep') !== -1) {
						res.status(409).json({ error: 'This report already has the Deep check. No charge was made.' });
						return;
					}
				}
				// A pass, and the options over one, belong to the signed-in address, so they are bought signed in.
				let passOwner = '';
				let passPlan = null;
				if (purpose === 'pass' || (purpose === 'new-run' && req.body && req.body.pass)) {
					const signedIn = await reviewAuth.checkSession(
						reviewAuth.firestoreStore(getFirestore()),
						Object.assign({}, req.body || {}, { touch: false })
					);
					if (!signedIn.ok) {
						res
							.status(signedIn.status || 401)
							.json({
								error: 'Sign in first. A pass belongs to the address you sign in with. No charge was made.',
								signIn: true,
							});
						return;
					}
					passOwner = signedIn.email;
				}
				if (purpose === 'pass') {
					priced = urlReview.priceForPass(
						reviewOffers.knownPlan(String(req.body.plan || '')) ? String(req.body.plan) : ''
					);
				} else if (passOwner) {
					const run = reviewOffers.passRun(
						await passRowsFor(passOwner),
						passOwner,
						{
							frameworks: req.body.frameworks || [],
							tools: req.body.tools || [],
							pages: req.body.pages,
							depth: req.body.depth,
						},
						Date.now()
					);
					if (!run || !run.due) {
						res
							.status(400)
							.json({
								error: !run
									? 'No open pass with a run left is on this account. No charge was made.'
									: 'This run asks for nothing over your pass. Start it from the review page. No charge was made.',
							});
						return;
					}
					passPlan = run.plan;
					priced = run.extras;
				}
				if (purpose === 'fixlist') {
					priced = urlReview.priceForFixList();
				} else if (purpose === 'local-fixpack') {
					priced = urlReview.priceForLocalFixPack();
				} else if (purpose === 'deep') {
					priced = urlReview.priceForDeep();
				} else if (purpose === 'cases') {
					priced = urlReview.priceForLayers((req.body && req.body.layers) || []);
				} else if (purpose === 'credentials') {
					priced = urlReview.priceForCredentials();
				} else if (purpose === 'alerts') {
					priced = urlReview.priceForAlerts(req.body && req.body.alertCount);
				} else if (purpose === 'report') {
					creditCents = urlReview.creditFor(reportData);
					const reportBundle = urlReview.normalizeBundle(req.body && req.body.bundle);
					priced = urlReview.priceForReport(
						(reportData && reportData.frameworks) || [],
						urlReview.toolsForCharge(
							(reportData && reportData.report && reportData.report.tools) || [],
							req.body && req.body.tools
						),
						creditCents,
						reportBundle ? { bundle: reportBundle.id } : null
					);
				}
				const compareWith =
					purpose === 'new-run' && !passPlan && req.body ? reviewCompare.cleanId(req.body.compareWith) : '';
				if (!priced) {
					const runBundle = urlReview.normalizeBundle(req.body && req.body.bundle);
					priced = urlReview.priceForRun({
						frameworks: (req.body && req.body.frameworks) || (runBundle && runBundle.frameworks) || [],
						tools: (req.body && req.body.tools) || (runBundle && runBundle.tools) || [],
						pages: req.body && req.body.pages,
						depth: req.body && req.body.depth,
						billing: req.body && req.body.billing,
						compareWith,
						competitors: req.body && req.body.competitors,
						bundle: runBundle ? runBundle.id : '',
					});
				}
				let deal = null;
				if (purpose === 'report' || (purpose === 'new-run' && !passPlan)) {
					deal = await returnPrice(priced, {
						purpose,
						reportId,
						email: reportData.email,
						before: reportData.createdAt,
						coupon: req.body && req.body.coupon,
						input: req.body || {},
						deviceId,
						ip: req.ip || '',
					});
				} else if (purpose === 'pass') {
					deal = await passDeal(priced.cents, req.body && req.body.coupon, passOwner);
				}
				const listUsd = priced.usd;
				if (deal && deal.percent) priced = Object.assign({}, priced, { usd: deal.usd });
				const base =
					reviewOrigin(req) +
					'/' +
					urlReview.payPage(req.body && req.body.lang) +
					'?purpose=' +
					purpose +
					'&provider=' +
					choice +
					(purpose === 'pass' ? '&plan=' + priced.plan : passPlan ? '&pass=' + passPlan.id : '') +
					(fixPay ? '&fixId=' + fixPay.fixId + '&package=' + fixPay.package + '&reportId=' + reportId : '');
				const successUrl =
					choice === 'stripe'
						? base + '&result=success&session_id={CHECKOUT_SESSION_ID}'
						: base + '&result=success&reference=' + reference;
				const cancelUrl = base + '&result=cancel' + (choice === 'stripe' ? '' : '&reference=' + reference);
				const pendingUrl = base + '&result=pending' + (choice === 'stripe' ? '' : '&reference=' + reference);
				const session = await urlReview.startCheckout(
					Object.assign(
						{
							provider: choice,
							purpose,
							reportId,
							deviceId,
							reference,
							frameworks: priced.frameworks || [],
							tools: priced.tools || [],
							layers: priced.layers || [],
							pages: priced.pages,
							depth: priced.depth,
							billing: priced.billing,
							bundle: priced.bundle || '',
							compareWith,
							competitors: priced.competitors,
							alertCount: priced.alertCount,
							plan: priced.plan,
							passPlan,
							fixPackage: fixPay ? fixPay.package : '',
							fixHost: fixPay ? fixPay.host : '',
							priceUsd: priced.usd,
							listUsd,
							creditCents,
							successUrl,
							cancelUrl,
							pendingUrl,
						},
						keys
					)
				);
				const buyer = await reviewAuth
					.checkSession(reviewAuth.firestoreStore(getFirestore()), Object.assign({}, req.body || {}, { touch: false }))
					.catch(() => null);
				await getFirestore()
					.collection('url_reviews')
					.doc(reference)
					.set(
						Object.assign(
							{
								status: 'checkout-open',
								email: (buyer && buyer.ok && buyer.email) || String(reportData.email || ''),
								provider: urlReview.paymentProvider(choice),
								method: choice,
								externalId: session.id,
								reference,
								purpose,
								reportId,
								deviceId,
								frameworks: priced.frameworks || [],
								tools: priced.tools || [],
								layers: priced.layers || [],
								alertCount: priced.alertCount || null,
								pages: priced.pages || null,
								depth: priced.depth || null,
								billing: priced.billing || '',
								bundle: priced.bundle || '',
								compareWith,
								competitors: priced.competitors || null,
								lang: String((req.body && req.body.lang) || '').slice(0, 2),
								...(passOwner ? { email: passOwner, plan: priced.plan || '', passExtra: !!passPlan } : {}),
								...(fixPay ? { fixId: fixPay.fixId, fixPackage: fixPay.package } : {}),
								priceUsd: priced.usd,
								creditUsd: creditCents / 100,
								amount: session.amount,
								currency: session.currency,
								paid: false,
								test: testRun,
								createdAt: new Date().toISOString(),
								expireAt: new Date(Date.now() + urlReview.RETAIN_MS),
							},
							dealFields(deal)
						)
					);
				await rememberReview('checkout', {
					id: reference,
					status: 'checkout-open',
					test: testRun,
					purpose,
					reportId,
					priceUsd: priced.usd,
					frameworks: priced.frameworks || [],
					paid: false,
				});
				res
					.status(200)
					.json({
						url: session.url,
						id: session.id,
						provider: session.provider,
						currency: session.currency,
						amount: session.amount,
					});
			} catch (error) {
				res.status(error.status || 502).json({
					error: error.message || 'Payment could not be started.',
					paymentRequired: true,
					priceUsd: urlReview.PRICE_USD,
				});
			}
			return;
		}
		if (req.method === 'POST' && pathName.indexOf('/pay') !== -1) {
			res.status(402).json({
				paymentRequired: true,
				priceUsd: urlReview.PRICE_USD,
				error: 'After 7 days, reopening a report asks for payment. A card payment is not connected on this page.',
			});
			return;
		}
		// A report's natural competitors: looked up once for the account that ran it, compared in full once
		// the report is paid; anyone else holding the link gets the names already found, under the frost.
		if (req.method === 'POST' && pathName.endsWith('/review/places/autocomplete')) {
			const body = req.body || {};
			const human = urlReview.humanCheck(body, req.headers);
			if (!human.ok) {
				res.status(403).json({ error: human.message });
				return;
			}
			const key = process.env.PLACES_KEY;
			if (!key) {
				res.status(503).json({ error: 'Business search is not available right now.' });
				return;
			}
			try {
				const out = await placesNearby.autocomplete({
					input: body.input,
					sessionToken: body.sessionToken,
					languageCode: body.languageCode || body.lang,
					key,
					fetch,
				});
				if (!out.ok) {
					res.status(502).json({ error: out.error || 'Autocomplete failed.' });
					return;
				}
				res.status(200).json({ suggestions: out.suggestions || [] });
			} catch (error) {
				console.error('Places autocomplete failed:', error);
				res.status(502).json({ error: 'Business search failed.' });
			}
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/review/places/resolve')) {
			const body = req.body || {};
			const human = urlReview.humanCheck(body, req.headers);
			if (!human.ok) {
				res.status(403).json({ error: human.message });
				return;
			}
			const key = process.env.PLACES_KEY;
			if (!key) {
				res.status(503).json({ error: 'Business search is not available right now.' });
				return;
			}
			const placeId = placesNearby.normalizePlaceId(body.placeId);
			if (!placeId) {
				res.status(400).json({ error: 'Pick a business from the list.' });
				return;
			}
			try {
				const out = await placesNearby.resolvePlaceWebsite(placeId, key, fetch);
				if (!out.ok || !out.url) {
					res.status(404).json({ error: out.error || 'That business has no public website link on Maps.' });
					return;
				}
				await urlReview.assertPublic(new URL(out.url).hostname);
				res.status(200).json({ url: out.url, host: out.host, placeId: out.placeId });
			} catch (error) {
				res.status(400).json({ error: error.message || 'That address is not a public website.' });
			}
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/review/rivals')) {
			const body = req.body || {};
			const id = String(body.id || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			const snap = id ? await getFirestore().collection('url_reviews').doc(id).get() : null;
			const data = snap && snap.exists ? snap.data() || {} : null;
			if (!data || !data.report || !data.report.insights) {
				res.status(404).json({ error: 'That report was not found.' });
				return;
			}
			try {
				const free = data.free === true || (await hasFreeRuns(data.email));
				const access = await reviewAuth.reportAccess(
					reviewAuth.firestoreStore(getFirestore()),
					{ session: body.session, deviceKey: body.deviceKey },
					data,
					free,
					apiTokenAuthOpts(req)
				);
				if (access.status === 404) {
					res.status(404).json({ error: access.error });
					return;
				}
				const field = rivals.fieldOf(body, data.report.observed && data.report.observed.lang);
				if (!access.locked && !rivals.fieldRoom(data.report, field)) {
					res
						.status(429)
						.json({
							error:
								'This report has searched ' +
								rivals.FIELDS_MAX +
								" kinds of competition already. Pick one of them or the site's own field.",
						});
					return;
				}
				const found = access.locked
					? rivals.storedFor(data.report, field) || { list: [] }
					: await rivalsOf(snap.ref, data, field);
				const unlisted = await unlistedHosts();
				const list = (found.list || []).filter(
					(row) => !unlisted.some((u) => row.host === u || row.host.endsWith('.' + u))
				);
				const records = await Promise.all(list.map((row) => latestPublicReview(row.host, unlisted)));
				res
					.status(200)
					.json({
						field: field ? field.key : '',
						rivals: rivals.payload(
							Object.assign({ id }, data.report),
							Object.assign({}, found, { list }),
							records,
							!!access.ok
						),
					});
			} catch (error) {
				console.error('Natural competitors failed for ' + id + ':', error);
				res.status(503).json({ error: 'The natural competitors are not available right now.' });
			}
			return;
		}
		const opening =
			req.method === 'GET'
				? { id: req.query.id, coupon: req.query.coupon }
				: req.method === 'POST' && pathName.endsWith('/review/open')
					? req.body || {}
					: null;
		if (opening) {
			const id = String(opening.id || '')
				.replace(/[^a-f0-9]/g, '')
				.slice(0, 32);
			if (!id) {
				res.status(400).json({ error: 'Missing report id.' });
				return;
			}
			if (req.method === 'GET') {
				const scrape = await scrapeGuard.takeAnonRead(getFirestore(), reviewClientIp(req), {
					kind: 'review-open',
					env: process.env,
				});
				if (!scrape.ok) {
					res.set('Retry-After', String(scrape.retryAfterSec || 60));
					res.status(429).json({
						error: scrapeGuard.throttleMessage(scrape.retryAfterSec),
						code: scrape.code || 'scrape-throttle',
					});
					return;
				}
			}
			const snap = await getFirestore().collection('url_reviews').doc(id).get();
			if (!snap.exists) {
				res.status(404).json({ error: 'That report was not found.' });
				return;
			}
			const data = snap.data() || {};
			let free = data.free === true || (await hasFreeRuns(data.email));
			// A GET carries no session, so a bare link always lands on the preview.
			const proof = req.method === 'GET' ? {} : { session: opening.session, deviceKey: opening.deviceKey };
			const access = await reviewAuth.reportAccess(
				reviewAuth.firestoreStore(getFirestore()),
				proof,
				data,
				free,
				req.method === 'GET' ? null : apiTokenAuthOpts(req)
			);
			if (access.status === 404) {
				res.status(404).json({ error: access.error });
				return;
			}
			const campaignOn = campaignClaim.active(process.env);
			// #5231: campaign first-view grant is only on the run's done stream — never permanently unlock
			// on /review/open, so Your Reviews reopen stays frosted for unpaid reports.
			if (access.locked) {
				if (access.status === 403) {
					try {
						await noteSharedOpen(snap.ref, Object.assign({}, data, { id }));
					} catch (error) {
						console.error('Shared report open note failed:', error);
					}
				}
				const lockedBrand = await brandingForEmail(data.email);
				res.status(access.status).json({
					error: access.error,
					signIn: true,
					locked: true,
					campaignFree: campaignOn,
					id,
					host: data.report.host,
					status: data.status || '',
					frameworks: data.frameworks || [],
					preview: urlReview.previewReport(data.report),
					branding: lockedBrand
						? { companyName: lockedBrand.companyName, logoDataUrl: lockedBrand.logoDataUrl || '' }
						: null,
				});
				return;
			}
			if (!access.ok) {
				let priced = { usd: urlReview.PRICE_PER_FRAMEWORK, frameworks: [] };
				try {
					priced = urlReview.priceForReport(
						data.frameworks || [],
						urlReview.toolsForCharge((data.report && data.report.tools) || []),
						urlReview.creditFor(data)
					);
				} catch (error) {
					priced = { usd: urlReview.PRICE_PER_FRAMEWORK, frameworks: [], count: 1 };
				}
				const deal = await returnPrice(priced, {
					purpose: 'report',
					reportId: id,
					email: data.email,
					before: data.createdAt,
					coupon: opening.coupon,
				});
				const addons = data.addons || [];
				// A bought fix list opens the findings to the owner; the cases stay in the frosted preview.
				const fixList =
					addons.indexOf('fixlist') !== -1 && data.report ? { insights: data.report.insights || null } : {};
				const softBrand = await brandingForEmail(data.email);
				const softBrandJson = softBrand
					? { companyName: softBrand.companyName, logoDataUrl: softBrand.logoDataUrl || '' }
					: null;
				if (data.report && reviewOffers.reopenFree(data, Date.now())) {
					const preview = urlReview.previewReport(
						urlReview.attachLocalFixPackForAccess(
							data.report,
							data.lang || opening.lang,
							data
						)
					);
					res.status(200).json(
						Object.assign(
							{
								report: fixList.insights ? Object.assign(preview, { insights: fixList.insights }) : preview,
								frameworks: data.frameworks || [],
								paid: false,
								free: false,
								addons,
								reopenUntil: reviewOffers.reopenFreeUntil(data),
								priceUsd: deal.usd,
								creditUsd: priced.creditUsd || 0,
								tools: priced.tools || [],
								id,
								host: data.report.host,
								branding: softBrandJson,
							},
							dealFields(deal)
						)
					);
					return;
				}
				res.status(402).json(
					Object.assign(
						{
							paymentRequired: true,
							priceUsd: deal.usd,
							creditUsd: priced.creditUsd || 0,
							frameworks: priced.frameworks,
							tools: priced.tools || [],
							id: id,
							host: data.report && data.report.host,
							status: data.status || '',
							addons,
							preview: data.report
								? urlReview.previewReport(
										urlReview.attachLocalFixPackForAccess(
											data.report,
											data.lang || opening.lang,
											data
										)
									)
								: null,
							branding: softBrandJson,
							campaignFree: campaignOn,
						},
						fixList,
						dealFields(deal)
					)
				);
				return;
			}
			const comparisons = data.report && !data.report.compare ? await comparisonsFrom(id, data.email) : [];
			const versus = req.method === 'POST' ? await versusFrom(Object.assign({ id }, data), opening, proof) : null;
			const brand = await brandingForEmail(data.email);
			const confidence = require('./url-review-confidence');
			const domainFeedback = await loadDomainFindingFeedback(
				getFirestore(),
				confidence,
				data.email,
				data.report && data.report.host,
				data.report && data.report.insights && data.report.insights.findings
			);
			res.status(200).json(
				Object.assign(
					{
						report: urlReview.attachLocalFixPackForAccess(
							comparisons.length ? Object.assign({}, data.report, { comparisons }) : data.report,
							data.lang || opening.lang,
							data
						),
						frameworks: data.frameworks || [],
						paid: true,
						free,
						addons: data.addons || [],
						addonLayers: data.addonLayers || [],
						deep: data.deep || null,
						deepAvailable: reviewDeep.available(process.env),
						attackOwnerNoticeSentAt: data.attackOwnerNoticeSentAt || '',
						clientOwnerNoticeSentAt: data.clientOwnerNoticeSentAt || '',
						reasonCode: data.reasonCode || '',
						agencyHost: data.agencyHost || '',
						ownerNoticeOffer: ownerNoticeOffer.clientAgencyContext(data)
							? false
							: ownerNoticeOffer.showOffer(data.report, { paid: true }),
						ownerNoticeClientOffer: ownerNoticeOffer.showClientOffer(data.report, data, { paid: true }),
						branding: brand ? { companyName: brand.companyName, logoDataUrl: brand.logoDataUrl || '' } : null,
						mutedRules: domainFeedback.mutedRules,
						wontFixRules: domainFeedback.wontFixRules,
					},
					versus ? { versus } : {}
				)
			);
			return;
		}
		if (req.method === 'POST' && pathName.endsWith('/review/preview')) {
			await runSoftPreview(req, res);
			return;
		}
		// Agency CI post-deploy hook (#3482): HMAC secret per Team/Pro account (Advice / Q32).
		const agencyCiMatch = pathName.match(/\/agency\/ci\/([a-f0-9]{16})$/);
		if (agencyCiMatch) {
			if (req.method !== 'POST') {
				res.status(405).json({ error: 'Use POST.' });
				return;
			}
			await runAgencyCi(req, res, agencyCiMatch[1]);
			return;
		}
		if (req.method !== 'POST') {
			res.status(405).json({ error: 'Use POST.' });
			return;
		}
		await runReview(req, res, async () => requestPlace(req));
	});

// The account page opens a base review with ?vs= another saved review: the pair, from the stored reports.
async function versusFrom(base, opening, proof) {
	const vs = reviewCompare.cleanId(opening.vs);
	if (!vs || vs === base.id) return null;
	try {
		const snap = await getFirestore().collection('url_reviews').doc(vs).get();
		if (!snap.exists) return null;
		const other = Object.assign({ id: vs }, snap.data() || {});
		const free = other.free === true || (await hasFreeRuns(other.email));
		const access = await reviewAuth.reportAccess(reviewAuth.firestoreStore(getFirestore()), proof, other, free);
		const made = reviewCompare.savedComparison(
			[base, other],
			base.email,
			[base.id, vs],
			(row) => row === base || access.ok
		);
		return (made.list && made.list[0] && made.list[0].compare) || null;
	} catch (error) {
		console.error('Saved comparison failed for ' + base.id + ' vs ' + vs + ':', error);
		return null;
	}
}

async function comparisonsFrom(id, email) {
	try {
		const snap = await getFirestore()
			.collection('url_reviews')
			.where('compareWith', '==', id)
			.select(
				'email',
				'createdAt',
				'compareWith',
				'report.id',
				'report.host',
				'report.compare.ownId',
				'report.compare.ownHost',
				'report.compare.rivalHost',
				'report.compare.overall',
				'report.compare.dominance'
			)
			.limit(40)
			.get();
		return reviewCompare.comparisonsOf(
			snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())),
			id,
			email
		);
	} catch (error) {
		console.error('Comparisons of a report failed:', error);
		return [];
	}
}

function requestPlace(req) {
	return {
		country: req.get('x-appengine-country') || '',
		region: req.get('x-appengine-region') || '',
		city: req.get('x-appengine-city') || '',
	};
}

async function storedPlace(runId) {
	if (!runId) return {};
	try {
		const snap = await getFirestore().collection('url_review_places').doc(runId).get();
		const data = snap.exists ? snap.data() || {} : {};
		return { country: data.country || '', region: data.region || '', city: data.city || '' };
	} catch (error) {
		console.error('URL review place read failed:', error);
		return {};
	}
}

// spentBy on a run-credit row marks it taken by a run; a failed run clears it with the credit's return.
async function lockCredit(creditId, runId) {
	const db = getFirestore();
	const ref = db.collection('url_reviews').doc(creditId);
	return db.runTransaction(async (tx) => {
		const snap = await tx.get(ref);
		if (!snap.exists || snap.get('spentBy')) return false;
		tx.update(ref, { spentBy: String(runId || 'run'), spentAt: new Date().toISOString() });
		return true;
	});
}

async function unlockCredit(creditId) {
	try {
		await getFirestore()
			.collection('url_reviews')
			.doc(creditId)
			.update({ spentBy: FieldValue.delete(), spentAt: FieldValue.delete() });
	} catch (error) {
		console.error('Credit unlock failed:', error);
	}
}

// Soft-gate 1-page preview (#3478): optional session for the 20/day bucket; IP for anon 5/day;
// Turnstile required unless MCP key matches (#4446: fail closed when TURNSTILE_SECRET_KEY is unbound).
async function runAgencyCi(req, res, hookId) {
	const accounts = await getFirestore()
		.collection('url_review_accounts')
		.where('agencyCi.id', '==', hookId)
		.limit(1)
		.get();
	if (accounts.empty) {
		res.status(404).json({ error: 'Unknown Agency CI webhook.' });
		return;
	}
	const accountDoc = accounts.docs[0];
	const accountRow = accountDoc.data() || {};
	const email = accountDoc.id;
	const raw = req.rawBody || Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
	if (
		!reviewAgency.verifyCiRequest(accountRow, raw, {
			'x-qa-lab-signature': req.get('x-qa-lab-signature'),
			'x-hub-signature-256': req.get('x-hub-signature-256'),
		})
	) {
		res.status(401).json({ error: 'Bad signature.' });
		return;
	}
	const body = Object.assign({}, req.body || {}, { url: (req.body && (req.body.url || req.body.site)) || '' });
	const intake = await urlReview.screenSoftPreview(body, req.headers || {});
	if (!intake.ok) {
		res.status(intake.status || 400).json({ error: intake.error, fields: intake.fields || [] });
		return;
	}
	const ip = reviewClientIp(req);
	const quota = await softQuota.takeSoftQuota(getFirestore(), { ip, email });
	if (!quota.ok) {
		res.status(429).json({ error: softQuota.quotaMessage(quota), code: 'soft-quota', softLeft: 0, softCap: quota.cap });
		return;
	}
	try {
		intake.value.email = email;
		const report = await urlReview.reviewTarget(intake.value.url, {
			softPreview: true,
			asker: { reasonCode: 'agency-ci', email },
			maxPages: urlReview.SOFT_PREVIEW_PAGES,
			maxDepth: urlReview.SOFT_PREVIEW_DEPTH,
			browse: browseForReview,
			pagespeed: process.env.PAGESPEED_KEY ? (url) => urlReview.pageSpeed(url, process.env.PAGESPEED_KEY) : undefined,
			crux:
				process.env.CRUX_KEY || process.env.PAGESPEED_KEY
					? (url) => urlReview.cruxHistory(url, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
					: undefined,
			webrisk: process.env.WEBRISK_KEY ? (url) => urlReview.webRisk(url, process.env.WEBRISK_KEY) : undefined,
			places: findPlaces(),
		});
		const record = urlReview.intakeRecord(intake.value, report, {
			ip,
			deviceId: 'agency-ci-' + hookId,
			userAgent: req.get('user-agent') || 'QA-lab-Agency-CI/1.0',
			acceptLanguage: req.get('accept-language') || 'en',
		});
		record.via = 'agency-ci';
		await getFirestore().collection('url_reviews').doc(report.id).set(record);
		await rememberReview('soft-preview', record);
		const brand = reviewAgency.publicBranding(accountRow);
		res.status(200).json({
			ok: true,
			via: 'agency-ci',
			id: report.id,
			host: report.host,
			url: customerMail.pageUrl('en', { report: report.id }),
			preview: urlReview.previewReport(report),
			branding: brand,
			softLeft: quota.left,
			softCap: quota.cap,
		});
	} catch (error) {
		console.error('Agency CI preview failed:', error);
		res.status(502).json({ error: error.message || 'The preview failed.' });
	}
}

async function runSoftPreview(req, res) {
	const body = req.body || {};
	const intake = await urlReview.screenSoftPreview(body, req.headers);
	if (!intake.ok) {
		res.status(intake.status || 400).json({ error: intake.error, fields: intake.fields || [] });
		return;
	}
	const deviceId = String(intake.value.deviceId || body.deviceId || '')
		.replace(/[^a-f0-9]/g, '')
		.slice(0, 32);
	const ip = reviewClientIp(req);
	const signedIn = body.session
		? await reviewAuth
				.checkSession(reviewAuth.firestoreStore(getFirestore()), Object.assign({}, body, { touch: false }))
				.catch(() => ({ ok: false }))
		: { ok: false };
	const email = signedIn.ok ? signedIn.email : '';
	const standing = await softQuota.peekSoftQuota(getFirestore(), { ip, email });
	if (!standing.ok) {
		res.status(429).json({
			error: softQuota.quotaMessage(standing),
			code: 'soft-quota',
			softLeft: 0,
			softCap: standing.cap,
			signIn: !standing.signedIn,
			softPreview: true,
		});
		return;
	}
	// MCP stdio clients cannot complete Turnstile (#3480 A): shared secret skips Siteverify; soft quota still applies.
	// Missing TURNSTILE_SECRET_KEY fails closed via formGuard (reason config) — do not skip Siteverify (#4446).
	const mcpOk = urlReview.testKeyMatches(req.get('x-qa-lab-mcp-key') || body.mcpKey, process.env.QA_LAB_MCP_KEY);
	if (!mcpOk) {
		const check = await formGuard.verifyTurnstile({
			secret: process.env.TURNSTILE_SECRET_KEY || '',
			token: body.turnstileToken || body.token,
			ip,
			action: 'soft-preview',
		});
		if (!check.ok) {
			res.status(403).json({
				error:
					check.reason === 'unreachable' || check.reason === 'config'
						? 'The bot check could not run. Try again in a minute.'
						: 'The bot check did not pass. Try again.',
				code: 'soft-turnstile',
				needTurnstile: true,
				softLeft: standing.left,
				softCap: standing.cap,
				softPreview: true,
			});
			return;
		}
	}
	const quota = await softQuota.takeSoftQuota(getFirestore(), { ip, email });
	if (!quota.ok) {
		res.status(429).json({
			error: softQuota.quotaMessage(quota),
			code: 'soft-quota',
			softLeft: 0,
			softCap: quota.cap,
			signIn: !quota.signedIn,
			softPreview: true,
		});
		return;
	}
	const runId =
		String(body.runId || '')
			.replace(/[^a-f0-9]/g, '')
			.slice(0, 32) || crypto.randomBytes(8).toString('hex');
	let stopped = false;
	res.on('close', () => {
		if (!res.writableEnded) stopped = true;
	});
	res.status(200);
	res.set('Content-Type', 'application/x-ndjson; charset=utf-8');
	const writeLine = (payload) => {
		if (!res.writableEnded) res.write(JSON.stringify(payload) + '\n');
	};
	try {
		await rememberReview('soft-preview', {
			runId,
			requestedUrl: intake.value.url,
			status: 'running',
			softPreview: true,
			pages: urlReview.SOFT_PREVIEW_PAGES,
			depth: urlReview.SOFT_PREVIEW_DEPTH,
		});
		writeLine({ type: 'log', text: 'Soft preview of the pasted URL (1 page).' });
		await guardEgressCrawl(intake.value.url, 'soft-preview');
		const report = await urlReview.reviewTarget(intake.value.url, {
			softPreview: true,
			log: (text) => writeLine({ type: 'log', text }),
			stopped: () => stopped,
			asker: { reasonCode: 'soft-preview', email: email || '' },
			maxPages: urlReview.SOFT_PREVIEW_PAGES,
			maxDepth: urlReview.SOFT_PREVIEW_DEPTH,
			pageLang: intake.value.pageLang,
			mapsPlaceId: intake.value.mapsPlaceId || '',
			browse: browseForReview,
			pagespeed: process.env.PAGESPEED_KEY ? (url) => urlReview.pageSpeed(url, process.env.PAGESPEED_KEY) : undefined,
			crux:
				process.env.CRUX_KEY || process.env.PAGESPEED_KEY
					? (url) => urlReview.cruxHistory(url, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
					: undefined,
			webrisk: process.env.WEBRISK_KEY ? (url) => urlReview.webRisk(url, process.env.WEBRISK_KEY) : undefined,
			places: findPlaces(),
		});
		if (email) intake.value.email = email;
		const record = urlReview.intakeRecord(intake.value, report, {
			ip,
			deviceId,
			userAgent: req.get('user-agent'),
			acceptLanguage: req.get('accept-language'),
		});
		writeLine({ type: 'log', text: 'Saving the soft preview.' });
		await seedNearbyRivalsOnReport(report, null);
		if (report.rivals) {
			record.report.rivals = report.rivals;
			record.rivalsAt = report.rivals.at;
		}
		await getFirestore().collection('url_reviews').doc(report.id).set(record);
		if (record.status !== 'failed') await recordEgressCrawl(intake.value.url, 'soft-preview', report.id);
		await rememberReview(record.status === 'stopped' ? 'stopped' : 'soft-preview', record);
		const shown = urlReview.previewReport(report);
		const softLiveBrand = email ? await brandingForEmail(email) : null;
		// Cold outreach buy-click (#4651): pre-brand soft preview from ?agency= when no Team branding.
		const agencyHost = String((intake.value && intake.value.agencyHost) || '').slice(0, 80);
		let prospectBrand = null;
		if (!softLiveBrand && agencyHost) {
			let agencyName = '';
			try {
				agencyName = String(new URLSearchParams(String(intake.value.query || '').replace(/^\?/, '')).get('agencyName') || '')
					.replace(/[^\p{L}\p{N} .,&'-]/gu, '')
					.trim()
					.slice(0, 80);
			} catch (error) {
				agencyName = '';
			}
			prospectBrand = {
				companyName: agencyName || agencyHost,
				logoDataUrl: '',
				logoUrl: 'https://' + agencyHost + '/favicon.ico',
				prospect: true,
			};
		}
		writeLine({
			type: 'done',
			report: shown,
			frameworks: record.frameworks,
			paid: false,
			softPreview: true,
			priceUsd: 0,
			softLeft: quota.left,
			softCap: quota.cap,
			experimentArm: (intake.value && intake.value.experimentArm) || '',
			agencyHost: agencyHost || '',
			localCategoryPanel: report.localCategoryPanel || null,
			branding: softLiveBrand
				? { companyName: softLiveBrand.companyName, logoDataUrl: softLiveBrand.logoDataUrl || '' }
				: prospectBrand,
		});
		res.end();
	} catch (error) {
		console.error('Soft preview failed:', error);
		writeLine({
			type: 'error',
			error: error.message || 'The preview failed.',
			code: error.code || '',
			retryAfterSec: error.retryAfterSec || 0,
		});
		res.end();
	}
}

async function runReview(req, res, placeOf) {
  // Staging access leaves the body before anything reads it; it lives only in this run's memory (#4712).
  const access = stagingAccess.takeAuth(req.body || {});
  if (access.errors.length) {
    res.status(400).json({ error: access.errors[0].message, fields: access.errors });
    return;
  }
  try {
    await runReviewWith(req, res, placeOf, access.auth);
  } finally {
    stagingAccess.wipe(access.auth);
  }
}

async function runReviewWith(req, res, placeOf, stagingAuth) {
  const hide = (text) => (stagingAuth ? stagingAccess.scrubText(text, stagingAuth) : text);
  const signedIn = await reviewAuth.checkAuth(
    reviewAuth.firestoreStore(getFirestore()),
    req.body || {},
    req.headers || {},
    { lookup: lookupApiTokenAccount }
  );
  if (!signedIn.ok) {
    res.status(signedIn.status).json({ error: signedIn.error, signIn: true, apiToken: !!signedIn.apiToken });
    return;
  }
  // Blindar C+ (#4955): in-function IP rate limit (cloudfunctions.net bypasses site CF WAF).
  {
    const rate = await reviewRunGuard.takeReviewStart(getFirestore(), reviewClientIp(req), {
      skip: signedIn.via === 'api-token',
    });
    if (!rate.ok) {
      res.set('Retry-After', String(rate.retryAfterSec || 60));
      res.status(429).json({
        error: 'rate-limit',
        code: rate.code || 'review-rate',
        message: reviewRunGuard.throttleMessage(rate.retryAfterSec || 60),
        retryAfterSec: rate.retryAfterSec || 60,
      });
      return;
    }
  }
  // Blindar C+ (#4923): optional Turnstile on full runs (off until BLINDAR_REVIEW_TURNSTILE=1 + client mint #4928).
  if (process.env.BLINDAR_REVIEW_TURNSTILE === '1' && signedIn.via !== 'api-token') {
    const body = req.body || {};
    const mcpOk = urlReview.testKeyMatches(
      req.get('x-qa-lab-mcp-key') || body.mcpKey,
      process.env.QA_LAB_MCP_KEY
    );
    if (!mcpOk) {
      const check = await formGuard.verifyTurnstile({
        secret: process.env.TURNSTILE_SECRET_KEY,
        token: body.turnstileToken,
        ip: reviewClientIp(req),
        action: 'review',
      });
      if (!check.ok) {
        res.status(403).json({ error: 'turnstile', code: 'review-turnstile' });
        return;
      }
    }
  }
  req.body = req.body || {};
  req.body.email = signedIn.email;
  // API token mint already accepted terms; IDE clients skip the browser humanCheck (#3626).
  if (signedIn.via === "api-token") {
    if (!req.body.name) req.body.name = signedIn.name || "QA-lab MCP";
    if (req.body.termsAccepted !== true && signedIn.termsVersion) {
      req.body.termsAccepted = true;
      req.body.termsVersion = signedIn.termsVersion;
    }
    if (!req.body.reasonCode) req.body.reasonCode = "allowed";
    if (!Array.isArray(req.body.frameworks) || !req.body.frameworks.length) req.body.frameworks = ["Playwright"];
    if (!req.body.openedAt) req.body.openedAt = Date.now() - 5000;
  }
  const hintedDevice = String((req.body && req.body.deviceId) || "").replace(/[^a-f0-9]/g, "").slice(0, 32);
  const free = await hasFreeRuns(req.body && req.body.email);
  const intake = await urlReview.screenIntake(req.body || {}, req.headers, {
    trusted: free || signedIn.via === "api-token"
  });
  if (!intake.ok) {
    res.status(intake.status || 400).json({ error: intake.error, fields: intake.fields || [] });
    return;
  }
  let base = null;
  if (intake.value.compareWith) {
    const baseSnap = await getFirestore().collection("url_reviews").doc(intake.value.compareWith).get();
    base = baseSnap.exists ? baseSnap.data() : null;
    const refused = reviewCompare.baseProblem(base, signedIn.email, intake.value.url);
    if (refused) {
      res.status(400).json({ error: refused, compare: true });
      return;
    }
  }
  const deviceId = String(intake.value.deviceId || hintedDevice).replace(/[^a-f0-9]/g, "").slice(0, 32);
  const ip = req.ip || "";
  const priorRows = free ? [] : await reviewRowsFor(deviceId, ip);
  const testRun = urlReview.testKeyMatches(req.body && req.body.testKey, process.env.QA_TEST_KEY);
  let decision = free
    ? { ok: true }
    : urlReview.judgeAttempts(priorRows, { deviceId, ip }, Object.assign({}, intake.value, { test: testRun }));
  // Competitors run side by side, so two runs can pick the same credit from the same rows: the first to
  // lock it spends it, and the other judges again without it.
  const takenCredits = [];
  let lockedCredit = "";
  while (!free && decision.ok && decision.consumeId && !decision.pass) {
    if (await lockCredit(decision.consumeId, req.body && req.body.runId)) {
      lockedCredit = decision.consumeId;
      break;
    }
    takenCredits.push({ status: "run-credit-used", creditId: decision.consumeId, deviceId, ip });
    decision = urlReview.judgeAttempts(priorRows.concat(takenCredits), { deviceId, ip }, Object.assign({}, intake.value, { test: testRun }));
  }
  // A credit bought for exactly this run is spent first; otherwise an open pass with a run left carries it.
  if (!free && !decision.consumeId && decision.code !== "stopped" && decision.code !== "invalid") {
    const onPass = await passDecision(signedIn.email, intake.value);
    if (onPass) decision = onPass;
  }
  if (!decision.ok && decision.code === "payment" && !decision.pass) {
    const deal = await returnPrice({ usd: decision.priceUsd, count: decision.count, billing: decision.billing }, {
      purpose: "new-run",
      rows: priorRows,
      coupon: req.body && req.body.coupon
    });
    Object.assign(decision, { priceUsd: deal.usd }, dealFields(deal));
  }
  if (!decision.ok) {
    const denied = {
      createdAt: new Date().toISOString(),
      expireAt: new Date(Date.now() + urlReview.RETAIN_MS),
      status: decision.code === "payment" ? "payment-due" : "blocked",
      deviceId,
      ip,
      signInProvider: signedIn.provider,
      name: intake.value.name,
      email: intake.value.email,
      reason: intake.value.reason,
      requestedUrl: intake.value.url,
      clientUrl: intake.value.clientUrl,
      log: [{ at: new Date().toISOString(), text: decision.message }]
    };
    await getFirestore().collection("url_reviews").add(denied);
    await rememberReview(denied.status === "payment-due" ? "payment-due" : "blocked", denied);
    await mailReviewedSites(ip, denied);
    res.status(decision.code === "payment" ? 402 : 429).json({
      error: decision.message,
      paymentRequired: decision.code === "payment",
      purpose: decision.code === "payment" ? "new-run" : "",
      priceUsd: decision.priceUsd || 0,
      frameworks: decision.frameworks || [],
      tools: decision.tools || [],
      pass: decision.pass || "",
      runsLeft: decision.runsLeft,
      pages: decision.pages,
      depth: decision.depth,
      billing: decision.billing || "",
      listUsd: decision.listUsd,
      percent: decision.percent || 0,
      discountSource: decision.discountSource || "",
      coupon: decision.coupon || "",
      frameworkUsd: decision.frameworkUsd,
      scopeUsd: decision.scopeUsd,
      pageUsd: decision.pageUsd,
      depthUsd: decision.depthUsd
    });
    return;
  }
  const claim = await reviewAuth.claimRun(reviewAuth.firestoreStore(getFirestore()), {
    runId: req.body && req.body.runId,
    email: signedIn.email,
    deviceKey: req.body && req.body.deviceKey
  });
  if (!claim.ok) {
    if (decision.pass) await giveBackPassRun(decision.pass.id, decision.consumeId);
    if (lockedCredit) await unlockCredit(lockedCredit);
    res.status(claim.status).json({ error: claim.error });
    return;
  }
  let usedCredit = null;
  if (decision.consumeId) {
    usedCredit = await getFirestore().collection("url_reviews").add({
      status: "run-credit-used",
      creditId: decision.consumeId,
      deviceId,
      email: String(signedIn.email || "").trim().toLowerCase(),
      runId: claim.runId || "",
      ...(decision.pass ? { passId: decision.pass.id } : {}),
      createdAt: new Date().toISOString(),
      expireAt: urlReview.paymentExpireAt()
    });
    await rememberReview("credit", { status: "run-credit-used", deviceId, creditId: decision.consumeId });
  }
  const runId = claim.runId;
  let stopped = false;
  const stopTimer = runId ? setInterval(async () => {
    try {
      const snap = await getFirestore().collection("url_review_stops").doc(runId).get();
      if (snap.exists && snap.get("stopped") === true) stopped = true;
    } catch (error) {
      console.error("URL review stop check failed:", error);
    }
  }, 800) : null;
  res.on("close", () => {
    if (!res.writableEnded) stopped = true;
  });
  res.status(200);
  res.set("Content-Type", "application/x-ndjson; charset=utf-8");
  const runStarted = Date.now();
  const runLines = [];
  // A customer's review in Jarvis's Processes (#2548); sandbox test runs stay out.
  const reviewProcess = (state, extra) => testRun ? null : jarvisProcess(jarvisProcesses.reviewRow(runId || "t" + runStarted, state, Object.assign({ url: intake.value.url, startedAt: new Date(runStarted).toISOString() }, extra)));
  const writeLine = (raw) => {
    const payload = stagingAuth && typeof raw.text === "string" ? Object.assign({}, raw, { text: hide(raw.text) }) : raw;
    if (payload.type === "log" && runLines.length < 5000) runLines.push({ t: Date.now() - runStarted, text: payload.text });
    if (!res.writableEnded) res.write(JSON.stringify(payload) + "\n");
  };
  // Answers the inconclusive promise the failure was saved with, or null.
  const saveRunLog = async (kind, error) => {
    try {
      const shownError = stagingAuth && error ? { message: hide(error.message), code: error.code, status: error.status, stack: hide(error.stack) } : error;
      const record = reviewFailures.failureRecord(Object.assign({}, intake.value, { kind, runId, error: shownError, lines: runLines, startedAt: runStarted, endedAt: Date.now() }));
      const promise = kind === "failed" ? await promiseFor(record) : null;
      if (promise) record.promise = promise;
      const col = getFirestore().collection("url_review_failures");
      await (runId ? col.doc(runId) : col.doc()).set(record);
      return promise;
    } catch (saveError) {
      console.error("URL review log save failed:", saveError);
      return null;
    }
  };
  try {
    await rememberReview("started", {
      runId,
      name: intake.value.name,
      email: intake.value.email,
      requestedUrl: intake.value.url,
      status: "running",
      frameworks: intake.value.frameworks,
      pages: intake.value.pages,
      depth: intake.value.depth,
      reason: intake.value.reason
    });
    await reviewProcess("running", { step: "Up to " + intake.value.pages + " pages, depth " + intake.value.depth });
    if (decision.pass) writeLine({ type: "log", text: "This run uses your " + decision.pass.name + " pass: " + decision.pass.left + (decision.pass.left === 1 ? " run" : " runs") + " left after it." });
    const asked = (() => { try { return urlReview.registryDomain(new URL(intake.value.url).hostname); } catch (error) { return ""; } })();
    const ranksPromise = base ? reviewMarket.trancoRanks([urlReview.registryDomain(base.report.host), asked]).catch(() => []) : null;
    const egressSource = testRun ? "test" : "intake";
    await guardEgressCrawl(intake.value.url, egressSource);
    const report = await urlReview.reviewTarget(intake.value.url, {
      firestore: getFirestore(),
      log: (text) => writeLine({ type: "log", text }),
      stopped: () => stopped,
      asker: { reasonCode: intake.value.reasonCode, email: intake.value.email, proofs: await ownerProofRows(intake.value.email), siteToken: siteTokenFor(intake.value.email), ownerReports: ownerReportsLoader(intake.value.email), auditProbe: probeAuditFor(intake.value.email) },
      maxPages: intake.value.pages,
      maxDepth: intake.value.depth,
      pageLang: intake.value.pageLang,
      section: intake.value.section,
      targeted: intake.value.targeted === false ? false : undefined,
      passive: !!intake.value.compareWith,
      staging: intake.value.staging === true,
      stagingAuth: intake.value.staging === true ? stagingAuth : null,
      baselineUrl: intake.value.baselineUrl || "",
      indexNowKey: intake.value.indexNowKey,
      indexNow: intake.value.indexNowKey ? { key: intake.value.indexNowKey } : undefined,
      customer: true,
      browse: browseForReview,
      pagespeed: process.env.PAGESPEED_KEY ? (url) => urlReview.pageSpeed(url, process.env.PAGESPEED_KEY) : undefined,
      crux: process.env.CRUX_KEY || process.env.PAGESPEED_KEY ? (url) => urlReview.cruxHistory(url, process.env.CRUX_KEY || process.env.PAGESPEED_KEY) : undefined,
      webrisk: process.env.WEBRISK_KEY && intake.value.staging !== true ? (url) => urlReview.webRisk(url, process.env.WEBRISK_KEY) : undefined,
      doh: lookalikes.doh,
      places: intake.value.staging === true ? undefined : findPlaces(),
      gscExtras: (reviewUrl) =>
        gscLiveFetch.fetchCustomerGscExtras({
          store: reviewAuth.firestoreStore(getFirestore()),
          email: signedIn.email,
          env: process.env,
          reviewUrl,
          fetch
        })
    });
    const record = urlReview.intakeRecord(intake.value, report, Object.assign({
      ip,
      deviceId,
      creditId: decision.consumeId || "",
      userAgent: req.get("user-agent"),
      acceptLanguage: req.get("accept-language")
    }, await placeOf(runId)));
    record.signInProvider = signedIn.provider;
    if (testRun) record.test = true;
    if (free) Object.assign(record, { paid: true, free: true, priceUsd: 0 });
    if (decision.pass) {
      Object.assign(record, { paid: true, priceUsd: decision.pass.extrasUsd, passId: decision.pass.id, passPlan: decision.pass.plan });
      if (reviewOffers.passAddons(decision.pass.plan).length) record.addons = reviewOffers.passAddons(decision.pass.plan);
    }
    if (report.ownerProof && report.ownerProof.checked) {
      try {
        await rememberSiteProof(intake.value.email, report.ownerProof.host, report.ownerProof.how, "review");
      } catch (error) {
        console.error("Site verification save failed:", error);
      }
    }
    writeLine({ type: "log", text: "Looking for your earlier reviews of " + report.host + "." });
    const history = await previousRun(intake.value.email, report);
    if (history) {
      report.history = history;
      writeLine({ type: "log", text: "Compared with your review of " + report.host + " from " + String(history.previousAt).slice(0, 10) + ": " + history.fixedCount + " fixed, " + history.freshCount + " new." });
    } else writeLine({ type: "log", text: "No earlier review of " + report.host + " under this email." });
    if (base) {
      writeLine({ type: "log", text: "Reading the Tranco ranks and your score history for both sites." });
      let [ownRank, rivalRank] = await ranksPromise;
      if (urlReview.registryDomain(report.host) !== asked) rivalRank = await reviewMarket.trancoRank(urlReview.registryDomain(report.host));
      const trail = await scoreTrail(intake.value.email, base.report.host, report);
      report.compare = reviewCompare.compareSites(Object.assign({ id: intake.value.compareWith }, base.report), report, { ranks: { own: ownRank, rival: rivalRank }, trail });
      if (report.compare) {
        const rankLine = (host, side) => host + (side.rank ? " is #" + side.rank.toLocaleString("en-US") + " on Tranco" : " is outside the Tranco top million") + (side.score == null ? "" : ", presence " + side.score + "/100");
        writeLine({ type: "log", text: "Compared with your review of " + base.report.host + ": " + report.compare.rivalOnlyCount + " open problems only " + report.host + " has, " + report.compare.ownOnlyCount + " only " + base.report.host + " has, " + report.compare.shared + " both have." });
        writeLine({ type: "log", text: "Market presence: " + rankLine(base.report.host, report.compare.market.own) + "; " + rankLine(report.host, report.compare.market.rival) + "." });
      }
    }
    writeLine({ type: "log", text: "Saving the report." });
    if (!intake.value.compareWith) {
      await seedNearbyRivalsOnReport(report, null);
      if (report.rivals) {
        record.report.rivals = report.rivals;
        record.rivalsAt = report.rivals.at;
      }
    }
    await getFirestore().collection("url_reviews").doc(report.id).set(record);
    if (record.status !== "failed") await recordEgressCrawl(intake.value.url, egressSource, report.id);
    await countReviewed(report);
    await saveReviewThreats(record);
    await rememberReview(record.status === "stopped" ? "stopped" : "report", record);
    const score = report.insights && report.insights.score ? report.insights.score.overall : null;
    await reviewProcess(record.status === "stopped" ? "cancelled" : "done", { step: record.status === "stopped" ? "Stopped" : score == null ? "Report saved" : "Score " + score + "/100", link: customerMail.pageUrl("en", { report: report.id }) });
    if (record.status === "stopped") await saveRunLog("stopped");
    await mailReviewedSites(ip, record);
    if (record.report && record.report.compare) await mailComparison(compareMail.runNotice(record));
    writeLine({ type: "log", text: "Report saved. Emailing a copy to " + intake.value.email + "." });
    // Unpaid reports stream a frosted copy (#2082). Campaign first-view (#4864 / #5231): one free full
    // unlock on this done line only — the stored row stays unpaid so Your Reviews reopen stays frosted.
    let campaignOnce = false;
    if (record.paid !== true && campaignClaim.active(process.env)) {
      try {
        const claimed = await campaignClaim.claim(getFirestore(), {
          email: intake.value.email,
          reportId: report.id,
          row: Object.assign({ id: report.id }, record),
        });
        if (claimed && claimed.ok) campaignOnce = true;
      } catch (error) {
        console.error("Campaign free claim failed for " + report.id + ":", error);
      }
    }
    const openFull = record.paid === true || campaignOnce;
    const shown = openFull
      ? urlReview.attachLocalFixPack(report, intake.value.lang)
      : Object.assign(urlReview.previewReport(report), report.compare ? { compare: report.compare } : {});
    const liveBrand = await brandingForEmail(intake.value.email);
    writeLine({
      type: "done",
      report: shown,
      frameworks: record.frameworks,
      paid: openFull,
      free: record.free === true,
      campaignOnce: campaignOnce || undefined,
      priceUsd: record.priceUsd,
      branding: liveBrand ? { companyName: liveBrand.companyName, logoDataUrl: liveBrand.logoDataUrl || "" } : null
    });
    try {
      await mailReportToAsker(record);
    } catch (error) {
      console.error("Report mail to the asker failed:", error);
    }
    try {
      await queueOwnerNotice(record);
    } catch (error) {
      console.error("Owner notice queue failed:", error);
    }
    res.end();
  } catch (error) {
    console.error("URL review failed:", stagingAuth ? hide(error && error.stack) : error);
    if (error && error.code === "egress-cooldown") {
      writeLine({
        type: "error",
        error: error.message,
        code: error.code,
        retryAfterSec: error.retryAfterSec || 0,
      });
      if (decision.pass) await giveBackPassRun(decision.pass.id, decision.consumeId);
      else if (usedCredit) {
        try {
          await getFirestore().collection("url_reviews").doc(usedCredit.id).delete();
        } catch (_) {}
      }
      if (lockedCredit) await unlockCredit(lockedCredit);
      res.end();
      return;
    }
    const failed = {
      runId,
      name: intake.value.name,
      email: intake.value.email,
      requestedUrl: intake.value.url,
      clientUrl: intake.value.clientUrl,
      status: "failed",
      reason: hide(error.message) || "The review failed.",
      creditId: decision.consumeId || ""
    };
    await rememberReview("failed", failed);
    await reviewProcess("failed", { step: failed.reason });
    if (decision.pass) await giveBackPassRun(decision.pass.id, decision.consumeId);
    else if (usedCredit) {
      try {
        // A paid run that fails gives its credit back, so the same review can run again at no charge.
        await usedCredit.update({ status: "run-credit-returned", returnedAt: new Date().toISOString(), runId: runId || "" });
        if (lockedCredit) await unlockCredit(lockedCredit);
        await rememberReview("credit-returned", Object.assign({ deviceId, test: testRun }, failed));
      } catch (returnError) {
        console.error("Credit return failed:", returnError);
      }
    }
    const promise = await saveRunLog("failed", error);
    await mailReviewedSites(ip, failed);
    writeLine(reviewPromise.errorLine(hide(error.message), promise));
    res.end();
  } finally {
    if (stopTimer) clearInterval(stopTimer);
    if (runId) getFirestore().collection("url_review_stops").doc(runId).delete().catch(() => {});
    if (runId) getFirestore().collection("url_review_places").doc(runId).delete().catch(() => {});
  }
}

// 1st gen holds a response until the handler returns, so the run stream is served from 2nd gen.
exports.reviewRun = require('firebase-functions/v2/https').onRequest(
	{
		memory: '512MiB',
		timeoutSeconds: 180,
		concurrency: 1,
		maxInstances: 10,
		secrets: SECRETS.reviewRun,
	},
	async (req, res) => {
		reviewHeaders(req, res);
		if (req.method === 'OPTIONS') {
			res.status(204).send('');
			return;
		}
		const pathName = String(req.path || '/');
		if (req.method === 'POST' && pathName.endsWith('/review/preview')) {
			await runSoftPreview(req, res);
			return;
		}
		if (req.method !== 'POST' || !pathName.endsWith('/review')) {
			res.status(405).json({ error: 'Use POST /review.' });
			return;
		}
		await runReview(req, res, storedPlace);
	}
);

async function reviewTotals() {
	const ref = getFirestore().collection('url_review_stats').doc('totals');
	const snap = await ref.get();
	if (snap.exists) return snap.data();
	const done = getFirestore().collection('url_reviews').where('report.limits.pagesRead', '>', 0);
	const sums = (
		await done
			.aggregate({
				pages: AggregateField.sum('report.limits.pagesRead'),
				reviews: AggregateField.count(),
			})
			.get()
	).data();
	const seeded = { pages: Number(sums.pages) || 0, reviews: Number(sums.reviews) || 0 };
	try {
		await ref.create(Object.assign({ seededAt: FieldValue.serverTimestamp() }, seeded));
	} catch (error) {
		if (error.code !== 6) throw error;
		return (await ref.get()).data();
	}
	return seeded;
}

async function saveReviewThreats(record) {
	if (!record || !record.report) return;
	try {
		await reviewThreats.recordThreats(getFirestore(), record);
	} catch (error) {
		console.error('Review threats update failed:', error);
	}
	try {
		await fixDiffWire.enqueueFromRecord(getFirestore(), record, {
			passive: !!(record.report && record.report.limits && record.report.limits.passive),
		});
	} catch (error) {
		console.error('Fix-diff desk enqueue failed:', error);
	}
}

async function countReviewed(report) {
	const pages = Number(report && report.limits && report.limits.pagesRead) || 0;
	if (!pages) return;
	try {
		const ref = getFirestore().collection('url_review_stats').doc('totals');
		if (!(await ref.get()).exists) {
			await reviewTotals();
			return;
		}
		await ref.set(
			{
				pages: FieldValue.increment(pages),
				reviews: FieldValue.increment(1),
				updatedAt: FieldValue.serverTimestamp(),
			},
			{ merge: true }
		);
	} catch (error) {
		console.error('Review totals update failed:', error);
	}
}

async function previousRun(email, report) {
	if (!email || !report || !report.host || !report.insights) return null;
	try {
		const snap = await getFirestore()
			.collection('url_reviews')
			.where('email', '==', email)
			.select(
				'createdAt',
				'status',
				'softPreview',
				'report.id',
				'report.host',
				'report.fetchedAt',
				'report.softPreview',
				'report.insights.score',
				'report.insights.findings'
			)
			.limit(60)
			.get();
		const prior = urlReview.pickPreviousRun(
			snap.docs.map((doc) => doc.data()),
			report
		);
		return prior ? urlReview.compareRuns(prior.report, report) : null;
	} catch (error) {
		console.error('URL review history failed:', error);
		return null;
	}
}

// The overall score of every finished review of either host under this email, oldest first, with this run last.
async function scoreTrail(email, ownHost, report) {
	const trail = { own: [], rival: [] };
	try {
		const snap = await getFirestore()
			.collection('url_reviews')
			.where('email', '==', email)
			.select('createdAt', 'status', 'report.id', 'report.host', 'report.fetchedAt', 'report.insights.score.overall')
			.limit(120)
			.get();
		snap.docs
			.map((doc) => doc.data())
			.filter(
				(row) =>
					row.report &&
					row.report.id !== report.id &&
					row.status !== 'stopped' &&
					row.report.insights &&
					row.report.insights.score
			)
			.sort((a, b) =>
				String(a.report.fetchedAt || a.createdAt).localeCompare(String(b.report.fetchedAt || b.createdAt))
			)
			.forEach((row) => {
				const side = row.report.host === ownHost ? trail.own : row.report.host === report.host ? trail.rival : null;
				if (side) side.push({ at: row.report.fetchedAt || row.createdAt, overall: row.report.insights.score.overall });
			});
	} catch (error) {
		console.error('URL review score trail failed:', error);
	}
	if (report.insights && report.insights.score)
		trail.rival.push({ at: report.fetchedAt, overall: report.insights.score.overall });
	return trail;
}

exports.reviewBrowser = require('firebase-functions/v2/https').onRequest(
	{
		region: 'europe-west1',
		memory: '4GiB',
		cpu: 4,
		concurrency: 1,
		// At least sweepConcurrency + outreachConcurrency in ops-schedule.js, with room for people's reviews.
		maxInstances: 12,
		timeoutSeconds: 120,
		secrets: SECRETS.reviewBrowser,
		// Renders untrusted pages, so it runs as an account whose only grant is secretAccessor on BROWSER_KEY.
		serviceAccount: 'review-browser@carlosm-interactive-cv.iam.gserviceaccount.com',
	},
	async (req, res) => {
		const key = process.env.BROWSER_KEY || '';
		const given = String(req.get('x-review-key') || '');
		const crypto = require('crypto');
		if (
			req.method !== 'POST' ||
			!key ||
			given.length !== key.length ||
			!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key))
		) {
			res.status(403).json({ ok: false, error: 'Not allowed.' });
			return;
		}
		const job = req.body || {};
		const stream = job.stream === true && job.kind !== 'pdf';
		const line = (payload) => {
			if (!res.writableEnded) res.write(JSON.stringify(payload) + '\n');
		};
		if (stream) {
			res.status(200);
			res.set('Content-Type', 'application/x-ndjson; charset=utf-8');
		}
		try {
			const browserJob = require('./url-review-browser');
			const result =
				job.kind === 'pdf'
					? await browserJob.printPdf(job.html)
					: job.kind === 'brave-submit'
						? await browserJob.submitBrave(job.urls)
						: await browserJob.browse(
								job,
								stream ? (text) => line({ type: 'log', text }) : null,
								stream ? (start) => line({ type: 'start', start }) : null
							);
			if (stream) {
				line({ type: 'done', result });
				res.end();
			} else res.status(200).json(result);
		} catch (error) {
			console.error('Browser pass failed:', error);
			const failed = { ok: false, error: String((error && error.message) || 'browser error').slice(0, 120) };
			if (stream) {
				line({ type: 'done', result: failed });
				res.end();
			} else res.status(200).json(failed);
		}
	}
);

// Admin Statistics (js/admin-jarvis.js): server-only numbers, external sources, and owner actions. See functions/jarvis.js.
const jarvis = require('./jarvis');
const jarvisCore = require('./jarvis-core');
const jarvisSum = (field) => AggregateField.sum(field);
const jarvisSources = require('./jarvis-sources');
const jarvisIndex = require('./jarvis-index');
const jarvisPush = require('./jarvis-push');
const jarvisReview = require('./jarvis-review');
const cube = require('./cube');
const jarvisNotify = require('./jarvis-notify');
const jarvisMailPush = require('./jarvis-mail-push');
const jarvisWebPush = require('./jarvis-webpush');
const jarvisDevice = require('./jarvis-device');

// A push failure is logged and never stops the owner email it mirrors.
async function pushOwner(msg) {
	if (!msg) return null;
	try {
		const db = getFirestore();
		return await jarvisPush.send(getMessaging(), db, await jarvisPush.targets(db, msg.kind), msg);
	} catch (error) {
		console.error('Jarvis push failed:', error && error.message);
		return null;
	}
}
const jarvisSocial = require('./jarvis-social');
const socialHubAdmin = require('./social-hub-admin');
const jarvisStudio = require('./jarvis-studio');
const jarvisMarketing = require('./jarvis-marketing');
const jarvisTargets = require('./jarvis-targets');
const jarvisGeo = require('./jarvis-geo');
const jarvisGeoTime = require('./jarvis-geo-time');
const jarvisGeoActions = require('./jarvis-geo-actions');
const jarvisGeoCost = require('./jarvis-geo-cost');
const jarvisCalendar = require('./jarvis-calendar');
const jarvisOutreach = require('./jarvis-outreach');
const jarvisAddresses = require('./jarvis-addresses');
const jarvisEngagement = require('./jarvis-engagement');
const metaScout = require('./meta-scout');
const ownerTags = require('./owner-tags');
const engagementMac = require('./engagement-mac');
const engagementReddit = require('./engagement-reddit');
const jarvisPageSpeed = require('./jarvis-pagespeed');

// The daily PageSpeed routine's PRs (#1978): pushes go to the alerts kind, outcomes to the actions log.
async function pageSpeedDeps(by) {
	const db = getFirestore();
	const hours = jarvisActions.cleanSettings((await jarvis.readSettings(db)).actions).countdownHours;
	return {
		fetchImpl: fetch,
		db,
		now: Date.now(),
		by,
		hours,
		token: await githubApp.token(),
		push: pushOwner,
		log: (entry) => jarvisActions.log(db, Object.assign({ by }, entry), Date.now()).catch(() => null),
	};
}

function engagementDeps() {
	return {
		db: getFirestore(),
		fetch,
		env: process.env,
		now: Date.now(),
		inc: (n) => FieldValue.increment(n),
		push: pushOwner,
		keys: bookingKeys(),
		site: customerMail.SITE,
		githubToken: () => githubApp.token(),
		mail: (m) =>
			sendOwnerEmail({
				subject: m.subject,
				intro: m.intro,
				rows: m.rows,
				body: m.body,
				eyebrow: 'Jarvis',
				respondUrl: jarvis.ADMIN_URL.replace(/#.*/, '#stats/engagement/7'),
				buttonLabel: 'Open Engagement',
			}),
	};
}

async function socialProposals() {
	const get = (file) =>
		fetch(customerMail.SITE + '/assets/social/' + file + '?t=' + Date.now(), {
			cache: 'no-store',
			signal: AbortSignal.timeout(10000),
		});
	const [res, roundups] = await Promise.all([get('proposals.json'), get('sweep-roundups.json').catch(() => null)]);
	if (!res.ok) throw new Error('The proposals list answered ' + res.status + '.');
	const extra = roundups && roundups.ok ? await roundups.json().catch(() => null) : null;
	return socialHubAdmin.mergeProposals(await res.json(), extra);
}

async function jarvisSocialDecide(id, decision, now) {
	const proposal = ((await socialProposals()).proposals || []).find((p) => p && p.id === String(id || ''));
	if (!proposal) throw new Error('That proposal is no longer in the list.');
	const ref = getFirestore().collection('socialHub').doc('live');
	const today = new Date(now - 5 * 3600 * 1000).toISOString().slice(0, 10);
	await getFirestore().runTransaction(async (tx) => {
		const next = jarvisSocial.decide(jarvisSocial.state((await tx.get(ref)).data()), proposal, decision, today);
		tx.set(ref, { json: JSON.stringify(next), updatedAt: FieldValue.serverTimestamp() });
	});
	return { id: proposal.id, decision };
}

/** Approve or dismiss every waiting social hub proposal (#4579). */
async function jarvisSocialDecideAll(decision, now) {
	if (decision !== 'approved' && decision !== 'dismissed') throw new Error('Decide approved or dismissed.');
	const book = await socialProposals();
	const liveSnap = await getFirestore().collection('socialHub').doc('live').get();
	const pending = jarvisSocial.pending(book.proposals, jarvisSocial.state(liveSnap.data()), 50);
	const results = [];
	for (const p of pending) {
		try {
			results.push(Object.assign(await jarvisSocialDecide(p.id, decision, now), { ok: true }));
		} catch (error) {
			results.push({ id: p.id, ok: false, error: String((error && error.message) || error).slice(0, 160) });
		}
	}
	const ok = results.filter((r) => r.ok).length;
	return {
		decision,
		approved: decision === 'approved' ? ok : 0,
		dismissed: decision === 'dismissed' ? ok : 0,
		failed: results.length - ok,
		total: results.length,
		results,
		message: !results.length
			? 'No social proposals are waiting.'
			: (decision === 'approved' ? 'Approved ' : 'Dismissed ') + ok + (results.length - ok ? ' (' + (results.length - ok) + ' failed)' : '') + '.',
	};
}

// Hourly: each social post Jarvis newly proposes pushes with Post and Skip, at most 3 an hour (#1670).
async function jarvisSocialRun() {
	const db = getFirestore();
	const ref = db.collection('jarvis_watch').doc('social');
	const [state, book, live] = await Promise.all([
		ref.get(),
		socialProposals(),
		db.collection('socialHub').doc('live').get(),
	]);
	const pending = jarvisSocial.pending(book.proposals, jarvisSocial.state(live.data()));
	const fresh = jarvisMailPush.socialDue(pending, state.exists ? state.data().seen : null, 3);
	for (const p of fresh) await pushOwner(jarvisMailPush.socialMessage(p));
	const seen = Array.from(
		new Set(
			((state.exists && state.data().seen) || []).concat(
				state.exists ? fresh.map((p) => p.id) : pending.map((p) => p.id)
			)
		)
	).slice(-300);
	await ref.set({ seen, at: new Date().toISOString() });
	return fresh.length + ' social pushed';
}

// A notification button (#1670): ref names the thing, act what to do with it. Returns the line the notification shows after.
async function jarvisNotifyAct(body, by) {
	const db = getFirestore();
	const now = Date.now();
	const { type, id, act } = jarvisMailPush.parseAct(body.ref, body.act);
	if (type === 'message' || type === 'rating') {
		const text = String(body.text || '')
			.trim()
			.slice(0, 5000);
		if (text.length < 10) throw new Error('A reply needs at least 10 characters.');
		const ref = db.collection(type === 'message' ? 'messages' : 'ratings').doc(id);
		await db.runTransaction(async (tx) => {
			const snap = await tx.get(ref);
			if (!snap.exists) throw new Error('That ' + type + ' is gone.');
			if (snap.get('response')) throw new Error('It already has a reply.');
			tx.update(ref, { response: text, respondedAt: FieldValue.serverTimestamp(), isPublicResponse: false });
		});
		return { message: 'Reply sent.' };
	}
	if (type === 'owner-reply') {
		const ref = db.collection('url_review_owner_replies').doc(id.replace(/[^a-f0-9]/g, '').slice(0, 32) || '-');
		const snap = await ref.get();
		if (!snap.exists) throw new Error('That reply is gone.');
		const row = snap.data();
		const out = await decideOwnerReply(ref, row, act, act === 'resend' ? jarvisMailPush.proposedAddress(row) : '');
		if (out.conflict) throw new Error('This reply was already decided.');
		if (!out.saved) throw new Error(out.problem);
		return {
			message:
				out.problem ||
				{
					resend: 'Sent to ' + out.row.decidedEmail + '.',
					stop: 'Stopped.',
					unlist: 'Unlisted.',
					done: 'Marked done.',
				}[act],
		};
	}
	if (type === 'rerun-held') {
		if (act === 'send-all') {
			const out = await jarvisClickAction({ action: 'rerun-held' }, by);
			return {
				message:
					out.done +
					' sent' +
					(out.failed ? ', ' + out.failed + ' failed' : '') +
					(out.left ? ', ' + out.left + ' left' : '') +
					'.',
			};
		}
		let dropped = 0;
		for (const h of await jarvisHeld()) if (await releaseHeldRerun(h.id, false, by)) dropped += 1;
		return { message: dropped + ' dropped.' };
	}
	if (type === 'ops') {
		const known = new Set(ops.JOBS.filter((row) => row.host !== 'github').map((row) => row.job));
		const jobs = id.split(',').filter((job) => known.has(job));
		if (!jobs.length) throw new Error('None of those jobs can be started from here.');
		for (const job of jobs) await jarvisClickAction({ action: 'run-job', job }, by);
		return { message: 'Started ' + jobs.join(', ') + '.' };
	}
	if (type === 'proposal') {
		if (act === 'run' || act === 'close') {
			const run = await jarvisProposals.savedRun(db, id, now);
			if (act === 'close' && run.action !== 'pagespeed-merge') throw new Error('Only a PageSpeed PR closes from here.');
			const out = await jarvisClickAction(
				Object.assign({}, run, act === 'close' ? { action: 'pagespeed-close' } : {}, { proposal: id }),
				by
			);
			if (out.note) return { message: out.note, live: 'proposal' };
			const said = String(
				out.ran ? out.ran + (out.action === 'run-job' ? ' started' : '') : (out.done || 0) + ' done'
			).replace(/\.$/, '');
			return {
				message: run.label + ': ' + said + (out.failed ? ', ' + out.failed + ' failed' : '') + '.',
				live: 'proposal',
			};
		}
		await jarvisProposals.mark(db, { key: id, status: act }, by, now);
		return { message: act === 'done' ? 'Marked done.' : 'Dismissed.', live: 'proposal' };
	}
	if (type === 'notice') {
		const out = await decideOwnerNotice(id, act === 'send', '', by);
		if (out.error) throw new Error(out.error);
		return { message: out.status === 'sent' ? 'Sent to ' + out.email + '.' : 'Skipped.' };
	}
	if (type === 'owner-tags') return ownerTags.decide(Object.assign(engagementDeps(), { now }), id, act, body.text, by);
	if (type === 'engagement' || type === 'engagement-dm') {
		const out = await jarvisEngagement.decide(
			Object.assign(engagementDeps(), { now }),
			Object.assign({ key: id, decision: act, text: body.text }, type === 'engagement-dm' ? { what: 'dm' } : {}),
			by
		);
		return { message: out.message, live: type };
	}
	if (type === 'countdown' && /^pagespeed-/.test(id)) {
		return jarvisPageSpeed.countdownAct(
			Object.assign(await pageSpeedDeps(by), { decide: (b) => jarvisCountdownDecide(b, by) }),
			id,
			act
		);
	}
	if (type === 'countdown') return { message: (await jarvisCountdownDecide({ id, act }, by)).message };
	if (type === 'pagespeed') {
		const deps = Object.assign(await pageSpeedDeps(by), { pr: Number(id) });
		return act === 'merge' ? jarvisPageSpeed.merge(deps) : jarvisPageSpeed.close(deps);
	}
	await jarvisSocialDecide(id, act, now);
	return { message: act === 'approved' ? 'Added to the hub queue.' : 'Skipped.', live: 'social' };
}

// The latest run of each posting workflow, for the Social hub panel.
async function socialRuns() {
	const token = await githubApp.token();
	if (!token) return [];
	return Promise.all(
		jarvisSocial.WORKFLOWS.map(async (w) => {
			const run = ((
				await githubGet('/repos/' + BUG_REPO + '/actions/workflows/' + w.file + '/runs?per_page=1', token).catch(
					() => ({})
				)
			).workflow_runs || [])[0];
			return {
				name: w.name,
				file: w.file,
				status: run ? run.status : '',
				conclusion: run ? run.conclusion || '' : '',
				event: run ? run.event : '',
				at: run ? run.created_at : '',
				url: run ? run.html_url : '',
			};
		})
	);
}
const jarvisShare = require('./jarvis-share');
const SHARE_BUCKET = 'carlosm-interactive-cv.firebasestorage.app';
const SHARE_WORKFLOW = 'social-inbox.yml';

// The uploaded file, checked against the inbox path and the media types the workflow can render.
async function shareMedia(path) {
	const clean = jarvisShare.inboxPath(path);
	if (!clean) throw new Error('Upload the media to social-inbox/ first.');
	const file = getStorage().bucket(SHARE_BUCKET).file(clean);
	const [exists] = await file.exists();
	if (!exists) throw new Error('The upload is not in storage yet; try again.');
	const [meta] = await file.getMetadata();
	const kind = jarvisShare.mediaKind(meta.contentType);
	if (!kind) throw new Error('Share a JPG, PNG or WebP photo, or an MP4, MOV or WebM video.');
	return { file, meta, kind, path: clean };
}

async function shareDraft(body) {
	const media = await shareMedia(body.path);
	const caption = String(body.caption || '')
		.trim()
		.slice(0, 3000);
	if (!caption) throw new Error('Write a caption first; Jarvis drafts the posts from it.');
	let text = '';
	try {
		text = await jarvis.gemini(fetch, process.env, jarvisShare.draftPrompt(caption, media.kind === 'video'), 2400);
	} catch (error) {
		text = '';
	}
	const draft = jarvisShare.cleanDraft(text, caption, media.kind === 'video');
	const ref = getFirestore().collection('social_inbox').doc();
	await ref.set({
		path: media.path,
		kind: media.kind,
		contentType: media.meta.contentType,
		size: Number(media.meta.size) || 0,
		caption,
		draft,
		gemini: !!text,
		status: 'draft',
		createdAt: FieldValue.serverTimestamp(),
	});
	return {
		id: ref.id,
		kind: media.kind,
		draft,
		note: text ? '' : 'Gemini did not answer, so every post starts from your caption.',
	};
}

async function shareQueue(body) {
	const token = await githubApp.token();
	if (!token)
		throw new Error(
			'No GitHub token is set (GITHUB_APP_ID in functions/.env with GITHUB_APP_PRIVATE_KEY in Secret Manager), so Jarvis cannot start the post workflow.'
		);
	const ref = getFirestore()
		.collection('social_inbox')
		.doc(String(body.id || 'x'));
	const snap = await ref.get();
	if (!snap.exists) throw new Error('That draft is gone.');
	const doc = snap.data();
	if (doc.status !== 'draft') throw new Error('That post is already ' + doc.status + '.');
	const media = await shareMedia(doc.path);
	const video = media.kind === 'video';
	const draft = jarvisShare.cleanDraft(
		Object.assign({}, doc.draft, body.draft && typeof body.draft === 'object' ? body.draft : {}),
		doc.caption,
		video
	);
	const tokenId = (media.meta.metadata || {}).firebaseStorageDownloadTokens || crypto.randomUUID();
	await media.file.setMetadata({ metadata: { firebaseStorageDownloadTokens: tokenId } });
	const url =
		'https://firebasestorage.googleapis.com/v0/b/' +
		SHARE_BUCKET +
		'/o/' +
		encodeURIComponent(media.path) +
		'?alt=media&token=' +
		tokenId;
	await github(
		'/repos/' + BUG_REPO + '/actions/workflows/' + SHARE_WORKFLOW + '/dispatches',
		{ ref: 'main', inputs: { id: ref.id, media_url: url, media_type: media.kind, entry: JSON.stringify(draft) } },
		token
	);
	await ref.update({ draft, status: 'queued', queuedAt: FieldValue.serverTimestamp() });
	return {
		id: ref.id,
		note: 'Queued. The hub page goes live first, then Buffer and the Facebook Page post it in about 30 minutes.',
	};
}

async function shareList() {
	const token = await githubApp.token();
	const docs = (await getFirestore().collection('social_inbox').orderBy('createdAt', 'desc').limit(10).get()).docs;
	const runs = token
		? (
				await githubGet(
					'/repos/' + BUG_REPO + '/actions/workflows/' + SHARE_WORKFLOW + '/runs?per_page=20',
					token
				).catch(() => ({}))
			).workflow_runs || []
		: [];
	return docs.map((d) => {
		const x = d.data();
		const run = runs.find((r) => String(r.display_title || '').includes(d.id));
		const at = x.createdAt && x.createdAt.toDate ? x.createdAt.toDate().toISOString() : '';
		const status =
			x.status === 'queued' && run
				? run.status !== 'completed'
					? 'posting'
					: run.conclusion === 'success'
						? 'posted'
						: 'failed'
				: x.status;
		return {
			id: d.id,
			kind: x.kind,
			caption: x.caption,
			title: (x.draft || {}).title || '',
			status,
			at,
			url: run ? run.html_url : '',
			draft: x.status === 'draft' ? x.draft : undefined,
		};
	});
}

async function shareDrop(body) {
	const ref = getFirestore()
		.collection('social_inbox')
		.doc(String(body.id || 'x'));
	const snap = await ref.get();
	if (!snap.exists) return { dropped: false };
	if (snap.data().status !== 'draft') throw new Error('Only a draft can be dropped; this one is already queued.');
	const path = jarvisShare.inboxPath(snap.data().path);
	if (path) await getStorage().bucket(SHARE_BUCKET).file(path).delete({ ignoreNotFound: true });
	await ref.delete();
	return { dropped: true };
}

const jarvisProposals = require('./jarvis-proposals');
const jarvisActions = require('./jarvis-actions');
const jarvisCountdown = require('./jarvis-countdown');
const jarvisSnap = require('./jarvis-snapshot');
const dayRows = require('./jarvis-days');
const changeLedger = require('./jarvis-ledger');
const jarvisSections = require('./jarvis-sections');
const jarvisLive = require('./jarvis-live');
const jarvisDigest = require('./jarvis-digest');
const jarvisGithub = require('./jarvis-github');
const jarvisGithubFix = require('./jarvis-github-fix');
const jarvisWorker = require('./jarvis-worker');

// A URL shared to the Jarvis app: the owner's own review, run like a sweep review and pushed to the phone that asked.
exports.jarvisReviewRun = functions
	.runWith({ timeoutSeconds: 540, memory: '1GB', secrets: SECRETS.jarvisReviewRun })
	.firestore.document('jarvis_reviews/{id}')
	.onCreate(async (snap) => {
		const row = snap.data() || {};
		const db = getFirestore();
		const tokens = row.token ? [row.token] : row.quiet === true ? [] : await jarvisPush.targets(db, 'alerts');
		const startedAt = Date.now();
		await snap.ref.update({ status: 'running', startedAt: new Date(startedAt).toISOString() });
		const desk = (state, extra) =>
			jarvisProcess(
				jarvisProcesses.deskRow(
					snap.id,
					state,
					Object.assign({ url: row.url, startedAt: new Date(startedAt).toISOString() }, extra)
				)
			);
		await desk('running', { step: 'Analyzing the site' });
		try {
			const value = jarvisReview.intake(row);
			const report = await urlReview.reviewTarget(value.url, {
				mentions: false,
				log: () => {},
				stopped: () => Date.now() - startedAt > jarvisReview.LIMIT_MS,
				asker: {
					reasonCode: value.reasonCode,
					email: value.email,
					proofs: await ownerProofRows(value.email),
					siteToken: siteTokenFor(value.email),
					ownerReports: ownerReportsLoader(value.email),
					auditProbe: probeAuditFor(value.email),
				},
				browse: browseForReview,
				pagespeed: process.env.PAGESPEED_KEY
					? (page) => urlReview.pageSpeed(page, process.env.PAGESPEED_KEY)
					: undefined,
				crux:
					process.env.CRUX_KEY || process.env.PAGESPEED_KEY
						? (page) => urlReview.cruxHistory(page, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
						: undefined,
				webrisk: process.env.WEBRISK_KEY ? (page) => urlReview.webRisk(page, process.env.WEBRISK_KEY) : undefined,
				doh: lookalikes.doh,
				places: findPlaces(),
			});
			const record = Object.assign(urlReview.intakeRecord(value, report, {}), {
				source: 'jarvis',
				paid: true,
				free: true,
				priceUsd: 0,
			});
			await db.collection('url_reviews').doc(record.id).set(record);
			await countReviewed(record.report);
			await saveReviewThreats(record);
			const linkUrl = new URL(customerMail.pageUrl(value.lang, { report: record.id }));
			linkUrl.searchParams.set('utm_source', 'jarvis');
			linkUrl.searchParams.set('utm_medium', 'push');
			const link = linkUrl.toString();
			const push =
				row.quiet === true
					? null
					: await jarvisPush.send(getMessaging(), db, tokens, jarvisReview.doneMessage(report, link));
			const score = report.insights && report.insights.score ? report.insights.score.overall : null;
			await snap.ref.update({
				status: 'done',
				reportId: record.id,
				score: score == null ? null : score,
				link,
				push,
				doneAt: new Date().toISOString(),
			});
			await desk('done', { step: score == null ? 'Report ready' : 'Score ' + score + '/100', link });
		} catch (error) {
			const reason = String((error && error.message) || error).slice(0, 200);
			console.error('Jarvis review of ' + row.url + ' failed:', error);
			const push =
				row.quiet === true
					? null
					: await jarvisPush
							.send(getMessaging(), db, tokens, jarvisReview.failedMessage(row.url, reason))
							.catch(() => null);
			await snap.ref.update({ status: 'failed', error: reason, push, doneAt: new Date().toISOString() });
			await desk('failed', { step: reason });
		}
	});

// The free re-review after a fix (#3102): the desk marking a request done, or the client's free re-check, queues it.
exports.fixRereview = functions
	.runWith({ timeoutSeconds: 540, memory: '1GB', secrets: SECRETS.fixRereview })
	.firestore.document(fixRereview.COLLECTION + '/{id}')
	.onWrite(async (change) => {
		const before = change.before.exists ? change.before.data() : null;
		const request = change.after.exists ? change.after.data() : null;
		if (!fixRereview.due(before, request)) return;
		const ref = change.after.ref;
		const db = getFirestore();
		let claimed = false;
		await db.runTransaction(async (tx) => {
			const now = (await tx.get(ref)).data() || {};
			if (!now.rereview || now.rereview.status !== 'queued' || now.rereview.at !== request.rereview.at) return;
			tx.update(ref, {
				rereview: Object.assign({}, now.rereview, { status: 'running', startedAt: new Date().toISOString() }),
			});
			claimed = true;
		});
		if (!claimed) return;
		const deps = fixDeps();
		try {
			const originalSnap = await db
				.collection('url_reviews')
				.doc(String(request.reportId || '-'))
				.get();
			if (!originalSnap.exists) throw new Error('The report this fix belongs to is gone.');
			const original = originalSnap.data() || {};
			const goal = fixRereview.target(original);
			if (!goal.url) throw new Error('The report has no address to review again.');
			const startedAt = Date.now();
			const report = await urlReview.reviewTarget(goal.url, {
				log: () => {},
				stopped: () => Date.now() - startedAt > 420000,
				staging: original.staging === true,
				maxPages: goal.options.pages,
				maxDepth: goal.options.depth,
				pageLang: goal.options.pageLang,
				section: goal.options.section,
				targeted: goal.options.targeted === false ? false : undefined,
				asker: {
					reasonCode: original.reasonCode || 'own',
					email: goal.email,
					proofs: await ownerProofRows(goal.email),
					siteToken: siteTokenFor(goal.email),
					ownerReports: ownerReportsLoader(goal.email),
					auditProbe: probeAuditFor(goal.email),
				},
				indexNowKey: (original.intake && original.intake.indexNowKey) || '',
				indexNow:
					original.intake && original.intake.indexNowKey
						? { key: original.intake.indexNowKey }
						: undefined,
				customer: true,
				browse: browseForReview,
				pagespeed: process.env.PAGESPEED_KEY
					? (page) => urlReview.pageSpeed(page, process.env.PAGESPEED_KEY)
					: undefined,
				crux:
					process.env.CRUX_KEY || process.env.PAGESPEED_KEY
						? (page) => urlReview.cruxHistory(page, process.env.CRUX_KEY || process.env.PAGESPEED_KEY)
						: undefined,
				webrisk: process.env.WEBRISK_KEY ? (page) => urlReview.webRisk(page, process.env.WEBRISK_KEY) : undefined,
				places: findPlaces(),
			});
			const record = fixRereview.rereviewRecord(
				urlReview.intakeRecord(
					Object.assign({}, goal.options, {
						url: goal.url,
						name: goal.name,
						email: goal.email,
						lang: goal.lang,
						reasonCode: original.reasonCode,
					}),
					report,
					{}
				),
				original,
				change.after.id
			);
			const result = fixRereview.beforeAfter(original.report, record.report, request.findings);
			record.report = watchCases.withRegressions(
				record.report,
				watchCases.regressions(original.report, record.report, result)
			);
			await db.collection('url_reviews').doc(record.id).set(record);
			await countReviewed(record.report);
			await saveReviewThreats(record);
			await ref.update(fixRereview.finishedPatch(request, record.id, result));
			const mailed = await Promise.allSettled([
				deps.mailCustomer(
					request.lang,
					request.email,
					fixMail.afterMail(request, record.id, result),
					'url-review-fix-rereview'
				),
				deps.mailOwner(fixRereview.ownerNotice(request, record.id, result, deps.deskUrl)),
			]);
			const failed = mailed
				.filter((out) => out.status === 'rejected')
				.map((out) => String((out.reason && out.reason.message) || out.reason).slice(0, 200));
			if (failed.length) await ref.update({ mailError: failed.join('; ') });
		} catch (error) {
			console.error('Fix re-review of ' + change.after.id + ' failed:', error);
			await ref.update(fixRereview.failedPatch(error));
			await deps
				.mailOwner({
					subject: 'Fix re-review failed: ' + (request.host || change.after.id),
					intro: 'The free re-review did not finish. Run it again from the review desk.',
					rows: [{ label: 'Error', value: String((error && error.message) || error).slice(0, 300) }],
					respondUrl: deps.deskUrl,
					buttonLabel: 'Open the review desk',
				})
				.catch(() => {});
		}
	});

// Each status of a Cube run is a step in Jarvis's Processes (#2548).
const cubeProcess = (id, run) =>
	jarvisProcess(
		jarvisProcesses.cubeRow(id, run, run.reviewId ? customerMail.pageUrl('en', { report: run.reviewId }) : '')
	);

// GitHub's workflow_run webhook on the repo (#2548): each start and finish of a push, schedule or dispatch run goes
// to Jarvis's Processes. Signed with GITHUB_WEBHOOK_SECRET; pull request CI is left out (jarvis-processes.js).
const GITHUB_JOB_FILES = ops.JOBS.filter((row) => row.host === 'github').map((row) => row.job);
exports.jarvisGithubHook = functions
	.runWith({ timeoutSeconds: 30, memory: '256MB', secrets: SECRETS.jarvisGithubHook })
	.https.onRequest(async (req, res) => {
		if (req.method !== 'POST') {
			res.status(405).json({ error: 'POST only.' });
			return;
		}
		if (!jarvisProcesses.signed(process.env.GITHUB_WEBHOOK_SECRET, req.rawBody, req.get('x-hub-signature-256'))) {
			res.status(401).json({ error: 'Bad signature.' });
			return;
		}
		const row =
			req.get('x-github-event') === 'workflow_run'
				? jarvisProcesses.workflowRow(req.body, { isDeploy: jarvisGithub.isDeploy, jobFiles: GITHUB_JOB_FILES })
				: null;
		const out = row ? await jarvisProcess(row) : null;
		res.json({ ok: true, kept: !!row, changed: !!(out && out.changed) });
	});

// Fediverse ActivityPub inbox (#3841): clean-room receive path (fedify is ~5.9 MB — too heavy here).
// Off unless SOCIAL_INBOX_AP=1. Stores into fediverse_inbox; auto-Accepts Follow when PRIVATE_KEY_PEM is set.
const socialInbox = require('./social-inbox');
exports.socialInbox = functions
	.runWith({ timeoutSeconds: 30, memory: '256MB', maxInstances: 5 })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		try {
			const result = await socialInbox.handleRequest(req, {
				db: socialInbox.enabled() ? getFirestore() : null,
				fetchImpl: fetch,
			});
			if (result.headers) {
				Object.entries(result.headers).forEach(([k, v]) => res.set(k, v));
			}
			res.status(result.status).json(result.body);
		} catch (error) {
			console.error('socialInbox failed:', error);
			res.status(500).json({ error: 'Inbox failed.' });
		}
	});

// Fediverse ActivityPub actor + WebFinger discovery (#3841). Off unless SOCIAL_INBOX_AP=1.
// Aligns actor IRI with SOCIAL_INBOX_AP_ACTOR (same env as social-inbox receive). Outbox reads Creates from Firestore.
// Aligns actor IRI with SOCIAL_INBOX_AP_ACTOR (same env as social-inbox receive). No private keys here.
// Firebase Hosting rewrites /.well-known/webfinger → webfinger and /users/** → socialActor (see firebase.json).
const socialActor = require('./social-actor');
exports.socialActor = functions
	.runWith({ timeoutSeconds: 15, memory: '256MB', maxInstances: 5 })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		try {
			const result = await socialActor.handleActor(req, {
				env: process.env,
				db: socialActor.enabled() ? getFirestore() : null,
			});
			if (result.headers) {
				Object.entries(result.headers).forEach(([k, v]) => res.set(k, v));
			}
			res.status(result.status).json(result.body);
		} catch (error) {
			console.error('socialActor failed:', error);
			res.status(500).json({ error: 'Actor failed.' });
		}
	});

exports.webfinger = functions
	.runWith({ timeoutSeconds: 15, memory: '256MB', maxInstances: 5 })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		try {
			const result = socialActor.handleWebfinger(req, { env: process.env });
			if (result.headers) {
				Object.entries(result.headers).forEach(([k, v]) => res.set(k, v));
			}
			res.status(result.status).json(result.body);
		} catch (error) {
			console.error('webfinger failed:', error);
			res.status(500).json({ error: 'WebFinger failed.' });
		}
	});

exports.cubeRunStart = functions
	.runWith({ timeoutSeconds: 60, memory: '256MB' })
	.firestore.document(cube.RUNS + '/{id}')
	.onCreate(async (snap) => {
		await cubeProcess(snap.id, snap.data() || {});
		try {
			const { access_token: token } = await applicationDefault().getAccessToken();
			await snap.ref.update({ execution: await cube.startJob(fetch, token, snap.id) });
		} catch (error) {
			console.error('Cube run ' + snap.id + ' did not start:', error);
			await snap.ref.update({
				status: 'failed',
				error: String((error && error.message) || error).slice(0, 300),
				finishedAt: new Date().toISOString(),
			});
		}
	});

exports.cubeRunDone = functions.runWith({ timeoutSeconds: 60, memory: "256MB" }).firestore.document(cube.RUNS + "/{id}").onUpdate(async (change) => {
  const run = change.after.data() || {};
  if ((change.before.data() || {}).status !== run.status) await cubeProcess(change.after.id, run);
  if (!cube.finished(change.before.data(), run)) return;
  const db = getFirestore();
  await cube.releaseSample(db, run, change.after.id).catch((error) => console.error("Cube sample slot was not released:", error));
  const tokens = run.token ? [run.token] : await jarvisPush.targets(db, "alerts");
  const link = customerMail.pageUrl("en", { report: run.reviewId });
  await jarvisPush.send(getMessaging(), db, tokens, cube.doneMessage(run, link)).catch((error) => console.error("Cube run push failed:", error));
});

async function jarvisUsers() {
	const users = [];
	let page;
	do {
		const batch = await getAuth().listUsers(1000, page);
		batch.users.forEach((u) => users.push({ created: u.metadata.creationTime, lastSignIn: u.metadata.lastSignInTime }));
		page = batch.pageToken;
	} while (page && users.length < 20000);
	return users;
}

// Sources whose answer does not depend on the range share one cache entry across ranges.
const JARVIS_DAYLESS = new Set(['marketing-sync', 'targets', 'calendar']);

async function jarvisSource(name, days) {
	const settings = await jarvis.readSettings(getFirestore());
	const keys = paypalKeys('live');
	let paypal = null;
	try {
		const creds = urlReview.paypalCredentials(keys);
		paypal = { host: creds.host, token: () => urlReview.paypalAccessToken(creds) };
	} catch (error) {
		paypal = null;
	}
	return jarvisCached(name, JARVIS_DAYLESS.has(name) ? 0 : days, () =>
		jarvisSources.run(name, {
			fetch,
			env: process.env,
			db: getFirestore(),
			now: Date.now(),
			days,
			settings,
			thresholds: jarvisCore.thresholds(settings.thresholds),
			paypal,
			tls: jarvis.tlsDaysLeft,
			listUsers: jarvisUsers,
			github: (scope) => githubApp.token(scope || 'repo'),
			peer: (op) => {
				const ops = [op];
				return op === name ? Promise.resolve(null) : jarvisExternal(ops, days).then((out) => out[op]);
			},
		})
	);
}
const JARVIS_REPORTS = {
	site: (period) => sendPeriodReport(period),
	review: (period) => sendReviewPeriodReport(period),
};

async function jarvisCached(op, days, load) {
	const ref = getFirestore()
		.collection('jarvis_cache')
		.doc(op + '-' + days);
	const snap = await ref.get().catch(() => null);
	const saved = snap && snap.exists ? snap.data() : null;
	if (saved && Date.now() - Date.parse(saved.at) < (jarvis.TTL[op] || jarvisSources.TTL[op] || 60000))
		return Object.assign(JSON.parse(saved.json), { cachedAt: saved.at });
	const fresh = await load();
	const at = new Date().toISOString();
	// A source may set cache:false when a dependency briefly missed (Live Reports publish, #3645).
	const keep = fresh.cache !== false;
	if ('cache' in fresh) delete fresh.cache;
	const json = JSON.stringify(fresh);
	if (keep && json.length < 900000) await ref.set({ at, json }).catch(() => null);
	return Object.assign(fresh, { cachedAt: at });
}

// The external numbers the daily briefing and the watch need, through the same cache as the page.
async function jarvisExternal(ops, days) {
	const env = process.env;
	const now = Date.now();
	const settings = await jarvis.readSettings(getFirestore()).catch(() => ({}));
	const load = {
		health: () =>
			jarvisCached('health', days, () =>
				jarvis.health(getFirestore(), { days, now, thresholds: (settings || {}).thresholds })
			),
		jobs: () => jarvisCached('jobs', 0, async () => ({ ok: true, jobs: await jarvis.jobs(fetch) })),
		github: () => jarvisCached('github', 0, async () => jarvis.github(fetch, await githubApp.token(), { now })),
		uptime: () =>
			Promise.all([
				jarvisCached('uptime', 0, () => jarvis.uptime(fetch, { now })),
				jarvis.uptimeHistory(getFirestore(), now).catch(() => []),
			]).then(([up, history]) => Object.assign({}, up, { history })),
		speed: () => jarvisCached('speed', 0, () => jarvis.speed(urlReview, env)),
		ga4: () => jarvisCached('ga4', days, () => jarvis.ga4(fetch, { days })),
		cloudflare: () => jarvisCached('cloudflare', days, () => jarvis.cloudflare(fetch, env, { days, now })),
		...Object.keys(jarvisSources.SOURCES).reduce((m, name) => {
			m[name] = () => jarvisSource(name, days);
			return m;
		}, {}),
	};
	const out = {};
	await Promise.all(
		ops.map(async (op) => {
			try {
				out[op] = Object.assign({ ok: true }, await load[op]());
			} catch (error) {
				out[op] = { ok: false, error: String(error.message || error).slice(0, 200) };
			}
		})
	);
	return out;
}

// Country dates (#2989): the holiday pauses that start or end today and the dates-ahead push, on the daily briefing's run.
async function jarvisCalendarDaily(db, settings) {
	const now = Date.now();
	const ext = await jarvisExternal(['calendar', 'geo', 'marketing'], 1);
	if (!ext.calendar || ext.calendar.ok === false) return 'calendar not loaded';
	const out = await jarvisCalendar.runDaily(jarvisCalendarCtx(db, now, 'jarvis'), {
		today: jarvisCalendar.bogotaDay(now),
		settings: settings.calendar,
		calendar: ext.calendar,
		geo: ext.geo,
		campaigns: jarvisCampaignRows(ext.marketing),
		pauses: await jarvisCalendar.readPauses(db),
	});
	if (out.paused || out.resumed || out.expired) await jarvisCalendarFresh(db);
	return out;
}

// Map next actions (#3115): Gemini ranks the 30-day rule set when it changes or a day on; a new answer drops the geo caches.
async function jarvisGeoActionsRefresh() {
	const db = getFirestore();
	const geo = (await jarvisExternal(['geo'], 30)).geo;
	const out = await jarvisGeoActions.refresh(
		{
			db,
			now: Date.now(),
			gemini: Gemini.ready(process.env)
				? (prompt, maxTokens) => jarvis.gemini(fetch, process.env, prompt, maxTokens)
				: null,
		},
		geo
	);
	if (out.saved)
		await Promise.all(
			[1, 7, 30, 90, 365]
				.map((d) =>
					db
						.collection('jarvis_cache')
						.doc('geo-' + d)
						.delete()
						.catch(() => null)
				)
				.concat(jarvisSnap.drop(db, ['external']))
		);
	return 'map actions ' + out.note;
}

function jarvisCalendarCtx(db, now, by) {
	const mctx = { fetch, env: process.env, now };
	return {
		db,
		now,
		by,
		ops: {
			campaign: (id, action) => jarvisMarketing.campaignAct(mctx, { id, action }),
			log: (entry) => jarvisActions.log(db, Object.assign({ mode: 'click', by }, entry), Date.now()),
			push: async (msg) =>
				jarvisPush
					.send(getMessaging(), db, await jarvisPush.targets(db, msg.kind), msg)
					.catch((error) => console.error('Jarvis calendar push failed:', error)),
		},
	};
}

const jarvisCampaignRows = (mk) => (mk && mk.campaigns && mk.campaigns.ok !== false && mk.campaigns.rows) || [];

// A pause or resume changes campaign statuses: the calendar, marketing, outreach and geo answers are read again.
async function jarvisCalendarFresh(db) {
	const ids = ['calendar-0'].concat(
		[1, 7, 30, 90, 365].flatMap((d) => ['marketing-' + d, 'outreach-' + d, 'geo-' + d])
	);
	await Promise.all(
		ids
			.map((id) =>
				db
					.collection('jarvis_cache')
					.doc(id)
					.delete()
					.catch(() => null)
			)
			.concat(jarvisSnap.drop(db, ['external']))
	);
}

async function jarvisDaily({ force }) {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const calendar = await jarvisCalendarDaily(db, settings).catch((error) => ({
		error: String(error.message || error).slice(0, 200),
	}));
	const geoHistory = await jarvisGeoHistory(db).catch(
		(error) => 'geo history failed: ' + String(error.message || error).slice(0, 200)
	);
	const phones = await jarvisPush.targets(db, 'briefing');
	if (!settings.mail.daily && !force && !(await jarvisPush.anyTargets(db, 'briefing')))
		return { off: 'off in settings', calendar, geoHistory };
	const now = Date.now();
	const [{ products }, external, goalRows] = await Promise.all([
		jarvis.dailyProducts(db, { now }),
		jarvisExternal(
			[
				'health',
				'jobs',
				'github',
				'uptime',
				'speed',
				'pagespeed',
				'ga4',
				'money',
				'email',
				'social',
				'safety',
				'platform',
				'search',
				'outreach',
				'targets',
				'github-work',
				'calendar',
				'geo',
				'marketing',
				'rescue',
				'fixes',
				'checks',
			],
			1
		),
		jarvis.goals(db, settings, { now, sum: jarvisSum }),
	]);
	const items = jarvisCore.briefing({ products, external, thresholds: settings.thresholds, goals: goalRows });
	let aiText = '';
	const [ranked] = await Promise.all([
		jarvisRanked({
			state: { products, external, thresholds: settings.thresholds, goals: goalRows },
			items,
			days: 1,
			useGemini: settings.mail.gemini,
		}).catch(() => null),
		settings.mail.gemini
			? jarvis
					.brief(fetch, process.env, {
						range: 'last 24 hours',
						products: jarvis.compact(products),
						briefing: items.map((row) => row.level + ': ' + row.text),
						goals: goalRows,
					})
					.then((out) => {
						aiText = out.text;
					})
					.catch(() => null)
			: null,
	]);
	const dateLabel = new Date(now).toLocaleDateString('en-US', {
		timeZone: 'America/Bogota',
		weekday: 'short',
		month: 'short',
		day: 'numeric',
	});
	const mail = jarvis.dailyMail({ products, items, goalRows, aiText, dateLabel });
	const proposalLines = jarvisProposals.mailLines(ranked && ranked.proposals);
	if (proposalLines.length)
		mail.body = ('Proposals, by impact:\n' + proposalLines.join('\n') + '\n\n' + mail.body).slice(0, 12000);
	const actionLines = jarvisActions.briefLines(await jarvisActions.recent(db, 200), now);
	if (actionLines.length) mail.body = (actionLines.join('\n') + '\n\n' + mail.body).slice(0, 12000);
	const sent =
		settings.mail.daily || force
			? await sendOwnerEmail({
					subject: mail.subject,
					intro: mail.intro,
					rows: mail.rows,
					body: mail.body,
					eyebrow: 'Jarvis',
					respondUrl: jarvis.ADMIN_URL,
					buttonLabel: 'Open Jarvis',
				})
			: false;
	const top = ranked && ranked.proposals && ranked.proposals[0];
	if (top)
		await jarvisProposals
			.saveRun(db, top, now)
			.catch((error) => console.error('Jarvis proposal run not saved:', error));
	const push = await jarvisPush
		.send(getMessaging(), db, phones, jarvisPush.briefingMessage({ items, aiText, dateLabel, top }))
		.catch((error) => ({ error: String(error.message || error).slice(0, 200) }));
	return {
		sent: sent !== false,
		push,
		items: items.length,
		goals: goalRows.length,
		gemini: !!aiText,
		proposals: proposalLines.length,
		calendar,
		geoHistory,
	};
}

// The Map's daily history (#3109, jarvis-geo-time.js): yesterday's countries, Instantly's email days and GA4's days per country (backfilled once) and the dated replies.
async function jarvisGeoHistory(db) {
	const now = Date.now();
	const ext = await jarvisExternal(['geo'], 1);
	const mctx = { fetch, env: process.env, now };
	const out = await jarvisGeoTime.record({
		db,
		now,
		geo: ext.geo,
		instantly: process.env.INSTANTLY_API_KEY ? (path) => jarvisMarketing.instantly(mctx, path) : null,
		clicks: (sql) => require('./jarvis-geo-clicks').query(fetch, process.env, sql),
		ga4Days: (from, to) => jarvis.ga4Days(fetch, from, to),
	});
	await Promise.all(
		[1, 7, 30, 90, 365]
			.map((d) =>
				db
					.collection('jarvis_cache')
					.doc('geo-' + d)
					.delete()
					.catch(() => null)
			)
			.concat(jarvisSnap.drop(db, ['external']))
	);
	return out;
}

// Rule proposals (or the page's own, as candidates) ranked by Gemini unless useGemini is off; Done and Dismissed ones stay out.
async function jarvisRanked({ state, items, days, candidates, snapshot, useGemini }) {
	const list = (candidates || jarvisCore.proposalRules(state, items)).concat(await jarvisAiProposals(Date.now()));
	const snap = snapshot || jarvis.askSnapshot(Object.assign({}, state, { briefing: items || [] }), days);
	const out = await jarvisProposals.rank({
		candidates: list,
		snapshot: snap,
		savedRows: await jarvisProposals.saved(getFirestore()),
		now: Date.now(),
		gemini: useGemini ? (prompt, maxTokens) => jarvis.gemini(fetch, process.env, prompt, maxTokens) : null,
	});
	return Object.assign({}, out, { proposals: (out.proposals || []).map(jarvisProposals.withButtons) });
}

const JARVIS_OPS = [
	'health',
	'jobs',
	'github',
	'uptime',
	'speed',
	'ga4',
	'money',
	'email',
	'mailbox',
	'social',
	'safety',
	'platform',
	'search',
	'outreach',
	'targets',
	'rescue',
	'fixes',
	'checks',
];

// Sunday 19:00 Bogotá: four weeks side by side, this week's proposals and Gemini's strategy for the next one.
async function jarvisWeekly({ force }) {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const behind = jarvisTargets.weeklyPush(await jarvisSource('targets', 0).catch(() => null));
	if (behind)
		await jarvisPush
			.send(getMessaging(), db, await jarvisPush.targets(db, 'outreach'), behind)
			.catch((error) => console.error('Jarvis targets push failed:', error));
	if (!settings.mail.weekly && !force) return 'off in settings';
	const now = Date.now();
	const weeks = jarvisProposals.weekWindows(now);
	const [{ products }, external, goalRows, money, email, social, search] = await Promise.all([
		jarvis.dailyProducts(db, { now, days: 7 }),
		jarvisExternal(JARVIS_OPS, 7),
		jarvis.goals(db, settings, { now, sum: jarvisSum }),
		jarvisSource('money', 28).catch(() => null),
		jarvisSource('email', 28).catch(() => null),
		jarvisSource('social', 28).catch(() => null),
		jarvisSources.searchConsole({ fetch, env: process.env, now, days: 28 }).catch(() => null),
	]);
	const hist = await jarvisProposals.history({
		db,
		weeks,
		now,
		point: jarvisProposals.pointValues(external),
		sources: { money, email, social, search },
		count: (goal, start, end) => jarvis.goalValue(db, goal, start, end, jarvisSum),
		ga4: async () =>
			jarvisProposals.ga4Weeks(
				fetch,
				await jarvis.googleToken(fetch, 'https://www.googleapis.com/auth/analytics.readonly'),
				weeks
			),
	});
	const state = { products, external, thresholds: settings.thresholds, goals: goalRows };
	const items = jarvisCore.briefing(state);
	const ranked = await jarvisRanked({ state, items, days: 7, useGemini: settings.mail.gemini }).catch(() => null);
	const proposals = (ranked && ranked.proposals) || [];
	let aiText = '';
	if (settings.mail.gemini) {
		try {
			aiText = await jarvis.gemini(fetch, process.env, jarvisProposals.strategyPrompt(hist, proposals), 1400);
		} catch (error) {
			aiText = '';
		}
	}
	const mail = jarvisProposals.weeklyMail({ hist, proposals, aiText });
	const sent = await sendOwnerEmail({
		subject: mail.subject,
		intro: mail.intro,
		rows: mail.rows,
		body: mail.body,
		eyebrow: 'Jarvis',
		respondUrl: jarvis.ADMIN_URL,
		buttonLabel: 'Open Jarvis',
	});
	return { sent: sent !== false, weeks: hist.weeks, proposals: proposals.length, gemini: !!aiText };
}

const JARVIS_SNAPSHOT_OPS = [
	'health',
	'jobs',
	'github',
	'uptime',
	'speed',
	'pagespeed',
	'local',
	'rescue',
	'fixes',
	'checks',
	'ga4',
	'cloudflare',
	'money',
	'email',
	'mailbox',
	'social',
	'safety',
	'platform',
	'search',
	'outreach',
	'targets',
	'addresses',
	'marketing',
	'marketing-sync',
	'calls',
	'engagement',
	'people',
	'github-work',
	'scout-learn',
	'geo',
	'calendar',
	'legal',
	'learn',
	'ai',
	'scouts',
];

// Everything the stats page shows, in one answer for the Android app and the web page (#2102); neither reads Firestore
// itself. One builder per section, each kept until its TTL or the write that changes it (jarvis-snapshot.js, #2099).
function jarvisLoadSnapshot(days) {
	const db = getFirestore();
	const now = Date.now();
	return jarvisSnap.load(
		db,
		days,
		{
			settings: () => jarvis.readSettings(db),
			products: () => jarvis.dailyProducts(db, { now, days }),
			external: () => jarvisExternal(JARVIS_SNAPSHOT_OPS, days),
			goals: (settings) => jarvis.goals(db, settings, { now, sum: jarvisSum }),
			reports: () => jarvis.mailedReports(db).catch(() => []),
			savedProposals: () => jarvisProposals.saved(db),
			aiProposals: () => jarvisAiRows(now),
			aiCandidates: jarvisAiCandidates,
			briefMarks: () => jarvisProposals.savedBrief(db),
			countdowns: () => jarvisCountdown.view(db, now),
			processes: () => jarvisProcesses.read(db),
			ledger: () =>
				db
					.collection('jarvis_ledger')
					.doc('latest')
					.get()
					.then((snap) => (snap.exists ? snap.data() : null)),
		},
		now
	);
}

async function jarvisSnapshot(days) {
	return (await jarvisLoadSnapshot(days)).snap;
}

// The snapshot keeps every line; snoozed and dismissed ones move to briefHidden on each read.
async function jarvisBriefOpen(snap, marks) {
	const { open, hidden } = jarvisCore.openBrief(snap.briefing, marks);
	const until = marks.reduce((m, r) => {
		m[r.key] = { status: r.status, until: r.until };
		return m;
	}, {});
	return Object.assign({}, snap, {
		briefing: open,
		briefHidden: hidden.map((b) => Object.assign({}, b, until[b.key])),
	});
}

// The snapshot op (#2508): the full snapshot with section versions, or with `since` only the sections that changed.
// A request with `only` that leaves out mail and devices skips their reads.
async function jarvisSnapshotOp(days, body, now) {
	const want = jarvisSections.isSince(body.since) ? jarvisSections.wanted(body.only) : new Set(jarvisSections.NAMES);
	const [{ snap, marks, meta }, mailCodes, devices] = await Promise.all([
		jarvisLoadSnapshot(days),
		want.has('mail') ? mailCodeRows().catch(() => []) : null,
		want.has('devices') ? jarvisDevice.list(getFirestore(), now, body.device).catch(() => []) : null,
		body.push ? jarvisLive.markLive(getFirestore(), body.push, now).catch(() => false) : null,
	]);
	const full = Object.assign(
		await jarvisBriefOpen(snap, marks),
		want.has('mail') ? { mailCodes } : {},
		want.has('devices') ? { devices } : {}
	);
	const out = jarvisSections.serve(full, meta, { since: body.since, only: body.only, days, now });
	if (days === jarvisLive.DAYS)
		await jarvisLive
			.check(jarvisLiveDeps(), days, out.versions)
			.catch((error) => console.error('Jarvis live push failed:', error));
	return out;
}

// Live pushes (#2509, jarvis-live.js): only functions holding every snapshot source's secrets may load the snapshot
// here (the jarvis function, jarvisWatch, jarvisCountdowns); elsewhere a missing key would be cached as a failed source.
const jarvisLiveDeps = () => ({
	db: getFirestore(),
	messaging: getMessaging(),
	webpush: require('web-push'),
	now: Date.now,
	sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
});

// After a write drops a section, or on the hourly watch: load the one-day snapshot and push what moved.
async function jarvisLivePush(where) {
	try {
		const days = jarvisLive.DAYS;
		const { snap, marks, meta } = await jarvisLoadSnapshot(days);
		const { versions } = jarvisSections.serve(await jarvisBriefOpen(snap, marks), meta, {
			since: {},
			only: jarvisLive.NAMES,
			days,
		});
		return await jarvisLive.check(jarvisLiveDeps(), days, versions);
	} catch (error) {
		console.error('Jarvis live push after ' + where + ' failed:', error);
		return { pushed: false, reason: String((error && error.message) || error).slice(0, 120) };
	}
}

// The jarvis ops whose write drops a build section (jarvis-snapshot.js); each is followed by a live push.
// engagement-decide already drops `external` in jarvisEngagement.clearCache (#3570).
const JARVIS_LIVE_OPS = new Set([
	'settings-save',
	'proposal-mark',
	'countdown',
	'brief-mark',
	'outreach-target',
	'geo-target',
	'geo-country-confirm',
	'geo-costs-save',
	'send-report',
	'engagement-decide',
	'engagement-decide-all',
	'social-decide',
	'social-decide-all',
	'csat-testimonial-decide',
	'notice-decide',
	'notice-decide-all',
	'owner-tags-decide-all',
	'worker-decide-all',
	'scout-learn-decide',
	'scout-learn-ingest',
]);

const jarvisLiveNote = (out) =>
	'live push ' + (out && out.pushed ? out.sections.join(',') : (out && out.reason) || 'none');

/** After a notification button succeeds (#3570): bump sections so peers refresh, and drop proposal cache when mark ran via notify-act. */
async function jarvisNotifyLive(type) {
	if (type === 'proposal') await jarvisSnap.drop(getFirestore(), ['proposals']).catch(() => null);
	if (type === 'engagement' || type === 'engagement-dm' || type === 'proposal' || type === 'social') {
		await jarvisLivePush('notify-act:' + type);
	}
}

async function jarvisHeld() {
	const snap = await getFirestore().collection('url_review_reruns').where('status', '==', 'held').limit(100).get();
	return snap.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
}

// Pending owner notices whose last send failed, still under the tries and with the site on Live Reports.
async function jarvisFailedNotices() {
	const [pending, index] = await Promise.all([
		getFirestore().collection('url_review_owner_notices').where('status', '==', 'pending').limit(300).get(),
		liveReportIndex(),
	]);
	return pending.docs
		.filter((doc) => {
			const d = doc.data();
			return (
				d.lastError &&
				!d.unlistedAt &&
				(d.tries || 0) < jarvisActions.NOTICE_TRIES &&
				ownerNotice.liveCard(index, d.host)
			);
		})
		.map((doc) => ({ id: doc.id, ref: doc.ref, data: doc.data() }));
}

// How many owner notices may still go out today (Bogotá day, the same budget as sendOwnerNotices).
async function jarvisNoticeBudget(now) {
	const start = jarvisCore.zoneParts(new Date(now)).day + 'T05:00:00.000Z';
	const sent = (
		await getFirestore().collection('url_review_owner_notice_log').where('sentAt', '>=', start).count().get()
	).data().count;
	return Math.max(0, ops.budget('ownerNoticesPerDay', process.env) - sent);
}

function jarvisActionOps(settings, now) {
	const th = jarvisCore.thresholds((settings || {}).thresholds);
	return {
		held: jarvisHeld,
		release: (id, by) => releaseHeldRerun(id, true, by),
		noticesLive: process.env.OWNER_NOTICES_LIVE === '1',
		failedNotices: jarvisFailedNotices,
		noticeBudget: () => jarvisNoticeBudget(now),
		resend: (ref, by) => sendQueuedNotice(ref, by),
		hubStale: async () => {
			const snap = await getFirestore()
				.collection('socialHubStats')
				.doc('latest')
				.get()
				.catch(() => null);
			const at = snap && snap.exists ? Date.parse(snap.data().updatedAt || '') : NaN;
			return !Number.isFinite(at) || now - at > th.hubStaleDays * 864e5;
		},
		publishHub: () => jarvis.runJob(fetch, 'refreshSocialHubStats'),
		...jarvisAutoOps(settings, now, th),
	};
}

const JARVIS_SCHEDULER_JOBS = () => ops.JOBS.filter((row) => row.host !== 'github').map((row) => row.job);

async function jarvisOpsRuns() {
	const runs = {};
	(await getFirestore().collection('ops_runs').get()).forEach((doc) => {
		runs[doc.id] = doc.data();
	});
	return runs;
}

// #1977: what the new automatic actions read and do; jarvisActions.autoRun decides.
function jarvisAutoOps(settings, now, th) {
	const db = getFirestore();
	const scheduler = new Set(JARVIS_SCHEDULER_JOBS());
	const ctx = { fetch, env: process.env, now, db };
	let token = null;
	const gh = async () => token || (token = await githubApp.token());
	// After a fix the panel reads the addresses again rather than waiting out the cache.
	const dropAddresses = () =>
		Promise.all(
			[1, 7, 30, 90, 365].map((d) =>
				db
					.collection('jarvis_cache')
					.doc('addresses-' + d)
					.delete()
					.catch(() => null)
			)
		);
	const out = {
		runJob: (job) => jarvis.runJob(fetch, job),
		failedJobs: async () =>
			Object.values(await jarvisOpsRuns())
				.filter((r) => r.ok === false && scheduler.has(r.job) && now - Date.parse(r.endedAt || '') < 26 * 3600000)
				.map((r) => ({ job: r.job, endedAt: r.endedAt, error: r.error || '' })),
		overdueJobs: async () => ops.overdue(await jarvisOpsRuns(), now).filter((o) => !/^(failed|warning)/.test(o.why)),
		failedCi: async () => jarvis.failedRuns(fetch, await gh(), { now }),
		rerunRun: async (id) => jarvis.rerunRun(fetch, await gh(), id),
		rerunCi: async (workflow) => jarvis.rerunCi(fetch, await gh(), workflow, { prs: false }),
		refreshPr: async (number) => jarvis.refreshPr(fetch, await gh(), number),
		mainSha: async () => jarvis.mainSha(fetch, await gh()),
		dispatch: async (workflow, inputs) => jarvis.dispatchMain(fetch, await gh(), workflow, inputs),
		dispatchScout: async (workflow, repo) => {
			const token = await gh();
			if (!token) throw new Error('No GitHub token is set.');
			const r = repo || BUG_REPO;
			const file = String(workflow || '')
				.split('/')
				.pop();
			if (!/^[\w.-]+\.ya?ml$/.test(file)) throw new Error('Unknown scout workflow.');
			await github('/repos/' + r + '/actions/workflows/' + file + '/dispatches', { ref: 'main' }, token);
			return { workflow: file, repo: r };
		},
		bootstrapScouts: async () => {
			const Scouts = require('./jarvis-scouts');
			const snap = await jarvisExternal(['scouts'], 1).catch(() => ({}));
			const block = snap && snap.scouts;
			if (!block || block.ok === false || !block.health) return [];
			const rows = Array.isArray(block.health.rows) ? block.health.rows : [];
			return Scouts.bootstrapJobs(rows);
		},
		reviewFix: async () => {
			const fix = reviewFailures.FIXES.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
			const run = await db
				.collection('ops_runs')
				.doc('rerunReviewFailures')
				.get()
				.catch(() => null);
			return fix
				? {
						fixAt: new Date(fix.at).toISOString(),
						ref: fix.ref,
						lastRun: run && run.exists ? run.data().startedAt || '' : '',
					}
				: null;
		},
		outreach: async () => {
			const ou = (await jarvisExternal(['outreach'], 1)).outreach || {};
			if (!ou.ok || !ou.instantly || !ou.instantly.ok) return null;
			const domain = (ou.mail && ou.mail.domain) || 'qalabreview.com';
			let failing = ((ou.mail && ou.mail.checks) || []).filter((c) => !c.ok).map((c) => c.name);
			if (failing.length) {
				const fresh = await jarvisOutreach.mailHealth(ctx, domain).catch(() => null);
				failing = fresh ? failing.filter((name) => (fresh.checks || []).some((c) => c.name === name && !c.ok)) : [];
			}
			const pauses = (await db.collection('jarvis_outreach_pauses').get()).docs.map((doc) => doc.data());
			return { domain, failing, warmupMin: th.outreachWarmup, mailboxes: ou.instantly.accounts || [], pauses };
		},
		addresses: async () => (await jarvisExternal(['addresses'], 1)).addresses || null,
		addressState: async () => {
			const snap = await db
				.collection('jarvis_watch')
				.doc('addresses')
				.get()
				.catch(() => null);
			return snap && snap.exists ? snap.data() : null;
		},
		setAddressState: (row) => db.collection('jarvis_watch').doc('addresses').set(row),
		enableWarmup: (emails) => jarvisAddresses.enableWarmup(ctx, emails).finally(dropAddresses),
		restoreAlias: (alias) => jarvisAddresses.restoreAlias(ctx, alias).finally(dropAddresses),
		pauseMailbox: (email) => jarvisMarketing.mailboxAct(ctx, email, 'pause'),
		setPause: (email, row) =>
			row
				? db.collection('jarvis_outreach_pauses').doc(email).set(row)
				: db.collection('jarvis_outreach_pauses').doc(email).delete(),
		launchReady: process.env.INSTANTLY_API_KEY ? () => jarvisMarketing.launchReady(ctx) : null,
		socialFailed: async () => {
			const social = (await jarvisExternal(['social'], 1)).social || {};
			return social.ok ? Number(social.failed) || 0 : 0;
		},
		alerts: async () => {
			const external = await jarvisExternal(
				['health', 'jobs', 'uptime', 'money', 'safety', 'platform', 'mailbox', 'github-work'],
				1
			);
			return jarvisCore.openBrief(
				jarvis.watchItems(external, settings.thresholds),
				await jarvisProposals.savedBrief(db),
				new Date(now)
			).open;
		},
		catalog: async () => {
			const t = jarvisCore.githubTargets(await out.githubWork().catch(() => null));
			return {
				jobs: Array.from(scheduler),
				workflows: (await out.failedCi().catch(() => [])).filter((r) => r.branch === 'main').map((r) => r.name),
				github: {
					drift: t.drift.map((d) => d.number),
					orphans: t.orphans.map((p) => p.number),
					behind: t.behind.map((p) => p.number),
					green: t.green.map((p) => p.number),
					mainBroken: t.mainBroken.map((m) => m.sha),
					merged: t.merged.map((b) => b.name).slice(0, 30),
					worktrees: t.worktrees.map((w) => w.path),
					flaky: t.flaky.map((w) => w.name),
					security: t.security.map((a) => a.number),
				},
			};
		},
		githubWork: async () => (await jarvisExternal(['github-work'], 1))['github-work'] || null,
		workerCandidates: async (confidence) => {
			const budget = await jarvisWorker.spend(db, now);
			const github = (await jarvisExternal(['github'], 1)).github || null;
			const failed = await out.failedCi().catch(() => null);
			const failing = failed ? failed.filter((r) => r.branch === 'main').map((r) => r.name) : null;
			return {
				over: budget.over,
				cap: budget.cap,
				active: await jarvisWorker.active(db, now),
				tasks: await jarvisWorker.candidates(db, { now, confidence, github, failing }),
			};
		},
		workerRun: async (task) => ({ detail: (await jarvisWorker.dispatch(jarvisGithubCtx(now), task)).message }),
		githubAct: async (action, args) => {
			const res = await jarvisGithubDo(action, args, now);
			if (res.ok === false) throw new Error(res.message || 'Nothing done.');
			return { detail: res.message, count: res.count };
		},
		saveProposals: (picks) =>
			Promise.all(
				picks.map((p) =>
					db
						.collection('jarvis_ai_proposals')
						.doc(jarvisProposals.docId('fix:' + p.key))
						.set({
							key: 'fix:' + p.key,
							alert: p.key,
							title: p.title || jarvisActions.LABELS[p.action] || p.action,
							why: p.why,
							action: p.action,
							args: p.args,
							confidence: p.confidence,
							reason: p.reason,
							at: new Date(now).toISOString(),
							until: new Date(now + 2 * 864e5).toISOString(),
						})
				)
			).then((out) => jarvisSnap.drop(db, ['proposals']).then(() => out)),
	};
	if (Gemini.ready(process.env)) out.ask = (prompt) => jarvis.gemini(fetch, process.env, prompt, 800);
	// What the countdown runs (#1977); each checks its rule again first.
	Object.assign(out, {
		mergeCandidates: jarvisMergeCandidates,
		mergePr: jarvisMergePr,
		pagespeedMerge: async (number, sha) =>
			jarvisPageSpeed.merge(Object.assign(await pageSpeedDeps('jarvis'), { pr: number, sha, quiet: true })),
		retrySocial: jarvisSocialPostNow,
		resumeMailboxes: async (emails) => {
			const o = await out.outreach();
			if (!o) throw new Error('Instantly did not answer, so Jarvis cannot check the mailboxes.');
			const resumed = [];
			const left = [];
			for (const email of emails) {
				const why = o.pauses.some((p) => p.email === email)
					? jarvisActions.pauseProblem(
							(o.mailboxes || []).find((m) => m.email === email),
							o
						)
					: 'no longer paused by Jarvis';
				if (why) {
					left.push(email + ': ' + why);
					continue;
				}
				await jarvisMarketing.mailboxAct(ctx, email, 'resume');
				await out.setPause(email, null);
				resumed.push(email);
			}
			return { resumed, left };
		},
		launchCampaigns: (ids) => jarvisMarketing.launch(ctx, ids),
		coldResendCandidates: process.env.INSTANTLY_API_KEY
			? (limit) => jarvisMarketing.listColdResendCandidates(ctx, db, { now, limit })
			: null,
		resendCold: (ids) => jarvisMarketing.resendCold(ctx, db, ids),
		ownerTagsApprovable: () => ownerTags.autoApprovable(db),
		ownerTagsApprove: async (ids) => {
			const res = await ownerTags.approveMany({ db, now }, ids, 'jarvis');
			await jarvisEngagement.clearCache(db);
			return { detail: res.message, count: res.count };
		},
		ownerTagsStops: () => ownerTags.stopRequests(db),
		ownerTagsBlock: async (s) => {
			const res = await ownerTags.block(
				{ db, now },
				{ id: s.id, handle: s.handle },
				'asked us to stop: ' + s.text,
				'jarvis'
			);
			await jarvisEngagement.clearCache(db);
			return { detail: res.message };
		},
		push: async (msg) => jarvisPush.send(getMessaging(), db, await jarvisPush.targets(db, 'alerts'), msg),
	});
	return out;
}

// A PR Jarvis may merge after the countdown: not a PageSpeed branch (those merge through pagespeed-merge.yml), past mergeBlock
// (open, the worker's gate, mergeable, every check passed) and labelled jarvis-merge. -> { pr, why, dropped?, gate? }
async function jarvisGreenPr(number, token) {
  const pr = await githubGet("/repos/" + BUG_REPO + "/pulls/" + Number(number), token);
  if (pr.state === "open" && jarvisPageSpeed.BRANCH.test((pr.head || {}).ref || "")) return { pr, why: "a PageSpeed PR" };
  const state = await jarvisGithubFix.mergeState(jarvisGithubCtx(Date.now()), BUG_REPO, pr);
  if (state.why) return Object.assign({ pr }, state);
  if (!(pr.labels || []).some((l) => l.name === jarvisCountdown.MERGE_LABEL)) return { pr, why: "no longer labelled " + jarvisCountdown.MERGE_LABEL };
  return { pr, why: "", gate: state.gate };
}

// Open PRs labelled jarvis-merge that may merge, and worker PRs waiting at the gate (jarvis-gate) that were dropped on the way.
async function jarvisMergeCandidates() {
  const token = await githubApp.token();
  if (!token) return [];
  const lists = await Promise.all([jarvisCountdown.MERGE_LABEL, jarvisWorker.GATE_LABEL].map((label) => githubGet("/repos/" + BUG_REPO + "/issues?state=open&labels=" + label + "&per_page=20", token)));
  const numbers = Array.from(new Set(lists.flat().filter((i) => i.pull_request).map((i) => i.number)));
  const out = [];
  for (const n of numbers) {
    const { pr, why, dropped, gate } = await jarvisGreenPr(n, token);
    if (dropped) out.push({ number: pr.number, title: pr.title, url: pr.html_url, dropped });
    else if (!why) out.push({ number: pr.number, sha: pr.head.sha, title: pr.title, url: pr.html_url, gate: gate || null });
  }
  return out;
}

async function jarvisMergePr(number, sha) {
	const token = await githubApp.token();
	if (!token) throw new Error('No GitHub token is set.');
	const { pr, why } = await jarvisGreenPr(number, token);
	if (why) throw new Error('#' + number + ' is ' + why + '; not merged.');
	if (sha && pr.head.sha !== sha)
		throw new Error(
			'#' + number + ' got new commits during the countdown; Jarvis starts a new one once they are green.'
		);
	const res = await fetch('https://api.github.com/repos/' + BUG_REPO + '/pulls/' + pr.number + '/merge', {
		method: 'PUT',
		body: JSON.stringify({ merge_method: 'squash', sha: pr.head.sha }),
		headers: {
			Authorization: 'Bearer ' + token,
			Accept: 'application/vnd.github+json',
			'Content-Type': 'application/json',
			'User-Agent': 'qa-lab-jarvis',
			'X-GitHub-Api-Version': '2022-11-28',
		},
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok)
		throw new Error('GitHub refused the merge (' + res.status + '): ' + String(data.message || '').slice(0, 200));
	return { merged: true, sha: data.sha || pr.head.sha };
}

// The AI's picks Jarvis did not run (#1977), as proposal candidates until they expire.
async function jarvisAiRows(now) {
	const snap = await getFirestore()
		.collection('jarvis_ai_proposals')
		.where('until', '>', new Date(now).toISOString())
		.limit(20)
		.get()
		.catch(() => null);
	return snap ? snap.docs.map((doc) => doc.data()) : [];
}

async function jarvisAiProposals(now) {
	return jarvisAiCandidates(await jarvisAiRows(now), now);
}

// Rows kept in the snapshot are checked against their expiry again when it is read.
function jarvisAiCandidates(rows, now) {
	const at = new Date(now).toISOString();
	return (rows || [])
		.filter((p) => !p.until || p.until > at)
		.map((p) => ({
			key: p.key,
			product: 'systems',
			impact: 3,
			level: 'warn',
			title: p.title,
			source: 'gemini',
			evidence: [p.why, "Jarvis's AI, confidence " + p.confidence + '; not run: ' + p.reason + '.'].filter(Boolean),
			action: p.action === 'publish-hub' ? 'publish-hub' : null,
			jobs: p.action === 'run-job' && p.args && p.args.job ? [p.args.job] : null,
			workflows: p.action === 'rerun-ci' && p.args && p.args.workflow ? [p.args.workflow] : null,
			tab: 'systems',
			link: null,
		}));
}

// Retry failed social posts: start each posting workflow that is not already running (Buffer in retry mode).
async function jarvisSocialPostNow() {
	const token = await githubApp.token();
	if (!token)
		throw new Error(
			'No GitHub token is set (GITHUB_APP_ID in functions/.env with GITHUB_APP_PRIVATE_KEY in Secret Manager), so Jarvis cannot start the workflows.'
		);
	const started = [];
	for (const w of jarvisSocial.WORKFLOWS.filter((w) => !w.watch)) {
		const path = '/repos/' + BUG_REPO + '/actions/workflows/' + w.file;
		const busy = ((await githubGet(path + '/runs?per_page=5', token)).workflow_runs || []).find(
			(run) => run.status !== 'completed'
		);
		if (busy) {
			started.push({ name: w.name, state: 'already running', url: busy.html_url });
			continue;
		}
		await github(path + '/dispatches', Object.assign({ ref: 'main' }, w.inputs ? { inputs: w.inputs } : {}), token);
		started.push({
			name: w.name,
			state: 'started',
			url: 'https://github.com/' + BUG_REPO + '/actions/workflows/' + w.file,
		});
	}
	return { started, note: started.map((s) => s.name + ' ' + s.state).join(', ') + '.' };
}

async function jarvisAutoActions() {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const now = Date.now();
	const result = await jarvisActions.autoRun({ db, now, settings, ops: jarvisActionOps(settings, now) });
	const hours = jarvisActions.cleanSettings(settings.actions).countdownHours;
	const phones = await jarvisPush.targets(db, 'alerts');
	for (const msg of [jarvisActions.pushMessage(result)]
		.concat((result.queued || []).map((row) => jarvisCountdown.queuedMessage(row, hours)))
		.filter(Boolean)) {
		await jarvisPush
			.send(getMessaging(), db, phones, msg)
			.catch((error) => console.error('Jarvis action push failed:', error));
	}
	return jarvisActions.summary(result);
}

// Every ten minutes: the countdowns that came due run; email and posts at night wait for Bogotá daytime.
async function jarvisCountdownRun() {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const now = Date.now();
	const out = await jarvisCountdown.runDue({ db, now, ops: jarvisActionOps(settings, now) });
	if (!(out.started || []).length && !(out.stuck || []).length) return jarvisCountdown.summary(out);
	await jarvisSnap.drop(db, ['countdowns']);
	return jarvisCountdown.summary(out) + '; ' + jarvisLiveNote(await jarvisLivePush('jarvisCountdowns'));
}

// Do it now or Cancel, from a push button, the web or the app; Carlos's own decision, so no cap and no daytime wait.
async function jarvisCountdownDecide(body, by) {
	const db = getFirestore();
	const now = Date.now();
	const settings = await jarvis.readSettings(db);
	return jarvisCountdown.decide(db, { id: body.id, act: body.act }, { ops: jarvisActionOps(settings, now), now, by });
}

// A clicked action: not held to Jarvis's own caps or the clean rule, but notices keep the hours, tries and budget.
async function jarvisClickAction(body, by) {
	const db = getFirestore();
	const now = Date.now();
	const action = String(body.action || '');
	const proposal = String(body.proposal || '').slice(0, 140);
	const settings = await jarvis.readSettings(db);
	const act = jarvisActionOps(settings, now);
	const note = (entry) => jarvisActions.log(db, Object.assign({ mode: 'click', by, proposal }, entry), Date.now());
	// A proposal's button sends jobs or workflows as a list (#1977); one failure stops nothing, but all failing throws.
	const each = async (targets, run) => {
		const ran = [];
		let failed = 0,
			last = null;
		for (const target of targets) {
			try {
				ran.push(await run(target));
			} catch (error) {
				failed += 1;
				last = error;
				await note({ action, status: 'failed', target, detail: error.message || String(error) });
			}
		}
		if (!ran.length && last) throw last;
		return { ran, failed };
	};
	const list = (many, one) =>
		(Array.isArray(many) ? many : [one])
			.map((v) => String(v || '').slice(0, 120))
			.filter(Boolean)
			.slice(0, 6);
	if (/^gh-/.test(action)) {
		const out = await jarvisGithubAct(body, by);
		return Object.assign({ action, done: out.ok === false ? 0 : out.count || 1, note: out.message }, out);
	}
	if (action === 'run-job' || action === 'publish-hub') {
		const jobs = action === 'publish-hub' ? ['refreshSocialHubStats'] : list(body.jobs, body.job);
		if (!jobs.length) throw new Error('Which job?');
		const out = await each(jobs, async (job) => {
			const ran = await jarvis.runJob(fetch, job);
			await note({ action, status: 'done', target: ran.ran, detail: 'Started.' });
			return ran.ran;
		});
		return { action, done: out.ran.length, failed: out.failed, ran: out.ran.join(', ') };
	}
	if (action === 'pagespeed-merge' || action === 'pagespeed-close' || action === 'pagespeed-run') {
		const deps = Object.assign(await pageSpeedDeps(by), { pr: Number(body.pr) });
		const target = action === 'pagespeed-run' ? 'pagespeed-daily.yml' : '#' + deps.pr;
		try {
			if (action !== 'pagespeed-run' && !deps.pr) throw new Error('Which PR?');
			const out =
				await jarvisPageSpeed[
					{ 'pagespeed-merge': 'merge', 'pagespeed-close': 'close', 'pagespeed-run': 'run' }[action]
				](deps);
			if (action === 'pagespeed-run') await note({ action, status: 'done', target, detail: out.message });
			return { action, done: 1, ran: target, note: out.message };
		} catch (error) {
			await note({ action, status: 'failed', target, detail: error.message || String(error) });
			throw error;
		}
	}
	if (action === 'rerun-ci' && ghNumber(body.run)) {
		const run = ghNumber(body.run);
		try {
			await jarvis.rerunRun(fetch, await githubApp.token(), run);
		} catch (error) {
			await note({ action, status: 'failed', target: 'run ' + run, detail: error.message || String(error) });
			throw error;
		}
		await note({ action, status: 'done', target: 'run ' + run, detail: 'Re-running its failed jobs.' });
		return {
			action,
			done: 1,
			failed: 0,
			ran: 'run ' + run,
			message: 'Re-running the failed jobs of run ' + run + '.',
			url: 'https://github.com/' + jarvisGithubFix.REPO + '/actions/runs/' + run,
		};
	}
	if (action === 'rerun-ci') {
		const workflows = list(body.workflows, body.workflow);
		if (!workflows.length) throw new Error('Which workflow?');
		const token = await githubApp.token();
		const budget = { left: 20, until: Date.now() + 120000, seen: new Set() };
		const out = await each(workflows, async (workflow) => {
			const res = await jarvis.rerunCi(fetch, token, workflow, { budget });
			await note({
				action,
				status: 'done',
				target: workflow,
				detail: res.note || (res.already ? 'Already ' + res.already + '.' : 'Re-running run ' + res.run + '.'),
			});
			return Object.assign({ workflow }, res);
		});
		const one = out.ran.length === 1 ? out.ran[0] : null;
		const refreshed = out.ran.filter((r) => r.prs);
		return {
			action,
			done: out.ran.reduce((n, r) => n + (r.prs ? r.prs.refreshed.length : r.already ? 0 : 1), 0),
			failed: out.failed,
			ran: out.ran.map((r) => r.workflow).join(', '),
			url: one ? one.url : null,
			already: one ? one.already || null : null,
			note: refreshed.length
				? refreshed.map((r) => (out.ran.length > 1 ? r.workflow + ': ' : '') + r.note).join(' ')
				: null,
		};
	}
	if (action === 'rerun-held') {
		const held = await act.held();
		let done = 0,
			failed = 0;
		for (const h of held.slice(0, 20)) {
			try {
				const res = await act.release(h.id, by);
				if (!res) continue;
				done += 1;
				await note({
					action,
					status: 'done',
					target: h.data.host || h.id,
					detail: 'Sent to the asker' + (res.mailed === false ? ', but the mail failed' : '') + '.',
				});
			} catch (error) {
				failed += 1;
				await note({ action, status: 'failed', target: h.data.host || h.id, detail: error.message || String(error) });
			}
		}
		return { action, done, failed, left: Math.max(0, held.length - 20) };
	}
	if (action === 'resend-notices') {
		if (!act.noticesLive) throw new Error('Owner notices are off (OWNER_NOTICES_LIVE is not 1).');
		if (!jarvisActions.noticeHours(now))
			throw new Error('Owner notices go out Monday to Saturday, 08:00-19:00 Bogotá.');
		const [list, budget] = await Promise.all([act.failedNotices(), act.noticeBudget()]);
		let done = 0,
			failed = 0;
		for (const n of list.slice(0, budget)) {
			const res = await act.resend(n.ref, by);
			if (res.outcome === 'skipped') continue;
			if (res.outcome === 'sent') done += 1;
			else failed += 1;
			await note({
				action,
				status: res.outcome === 'sent' ? 'done' : 'failed',
				target: n.data.domain || n.id,
				detail: res.outcome === 'sent' ? 'Sent to ' + res.email + '.' : res.reason,
			});
		}
		return { action, done, failed, left: Math.max(0, list.length - budget) };
	}
	if (action === 'retry-social') {
		try {
			const res = await jarvisSocialPostNow();
			await note({ action, status: 'done', target: 'social workflows', detail: res.note });
			return { action, done: res.started.filter((s) => s.state === 'started').length, ran: res.note };
		} catch (error) {
			await note({ action, status: 'failed', target: 'social workflows', detail: error.message || String(error) });
			throw error;
		}
	}
	if (action === 'resume-outreach') {
		const ou = await act.outreach();
		if (!ou) throw new Error('Instantly did not answer, so Jarvis cannot check the mailboxes.');
		const want = String(body.email || '');
		const ready = ou.pauses.filter(
			(p) => (!want || p.email === want) && (Number(p.passes) || 0) >= jarvisActions.RESUME_PASSES
		);
		let done = 0,
			failed = 0;
		for (const p of ready) {
			try {
				await jarvisMarketing.mailboxAct({ fetch, env: process.env, now }, p.email, 'resume');
				await act.setPause(p.email, null);
				done += 1;
				await note({
					action,
					status: 'done',
					target: p.email,
					detail: 'Resumed after ' + p.passes + ' healthy checks (paused for ' + p.reason + ').',
				});
			} catch (error) {
				failed += 1;
				await note({ action, status: 'failed', target: p.email, detail: error.message || String(error) });
			}
		}
		return { action, done, failed, left: ou.pauses.length - done };
	}
	if (action === 'pause-outreach') {
		const ou = await act.outreach();
		if (!ou) throw new Error('Instantly did not answer, so Jarvis cannot check the mailboxes.');
		const targets = jarvisActions.pauseTargets(ou);
		if (!targets.length) throw new Error('No active mailbox is left to pause.');
		let done = 0,
			failed = 0;
		for (const m of targets) {
			try {
				await act.pauseMailbox(m.email);
				await act.setPause(m.email, {
					email: m.email,
					domain: ou.domain,
					reason: m.why,
					pausedAt: new Date(now).toISOString(),
					passes: 0,
				});
				done += 1;
				await note({ action, status: 'done', target: m.email, detail: 'Paused: ' + m.why + '.' });
			} catch (error) {
				failed += 1;
				await note({ action, status: 'failed', target: m.email, detail: error.message || String(error) });
			}
		}
		return {
			action,
			done,
			failed,
			ran:
				targets
					.slice(0, 3)
					.map((m) => m.email)
					.join(', ') + (targets.length > 3 ? ' and ' + (targets.length - 3) + ' more' : ''),
		};
	}
	if (action === 'calendar-pause' || action === 'calendar-resume') {
		const ext = await jarvisExternal(['calendar', 'geo', 'marketing'], 30);
		const ctx = jarvisCalendarCtx(db, now, by);
		ctx.ops.log = (entry) => note(entry);
		const out = await jarvisCalendar.clickAction(ctx, body, {
			calendar: ext.calendar,
			geo: ext.geo,
			campaigns: jarvisCampaignRows(ext.marketing),
		});
		await jarvisCalendarFresh(db);
		return out;
	}
	throw new Error('Unknown action.');
}

// #2526: what jarvis-github-fix.js needs.
// A file in storage behind a download token, so the app and GitHub show it without a sign-in: the worker's screenshots (#2959).
async function jarvisStore(path, data, contentType) {
  const token = crypto.randomUUID();
  const file = getStorage().bucket(SHARE_BUCKET).file(path);
  await file.save(data, { resumable: false, contentType, metadata: { cacheControl: "public, max-age=86400", metadata: { firebaseStorageDownloadTokens: token } } });
  return "https://firebasestorage.googleapis.com/v0/b/" + SHARE_BUCKET + "/o/" + encodeURIComponent(file.name) + "?alt=media&token=" + token;
}

function jarvisGithubCtx(now) {
	return {
		fetch,
		env: process.env,
		db: getFirestore(),
		now,
		github: (scope) => githubApp.token(scope || 'repo'),
		store: jarvisStore,
		gemini: Gemini.ready(process.env)
			? (prompt, maxTokens) => jarvis.gemini(fetch, process.env, prompt, maxTokens)
			: null,
	};
}

const JARVIS_GH_FIX = {
	'gh-merge-pr': 'mergePr',
	'gh-close-issue': 'closeIssue',
	'gh-quarantine': 'quarantine',
	'gh-security-ticket': 'securityTicket',
	'gh-dismiss-alert': 'dismissAlert',
};
const jarvisGithubTargets = async () =>
	jarvisCore.githubTargets((await jarvisExternal(['github-work'], 1))['github-work'] || {});
const ghNumber = (v) => Number(String(v || '').replace(/^#/, '')) || 0;

// #2808: after an action changes GitHub, the next github-work read and the app's snapshot are built again.
async function jarvisGithubFresh() {
	const db = getFirestore();
	await Promise.all([jarvisGithubFix.clearCache(db), jarvisSnap.drop(db, ['external'])]).catch(() => null);
}

/* Runs one gh-* action for a click, the hourly pass or the countdown -> { ok, message, url?, count? }. Without a target
   it takes every item the github-work source lists for it (all drifted items, merged branches, PRs behind main). */
async function jarvisGithubDo(action, args, now) {
	const ctx = jarvisGithubCtx(now);
	if (action === 'gh-agent') return jarvisGithubAgent(ctx, Object.assign({}, args || {}));
	const a = jarvisGithubFix.actArgs(action, args);
	if (action === 'gh-board-sync') {
		if (!a.items) {
			const drift = (await jarvisGithubTargets()).drift;
			a.items = a.number ? drift.filter((d) => d.number === a.number) : drift;
			if (!a.items.length)
				return {
					ok: false,
					message: a.number
						? '#' + a.number + ' is in the right column now.'
						: 'Nothing on the board is in the wrong column.',
				};
		}
		return jarvisGithubFix.boardSync(ctx, a);
	}
	if (action === 'gh-update-pr' || action === 'gh-orphan-ticket') {
		let numbers = a.numbers;
		if (!numbers) {
			const t = await jarvisGithubTargets();
			numbers = (action === 'gh-update-pr' ? t.behind : t.orphans).map((p) => p.number);
		}
		if (!numbers.length)
			return { ok: false, message: action === 'gh-update-pr' ? 'No PR is behind main.' : 'Every PR names a ticket.' };
		const said = [];
		let count = 0,
			url = null;
		for (const n of numbers.slice(0, 10)) {
			try {
				const res = await jarvisGithubFix[action === 'gh-update-pr' ? 'updatePr' : 'orphanTicket'](ctx, {
					pr: n,
					repo: a.repo,
				});
				if (res.ok !== false) {
					count += 1;
					url = url || res.url;
				}
				said.push(res.message);
			} catch (error) {
				said.push('#' + n + ': ' + String(error.message || error).slice(0, 160));
			}
		}
		return { ok: count > 0, count, message: said.join(' ').slice(0, 600), url };
	}
	if (action === 'gh-delete-branch') {
		if (!a.branches) a.branches = (await jarvisGithubTargets()).merged.map((b) => b.name);
		if (!a.branches.length) return { ok: false, message: 'No merged branch is left.' };
		return jarvisGithubFix.deleteBranch(ctx, a);
	}
	if (action === 'gh-revert') {
		if (!a.sha) {
			const m = (await jarvisGithubTargets()).mainBroken[0];
			if (!m) return { ok: false, message: 'Main is not red after a commit Jarvis can name.' };
			Object.assign(a, { sha: m.sha, why: m.why });
		}
		return jarvisGithubFix.revert(ctx, a);
	}
	if (action === 'gh-remove-worktree') {
		let paths = a.path ? [a.path] : null;
		if (!paths) {
			const wt = (await jarvisGithubTargets()).worktrees;
			paths = (a.dir ? wt.filter((w) => w.dir === a.dir) : wt).map((w) => w.path);
		}
		if (!paths.length) return { ok: false, message: 'No merged, clean worktree is free to remove.' };
		const said = [];
		let count = 0;
		for (const p of paths.slice(0, 10)) {
			const res = await jarvisGithubFix.queueLocal(ctx.db, 'remove-worktree', p, now);
			if (res.ok) count += 1;
			said.push(res.message);
		}
		return { ok: count > 0, count, message: said.join(' ').slice(0, 600) };
	}
	if (action === 'gh-dismiss-low') {
		if (!a.alerts) {
			const sec = ((await jarvisExternal(['github-work'], 1))['github-work'] || {}).security || {};
			a.alerts = ['dependabot', 'codeScanning'].flatMap((kind) =>
				((sec[kind] || {}).items || [])
					.filter((i) => i.severity === 'low')
					.map((i) => ({ kind, repo: i.repo, number: i.number }))
			);
		}
		return jarvisGithubFix.dismissLow(ctx, a);
	}
	if (action === 'gh-quarantine') {
		if (!a.workflow) {
			const flaky = (await jarvisGithubTargets()).flaky;
			if (!flaky.length) return { ok: false, message: 'No workflow is flaky enough to quarantine.' };
			a.workflow = flaky[0].name;
			Object.assign(a, { pct: flaky[0].pct, runs: flaky[0].runs, path: flaky[0].path, links: flaky[0].links });
		}
		return jarvisGithubFix.quarantine(ctx, a);
	}
	if (action === 'gh-security-ticket') {
		if (!a.kind) {
			const list = (await jarvisGithubTargets()).security;
			const hit = a.number ? list.find((i) => i.number === a.number) : list[0];
			if (!hit)
				return {
					ok: false,
					message: a.number
						? 'Alert #' + a.number + ' is not open at critical/high (or as a secret) now.'
						: 'No critical or high security alert is open.',
				};
			Object.assign(a, hit, { pr: hit.pr && hit.pr.number ? hit.pr.number : a.pr });
		}
		return jarvisGithubFix.securityTicket(ctx, a);
	}
	if (JARVIS_GH_FIX[action]) return jarvisGithubFix[JARVIS_GH_FIX[action]](ctx, a);
	throw new Error('Unknown GitHub action.');
}

// The worker's newest tasks, for the worker op.
/* A fix from a written prompt, a diagnosis's drafted one (gh:diag:<run>) or a PR's conflicts (gh:pr-conflict:<n>): Jarvis's
   own worker (#2957), or a Cursor cloud agent when the click asks for engine "cursor". */
async function jarvisGithubAgent(ctx, a) {
	const key = String(a.key || a.proposal || '');
	let prompt = String(a.prompt || '').trim();
	let pr = ghNumber(a.pr);
	let branch = a.branch ? String(a.branch) : '';
	let repo = a.repo || undefined;
	const run = ghNumber(a.run) || (key.startsWith('gh:diag:') ? ghNumber(key.slice(8)) : 0);
	if (!prompt && run) {
		const snap = await ctx.db.collection('jarvis_github_diag').doc(String(run)).get();
		const d = snap.exists ? snap.data() : null;
		if (!d || !d.prompt) throw new Error('Run ' + run + ' has no drafted prompt yet; diagnose it first.');
		prompt = d.prompt;
		branch = branch || d.branch || 'main';
		repo = repo || d.repo;
	}
	if (!prompt && key.startsWith('gh:pr-conflict:')) {
		pr = ghNumber(key.split(':')[2]);
		prompt =
			'PR #' +
			pr +
			' in ' +
			(repo || jarvisGithubFix.REPO) +
			' has merge conflicts with main. Merge main into the PR branch, resolve every conflict keeping the intent of both sides, ' +
			'run npm run test:review and node scripts/build-jarvis-core.js --check, and push the result to the PR branch. Say in a PR comment what each conflict was and how you resolved it.';
	}
	const name = a.name || (run ? 'Jarvis fix: run ' + run : pr ? 'Jarvis fix: PR #' + pr : 'Jarvis fix');
	if (a.engine !== 'cursor' && (!repo || repo === jarvisWorker.REPO)) {
		return jarvisWorker.dispatch(ctx, {
			prompt,
			pr: pr || undefined,
			branch,
			title: name.replace(/^Jarvis fix: ?/, 'Fix ') || name,
			key: key || (run ? 'gh:diag:' + run : ''),
			by: a.by || 'Carlos',
		});
	}
	const out = await jarvisGithubFix.launchAgent(ctx, { prompt, pr: pr || undefined, branch, repo, name });
	// Only API-started agents have a bc- id the hourly watch can poll; @cursor launches are tracked on the PR/issue.
	if (out.id && /^bc-/.test(String(out.id)))
		await jarvisProcess(
			jarvisProcesses.cloudAgentRow(out.id, 'running', {
				name,
				url: out.url,
				step: 'Cursor cloud agent' + (pr ? ' on PR #' + pr : ''),
			})
		);
	return out;
}

// An owner click (github-act, action-run, a push's Run): runs at once, logged in jarvis_actions.
async function jarvisGithubAct(body, by) {
	const action = String(body.action || '');
	// A run id re-runs that run's failed jobs on any branch; workflow names re-run their newest failed run on main.
	if (action === 'rerun-ci') {
		const out = Object.assign({ ok: true }, await jarvisClickAction(Object.assign({}, body, { action }), by));
		await jarvisGithubFresh();
		return out;
	}
	if (!jarvisActions.GH_ACTIONS.includes(action)) throw new Error('Unknown GitHub action.');
	const now = Date.now();
	const target = String(
		body.target ||
			body.pr ||
			body.number ||
			body.sha ||
			body.branch ||
			body.path ||
			body.run ||
			body.workflow ||
			body.key ||
			'all'
	).slice(0, 200);
	const note = (status, detail) =>
		jarvisActions
			.log(
				getFirestore(),
				{ action, mode: 'click', status, target, detail, by, proposal: String(body.proposal || '').slice(0, 140) },
				Date.now()
			)
			.catch(() => null);
	try {
		const out = await jarvisGithubDo(action, body, now);
		await note(out.ok === false ? 'failed' : 'done', out.message);
		// The phone app and the web panel read a refusal from `error`; these answers carry it in `message`.
		return Object.assign({ action }, out, out.ok === false && !out.error ? { error: out.message || 'Not done.' } : {});
	} catch (error) {
		await note('failed', String(error.message || error));
		throw error;
	} finally {
		await jarvisGithubFresh();
	}
}

/* Hourly at :20 (#2526): the day docs and the backfill (jarvis-github.js), Gemini diagnoses of new failed main and PR
   runs (12 a Bogotá day, 3 a tick; one that fails is not tried again), and on Sunday from 18:00 the weekly retro. The
   safe and countdown fixes run in jarvisWatch's hourly pass, which reads the same source. */
async function jarvisGithubJob() {
	const db = getFirestore();
	const now = Date.now();
	const ctx = jarvisGithubCtx(now);
	const notes = [];
	const said = (out) =>
		typeof out === 'string'
			? out
			: out && typeof out === 'object'
				? Object.keys(out)
						.filter((k) => typeof out[k] === 'number' || Array.isArray(out[k]))
						.map((k) => k + ' ' + (Array.isArray(out[k]) ? out[k].length : out[k]))
						.join(', ') || 'done'
				: 'done';
	const step = async (label, run) => {
		try {
			const out = await run();
			if (out !== null) {
				notes.push(label + ': ' + said(out));
				await jarvisLog.log(null, {
					source: 'github',
					level: 'info',
					ref: 'job:jarvisGithub',
					text: 'jarvisGithub ' + label + ': ' + said(out),
				});
			}
		} catch (error) {
			notes.push(label + ' failed: ' + String(error.message || error).slice(0, 120));
			await jarvisLog.log(null, {
				source: 'github',
				level: 'error',
				ref: 'job:jarvisGithub',
				text: 'jarvisGithub ' + label + ' failed: ' + String(error.message || error),
			});
		}
	};
	const snapshot = (await jarvisExternal(['github-work'], 1))['github-work'];
	await step('days', () =>
		jarvisGithub.daily(Object.assign({}, ctx, snapshot && snapshot.ok !== false ? { snapshot } : {}))
	);
	await step('backfill', () => jarvisGithub.backfill(Object.assign({}, ctx, { limit: 10 })));
	await step('budget', () => jarvisGithub.kaanmuarBudget(ctx));
	await step('diagnosed', async () => {
		if (!ctx.gemini) return 'none (no Gemini)';
		const start = jarvisCore.zoneParts(new Date(now)).day + 'T05:00:00.000Z';
		const today = (await db.collection('jarvis_github_diag').where('at', '>=', start).limit(50).get()).size;
		const room = Math.min(3, 12 - today);
		if (room <= 0) return 'none (12 today)';
		const failedRef = db.collection('jarvis_watch').doc('github_diag_failed');
		const failedSnap = await failedRef.get().catch(() => null);
		const failed = (failedSnap && failedSnap.exists && failedSnap.data().ids) || [];
		const gw = snapshot || {};
		// Posting pipelines first (#4354): the 3/pass diagnose room heals open-social and peers before other red CI.
		const fresh = ((gw.ci || {}).failing || [])
			.filter((r) => r.id && !r.diag && (r.branch === 'main' || r.pr) && !failed.includes(String(r.id)))
			.sort((a, b) => Number(jarvisWorker.isPostingCi(b.name)) - Number(jarvisWorker.isPostingCi(a.name)));
		let done = 0;
		for (const r of fresh) {
			if (done >= room) break;
			if ((await db.collection('jarvis_github_diag').doc(String(r.id)).get()).exists) continue;
			try {
				const res = await jarvisGithubFix.diagnose(ctx, { run: r.id, repo: r.repo });
				if (res.ok !== false) done += 1;
			} catch (error) {
				console.error('Jarvis GitHub diagnosis of run ' + r.id + ' failed:', error.message);
				failed.push(String(r.id));
				await failedRef.set({ ids: failed.slice(-200), at: new Date(now).toISOString() }).catch(() => null);
			}
		}
		if (done)
			await Promise.all(
				[1, 7, 30, 90, 365].map((d) =>
					db
						.collection('jarvis_cache')
						.doc('github-work-' + d)
						.delete()
						.catch(() => null)
				)
			);
		return done + ' of ' + fresh.length + ' new failed runs';
	});
	const p = jarvisCore.zoneParts(new Date(now));
	if (p.weekday === 6 && p.hour >= 18)
		await step('retro', async () => {
			if ((await db.collection('jarvis_github_weekly').doc(jarvisGithubFix.isoWeek(now)).get()).exists) return null;
			const gw = (await jarvisExternal(['github-work'], 7))['github-work'];
			const out = await jarvisGithubFix.retro(ctx, { summary: jarvis.githubAsk(gw) });
			const mailed =
				(await mailOn('weekly')) &&
				(await sendOwnerEmail({
					subject: 'Jarvis GitHub retro, ' + out.week,
					intro: "Gemini's look back at the GitHub week: CI, PRs, the board and what to change next.",
					rows: [],
					body: out.text,
					eyebrow: 'Jarvis',
					respondUrl: jarvis.ADMIN_URL.replace('/overview/', '/github/'),
					buttonLabel: 'Open GitHub',
				}));
			return out.week + (mailed ? ', mailed' : '');
		});
	return notes.join('; ').slice(0, 280);
}

async function jarvisActionsView(now) {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const [rows, today, held, notices, countdowns] = await Promise.all([
		jarvisActions.recent(db, 60),
		jarvisActions.todayRows(db, now),
		jarvisHeld().catch(() => []),
		process.env.OWNER_NOTICES_LIVE === '1' ? jarvisFailedNotices().catch(() => []) : [],
		jarvisCountdown.view(db, now),
	]);
	return {
		actions: rows,
		settings: settings.actions,
		countdowns,
		used: Object.keys(jarvisActions.CAPS).reduce((m, k) => {
			m[k] = jarvisActions.usedToday(today, k);
			return m;
		}, {}),
		pending: {
			held: held.length,
			clean: held.filter((h) => jarvisActions.cleanRerun(h.data).ok).length,
			notices: notices.length,
		},
		noticeHours: jarvisActions.noticeHours(now),
		noticesLive: process.env.OWNER_NOTICES_LIVE === '1',
	};
}

const JARVIS_LOGGED = {
	'run-job': (b) => b.job,
	unlist: (b) => b.host,
	'send-report': (b) => (b.kind || 'review') + ' ' + (b.period || 'daily'),
	'daily-now': () => 'daily briefing',
	'weekly-now': () => 'weekly strategy',
	'digest-now': () => 'evening digest',
	'email-briefing': () => 'briefing',
	review: (b) => b.url,
	'notify-act': (b) => String(b.act || '') + ' ' + String(b.ref || '').slice(0, 100),
	'rating-decide': (b) =>
		String(b.decision || '') + ' ' + (Array.isArray(b.ids) ? b.ids.length + ' ratings' : String(b.ids || '')),
	'csat-testimonial-decide': (b) => String(b.decision || '') + ' ' + String(b.id || '').slice(0, 40),
	'brief-mark': (b) => String(b.status || '') + ' ' + String(b.key || '').slice(0, 100),
	'marketing-campaign': (b) => String(b.action || '') + ' ' + String(b.name || b.id || '').slice(0, 80),
	'marketing-block': (b) => String(b.value || '').slice(0, 100),
	'marketing-resend': (b) => String(b.to || b.id || '').slice(0, 100),
	'outreach-target': (b) => String(b.action || '') + ' ' + String(b.key || b.id || '').slice(0, 60),
	'geo-target': (b) => (b.on ? 'target ' : 'drop ') + String(b.cc || '').slice(0, 2),
	'geo-costs-save': (b) => (Array.isArray(b.items) ? b.items.length : 0) + ' monthly costs',
	'geo-country-confirm': (b) =>
		(b.skip === true
			? 'skip '
			: String(b.cc || '')
					.slice(0, 2)
					.toUpperCase() + ' ') + String(b.host || '').slice(0, 80),
	'marketing-queue': (b) =>
		String(b.hosts || '')
			.split(/[\n;]+/)
			.filter(Boolean).length + ' hosts',
	'marketing-command': (b) =>
		String(b.action || '') + ' ' + String(b.email || b.week || b.value || b.name || b.job || b.id || '').slice(0, 100),
	'engagement-decide': (b) => String(b.decision || '') + ' ' + String(b.key || b.id || '').slice(0, 60),
	'engagement-decide-all': (b) =>
		'approve all ' + String(b.what || 'reply').slice(0, 8) + ' ' + String(b.network || 'all').slice(0, 20),
	'social-decide-all': (b) => String(b.decision || 'approved') + ' all social',
	'notice-decide-all': (b) => (b.send === true ? 'send' : 'drop') + ' all notices',
	'owner-tags-decide-all': (b) => String(b.decision || b.act || 'approve') + ' all suggested',
	'worker-decide-all': (b) => String(b.decision || 'approve') + ' all gates',
	'engagement-settings': (b) =>
		Object.keys(b.settings || b)
			.filter((k) => k !== 'op' && k !== 'days')
			.join(', ')
			.slice(0, 100),
	'outreach-send-settings': (b) =>
		Object.keys(b.settings || b)
			.filter((k) => k !== 'op')
			.join(', ')
			.slice(0, 100),
	'engagement-connect': (b) => (b.disconnect ? 'disconnect ' : 'connect ') + String(b.network || '').slice(0, 20),
	'engagement-report': (b) => String(b.period || 'daily') + ' engagement report',
	'owner-tags-run': (b) => (b && b.backfill ? 'owner tags backfill' : 'owner tags run'),
	'owner-tags-settings': (b) =>
		Object.keys(b.settings || b)
			.filter((k) => k !== 'op')
			.join(', ')
			.slice(0, 100),
	'owner-tags-decide': (b) => String(b.decision || '') + ' ' + String(b.report || '').slice(0, 60),
	'owner-tags-account': (b) =>
		String(b.status || 'approved') + ' ' + String(b.url || (b.network || '') + ':' + (b.handle || '')).slice(0, 100),
	'github-diagnose': (b) => 'run ' + String(b.run || '').slice(0, 20),
	'github-agent': (b) => (b.pr ? 'PR #' + b.pr + ' ' : '') + String(b.key || b.run || b.prompt || '').slice(0, 100),
};


async function jarvisApprovalsStaleSweep() {
	const db = getFirestore();
	const now = Date.now();
	const jobs = [
		{ col: 'jarvis_actions', snap: await db.collection('jarvis_actions').where('status', '==', 'waiting').limit(200).get().catch(() => null) },
		{ col: 'jarvis_countdowns', snap: await db.collection('jarvis_countdowns').where('status', '==', 'waiting').limit(200).get().catch(() => null) },
		{ col: 'jarvis_proposals', snap: await db.collection('jarvis_proposals').limit(200).get().catch(() => null) },
	];
	let n = 0;
	for (const job of jobs) {
		if (!job.snap) continue;
		const rows = job.snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
		for (const row of opsApprovals.staleSweep(rows, now)) {
			await db
				.collection(job.col)
				.doc(row.id)
				.set({ status: 'stale', markedStaleAt: row.markedStaleAt, staleAt: row.staleAt, until: new Date(now + 30 * 864e5).toISOString() }, { merge: true })
				.catch((error) => console.error('approvals stale ' + job.col + '/' + row.id + ':', error && error.message));
			n++;
		}
	}
	return n ? n + ' approvals marked stale' : 'no stale approvals';
}

async function jarvisWatchRun() {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	const phones = await jarvisPush.targets(db, 'alerts');
	if (!settings.mail.watch && !(await jarvisPush.anyTargets(db, 'alerts'))) return 'off in settings';
	const now = Date.now();
	const [base, github] = await Promise.all([
		jarvisExternal(['health', 'jobs', 'uptime', 'money', 'safety', 'platform', 'mailbox'], 1),
		jarvisExternal(['github-work'], 1),
	]);
	const external = Object.assign(base, github);
	const items = jarvisCore.openBrief(
		jarvis.watchItems(external, settings.thresholds),
		await jarvisProposals.savedBrief(db),
		new Date(now)
	).open;
	const { day, ref, sent, fresh } = await jarvis.unsentToday(db, items, { now });
	if (!fresh.length) return 'nothing new';
	const push = await jarvisPush
		.send(getMessaging(), db, phones, jarvisPush.alertMessage(fresh))
		.catch((error) => ({ sent: 0, error: String(error.message || error).slice(0, 200) }));
	if (settings.mail.watch)
		await sendOwnerEmail({
			subject:
				'Jarvis alert: ' + fresh[0].text.slice(0, 90) + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ' more)' : ''),
			intro: 'Jarvis crossed an alert threshold you set. Each issue is mailed once a day.',
			rows: fresh.map((row) => ({ label: row.product, value: row.text })),
			body: 'Change the limits or turn the watch off in Admin > Statistics > Settings.',
			eyebrow: 'Jarvis',
			respondUrl: jarvis.ADMIN_URL.replace('/overview/', '/systems/'),
			buttonLabel: 'Open Systems',
		});
	const at = new Date(now).toISOString();
	fresh.forEach((row) => {
		sent[row.key] = at;
	});
	await ref.set({ day, sent });
	return (
		fresh.length +
		' new alert' +
		(fresh.length > 1 ? 's' : '') +
		', pushed to ' +
		push.sent +
		' phone' +
		(push.sent === 1 ? '' : 's')
	);
}

// Jarvis change ledger (#3784): each shipped change against the metric it was meant to move, one read of the day rollups.
async function jarvisChangeLedger() {
	const db = getFirestore();
	const out = await changeLedger.run(db, require('./change-ledger.json').entries, Date.now(), dayRows);
	const saved = JSON.parse(JSON.stringify(out));
	await db.collection('jarvis_ledger').doc('latest').set(saved);
	await jarvisSnap.drop(db, ['ledger']).catch(() => null);
	const count = (status) => saved.results.filter((row) => row.status === status).length;
	return (
		saved.results.length +
		' changes: ' +
		count('better') +
		' better, ' +
		count('worse') +
		' worse, ' +
		count('flat') +
		' flat, ' +
		count('too early') +
		' too early'
	);
}
exports.jarvisChangeLedger = scheduled(functions, 'jarvisChangeLedger', () => jarvisChangeLedger());

exports.jarvisDailyBriefing = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '512MB', secrets: SECRETS.jarvisMail }),
	'jarvisDailyBriefing',
	async () => {
		const out = await jarvisDaily({ force: false });
		const cal = out.calendar && typeof out.calendar === 'object' ? out.calendar : null;
		const dates = cal
			? cal.error
				? '; calendar failed: ' + cal.error
				: '; calendar ' + cal.paused + ' paused, ' + cal.resumed + ' resumed, ' + cal.reminded + ' reminded'
			: '';
		return (
			(out.off || (out.sent ? 'sent' : 'not sent') + ', ' + out.items + ' lines') +
			dates +
			(out.geoHistory ? '; ' + out.geoHistory : '')
		);
	}
);

// The evening digest (#1672): the last 24 hours of pushes, what still waits for a decision, and what ran.
async function jarvisEvening({ force }) {
	const db = getFirestore();
	const settings = await jarvis.readSettings(db);
	if (!settings.mail.digest && !force) return 'off in settings';
	const since = new Date(Date.now() - 24 * 3600000).toISOString();
	const [pushes, actions, held, replies, notices, marks, rescue, fixes] = await Promise.all([
		db.collection('jarvis_pushes').where('at', '>=', since).limit(500).get(),
		db.collection('jarvis_actions').where('at', '>=', since).limit(500).get(),
		jarvisHeld(),
		db.collection('url_review_owner_replies').where('status', '==', 'waiting').limit(50).get(),
		db.collection('url_review_owner_notices').where('status', '==', 'pending').limit(300).get(),
		jarvisProposals.saved(db),
		jarvisSource('rescue', 7).catch(() => null),
		jarvisSource('fixes', 7).catch(() => null),
	]);
	const mail = jarvisDigest.digestMail({
		pushes: pushes.docs.map((doc) => doc.data()),
		actions: actions.docs.map((doc) => doc.data()),
		waiting: {
			reruns: held.map((h) => ({ host: h.data.host || h.id })),
			ownerReplies: replies.docs.map((doc) => ({ domain: doc.get('domain') || doc.get('from') })),
			notices: notices.docs.map((doc) => ({ domain: doc.id })),
			promises: (rescue && rescue.openList) || [],
			fixes: (fixes && fixes.paidList) || [],
		},
		marked: new Set(marks.map((row) => row.key)),
	});
	if (!mail) return 'empty day, nothing sent';
	const sent = await sendOwnerEmail({
		subject: mail.subject,
		intro: mail.intro,
		rows: mail.rows,
		body: mail.body,
		eyebrow: 'Jarvis',
		respondUrl: jarvis.ADMIN_URL,
		buttonLabel: 'Open Jarvis',
	});
	if (!sent) throw new Error('The evening digest email was not sent.');
	return mail.subject;
}

exports.jarvisEveningDigest = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.mail }),
	'jarvisEveningDigest',
	() => jarvisEvening({ force: false })
);
exports.jarvisWeeklyStrategy = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '512MB', secrets: SECRETS.jarvisMail }),
	'jarvisWeeklyStrategy',
	async () => {
		const out = await jarvisWeekly({ force: false });
		return typeof out === 'string' ? out : (out.sent ? 'sent' : 'not sent') + ', ' + out.proposals + ' proposals';
	}
);
// Outreach notices waiting for Send or Drop: one push for whatever arrived since the last, at most hourly.
async function jarvisNoticesRun() {
	const db = getFirestore();
	const phones = await jarvisPush.targets(db, 'outreach');
	if (!(await jarvisPush.anyTargets(db, 'outreach'))) return 'no phones or browsers for outreach';
	const ref = db.collection('jarvis_watch').doc('notices');
	const [state, snap] = await Promise.all([
		ref.get(),
		db.collection('url_review_owner_notices').where('status', '==', 'pending').get(),
	]);
	const pending = snap.docs.map((d) => Object.assign({ domain: d.id }, d.data()));
	const now = Date.now();
	const last = state.exists ? state.data() : {};
	const due = jarvisNotify.noticesDue(pending, last.lastAt || '', now, last.waiting);
	if (!due.length) return pending.length + ' pending, none new';
	// Send is refused until the site's card is on Live Reports, so those notices wait for a later hour (#2893).
	const index = await liveReportIndex().catch(() => null);
	const fresh = due.filter((n) => index && ownerNotice.liveCard(index, n.host));
	const waiting = due.filter((n) => !fresh.includes(n)).map((n) => n.domain);
	// One notification per notice with Send and Skip (#1670); past 6, the rest share one.
	let sent = 0;
	for (const n of fresh.slice(0, 6))
		sent += (await jarvisPush.send(getMessaging(), db, phones, jarvisMailPush.noticeMessage(n))).sent;
	if (fresh.length > 6)
		sent += (
			await jarvisPush.send(getMessaging(), db, phones, jarvisNotify.noticesMessage(fresh.slice(6), pending.length))
		).sent;
	await ref.set({ lastAt: new Date(now).toISOString(), pending: pending.length, waiting });
	return (
		fresh.length +
		' new notices, ' +
		sent +
		' pushes' +
		(waiting.length ? ', ' + waiting.length + ' wait for Live Reports' : '')
	);
}

// Every hour: the safe actions first (jarvis-actions.js), then the alert watch and the outreach notices push.
// #2480: Brave index coverage daily, and the Monday push of the missing pages (functions/jarvis-index.js).
exports.jarvisIndexCheck = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.jarvisIndex }),
	'jarvisIndexCheck',
	async () => {
		const out = await jarvisIndex.check({ fetch, env: process.env, db: getFirestore(), now: Date.now() });
		if (!out.ok) throw new Error(out.error);
		return `${out.indexed} of ${out.total} sitemap pages indexed on Brave`;
	}
);

exports.jarvisIndexPush = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '256MB', secrets: SECRETS.jarvisIndex }),
	'jarvisIndexPush',
	async () => {
		const db = getFirestore();
		const now = Date.now();
		const missing = await jarvisIndex.gaps({ fetch, db, now });
		if (!missing) throw new Error('No Brave index check in the last 2 days; see jarvisIndexCheck.');
		if (!missing.length) return "Nothing missing from Brave's index.";
		const target = 'search index @ ' + new Date(now).toISOString().slice(0, 10);
		try {
			const res = await jarvisIndex.push({ fetch, env: process.env, db, now, browse: browserJob }, missing);
			await jarvisActions.log(
				db,
				{ action: 'index-submit', mode: 'auto', status: 'done', target, detail: res.detail },
				now
			);
			return res.detail;
		} catch (error) {
			await jarvisActions.log(
				db,
				{ action: 'index-submit', mode: 'auto', status: 'failed', target, detail: error.message || String(error) },
				now
			);
			throw error;
		}
	}
);

// Hourly watch grew past 512 MiB (~533 MiB used) and OOM-killed every hour from 2026-12-11 (#5275).
exports.jarvisWatch = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '2GB', secrets: SECRETS.jarvisWatch }),
	'jarvisWatch',
	async () => {
		// Uptime moved to jarvisUptime (#5280) so this kitchen-sink tick stays under memory headroom.
		const up = 'uptime:separate';
		let acts;
		try {
			acts = await jarvisAutoActions();
		} catch (error) {
			console.error('Jarvis actions failed:', error);
			acts = 'actions failed: ' + String(error.message || error).slice(0, 120);
		}
		const watch = await jarvisWatchRun();
		const approvalsStale = await jarvisApprovalsStaleSweep().catch(
			(error) => 'approvals stale failed: ' + String(error.message || error).slice(0, 120)
		);
		const notices = await jarvisNoticesRun().catch(
			(error) => 'notices failed: ' + String(error.message || error).slice(0, 120)
		);
		const social = await jarvisSocialRun().catch(
			(error) => 'social failed: ' + String(error.message || error).slice(0, 120)
		);
		const resent = await mailRetry
			.retry({ db: getFirestore(), sgMail: prepareMail() ? sgMail : null, fetch, key: process.env.SENDGRID_API_KEY })
			.catch((error) => 'mail retry failed: ' + String(error.message || error).slice(0, 120));
		const pagespeed = await pageSpeedDeps('jarvis')
			.then((deps) => jarvisPageSpeed.tick(deps))
			.catch((error) => 'pagespeed failed: ' + String(error.message || error).slice(0, 120));
		const agents = await jarvisProcesses
			.cloudAgents(jarvisLiveDeps(), { fetch, key: process.env.CURSOR_API_KEY })
			.catch((error) => 'cloud agents failed: ' + String(error.message || error).slice(0, 120));
		const mapActions = await jarvisGeoActionsRefresh().catch(
			(error) => 'map actions failed: ' + String(error.message || error).slice(0, 120)
		);
		// With no app or page reading, this hourly load is what finds the sections that moved (#2509).
		const live = jarvisLiveNote(await jarvisLivePush('jarvisWatch'));
		return (
			watch +
			'; ' +
			acts +
			'; ' +
			approvalsStale +
			'; ' +
			notices +
			'; ' +
			social +
			'; ' +
			resent +
			'; ' +
			pagespeed +
			'; ' +
			up +
			'; ' +
			agents +
			'; ' +
			mapActions +
			'; ' +
			live
		);
	}
);

async function jarvisUptimeRun() {
	const now = Date.now();
	const t = await jarvis.uptimeLog(
		getFirestore(),
		await jarvisCached('uptime', 0, () => jarvis.uptime(fetch, { now })),
		now,
		(n) => FieldValue.increment(n)
	);
	return 'uptime ' + t.up + '/' + t.checks + ' pages up';
}


// Hourly uptime log (#5280): split out of jarvisWatch to cut the fat hourly kitchen-sink.
exports.jarvisUptime = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '512MB', secrets: SECRETS.jarvisWatch }),
	'jarvisUptime',
	() => jarvisUptimeRun()
);

// Every ten minutes (#1977): the countdowns that came due run.
exports.jarvisCountdowns = scheduled(
	functions.runWith({ timeoutSeconds: 300, memory: '512MB', secrets: SECRETS.jarvisCountdowns }),
	'jarvisCountdowns',
	jarvisCountdownRun
);

// Every minute (#2810): Actions runs, issues, PRs, board moves and the Cloud Functions log into Jarvis > Console.
exports.jarvisLogPoll = scheduled(
	functions.runWith({ timeoutSeconds: 60, memory: '256MB', secrets: SECRETS.jarvisLogPoll }),
	'jarvisLogPoll',
	() =>
		jarvisLogPoll.poll({
			fetch,
			db: getFirestore(),
			now: Date.now(),
			token: (scope) => githubApp.token(scope),
			googleToken: () => jarvis.googleToken(fetch, 'https://www.googleapis.com/auth/cloud-platform'),
			onRuns: (repo, runs) =>
				repo === BUG_REPO
					? jarvisProcesses.settleRuns(jarvisLiveDeps(), runs, {
							isDeploy: jarvisGithub.isDeploy,
							jobFiles: GITHUB_JOB_FILES,
						})
					: Promise.resolve(),
		})
);

// Hourly at :20 (#2526): GitHub day docs, backfill, diagnoses and the Sunday retro.
exports.jarvisGithub = scheduled(
	functions.runWith({ timeoutSeconds: 540, memory: '1GB', secrets: SECRETS.jarvisGithub }),
	'jarvisGithub',
	jarvisGithubJob
);

// Every 30 minutes (#1988, #3613 meta-scout): cloud read and plan, folded with Mac/Reddit/owner-tags/student status.
exports.engagementScout = scheduled(
	functions.runWith({ timeoutSeconds: 540, memory: '1GB', secrets: SECRETS.engagement }),
	'engagementScout',
	async () => jarvisEngagement.runNote((await metaScout.run(engagementDeps())).run)
);
const engagementReport = (period) => async () => {
	const out = await jarvisEngagement.sendReport(engagementDeps(), period);
	if (!out.sent) throw new Error('The ' + period + ' engagement report was not mailed.');
	return out.subject;
};
exports.engagementDailyReport = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '512MB', secrets: SECRETS.engagement }),
	'engagementDailyReport',
	engagementReport('daily')
);
// Sunday's weekly report also files the report replies' results ticket on the board (#2471).
exports.engagementWeeklyReport = scheduled(
	functions.runWith({ timeoutSeconds: 180, memory: '512MB', secrets: SECRETS.engagementWeekly }),
	'engagementWeeklyReport',
	async () => {
		const subject = await engagementReport('weekly')();
		const token = await githubApp.token();
		if (!token) return subject + '; no GitHub token is set, so no results ticket';
		const ticket = await jarvisEngagement.resultsTicket(
			Object.assign(engagementDeps(), { openIssue: (issue) => openBoardIssue(issue, token) })
		);
		return subject + '; results ticket: ' + ticket.note;
	}
);
exports.engagementMonthlyReport = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '512MB', secrets: SECRETS.engagement }),
	'engagementMonthlyReport',
	engagementReport('monthly')
);

// Daily at 10:15 (#2633): tag report owners and the accounts around them under our report posts, and reply under owners' posts.
const ownerTagsDeps = () =>
	Object.assign(engagementDeps(), {
		site: customerMail.SITE,
		gemini: (prompt) => jarvisEngagement.geminiJson(fetch, process.env, prompt),
	});
exports.ownerTags = scheduled(
	functions.runWith({ timeoutSeconds: 540, memory: '512MB', secrets: SECRETS.engagement }),
	'ownerTags',
	async () => ownerTags.runNote(await ownerTags.run(ownerTagsDeps()))
);

// Daily at 10:45 (#3138): the student communities list in, and each active community's weekly value post drafted (sent by the Mac once approved).
const studentOutreach = require('./student-outreach');
exports.studentOutreach = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB' }),
	'studentOutreach',
	async () => {
		const deps = engagementDeps();
		deps.sendMode = (kind) => outreachSend.sendMode(deps.db, { kind, now: deps.now });
		return studentOutreach.runNote(await studentOutreach.run(deps));
	}
);

const tiktokWatch = require('./tiktok-business-watch');

// Every hour until TikTok answers the Business application (#1889): the decision is pushed, mailed and noted on #1888 once.
async function tiktokBusinessRun() {
	const ref = getFirestore().collection('jarvis_watch').doc('tiktok_business');
	const state = (await ref.get()).data() || {};
	if (state.decided) return 'decided: ' + state.decided.verdict;
	if (!process.env.QA_MAIL_APP_PASSWORD) throw new Error('QA_MAIL_APP_PASSWORD is not set.');
	const mails = await tiktokWatch.fetchMails(
		{ user: process.env.QA_MAIL_USER || tiktokWatch.MAILBOX, pass: process.env.QA_MAIL_APP_PASSWORD },
		require('imapflow').ImapFlow,
		require('mailparser').simpleParser
	);
	const { decided, unclear } = tiktokWatch.sort(mails, state.seen);
	for (const m of decided ? [decided] : unclear) {
		await pushOwner(tiktokWatch.message(m));
		await sendOwnerEmail(tiktokWatch.mail(m)).catch((error) => console.error('TikTok decision mail failed:', error));
	}
	if (decided) {
		const token = await githubApp.token();
		if (token)
			await github(
				'/repos/' + BUG_REPO + '/issues/' + tiktokWatch.TICKET + '/comments',
				{ body: tiktokWatch.comment(decided) },
				token
			).catch((error) => console.error('TikTok decision comment failed:', error));
	}
	const seen = Array.from(new Set((state.seen || []).concat(unclear.map((m) => m.id)))).slice(-100);
	await ref.set(
		Object.assign(
			{ seen, checkedAt: new Date().toISOString(), mails: mails.length },
			decided
				? {
						decided: {
							verdict: decided.verdict,
							id: decided.id,
							from: decided.from,
							subject: decided.subject,
							date: decided.date,
						},
					}
				: {}
		)
	);
	return decided
		? 'decided: ' + decided.verdict
		: mails.length + ' TikTok mails, ' + unclear.length + ' unclear pushed';
}

exports.tiktokBusinessWatch = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.tiktokBusinessWatch }),
	'tiktokBusinessWatch',
	tiktokBusinessRun
);

const mailboxGraduate = require('./mailbox-graduate');

// Daily from 24 Nov (#2382): the warmed-up secondary-domain mailboxes join the open Instantly campaigns.
async function mailboxGraduateRun() {
	const ref = getFirestore().collection('jarvis_watch').doc('mailbox_graduate');
	const out = await mailboxGraduate.run({
		fetch,
		key: process.env.INSTANTLY_API_KEY,
		state: (await ref.get()).data() || {},
		notify: async (r) => {
			await pushOwner(r.push);
			await sendOwnerEmail(r.mail).catch((error) => console.error('Mailbox graduation mail failed:', error));
			const token = await githubApp.token();
			if (token)
				await github(
					'/repos/' + BUG_REPO + '/issues/' + mailboxGraduate.TICKET + '/comments',
					{ body: r.comment },
					token
				).catch((error) => console.error('Mailbox graduation comment failed:', error));
		},
	});
	await ref.set(out.state);
	return out.note;
}

exports.mailboxGraduate = scheduled(
	functions.runWith({ timeoutSeconds: 120, memory: '256MB', secrets: SECRETS.mailboxGraduate }),
	'mailboxGraduate',
	mailboxGraduateRun
);

const mailInbound = require('./mail-inbound');
const mailCodes = () => getFirestore().collection('jarvis_mail_codes');

async function ingestDmarcReport(payload) {
	const store = reviewAuth.firestoreStore(getFirestore());
	return dmarcInbound.ingest(payload, {
		store,
		proofsFor: (email) => ownerProofRows(email),
		now: Date.now(),
	});
}

async function mailCodeRows() {
	const now = Date.now();
	const snap = await mailCodes()
		.where('at', '>', new Date(now - mailInbound.KEEP_MS).toISOString())
		.orderBy('at', 'desc')
		.limit(10)
		.get();
	return mailInbound.rows(
		snap.docs.map((d) => d.data()),
		now
	);
}

const mailHealth = require('./mail-health');
const mailCanaryDoc = () => getFirestore().collection('jarvis_mail').doc(mailHealth.CANARY);

async function mailCanaryBack(token, now) {
	if (!token) return false;
	return getFirestore().runTransaction(async (tx) => {
		const ref = mailCanaryDoc();
		const snap = await tx.get(ref);
		const back = mailHealth.canaryBack(snap.exists ? snap.data() : null, token, now);
		if (back) tx.update(ref, back);
		return !!back;
	});
}

// The daily round trip (#1900): SendGrid mails canary@, ImprovMX forwards it to the webhook, and the webhook marks
// it back. The mailbox source in Jarvis alerts when it has not come back within half an hour.
async function mailCanaryRun() {
	const from = prepareMail();
	if (!from) throw new Error('SendGrid is not configured.');
	const now = Date.now();
	const ref = mailCanaryDoc();
	const prev = await ref.get();
	const before = mailHealth.canaryState(prev.exists ? prev.data() : null, now);
	const token = crypto.randomBytes(6).toString('hex');
	const mail = mailHealth.canaryMail(token);
	await ref.set(mailHealth.canarySent(prev.exists ? prev.data() : null, token, now));
	await mailRetry.send(
		sgMail,
		getFirestore(),
		{
			to: mail.to,
			from,
			subject: mail.subject,
			text: mail.text,
			categories: ['mail-canary'],
			trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
		},
		now
	);
	return 'sent ' + token + '; the last one was ' + before.state;
}

exports.mailCanary = scheduled(
	functions.runWith({ timeoutSeconds: 60, memory: '256MB', secrets: SECRETS.mailCanary }),
	'mailCanary',
	mailCanaryRun
);

// SendGrid Event Webhook (signed ECDSA) → Firestore email_events for Jarvis bounce/block alerts (#4666).
const sendgridEvents = require('./sendgrid-events');
exports.sendgridEvents = functions
	.runWith({ timeoutSeconds: 60, memory: '256MB', maxInstances: 5, secrets: SECRETS.sendgridEvents })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		try {
			const db = getFirestore();
			const out = await sendgridEvents.handle(req, {
				publicKey: process.env.SENDGRID_WEBHOOK_PUBLIC_KEY || '',
				now: Date.now(),
				store: {
					async set(id, row) {
						const expireAt = new Date(Date.now() + 90 * 24 * 3600 * 1000);
						await db
							.collection('email_events')
							.doc(id)
							.set(Object.assign({}, row, { expireAt }), { merge: true });
					},
				},
			});
			res.status(out.status).send(out.state === 'ok' ? '' : out.state);
		} catch (error) {
			console.error('sendgridEvents failed:', error);
			res.status(500).send('Failed');
		}
	});

// ImprovMX posts each mail to qa@ and the per-channel aliases here as JSON (#1898). A code or a checked confirm
// link is kept for a day and pushed to Jarvis once; a retry of the same mail finds its row and pushes nothing.
// Other mail to qa@ or a face address that matches an owner notice goes into the owner-replies queue (#1899, #2312).
// DMARC aggregate / TLS-RPT mail is reduced to counts only when consent is on for that domain (#3777); raw report discarded.
// The daily canary to canary@ only marks its round trip back (#1900).
exports.mailInbound = functions
	.runWith({ timeoutSeconds: 60, memory: '256MB', maxInstances: 5, secrets: SECRETS.mailInbound })
	.https.onRequest(async (req, res) => {
		res.set('X-Robots-Tag', 'noindex');
		const key = process.env.MAIL_WEBHOOK_KEY || '';
		const given = String(req.query.key || '');
		if (!key || given.length !== key.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key))) {
			res.status(403).send('Forbidden');
			return;
		}
		if (req.method !== 'POST' || !req.body || typeof req.body !== 'object') {
			res.status(400).send('Expected an ImprovMX webhook POST');
			return;
		}
		try {
			const mail = mailInbound.read(req.body, req.query.alias);
			if (mail.alias === mailHealth.CANARY) {
				res
					.status(200)
					.send(
						(await mailCanaryBack(mailHealth.tokenOf(mail.subject), Date.now()))
							? 'canary back'
							: 'canary not in flight'
					);
				return;
			}
			if (dmarcInbound.looksLikeReport(req.body)) {
				const report = await ingestDmarcReport(req.body);
				res
					.status(200)
					.send(
						report.outcome === 'counted'
							? 'report ' + report.kinds.join('+') + ' ' + report.domain
							: 'report ' + report.outcome + (report.domain ? ' ' + report.domain : '')
					);
				return;
			}
			const row = mailInbound.codeOf(mail);
			// Bounce class and auth-results are named in the answer and the log (labels only), never stored or acted on here (#3837).
			const bounce = row ? '' : mailInbound.bounceLabel(req.body);
			const auth = row ? '' : mailInbound.authLabel(req.body);
			const named = [bounce, auth].filter(Boolean).join(', ');
			if (named) console.log('mailInbound: ' + named + ' to ' + (mail.alias || '?'));
			if (!row && (mail.alias === 'qa' || mailFace.isFaceAlias(mail.alias)) && !mailInbound.fromUs(mail.fromEmail)) {
				const out = await takeOwnerReply(
					mailInbound.replyMail(req.body),
					mailInbound.replyAuth(req.body.headers),
					true
				);
				res
					.status(200)
					.send(
						(out.outcome === 'taken'
							? 'owner reply ' + out.id
							: out.outcome === 'seen'
								? 'seen'
								: 'no code, ' + out.outcome) + (named ? ', ' + named : '')
					);
				return;
			}
			if (!row) {
				res.status(200).send(named ? 'no code, ' + named : 'no code');
				return;
			}
			const now = Date.now();
			const saved = Object.assign({}, row, {
				at: new Date(now).toISOString(),
				expireAt: new Date(now + mailInbound.KEEP_MS),
			});
			try {
				await mailCodes().doc(mailInbound.docId(mail)).create(saved);
			} catch (error) {
				if (error && (error.code === 6 || /already exists/i.test(error.message || ''))) {
					res.status(200).send('seen');
					return;
				}
				throw error;
			}
			await pushOwner(mailInbound.message(row));
			const old = await mailCodes()
				.where('at', '<', new Date(now - mailInbound.KEEP_MS).toISOString())
				.limit(20)
				.get();
			await Promise.all(old.docs.map((d) => d.ref.delete().catch(() => null)));
			res.status(200).send('pushed ' + row.service);
		} catch (error) {
			console.error('mailInbound failed:', error);
			res.status(500).send('Failed');
		}
	});

// A v1 instance serves one request at a time, and the admin page opens with several in parallel.
exports.jarvis = functions
	.runWith({ timeoutSeconds: 180, memory: '512MB', maxInstances: 10, secrets: SECRETS.jarvis })
	.https.onRequest(async (req, res) => {
		res.set('Access-Control-Allow-Origin', reviewOrigin(req));
		res.set('Vary', 'Origin');
		res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
		res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
		res.set('Access-Control-Expose-Headers', 'ETag');
		res.set('Cache-Control', 'no-store');
		if (req.method === 'OPTIONS') {
			res.status(204).send('');
			return;
		}
		if (req.method !== 'POST') {
			res.status(405).json({ error: 'POST only.' });
			return;
		}
		if ((req.body || {}).op === 'app-release') {
			try {
				res.json(
					await jarvisPush.releasePush(fetch, getFirestore(), getMessaging(), {
						token: await githubApp.token(),
						now: Date.now(),
					})
				);
			} catch (error) {
				res.status(502).json({ error: error.message });
			}
			return;
		}
		// The PageSpeed workflows (#1978) need no sign-in: Jarvis reads the branch, the run and the PR from GitHub itself.
		if ((req.body || {}).op === 'pagespeed-pr' || (req.body || {}).op === 'pagespeed-merged') {
			try {
				const deps = await pageSpeedDeps('jarvis');
				res.json(
					Object.assign(
						{ ok: true },
						req.body.op === 'pagespeed-pr'
							? await jarvisPageSpeed.openPr({ fetchImpl: fetch, token: deps.token, branch: req.body.branch })
							: await jarvisPageSpeed.merged(deps, { pr: req.body.pr, run: req.body.run })
					)
				);
			} catch (error) {
				res.status(400).json({ ok: false, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// A browser notification's button (#1671): the service worker holds no sign-in, so the push signed each button.
		if ((req.body || {}).op === 'notify-act' && (req.body || {}).sig) {
			const b = req.body;
			const db = getFirestore();
			const target = String(b.act || '') + ' ' + String(b.ref || '').slice(0, 100);
			try {
				const k = await jarvisWebPush.keys(db, require('web-push'));
				if (b.text || !jarvisWebPush.verify(k.signKey, b, Date.now())) {
					res.status(403).json({ ok: false, error: 'This button expired. Open Jarvis to do it.' });
					return;
				}
				const out = await jarvisNotifyAct({ ref: b.ref, act: b.act }, 'browser push');
				if (out && out.live) await jarvisNotifyLive(out.live);
				await jarvisActions
					.log(db, { action: 'notify-act', mode: 'click', status: 'done', target, by: 'browser push' }, Date.now())
					.catch(() => null);
				res.json(Object.assign({ ok: true, op: 'notify-act' }, out));
			} catch (error) {
				await jarvisActions
					.log(
						db,
						{
							action: 'notify-act',
							mode: 'click',
							status: 'failed',
							target,
							detail: String((error && error.message) || error),
							by: 'browser push',
						},
						Date.now()
					)
					.catch(() => null);
				res.json({ ok: false, op: 'notify-act', error: String((error && error.message) || error).slice(0, 300) });
			}
			return;
		}
		// The Mac's browser agent (#1991) signs with the token it paired, not the owner sign-in.
		if (String((req.body || {}).op || '').startsWith('engagement-mac-')) {
			try {
				res.json(
					await engagementMac.handle(
						Object.assign(engagementDeps(), { now: Date.now() }),
						req.body,
						String(req.get('x-mac-token') || '')
					)
				);
			} catch (error) {
				res.status(error.status || 400).json({ ok: false, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// The Reddit sync (reddit-engagement.yml, #2614) signs with REDDIT_ENGAGEMENT_TOKEN.
		if ((req.body || {}).op === 'engagement-reddit-sync') {
			try {
				res.json(
					await engagementReddit.handle(
						Object.assign(engagementDeps(), { now: Date.now() }),
						req.body,
						String(req.get('x-reddit-token') || '')
					)
				);
			} catch (error) {
				res.status(error.status || 400).json({ ok: false, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// telegram-connect.yml sends the repo's bot token; the token itself is the proof (engagement-act.js connectTelegramCi).
		if ((req.body || {}).op === 'engagement-telegram-connect') {
			try {
				const deps = Object.assign(engagementDeps(), { now: Date.now() });
				const out = await require('./engagement-act').connectTelegramCi(deps, req.body);
				await jarvisEngagement.clearCache(deps.db);
				res.json(Object.assign({ ok: true }, out));
			} catch (error) {
				res.status(400).json({ ok: false, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// The Mac's GitHub uploader (#2526) signs with the same paired token as the browser agent.
		if ((req.body || {}).op === 'github-local') {
			try {
				const db = getFirestore();
				await engagementMac.verify(db, String(req.get('x-mac-token') || ''));
				res.json(Object.assign({ op: 'github-local' }, await jarvisGithubFix.localIngest(db, req.body, Date.now())));
			} catch (error) {
				res
					.status(error.status || 400)
					.json({ ok: false, op: 'github-local', error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// The outreach routines (#3136) mint trials and keep the people ledger with the Mac's paired token.
		if (Object.prototype.hasOwnProperty.call(outreachTrials.OPS, String((req.body || {}).op || ''))) {
			try {
				const db = getFirestore();
				await engagementMac.verify(db, String(req.get('x-mac-token') || ''));
				res.json(Object.assign({ op: req.body.op }, await outreachTrials.handle({ db, now: Date.now() }, req.body)));
			} catch (error) {
				res
					.status(error.status || 400)
					.json({ ok: false, op: req.body.op, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// When their drafts go out on their own (#3137): approval for the first days after launch, then daily caps.
		if (Object.prototype.hasOwnProperty.call(outreachSend.OPS, String((req.body || {}).op || ''))) {
			try {
				const db = getFirestore();
				await engagementMac.verify(db, String(req.get('x-mac-token') || ''));
				res.json(Object.assign({ op: req.body.op }, await outreachSend.handle({ db, now: Date.now() }, req.body)));
			} catch (error) {
				res
					.status(error.status || 400)
					.json({ ok: false, op: req.body.op, error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// Jarvis's worker (jarvis-worker.yml, #2957) proves itself with its run's GitHub OIDC token.
		if ((req.body || {}).op === 'worker-report') {
			try {
				const out = await jarvisWorker.report(
					jarvisGithubCtx(Date.now()),
					req.body,
					String(req.get('x-worker-oidc') || '')
				);
				if (out.state !== 'running') await jarvisGithubFresh();
				for (const msg of [jarvisWorker.budgetMessage(out.crossed, out.monthUsd), jarvisWorker.gateMessage(out)].filter(Boolean)) {
					const db = getFirestore();
					await jarvisPush
						.send(getMessaging(), db, await jarvisPush.targets(db, 'alerts'), msg)
						.catch((error) => console.error('Jarvis worker push failed:', error));
				}
				res.json(Object.assign({ op: 'worker-report' }, out));
			} catch (error) {
				res
					.status(error.status || 400)
					.json({ ok: false, op: 'worker-report', error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		// The Mac's agents (#2548): the engagement browser and Cursor's hooks report their state with the paired token.
		if ((req.body || {}).op === 'process-report') {
			try {
				const db = getFirestore();
				await engagementMac.verify(db, String(req.get('x-mac-token') || ''));
				const rows = jarvisProcesses.macRows(req.body);
				if (!rows.length) throw new Error('No agent rows to report.');
				res.json(
					Object.assign({ ok: true, op: 'process-report' }, await jarvisProcesses.report(jarvisLiveDeps(), rows))
				);
			} catch (error) {
				res
					.status(error.status || 400)
					.json({ ok: false, op: 'process-report', error: String(error.message || error).slice(0, 300) });
			}
			return;
		}
		const presented = String(req.get('authorization') || '');
		const bearer = presented.toLowerCase().startsWith('bearer ') ? presented.slice(7).trim() : '';
		let operator = null;
		if (bearer) {
			try {
				operator = await reviewDesk.verifyOperator(bearer);
			} catch (error) {
				operator = null;
			}
		}
		if (!operator) {
			res.status(bearer ? 403 : 401).json({ error: 'Sign in with the owner account.' });
			return;
		}
		const body = req.body || {};
		const op = String(body.op || '');
		const days = jarvis.rangeDays(body.days);
		const now = Date.now();
		const env = process.env;
		const appAskSnapshot = async () => jarvis.askSnapshot(await jarvisSnapshot(days), days);
		try {
			// #2068: the app and the page send their screen with every call; these ops keep its row in Settings › Devices.
			if (['snapshot', 'ask', 'device'].includes(op) && !body.gone)
				await jarvisDevice.seen(getFirestore(), body.device, operator, now).catch(() => null);
			let out;
			if (op === 'device')
				out = body.gone
					? await jarvisDevice.forget(getFirestore(), body.device)
					: { devices: await jarvisDevice.list(getFirestore(), now, body.device) };
			else if (op === 'health')
				out = await jarvisCached(op, days, async () => {
					const settings = await jarvis.readSettings(getFirestore()).catch(() => ({}));
					return jarvis.health(getFirestore(), { days, now, thresholds: (settings || {}).thresholds });
				});
			else if (op === 'jobs')
				out = await jarvisCached(op, 0, async () => ({ ok: true, jobs: await jarvis.jobs(fetch) }));
			else if (op === 'github')
				out = await jarvisCached(op, 0, async () => jarvis.github(fetch, await githubApp.token(), { now }));
			else if (op === 'ga4') out = await jarvisCached(op, days, () => jarvis.ga4(fetch, { days }));
			else if (op === 'cloudflare')
				out = await jarvisCached(op, days, () => jarvis.cloudflare(fetch, env, { days, now }));
			else if (op === 'speed') out = await jarvisCached(op, 0, () => jarvis.speed(urlReview, env));
			else if (op === 'uptime')
				out = Object.assign({}, await jarvisCached(op, 0, () => jarvis.uptime(fetch, { now })), {
					history: await jarvis.uptimeHistory(getFirestore(), now).catch(() => []),
				});
			else if (op === 'brief') out = await jarvis.brief(fetch, env, body.snapshot || (await appAskSnapshot()));
			else if (op === 'ask')
				out = await jarvis.ask(fetch, env, body.question, body.snapshot || (await appAskSnapshot()), {
					lang: body.lang,
					spoken: body.spoken === true,
					device: body.device,
				});
			else if (op === 'speak')
				out = await jarvis.speak(fetch, body.text, body.lang, { voice: body.voice, rate: body.rate });
			else if (op === 'run-job') out = await jarvis.runJob(fetch, body.job);
			else if (op === 'settings') out = await jarvis.readSettings(getFirestore());
			else if (op === 'settings-save' && body.layout && !body.settings) {
				out = await jarvis.saveLayout(getFirestore(), body.layout, operator);
				await jarvisSnap.drop(getFirestore(), ['settings']);
			} else if (op === 'settings-save') {
				out = await jarvis.saveSettings(getFirestore(), body.settings, operator);
				const cache = getFirestore().collection('jarvis_cache');
				await Promise.all(
					[1, 7, 30, 90, 365]
						.flatMap((d) =>
							['search-', 'github-work-'].map((op) =>
								cache
									.doc(op + d)
									.delete()
									.catch(() => null)
							)
						)
						.concat(
							cache
								.doc('calendar-0')
								.delete()
								.catch(() => null),
							jarvisSnap.drop(getFirestore(), ['settings', 'external'])
						)
				);
			} else if (op === 'goals')
				out = {
					goals: await jarvis.goals(getFirestore(), await jarvis.readSettings(getFirestore()), { now, sum: jarvisSum }),
				};
			else if (op === 'daily-now') out = await jarvisDaily({ force: true });
			else if (op === 'weekly-now') out = await jarvisWeekly({ force: true });
			else if (op === 'digest-now') out = { result: await jarvisEvening({ force: true }) };
			else if (op === 'proposals') {
				if (Array.isArray(body.candidates))
					out = await jarvisRanked({
						candidates: jarvisProposals.cleanCandidates(body.candidates),
						snapshot: body.snapshot || {},
						useGemini: body.gemini !== false,
					});
				else {
					const snap = await jarvisSnapshot(days);
					out = await jarvisRanked({
						candidates: jarvisCore.proposalRules(
							{ products: snap.products, external: snap.external, thresholds: snap.thresholds, goals: snap.goals },
							snap.briefing
						),
						snapshot: jarvis.askSnapshot(snap, days),
						useGemini: body.gemini !== false,
					});
				}
			} else if (op === 'proposal-mark') {
				out = await jarvisProposals.mark(getFirestore(), body, operator, now);
				await jarvisSnap.drop(getFirestore(), ['proposals']);
			} else if (op === 'proposals-batch') {
				out = await jarvisProposals.batchDecide(
					getFirestore(),
					{ decisions: body.decisions, clientTxId: body.clientTxId, by: operator },
					now
				);
				await jarvisSnap.drop(getFirestore(), ['proposals']);
			} else if (op === 'action-run') {
				out = await jarvisClickAction(body, operator);
				if (body.action === 'rerun-ci') await jarvisGithubFresh();
			} else if (op === 'notify-act') {
				out = await jarvisNotifyAct(body, operator);
				if (out && out.live) await jarvisNotifyLive(out.live);
			} else if (op === 'actions') out = await jarvisActionsView(now);
			else if (op === 'countdown') {
				const res = await jarvisCountdownDecide(body, operator);
				await jarvisSnap.drop(getFirestore(), ['countdowns']);
				out = { message: res.message, countdown: res.countdown };
			} else if (op === 'register-device') out = await jarvisPush.register(getFirestore(), body, operator, now);
			else if (op === 'unregister-device')
				out = await jarvisPush.unregister(getFirestore(), body.endpoint || body.token);
			else if (op === 'devices')
				out = {
					devices: (await jarvisPush.list(getFirestore())).map((d) => ({
						id: d.id,
						type: d.type || 'android',
						name: d.name,
						kinds: d.kinds,
						updatedAt: d.updatedAt,
					})),
				};
			else if (op === 'test-push' && body.endpoint) {
				const db = getFirestore();
				const device = (await jarvisPush.list(db)).find(
					(d) => d.id === jarvisPush.idOf(body.endpoint) && d.subscription
				);
				if (!device) throw new Error('This browser is not registered.');
				out = await jarvisPush.send(
					getMessaging(),
					db,
					[],
					{
						kind: 'test',
						title: 'Jarvis test',
						body: 'Push notifications reach this browser.',
						tab: 'overview',
						tag: 'jarvis-test',
					},
					[device]
				);
			} else if (op === 'test-push') {
				const tokens = body.token ? [String(body.token)] : await jarvisPush.targets(getFirestore(), 'test');
				out = await jarvisPush.send(getMessaging(), getFirestore(), tokens, {
					kind: 'test',
					title: 'Jarvis test',
					body: 'Push notifications reach this phone.',
					tab: 'overview',
					tag: 'jarvis-test',
				});
			} else if (op === 'web-push-key')
				out = { publicKey: (await jarvisWebPush.keys(getFirestore(), require('web-push'))).publicKey };
			else if (op === 'review') out = await jarvisReview.enqueue(getFirestore(), body, operator, now);
			else if (op === 'snapshot') out = await jarvisSnapshotOp(days, body, now);
			// One read: what a processes push (#2548) fetches while Jarvis is on screen, in place of the whole snapshot.
			else if (op === 'processes') {
				const p = await jarvisProcesses.read(getFirestore());
				out = { processes: p.value, version: { v: p.v, at: p.at } };
			} else if (op === 'mail-codes') out = { codes: await mailCodeRows() };
			else if (op === 'calendar-connect') out = await bookingConnectUrl();
			else if (op === 'brief-mark') {
				out = await jarvisProposals.markBrief(getFirestore(), body, operator, now);
				await jarvisSnap.drop(getFirestore(), ['marks']);
			} else if (op === 'brief-marks') out = { marks: await jarvisProposals.savedBrief(getFirestore()) };
			else if (op === 'brief-items') out = await jarvis.briefItems(getFirestore(), { list: body.list, days, now });
			else if (op === 'rating-decide') out = await jarvis.decideRatings(getFirestore(), body);
			else if (op === 'csat-testimonials') out = await jarvis.listCsatTestimonials(getFirestore(), body);
			else if (op === 'csat-testimonial-decide')
				out = await jarvis.decideCsatTestimonial(getFirestore(), body, operator);
			else if (op === 'notices') {
				const db = getFirestore();
				const [snap, index, unlisted, stops] = await Promise.all([
					db.collection('url_review_owner_notices').where('status', '==', 'pending').limit(100).get(),
					liveReportIndex().catch(() => null),
					unlistedHosts(),
					db.collection('url_review_owner_stops').select().get(),
				]);
				const rows = snap.docs.map((d) => Object.assign({ domain: d.id }, d.data()));
				const ctx = { index, unlisted, stopped: new Set(stops.docs.map((d) => d.id)) };
				out = {
					notices: jarvisNotify.noticeRows(
						rows,
						(row) => customerMail.pageUrl(row.lang, { report: row.reviewId }),
						ctx
					),
					auto: process.env.OWNER_NOTICES_LIVE === '1',
					tries: jarvisActions.NOTICE_TRIES,
				};
			} else if (op === 'social-proposals') {
				const [book, doc] = await Promise.all([
					socialProposals(),
					getFirestore().collection('socialHub').doc('live').get(),
				]);
				out = {
					proposals: jarvisSocial.pending(book.proposals, jarvisSocial.state(doc.data())),
					built: book.built || '',
				};
			} else if (op === 'social-decide') {
				out = await jarvisSocialDecide(body.id, body.decision, now);
			} else if (op === 'social-decide-all') {
				out = await jarvisSocialDecideAll(body.decision || 'approved', now);
			} else if (op === 'social-runs') out = { runs: await socialRuns() };
			else if (op === 'social-post-now') out = await jarvisSocialPostNow();
			else if (op === 'share-draft') out = await shareDraft(body);
			else if (op === 'share-queue') out = await shareQueue(body);
			else if (op === 'share-list') out = { items: await shareList() };
			else if (op === 'share-drop') out = await shareDrop(body);
			else if (op === 'notice-decide') {
				const decided = await decideOwnerNotice(body.domain, body.send === true, body.email, operator);
				if (decided.error) throw new Error(decided.error);
				out = decided;
			} else if (op === 'notice-decide-all') {
				const send = body.send === true;
				const db = getFirestore();
				const [snap, index, unlisted, stops] = await Promise.all([
					db.collection('url_review_owner_notices').where('status', '==', 'pending').limit(100).get(),
					liveReportIndex().catch(() => null),
					unlistedHosts(),
					db.collection('url_review_owner_stops').select().get(),
				]);
				const rows = jarvisNotify.noticeRows(
					snap.docs.map((d) => Object.assign({ domain: d.id }, d.data())),
					(row) => customerMail.pageUrl(row.lang, { report: row.reviewId }),
					{ index, unlisted, stopped: new Set(stops.docs.map((d) => d.id)) }
				);
				const targets = send ? rows.filter((n) => n.state === 'ready') : rows;
				const results = [];
				for (const n of targets) {
					const decided = await decideOwnerNotice(n.domain, send, n.email || '', operator);
					results.push(
						Object.assign({ domain: n.domain }, decided.error ? { ok: false, error: decided.error } : { ok: true, status: decided.status })
					);
				}
				const ok = results.filter((r) => r.ok).length;
				out = {
					send,
					total: results.length,
					ok,
					failed: results.length - ok,
					results,
					message: !results.length
						? send
							? 'No ready owner notices to send.'
							: 'No owner notices are waiting.'
						: (send ? 'Sent ' : 'Dropped ') + ok + (results.length - ok ? ' (' + (results.length - ok) + ' failed)' : '') + '.',
				};
			} else if (
				op === 'marketing-campaign' ||
				op === 'marketing-block' ||
				op === 'marketing-queue' ||
				op === 'marketing-command' ||
				op === 'marketing-resend'
			) {
				const db = getFirestore();
				const ctx = { fetch, env, now, githubToken: () => githubApp.token() };
				out =
					op === 'marketing-campaign'
						? await jarvisMarketing.campaignAct(ctx, body)
						: op === 'marketing-block'
							? await jarvisMarketing.block(ctx, body)
							: op === 'marketing-command'
								? await jarvisMarketing.command(ctx, db, body)
								: op === 'marketing-resend'
									? await jarvisMarketing.resend(ctx, db, body)
									: await jarvisMarketing.queueProspects(db, body, now);
				await Promise.all(
					[1, 7, 30, 90, 365]
						.flatMap((d) => ['marketing-' + d, 'outreach-' + d, 'marketing-sync-' + d, 'geo-' + d])
						.map((id) =>
							db
								.collection('jarvis_cache')
								.doc(id)
								.delete()
								.catch(() => null)
						)
				);
			} else if (op === 'geo-target') {
				const db = getFirestore();
				out = await jarvisGeo.setTarget(db, body);
				await Promise.all(
					[1, 7, 30, 90, 365]
						.map((d) =>
							db
								.collection('jarvis_cache')
								.doc('geo-' + d)
								.delete()
								.catch(() => null)
						)
						.concat(jarvisSnap.drop(db, ['external']))
				);
			} else if (op === 'geo-costs') {
				const saved = await jarvisGeoCost.read(getFirestore());
				out = Object.assign(
					{ ok: true },
					saved,
					body.suggest === true
						? await jarvisGeoCost.suggest({ fetch, env, db: getFirestore(), now: Date.now(), items: saved.items })
						: {}
				);
			} else if (op === 'geo-costs-save') {
				const db = getFirestore();
				out = await jarvisGeoCost.save(db, body, operator, now);
				await Promise.all(
					[1, 7, 30, 90, 365]
						.map((d) =>
							db
								.collection('jarvis_cache')
								.doc('geo-' + d)
								.delete()
								.catch(() => null)
						)
						.concat(jarvisSnap.drop(db, ['external']))
				);
			} else if (op === 'geo-country-confirm') {
				const db = getFirestore();
				out = await jarvisGeo.confirmCountry(db, body, now);
				await Promise.all(
					[1, 7, 30, 90, 365]
						.map((d) =>
							db
								.collection('jarvis_cache')
								.doc('geo-' + d)
								.delete()
								.catch(() => null)
						)
						.concat(jarvisSnap.drop(db, ['external']))
				);
			} else if (op === 'outreach-target') {
				const db = getFirestore();
				out = await jarvisTargets.act({ fetch, db, now }, body, operator);
				await Promise.all([
					db
						.collection('jarvis_cache')
						.doc('targets-0')
						.delete()
						.catch(() => null),
					jarvisSnap.drop(db, ['external']),
				]);
			} else if (op === 'engagement-decide')
				out = await jarvisEngagement.decide(Object.assign(engagementDeps(), { now }), body, operator);
			else if (op === 'engagement-decide-all')
				out = await jarvisEngagement.decideAll(Object.assign(engagementDeps(), { now }), body, operator);
			else if (op === 'scout-learn-decide') {
				const Learn = require('./scout-learn');
				const learnDb = getFirestore();
				const decided = await Learn.answer(
					learnDb,
					{ id: body.id || body.key, status: body.status, note: body.note, option: body.option || body.decision },
					operator,
					now
				);
				out = Object.assign({ ok: true }, decided);
				await Promise.all([
					learnDb.collection('jarvis_cache').doc('scout-learn-0').delete().catch(() => null),
					jarvisSnap.drop(learnDb, ['external']),
				]);
			} else if (op === 'scout-learn-ingest') {
				const Learn = require('./scout-learn');
				const learnDb = getFirestore();
				const state = body.state || body;
				if (!state || !state.scout) throw new Error('Which scout state?');
				out = { ok: true, state: await Learn.upsertState(learnDb, state) };
				await Promise.all([
					learnDb.collection('jarvis_cache').doc('scout-learn-0').delete().catch(() => null),
					jarvisSnap.drop(learnDb, ['external']),
				]);
			}
			else if (op === 'outreach-send-settings')
				out = await outreachSend.save(getFirestore(), body.settings || body, operator, now);
			else if (op === 'engagement-settings')
				out = await jarvisEngagement.saveSettings(getFirestore(), body.settings || body, operator, now);
			else if (op === 'engagement-connect')
				out = await jarvisEngagement.connect(Object.assign(engagementDeps(), { now }), body, BOOKING_REDIRECT);
			else if (
				op === 'owner-tags-run' ||
				op === 'owner-tags-settings' ||
				op === 'owner-tags-decide' ||
				op === 'owner-tags-decide-all' ||
				op === 'owner-tags-account'
			) {
				if (op === 'owner-tags-run') {
					const ran = await ownerTags.run(Object.assign(ownerTagsDeps(), { now, backfill: body.backfill === true }));
					out = Object.assign({ note: ownerTags.runNote(ran) }, ran);
				} else if (op === 'owner-tags-settings')
					out = await ownerTags.saveSettings(getFirestore(), body.settings || body, operator, now);
				else if (op === 'owner-tags-decide')
					out = await ownerTags.decide(
						Object.assign(engagementDeps(), { now }),
						body.report,
						body.decision,
						body.text,
						operator
					);
				else if (op === 'owner-tags-decide-all') {
					const act =
						body.decision === 'dismiss' || body.act === 'dismiss' || body.decision === 'dismissed'
							? 'dismiss'
							: 'approve';
					out = await ownerTags.decideAllSuggested(Object.assign(engagementDeps(), { now }), act, operator);
				} else out = await ownerTags.account(Object.assign(engagementDeps(), { now }), body, operator);
				await jarvisEngagement.clearCache(getFirestore());
			} else if (op === 'owner-tags-status') out = await ownerTags.status(getFirestore(), now);
			else if (op === 'engagement-report')
				out = await jarvisEngagement.sendReport(
					Object.assign(engagementDeps(), { now }),
					['daily', 'weekly', 'monthly'].includes(body.period) ? body.period : 'daily'
				);
			else if (op === 'github-diagnose') {
				const res = await jarvisGithubFix.diagnose(jarvisGithubCtx(now), { run: body.run, repo: body.repo });
				await jarvisGithubFresh();
				out = res;
			} else if (op === 'github-agent') {
				out = await jarvisGithubAgent(jarvisGithubCtx(now), body);
				await jarvisGithubFresh();
			} else if (op === 'report-issue') {
				out = await fileUserIssueReport(
					Object.assign({}, body, { surface: body.surface || 'jarvis', category: body.category || 'jarvis' }),
					{
						email: cleanText(body.email || operator || '', 120),
						name: cleanText(body.name || 'Carlos', 120),
						uid: cleanText(body.uid || '', 128),
						provider: cleanText(body.provider || 'admin', 40),
						surface: 'jarvis',
						pageUrl: cleanText(body.pageUrl || 'https://carlosandmunoz.com/admin.html#stats', 500),
						route: cleanText(body.route || 'jarvis', 200),
						lang: cleanText(body.lang || 'en', 16),
						deviceId: cleanText(body.deviceId, 80),
						build: cleanText(body.build, 80),
						timezone: cleanText(body.timezone, 80),
						ua: cleanText(body.ua || (req.headers && req.headers['user-agent']) || '', 300),
					}
				);
			} else if (op === 'github-act') out = await jarvisGithubAct(body, operator);
			else if (op === 'log')
				out = await jarvisLog.read(getFirestore(), {
					since: body.since,
					sources: body.sources,
					level: body.level,
					q: body.q,
					limit: body.limit,
				});
			else if (op === 'github-run') {
				out = await jarvisGithubFix.runStatus(jarvisGithubCtx(now), { run: body.run, repo: body.repo });
				if (out.done) await jarvisGithubFresh();
			} else if (op === 'github-draft') out = await jarvisGithubFix.draftFlaky(jarvisGithubCtx(now), body);
			else if (op === 'worker-run')
				out = await jarvisWorker.dispatch(jarvisGithubCtx(now), Object.assign({}, body, { by: 'Carlos' }));
			else if (op === 'worker') out = await jarvisWorker.view(getFirestore(), now);
			else if (op === 'worker-decide') {
				out = await jarvisWorker.decide(jarvisGithubCtx(now), body, 'Carlos');
			} else if (op === 'worker-decide-all') {
				const decision = body.decision === 'reject' ? 'reject' : 'approve';
				const tasks = ((await jarvisWorker.view(getFirestore(), now)).tasks || []).filter(
					(t) => t && t.gate && t.gate.waiting
				);
				const results = [];
				for (const t of tasks) {
					try {
						results.push(
							Object.assign(
								{ id: t.id, ok: true },
								await jarvisWorker.decide(jarvisGithubCtx(now), { id: t.id, decision, why: body.why || '' }, operator || 'Carlos')
							)
						);
					} catch (error) {
						results.push({ id: t.id, ok: false, error: String((error && error.message) || error).slice(0, 160) });
					}
				}
				const ok = results.filter((r) => r.ok).length;
				out = {
					decision,
					total: results.length,
					ok,
					failed: results.length - ok,
					results,
					message: !results.length
						? 'No worker PRs are waiting at the gate.'
						: (decision === 'approve' ? 'Approved ' : 'Rejected ') +
							ok +
							(results.length - ok ? ' (' + (results.length - ok) + ' failed)' : '') +
							'.',
				};
			}
			else if (jarvisSources.SOURCES[op]) {
				if (op === 'github-work' && body.fresh === true)
					await getFirestore()
						.collection('jarvis_cache')
						.doc(op + '-' + (JARVIS_DAYLESS.has(op) ? 0 : days))
						.delete()
						.catch(() => null);
				out = await jarvisSource(op, days);
			} else if (op === 'send-report') {
				const kind = body.kind === 'site' ? 'site' : 'review';
				const period = ['daily', 'weekly', 'monthly', 'quarter'].includes(body.period) ? body.period : 'daily';
				const sent = await JARVIS_REPORTS[kind](period);
				out = {
					kind,
					period,
					sent: !!sent,
					note: sent ? 'Sent.' : 'Already sent for this window, or nothing to send.',
				};
			} else if (op === 'unlist') {
				const host = reviewPublish.bare(
					String(body.host || '')
						.toLowerCase()
						.trim()
				);
				if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error('That is not a host.');
				await getFirestore()
					.collection('url_review_unlisted')
					.doc(host)
					.set({ at: new Date().toISOString(), by: operator, from: 'jarvis' });
				out = { unlisted: host };
			} else if (op === 'email-briefing') {
				const mail = jarvis.briefingMail(body.snapshot || (await appAskSnapshot()), body.text);
				const sent = await sendOwnerEmail({
					subject: mail.subject,
					intro: 'Your Jarvis briefing from Admin > Statistics.',
					rows: mail.rows,
					body: mail.body,
					eyebrow: 'Jarvis',
				});
				out = { sent: sent !== false };
			} else {
				res.status(400).json({ error: 'Unknown op.' });
				return;
			}
			if (JARVIS_LOGGED[op])
				await jarvisActions
					.log(
						getFirestore(),
						{ action: op, mode: 'click', status: 'done', target: JARVIS_LOGGED[op](body), by: operator },
						Date.now()
					)
					.catch(() => null);
			if (JARVIS_LIVE_OPS.has(op)) await jarvisLivePush(op);
			// Snapshot ETag / 304 when a delta has no changed sections (#4531).
			if (op === 'snapshot' && out) {
				const tag = jarvisSections.etag(out);
				res.set('ETag', tag);
				if (jarvisSections.notModified(out, req.get('If-None-Match'))) {
					res.status(304).end();
					return;
				}
			}
			res.status(200).json(Object.assign({ ok: true, op }, out));
		} catch (error) {
			if (JARVIS_LOGGED[op])
				await jarvisActions
					.log(
						getFirestore(),
						{
							action: op,
							mode: 'click',
							status: 'failed',
							target: JARVIS_LOGGED[op](body),
							detail: String((error && error.message) || error),
							by: operator,
						},
						Date.now()
					)
					.catch(() => null);
			res.status(200).json({ ok: false, op, error: String((error && error.message) || error).slice(0, 300) });
		}
	});
