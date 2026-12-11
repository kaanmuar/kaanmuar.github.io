const test = require('node:test');
const assert = require('node:assert/strict');

const subdomains = require('../../functions/url-review-subdomains');
const { say, english } = require('../../functions/url-review-findings-en');

const NX = { status: 3, answers: [] };

// A fake resolver: records['name TYPE'] is the answer list (status 0); a name it lacks is NXDOMAIN.
function resolver(records, asked) {
	return async (name, type) => {
		if (asked) asked.push(name + ' ' + type);
		const row = records[name + ' ' + type];
		if (row === 'servfail') return { status: 2, answers: [] };
		if (row) return { status: 0, answers: row };
		const exists = Object.keys(records).some((key) => key.split(' ')[0] === name);
		return exists ? { status: 0, answers: [] } : NX;
	};
}

// A fake fetch for the CT logs: crt.sh answers with body; CertSpotter with spotter (or 404).
function ctFetch(body, spotter, calls) {
	return async (address, init) => {
		if (calls) calls.push({ address, init });
		if (address.startsWith('https://crt.sh/'))
			return body == null
				? { ok: false, status: 404, text: async () => '' }
				: { ok: true, status: 200, text: async () => body };
		if (spotter != null) return { ok: true, status: 200, text: async () => spotter };
		return { ok: false, status: 404, text: async () => '' };
	};
}

const crt = (...rows) =>
	JSON.stringify(rows.map((name_value, id) => ({ id, issuer_name: "C=US, O=Let's Encrypt", name_value })));

test.beforeEach(() => subdomains._cache.clear());

test('CT names are the hosts under the domain, wildcards trimmed, other names and mailboxes left out (#4748)', () => {
	const text = crt(
		'example.com\nwww.example.com',
		'*.shop.example.com',
		'admin@example.com',
		'Blog.Example.com.',
		'example.com.evil.test',
		'notexample.com',
		'bad_name.example.com'
	);
	assert.deepEqual(subdomains.namesFromCt(text, 'example.com').sort(), [
		'blog.example.com',
		'shop.example.com',
		'www.example.com',
	]);
	const cut = text.slice(0, text.indexOf('admin@'));
	assert.deepEqual(
		subdomains.namesFromCt(cut, 'example.com').sort(),
		['shop.example.com', 'www.example.com'],
		'a cut reply keeps the names before the cut'
	);
});

test('the names asked are capped, nearest the domain first (#4748)', () => {
	const names = ['a.b.c.example.com', 'zz.example.com', 'www.example.com', 'shop.example.com', 'x.y.example.com'];
	assert.deepEqual(subdomains.pickNames(names, 3), ['zz.example.com', 'www.example.com', 'shop.example.com']);
	assert.equal(
		subdomains.pickNames(
			Array.from({ length: 80 }, (v, i) => 'n' + i + '.example.com'),
			30
		).length,
		30
	);
	assert.equal(subdomains.LIMITS.names, 30);
});

test('the provider table names the service behind a CNAME target (#4748)', () => {
	const id = (target) => (subdomains.provider(target) || {}).id || '';
	assert.equal(id('acme.github.io.'), 'github-pages');
	assert.equal(id('acme.herokuapp.com'), 'heroku');
	assert.equal(id('bucket.s3.amazonaws.com'), 'aws-s3');
	assert.equal(id('bucket.s3-website-eu-west-1.amazonaws.com'), 'aws-s3');
	assert.equal(id('env.eu-west-1.elasticbeanstalk.com'), 'aws-beanstalk');
	assert.equal(id('acme.azurewebsites.net'), 'azure');
	assert.equal(id('shops.myshopify.com'), 'shopify');
	assert.equal(id('acme.global.ssl.fastly.net'), 'fastly');
	assert.equal(id('acme.netlify.app'), 'netlify');
	assert.equal(id('acme.surge.sh'), 'surge');
	assert.equal(id('github.io.evil.test'), '');
	assert.equal(id('cdn.example.net'), '');
	for (const item of subdomains.PROVIDERS)
		assert.ok(item.nx || item.body || item.id === 'netlify', item.id + ' has a signal');
});

const RECORDS = {
	'www.example.com CNAME': ['example.com.'],
	'example.com A': ['93.184.216.34'],
	'shop.example.com CNAME': ['old-shop.myshopify.com.'],
	'old-shop.myshopify.com A': ['23.227.38.65'],
	'blog.example.com CNAME': ['gone-blog.azurewebsites.net.'],
	'docs.example.com CNAME': ['acme.github.io.'],
	'acme.github.io A': ['185.199.108.153'],
	'legacy.example.com CNAME': ['cdn.deadvendor.example.'],
	'old.example.com CNAME': ['abc123.herokudns.com.'],
	'api.example.com A': ['93.184.216.35'],
};
const NAMES = crt(
	'www.example.com',
	'shop.example.com',
	'blog.example.com',
	'docs.example.com',
	'legacy.example.com',
	'old.example.com',
	'api.example.com',
	'gone.example.com'
);

