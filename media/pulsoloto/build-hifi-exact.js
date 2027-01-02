#!/usr/bin/env node
/**
 * PulsoLoto hi-fi prototype builder — REFERENCE LOCKED (no adaptations).
 * Source of truth: pulsoloto-reference-hifi.png (3 phones).
 * Designer/Reviewer/Approver gate: pulse PPM → hash crypto → balls; exact Spanish.
 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const frames = JSON.parse(fs.readFileSync(path.join(ROOT, 'pulsoloto-all-frames.json'), 'utf8')).frames;
const HASH = 'e3f5a9c2b7d4e1f6890ab3c7d9e2f4a1';
const BALLS = ['03', '17', '28', '34', '41'];
const COMP = '07';



function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Consumer-facing title: never show adaptation-era signal names in the phone UI. */
function displayTitle(frame) {
  let t = frame.frame || '';
  t = t.replace(/\bTRM\b/gi, 'Contexto diario');
  t = t.replace(/\bClima\b/gi, 'Entorno');
  t = t.replace(/\bFit\b/gi, 'Pulso wearable');
  t = t.replace(/trm_last\d+/gi, 'ppm_sample');
  t = t.replace(/receta|mezcla|multi-señal/gi, 'semilla');
  return t;
}

function displayNote(frame) {
  let n = frame.notes || frame.entry || '';
  n = n.replace(/trm[_a-z0-9]*/gi, 'ppm');
  n = n.replace(/clima|weather|fitSteps|cédula|cedula/gi, 'pulso');
  n = n.replace(/receta|mezcla|multi-señal/gi, 'semilla');
  if (!n.trim()) n = 'Pulso (PPM) → hash criptográfico → números.';
  return n;
}

function tplFor(frame) {
  const sec = frame.section || '';
  const name = (frame.frame || '').toLowerCase();
  const kind = frame.kind || 'screen';
  if (/overlay|modal|toast|sheet|banner|inline|push/.test(kind) || /alert|confirm|error|deny|upsell|limit|fail|pending|expired|locked|mismatch|stuck|coach|warning|blacklist|blackout|cutoff|offline|reject|delete|logout|session/i.test(name))
    return 'overlay';
  if (/home|inicio|splash/i.test(name) || /03 Home/.test(sec)) return 'home';
  if (/ticket térmico|pos ticket|brightness|thermal|imprimir/i.test(name) || (/06 Tickets/.test(sec) && /detail|pos|ticket card/i.test(name))) return 'ticket';
  if (/ritual|generar|combo|pulso|seed|advice|baloto|reveal|loading|share/i.test(name) || /05 Ritual/.test(sec)) return 'gen';
  if (/hub|lottery|pasado|hoy|futuro|chart|compare|search|draw|calendar|index/i.test(name) || /04 Lottery/.test(sec)) return 'hub';
  if (/pay|wompi|iap|pro|trial|sub|restore|checkout|nequi|pse/i.test(name) || /09 Payments/.test(sec)) return 'pay';
  if (/spend|budget|responsable|juego responsable|pause notif/i.test(name) || /08 Responsible/.test(sec)) return 'rg';
  if (/plan|weekly|countdown|jackpot/i.test(name) || /07 Plan/.test(sec)) return 'plan';
  if (/account|profile|prefs|language|city|export|seeds|fit disconnect/i.test(name) || /10 Account/.test(sec)) return 'profile';
  if (/terms|privacy|legal|disclaimer|maintenance|force update|geo|colombia only/i.test(name) || /11 Legal/.test(sec)) return 'doc';
  if (/admin|catalog|ingest|scraper|honesty|feature flag|sku|push campaign|support|gdpr|override|checksum/i.test(name) || /13 Admin/.test(sec)) return 'ops';
  if (/onboard|auth|otp|dob|consent|age|register|login|path|permission|notif explain|favorite/i.test(name) || /01 Onboarding|02 Auth/.test(sec)) return 'gate';
  if (/ticket|ocr|match|checker|mis n|manual|photo|push exact|aproxim/i.test(name) || /06 Tickets/.test(sec)) return 'list';
  return 'gate';
}

const ICO = {
  hb: `<svg class="hb" viewBox="0 0 40 16" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="0,8 6,8 9,3 13,13 17,5 21,11 24,8 40,8"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 19a7 7 0 0 1 14 0"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6 9 12l6 6"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/></svg>`,
  grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>`,
  ticket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a2 2 0 0 0 0 4v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5a2 2 0 0 0 0-4V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z"/><path d="M9 7v10M15 7v10"/></svg>`,
  pulse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h3l2.5-5 3 10 2.5-5H21"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/><circle cx="12" cy="12" r="3.25"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v5l3 2"/></svg>`,
  bulb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M8 14a5 5 0 1 1 8 0c-.8.9-1.5 1.6-1.5 3h-5c0-1.4-.7-2.1-1.5-3z"/></svg>`,
  print: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8V4h10v4M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>`,
  fp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11v6M9 12.5v3M15 12.5v3M7 11.5a5 5 0 0 1 10 0"/><path d="M5.5 14a7.5 7.5 0 0 1 13 0"/><path d="M12 3a3 3 0 0 1 3 3"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v5c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="M9 12h6"/></svg>`,
  more: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/></svg>`,
  leaf: `<svg class="leaf-deco" viewBox="0 0 120 120" aria-hidden="true"><path fill="currentColor" opacity=".22" d="M90 12c-28 18-48 48-42 88 22-10 40-32 48-58-8 4-18 6-28 4 18-8 34-20 42-34z"/><path fill="none" stroke="currentColor" stroke-width="2" opacity=".35" d="M88 20c-20 14-36 36-34 64"/></svg>`,
  warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 3 20h18L12 4z"/><path d="M12 10v4M12 17h.01"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
};

function ico(name, cls = '') {
  return `<span class="ico ${cls}" aria-hidden="true">${ICO[name] || ICO.spark}</span>`;
}

function wordmark() {
  return `<div class="wordmark lockup" aria-label="PulsoLoto"><span class="wm-a">PULSO</span>${ICO.hb}<span class="wm-b">LOTO</span></div>`;
}

function status() {
  return `<div class="status"><span>9:41</span><span class="dots">●●●</span><span>100%</span></div>`;
}

function nav(active = 'home') {
  const items = [
    ['home', 'Inicio', 'home'],
    ['gen', 'Generar', 'grid'],
    ['tickets', 'Mis tickets', 'ticket'],
    ['profile', 'Perfil', 'user'],
  ];
  return `<nav class="bottom-nav">${items
    .map(
      ([k, label, icon]) =>
        `<button type="button" class="nav-item ${k === active ? 'on' : ''}" disabled>${ico(icon)}<span>${label}</span><i class="ink"></i></button>`
    )
    .join('')}</nav>`;
}

function ballsHtml(inlineLabel = true) {
  const main = BALLS.map(
    (n, i) => `<i class="ball" style="animation-delay:${i * 65}ms">${n}</i>`
  ).join('');
  const bonus = `<i class="ball bonus" style="animation-delay:${BALLS.length * 65}ms">${COMP}</i>`;
  const lab = inlineLabel ? `<span class="comp-lab">Complementario</span>` : '';
  return `<div class="balls">${main}${lab}${bonus}</div>`;
}

let ekgN = 0;
function ekgBlock() {
  ekgN += 1;
  const id = `eg${ekgN}`;
  return `<div class="ekg-wrap"><svg class="ekg" viewBox="0 0 320 64" preserveAspectRatio="none"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1F7A72"/><stop offset="1" stop-color="#C4725C"/></defs><path class="ekg-path" d="M0 32 H40 L52 12 L64 52 L76 20 L88 40 L100 32 H160 L172 8 L184 56 L196 18 L208 44 L220 32 H320" fill="none" stroke="url(#${id})" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="ekg-live"></div></div>`;
}

