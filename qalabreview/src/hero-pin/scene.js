// Interactive URL Review hero (#3429 / #3591), ported from qa-lab-demos marketing/work/scene.html.
import * as THREE from '../../vendor/three/build/three.module.js';
import { RoomEnvironment } from '../../vendor/three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from '../../vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from '../../vendor/three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../../vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../../vendor/three/examples/jsm/postprocessing/OutputPass.js';

export const LOOP_SEC = 12;
export const LAYER_KEYS = ['card', 'shield', 'orbit', 'report'];
export const LANGS = ['en', 'de', 'es', 'fr', 'it', 'pt'];

const C = {
	bg: 0x071116,
	teal: 0x4db3bb,
	deep: 0x0d6e76,
	cyan: 0x7ef6fb,
	gold: 0xe2c48a,
	green: 0x6fe3b1,
	coral: 0xf39a8b,
	violet: 0xb9a8ff,
};

/* Four feature-kind orbits — every lists[] index used once (#5157). */
const KIND_ORBITS = [
	{ idxs: [0, 1, 8, 9], r: 2.05, tilt: [0.22, 0, -0.12], speed: 1 }, // GEO/AI
	{ idxs: [4, 5, 6, 10], r: 2.5, tilt: [-0.28, 0.08, 0.1], speed: -0.85 }, // Watch
	{ idxs: [3, 14, 11, 13], r: 2.95, tilt: [0.32, -0.06, 0.16], speed: 0.7 }, // Trust
	{ idxs: [7, 12, 2, 15], r: 3.4, tilt: [-0.18, 0.12, -0.2], speed: -0.55 }, // Fix/ship
];
const KIND_RING_COLORS = [C.cyan, C.coral, C.violet, C.gold];
/* Rig-local: browsers center; cards deal UL behind; shield+orbits FR corner (#5157). */
const BROWSER_X = 0;
const BROWSER_Y = 0.18;
const BROWSER_SCALE = 0.72;
const SHIELD_X = 1.05;
const SHIELD_Y = -0.72;
const SHIELD_Z = 1.75;
const ORBIT_SCALE = 0.32;
const OUTER_ORBIT_R = 3.1;
/* Compact centered span around the browser stack (#5157). */
const CONTENT_LEFT = BROWSER_X - 2.1 * BROWSER_SCALE - 1.35;
const CONTENT_RIGHT = Math.max(SHIELD_X + OUTER_ORBIT_R * ORBIT_SCALE * 0.85, BROWSER_X + 2.1 * BROWSER_SCALE + 0.35);
const CONTENT_MID = (CONTENT_LEFT + CONTENT_RIGHT) / 2;
const VIEW_PAD = 0.04;
const COPY = {
	en: {
		lists: [
			'GEO',
			'IndexNow',
			'Carbon',
			'axe-core',
			'Cyber watch',
			'Delisting',
			'Live Reports',
			'20 frameworks',
			'WebMCP',
			'llms.txt',
			'Site watch',
			'Soft preview',
			'Fix desk',
			'Evidence PDF',
			'CSP + HSTS',
			'Book QA',
		],
		tabs: ['AX Tree', 'GEO / AI', 'Fix Pack', '20× Tests'],
		scan: 'Scanning…',
		safe: 'Safe',
		report: 'Your report',
		fixed: 'Fixed',
		mail: 'by email · 48 h',
	},
	de: {
		lists: [
			'GEO',
			'IndexNow',
			'CO₂',
			'axe-core',
			'Cyber-Wache',
			'Delisting',
			'Live-Berichte',
			'20 Frameworks',
			'WebMCP',
			'llms.txt',
			'Site-Wache',
			'Vorschau',
			'Fix-Desk',
			'Beweis-PDF',
			'CSP + HSTS',
			'QA buchen',
		],
		tabs: ['AX-Baum', 'GEO / KI', 'Fix-Paket', '20× Tests'],
		scan: 'Prüfung…',
		safe: 'Sicher',
		report: 'Ihr Bericht',
		fixed: 'Behoben',
		mail: 'per E-Mail · 48 h',
	},
	es: {
		lists: [
			'GEO',
			'IndexNow',
			'Carbono',
			'axe-core',
			'Ciberalerta',
			'Desindexación',
			'Informes en vivo',
			'20 marcos',
			'WebMCP',
			'llms.txt',
			'Vigilancia web',
			'Vista previa',
			'Mesa de arreglos',
			'PDF de evidencia',
			'CSP + HSTS',
			'Reservar QA',
		],
		tabs: ['Árbol AX', 'GEO / IA', 'Paquete fix', '20× pruebas'],
		scan: 'Revisando…',
		safe: 'Seguro',
		report: 'Tu informe',
		fixed: 'Corregido',
		mail: 'por correo · 48 h',
	},
	fr: {
		lists: [
			'GEO',
			'IndexNow',
			'Carbone',
			'axe-core',
			'Cyberveille',
			'Désindexation',
			'Rapports live',
			'20 frameworks',
			'WebMCP',
			'llms.txt',
			'Veille du site',
			'Aperçu',
			'Atelier correctifs',
			'PDF de preuves',
			'CSP + HSTS',
			'Réserver QA',
		],
		tabs: ['Arbre AX', 'GEO / IA', 'Pack correctifs', '20× tests'],
		scan: 'Analyse…',
		safe: 'Sûr',
		report: 'Votre rapport',
		fixed: 'Corrigé',
		mail: 'par e-mail · 48 h',
	},
	it: {
		lists: [
			'GEO',
			'IndexNow',
			'Carbonio',
			'axe-core',
			'Allerta cyber',
			'Deindicizzazione',
			'Report live',
			'20 framework',
			'WebMCP',
			'llms.txt',
			'Monitor sito',
			'Anteprima',
			'Centro fix',
			'PDF prove',
			'CSP + HSTS',
			'Prenota QA',
		],
		tabs: ['Albero AX', 'GEO / IA', 'Pacchetto fix', '20× test'],
		scan: 'Controllo…',
		safe: 'Sicuro',
		report: 'Il tuo report',
		fixed: 'Sistemato',
		mail: 'via email · 48 h',
	},
	pt: {
		lists: [
			'GEO',
			'IndexNow',
			'Carbono',
			'axe-core',
			'Ciberalerta',
			'Desindexação',
			'Relatórios ao vivo',
			'20 frameworks',
			'WebMCP',
			'llms.txt',
			'Monitor do site',
			'Pré-visualização',
			'Central de correções',
			'PDF de evidências',
			'CSP + HSTS',
			'Agendar QA',
		],
		tabs: ['Árvore AX', 'GEO / IA', 'Pacote fix', '20× testes'],
		scan: 'Verificando…',
		safe: 'Seguro',
		report: 'Seu relatório',
		fixed: 'Corrigido',
		mail: 'por e-mail · 48 h',
	},
};
const LIST_COLORS = [
	'#f39a8b',
	'#b9a8ff',
	'#e2c48a',
	'#7ef6fb',
	'#6fe3b1',
	'#f39a8b',
	'#e2c48a',
	'#b9a8ff',
	'#7ef6fb',
	'#6fe3b1',
	'#f39a8b',
	'#e2c48a',
	'#b9a8ff',
	'#7ef6fb',
	'#6fe3b1',
	'#e2c48a',
];

