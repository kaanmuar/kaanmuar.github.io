(function (global) {
	'use strict';

	const PLANS_KEY = 'pl.plans.v1';
	const RG_KEY = 'pl.rg.v1';

	const CATALOG = {
		gratis: {
			id: 'gratis',
			name: 'Gratis',
			priceCop: 0,
			priceLabel: '$0',
			periodLabel: '',
		},
		pro: {
			id: 'pro',
			name: 'Pro',
			priceCop: 12900,
			priceLabel: '$12.900',
			periodLabel: 'COP/mes',
		},
	};

	function defaultPlans() {
		return { planId: 'gratis', proSince: null, mockTxnId: null };
	}

	function loadPlans() {
		try {
			const raw = localStorage.getItem(PLANS_KEY);
			if (!raw) return defaultPlans();
			const p = JSON.parse(raw);
			return {
				planId: p.planId === 'pro' ? 'pro' : 'gratis',
				proSince: p.proSince || null,
				mockTxnId: p.mockTxnId || null,
			};
		} catch {
			return defaultPlans();
		}
	}

	function savePlans(data) {
		localStorage.setItem(PLANS_KEY, JSON.stringify(data));
	}

	function defaultRg() {
		return { spendLimitCop: null, pauseUntil: null };
	}

	function loadRg() {
		try {
			const raw = localStorage.getItem(RG_KEY);
			if (!raw) return defaultRg();
			const r = JSON.parse(raw);
			return {
				spendLimitCop: r.spendLimitCop != null ? Number(r.spendLimitCop) : null,
				pauseUntil: r.pauseUntil || null,
			};
		} catch {
			return defaultRg();
		}
	}

	function saveRg(data) {
		localStorage.setItem(RG_KEY, JSON.stringify(data));
	}

	const PulsoPlans = {
		CATALOG,
		get() {
			const data = loadPlans();
			const catalog = CATALOG[data.planId] || CATALOG.gratis;
			return { ...data, catalog };
		},
		set(patch) {
			const cur = loadPlans();
			const next = { ...cur, ...patch };
			if (next.planId !== 'pro') {
				next.planId = 'gratis';
				next.proSince = null;
				next.mockTxnId = null;
			}
			savePlans(next);
			return PulsoPlans.get();
		},
		isPro() {
			return loadPlans().planId === 'pro';
		},
		async activatePro() {
			await new Promise((r) => setTimeout(r, 120));
			const mockTxnId = 'MOCK-WOMPI-' + Date.now().toString(36).toUpperCase();
			savePlans({
				planId: 'pro',
				proSince: new Date().toISOString(),
				mockTxnId,
			});
			return { ok: true, mockTxnId, plan: PulsoPlans.get() };
		},
		cancelPro() {
			savePlans(defaultPlans());
			return { ok: true, plan: PulsoPlans.get() };
		},
	};

	const PulsoRG = {
		get() {
			return loadRg();
		},
		set(patch) {
			const cur = loadRg();
			const next = { ...cur, ...patch };
			if (next.spendLimitCop != null && next.spendLimitCop < 0) next.spendLimitCop = 0;
			saveRg(next);
			return PulsoRG.get();
		},
		setSpendLimit(cop) {
			const n = cop === '' || cop == null ? null : Math.max(0, Number(cop));
			return PulsoRG.set({ spendLimitCop: n === 0 && cop !== 0 ? null : n });
		},
		pause24h() {
			const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
			return PulsoRG.set({ pauseUntil: until });
		},
		clearPause() {
			return PulsoRG.set({ pauseUntil: null });
		},
		isPaused() {
			const { pauseUntil } = loadRg();
			if (!pauseUntil) return false;
			if (new Date(pauseUntil).getTime() > Date.now()) return true;
			PulsoRG.clearPause();
			return false;
		},
		pauseRemainingMs() {
			if (!PulsoRG.isPaused()) return 0;
			return new Date(loadRg().pauseUntil).getTime() - Date.now();
		},
		blocksGenerate() {
			return PulsoRG.isPaused();
		},
	};

	global.PulsoPlans = PulsoPlans;
	global.PulsoRG = PulsoRG;
})(typeof window !== 'undefined' ? window : global);
