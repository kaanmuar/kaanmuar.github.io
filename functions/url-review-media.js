'use strict';

/* Media and layout smells on the start page HTML and browser pass (#4935, parent #4904). Passive only: it reads HTML
   the review already fetched and image rows the browser pass already measured — no extra network. Alt missing stays on
   a11y-alt / axe; here we flag empty alts on linked images and wide embedded media in the markup. Image weight,
   format, and lazy findings use the same keys as before (pf-img-*, pf-cls), extracted from url-review-insights.js. */

const { say, some, english } = require('./url-review-findings-en');

const SCAN_LIMIT = 400000;
const MAX_TAGS = 12000;
const MAX_ATTRS = 48;
const MAX_DEPTH = 48;
const MAX_SAMPLES = 6;
const WIDE_PX = 500;
const IMG_NO_SIZE_AT = 3;
const IMAGE_MIN_BYTES = 30720;
const OLD_IMAGE = /^image\/(jpeg|png|gif)$/i;
const RAW = new Set(['script', 'style', 'template', 'noscript']);
const WIDE_TAGS = new Set(['img', 'video', 'iframe', 'embed', 'object', 'svg', 'canvas']);

function parseAttrs(source) {
	const out = Object.create(null);
	let count = 0;
	let i = 0;
	const n = source.length;
	while (i < n && count < MAX_ATTRS) {
		while (i < n && /[\s/]/.test(source.charAt(i))) i++;
		const start = i;
		while (i < n && !/[\s=/>]/.test(source.charAt(i))) i++;
		const name = source.slice(start, i).toLowerCase();
		if (!name) {
			i++;
			continue;
		}
		while (i < n && /\s/.test(source.charAt(i))) i++;
		let value = '';
		if (source.charAt(i) === '=') {
			i++;
			while (i < n && /\s/.test(source.charAt(i))) i++;
			const quote = source.charAt(i);
			if (quote === '"' || quote === "'") {
				const end = source.indexOf(quote, i + 1);
				value = end === -1 ? source.slice(i + 1) : source.slice(i + 1, end);
				i = end === -1 ? n : end + 1;
			} else {
				const from = i;
				while (i < n && !/[\s>]/.test(source.charAt(i))) i++;
				value = source.slice(from, i);
			}
		}
		if (!(name in out)) {
			out[name] = value.slice(0, 200);
			count++;
		}
	}
	return out;
}

function pxFromStyle(style) {
	const match = /(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)\s*px/i.exec(style || '');
	return match ? Number(match[1]) : 0;
}

function widthPx(tag, attrs) {
	const attr = attrs.width || '';
	if (/^\d+$/.test(attr)) return Number(attr);
	const stylePx = pxFromStyle(attrs.style);
	return stylePx > 0 ? stylePx : 0;
}

function describe(tag, attrs) {
	if (attrs.id) return tag + '#' + String(attrs.id).slice(0, 24);
	if (attrs.src) {
		const bit = String(attrs.src).split('/').pop() || '';
		if (bit) return tag + '[' + bit.slice(0, 28) + ']';
	}
	return tag;
}

/** HTML-only smells on markup already in hand (start page). */
function analyze(html) {
	const source = String(html || '').slice(0, SCAN_LIMIT);
	const lower = source.toLowerCase();
	const altLink = [];
	const wide = [];
	const stack = [];
	let pos = 0;
	let tags = 0;
	let depth = 0;

	while (pos < lower.length && tags < MAX_TAGS) {
		const open = lower.indexOf('<', pos);
		if (open === -1) break;
		pos = open + 1;
		if (source.charAt(pos) === '!' || source.charAt(pos) === '?') {
			pos = lower.indexOf('>', open);
			pos = pos === -1 ? lower.length : pos + 1;
			continue;
		}
		const close = source.charAt(pos) === '/';
		if (close) pos++;
		const nameEnd = lower.slice(pos).search(/[\s>/]/);
		if (nameEnd === -1) break;
		const tag = lower.slice(pos, pos + nameEnd);
		pos += nameEnd;
		const selfClose = /\/>/.test(source.slice(open, open + 200)) || source.charAt(pos) === '/';
		if (close) {
			while (stack.length && stack[stack.length - 1] !== tag) stack.pop();
			if (stack.length && stack[stack.length - 1] === tag) stack.pop();
			pos = lower.indexOf('>', open);
			pos = pos === -1 ? lower.length : pos + 1;
			continue;
		}
		const end = lower.indexOf('>', pos);
		if (end === -1) break;
		const attrs = parseAttrs(source.slice(pos, end));
		pos = end + 1;
		tags++;
		if (RAW.has(tag)) {
			if (!selfClose) depth++;
			continue;
		}
		const inLink = stack.includes('a');
		if (tag === 'img') {
			const hasAlt = 'alt' in attrs;
			const alt = hasAlt ? attrs.alt : null;
			if (inLink && alt === '')
				pushSample(altLink, describe('img', attrs), MAX_SAMPLES);
			const px = widthPx('img', attrs);
			if (px >= WIDE_PX) pushSample(wide, describe('img', attrs) + ' width=' + px, MAX_SAMPLES);
		}
		if (WIDE_TAGS.has(tag) && tag !== 'img') {
			const px = widthPx(tag, attrs);
			if (px >= WIDE_PX) pushSample(wide, describe(tag, attrs) + ' width=' + px, MAX_SAMPLES);
		}
		if (!selfClose && depth < MAX_DEPTH && !RAW.has(tag)) stack.push(tag);
		if (!selfClose) depth++;
	}
	return {
		altLink: { count: altLink.length, samples: altLink },
		wide: { count: wide.length, samples: wide },
	};
}

