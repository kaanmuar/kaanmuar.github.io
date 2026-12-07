const test = require('node:test');
const assert = require('node:assert/strict');

const pay = require('../../functions/url-review-payment-scripts');
const { EN, render } = require('../../functions/url-review-findings-en');

const HOME = `<!doctype html><html><head><title>Shop</title></head><body>
<nav>
  <a href="/products">Products</a>
  <a href="/cart?session=abc123#top">Your basket</a>
  <a href="/checkout">Go</a>
  <a href="/cart/add?id=9">Add to cart</a>
  <a href="/zahlung-info" aria-label="Zahlung">Info</a>
  <a href="https://www.paypal.com/checkout">PayPal</a>
  <a href="/blog/display-tips">Display tips</a>
  <a href="/img/cart.png">cart icon</a>
</nav></body></html>`;

const CHECKOUT = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="script-src 'self' js.stripe.com https://*.googletagmanager.com evil-stats.example">
<script src="/assets/app.js?v=2"></script>
<script src="https://cdn.shop.example/bundle.js"></script>
<script src="https://js.stripe.com/v3/?key=pk_live_secret"></script>
<script src="https://www.googletagmanager.com/gtm.js?id=GTM-X1"></script>
<script src="https://cdn.unknown-cdn.example/widget.js?token=s3cr3t" integrity="sha384-abc" crossorigin="anonymous"></script>
<script src="https://evil-stats.example/s.js"></script>
<!-- <script src="https://commented.example/x.js"></script> -->
</head><body>
<form id="pay"><input name="cardnumber" onchange="window.c = this.value"></form>
<script>document.title = "Checkout";</script>
</body></html>`;

function collector() {
	const rows = [];
	const add = (category, status, severity, key, title, evidence, fix, meta) =>
		rows.push({ category, status, severity, key, title, evidence, fix, meta });
	return Object.assign(rows, { add });
}

test('candidates: same-site cart and checkout links by path or text, without queries, actions or files', () => {
	const picked = pay.candidates({ url: 'https://shop.example/', html: HOME, pages: [] });
	assert.deepEqual(
		picked.map((item) => item.url),
		['https://shop.example/cart', 'https://shop.example/checkout', 'https://shop.example/zahlung-info']
	);
	assert.ok(picked.every((item) => !item.self));
	assert.ok(picked.length <= pay.MAX_PAGES);
});

test('candidates: the start page counts when it embeds a card-form provider, and crawled provider pages come next', () => {
	const html = '<html><body><iframe src="https://js.stripe.com/v3/elements-inner.html"></iframe></body></html>';
	const picked = pay.candidates({
		url: 'https://shop.example/',
		html,
		pages: [
			{ url: 'https://shop.example/about', inspect: { scriptUrls: [] } },
			{
				url: 'https://shop.example/donate',
				inspect: { scriptUrls: ['https://www.paypalobjects.com/api/checkout.js'] },
			},
			{ url: 'https://shop.example/warenkorb', inspect: { scriptUrls: [] } },
		],
	});
	assert.deepEqual(
		picked.map((item) => [item.path, item.self]),
		[
			['/', true],
			['/donate', false],
			['/warenkorb', false],
		]
	);
});

test('candidates: pay-per-view, payroll and a bare "pay" are not payment pages; whole payment words are', () => {
	const html =
		'<a href="/pay-per-view">Watch</a><a href="/payroll">Payroll</a><a href="/pay">Pay</a><a href="/learn">Pay now</a>' +
		'<a href="/pagamentos">x</a><a href="/mi-carrito">y</a><a href="/payments">z</a>';
	assert.deepEqual(
		pay.candidates({ url: 'https://shop.example/', html, pages: [] }).map((item) => item.path),
		['/pagamentos', '/mi-carrito', '/payments']
	);
});

test('candidates: a site with no payment words or providers yields nothing', () => {
	const html = '<a href="/about">About</a><a href="/display">Display</a><a href="/paypal-guide">Guide</a>';
	assert.deepEqual(pay.candidates({ url: 'https://blog.example/', html, pages: [] }), []);
});

test('inventory: third-party hosts only, with SRI, CSP state, known kind and skimming flag', () => {
	const page = pay.inventory({ url: 'https://shop.example/checkout', html: CHECKOUT, csp: '', status: 200 });
	assert.equal(page.path, '/checkout');
	assert.equal(page.own, 2, 'same-site and subdomain scripts are first-party');
	assert.deepEqual(page.providers, ['Stripe']);
	assert.equal(page.fieldReaders, true);
	const byHost = Object.fromEntries(page.scripts.map((row) => [row.host, row]));
	assert.deepEqual(Object.keys(byHost).sort(), [
		'cdn.unknown-cdn.example',
		'evil-stats.example',
		'js.stripe.com',
		'www.googletagmanager.com',
	]);
	assert.equal(byHost['js.stripe.com'].csp, 'listed');
	assert.equal(byHost['js.stripe.com'].known, 'payment');
	assert.equal(byHost['www.googletagmanager.com'].csp, 'listed');
	assert.equal(byHost['www.googletagmanager.com'].known, 'analytics');
	assert.equal(byHost['cdn.unknown-cdn.example'].sri, 1);
	assert.equal(byHost['cdn.unknown-cdn.example'].csp, 'refused');
	assert.equal(byHost['evil-stats.example'].csp, 'listed');
	assert.equal(byHost['evil-stats.example'].skim, true);
	assert.equal(byHost['js.stripe.com'].skim, false);
	assert.equal(byHost['cdn.unknown-cdn.example'].skim, false, 'a pinned script never counts');
	assert.ok(!JSON.stringify(page).includes('?'), 'no query strings in the inventory');
	assert.ok(!/secret|s3cr3t|GTM-X1|commented/.test(JSON.stringify(page)));
});

test('cspState: none, open, listed, nonce and refused', () => {
	const tag = { integrity: '', nonce: false };
	assert.equal(pay.cspState([], 'a.example', tag), 'none');
	assert.equal(pay.cspState([["'self'", 'https:']], 'a.example', tag), 'open');
	assert.equal(pay.cspState([['https://*.example']], 'a.example', tag), 'listed');
	assert.equal(pay.cspState([["'self'"]], 'a.example', tag), 'refused');
	assert.equal(
		pay.cspState([["'nonce-abcdefgh12'", "'strict-dynamic'", 'https:']], 'a.example', { integrity: '', nonce: true }),
		'nonce'
	);
	assert.equal(pay.cspState([["'nonce-abcdefgh12'", "'strict-dynamic'", 'https:']], 'a.example', tag), 'refused');
	assert.equal(pay.cspState([["'sha384-abc'"]], 'a.example', { integrity: 'sha384-abc', nonce: false }), 'nonce');
	assert.equal(pay.cspState([['https:'], ["'self'"]], 'a.example', tag), 'refused', 'the strictest policy wins');
});

test('readsFields: inline handlers and listeners that read values count; plain inline code does not', () => {
	const read = (html) => pay.readsFields(pay.scan(html));
	assert.equal(read('<input onblur="send(this.value)">'), true);
	assert.equal(
		read(
			'<script>document.querySelector("#cc").addEventListener("change", function (e) { x = e.target.value; });</script>'
		),
		true
	);
	assert.equal(read('<script>form.onsubmit = function () { return new FormData(form); };</script>'), true);
	assert.equal(read('<script>var v = el.value;</script>'), false, 'a value read without a field handler');
	assert.equal(read('<button onclick="toggle()">Menu</button>'), false);
});

test('scan: quoted ">" in attributes, comments and script bodies do not break the tag walk', () => {
	const found = pay.scan(
		'<script src="https://a.example/x.js" data-x="a>b"></script><!-- <script src="https://b.example/y.js"></script> -->' +
			'<script>var s = "<script src=\\"https://c.example/z.js\\">";</script><a href="/cart" title="Cart">c</a>'
	);
	assert.deepEqual(
		found.scripts.map((tag) => tag.src),
		['https://a.example/x.js']
	);
	assert.equal(found.inline.length, 1);
	assert.equal(found.anchors[0].href, '/cart');
});

test('scan stays linear on hostile markup', () => {
	const big = '<a '.repeat(20000) + '<script src="' + 'x'.repeat(50000) + '<a href="' + '"'.repeat(1);
	const started = Date.now();
	pay.scan(big);
	pay.candidates({ url: 'https://shop.example/', html: big, pages: [] });
	assert.ok(Date.now() - started < 2000);
});

test('look: one GET per candidate, robots and off-site redirects respected, start page not refetched', async () => {
	const asked = [];
	const result = await pay.look({
		url: 'https://shop.example/',
		html: HOME + '<script src="https://js.stripe.com/v3/"></script>',
		csp: "script-src 'self' https:",
		pages: [],
		allowed: (url) => !url.endsWith('/checkout'),
		fetch: async (url) => {
			asked.push(url);
			if (url.endsWith('/cart')) return { url: 'https://login.other.example/', status: 200, body: '<html></html>' };
			return { url, status: 200, body: CHECKOUT, csp: '', html: true };
		},
	});
	assert.deepEqual(asked, ['https://shop.example/cart']);
	assert.equal(result.candidates, 3);
	assert.deepEqual(
		result.pages.map((page) => page.path),
		['/']
	);
	assert.equal(result.pages[0].scripts[0].csp, 'open');
});

test('look: returns null with no payment page, counts failed fetches, and stops on STOPPED', async () => {
	assert.equal(await pay.look({ url: 'https://blog.example/', html: '<a href="/about">About</a>', pages: [] }), null);
	const failed = await pay.look({
		url: 'https://shop.example/',
		html: '<a href="/checkout">Checkout</a>',
		pages: [],
		fetch: async () => ({ url: 'https://shop.example/checkout', status: 404, body: 'gone' }),
	});
	assert.deepEqual(failed, { pages: [], candidates: 1, failed: 1 });
	await assert.rejects(
		pay.look({
			url: 'https://shop.example/',
			html: '<a href="/checkout">Checkout</a>',
			pages: [],
			fetch: async () => {
				const error = new Error('stopped');
				error.code = 'STOPPED';
				throw error;
			},
		}),
		/stopped/
	);
});

test('findings: a skimming indicator is a medium (watch) risk with hosts only and the not-a-PCI-assessment line', () => {
	const page = pay.inventory({ url: 'https://shop.example/checkout', html: CHECKOUT, status: 200 });
	const rows = collector();
	const sum = pay.findings({ pages: [page] }, rows.add);
	assert.equal(rows.length, 1);
	const row = rows[0];
	assert.equal(row.key, 'sec-payment-scripts');
	assert.equal(row.status, 'risk');
	assert.equal(row.severity, 'medium');
	assert.deepEqual(sum.skim, ['evil-stats.example']);
	const text = render(EN, row.evidence);
	assert.match(text, /Payment pages read: \/checkout\./);
	assert.match(text, /Third-party scripts: 4 from 4 hosts/);
	assert.match(text, /Skimming indicators: 1\./);
	assert.match(text, /evil-stats\.example/);
	assert.match(text, /not a PCI assessment/);
	assert.match(text, /were not read/);
	assert.ok(!/https?:\/\/|\?/.test(text), 'no full addresses or query strings: ' + text);
	assert.match(render(EN, row.title), /1 unknown script host/);
	assert.match(render(EN, row.fix), /6\.4\.3/);
});

test('skimming flag needs a bare unknown script, no CSP block, and inline code reading field values', () => {
	const reader = '<input onchange="x = this.value">';
	const flag = (script, csp, extra) =>
		pay.inventory({
			url: 'https://shop.example/cart',
			html: script + (extra === undefined ? reader : extra),
			csp,
			status: 200,
		}).scripts[0].skim;
	const bare = '<script src="https://odd.example/a.js"></script>';
	assert.equal(flag(bare, ''), true);
	assert.equal(flag(bare, "script-src 'self' odd.example"), true, 'CSP allows the unknown host, so it is not blocked');
	assert.equal(flag(bare, "script-src 'self'"), false, 'CSP blocks the host');
	assert.equal(
		flag('<script src="https://odd.example/a.js" integrity="sha384-abc" crossorigin="anonymous"></script>', ''),
		false
	);
	assert.equal(flag(bare, '', '<button onclick="menu()">m</button>'), false, 'no field reads');
	assert.equal(flag('<script src="https://js.stripe.com/v3/"></script>', ''), false, 'known host');
});

test('findings: bare scripts from unknown hosts are medium, bare known hosts low, pinned pass, none pass', () => {
	const run = (html, csp) => {
		const rows = collector();
		pay.findings({ pages: [pay.inventory({ url: 'https://shop.example/cart', html, csp, status: 200 })] }, rows.add);
		return rows[0];
	};
	const unknown = run('<script src="https://cdn.other.example/a.js"></script>');
	assert.deepEqual([unknown.status, unknown.severity], ['risk', 'medium']);
	assert.match(render(EN, unknown.title), /^1 third-party script on payment pages has no integrity hash/);
	const known = run('<script src="https://js.stripe.com/v3/"></script>');
	assert.deepEqual([known.status, known.severity], ['risk', 'low']);
	const pinned = run('<script src="https://js.stripe.com/v3/"></script>', "script-src 'self' js.stripe.com");
	assert.deepEqual([pinned.status, pinned.severity, pinned.fix], ['pass', 'info', '']);
	assert.match(render(EN, pinned.title), /pinned or limited by CSP/);
	const none = run('<script src="/app.js"></script>');
	assert.equal(none.status, 'pass');
	assert.match(render(EN, none.evidence), /They load no third-party scripts\./);
	const empty = collector();
	assert.equal(pay.findings(null, empty.add), null);
	assert.equal(empty.length, 0);
});

test('line: one English progress note', () => {
	const page = pay.inventory({ url: 'https://shop.example/checkout', html: CHECKOUT, status: 200 });
	assert.equal(
		pay.line({ pages: [page] }),
		'Read 1 payment page (/checkout): 4 third-party scripts from 4 hosts, 1 with skimming indicators.'
	);
	assert.equal(pay.line(null), '');
});

test('every message the module sends has an English template', () => {
	[
		'sec-payment-scripts.title_one',
		'sec-payment-scripts.skim.title_other',
		'sec-payment-scripts.pass.title',
		'sec-payment-scripts.none.title',
		'sec-payment-scripts.evidence',
		'sec-payment-scripts.evidenceNone',
		'sec-payment-scripts.skim',
		'sec-payment-scripts.unseen',
		'sec-payment-scripts.notPci',
		'sec-payment-scripts.fix',
	].forEach((key) => assert.ok(EN[key], key));
});