const ease = {
	outBack: (x) => {
		const c1 = 1.70158,
			c3 = c1 + 1;
		return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
	},
	inOut: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2),
	out: (x) => 1 - (1 - x) ** 3,
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const invInOut = (y) => (y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) / 2));

function rr(ctx, x, y, w, h, r) {
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, r);
}
function tex(canvas) {
	const t = new THREE.CanvasTexture(canvas);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	return t;
}

function drawBrowserChrome(x, W, H, copy, opts) {
	const safe = !!opts.safe;
	const activeTab = opts.activeTab ?? (safe ? 1 : 0);
	const g = x.createLinearGradient(0, 0, W, H);
	g.addColorStop(0, '#0c1f26');
	g.addColorStop(1, '#0a171d');
	x.fillStyle = g;
	rr(x, 0, 0, W, H, 70);
	x.fill();
	x.fillStyle = 'rgba(126,246,251,.06)';
	rr(x, 0, 0, W, 132, [70, 70, 0, 0]);
	x.fill();
	[
		['#f39a8b', 80],
		['#e2c48a', 140],
		['#6fe3b1', 200],
	].forEach(([col, cx]) => {
		x.fillStyle = col;
		x.beginPath();
		x.arc(cx, 66, 19, 0, 7);
		x.fill();
	});
	x.fillStyle = 'rgba(7,17,22,.85)';
	rr(x, 290, 30, 1150, 72, 36);
	x.fill();
	x.strokeStyle = 'rgba(126,246,251,.25)';
	x.lineWidth = 3;
	x.stroke();
	x.fillStyle = '#6fe3b1';
	rr(x, 326, 52, 22, 28, 5);
	x.fill();
	x.strokeStyle = '#6fe3b1';
	x.lineWidth = 5;
	x.beginPath();
	x.arc(337, 52, 9, Math.PI, 0);
	x.stroke();
	x.font = "500 40px 'Fira Code'";
	x.fillStyle = '#bfe9ee';
	x.textBaseline = 'middle';
	x.fillText(opts.url || 'https://your-site.com', 372, 68);
	const chipCol = safe ? '#6fe3b1' : '#e2c48a';
	x.font = '700 40px Inter';
	const label = copy[safe ? 'safe' : 'scan'];
	const tw = x.measureText(label).width;
	const cw = tw + 110,
		cx0 = W - 70 - cw;
	x.fillStyle = safe ? 'rgba(111,227,177,.16)' : 'rgba(226,196,138,.14)';
	rr(x, cx0, 32, cw, 68, 34);
	x.fill();
	x.strokeStyle = chipCol;
	x.lineWidth = 3;
	x.stroke();
	x.fillStyle = chipCol;
	x.beginPath();
	x.arc(cx0 + 42, 66, 13, 0, 7);
	x.fill();
	x.fillText(label, cx0 + 70, 68);
	const tabs = Array.isArray(copy.tabs) ? copy.tabs : [];
	let tabX = 90;
	tabs.forEach((tab, i) => {
		x.font = '600 34px Inter';
		const twTab = x.measureText(tab).width;
		const tabW = twTab + 56;
		const active = i === activeTab;
		x.fillStyle = active ? 'rgba(126,246,251,.16)' : 'rgba(7,17,22,.55)';
		rr(x, tabX, 118, tabW, 52, [16, 16, 0, 0]);
		x.fill();
		x.strokeStyle = active ? 'rgba(126,246,251,.55)' : 'rgba(126,246,251,.18)';
		x.lineWidth = 3;
		x.stroke();
		x.fillStyle = active ? '#7ef6fb' : '#9fb3b8';
		x.textBaseline = 'middle';
		x.fillText(tab, tabX + 28, 144);
		tabX += tabW + 14;
	});
}

function drawPageBody(x) {
	const hg = x.createLinearGradient(110, 220, 1000, 700);
	hg.addColorStop(0, '#1d5a62');
	hg.addColorStop(1, '#3a3570');
	x.fillStyle = hg;
	rr(x, 110, 210, 860, 560, 40);
	x.fill();
	x.fillStyle = 'rgba(126,246,251,.35)';
	x.beginPath();
	x.arc(400, 460, 120, 0, 7);
	x.fill();
	x.fillStyle = 'rgba(185,168,255,.35)';
	x.beginPath();
	x.moveTo(520, 700);
	x.lineTo(760, 380);
	x.lineTo(930, 700);
	x.fill();
	x.fillStyle = '#e8f3f4';
	rr(x, 1060, 230, 820, 64, 22);
	x.fill();
	rr(x, 1060, 320, 640, 64, 22);
	x.fill();
	x.fillStyle = 'rgba(159,179,184,.55)';
	[430, 480, 530, 580].forEach((y, i) => {
		rr(x, 1060, y, [860, 800, 840, 560][i], 22, 11);
		x.fill();
	});
	x.fillStyle = '#4db3bb';
	rr(x, 1060, 660, 300, 90, 45);
	x.fill();
	x.strokeStyle = 'rgba(232,243,244,.6)';
	x.lineWidth = 4;
	rr(x, 1390, 660, 300, 90, 45);
	x.stroke();
	[110, 770, 1430].forEach((cx) => {
		x.fillStyle = 'rgba(126,246,251,.07)';
		rr(x, cx, 850, 510, 390, 34);
		x.fill();
		x.strokeStyle = 'rgba(126,246,251,.18)';
		x.lineWidth = 3;
		x.stroke();
		x.fillStyle = 'rgba(226,196,138,.6)';
		rr(x, cx + 40, 900, 90, 90, 24);
		x.fill();
		x.fillStyle = 'rgba(232,243,244,.75)';
		rr(x, cx + 40, 1030, 340, 30, 15);
		x.fill();
		x.fillStyle = 'rgba(159,179,184,.45)';
		rr(x, cx + 40, 1090, 420, 20, 10);
		x.fill();
		rr(x, cx + 40, 1130, 380, 20, 10);
		x.fill();
		rr(x, cx + 40, 1170, 300, 20, 10);
		x.fill();
	});
}