test('dangling CNAMEs are found over DNS, and the claimable ones are marked (#4748)', async () => {
	const pages = [];
	const result = await subdomains.find('www.example.com', {
		doh: resolver(RECORDS),
		fetch: ctFetch(NAMES),
		fetchPage: async (address) => {
			pages.push(address);
			if (address === 'http://shop.example.com/')
				return { status: 404, body: '<h1>Sorry, this shop is currently unavailable.</h1>' };
			return { status: 200, body: '<h1>Docs</h1>' };
		},
	});
	assert.equal(result.domain, 'example.com');
	assert.equal(result.source, 'crt.sh');
	assert.equal(result.listed, 8);
	assert.equal(result.checked, 8);
	assert.equal(result.aliases, 5, 'www points inside the site, api and gone are no alias');
	assert.equal(result.partial, false);
	assert.deepEqual(
		result.rows.map((row) => [row.name, row.claim]),
		[
			['blog.example.com', 'nx'],
			['legacy.example.com', 'unregistered'],
			['shop.example.com', 'unclaimed'],
			['old.example.com', null],
		]
	);
	assert.equal(result.takeover, 3);
	assert.equal(result.found, 4);
	assert.equal(result.rows[1].domain, 'deadvendor.example');
	assert.deepEqual(
		pages.sort(),
		['http://docs.example.com/', 'http://shop.example.com/'],
		'one plain GET per subdomain on a service with a fingerprint'
	);
});

test('no page is opened for a subdomain whose target answers a private address (#4748)', async () => {
	const pages = [];
	const result = await subdomains.find('example.com', {
		doh: resolver({ 'shop.example.com CNAME': ['x.myshopify.com.'], 'x.myshopify.com A': ['10.0.0.5'] }),
		fetch: ctFetch(crt('shop.example.com')),
		fetchPage: async (address) => {
			pages.push(address);
			return { status: 404, body: 'Sorry, this shop is currently unavailable' };
		},
	});
	assert.deepEqual(pages, []);
	assert.equal(result.found, 0);
});

test('the concurrency and the name cap bound the DNS questions (#4748)', async () => {
	let open = 0;
	let peak = 0;
	const asked = [];
	const many = crt(...Array.from({ length: 60 }, (v, i) => 'n' + i + '.example.com'));
	const result = await subdomains.find('example.com', {
		doh: async (name, type) => {
			asked.push(name + ' ' + type);
			open += 1;
			peak = Math.max(peak, open);
			await new Promise((resolve) => setTimeout(resolve, 2));
			open -= 1;
			return NX;
		},
		fetch: ctFetch(many),
	});
	assert.equal(result.listed, 60);
	assert.equal(result.checked, 30);
	assert.ok(asked.length <= 30, 'a name that is gone costs one question');
	assert.ok(peak <= subdomains.LIMITS.concurrency, 'peak ' + peak);
});

test('an unavailable CT source skips the check, and the miss is cached for a while (#4748)', async () => {
	const calls = [];
	const deps = { doh: resolver({}), fetch: ctFetch(null, null, calls) };
	assert.deepEqual(await subdomains.find('example.com', deps), {
		domain: 'example.com',
		skipped: 'source unavailable',
	});
	assert.deepEqual(await subdomains.find('example.com', deps), {
		domain: 'example.com',
		skipped: 'source unavailable',
	});
	assert.equal(calls.length, 1, 'the second review reads the cached miss');
	const html = {
		doh: resolver({}),
		fetch: async () => ({ ok: true, status: 200, text: async () => '<html>busy</html>' }),
	};
	subdomains._cache.clear();
	assert.equal(
		(await subdomains.find('example.com', html)).skipped,
		'source unavailable',
		'an HTML error page is no CT reply'
	);
});

test('CertSpotter answers when crt.sh fails and a key is set (#4748)', async () => {
	const calls = [];
	const spotter = JSON.stringify([{ id: '1', dns_names: ['example.com', 'www.example.com', 'mail.example.com'] }]);
	const result = await subdomains.find('example.com', {
		doh: resolver({}),
		fetch: ctFetch(null, spotter, calls),
		certspotterKey: 'k',
	});
	assert.equal(result.source, 'CertSpotter');
	assert.equal(result.listed, 2);
	assert.equal(calls[1].init.headers.authorization, 'Bearer k');
	assert.match(calls[0].address, /^https:\/\/crt\.sh\/\?q=%25\.example\.com&output=json/);
});