function screenHome(frame) {
  return `
    <div class="screen-ui home enter designed">
      ${status()}
      <header class="topbar home-hdr">
        <div class="hdr-left">
          ${wordmark()}
          <span class="loc under">${ico('pin')} Colombia ▾</span>
        </div>
        <button type="button" class="icon-btn outline" disabled>${ico('user')}</button>
      </header>
      <p class="eyebrow caps">PULSO QUE TE CONECTA</p>
      <h1 class="serif hero-split">Tus pulsos,<br/>tu <span class="terra">suerte.</span></h1>
      <p class="sub">PulsoLoto es energía, intuición y oportunidad.</p>
      <span class="badge18"><b class="eighteen">18+</b> +18. Solo para adultos.</span>
      <button type="button" class="cta-botanic pressable large">
        <strong>Generar mi semilla</strong>
        <small>Crea tu combinación desde tu pulso cardíaco</small>
        <svg class="leaf-deco" viewBox="0 0 120 120" aria-hidden="true">
          <path fill="currentColor" opacity=".14" d="M102 18c-18 8-34 28-36 56 14-6 28-18 40-36-6 2-14 3-22 2 12-6 22-14 28-24z"/>
          <path fill="currentColor" opacity=".22" d="M88 8c-28 18-48 50-40 98 22-12 42-34 50-60-10 4-20 6-30 4 18-8 34-22 44-38z"/>
          <path fill="currentColor" opacity=".18" d="M70 28c-16 22-18 48-6 72 10-16 22-30 28-48-8 2-14 2-20 0 8-6 14-14 16-24z"/>
          <path fill="none" stroke="currentColor" stroke-width="1.6" opacity=".45" d="M86 16c-20 14-36 38-34 68M74 36c-10 16-12 36-4 54"/>
          <path fill="none" stroke="currentColor" stroke-width="1.2" opacity=".3" d="M96 40c-12 10-20 26-18 44"/>
          <g fill="#fff" opacity=".9">
            <path d="M78 24l1.1 2.6 2.6 1.1-2.6 1.1L78 31.4l-1.1-2.6-2.6-1.1 2.6-1.1z"/>
            <path d="M100 46l.85 2 2 .85-2 .85L100 51.7l-.85-2-2-.85 2-.85z"/>
            <path d="M68 56l.95 2.2 2.2.95-2.2.95L68 62.3l-.95-2.2-2.2-.95 2.2-.95z"/>
            <path d="M90 68l.7 1.6 1.6.7-1.6.7L90 72.6l-.7-1.6-1.6-.7 1.6-.7z"/>
          </g>
        </svg>
        <span class="cta-arrow">${ico('arrow')}</span>
      </button>
      <div class="how-head"><span>¿Cómo funciona?</span><a class="ver-todo">Ver todo</a></div>
      <div class="steps3 circle">
        <div class="step"><div class="step-ico">${ico('pulse')}</div><span>Mide tu pulso</span></div>
        <div class="step"><div class="step-ico terra-ico">${ico('spark')}</div><span>Creamos tu semilla única</span></div>
        <div class="step"><div class="step-ico terra-ico">${ico('ticket')}</div><span>Obtén tus números</span></div>
      </div>
      ${nav('home')}
    </div>`;
}

function screenGen(frame) {
  return `
    <div class="screen-ui gen enter designed no-tab">
      ${status()}
      <header class="topbar gen-hdr">
        <button type="button" class="back-plain" disabled>${ico('back')}</button>
        <h2 class="screen-title">Generar semilla</h2>
        <span class="badge18 shield">${ico('shield')} +18</span>
      </header>
      <div class="card elev pulse-card pulse-row">
        <div class="ekg-col">${ekgBlock()}</div>
        <div class="pulse-meta">
          <div class="pulse-head"><span>${ico('pulse')} TU PULSO</span></div>
          <div class="ppm">72 <small>PPM</small></div>
          <p class="hint tight">Pulso estable y único</p>
        </div>
      </div>
      <div class="card elev">
        <div class="row-inline">${ico('bulb')}<div>
          <b>¿Cómo se genera tu semilla?</b>
          <p class="sub tight">Usamos tu frecuencia cardíaca (PPM) como semilla para crear un hash criptográfico único e impredecible.</p>
        </div></div>
        <hr class="dash"/>
        <div class="hash-plain">
          ${ico('fp')}
          <div>
            <span class="hash-lab">Semilla (hash)</span>
            <code>${HASH}</code>
          </div>
        </div>
      </div>
      <div class="card terra">
        <p class="eyebrow light sparks">${ico('spark')} TUS NÚMEROS ${ico('spark')}</p>
        <p class="hint light">Ordenados de menor a mayor</p>
        <div class="balls">${BALLS.map((n,i)=>`<i class="ball terra-num" style="animation-delay:${i*65}ms">${n}</i>`).join('')}</div>
        <p class="comp-title">Complementario</p>
        <div class="balls center"><i class="ball bonus" style="animation-delay:325ms">${COMP}</i></div>
        <div class="in-card-note">ⓘ Estos números son únicos para este pulso y este instante.</div>
      </div>
      <div class="actions">
        <button type="button" class="btn primary pressable">${ico('ticket')} Guardar ticket</button>
        <button type="button" class="btn ghost pressable">${ico('refresh')} Generar otro</button>
      </div>
    </div>`;
}

