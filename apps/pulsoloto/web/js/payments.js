(function (global) {
	'use strict';

	const DEFAULT_STUB = 'http://127.0.0.1:8825';
	const PRO_AMOUNT_CENTS = 12900 * 100;

	function stubEnabled() {
		return global.__PL_WOMPI_STUB__ === 1 || global.__PL_WOMPI_STUB__ === true;
	}

	function stubBase() {
		return String(global.__PL_WOMPI_STUB_URL__ || DEFAULT_STUB).replace(/\/$/, '');
	}

	function proReferenceForUid(uid) {
		const id = String(uid || 'anon').trim() || 'anon';
		return `pulsoloto-pro|uid:${id}`;
	}

	function applyInstruct(instruct) {
		if (!instruct || !instruct.activatePro) {
			return { ok: false, error: instruct?.reason || 'payment_not_approved' };
		}
		const txnId = instruct.txnId || 'WOMPI-UNKNOWN';
		const proSince = new Date().toISOString();
		if (global.PulsoPlans) {
			global.PulsoPlans.set({
				planId: 'pro',
				proSince,
				mockTxnId: txnId,
			});
		}
		if (global.PulsoAuth && typeof global.PulsoAuth.setProMock === 'function') {
			const sess = global.PulsoAuth.session();
			const email = instruct.email || sess.email;
			global.PulsoAuth.setProMock({ email, uid: instruct.uid || sess.uid });
		}
		return {
			ok: true,
			txnId,
			plan: global.PulsoPlans ? global.PulsoPlans.get() : null,
			via: 'wompi-stub',
		};
	}

	async function checkoutPro(options) {
		const opts = options || {};
		if (!stubEnabled()) {
			if (!global.PulsoPlans || typeof global.PulsoPlans.activatePro !== 'function') {
				return { ok: false, error: 'plans_unavailable' };
			}
			return global.PulsoPlans.activatePro();
		}

		const simulate = opts.simulate_status || (global.__PL_WOMPI_STUB_REJECT__ === 1 ? 'DECLINED' : 'APPROVED');
		const sess = global.PulsoAuth ? global.PulsoAuth.session() : { email: null, uid: null };
		const base = stubBase();
		const reference = proReferenceForUid(sess.uid || opts.uid);

		let createRes;
		try {
			createRes = await fetch(`${base}/transactions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					amount_in_cents: PRO_AMOUNT_CENTS,
					reference,
					customer_email: sess.email || opts.email || null,
					simulate_status: simulate,
				}),
			});
		} catch (e) {
			return { ok: false, error: 'stub_unreachable', detail: String(e.message || e) };
		}

		if (!createRes.ok) {
			return { ok: false, error: 'stub_create_failed', status: createRes.status };
		}

		const created = await createRes.json();
		const txnId = created?.data?.id;
		const status = created?.data?.status;
		if (!txnId) {
			return { ok: false, error: 'stub_bad_response', body: created };
		}

		const verifyRes = await fetch(`${base}/transactions/${encodeURIComponent(txnId)}`);
		if (!verifyRes.ok) {
			return { ok: false, error: 'stub_verify_failed', txnId };
		}
		const verified = await verifyRes.json();
		if (verified?.data?.status === 'DECLINED' || status === 'DECLINED') {
			return { ok: false, error: 'payment_declined', txnId, status: 'DECLINED' };
		}

		let webhookRes;
		try {
			webhookRes = await fetch(`${base}/webhook/pulsoloto`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ transaction_id: txnId, event: 'transaction.updated' }),
			});
		} catch (e) {
			return { ok: false, error: 'webhook_unreachable', txnId, detail: String(e.message || e) };
		}
		const webhook = await webhookRes.json();
		if (!webhook.ok || !webhook.instruct) {
			return {
				ok: false,
				error: webhook.instruct?.reason || 'webhook_rejected',
				txnId,
			};
		}
		return applyInstruct(webhook.instruct);
	}

	global.PulsoPay = {
		checkoutPro,
		stubEnabled,
		applyInstruct,
		proReferenceForUid,
		PRO_AMOUNT_CENTS,
	};
})(typeof window !== 'undefined' ? window : globalThis);
