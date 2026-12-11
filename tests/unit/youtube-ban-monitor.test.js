const test = require('node:test');
const assert = require('node:assert/strict');
const Monitor = require('../../scripts/youtube-ban-monitor');

test('classifyTeamText maps TeamYouTube intents', () => {
	assert.equal(Monitor.classifyTeamText('Please follow us so we can DM you'), 'follow_invite');
	assert.equal(Monitor.classifyTeamText('Your appeal was denied. The decision is final.'), 'decision_final');
	assert.equal(Monitor.classifyTeamText('Can you explain what kind of videos you posted?'), 'info_request');
	assert.equal(Monitor.classifyTeamText('Good news — your channel has been restored.'), 'restored');
	assert.equal(Monitor.classifyTeamText('We are looking into this and will escalate.'), 'looking');
});

test('planActions fires follow-ack and urgent human on new replies', () => {
	const state = Monitor.freshState();
	state.lastReplyCount = 1;
	const { actions, nextStatus } = Monitor.planActions(state, {
		tweet: { replies: 2 },
		youtube: { alive: false },
		teamTexts: ['Please follow us to continue via DM'],
	});
	assert.equal(nextStatus, 'watching');
	assert.ok(actions.some((a) => a.type === 'new_replies'));
	assert.ok(actions.some((a) => a.type === 'buffer_follow_ack'));
});

test('planActions posts final follow-up once on decision_final', () => {
	const state = Monitor.freshState();
	state.lastReplyCount = 1;
	const { actions } = Monitor.planActions(state, {
		tweet: { replies: 3 },
		youtube: { alive: false },
		teamTexts: ['The decision is final.'],
	});
	assert.ok(actions.some((a) => a.type === 'buffer_final_followup'));
});

test('planActions marks restored when YouTube is alive', () => {
	const state = Monitor.freshState();
	const { actions, nextStatus } = Monitor.planActions(state, {
		tweet: { replies: 1 },
		youtube: { alive: true, source: 'data-api' },
		teamTexts: [],
	});
	assert.equal(nextStatus, 'restored');
	assert.ok(actions.some((a) => a.type === 'restored'));
});

test('planActions is idle when already stopped', () => {
	const state = Monitor.freshState();
	state.status = 'stopped';
	const { actions, nextStatus } = Monitor.planActions(state, {
		tweet: { replies: 9 },
		youtube: { alive: true },
	});
	assert.equal(nextStatus, 'stopped');
	assert.deepEqual(actions, []);
});