function screenTicket(frame) {
  return `
    <div class="screen-ui ticket enter designed no-tab">
      ${status()}
      <header class="topbar ticket-hdr">
        <button type="button" class="back-plain" disabled>${ico('back')}</button>
        <h2 class="screen-title ink">Ticket térmico (POS)</h2>
        <button type="button" class="back-plain" disabled>${ico('more')}</button>
      </header>
      <div class="thermal anim-ticket">
        <div class="serrated top"></div>
        <div class="thermal-inner">
          <div class="receipt-brand">${wordmark()}</div>
          <p class="tag center">PULSO • SUERTE • OPORTUNIDAD</p>
          <p class="hint center tight">COLOMBIA • +18</p>
          <div class="receipt-mono">
            <div>TICKET GENERADO</div>
            <div># 984571</div>
            <div>Fecha: 24/05/2024 14:35:22</div>
            <div>Punto de venta: PulsoLoto POS 073</div>
            <div>Transacción: TXN-240524-143522</div>
          </div>
          <hr class="dash"/>
          <p class="eyebrow center">NÚMEROS GENERADOS</p>
          <p class="nums-line mono">03&nbsp;&nbsp;17&nbsp;&nbsp;28&nbsp;&nbsp;34&nbsp;&nbsp;41</p>
          <p class="hint center">Complementario: <b>07</b></p>
          <hr class="dash"/>
          <div class="crypto-block">
            <p><span>SEMILLA (HASH)</span><code>${HASH}</code></p>
            <p><span>ORIGEN</span><b>Pulso cardíaco: 72 PPM</b></p>
            <p><span>MÉTODO</span><b>Hash + Pulso (cripto)</b></p>
          </div>
          <p class="tag center strong">JUEGA CON PULSO, GANA CON SENTIDO.</p>
          <div class="foot-pulse">${ICO.hb}</div>
          <p class="legal">Gracias por jugar responsablemente. Retira solo mayores de 18 años.</p>
          <div class="barcode-block"><div class="bars"></div></div>
          <p class="legal url">PulsoLoto.com.co</p>
        </div>
        <div class="serrated bot"></div>
      </div>
      <button type="button" class="btn primary pressable full">${ico('print')} Imprimir ticket</button>
      <p class="link nuevo-link">Nuevo ticket</p>
    </div>`;
}

function screenHub(frame) {
  return `
    <div class="screen-ui hub enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <div class="search">${ico('search')}<input disabled placeholder="Buscar sorteo o número"/></div>
      <div class="seg"><button class="seg-item" disabled>PASADO</button><button class="seg-item on" disabled>HOY</button><button class="seg-item" disabled>FUTURO</button></div>
      <div class="card elev chart-card">
        <div class="chart-head"><span>${ico('chart')} Frecuencia (descriptiva)</span><span class="tag">sin predicción</span></div>
        <div class="bars-chart"><i style="--h:40%"></i><i style="--h:70%"></i><i style="--h:55%"></i><i style="--h:85%"></i><i style="--h:45%"></i><i style="--h:65%"></i></div>
      </div>
      <div class="card elev"><b>Medellín</b><span class="hint">Hoy 11pm</span></div>
      <div class="card elev"><b>Boyacá</b><span class="hint">Sábado</span></div>
      <div class="card elev"><b>Baloto</b><span class="hint">Mié / Sáb · 5+1</span></div>
      ${nav('home')}
    </div>`;
}

function screenGate(frame) {
  return `
    <div class="screen-ui gate enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <p class="eyebrow caps">PULSO · SEMILLA · HASH</p>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <p class="sub">${esc(displayNote(frame))}</p>
      <div class="card elev"><div class="row-inline">${ico('shield')}<div><b>Solo +18</b><p class="sub tight">Pulso cardíaco (PPM) → hash criptográfico → tus números. Juega con sentido.</p></div></div></div>
      <button type="button" class="cta-botanic pressable"><span>Continuar</span>${ICO.leaf}</button>
    </div>`;
}

function screenOverlay(frame) {
  return `
    <div class="screen-ui overlay enter">
      <div class="dim"></div>
      <div class="sheet anim-sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-ico warn">${ico('warn')}</div>
        <p class="stamp">${esc(frame.kind)}</p>
        <h1 class="serif">${esc(displayTitle(frame))}</h1>
        <p class="sub">${esc(displayNote(frame) || 'Alerta del flujo pulso → semilla.')}</p>
        <button type="button" class="cta-botanic pressable"><span>Entendido</span></button>
      </div>
    </div>`;
}

function screenList(frame) {
  return `
    <div class="screen-ui list enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <p class="sub">Tickets guardados desde tu pulso / hash.</p>
      <div class="card elev">
        <div class="row-inline">${ico('ticket')}<div><b># 984571</b><p class="hint">72 PPM · ${HASH.slice(0, 12)}…</p>${ballsHtml()}</div></div>
      </div>
      <div class="card elev"><b>Agregar ticket</b><p class="hint">Manual u OCR</p></div>
      ${nav('tickets')}
    </div>`;
}

function screenPay(frame) {
  return `
    <div class="screen-ui pay enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <p class="sub">Pro · más semillas desde tu pulso cada día.</p>
      <div class="card terra"><p class="eyebrow">PRO</p><p class="big">$99.900</p><p class="hint light">COP / mes</p></div>
      <button type="button" class="btn primary pressable full">Continuar</button>
      ${nav('profile')}
    </div>`;
}

function screenPlan(frame) {
  return `
    <div class="screen-ui plan enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <div class="week">${['L','M','X','J','V','S','D'].map((d) => `<div class="day">${d}<i></i></div>`).join('')}</div>
      <div class="card elev"><b>Jackpot semana</b><p class="hint">Planifica tu pulso · semilla</p></div>
      ${nav('home')}
    </div>`;
}

function screenRg(frame) {
  return `
    <div class="screen-ui rg enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <p class="sub">Juega con pulso, gana con sentido.</p>
      <div class="meter"><i style="width:42%"></i></div>
      <p class="hint">Presupuesto semanal</p>
      ${nav('profile')}
    </div>`;
}

function screenProfile(frame) {
  return `
    <div class="screen-ui profile enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <div class="card elev row-inline">${ico('user')}<div><b>Perfil</b><p class="hint">Colombia · +18</p></div></div>
      <div class="card elev"><b>Semilla / pulso</b><p class="hint">PPM conectado</p></div>
      ${nav('profile')}
    </div>`;
}

