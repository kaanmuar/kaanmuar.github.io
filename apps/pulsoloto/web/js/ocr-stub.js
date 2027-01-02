(function (global) {
	'use strict';

	const DEMO_IMAGE =
		'data:image/svg+xml,' +
		encodeURIComponent(
			'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120"><rect fill="#f2ebe3" width="100%" height="100%"/><text x="16" y="40" font-family="sans-serif" font-size="14" fill="#0f4f45">TIQUETE DEMO</text><text x="16" y="72" font-family="monospace" font-size="18" fill="#c4725c">05 12 23 31 40 + 08</text></svg>'
		);

	function isPro() {
		if (global.PulsoPlans && global.PulsoPlans.isPro()) return true;
		const s = global.PulsoAuth && global.PulsoAuth.session();
		return !!(s && s.tier === 'pro');
	}

	function parseDemo() {
		return {
			ok: true,
			lotteryId: 'baloto',
			main: [5, 12, 23, 31, 40],
			bonus: 8,
			confidence: 'demo',
			note: 'OCR simulado — no leemos cámara en esta ola.',
		};
	}

	function renderGate(root) {
		if (!root) return;
		if (isPro()) {
			root.innerHTML = `
        <div class="card">
          <p class="eyebrow">ESCANEAR TIQUETE (DEMO)</p>
          <p class="sub">Usa una imagen de muestra; no se activa la cámara en W3.</p>
          <img id="ocr-demo-img" src="${DEMO_IMAGE}" alt="Tiquete de demostración" style="width:100%;border-radius:12px;background:var(--pl-color-cream)"/>
          <button type="button" class="btn primary full" id="btn-ocr-scan" style="margin-top:12px">Escanear demo</button>
          <div id="ocr-result" class="verify-result" role="status" aria-live="polite"></div>
        </div>`;
			return 'pro';
		}
		root.innerHTML = `
      <div class="card terra">
        <p class="eyebrow" style="color:#fff">PULSO PRO</p>
        <p style="margin:.5rem 0">Foto y OCR de tiquete físico es función <strong>Pro</strong> ($12.900 COP/mes en W4).</p>
        <p class="disclaimer" style="color:rgba(255,255,255,.85)">Sin promesas de premio ni lectura en tiempo real en este stub.</p>
        <button type="button" class="btn primary full" id="btn-ocr-upgrade">Subir a Pro</button>
      </div>
      <p class="sub" id="ocr-guest-hint">Invitado o cuenta gratis: actualiza a Pro para desbloquear.</p>`;
		return 'gated';
	}

	global.PulsoOcr = {
		isPro,
		parseDemo,
		renderGate,
		DEMO_IMAGE,
	};
})(typeof window !== 'undefined' ? window : globalThis);
