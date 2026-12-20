/* Per-post variation for review cards and captions (#5410).
   Networks stopped distributing near-identical review posts. The score stays in the title, and the
   lesson stays the same; the frame around them rotates by post id so consecutive clips do not share
   one template. */

function hash(text) {
	let h = 2166136261;
	for (const ch of String(text || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
	return h >>> 0;
}

function seedOf(post) {
	const id = (post && (post.id || post.slug || post.host || post.live)) || 'post';
	const day = post && String(post.fetchedAt || post.day || '').slice(0, 10);
	return day ? id + '\0' + day : id;
}

function pick(post, lane, list) {
	return list[hash(seedOf(post) + '\0' + lane) % list.length];
}

// Second line of a review title. The first line stays "<host>: <score>." so the hub can still match the clip.
const GAP_FRAMES = [
	(gap) => '*The gap: ' + gap + '.*',
	(gap) => '*First fix: ' + gap + '.*',
	(gap) => '*What slipped: ' + gap + '.*',
	(gap) => '*Start here: ' + gap + '.*',
	(gap) => '*The miss: ' + gap + '.*',
];

const LOOKS = ['cyan', 'gold', 'violet', 'mint'];
// Composition, not a tint. A scroll past the TikTok cover or the first clip second has to read as a different post.
const LAYOUTS = ['stack', 'poster', 'bars', 'stamp', 'split', 'band'];
const ACCENT = { cyan: '#7ef6fb', gold: '#e2c48a', violet: '#c4b5ff', mint: '#6fe3b1' };

function gapTitle(post, gap) {
	return pick(post, 'gap-title', GAP_FRAMES)(gap);
}

function lookOf(post) {
	return pick(post, 'card-look', LOOKS);
}

function layoutOf(post) {
	const slide = post && /^(\d+)\s*\/\s*4$/.exec(post.counter || '');
	const shift = slide ? Number(slide[1]) - 1 : 0;
	return LAYOUTS[(hash(seedOf(post) + '\0card-layout') + shift) % LAYOUTS.length];
}

// TikTok caption: same facts, different order. Always keeps the action, the review link, and the tags.
function tiktokCaption(post, head, action, own, tags) {
	const frames = [
		() => head + ' ' + action + ' ' + own + ' ' + tags,
		() => head + ' ' + own + ' ' + action + ' ' + tags,
		() => action + ' ' + head + ' ' + own + ' ' + tags,
		() => head + ' ' + action + ' ' + tags + ' ' + own,
	];
	return pick(post, 'tiktok-caption', frames)().replace(/\s+/g, ' ').trim();
}

module.exports = { hash, seedOf, pick, GAP_FRAMES, LOOKS, LAYOUTS, ACCENT, gapTitle, lookOf, layoutOf, tiktokCaption };
