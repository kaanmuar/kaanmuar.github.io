# PulsoLoto Cloud Functions (W13)

Wompi payment webhooks activate **Pro** by Firebase Auth `uid` embedded in the transaction **reference**.

## Shared handler

`functions/wompi-webhook.js` exports **`handleWompiEvent(body)`** — pure validation + instruct (no I/O). Same module is required from:

- **Prod:** Firebase HTTPS function (below)
- **Local:** `cloud/wompi-stub-server.js` → `POST /webhook/pulsoloto`

Reference format: `pulsoloto-pro|uid:<firebaseAuthUid>` (`proReferenceForUid(uid)`).

APPROVED → `{ ok: true, instruct: { activatePro: true, uid, planId: 'pro', txnId, … } }`  
DECLINED / other → `{ ok: false, instruct: { activatePro: false, reason, uid, … } }`

## Production mapping (Firebase `onRequest`)

```js
const functions = require('firebase-functions');
const admin = require('firebase-admin');
const { handleWompiEvent } = require('./wompi-webhook');

admin.initializeApp();

exports.wompiPulsoloto = functions.https.onRequest(async (req, res) => {
	if (req.method !== 'POST') {
		res.status(405).json({ error: 'method_not_allowed' });
		return;
	}
	// TODO: verify Wompi signature / integrity checksum before trusting body
	const result = handleWompiEvent(req.body);
	if (!result.ok && result.error) {
		res.status(400).json(result);
		return;
	}
	if (result.instruct?.activatePro && result.instruct.uid) {
		await admin.firestore().doc(`users/${result.instruct.uid}`).set(
			{
				planId: 'pro',
				proSince: admin.firestore.FieldValue.serverTimestamp(),
				wompiTxnId: result.instruct.txnId,
			},
			{ merge: true }
		);
	}
	res.status(200).json(result);
});
```

Deploy this file under your Firebase `functions/` package (copy or symlink `wompi-webhook.js`). Point Wompi’s event URL to the deployed `wompiPulsoloto` endpoint.

## PWA client (stub / QA)

`web/js/payments.js` — `PulsoPay.checkoutPro` with `window.__PL_WOMPI_STUB__=1` creates a txn, calls stub webhook, then **`applyInstruct(instruct)`** (client hook). Production checkout should not trust client-side activation; rely on the HTTPS function + Auth token refresh or Firestore listener.

## Tests

```bash
npm run test:functions   # unit: handleWompiEvent APPROVED/DECLINED
npm run test:wave13      # + journeys J13.1 / J13.2 (stub webhook + browser)
```