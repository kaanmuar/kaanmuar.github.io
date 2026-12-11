'use strict';

/* Forms and layout smells that show in the start page's HTML as delivered (#4925, epic #4904). Written from the W3C
   text of WCAG 2.2 SC 1.3.5 Identify Input Purpose, 1.4.10 Reflow, 3.3.2 Labels or Instructions and 4.1.2 Name, Role,
   Value, and from the HTML Standard's rules for form submission (a submit button is a button with no type or
   type=submit, or input type=submit|image; a form with one text field also submits on Enter), not from any tool's code.
   The idea (look at a page's forms and fixed sizes without a browser) comes from renderlint (ngocanhnckh/renderlint, arsenal #3870);
   the rules, thresholds and wording here are our own and nothing of it is copied.
   Passive: it reads the HTML the review already fetched, never runs it, never requests anything and needs no browser,
   so Cloud Functions can run it. That is also its limit: it sees attributes and inline styles, not stylesheets or
   scripts. A button a script enables, a form posted by fetch() or a width a stylesheet caps can look wrong here and be
   fine, so the findings say "in the HTML" and stay at risk, never fail. No form is ever submitted and nothing is
   crawled (no multi-step flows); a full WCAG audit is out of scope.
   The scan is by hand with indexOf and bounded stacks, so a hostile page cannot make it slow (linear in the HTML). */

const { say, some, english } = require('./url-review-findings-en');
const captureLane = require('./url-review-capture-lane-extract');

const SCAN_LIMIT = 400000;
const MAX_TAGS = 20000;
const MAX_ATTRS = 60;
const MAX_DEPTH = 64;
const MAX_SAMPLES = 6;
const FIXED_PX = 500; // a phone is about 360-430 px wide; anything this fixed can force sideways scrolling
const RAW = new Set(['script', 'style', 'template', 'noscript']);
const NON_FIELD_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const TEXT_TYPES = new Set(['', 'text']);
// Elements whose width="" attribute is a real layout width (img, video and svg are normally capped by CSS).
const WIDTH_ATTR_TAGS = new Set(['table', 'td', 'th', 'div', 'form', 'input', 'textarea', 'select', 'pre', 'canvas']);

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
			out[name] = value.slice(0, 400);
			count++;
		}
	}
	return out;
}

// The index of the ">" that closes the tag opened at `from`, skipping quoted values; -1 when it never closes.
function tagEnd(source, from) {
	let quote = '';
	for (let i = from + 1; i < source.length; i++) {
		const char = source.charAt(i);
		if (quote) {
			if (char === quote) quote = '';
		} else if (char === '"' || char === "'") quote = char;
		else if (char === '>') return i;
	}
	return -1;
}