function screenDoc(frame) {
  return `
    <div class="screen-ui doc enter">
      ${status()}
      <header class="topbar">${wordmark()}<span class="badge18">+18</span></header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <div class="card elev prose"><p>PulsoLoto.com.co · Solo mayores de 18 años. Juega responsablemente.</p></div>
    </div>`;
}

function screenOps(frame) {
  return `
    <div class="screen-ui ops enter">
      ${status()}
      <header class="topbar"><span class="ops-tag">OPS</span>${wordmark()}</header>
      <h1 class="serif">${esc(displayTitle(frame))}</h1>
      <div class="card elev mono"><div class="kv"><span>pipeline</span><span class="ok">ok</span></div><div class="kv"><span>hash sample</span><code>${HASH.slice(0, 8)}</code></div></div>
    </div>`;
}

const RENDER = {
  home: screenHome,
  gen: screenGen,
  ticket: screenTicket,
  hub: screenHub,
  gate: screenGate,
  overlay: screenOverlay,
  list: screenList,
  pay: screenPay,
  plan: screenPlan,
  rg: screenRg,
  profile: screenProfile,
  doc: screenDoc,
  ops: screenOps,
};

function ctaBar(frame) {
  const links = frame.exit_links || [];
  const btns = links
    .slice(0, 3)
    .map((l) => `<button type="button" class="cta pressable" data-go="${esc(l.to)}">${esc(l.label)} →</button>`)
    .join('');
  return `<div class="cta-bar">${btns || '<button type="button" class="cta ghost" disabled>Next</button>'}<button type="button" class="cta secondary" data-go="__list">Índice</button></div>`;
}

function spec(frame, tpl) {
  return `<aside class="spec"><h2>Spec · ${esc(tpl)}</h2>
<h3>Tap →</h3><pre>${esc(JSON.stringify((frame.exit_links || []).map((l) => `${l.label} → ${l.to}`), null, 2))}</pre>
<h3>FE</h3><pre>${esc(JSON.stringify(frame.fe || {}, null, 2))}</pre>
<h3>BE</h3><pre>${esc(JSON.stringify(frame.be || {}, null, 2))}</pre>
<h3>Motion</h3><pre>enter: screenFadeIn
ekg: pulseDraw + scan
balls: ballPop stagger
ticket: ticketFeed
overlay: sheetUp + shake
nav: tabInk
cta: btnPress</pre></aside>`;
}