function drawChartBody(x, W) {
	x.fillStyle = 'rgba(7,17,22,.55)';
	rr(x, 90, 200, W - 180, 1080, 36);
	x.fill();
	x.strokeStyle = 'rgba(126,246,251,.2)';
	x.lineWidth = 3;
	x.stroke();
	x.font = '700 48px Inter';
	x.fillStyle = '#7ef6fb';
	x.textBaseline = 'top';
	x.fillText('Core Web Vitals', 140, 240);
	const pts = [
		[180, 980],
		[420, 820],
		[660, 880],
		[900, 640],
		[1140, 700],
		[1380, 480],
		[1620, 520],
		[1860, 360],
	];
	x.strokeStyle = 'rgba(126,246,251,.18)';
	x.lineWidth = 2;
	for (let y = 400; y <= 1000; y += 120) {
		x.beginPath();
		x.moveTo(160, y);
		x.lineTo(W - 160, y);
		x.stroke();
	}
	x.beginPath();
	pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
	x.strokeStyle = '#7ef6fb';
	x.lineWidth = 8;
	x.stroke();
	const fill = x.createLinearGradient(0, 360, 0, 1100);
	fill.addColorStop(0, 'rgba(126,246,251,.28)');
	fill.addColorStop(1, 'rgba(126,246,251,0)');
	x.lineTo(1860, 1100);
	x.lineTo(180, 1100);
	x.closePath();
	x.fillStyle = fill;
	x.fill();
	pts.forEach(([px, py]) => {
		x.fillStyle = '#6fe3b1';
		x.beginPath();
		x.arc(px, py, 12, 0, 7);
		x.fill();
	});
	x.fillStyle = 'rgba(232,243,244,.85)';
	x.font = '600 36px Inter';
	['LCP 1.8s', 'INP 48ms', 'CLS 0.02'].forEach((lab, i) => {
		rr(x, 140 + i * 420, 1120, 360, 80, 24);
		x.fillStyle = 'rgba(111,227,177,.14)';
		x.fill();
		x.fillStyle = '#6fe3b1';
		x.fillText(lab, 170 + i * 420, 1142);
	});
}

function drawBarsBody(x, W) {
	x.fillStyle = 'rgba(7,17,22,.55)';
	rr(x, 90, 200, W - 180, 1080, 36);
	x.fill();
	x.font = '700 48px Inter';
	x.fillStyle = '#e2c48a';
	x.textBaseline = 'top';
	x.fillText('Score mix', 140, 240);
	const bars = [
		['SEO', 0.86, '#7ef6fb'],
		['GEO', 0.72, '#b9a8ff'],
		['a11y', 0.91, '#6fe3b1'],
		['Sec', 0.64, '#f39a8b'],
		['Perf', 0.78, '#e2c48a'],
	];
	bars.forEach((row, i) => {
		const [lab, v, col] = row;
		const y = 360 + i * 160;
		x.fillStyle = '#9fb3b8';
		x.font = '600 40px Inter';
		x.fillText(lab, 160, y);
		x.fillStyle = 'rgba(126,246,251,.1)';
		rr(x, 360, y + 8, 1400, 56, 18);
		x.fill();
		x.fillStyle = col;
		rr(x, 360, y + 8, 1400 * v, 56, 18);
		x.fill();
		x.fillStyle = '#e8f3f4';
		x.fillText(String(Math.round(v * 100)), 1800, y);
	});
}

function drawMetricsBody(x, W) {
	x.fillStyle = 'rgba(7,17,22,.55)';
	rr(x, 90, 200, W - 180, 1080, 36);
	x.fill();
	x.font = '700 48px Inter';
	x.fillStyle = '#b9a8ff';
	x.textBaseline = 'top';
	x.fillText('Lab Tries · soft preview', 140, 240);
	const cells = [
		['21', 'case kinds'],
		['20', 'frameworks'],
		['48h', 'email SLA'],
		['6', 'locales'],
		['AX', 'tree walk'],
		['CO₂', 'carbon'],
	];
	cells.forEach((cell, i) => {
		const col = i % 3,
			row = Math.floor(i / 3);
		const cx = 140 + col * 600,
			cy = 380 + row * 420;
		x.fillStyle = 'rgba(126,246,251,.08)';
		rr(x, cx, cy, 540, 360, 28);
		x.fill();
		x.strokeStyle = 'rgba(126,246,251,.22)';
		x.lineWidth = 3;
		x.stroke();
		x.fillStyle = '#7ef6fb';
		x.font = "700 92px 'Instrument Serif'";
		x.fillText(cell[0], cx + 40, cy + 70);
		x.fillStyle = '#9fb3b8';
		x.font = '600 36px Inter';
		x.fillText(cell[1], cx + 40, cy + 220);
	});
}

function cardCanvas(copy, opts = {}) {
	const safe = typeof opts === 'boolean' ? opts : !!opts.safe;
	const variant = typeof opts === 'boolean' ? 'page' : opts.variant || 'page';
	const activeTab = typeof opts === 'boolean' ? (safe ? 1 : 0) : (opts.activeTab ?? 0);
	const W = 2048,
		H = 1366,
		c = document.createElement('canvas');
	c.width = W;
	c.height = H;
	const x = c.getContext('2d');
	drawBrowserChrome(x, W, H, copy, { safe, activeTab, url: opts.url });
	if (variant === 'chart') drawChartBody(x, W);
	else if (variant === 'bars') drawBarsBody(x, W);
	else if (variant === 'metrics') drawMetricsBody(x, W);
	else drawPageBody(x);
	x.strokeStyle = 'rgba(126,246,251,.5)';
	x.lineWidth = 5;
	rr(x, 3, 3, W - 6, H - 6, 68);
	x.stroke();
	return c;
}

function infoCardCanvas(title, lines, accent) {
	const W = 900,
		H = 560,
		c = document.createElement('canvas');
	c.width = W;
	c.height = H;
	const x = c.getContext('2d');
	x.fillStyle = 'rgba(9,26,32,.88)';
	rr(x, 4, 4, W - 8, H - 8, 36);
	x.fill();
	x.strokeStyle = accent || 'rgba(126,246,251,.45)';
	x.lineWidth = 4;
	x.stroke();
	x.fillStyle = accent || '#7ef6fb';
	x.beginPath();
	x.arc(56, 56, 16, 0, 7);
	x.fill();
	x.font = '700 44px Inter';
	x.fillStyle = '#e8f3f4';
	x.textBaseline = 'middle';
	x.fillText(title, 90, 58);
	(lines || []).forEach((line, i) => {
		x.fillStyle = 'rgba(126,246,251,.1)';
		rr(x, 40, 130 + i * 100, W - 80, 72, 18);
		x.fill();
		x.fillStyle = '#bfe9ee';
		x.font = '600 34px Inter';
		x.fillText(line, 64, 168 + i * 100);
	});
	return c;
}

function pillCanvas(text, dot) {
	const c = document.createElement('canvas'),
		x = c.getContext('2d');
	x.font = '600 62px Inter';
	const w = Math.ceil(x.measureText(text).width) + 150,
		h = 120;
	c.width = w;
	c.height = h;
	x.font = '600 62px Inter';
	x.fillStyle = 'rgba(12,34,42,.92)';
	rr(x, 3, 3, w - 6, h - 6, 57);
	x.fill();
	x.strokeStyle = 'rgba(126,246,251,.85)';
	x.lineWidth = 5;
	x.stroke();
	x.fillStyle = dot;
	x.beginPath();
	x.arc(62, h / 2, 17, 0, 7);
	x.fill();
	x.fillStyle = '#eef8fa';
	x.textBaseline = 'middle';
	x.fillText(text, 100, h / 2 + 3);
	return c;
}

