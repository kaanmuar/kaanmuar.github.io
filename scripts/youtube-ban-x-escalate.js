#!/usr/bin/env node
/* #5047 Headless X escalate for terminated QA-lab URL Review via Buffer GraphQL.
   BUFFER_API_KEY=… node scripts/youtube-ban-x-escalate.js [--dry-run]
   Posts a 2-tweet thread to the twitter (qalaburlreview) channel with mode shareNow. */

const API = 'https://api.buffer.com';

const TWEET1 =
	'Hi @TeamYouTube — QA-lab URL Review (youtube.com/channel/UCf-yFKiAHooXPsRsCXFKBjg) terminated for Spam/Deceptive Practices; Dec 5 appeal rejected. Educational software QA (CSP/HSTS/SEO/a11y); links only to our own tool. Please escalate for a human false-positive review.';
const TWEET2 =
	'Likely false positive: our brand includes "URL Review" & Shorts analyze public bank/gov/edu domains as educational audit examples (never login/phishing pages). Zero bots, malware, or scraped content. Could a human specialist please take a second look?';

async function gql(query, variables) {
	const res = await fetch(API, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: 'Bearer ' + process.env.BUFFER_API_KEY,
		},
		body: JSON.stringify({ query, variables }),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.errors) {
		throw new Error('Buffer ' + res.status + ': ' + JSON.stringify(json.errors || json).slice(0, 500));
	}
	return json.data;
}

async function twitterChannels() {
	const orgs = process.env.BUFFER_ORG_ID
		? [{ id: process.env.BUFFER_ORG_ID }]
		: (await gql('query { account { organizations { id } } }')).account.organizations;
	const out = [];
	for (const org of orgs) {
		const data = await gql(
			'query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name service isQueuePaused } }',
			{ o: org.id }
		);
		out.push(...data.channels.filter((c) => c.service === 'twitter'));
	}
	return out;
}

async function main() {
	const dry = process.argv.includes('--dry-run');
	if (!process.env.BUFFER_API_KEY) throw new Error('BUFFER_API_KEY is not set');
	if (TWEET1.length > 280) throw new Error('tweet1 over 280: ' + TWEET1.length);
	if (TWEET2.length > 280) throw new Error('tweet2 over 280: ' + TWEET2.length);

	const channels = await twitterChannels();
	const preferred =
		channels.find((c) => /qalaburlreview/i.test(c.name || '')) || channels.find((c) => !c.isQueuePaused) || channels[0];
	if (!preferred) throw new Error('no twitter channel on Buffer account');
	console.log(
		JSON.stringify(
			{
				dry,
				channel: { id: preferred.id, name: preferred.name, paused: preferred.isQueuePaused },
				tweet1Chars: TWEET1.length,
				tweet2Chars: TWEET2.length,
			},
			null,
			2
		)
	);
	if (dry) {
		console.log('dry-run: would shareNow thread on', preferred.id);
		return;
	}

	const input = {
		channelId: preferred.id,
		schedulingType: 'automatic',
		mode: 'shareNow',
		text: TWEET1,
		assets: [],
		metadata: {
			twitter: {
				thread: [
					{ text: TWEET1, assets: [] },
					{ text: TWEET2, assets: [] },
				],
			},
		},
	};
	const r = (
		await gql(
			'mutation($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id status dueAt sentAt externalLink text } } ... on MutationError { message } } }',
			{ input }
		)
	).createPost;
	if (!r.post) throw new Error(r.message || JSON.stringify(r));
	console.log(JSON.stringify({ ok: true, post: r.post }, null, 2));
}

main().catch((err) => {
	console.error(err.message || err);
	process.exit(1);
});
