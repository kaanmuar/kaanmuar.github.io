/* Optional second instagram-story row per calendar day when the batch has spare story cards (#5334).
   Respects SOCIAL_POSTS_PER_BATCH (12) post count; story rows carry no hashtags (social-tags caps unchanged). */
const fs = require('fs');
const path = require('path');

const SOCIAL_POSTS_PER_BATCH = 12;
const STORY_CHANNEL = 'instagram-story';
const ALT_TIMES = { [STORY_CHANNEL]: ['09:00', '21:00'] };

function parseRow(line) {
	const [date, time, channel, slug, asset] = line.split(',');
	if (!date || !channel || !slug) return null;
	return { date, time: time || '09:00', channel, slug, asset: asset || 'story/' + slug + '.jpg' };
}

function storyFile(batchDir, slug) {
	return fs.existsSync(path.join(batchDir, 'story', slug + '.jpg'));
}

/** Rows to add (not merged) — at most one extra story per day, slug must not already own a story slot. */
function extraStoryRows(rows, { batchDir, captions = {} }) {
	const slugs = Object.keys(captions).filter((slug) => !captions[slug].hold);
	if (slugs.length > SOCIAL_POSTS_PER_BATCH) return [];

	const slugsWithStorySlot = new Set(rows.filter((r) => r.channel === STORY_CHANNEL).map((r) => r.slug));
	const storyByDate = new Map();
	rows.forEach((r) => {
		if (r.channel !== STORY_CHANNEL) return;
		if (!storyByDate.has(r.date)) storyByDate.set(r.date, []);
		storyByDate.get(r.date).push(r);
	});

	const extras = [];
	for (const [date, stories] of storyByDate) {
		if (stories.length !== 1) continue;
		const usedOnDay = new Set(stories.map((s) => s.slug));
		const spare = slugs.find(
			(slug) => !slugsWithStorySlot.has(slug) && !usedOnDay.has(slug) && storyFile(batchDir, slug)
		);
		if (!spare) continue;
		const primary = stories[0].time;
		const alt = ALT_TIMES[STORY_CHANNEL].find((t) => t !== primary) || ALT_TIMES[STORY_CHANNEL][1];
		extras.push({
			date,
			time: alt,
			channel: STORY_CHANNEL,
			slug: spare,
			asset: 'story/' + spare + '.jpg',
		});
		slugsWithStorySlot.add(spare);
	}
	return extras;
}

function mergeStoryDensity(rows, opts) {
	const key = (r) => r.date + '|' + r.channel + '|' + r.slug;
	const out = rows.slice();
	const seen = new Set(out.map(key));
	for (const row of extraStoryRows(rows, opts)) {
		if (seen.has(key(row))) continue;
		out.push(row);
		seen.add(key(row));
	}
	out.sort((a, b) => (a.date + a.time + a.channel).localeCompare(b.date + b.time + b.channel));
	return out;
}

/** Read calendar.csv lines (no header) into row objects. */
function rowsFromCsv(text) {
	return text.trim().split('\n').slice(1).map(parseRow).filter(Boolean);
}

function rowsToCsv(rows) {
	return (
		'Date,Time,Channel,Post,Asset\n' +
		rows.map((r) => [r.date, r.time, r.channel, r.slug, r.asset].join(',')).join('\n') +
		'\n'
	);
}

module.exports = {
	SOCIAL_POSTS_PER_BATCH,
	STORY_CHANNEL,
	extraStoryRows,
	mergeStoryDensity,
	rowsFromCsv,
	rowsToCsv,
	parseRow,
};