test('a CT reply past the byte cap is cut, keeps its names and marks the result partial (#4748)', async () => {
	const big = crt(...Array.from({ length: 400 }, (v, i) => 'host' + i + '.example.com'));
	const bytes = Buffer.from(big);
	const stream = new ReadableStream({
		start(controller) {
			for (let at = 0; at < bytes.length; at += 1000) controller.enqueue(bytes.subarray(at, at + 1000));
			controller.close();
		},
	});
	const result = await subdomains.find(
		'example.com',
		{ doh: resolver({}), fetch: async () => ({ ok: true, status: 200, body: stream }) },
		{ ctBytes: 4000 }
	);
	assert.ok(result.listed > 10 && result.listed < 400, 'listed ' + result.listed);
	assert.equal(result.partial, true);
});

test('a site on a shared hosting domain or an IP address is not checked (#4748)', async () => {
	const deps = { doh: resolver({}), fetch: ctFetch(crt()) };
	assert.match((await subdomains.find('acme.github.io', deps)).skipped, /shared hosting/);
	assert.match((await subdomains.find('93.184.216.34', deps)).skipped, /not a registered domain/);
});

function collect() {
	const found = [];
	const add = (area, verdict, severity, key, title, evidence, fix, opts) =>
		found.push({
			area,
			verdict,
			severity,
			key,
			title: english(title),
			evidence: english(evidence),
			fix: english(fix),
			opts,
		});
	return { found, add };
}

test('a claimable subdomain is a high finding that says to remove the record or reclaim the service (#4748)', () => {
	const { found, add } = collect();
	subdomains.checks(
		{
			domain: 'example.com',
			listed: 8,
			checked: 8,
			found: 3,
			takeover: 2,
			rows: [
				{ name: 'blog.example.com', target: 'gone-blog.azurewebsites.net', provider: 'azure', nx: true, claim: 'nx' },
				{
					name: 'shop.example.com',
					target: 'old-shop.myshopify.com',
					provider: 'shopify',
					nx: false,
					claim: 'unclaimed',
				},
				{ name: 'old.example.com', target: 'abc123.herokudns.com', provider: 'heroku', nx: true, claim: null },
			],
		},
		add,
		say
	);
	assert.equal(found.length, 2);
	const [high, medium] = found;
	assert.equal(high.key, 'sec-subdomain-takeover');
	assert.equal(high.verdict, 'fail');
	assert.equal(high.severity, 'high');
	assert.equal(high.title, '2 subdomains of yours can be taken over');
	assert.match(
		high.evidence,
		/blog\.example\.com → gone-blog\.azurewebsites\.net \(the Microsoft Azure name is free for anyone to claim\)/
	);
	assert.match(high.evidence, /Shopify answers that nothing is set up there/);
	assert.match(high.fix, /Remove the DNS record/);
	assert.match(high.fix, /reclaim the service/);
	assert.equal(medium.key, 'sec-subdomain-dangling');
	assert.equal(medium.severity, 'medium');
	assert.equal(medium.title, 'A subdomain of yours points at a name that no longer exists');
});

test('a clean run passes; a skipped or partial run says nothing (#4748)', () => {
	let out = collect();
	subdomains.checks({ domain: 'example.com', listed: 4, checked: 4, found: 0, rows: [] }, out.add, say);
	assert.equal(out.found.length, 1);
	assert.equal(out.found[0].verdict, 'pass');
	assert.equal(
		out.found[0].evidence,
		'4 subdomains of example.com from public certificate logs were checked over DNS for aliases to deleted or unclaimed services.'
	);
	out = collect();
	subdomains.checks({ domain: 'example.com', skipped: 'source unavailable' }, out.add, say);
	subdomains.checks({ domain: 'example.com', listed: 4, checked: 2, partial: true, found: 0, rows: [] }, out.add, say);
	subdomains.checks(null, out.add, say);
	assert.equal(out.found.length, 0);
	assert.match(
		subdomains.summary({ domain: 'example.com', skipped: 'source unavailable' }),
		/not checked: source unavailable/
	);
});

test('the takeover copy is in all six review languages (#4748)', () => {
	const fs = require('node:fs');
	const vm = require('node:vm');
	const path = require('node:path');
	for (const lang of ['es', 'pt', 'de', 'fr', 'it']) {
		const sandbox = { window: {}, document: { documentElement: { lang }, querySelectorAll: () => [] } };
		vm.runInNewContext(
			fs.readFileSync(path.join(__dirname, '../../js/qa-review-findings-copy.' + lang + '.js'), 'utf8'),
			sandbox
		);
		const copy = sandbox.window.QAReviewFindingsCopy;
		const line = copy.line(say('sec-subdomain.takeover.fix'), '');
		assert.ok(line && line !== english(say('sec-subdomain.takeover.fix')), lang + ' takeover fix is translated');
		assert.match(line, /CNAME/, lang);
	}
});