function decode(text) {
	return String(text || '')
		.replace(/&nbsp;|&#160;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/\s+/g, ' ')
		.trim();
}

function clip(text, max) {
	const value = decode(text);
	return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

function styleHidden(style) {
	return /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style || '');
}

function isHidden(attrs) {
	return (
		'hidden' in attrs ||
		/^true$/i.test(attrs['aria-hidden'] || '') ||
		/^hidden$/i.test(attrs.type || '') ||
		styleHidden(attrs.style)
	);
}

function describe(tag, attrs) {
	if (attrs.id) return clip(tag + '#' + attrs.id, 40);
	if (attrs.name) return clip(tag + '[name=' + attrs.name + ']', 40);
	return tag;
}

// What the browser would call a field of this kind, from its name, id and autocomplete token (not its placeholder).
function wantedType(attrs) {
	const hint = [attrs.name, attrs.id, attrs.autocomplete].join(' ').toLowerCase();
	if (/e-?mail/.test(hint)) return 'email';
	if (/(?:^|[^a-z])(?:tel|telephone|phone|mobile)(?:[^a-z]|$)|tel-national/.test(hint)) return 'tel';
	if (/passw(?:or)?d|(?:^|[^a-z])pwd(?:[^a-z]|$)/.test(hint)) return 'password';
	return '';
}

function scan(html) {
	const source = String(html || '').slice(0, SCAN_LIMIT);
	const lower = source.toLowerCase();
	const ids = new Set();
	const forms = [];
	const formById = new Map();
	const formStack = [];
	const labelStack = [];
	const labelsFor = [];
	const controls = [];
	const wide = [];
	const looseSubmits = [];
	let viewport = 0;
	let deep = 0; // depth inside <select>/<textarea>/<option>, whose text is not label text
	let tags = 0;
	let pos = 0;

	const addText = (text) => {
		if (!labelStack.length || deep || !text) return;
		labelStack[labelStack.length - 1].text += text;
	};
	const finishLabel = () => {
		const label = labelStack.pop();
		label.text = decode(label.text);
		if (label.for) labelsFor.push(label);
	};
	const noteWidth = (tag, attrs) => {
		const style = attrs.style || '';
		let px = 0;
		if (style && !/max-width/i.test(style)) {
			const m = /(?:^|;)\s*(?:min-)?width\s*:\s*(\d{1,5}(?:\.\d+)?)px/i.exec(style);
			if (m) px = Math.round(parseFloat(m[1]));
		}
		if (!px && WIDTH_ATTR_TAGS.has(tag) && /^\d{1,5}(?:px)?$/i.test(attrs.width || '')) px = parseInt(attrs.width, 10);
		if (px >= FIXED_PX && wide.length < 40) wide.push({ tag, px });
	};

	while (pos < source.length && tags < MAX_TAGS) {
		const open = lower.indexOf('<', pos);
		if (open === -1) {
			addText(source.slice(pos));
			break;
		}
		addText(source.slice(pos, open));
		if (lower.startsWith('<!--', open)) {
			const end = lower.indexOf('-->', open + 4);
			if (end === -1) break;
			pos = end + 3;
			continue;
		}
		const next = lower.charAt(open + 1);
		if (next === '/') {
			const close = lower.indexOf('>', open);
			if (close === -1) break;
			const name = /^[a-z0-9-]*/.exec(lower.slice(open + 2, open + 20))[0];
			if (name === 'form') formStack.pop();
			else if (name === 'label' && labelStack.length) finishLabel();
			else if ((name === 'select' || name === 'textarea') && deep) deep--;
			pos = close + 1;
			continue;
		}
		if (next === '!' || next === '?') {
			const close = lower.indexOf('>', open);
			if (close === -1) break;
			pos = close + 1;
			continue;
		}
		if (!/[a-z]/.test(next)) {
			addText('<');
			pos = open + 1;
			continue;
		}
		const nameEnd = /^[a-z0-9-]*/.exec(lower.slice(open + 1, open + 20))[0];
		const tag = nameEnd;
		const close = tagEnd(source, open);
		if (close === -1) break;
		tags++;
		const attrs = parseAttrs(source.slice(open + 1 + tag.length, close));
		pos = close + 1;
		if (attrs.id) ids.add(attrs.id);
		noteWidth(tag, attrs);
		if (RAW.has(tag)) {
			const end = lower.indexOf('</' + tag, close);
			if (end === -1) break;
			const after = lower.indexOf('>', end);
			if (after === -1) break;
			pos = after + 1;
			continue;
		}
		if (tag === 'meta' && /^viewport$/i.test(attrs.name || '')) {
			const m = /(?:^|[,;\s])width\s*=\s*(\d{3,5})\b/i.exec(attrs.content || '');
			if (m && parseInt(m[1], 10) >= FIXED_PX) viewport = parseInt(m[1], 10);
		} else if (tag === 'form') {
			const form = {
				attrs,
				index: forms.length + 1,
				fields: 0,
				search: /^search$/i.test(attrs.role || ''),
				submits: [],
				roleButton: false,
			};
			forms.push(form);
			if (attrs.id) formById.set(attrs.id, form);
			if (formStack.length < MAX_DEPTH) formStack.push(form);
		} else if (tag === 'label') {
			deep = 0;
			if (labelStack.length < MAX_DEPTH) labelStack.push({ for: attrs.for || '', text: '' });
		} else if (tag === 'select' || tag === 'textarea') {
			deep++;
		}
		const form = attrs.form ? formById.get(attrs.form) : formStack[formStack.length - 1];
		if (tag === 'input' || tag === 'select' || tag === 'textarea') {
			const type = tag === 'input' ? (attrs.type || '').toLowerCase() : tag;
			if (tag === 'input' && (type === 'submit' || type === 'image')) {
				const submit = { disabled: 'disabled' in attrs };
				if (attrs.form && !form) looseSubmits.push({ form: attrs.form, submit });
				else if (form) form.submits.push(submit);
			} else if (!(tag === 'input' && NON_FIELD_TYPES.has(type)) && !isHidden(attrs)) {
				if (form && form.fields < 1000) {
					form.fields++;
					if (type === 'search') form.search = true;
				}
				if (controls.length < 400)
					controls.push({
						tag,
						type,
						attrs,
						wrap: labelStack.length ? labelStack[labelStack.length - 1] : null,
					});
			}
		} else if (tag === 'button') {
			const type = (attrs.type || '').toLowerCase();
			if (type !== 'button' && type !== 'reset' && type !== 'menu') {
				const submit = { disabled: 'disabled' in attrs };
				if (attrs.form && !form) looseSubmits.push({ form: attrs.form, submit });
				else if (form) form.submits.push(submit);
			}
		} else if (form && /^button$/i.test(attrs.role || '')) form.roleButton = true;
	}
	while (labelStack.length) finishLabel();
	looseSubmits.forEach((row) => {
		const form = formById.get(row.form);
		if (form) form.submits.push(row.submit);
	});
	return { ids, forms, controls, labelsFor, wide, viewport };
}

function nameOf(control, labelText) {
	const a = control.attrs;
	if ((a['aria-label'] || '').trim()) return { named: true };
	const by = (a['aria-labelledby'] || '').split(/\s+/).filter(Boolean);
	if (by.length && by.some((id) => labelText.ids.has(id))) return { named: true };
	if (control.wrap && control.wrap.text) return { named: true };
	if (a.id && labelText.byId.get(a.id)) return { named: true };
	if ((a.title || '').trim()) return { named: true };
	if (control.tag !== 'select' && (a.placeholder || '').trim()) return { placeholder: true };
	return { none: true, broken: by.length > 0 };
}

function labelSamples(list) {
	return list.slice(0, MAX_SAMPLES);
}

function analyze(html) {
	const found = scan(html);
	const byId = new Map();
	found.labelsFor.forEach((label) => {
		if (label.text && !byId.get(label.for)) byId.set(label.for, label.text);
		else if (!byId.has(label.for)) byId.set(label.for, '');
	});
	const lookup = { ids: found.ids, byId };

	const label = { total: found.controls.length, none: [], placeholder: [], broken: 0, orphan: [] };
	found.controls.forEach((control) => {
		const named = nameOf(control, lookup);
		const where = describe(control.tag, control.attrs);
		if (named.none) {
			label.none.push(where);
			if (named.broken) label.broken++;
		} else if (named.placeholder) label.placeholder.push(where);
	});
	found.labelsFor.forEach((row) => {
		if (row.text && !found.ids.has(row.for)) label.orphan.push(clip(row.for, 30));
	});

	const submit = { forms: found.forms.length, none: [], disabled: [], dead: [] };
	found.forms.forEach((form) => {
		const where = form.attrs.id ? 'form#' + clip(form.attrs.id, 30) : 'form ' + form.index;
		const action = (form.attrs.action || '').trim().toLowerCase();
		if (/^(#|javascript:|about:blank)/.test(action) && !('onsubmit' in form.attrs)) submit.dead.push(where);
		if (!form.submits.length) {
			// One text field submits on Enter, and a role=button is a script's submit; both are fine.
			if (form.fields >= 2 && !form.roleButton && !form.search && !('onsubmit' in form.attrs)) submit.none.push(where);
		} else if (form.submits.every((row) => row.disabled)) submit.disabled.push(where);
	});

	const inputType = [];
	found.controls.forEach((control) => {
		if (control.tag !== 'input' || !TEXT_TYPES.has(control.type)) return;
		const want = wantedType(control.attrs);
		if (want) inputType.push({ field: describe(control.tag, control.attrs), want });
	});

	return {
		forms: found.forms.length,
		label: {
			total: label.total,
			none: label.none.length,
			placeholder: label.placeholder.length,
			broken: label.broken,
			orphan: label.orphan.length,
			samples: {
				none: labelSamples(label.none),
				placeholder: labelSamples(label.placeholder),
				orphan: labelSamples(label.orphan),
			},
		},
		submit: {
			forms: submit.forms,
			none: submit.none.length,
			disabled: submit.disabled.length,
			dead: submit.dead.length,
			samples: { none: labelSamples(submit.none), disabled: labelSamples(submit.disabled), dead: labelSamples(submit.dead) },
		},
		inputType: { count: inputType.length, samples: inputType.slice(0, MAX_SAMPLES) },
		overflow: {
			count: found.wide.length + (found.viewport ? 1 : 0),
			viewport: found.viewport,
			samples: found.wide.slice(0, MAX_SAMPLES),
		},
	};
}

function findings(report, add, opts) {
	if (!report) return null;
	const options = opts || {};
	const skipLabels = !!options.skipLabels;
	const raised = [];
	let bundleNote = captureLane.evidenceSuffix(options.captureBundle, 'forms');
	const withBundle = (text) => {
		if (!bundleNote) return text;
		const suffix = bundleNote;
		bundleNote = '';
		return english(text) + suffix;
	};
	const risk = (key, severity, vars, count) => {
		raised.push(key);
		add(
			'Accessibility',
			'risk',
			severity,
			key,
			say(key + '.title'),
			withBundle(say(key + '.evidence', vars)),
			say(key + '.fix'),
			{
				effort: 'minutes',
				count,
			}
		);
	};

	const l = report.label;
	// a11y-labels (the per-page unlabeled count) already speaks for the same fields; do not say it twice.
	if (!skipLabels && l.total >= 1) {
		const bad = l.none + l.placeholder + l.orphan;
		if (bad) {
			const parts = [];
			if (l.none)
				parts.push(say('forms-label.part.none', { count: l.none, examples: some(l.samples.none, 3) }));
			if (l.placeholder)
				parts.push(
					say('forms-label.part.placeholder', { count: l.placeholder, examples: some(l.samples.placeholder, 3) })
				);
			if (l.orphan)
				parts.push(say('forms-label.part.orphan', { count: l.orphan, examples: some(l.samples.orphan, 3) }));
			if (l.broken) parts.push(say('forms-label.part.broken', { count: l.broken }));
			risk(
				'forms-label',
				l.none || l.orphan ? 'medium' : 'low',
				{ bad: l.none + l.placeholder, total: l.total, parts: { items: parts, sep: '; ' } },
				bad
			);
		} else
			add(
				'Accessibility',
				'pass',
				'info',
				'forms-label',
				say('forms-label.pass.title'),
				say('forms-label.pass.evidence', { total: l.total }),
				'',
				{ effort: 'minutes' }
			);
	}

	const s = report.submit;
	if (s.forms >= 1) {
		if (s.none || s.disabled || s.dead) {
			const parts = [];
			if (s.none) parts.push(say('forms-submit.part.none', { count: s.none, examples: some(s.samples.none, 3) }));
			if (s.dead) parts.push(say('forms-submit.part.dead', { count: s.dead, examples: some(s.samples.dead, 3) }));
			if (s.disabled)
				parts.push(say('forms-submit.part.disabled', { count: s.disabled, examples: some(s.samples.disabled, 3) }));
			risk(
				'forms-submit',
				s.none || s.dead ? 'medium' : 'low',
				{ forms: s.forms, parts: { items: parts, sep: '; ' } },
				s.none + s.dead + s.disabled
			);
		} else
			add(
				'Accessibility',
				'pass',
				'info',
				'forms-submit',
				say('forms-submit.pass.title'),
				say('forms-submit.pass.evidence', { forms: s.forms }),
				'',
				{ effort: 'minutes' }
			);
	}

	const t = report.inputType;
	if (t.count) {
		const rows = t.samples.map((row) => say('forms-input-type.row', { field: row.field, want: row.want }));
		risk('forms-input-type', 'low', { count: t.count, rows: some(rows, 3) }, t.count);
	}

	const o = report.overflow;
	if (o.count) {
		const rows = o.samples.map((row) => say('ux-overflow.row', { tag: row.tag, px: row.px }));
		if (o.viewport) rows.unshift(say('ux-overflow.viewport', { px: o.viewport }));
		risk('ux-overflow', o.viewport || o.count >= 3 ? 'medium' : 'low', { count: o.count, rows: some(rows, 4) }, o.count);
	}
	return Object.assign({}, report, { raised });
}

module.exports = { analyze, findings, scan, parseAttrs, wantedType, FIXED_PX };