function pushSample(list, value, cap) {
	if (list.length < cap && !list.includes(value)) list.push(value);
}

function imageName(src) {
	let name = String(src || '');
	try {
		name = decodeURIComponent(new URL(name).pathname.split('/').filter(Boolean).pop() || name);
	} catch (error) {
		/* keep raw */
	}
	return name.length > 40 ? name.slice(0, 39) + '…' : name;
}

function kbOf(bytes) {
	return Math.round((bytes || 0) / 1024) + ' KB';
}

function mergeBrowsedImages(browsed) {
	const seen = new Map();
	const lists = [[(browsed.start && browsed.start.finalPath) || '/', browsed.start && browsed.start.images]].concat(
		(browsed.pages || []).map((page) => [page.path, page.images])
	);
	lists.forEach(([path, rows]) =>
		(rows || []).forEach((row) => {
			if (seen.has(row.src)) seen.get(row.src).pages.push(path);
			else seen.set(row.src, Object.assign({ pages: [path] }, row));
		})
	);
	return [...seen.values()];
}

function mediaLaneReady(captureBundle) {
	return !!(captureBundle && captureBundle.lanes && captureBundle.lanes.media && captureBundle.lanes.media.ready);
}

function shotEvidenceSuffix(captureBundle) {
	if (!mediaLaneReady(captureBundle)) return '';
	const n = (captureBundle.counts && captureBundle.counts.screenshots) || 0;
	if (!n) return '';
	const names = ['desktop.jpg', 'mobile.jpg', 'tablet.jpg'].slice(0, n);
	return english(say('media-bundle.shots', { list: names.join(', ') }));
}

function imgPages(list) {
	return [
		...new Set(
			[].concat.apply(
				[],
				(list || []).map((row) => row.pages)
			)
		),
	];
}

/** Roll up passive media signals the browser pass and read crawl already captured. */
function summarizeMedia({ browsed, face, captureBundle }) {
	const signals = (face && face.signals) || {};
	const images =
		browsed && browsed.start && Array.isArray(browsed.start.images) ? mergeBrowsedImages(browsed) : [];
	const bundle = captureBundle || (browsed && browsed.captureBundle) || null;
	return {
		imgNoSize: signals.imgNoSize || 0,
		images,
		html: (face && face.media) || null,
		mobile: browsed && browsed.mobile && !browsed.mobile.error ? browsed.mobile : null,
		captureBundle: bundle,
	};
}

