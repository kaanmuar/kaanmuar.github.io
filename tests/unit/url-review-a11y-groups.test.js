const test = require('node:test');
const assert = require('node:assert/strict');
const groups = require('../../functions/url-review-a11y-groups');

test('locatorKey prefers CSS selector over role and name', () => {
	assert.equal(groups.locatorKey({ selector: '.btn', role: 'button', name: 'Go' }), 'css:.btn');
	assert.equal(groups.locatorKey({ selector: '', role: 'link', name: 'Home' }), 'role:link|name:Home');
});

test('maxImpact keeps the stronger axe impact label', () => {
	assert.equal(groups.maxImpact('minor', 'serious'), 'serious');
	assert.equal(groups.maxImpact('critical', 'moderate'), 'critical');
});

test('groupA11yHits collapses duplicate selectors and keeps sample nodes', () => {
	const hit = (page, selector) => ({
		ruleId: 'link-name',
		impact: 'serious',
		page,
		selector,
		role: '',
		name: '',
		help: 'Links must have discernible text',
	});
	const out = groups.groupA11yHits([
		hit('/', 'a.icon'),
		hit('/', 'a.icon'),
		hit('/about', 'a.icon'),
		hit('/contact', 'a.social'),
	]);
	assert.equal(out.length, 2);
	const icon = out.find((row) => row.selector === 'a.icon');
	const social = out.find((row) => row.selector === 'a.social');
	assert.equal(icon.count, 3);
	assert.deepEqual(icon.pages, ['/', '/about']);
	assert.equal(icon.impact, 'serious');
	assert.ok(icon.samples.includes('a.icon'));
	assert.equal(social.count, 1);
});

test('group severity is the max of members when impacts differ', () => {
	const out = groups.groupA11yHits([
		{ ruleId: 'color-contrast', impact: 'minor', page: '/', selector: '.muted', role: '', name: '' },
		{ ruleId: 'color-contrast', impact: 'serious', page: '/', selector: '.muted', role: '', name: '' },
	]);
	assert.equal(out.length, 1);
	assert.equal(out[0].impact, 'serious');
	assert.equal(out[0].count, 2);
});

test('hitsFromAxePages expands legacy targets into ticket-sized groups', () => {
	const pages = [
		{
			path: '/',
			violations: [
				{
					id: 'color-contrast',
					impact: 'serious',
					help: 'Contrast',
					nodes: 6,
					targets: ['.hero p', '.footer a'],
				},
			],
		},
	];
	const grouped = groups.groupAxePages(pages);
	assert.equal(grouped.length, 2);
	assert.deepEqual(
		grouped.map((row) => [row.selector, row.count]),
		[
			['.hero p', 5],
			['.footer a', 1],
		]
	);
});

test('findingKey stays stable for a single locator and suffixes when split', () => {
	assert.equal(groups.findingKey('link-name', 'css:a.icon', 1), 'ax-link-name');
	assert.equal(groups.findingKey('link-name', 'css:a.icon', 2), 'ax-link-name--css-a-icon');
});