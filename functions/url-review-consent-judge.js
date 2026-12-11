/* Judges a cookie banner's first layer (#1127): is Reject as easy as Accept, and are any non-essential boxes pre-ticked.
   Clean-room rules written from the EDPB cookie banner guidance (Guidelines 03/2022 on deceptive design patterns) and the
   ePrivacy/GDPR consent rules. Pure: it reads a layer summary that findBanner already collected from the DOM, so it
   never fetches or crawls. Layer shape (all fields optional):
     accept:     { label, area, visible }       the accept-type button on the first layer
     reject:     { label, area, visible }       the reject-type button on the first layer (null when none is visible)
     rejectHidden: true                         a reject-type button exists in the banner but is not visible
     manage:     { label, area } | null         a visible "Manage / Settings" button that opens a second layer
     boxes:      [{ label, checked }]           the purpose checkboxes on the first layer
*/
'use strict';

// A purpose box the law lets stay on: strictly necessary or essential cookies.
const ESSENTIAL = /necess|essential|strict|required|requerid|erforderlich|notwendig|n[ée]cessaire|essenz|necesari|obrigat|essenzial/i;

// A reject that is at least half the accept button's area reads as the same weight.
const MIN_RATIO = 0.5;

function judgeBanner(layer) {
	const l = layer || {};
	const accept = l.accept && l.accept.visible ? l.accept : null;
	const reject = l.reject && l.reject.visible ? l.reject : null;
	const issues = [];
	const acceptClicks = accept ? 1 : null;
	let rejectClicks = null;
	let rejectLabel = '';

	if (reject) {
		rejectClicks = 1;
		rejectLabel = reject.label || '';
	} else if (l.manage) {
		rejectClicks = 2;
	}

	if (accept && !reject && l.rejectHidden) {
		issues.push({ kind: 'hidden-reject', detail: 'in the markup but not visible on the first layer' });
	} else if (accept && !reject && rejectClicks === 2) {
		issues.push({ kind: 'more-clicks', detail: 'behind a "' + String(l.manage.label || 'Manage') + '" button' });
	} else if (accept && reject && accept.area > 0 && reject.area > 0 && reject.area < accept.area * MIN_RATIO) {
		issues.push({ kind: 'smaller-reject', detail: 'a smaller button than Accept' });
	}

	const preTicked = (l.boxes || [])
		.filter((box) => box && box.checked && !ESSENTIAL.test(box.label || ''))
		.map((box) => String(box.label || '').slice(0, 60));
	if (preTicked.length) issues.push({ kind: 'pre-ticked', detail: preTicked.length + ' non-essential box(es) pre-checked' });

	return {
		acceptClicks,
		rejectClicks,
		acceptLabel: accept ? accept.label || '' : '',
		rejectLabel,
		asymmetric: issues.some((item) => item.kind !== 'pre-ticked'),
		preTicked,
		issues,
	};
}

module.exports = { judgeBanner, ESSENTIAL, MIN_RATIO };
