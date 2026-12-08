#!/usr/bin/env node
/* Print or pick a blow-push reply from the campaign reply bank (#4879).
   For Engagement scout / Jarvis: paste into Approve edits when comments ask
   is-it-free / how-it-works / vs-Lighthouse.

   node scripts/blow-push-reply-bank.js
   node scripts/blow-push-reply-bank.js --lang es --topic is_it_free
   node scripts/blow-push-reply-bank.js --json
*/
'use strict';

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'blow-push', 'reply-bank.json');

const argv = process.argv.slice(2);
const value = (name) => {
	const i = argv.indexOf(name);
	return i > -1 ? argv[i + 1] : '';
};

function load() {
	return JSON.parse(fs.readFileSync(FILE, 'utf8'));
}

function pick(bank, lang, topic) {
	const pack = (bank.replies && bank.replies[lang]) || bank.replies.en;
	const list = (pack && pack[topic]) || [];
	if (!list.length) return '';
	return list[Math.floor(Math.random() * list.length)];
}

if (require.main === module) {
	const bank = load();
	if (argv.includes('--json')) {
		console.log(JSON.stringify(bank, null, 2));
		process.exit(0);
	}
	const lang = value('--lang') || 'en';
	const topic = value('--topic') || '';
	if (topic) {
		console.log(pick(bank, lang, topic));
		process.exit(0);
	}
	const pack = bank.replies[lang] || bank.replies.en;
	Object.keys(pack).forEach((key) => {
		console.log('## ' + key);
		pack[key].forEach((line, i) => console.log(i + 1 + '. ' + line));
		console.log('');
	});
}

module.exports = { load, pick, FILE };