const CSS = `/* REFERENCE-LOCKED PulsoLoto — no adaptations */
@import url('https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,600;9..144,700;9..144,800&display=swap');
:root{
  --cream:#F8F9F7; --paper:#FFFEFB; --forest:#0A7073; --forest-deep:#085A5C;
  --terra:#C05A3E; --teal:#0A7073; --ink:#1A1A1A; --muted:#6B6B6B; --line:rgba(15,79,69,.14);
  --shadow:0 14px 32px -12px rgba(17,46,38,.14); --radius:16px;
  --serif:'Fraunces',Georgia,serif; --sans:'Figtree',system-ui,sans-serif; --mono:ui-monospace,Menlo,monospace;
}
*{box-sizing:border-box}
body{margin:0;font-family:var(--sans);background:linear-gradient(165deg,#F7F3EB,#E8EFEA);color:var(--ink)}
.top{position:sticky;top:0;z-index:30;background:rgba(247,243,235,.96);backdrop-filter:blur(12px);border-bottom:1px solid var(--line);padding:.85rem 1rem}
.top h1{margin:0;font-family:var(--serif);color:var(--forest);font-size:1.15rem}
.top p{margin:.25rem 0 0;font-size:.75rem;color:var(--muted)}
.filters{display:flex;flex-wrap:wrap;gap:.5rem;padding:.75rem 1rem}
.filters input,.filters select{padding:.5rem .7rem;border:1px solid var(--line);border-radius:10px;background:#fff;font:inherit;font-size:.85rem}
#index{padding:0 1rem 2rem}
.row{display:grid;grid-template-columns:150px 1fr 90px;gap:.5rem;padding:.65rem .75rem;background:var(--paper);border:1px solid var(--line);border-radius:12px;margin-bottom:.4rem;text-decoration:none;color:inherit;font-size:.78rem;box-shadow:0 2px 8px rgba(0,0,0,.03)}
.row .sec{color:var(--forest);font-weight:700}.row .kind{color:var(--terra);text-align:right;font-size:.62rem;text-transform:uppercase}
.phone-wrap{display:none;padding:1rem;gap:1.25rem;justify-content:center;flex-wrap:wrap;align-items:flex-start}
.phone-wrap.on{display:flex}
.phone{width:390px;max-width:100%;background:#111;border-radius:42px;padding:14px;box-shadow:0 24px 60px rgba(0,0,0,.3)}
.notch{width:130px;height:26px;background:#000;border-radius:0 0 18px 18px;margin:0 auto 8px}
.viewport{background:var(--cream);border-radius:30px;min-height:760px;max-height:78vh;overflow:auto;position:relative}
.cta-bar{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.cta{background:var(--forest);color:#fff;border:0;border-radius:12px;padding:.72rem;font-weight:700;font-family:var(--sans)}
.cta.secondary{background:transparent;color:#ccc;border:1px solid #555}
.cta.ghost{background:#222;color:#777}
.spec{flex:1;min-width:280px;max-width:440px;background:var(--paper);border:1px solid var(--line);border-radius:18px;padding:1rem;max-height:85vh;overflow:auto;box-shadow:var(--shadow)}
.spec h2{margin:0 0 .5rem;font-family:var(--serif);color:var(--forest);font-size:1rem}
.spec h3{margin:.85rem 0 .3rem;font-size:.68rem;text-transform:uppercase;letter-spacing:.05em;color:var(--terra)}
.spec pre{margin:0;background:var(--cream);padding:.55rem;border-radius:10px;font-size:.65rem;white-space:pre-wrap;word-break:break-word}
.backfab{position:fixed;right:12px;bottom:12px;z-index:40;background:var(--terra);color:#fff;border:0;border-radius:999px;padding:.75rem 1.1rem;font-weight:800;display:none;box-shadow:0 8px 24px rgba(196,114,92,.35)}
.backfab.on{display:inline-block}
.screen-ui{padding:8px 16px 92px;min-height:760px;position:relative}
.screen-ui.overlay{padding:0;min-height:760px}
.status{display:flex;justify-content:space-between;font-size:.65rem;font-weight:600;opacity:.7;margin-bottom:6px}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.65rem}
.top-right{display:flex;align-items:center;gap:8px}
.wordmark{display:inline-flex;align-items:center;gap:2px;font-weight:800;letter-spacing:.04em;color:var(--forest);font-size:.92rem}
.wordmark .hb{width:28px;height:12px;color:var(--forest)}
.badge18{background:var(--terra);color:#fff;font-size:.6rem;font-weight:800;padding:.22rem .5rem;border-radius:999px;display:inline-flex;align-items:center;gap:4px}
.badge18.outline{background:transparent;color:var(--terra);border:1.5px solid var(--terra);margin:.35rem 0 .7rem}
.badge18.shield{background:#fff;color:var(--terra);border:1px solid var(--terra)}
.badge18 .ico{width:12px;height:12px}
.serif{font-family:var(--serif);color:var(--forest);font-size:1.7rem;line-height:1.12;margin:.15rem 0 .45rem;font-weight:700}
.hero-split{font-size:2rem}.hero-split .terra{color:var(--terra)}
.screen-title{margin:0;font-size:1rem;font-weight:700;color:var(--forest);flex:1;text-align:center}
.sub,.hint,.foot-meta{font-size:.78rem;color:var(--muted);line-height:1.4}
.sub.tight,.hint.tight{margin:.2rem 0 0}
.hint.center{text-align:center}.hint.light{color:rgba(255,255,255,.85)}.hint.info{margin:.55rem 0}
.eyebrow{font-size:.62rem;font-weight:800;letter-spacing:.08em;color:var(--terra);margin:0 0 .35rem}
.eyebrow.caps{color:var(--forest);letter-spacing:.12em}
.stamp{display:inline-block;font-size:.58rem;font-weight:800;letter-spacing:.08em;color:var(--forest);background:#E8EFEA;border:1px solid var(--line);border-radius:999px;padding:.2rem .55rem;margin-bottom:.35rem}
.card{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:.9rem;margin:.45rem 0}
.card.elev{box-shadow:var(--shadow)}
.card.terra{background:linear-gradient(160deg,#C4725C,#A84628);color:#fff;border:0}
.pulse-card{overflow:hidden}
.pulse-head{display:flex;justify-content:space-between;align-items:center;font-size:.72rem;font-weight:700;color:var(--forest);margin-bottom:.35rem}
.ppm{color:var(--teal);font-family:var(--serif);font-size:1.45rem;font-weight:800}
.ppm small{font-size:.7rem;font-family:var(--sans)}
.ekg-wrap{position:relative;height:64px;margin:.35rem 0;background:#F3EFE6;border-radius:12px;overflow:hidden}
.ekg{width:100%;height:64px}
.ekg-path{stroke-dasharray:420;animation:pulseDraw 1.1s ease forwards}
.ekg-live{position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(247,243,235,.65),transparent);animation:scan 2.2s linear infinite}
@keyframes pulseDraw{from{stroke-dashoffset:420;opacity:.4}to{stroke-dashoffset:0;opacity:1}}
@keyframes scan{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
.ico{display:inline-flex;width:18px;height:18px;flex:0 0 auto}
.ico svg{width:100%;height:100%}
.icon-btn{border:0;background:#E8EFEA;border-radius:999px;width:34px;height:34px;display:flex;align-items:center;justify-content:center;color:var(--forest)}
.loc{display:inline-flex;align-items:center;gap:4px;font-size:.72rem;color:var(--muted)}
.cta-botanic{position:relative;overflow:hidden;width:100%;border:0;border-radius:var(--radius);padding:1.1rem 1.15rem;background:linear-gradient(135deg,var(--forest-deep),var(--forest));color:var(--cream);text-align:left;box-shadow:var(--shadow);display:flex;flex-direction:column;gap:.25rem}
.cta-botanic.large{min-height:118px;justify-content:center}
.cta-botanic strong{font-family:var(--serif);font-size:1.2rem}
.cta-botanic small{opacity:.9;font-size:.74rem;max-width:70%}
.leaf-deco{position:absolute;right:-6px;top:-8px;width:110px;height:110px;color:#fff;pointer-events:none}
.cta-arrow{position:absolute;right:14px;bottom:14px;width:36px;height:36px;border-radius:999px;background:#fff;color:var(--forest);display:flex;align-items:center;justify-content:center}
.cta-arrow .ico{width:18px;height:18px}
.how-head{display:flex;justify-content:space-between;align-items:center;margin:.85rem 0 .4rem;font-size:.78rem;font-weight:700;color:var(--forest)}
.how-head .muted{color:var(--muted);font-weight:500}
.steps3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:.35rem 0}
.step{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:.65rem .4rem;text-align:center;font-size:.62rem;box-shadow:0 2px 8px rgba(0,0,0,.03);color:var(--ink)}
.steps3.circle .step{border-radius:18px}
.step-ico{width:36px;height:36px;margin:0 auto .35rem;border-radius:999px;background:#E8EFEA;display:flex;align-items:center;justify-content:center;color:var(--forest)}
.balls{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;margin:.45rem 0 .7rem;justify-content:center}
.ball{width:46px;height:46px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-style:normal;font-weight:800;font-family:var(--serif);font-size:1rem;background:radial-gradient(circle at 35% 30%,#fff,#EAE3D2);border:1.5px solid var(--forest);color:var(--forest);animation:ballPop .38s cubic-bezier(.34,1.56,.64,1) both;position:relative}
.ball.bonus{background:var(--terra);color:#fff;border-color:#8e3a1f}
.ball.bonus small{position:absolute;bottom:-15px;font-size:.48rem;color:#FFE8E0;font-family:var(--sans);font-weight:700;white-space:nowrap}
.card.terra .ball{border-color:rgba(255,255,255,.55);color:var(--forest)}
.card.terra .ball.bonus{background:#fff;color:var(--terra);border-color:#fff}
.card.terra .ball.bonus small{color:rgba(255,255,255,.9)}
@keyframes ballPop{0%{transform:scale(0) translateY(-18px);opacity:0}60%{transform:scale(1.1)}100%{transform:scale(1) translateY(0);opacity:1}}
.actions{display:flex;gap:8px;margin-top:.65rem}
.btn{flex:1;border-radius:12px;padding:.7rem;font-weight:700;font-size:.78rem;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0}
.btn.primary{background:var(--forest);color:#fff}
.btn.ghost{background:transparent;border:1.5px solid var(--forest);color:var(--forest)}
.btn.full{width:100%;margin-top:.55rem}
.pressable{transition:transform .12s ease}
.pressable:active{transform:scale(.97);animation:btnPress .2s ease}
@keyframes btnPress{45%{transform:scale(.94)}}
.bottom-nav{position:absolute;left:0;right:0;bottom:0;display:flex;background:var(--cream);backdrop-filter:none;-webkit-backdrop-filter:none;border-top:1px solid var(--line);padding:.4rem .2rem calc(.4rem + env(safe-area-inset-bottom))}
.nav-item{flex:1;border:0;background:transparent;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:2px;font-size:.58rem;font-weight:600;position:relative;padding:.25rem}
.nav-item .ico{width:20px;height:20px}
.nav-item.on{color:var(--forest)}
.nav-item .ink{width:4px;height:4px;border-radius:99px;background:transparent;margin-top:2px}
.nav-item.on .ink{background:var(--teal);animation:tabInk .24s ease both}
@keyframes tabInk{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.seg{display:flex;background:var(--paper);border:1px solid var(--line);border-radius:12px;overflow:hidden;margin:.45rem 0}
.seg-item{flex:1;border:0;background:transparent;padding:.5rem;font-size:.68rem;font-weight:700;color:var(--muted)}
.seg-item.on{background:var(--forest);color:#fff}
.search{display:flex;align-items:center;gap:8px;background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:.45rem .65rem;margin:.35rem 0}
.search input{border:0;background:transparent;width:100%;font:inherit;font-size:.8rem}
.row-inline{display:flex;gap:.65rem;align-items:flex-start}
.hash-fake{display:flex;flex-direction:column;gap:8px}
.hash-fake code{font-family:var(--mono);font-size:.62rem;font-weight:700;color:var(--terra);word-break:break-all;background:#F3EFE6;border-radius:10px;padding:.45rem .6rem}
.chart-card .bars-chart{display:flex;align-items:flex-end;gap:6px;height:72px;margin-top:.4rem}
.bars-chart i{flex:1;display:block;height:var(--h);background:linear-gradient(180deg,var(--terra),var(--forest));border-radius:6px 6px 2px 2px;opacity:.85;animation:barGrow .5s ease both}
@keyframes barGrow{from{transform:scaleY(0);transform-origin:bottom}}
.tag{font-size:.58rem;color:var(--terra);font-weight:800;letter-spacing:.08em}
.tag.center{text-align:center}.tag.strong{font-size:.68rem;margin:.55rem 0}
.thermal{margin:.5rem 0;filter:drop-shadow(0 8px 16px rgba(0,0,0,.08))}
.thermal-inner{background:#FFFEF9;padding:14px;font-size:.72rem}
.serrated{height:10px;background:radial-gradient(circle,transparent 5px,#FFFEF9 6px) 0 0/12px 10px}
.serrated.top{background:radial-gradient(circle,transparent 5px,var(--cream) 6px) 0 -5px/12px 10px;background-color:#FFFEF9}
.serrated.bot{background:radial-gradient(circle,transparent 5px,var(--cream) 6px) 0 5px/12px 10px;background-color:#FFFEF9}
.receipt-brand{text-align:center;margin-bottom:.25rem}
.meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:.55rem 0;font-size:.65rem}
.meta-grid span{display:block;color:var(--muted);font-size:.58rem}
.meta-grid.mono b{font-family:var(--mono);font-size:.62rem}
.dash{border:0;border-top:1px dashed var(--line);margin:.55rem 0}
.nums-line{text-align:center;font-family:var(--serif);font-size:1.35rem;font-weight:800;color:var(--forest);letter-spacing:.06em;margin:.35rem 0}
.crypto-block{font-size:.62rem;margin:.45rem 0}
.crypto-block p{display:flex;flex-direction:column;gap:2px;margin:.35rem 0}
.crypto-block span{color:var(--muted);letter-spacing:.06em;font-weight:700;font-size:.55rem}
.crypto-block code{font-family:var(--mono);color:var(--terra);word-break:break-all}
.barcode-block{margin:.45rem 0}
.bars{height:42px;background:repeating-linear-gradient(90deg,#14211B 0 2px,transparent 2px 3px,#14211B 3px 5px,transparent 5px 7px);opacity:.92;animation:scanline 1.2s ease .3s both}
@keyframes scanline{0%{filter:brightness(1)}50%{filter:brightness(1.35)}100%{filter:brightness(1)}}
.legal{font-size:.58rem;text-align:center;color:var(--muted);margin-top:.35rem;line-height:1.35}
.legal.url{font-weight:700;color:var(--forest);letter-spacing:.02em}
.link{text-align:center;color:var(--forest);text-decoration:underline;font-size:.78rem;margin:.55rem 0}
.anim-ticket{animation:ticketFeed .55s steps(12,end)}
@keyframes ticketFeed{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0 0 0 0)}}
.enter{animation:screenFadeIn .32s cubic-bezier(.22,1,.36,1) both}
@keyframes screenFadeIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
.overlay .dim{position:absolute;inset:0;background:rgba(15,61,50,.45);animation:fade .2s ease}
@keyframes fade{from{opacity:0}}
.sheet{position:absolute;left:10px;right:10px;bottom:16px;background:var(--paper);border-radius:22px;padding:1rem 1.1rem 1.2rem;box-shadow:var(--shadow);border:1px solid var(--line)}
.anim-sheet{animation:sheetUp .3s cubic-bezier(.22,1,.36,1)}
@keyframes sheetUp{from{transform:translateY(100%)}to{transform:translateY(0)}}
.sheet-handle{width:40px;height:4px;border-radius:99px;background:var(--line);margin:0 auto .65rem}
.sheet-ico{width:42px;height:42px;border-radius:999px;background:#F6E6E1;color:var(--terra);display:flex;align-items:center;justify-content:center;margin-bottom:.4rem;animation:shake .24s ease}
@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
.week{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:.5rem 0}
.day{background:var(--paper);border:1px solid var(--line);border-radius:10px;text-align:center;padding:.4rem;font-size:.65rem}
.day i{display:block;width:6px;height:6px;border-radius:99px;background:var(--terra);margin:4px auto 0}
.meter{height:8px;background:#E8EFEA;border-radius:99px;overflow:hidden;margin:.5rem 0}
.meter i{display:block;height:100%;background:var(--terra)}
.big{font-family:var(--serif);font-size:1.5rem;color:#fff;margin:.2rem 0}
.ops-tag{background:var(--ink);color:#fff;font-size:.58rem;padding:.15rem .4rem;border-radius:6px}
.mono .kv{display:flex;justify-content:space-between;padding:.35rem 0;border-bottom:1px solid var(--line);font-family:var(--mono);font-size:.72rem}
.ok{color:var(--forest)}
.prose p{font-size:.8rem;line-height:1.45}

.wordmark .wm-a{color:var(--forest)}.wordmark .wm-b{color:var(--terra)}
.hdr-left{display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.loc.under{font-size:.7rem;margin-top:2px}
.balls{flex-wrap:nowrap;justify-content:flex-start;gap:6px;overflow:visible}
.ball{width:36px;height:36px;font-size:.85rem;box-shadow:0 2px 6px rgba(15,79,69,.08)}
.card.terra .balls{justify-content:center;flex-wrap:nowrap}
.comp-lab{font-size:.5rem;font-weight:700;color:rgba(255,255,255,.9);align-self:center;margin:0 2px 0 4px;letter-spacing:.04em;text-transform:uppercase}
.ball.bonus small{display:none}
.serif{letter-spacing:-0.028em;line-height:1.1}
.cta-botanic.large{min-height:108px;border-radius:18px;padding:1rem 1rem 1rem 1.15rem}
.cta-botanic strong{letter-spacing:-0.02em}
.step-ico{width:34px;height:34px}
.steps3.circle .step:nth-child(1) .step-ico{background:rgba(15,79,69,.1);color:var(--forest)}
.steps3.circle .step:nth-child(2) .step-ico{background:rgba(196,114,92,.15);color:var(--terra)}
.steps3.circle .step:nth-child(3) .step-ico{background:rgba(196,114,92,.15);color:var(--terra)}
.card{border-radius:16px;padding:.75rem .85rem;margin:.38rem 0;box-shadow:0 14px 32px -12px rgba(17,46,38,.12)}
.card.elev{box-shadow:0 14px 32px -12px rgba(17,46,38,.14)}
.screen-ui{padding:6px 16px 88px}
.thermal-inner{padding:12px 12px 14px;font-size:.68rem}
.crypto-block{font-size:.58rem}
.crypto-block code{font-size:.55rem}
.meta-grid{gap:6px;font-size:.6rem}
.nums-line{font-size:1.2rem;margin:.25rem 0}
.ppm{font-size:1.35rem;font-variant-numeric:tabular-nums}
.ball,.nums-line,code{font-variant-numeric:tabular-nums}
.badge18{font-size:.58rem;padding:.2rem .55rem}
.nav-item .ico{width:19px;height:19px}
.nav-item.on{color:var(--teal)}
.nav-item.on .ink{background:var(--teal)}


.icon-btn.outline{background:transparent;border:1.5px solid var(--line);box-shadow:none}
.badge18.on-cta{position:absolute;top:10px;left:12px;z-index:2;margin:0}
.cta-botanic.large{background:linear-gradient(145deg,#0A7073 0%,#085A5C 55%,#064749 100%);padding:1.15rem 1.1rem 1.15rem 1.2rem;min-height:118px}
.leaf-deco{right:8px;bottom:8px;top:auto;width:95px;height:95px}
.cta-arrow{top:auto;bottom:14px;right:14px}
.steps3 .step{box-shadow:none;border:1px solid #E5DFD3;background:#FFFDF8}
.back-plain{border:0;background:transparent;color:var(--forest);padding:4px;display:flex;align-items:center}
.gen-hdr,.ticket-hdr{background:#fff;margin:0 -16px 8px;padding:10px 16px;border-bottom:1px solid var(--line)}
.screen-title.ink{color:var(--ink)}
.pulse-row{display:flex;gap:12px;align-items:center}
.ekg-col{flex:0 0 48%}.ekg-col .ekg-wrap{height:56px;margin:0}
.pulse-meta{flex:1}
.no-tab{padding-bottom:24px}
.card.terra .ball.terra-num{color:var(--terra);border-color:rgba(255,255,255,.65)}
.card.terra .eyebrow.light{color:#fff;opacity:1}
.comp-title{text-align:center;font-size:.62rem;font-weight:800;letter-spacing:.06em;margin:.35rem 0 .15rem;color:#fff}
.balls.center{justify-content:center}
.thermal.simple{filter:none}
.thermal.simple .thermal-inner{border-radius:14px;border:1px solid var(--line)}
.receipt-mono{font-family:var(--mono);font-size:.68rem;line-height:1.45;text-align:left;margin:.45rem 0;color:var(--ink)}
.nums-line.mono{font-family:var(--mono);font-size:1.05rem;font-weight:700;letter-spacing:.14em;color:var(--ink)}


.ver-todo{color:var(--teal);font-size:.78rem;font-weight:600;text-decoration:none}
.bottom-nav{background:#fff !important}
.badge18{display:inline-flex;margin:.45rem 0 .65rem}
.cta-botanic.large{position:relative}
.hero-split{font-size:1.85rem;font-weight:700}
.how-head span:first-child{color:var(--ink);font-weight:800}


.wordmark.lockup{gap:0;letter-spacing:0.02em}
.wordmark.lockup .hb{width:26px;margin:0 1px}
.badge18 .eighteen{background:#fff;color:var(--terra);border-radius:999px;padding:0 .28rem;font-size:.55rem;margin-right:4px}
.hash-plain{display:flex;gap:10px;align-items:flex-start;margin-top:.35rem}
.hash-plain .hash-lab{display:block;font-size:.68rem;font-weight:700;color:var(--forest);margin-bottom:4px}
.hash-plain code{display:block;font-family:var(--mono);font-size:.62rem;color:var(--terra);word-break:break-all;font-weight:700}
.in-card-note{margin-top:.65rem;padding:.55rem .65rem;border-radius:12px;background:rgba(255,244,236,.95);color:#6B3F32;font-size:.68rem;line-height:1.35}
.foot-pulse{text-align:center;color:var(--terra);margin:.35rem 0}
.foot-pulse .hb{width:36px;height:14px}


.designed .cta-botanic.large{min-height:120px}
.step-ico.terra-ico{background:rgba(192,90,62,.14);color:var(--terra)}
.foot-pulse{text-align:center;color:var(--terra);margin:.3rem 0}
.foot-pulse .hb{width:40px;height:14px}
.link{text-align:center;color:var(--forest);text-decoration:underline;font-size:.8rem;margin:.5rem 0 0;font-weight:600}


.hero-split{font-size:2.05rem;line-height:1.05;letter-spacing:-0.03em}
.eyebrow.caps{color:var(--terra);letter-spacing:.1em;font-size:.6rem}
.cta-botanic.large{background:linear-gradient(145deg,#0A7073 0%,#074e50 48%,#05383a 100%);min-height:128px}
.leaf-deco{width:120px;height:120px;right:4px;bottom:4px}
.hash-plain code{color:var(--ink);font-size:.58rem;opacity:.85}
.hash-lab{color:var(--teal)}
.ball.terra-num{background:#fff;color:var(--terra);border-color:rgba(255,255,255,.9);box-shadow:none}
.card.terra .eyebrow.light{position:relative}
.nums-line.mono{letter-spacing:.18em;font-size:1.12rem}


.card.terra .ball{width:40px;height:40px;font-size:.9rem}
.card.terra .balls{gap:5px}
.ekg-path{stroke-width:1.75}
.serrated{height:12px;background-size:10px 12px}
.serrated.top{background:radial-gradient(circle,transparent 4.5px,var(--cream) 5px) 0 -6px/10px 12px;background-color:#FFFEF9}
.serrated.bot{background:radial-gradient(circle,transparent 4.5px,var(--cream) 5px) 0 6px/10px 12px;background-color:#FFFEF9}
.nuevo-link,.link.nuevo-link{text-align:center;color:var(--teal);font-weight:700;font-size:.95rem;margin:.65rem 0 0;background:none;border:0;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.cta-botanic.large{box-shadow:inset 0 1px 0 rgba(255,250,240,.28),0 6px 0 #053D40,var(--shadow)}
.hash-plain{border-left:2px solid var(--teal);padding-left:.65rem}
.wordmark.lockup .hb polyline,.wordmark .hb{stroke-width:1.5}
.hero-split{color:var(--forest)}
.hero-split .terra{color:var(--terra)}

@media (max-width:800px){.row{grid-template-columns:1fr}.row .kind{text-align:left}}
`;