function reportCanvas(copy) {
	const W = 760,
		H = 940,
		c = document.createElement('canvas');
	c.width = W;
	c.height = H;
	const x = c.getContext('2d');
	const g = x.createLinearGradient(0, 0, 0, H);
	g.addColorStop(0, 'rgba(16,44,52,.92)');
	g.addColorStop(1, 'rgba(9,24,30,.92)');
	x.fillStyle = g;
	rr(x, 4, 4, W - 8, H - 8, 56);
	x.fill();
	x.strokeStyle = 'rgba(126,246,251,.7)';
	x.lineWidth = 5;
	x.stroke();
	x.fillStyle = '#e2c48a';
	x.font = '700 30px Inter';
	x.fillText('QA-LAB URL REVIEW', 64, 104);
	x.fillStyle = '#f4fafb';
	x.font = "400 92px 'Instrument Serif'";
	x.fillText(copy.report, 60, 210);
	for (let i = 0; i < 4; i++) {
		const y = 300 + i * 120;
		x.fillStyle = 'rgba(111,227,177,.18)';
		x.beginPath();
		x.arc(100, y, 34, 0, 7);
		x.fill();
		x.strokeStyle = '#6fe3b1';
		x.lineWidth = 9;
		x.lineCap = 'round';
		x.lineJoin = 'round';
		x.beginPath();
		x.moveTo(84, y + 2);
		x.lineTo(96, y + 15);
		x.lineTo(118, y - 12);
		x.stroke();
		x.fillStyle = 'rgba(232,243,244,.8)';
		rr(x, 160, y - 26, [360, 300, 400, 260][i], 22, 11);
		x.fill();
		x.fillStyle = 'rgba(111,227,177,.9)';
		x.font = '600 26px Inter';
		x.fillText(copy.fixed, 160, y + 30);
	}
	x.fillStyle = 'rgba(126,246,251,.12)';
	rr(x, 60, 790, W - 120, 92, 46);
	x.fill();
	x.strokeStyle = 'rgba(126,246,251,.5)';
	x.lineWidth = 3;
	x.stroke();
	x.strokeStyle = '#7ef6fb';
	x.lineWidth = 6;
	rr(x, 100, 812, 70, 48, 8);
	x.stroke();
	x.beginPath();
	x.moveTo(102, 816);
	x.lineTo(135, 842);
	x.lineTo(168, 816);
	x.stroke();
	x.fillStyle = '#cfeff2';
	x.font = '600 38px Inter';
	x.textBaseline = 'middle';
	x.fillText(copy.mail, 200, 838);
	return c;
}

function glowTexture(inner, outer) {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const x = c.getContext('2d');
	const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
	g.addColorStop(0, inner);
	g.addColorStop(1, outer);
	x.fillStyle = g;
	x.fillRect(0, 0, 256, 256);
	return tex(c);
}

function shieldShape(s = 1) {
	const p = new THREE.Shape();
	p.moveTo(0, 1.15 * s);
	p.quadraticCurveTo(0.5 * s, 0.98 * s, 0.98 * s, 1.04 * s);
	p.lineTo(0.98 * s, 0.25 * s);
	p.bezierCurveTo(0.98 * s, -0.5 * s, 0.5 * s, -0.95 * s, 0, -1.25 * s);
	p.bezierCurveTo(-0.5 * s, -0.95 * s, -0.98 * s, -0.5 * s, -0.98 * s, 0.25 * s);
	p.lineTo(-0.98 * s, 1.04 * s);
	p.quadraticCurveTo(-0.5 * s, 0.98 * s, 0, 1.15 * s);
	return p;
}