function findings(report, add) {
	if (typeof add !== 'function') return { keys: [] };
	const emitted = [];
	const data = report || {};
	const shotNote = shotEvidenceSuffix(data.captureBundle);

	if (data.imgNoSize > IMG_NO_SIZE_AT) {
		add(
			'Performance',
			'risk',
			'low',
			'pf-cls',
			say('pf-cls.title', { n: data.imgNoSize }),
			say('pf-cls.evidence'),
			say('pf-cls.fix'),
			{ count: data.imgNoSize, effort: 'hours', cases: ['VIS-01'] }
		);
		emitted.push('pf-cls');
	}

	const imgs = data.images || [];
	if (imgs.length) {
		const where = (row) => say('pf-img.where', { name: imageName(row.src), page: row.pages[0] });
		const checked = say('pagesN', { n: imgPages(imgs).length || 1 });
		const oversized = imgs
			.filter((row) => row.bytes >= IMAGE_MIN_BYTES && row.nw > 2 * row.w)
			.map((row) =>
				Object.assign(
					{ save: Math.round(row.bytes * Math.max(0, 1 - (4 * row.w * row.h) / (row.nw * row.nh || 1))) },
					row
				)
			)
			.sort((a, b) => b.save - a.save);
		const sizeSave = oversized.reduce((sum, row) => sum + row.save, 0);
		if (oversized.length) {
			add(
				'Performance',
				'risk',
				sizeSave > 512000 ? 'medium' : 'low',
				'pf-img-size',
				say('pf-img-size.title', { n: oversized.length }),
				english(
					say('pf-img-size.evidence', {
						list: some(
							oversized.map((row) =>
								say('pf-img-size.row', {
									where: where(row),
									nw: row.nw,
									nh: row.nh,
									w: row.w,
									h: row.h,
									kb: kbOf(row.bytes),
									save: kbOf(row.save),
								})
							),
							4
						),
						save: kbOf(sizeSave),
					})
				) + shotNote,
				say('pf-img-size.fix'),
				{ pages: imgPages(oversized), count: oversized.length, effort: 'hours' }
			);
			emitted.push('pf-img-size');
		} else {
			add(
				'Performance',
				'pass',
				'info',
				'pf-img-size',
				say('pf-img-size.pass.title'),
				say('pf-img-size.pass.evidence', { pages: checked }),
				''
			);
			emitted.push('pf-img-size');
		}
		const oldFormat = imgs
			.filter((row) => row.bytes >= IMAGE_MIN_BYTES && OLD_IMAGE.test(row.mime))
			.map((row) => Object.assign({ save: Math.round(row.bytes * 0.3) }, row))
			.sort((a, b) => b.save - a.save);
		const formatSave = oldFormat.reduce((sum, row) => sum + row.save, 0);
		if (oldFormat.length) {
			add(
				'Performance',
				'risk',
				formatSave > 512000 ? 'medium' : 'low',
				'pf-img-format',
				say('pf-img-format.title', { n: oldFormat.length }),
				say('pf-img-format.evidence', {
					list: some(
						oldFormat.map((row) =>
							say('pf-img-format.row', {
								where: where(row),
								type: row.mime.replace(/^image\//i, '').toUpperCase(),
								kb: kbOf(row.bytes),
							})
						),
						4
					),
					save: kbOf(formatSave),
				}),
				say('pf-img-format.fix'),
				{ pages: imgPages(oldFormat), count: oldFormat.length, effort: 'hours' }
			);
			emitted.push('pf-img-format');
		} else {
			add(
				'Performance',
				'pass',
				'info',
				'pf-img-format',
				say('pf-img-format.pass.title'),
				say('pf-img-format.pass.evidence', { pages: checked }),
				''
			);
			emitted.push('pf-img-format');
		}
		const lcpLazy = imgs.find((row) => row.lcp && row.lazy);
		const eager = imgs.filter((row) => row.top > row.fold && !row.lazy);
		const eagerText = say('pf-img-lazy.eager', { n: eager.length });
		if (lcpLazy) {
			add(
				'Performance',
				'risk',
				'medium',
				'pf-img-lazy',
				say('pf-img-lazy.title'),
				say('pf-img-lazy.evidence', {
					where: where(lcpLazy),
					also: eager.length > 3 ? say('pf-img-lazy.also', { eager: eagerText }) : '',
				}),
				say('pf-img-lazy.fix', { also: eager.length > 3 ? say('pf-img-lazy.alsoFix') : '' }),
				{ pages: lcpLazy.pages, effort: 'minutes' }
			);
			emitted.push('pf-img-lazy');
		} else if (eager.length > 3) {
			add(
				'Performance',
				'risk',
				'low',
				'pf-img-lazy',
				eagerText,
				say('pf-img-lazy.eager.evidence', { list: some(eager.map(where), 4) }),
				say('pf-img-lazy.eager.fix'),
				{ pages: imgPages(eager), count: eager.length, effort: 'minutes' }
			);
			emitted.push('pf-img-lazy');
		} else {
			add(
				'Performance',
				'pass',
				'info',
				'pf-img-lazy',
				say('pf-img-lazy.pass.title'),
				say('pf-img-lazy.pass.evidence', {
					eager: eager.length ? say('pf-img-lazy.within', { eager: eagerText }) : say('pf-img-lazy.none'),
				}),
				''
			);
			emitted.push('pf-img-lazy');
		}
	}

	const html = data.html;
	if (html && html.altLink && html.altLink.count) {
		add(
			'Accessibility',
			'risk',
			'low',
			'media-alt-link',
			say('media-alt-link.title', { n: html.altLink.count }),
			say('media-alt-link.evidence', { list: some(html.altLink.samples, 4) }),
			say('media-alt-link.fix'),
			{ count: html.altLink.count, effort: 'minutes', cases: ['A11Y-01', 'VIS-02'] }
		);
		emitted.push('media-alt-link');
	}
	if (html && html.wide && html.wide.count && !(data.mobile && data.mobile.overflow > 2)) {
		add(
			'Accessibility',
			'risk',
			html.wide.count >= 3 ? 'medium' : 'low',
			'media-wide',
			say('media-wide.title', { n: html.wide.count }),
			english(say('media-wide.evidence', { list: some(html.wide.samples, 4), px: WIDE_PX })) + shotNote,
			say('media-wide.fix'),
			{ count: html.wide.count, effort: 'hours', cases: ['MB-01', 'VIS-02'] }
		);
		emitted.push('media-wide');
	}

	return { keys: emitted };
}

module.exports = {
	analyze,
	summarizeMedia,
	findings,
	mergeBrowsedImages,
	IMG_NO_SIZE_AT,
	IMAGE_MIN_BYTES,
	WIDE_PX,
};