const sections = [...new Set(frames.map((f) => f.section))];
const kinds = [...new Set(frames.map((f) => tplFor(f)))];

let indexHtml = '';
let stageHtml = '';
const tplCounts = {};

for (const frame of frames) {
  const tpl = tplFor(frame);
  tplCounts[tpl] = (tplCounts[tpl] || 0) + 1;
  indexHtml += `<a class="row" href="#${esc(frame.id)}" data-section="${esc(frame.section)}" data-kind="${esc(frame.kind)}" data-tpl="${esc(tpl)}"><span class="sec">${esc(frame.section)}</span><span class="name">${esc(frame.frame)}</span><span class="kind">${esc(tpl)}</span></a>`;
  const body = (RENDER[tpl] || screenGate)(frame);
  stageHtml += `<article class="phone-wrap" id="${esc(frame.id)}" hidden><div class="phone"><div class="notch"></div><div class="viewport">${body}</div>${ctaBar(frame)}</div>${spec(frame, tpl)}</article>`;
}

const html = `<!DOCTYPE html>
<html lang="es-CO">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<title>PulsoLoto REFERENCE-LOCKED · 189 screens</title>
<style>
${CSS}
</style>
</head>
<body>
<header class="top">
  <h1>PulsoLoto · SAME design as reference (no adaptations)</h1>
  <p>Pulse PPM → hash cripto → balls · ticket térmico · ${frames.length} screens · Gemini + Designer/Reviewer/Approver gate</p>
</header>
<div class="filters" id="filters">
  <input id="q" placeholder="Buscar pantalla…" style="flex:1;min-width:160px"/>
  <select id="sec"><option value="">Todas</option>${sections.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>
  <select id="kind"><option value="">Tipo UI</option>${kinds.map((k) => `<option>${esc(k)}</option>`).join('')}</select>
</div>
<main id="index">${indexHtml}</main>
<section id="stage">${stageHtml}</section>
<button type="button" class="backfab" id="back">Índice</button>
<script>
const index=document.getElementById('index'), stage=document.getElementById('stage'), back=document.getElementById('back'), filters=document.getElementById('filters');
function show(id){
  index.style.display='none'; filters.style.display='none';
  document.querySelectorAll('.phone-wrap').forEach(el=>{el.classList.toggle('on', el.id===id); el.hidden=el.id!==id;});
  const wrap=document.getElementById(id);
  if(wrap){
    wrap.querySelectorAll('.enter').forEach(n=>{n.style.animation='none'; void n.offsetWidth; n.style.animation='';});
    wrap.querySelectorAll('.ball').forEach((b,i)=>{b.style.animation='none'; void b.offsetWidth; b.style.animation=''; b.style.animationDelay=(i*65)+'ms';});
    wrap.querySelectorAll('.ekg-path').forEach(p=>{p.style.animation='none'; void p.offsetWidth; p.style.animation='';});
    wrap.querySelectorAll('.anim-ticket').forEach(t=>{t.style.animation='none'; void t.offsetWidth; t.style.animation='';});
  }
  back.classList.remove('on'); history.replaceState(null,'','#'+id); /* FAB hidden during phone view for pixel shots */
}
function showIndex(){ index.style.display='block'; filters.style.display='flex';
  document.querySelectorAll('.phone-wrap').forEach(el=>{el.classList.remove('on'); el.hidden=true;});
  back.classList.remove('on'); history.replaceState(null,'','#'); } /* fab stays off */
back.onclick=showIndex;
document.querySelectorAll('.row').forEach(a=>a.addEventListener('click',e=>{e.preventDefault(); show(a.getAttribute('href').slice(1));}));
stage.addEventListener('click',e=>{ const b=e.target.closest('[data-go]'); if(!b) return; const go=b.getAttribute('data-go'); if(go==='__list') showIndex(); else if(go) show(go); });
function applyFilter(){
  const q=document.getElementById('q').value.toLowerCase(), s=document.getElementById('sec').value, k=document.getElementById('kind').value;
  document.querySelectorAll('.row').forEach(r=>{
    const ok=(!q||r.textContent.toLowerCase().includes(q))&&(!s||r.dataset.section===s)&&(!k||r.dataset.tpl===k);
    r.style.display=ok?'':'none';
  });
}
['q','sec','kind'].forEach(id=>{document.getElementById(id).oninput=applyFilter; document.getElementById(id).onchange=applyFilter;});
if(location.hash.length>1){ const id=location.hash.slice(1); if(document.getElementById(id)) show(id); }
</script>
</body>
</html>
`;

const out = path.join(ROOT, 'pulsoloto-phone-prototype-ALL.html');
fs.writeFileSync(out, html);
console.log(JSON.stringify({ out, frames: frames.length, tplCounts, bytes: html.length }, null, 2));