function mulberry(a) {
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export async function createHeroScene(mount, opts = {}) {
	const lang = COPY[opts.lang] ? opts.lang : 'en';
	const copy = COPY[lang];
	const fonts = document.fonts;
	if (fonts?.load) {
		await Promise.race([
			Promise.all([
				fonts.load('600 62px Inter'),
				fonts.load("500 40px 'Fira Code'"),
				fonts.load("400 92px 'Instrument Serif'"),
				fonts.load('700 40px Inter'),
			]),
			new Promise((r) => setTimeout(r, 4000)),
		]);
	}

	const w = opts.w || mount.clientWidth || 800;
	const h = opts.h || mount.clientHeight || 500;
	const dist = opts.dist ?? 11.3;
	const fov = opts.fov ?? 34;
	const bloomStrength = opts.bloomStrength ?? 0.55;
	const pixelRatio = Math.min(opts.pixelRatio ?? window.devicePixelRatio ?? 1, 2);

	const S = {};
	const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
	renderer.setPixelRatio(pixelRatio);
	renderer.setSize(w, h);
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	mount.replaceChildren(renderer.domElement);
	renderer.domElement.setAttribute('aria-hidden', 'true');

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(C.bg);
	scene.fog = new THREE.FogExp2(C.bg, 0.045);
	const pm = new THREE.PMREMGenerator(renderer);
	scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
	scene.environmentIntensity = 0.55;

	const camera = new THREE.PerspectiveCamera(fov, w / h, 0.1, 200);
	S.dist = dist;

	scene.add(new THREE.AmbientLight(0x406a70, 0.6));
	const key = new THREE.DirectionalLight(0xffffff, 1.6);
	key.position.set(4, 6, 8);
	scene.add(key);
	const rimC = new THREE.PointLight(C.cyan, 40, 30);
	rimC.position.set(-5, 2, 3);
	scene.add(rimC);
	const rimG = new THREE.PointLight(C.gold, 26, 30);
	rimG.position.set(6, -1, 2);
	scene.add(rimG);
	S.flash = new THREE.PointLight(C.green, 0, 12);
	S.flash.position.set(1.6, -0.7, 2.2);
	scene.add(S.flash);

	/* One fitted stage rig: span left→right of the hero canvas with padding (#5157). */
	S.rig = new THREE.Group();
	S.viewCx = 0.15;
	S.rig.position.set(S.viewCx - CONTENT_MID, 0.05, 0.2);
	S.rigScale = 1;
	S.rig.scale.setScalar(S.rigScale);
	scene.add(S.rig);

	const pts = [];
	for (let i = -40; i <= 40; i++) for (let j = -40; j <= 14; j++) pts.push(i * 0.42, -2.6, j * 0.42);
	const fg = new THREE.BufferGeometry();
	fg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
	scene.add(
		new THREE.Points(
			fg,
			new THREE.PointsMaterial({ color: 0x2f8e96, size: 0.05, sizeAttenuation: true, transparent: true, opacity: 0.85 })
		)
	);
	const pool = new THREE.Mesh(
		new THREE.PlaneGeometry(9, 9),
		new THREE.MeshBasicMaterial({
			map: glowTexture('rgba(77,179,187,.22)', 'rgba(77,179,187,0)'),
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
		})
	);
	pool.rotation.x = -Math.PI / 2;
	pool.position.set(0, -2.58, 0.5);
	scene.add(pool);

	const dust = [];
	const rnd = mulberry(7);
	for (let i = 0; i < 520; i++) dust.push((rnd() - 0.5) * 26, (rnd() - 0.3) * 12, (rnd() - 0.6) * 18);
	const dg = new THREE.BufferGeometry();
	dg.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
	S.dust = new THREE.Points(
		dg,
		new THREE.PointsMaterial({ color: 0x9fe9ee, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false })
	);
	scene.add(S.dust);

	/* Stacked browser tabs/cards — cycle front with charts / bars / page (#5157). */
	const browserFaces = [
		{ variant: 'page', safe: false, activeTab: 0 },
		{ variant: 'chart', safe: false, activeTab: 1 },
		{ variant: 'bars', safe: true, activeTab: 2 },
		{ variant: 'metrics', safe: true, activeTab: 3 },
	].map((o) => tex(cardCanvas(copy, o)));
	S.cardTex = [browserFaces[0], browserFaces[2]];
	S.browsers = [];
	S.card = new THREE.Group();
	/* Scale meshes only — parent scale was compressing BROWSER_X toward center (#5157). */
	S.card.scale.setScalar(1);
	S.rig.add(S.card);
	browserFaces.forEach((faceMap, i) => {
		const g = new THREE.Group();
		g.add(
			new THREE.Mesh(
				new RoundedBoxGeometry(4.2, 2.8, 0.12, 6, 0.1),
				new THREE.MeshPhysicalMaterial({
					color: 0x0b1c22,
					roughness: 0.3,
					metalness: 0.2,
					clearcoat: 1,
					clearcoatRoughness: 0.2,
				})
			)
		);
		const face = new THREE.Mesh(
			new THREE.PlaneGeometry(4.1, 2.72),
			new THREE.MeshBasicMaterial({ map: faceMap, toneMapped: false, transparent: true })
		);
		face.position.z = 0.065;
		g.add(face);
		g.scale.setScalar(BROWSER_SCALE);
		S.card.add(g);
		S.browsers.push({ g, face, i });
	});
	S.face = S.browsers[0].face;
	S.beam = new THREE.Group();
	S.browsers[0].g.add(S.beam);
	const bl = new THREE.Mesh(
		new THREE.PlaneGeometry(4.7, 0.035),
		new THREE.MeshBasicMaterial({
			color: 0xbffcff,
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false,
		})
	);
	const trailC = document.createElement('canvas');
	trailC.width = 4;
	trailC.height = 256;
	const tx = trailC.getContext('2d');
	const tg = tx.createLinearGradient(0, 0, 0, 256);
	tg.addColorStop(0, 'rgba(126,246,251,0)');
	tg.addColorStop(1, 'rgba(126,246,251,.55)');
	tx.fillStyle = tg;
	tx.fillRect(0, 0, 4, 256);
	const trail = new THREE.Mesh(
		new THREE.PlaneGeometry(4.5, 0.9),
		new THREE.MeshBasicMaterial({
			map: tex(trailC),
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			toneMapped: false,
		})
	);
	S.trail = trail;
	S.beamLine = bl;
	bl.position.z = 0.09;
	trail.position.z = 0.08;
	S.beam.add(trail, bl);
	S.marks = [
		[-1.75, 0.62],
		[1.55, 0.72],
		[1.45, -0.95],
	].map(([mx, my], i) => {
		const m = new THREE.Mesh(
			new THREE.CircleGeometry(0.11, 40),
			new THREE.MeshBasicMaterial({ color: C.coral, toneMapped: false, transparent: true })
		);
		const ring = new THREE.Mesh(
			new THREE.RingGeometry(0.15, 0.19, 48),
			new THREE.MeshBasicMaterial({ color: C.coral, toneMapped: false, transparent: true, depthWrite: false })
		);
		const g = new THREE.Group();
		g.add(m, ring);
		g.position.set(mx, my, 0.1);
		S.browsers[0].g.add(g);
		return { g, m, ring, y: my, i };
	});

	const sg = new THREE.ExtrudeGeometry(shieldShape(), {
		depth: 0.28,
		bevelEnabled: true,
		bevelThickness: 0.2,
		bevelSize: 0.12,
		bevelSegments: 12,
		curveSegments: 72,
	});
	sg.center();
	S.shield = new THREE.Group();
	/* Rig-local: keep full shield + orbits inside the canvas (#5157). */
	S.shield.position.set(SHIELD_X, SHIELD_Y, SHIELD_Z);
	S.shield.scale.setScalar(0.72);
	S.rig.add(S.shield);
	S.shield.add(
		new THREE.Mesh(
			sg,
			new THREE.MeshPhysicalMaterial({
				color: 0xe8ffff,
				metalness: 0.05,
				roughness: 0.04,
				transmission: 0.92,
				thickness: 0.85,
				ior: 1.52,
				iridescence: 0.85,
				iridescenceIOR: 1.4,
				clearcoat: 1,
				clearcoatRoughness: 0.02,
				attenuationColor: new THREE.Color(0x4db3bb),
				attenuationDistance: 2.4,
				specularIntensity: 1.2,
				envMapIntensity: 2.0,
				sheen: 0.55,
				sheenColor: new THREE.Color(0x7ef6fb),
				dispersion: 0.55,
			})
		)
	);
	/* Inner plate for bolder mass. */
	const innerPlate = new THREE.ExtrudeGeometry(shieldShape(0.72), {
		depth: 0.1,
		bevelEnabled: true,
		bevelThickness: 0.06,
		bevelSize: 0.04,
		bevelSegments: 6,
		curveSegments: 48,
	});
	innerPlate.center();
	S.shield.add(
		new THREE.Mesh(
			innerPlate,
			new THREE.MeshPhysicalMaterial({
				color: 0x0d6e76,
				metalness: 0.35,
				roughness: 0.2,
				transparent: true,
				opacity: 0.35,
				transmission: 0.4,
				thickness: 0.3,
			})
		)
	);
	const outline = shieldShape(0.9)
		.getSpacedPoints(240)
		.map((p) => new THREE.Vector3(p.x, p.y, 0));
	const rimCurve = new THREE.CatmullRomCurve3(outline, true);
	S.rimMat = new THREE.MeshStandardMaterial({
		color: C.cyan,
		emissive: C.cyan,
		emissiveIntensity: 2.2,
		toneMapped: false,
	});
	S.shield.add(new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 480, 0.032, 12, true), S.rimMat));
	const outerRim = shieldShape(1.02)
		.getSpacedPoints(180)
		.map((p) => new THREE.Vector3(p.x, p.y, -0.02));
	S.shield.add(
		new THREE.Mesh(
			new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outerRim, true), 360, 0.014, 8, true),
			new THREE.MeshBasicMaterial({
				color: C.green,
				transparent: true,
				opacity: 0.55,
				blending: THREE.AdditiveBlending,
				toneMapped: false,
			})
		)
	);
	const halo = new THREE.Mesh(
		new THREE.PlaneGeometry(6.4, 6.4),
		new THREE.MeshBasicMaterial({
			map: glowTexture('rgba(126,246,251,.22)', 'rgba(126,246,251,0)'),
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
		})
	);
	halo.position.z = -0.45;
	S.shield.add(halo);
	S.halo = halo;

	const path = new THREE.CurvePath();
	const a = new THREE.Vector3(-0.46, 0.02, 0),
		b = new THREE.Vector3(-0.14, -0.32, 0),
		d = new THREE.Vector3(0.5, 0.42, 0);
	path.add(new THREE.LineCurve3(a, b));
	path.add(new THREE.LineCurve3(b, d));
	S.checkMat = new THREE.MeshStandardMaterial({
		color: C.green,
		emissive: C.green,
		emissiveIntensity: 0.9,
		roughness: 0.25,
		toneMapped: false,
	});
	S.check = new THREE.Group();
	S.shield.add(S.check);
	S.check.add(new THREE.Mesh(new THREE.TubeGeometry(path, 120, 0.1, 20, false), S.checkMat));
	[a, b, d].forEach((p) => {
		const s = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), S.checkMat);
		s.position.copy(p);
		S.check.add(s);
	});
	S.shock = new THREE.Mesh(
		new THREE.RingGeometry(0.9, 1.0, 96),
		new THREE.MeshBasicMaterial({
			color: C.green,
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			toneMapped: false,
			side: THREE.DoubleSide,
		})
	);
	S.shock.position.z = 0.3;
	S.shield.add(S.shock);

	/* One orbit ring per feature kind; Sprite pills stay upright and visible full orbit (#5157). */
	S.orbit = new THREE.Group();
	S.orbit.position.set(SHIELD_X, SHIELD_Y, SHIELD_Z);
	S.orbit.scale.setScalar(ORBIT_SCALE);
	S.orbitScale = ORBIT_SCALE;
	S.rig.add(S.orbit);
	S.pills = [];
	S.kindOrbits = KIND_ORBITS.map((kind, ki) => {
		const ringG = new THREE.Group();
		ringG.rotation.set(kind.tilt[0], kind.tilt[1], kind.tilt[2]);
		S.orbit.add(ringG);
		const ringPts = [];
		for (let i = 0; i <= 192; i++) {
			const a = (i / 192) * Math.PI * 2;
			ringPts.push(new THREE.Vector3(Math.cos(a) * kind.r, 0, Math.sin(a) * kind.r));
		}
		ringG.add(
			new THREE.Line(
				new THREE.BufferGeometry().setFromPoints(ringPts),
				new THREE.LineBasicMaterial({
					color: KIND_RING_COLORS[ki % KIND_RING_COLORS.length],
					transparent: true,
					opacity: 0.78,
				})
			)
		);
		const pills = kind.idxs.map((li, i) => {
			const text = copy.lists[li] || String(li);
			const cv = pillCanvas(text, LIST_COLORS[li % LIST_COLORS.length]);
			const hgt = 0.48; /* readable, small enough for full orbit */
			/* Sprite: upright, smaller, visible all the way around the ring (#5157). */
			const m = new THREE.Sprite(
				new THREE.SpriteMaterial({
					map: tex(cv),
					transparent: true,
					depthTest: true,
					depthWrite: false,
					toneMapped: false,
					sizeAttenuation: true,
				})
			);
			m.scale.set((hgt * cv.width) / cv.height, hgt, 1);
			m.renderOrder = 12;
			S.orbit.add(m);
			const pill = {
				m,
				phase: (i / Math.max(1, kind.idxs.length)) * Math.PI * 2 + ki * 0.35,
				r: kind.r,
				speed: kind.speed,
				tilt: kind.tilt,
				kind: ki,
				label: text,
				listIndex: li,
			};
			S.pills.push(pill);
			return pill;
		});
		return { ringG, pills, kind };
	});
	const gemCols = [C.coral, C.violet, C.gold, C.cyan, C.green, C.violet, C.coral, C.gold];
	S.gems = gemCols.map((col, i) => {
		const m = new THREE.Mesh(
			new THREE.OctahedronGeometry(0.1 + (i % 3) * 0.035),
			new THREE.MeshPhysicalMaterial({
				color: col,
				emissive: col,
				emissiveIntensity: 0.45,
				roughness: 0.1,
				metalness: 0.1,
				clearcoat: 1,
				transmission: 0.4,
				thickness: 0.3,
			})
		);
		S.orbit.add(m);
		return { m, phase: (i / gemCols.length) * Math.PI * 2 + 0.4, r: 3.7 + (i % 2) * 0.25, yy: ((i % 3) - 1) * 0.28 };
	});

	/* Info cards: dealt from behind UL of the browser stack (playing-card fan) (#5157). */
	const infoSpecs = [
		{
			title: copy.tabs?.[0] || 'AX Tree',
			lines: [copy.lists[3] || 'axe-core', copy.lists[14] || 'CSP + HSTS', 'Focus order'],
			accent: '#6fe3b1',
			pos: [-1.55, 1.42, -0.85],
			rot: [0.08, 0.28, -0.12],
			phase: 0,
			deal: 0,
		},
		{
			title: copy.tabs?.[1] || 'GEO / AI',
			lines: [copy.lists[0] || 'GEO', copy.lists[1] || 'IndexNow', copy.lists[9] || 'llms.txt'],
			accent: '#b9a8ff',
			pos: [-1.95, 1.18, -1.05],
			rot: [0.1, 0.34, -0.18],
			phase: 1.2,
			deal: 1,
		},
		{
			title: copy.tabs?.[2] || 'Fix Pack',
			lines: [copy.lists[12] || 'Fix desk', copy.lists[2] || 'Carbon', copy.fixed || 'Fixed'],
			accent: '#e2c48a',
			pos: [-2.25, 0.88, -1.25],
			rot: [0.12, 0.4, -0.22],
			phase: 2.1,
			deal: 2,
		},
		{
			title: copy.tabs?.[3] || '20× Tests',
			lines: [copy.lists[7] || '20 frameworks', copy.lists[11] || 'Soft preview', copy.lists[15] || 'Book QA'],
			accent: '#7ef6fb',
			pos: [-1.25, 1.58, -0.65],
			rot: [0.06, 0.22, -0.08],
			phase: 3.0,
			deal: 3,
		},
	];
	S.infoCards = infoSpecs.map((spec) => {
		const m = new THREE.Mesh(
			new THREE.PlaneGeometry(0.9, (0.9 * 560) / 900),
			new THREE.MeshBasicMaterial({
				map: tex(infoCardCanvas(spec.title, spec.lines, spec.accent)),
				transparent: true,
				depthTest: true,
				depthWrite: false,
				toneMapped: false,
			})
		);
		m.position.set(...spec.pos);
		m.rotation.set(...spec.rot);
		m.renderOrder = 2;
		S.rig.add(m);
		return { m, base: spec.pos.slice(), phase: spec.phase, deal: spec.deal, rot: spec.rot.slice() };
	});

	const rc = reportCanvas(copy);
	S.report = new THREE.Mesh(
		new THREE.PlaneGeometry(1.05, (1.05 * rc.height) / rc.width),
		new THREE.MeshBasicMaterial({ map: tex(rc), transparent: true, depthWrite: false, toneMapped: false })
	);
	S.report.position.set(0.85, -0.55, 1.25);
	S.report.rotation.y = -0.22;
	S.rig.add(S.report);

	/* Side cards join the UL deal fan behind the browsers (#5157). */
	S.sideCards = [
		{
			title: copy.lists[4] || 'Cyber watch',
			lines: [copy.lists[10] || 'Site watch', copy.lists[5] || 'Delisting'],
			accent: '#f39a8b',
			pos: [-2.05, 1.48, -0.95],
			rotY: 0.32,
			deal: 4,
		},
		{
			title: copy.lists[6] || 'Live Reports',
			lines: [copy.mail || 'by email · 48 h', copy.report || 'Your report'],
			accent: '#7ef6fb',
			pos: [-2.35, 1.12, -1.15],
			rotY: 0.38,
			deal: 5,
		},
	].map((spec) => {
		const m = new THREE.Mesh(
			new THREE.PlaneGeometry(0.92, (0.92 * 560) / 900),
			new THREE.MeshBasicMaterial({
				map: tex(infoCardCanvas(spec.title, spec.lines, spec.accent)),
				transparent: true,
				depthTest: true,
				depthWrite: false,
				toneMapped: false,
				opacity: 0.95,
			})
		);
		m.position.set(...spec.pos);
		m.rotation.y = spec.rotY;
		m.rotation.z = -0.14;
		m.renderOrder = 2;
		S.rig.add(m);
		return { m, base: spec.pos.slice(), rotY: spec.rotY, deal: spec.deal };
	});

	(opts.hide || []).forEach((k) => {
		if (S[k]) {
			S[k].visible = false;
			S[`_hide_${k}`] = true;
		}
	});

	const composer = new EffectComposer(renderer);
	composer.addPass(new RenderPass(scene, camera));
	const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), bloomStrength, 0.45, 0.88);
	composer.addPass(bloom);
	composer.addPass(new OutputPass());

	function frame(t) {
		t = ((t % LOOP_SEC) + LOOP_SEC) % LOOP_SEC;
		const wAng = (2 * Math.PI) / LOOP_SEC;
		const viewCx = S.viewCx ?? 1.55;
		camera.position.set(viewCx + Math.sin(wAng * t) * 0.05, 0.4 + Math.sin(wAng * t * 2) * 0.04, S.dist);
		camera.lookAt(viewCx, 0.06, 0.4);

		/* Browser stack: rotate which tab/card is front every ~3s. */
		const nB = S.browsers.length;
		const cycle = Math.floor(t / 3) % nB;
		const cycleT = (t % 3) / 3;
		S.browsers.forEach((b, i) => {
			const depth = (i - cycle + nB) % nB;
			const slide = depth === 0 ? ease.out(1 - cycleT * 0.15) : 1;
			const x = BROWSER_X - depth * 0.12 * slide;
			const y = BROWSER_Y + depth * 0.08 + Math.sin(wAng * t * 2 + i) * 0.02;
			const z = 0.15 - depth * 0.32;
			b.g.position.set(x, y, z);
			b.g.rotation.set(-0.05 + depth * 0.015, -0.12 + depth * 0.03, depth * 0.01);
			b.g.scale.setScalar(BROWSER_SCALE * (1 - depth * 0.045));
			b.face.material.opacity = depth === 0 ? 1 : 0.72 - depth * 0.08;
			b.g.renderOrder = 10 + (nB - depth);
		});
		const front = S.browsers[cycle];
		if (front && S.beam.parent !== front.g) front.g.add(S.beam);
		S.face = front.face;

		const sweep = t < 3.2 ? t / 3.2 : t < 6.5 ? 1 - (t - 3.2) / 3.3 : 0;
		const top = 1.45,
			bottom = -1.45;
		const by = top + (bottom - top) * ease.inOut(sweep);
		if (S.beam?.visible !== false) {
			S.beam.position.y = by;
			S.trail.position.y = 0.45;
			const beamA = t < 6.5 ? 1 - seg(t, 6.1, 6.5) : seg(t, 11.2, 12);
			S.beamLine.material.opacity = beamA;
			S.trail.material.opacity = beamA * 0.9;
		}
		const land = 7.2;
		S.marks.forEach((k) => {
			const pass = (top - k.y) / (top - bottom);
			const seen = 3.2 * invInOut(pass);
			const show = seg(t, seen, seen + 0.25) * (1 - seg(t, 10.6, 11.2));
			const fix = seg(t, land, land + 0.5);
			const col = new THREE.Color(C.coral).lerp(new THREE.Color(C.green), fix);
			k.m.material.color.copy(col);
			k.ring.material.color.copy(col);
			const pulse = 1 + 0.25 * Math.sin(t * 6 + k.i);
			k.g.scale.setScalar(Math.max(0.0001, ease.outBack(show)));
			k.ring.scale.setScalar(pulse);
			k.ring.material.opacity = 0.8 * show;
			k.m.material.opacity = show;
		});

		S.shield.position.x = SHIELD_X;
		S.orbit.position.x = SHIELD_X;
		S.shield.position.y = SHIELD_Y + Math.sin(wAng * t * 2) * 0.04;
		S.orbit.position.y = S.shield.position.y;
		S.shield.position.z = SHIELD_Z;
		S.orbit.position.z = SHIELD_Z;
		S.shield.rotation.y = Math.sin(wAng * t) * 0.2;
		S.shield.rotation.x = Math.sin(wAng * t * 2 + 1) * 0.05;
		const boldPulse = 0.72 * (0.98 + 0.035 * Math.sin(wAng * t * 2));
		S.shield.scale.setScalar(boldPulse);
		const drop = seg(t, 6.4, land);
		const gone = seg(t, 10.4, 11.1);
		const vis = t >= 6.4 && t < 11.1;
		S.check.visible = vis;
		S.check.position.set(0, (1 - ease.out(drop)) * 3.2 + gone * 0.6, 0.36);
		const sc = vis ? Math.max(0.001, (0.65 + 0.45 * ease.outBack(drop)) * (1 - ease.inOut(gone))) : 0.001;
		S.check.scale.setScalar(sc);
		S.check.rotation.y = (1 - ease.out(drop)) * 1.2;
		const hit = seg(t, land, land + 1.1);
		S.shock.visible = t >= land && t < land + 1.1;
		S.shock.scale.setScalar(0.7 + hit * 2.4);
		S.shock.material.opacity = (1 - hit) * 0.95;
		const glowT = t >= land ? Math.exp(-(t - land) * 2.0) : 0;
		S.flash.intensity = 40 * glowT + (t >= land && t < 10.8 ? 8 : 0);
		S.rimMat.emissiveIntensity = 2.2 + 3.2 * glowT;
		S.rimMat.emissive.set(
			new THREE.Color(C.cyan).lerp(new THREE.Color(C.green), t >= land && t < 10.8 ? 0.55 * (1 - gone) : 0)
		);
		S.halo.material.opacity = 1.05 + 0.75 * glowT;

		const rin = seg(t, 7.4, 8.2),
			rout = seg(t, 10.5, 11.2);
		S.report.material.opacity = ease.out(rin) * (1 - rout);
		S.report.position.set(
			0.7 + 0.35 * ease.out(rin),
			-0.55 + Math.sin(wAng * t * 2) * 0.03,
			1.15 + 0.25 * ease.out(rin)
		);
		S.report.visible = S.report.material.opacity > 0.01 && !S._hide_report;

		/* Rings stay tilted; Sprite pills orbit full circle — always readable, never vanish behind (#5157). */
		S.pills.forEach((p) => {
			const a = p.phase + wAng * t * p.speed;
			const tx = Math.cos(a) * p.r;
			const ty = Math.sin(a * 2) * 0.06;
			const tz = Math.sin(a) * p.r;
			const [rx, ry, rz] = p.tilt;
			const cy = Math.cos(ry), sy = Math.sin(ry);
			const cx = Math.cos(rx), sx = Math.sin(rx);
			const cz = Math.cos(rz), sz = Math.sin(rz);
			let x1 = tx, y1 = ty * cx - tz * sx, z1 = ty * sx + tz * cx;
			let x2 = x1 * cy + z1 * sy, z2 = -x1 * sy + z1 * cy;
			const x3 = x2 * cz - y1 * sz, y3 = x2 * sz + y1 * cz;
			p.m.position.set(x3, y3, z2);
			/* Full orbit: stay lit all the way; depthTest lets them pass behind the glass shield. */
			const frontness = (Math.sin(a) + 1) / 2;
			p.m.material.opacity = (0.82 + 0.18 * frontness) * (p.m.visible ? 1 : 0);
			p.m.renderOrder = frontness > 0.45 ? 12 : 3;
		});
		S.gems.forEach((g, i) => {
			const a = g.phase - wAng * t;
			g.m.position.set(Math.cos(a) * g.r, g.yy + Math.sin(a * 2) * 0.1, Math.sin(a) * g.r);
			g.m.rotation.set(wAng * t * 2 + i, wAng * t * 3 + i, 0);
		});

		S.infoCards.forEach((c, i) => {
			const dealT = (Math.sin(wAng * t * 0.85 + c.phase) + 1) / 2;
			const shift = ease.inOut(dealT);
			const tuck = 1 - shift;
			const x = c.base[0] * (0.55 + 0.45 * shift) + tuck * (BROWSER_X - 0.35);
			const y = c.base[1] * (0.7 + 0.3 * shift) + tuck * (BROWSER_Y + 0.55) + Math.sin(wAng * t * 2 + c.phase) * 0.03;
			const z = c.base[2] - tuck * 0.55;
			c.m.position.set(x, y, z);
			c.m.material.opacity = 0.78 + 0.22 * shift;
			c.m.scale.setScalar(0.88 + 0.1 * shift);
			if (c.rot) c.m.rotation.set(c.rot[0], c.rot[1] * (0.6 + 0.4 * shift), c.rot[2]);
			else c.m.lookAt(camera.position.x, c.m.position.y, camera.position.z);
			c.m.renderOrder = 2;
		});
		S.sideCards.forEach((c, i) => {
			const dealT = (Math.sin(wAng * t * 0.85 + i * 1.1 + 0.4) + 1) / 2;
			const shift = ease.inOut(dealT);
			const tuck = 1 - shift;
			const x = c.base[0] * (0.55 + 0.45 * shift) + tuck * (BROWSER_X - 0.45);
			const y = c.base[1] * (0.7 + 0.3 * shift) + tuck * (BROWSER_Y + 0.7) + Math.sin(wAng * t * 1.6 + i) * 0.03;
			const z = c.base[2] - tuck * 0.5;
			c.m.position.set(x, y, z);
			c.m.rotation.set(0.08, c.rotY * (0.55 + 0.45 * shift), -0.12 - i * 0.03);
			c.m.material.opacity = 0.82 + 0.16 * shift;
			c.m.renderOrder = 2;
		});

		S.dust.rotation.y = Math.sin(wAng * t) * 0.2;
		S.dust.position.y = Math.sin(wAng * t) * 0.15;
		composer.render();
	}

	function setLayer(key, on) {
		if (!S[key]) return;
		S[key].visible = on;
		if (on) delete S[`_hide_${key}`];
		else S[`_hide_${key}`] = true;
		if (key === 'card') {
			S.beam.visible = on;
			(S.browsers || []).forEach((b) => {
				b.g.visible = on;
			});
			(S.infoCards || []).forEach((c) => {
				c.m.visible = on;
			});
			(S.sideCards || []).forEach((c) => {
				c.m.visible = on;
			});
		}
	}

	function setPill(index, on) {
		const p = S.pills[index];
		if (!p) return;
		p.m.visible = on;
	}

	function fitRig(nw, nh) {
		const aspect = nw / Math.max(1, nh);
		const fitDist = Math.max(7.0, S.dist - 0.4);
		const vH = 2 * Math.tan((fov * Math.PI) / 360) * fitDist;
		const vW = vH * aspect;
		const usable = vW * (1 - 2 * VIEW_PAD);
		const contentW = CONTENT_RIGHT - CONTENT_LEFT;
		const sFit = Math.min(1.35, Math.max(0.8, (usable / contentW) * 1.0));
		S.rigScale = sFit;
		S.rig.scale.setScalar(sFit);
		S.viewCx = 0.15;
		S.rig.position.set(S.viewCx - CONTENT_MID * sFit, 0.05, 0.2);
	}

	function resize(nw, nh) {
		renderer.setSize(nw, nh);
		camera.aspect = nw / nh;
		camera.updateProjectionMatrix();
		composer.setSize(nw, nh);
		bloom.resolution.set(nw, nh);
		fitRig(nw, nh);
	}

	fitRig(w, h);

	function dispose() {
		renderer.dispose();
		pm.dispose();
	}

	return {
		canvas: renderer.domElement,
		frame,
		setLayer,
		setPill,
		resize,
		dispose,
		pillLabels: copy.lists,
		lang,
		getLayout: () => ({
			scale: S.rigScale,
			viewCx: S.viewCx,
			rig: S.rig.position.toArray(),
			content: [CONTENT_LEFT, CONTENT_RIGHT, CONTENT_MID],
		}),
	};
}
