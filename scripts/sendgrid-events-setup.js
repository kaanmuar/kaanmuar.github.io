#!/usr/bin/env node
'use strict';
/* Print the SendGrid Event Webhook ops checklist for #4666 / #4668. No network. */
const PROJECT = process.env.GCLOUD_PROJECT || 'carlosm-interactive-cv';
const url =
	process.env.SENDGRID_EVENTS_URL ||
	'https://us-central1-' + PROJECT + '.cloudfunctions.net/sendgridEvents';

console.log(`SendGrid Event Webhook setup (#4666 / #4668)

1. Deploy: firebase deploy --only functions:sendgridEvents --project ${PROJECT}
2. In SendGrid → Settings → Mail Settings → Event Webhook:
   - HTTP Post URL: ${url}
   - Enable Signed Event Webhook; copy the Verification Key
   - Subscribe: bounce, dropped, deferred, delivered, open, click, spamreport, unsubscribe
3. Store the key:
   printf '%s' 'VERIFICATION_KEY' | firebase functions:secrets:set SENDGRID_WEBHOOK_PUBLIC_KEY --project ${PROJECT}
   Redeploy sendgridEvents so the secret is mounted.
4. Firestore: collection email_events (TTL on expireAt, 90 days) — created on first event.
5. Smoke: send a canary or test mail; Jarvis email source recentAlerts / blocklist tallies should move.

Dedicated IP: deferred (#4670 / #2314) until Pro + sustained volume.
Marketing list: #4669 → then node scripts/sendgrid-marketing-sync.js
Gated transactional (allowlist first):
   CONTINUOUS_WATCH_MAIL_ALLOWLIST=kaanmuar@gmail.com
   CONTINUOUS_WATCH_MAIL_SEND=on
   (FIXABLE_FOLLOWUP_MAIL / LAUNCH_CAMPAIGN_SEND / HEADS_UP_SEND stay off until copy is ready)
`);
