#!/usr/bin/env node
/* Build Gmail-safe HTML email signatures + a preview gallery (#5294).
   Usage: node designs/email-signatures/build.js
   Paste files land in designs/email-signatures/paste/<id>.html (fragment only). */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'brands.json'), 'utf8'));
const PASTE = path.join(ROOT, 'paste');
const OUT = path.join(ROOT, 'out');

fs.mkdirSync(PASTE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const { person, assetBase, brands } = DATA;

function esc(s) {
	return String(s || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** Nested-table signature Gmail keeps: inline styles, absolute HTTPS images, no CSS classes. */
function htmlSignature(brand) {
	const logoUrl = assetBase + '/' + brand.logo;
	const phone = person.phone;
	const phoneTel = person.phoneTel;
	const linkedin = person.linkedin;
	const draft =
		brand.status === 'draft'
			? `<tr><td style="padding:6px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.35;color:#b42318;">Draft brand — confirm logo, domain, and tagline before client use.</td></tr>`
			: '';

	return `<!-- ${esc(brand.gmailSignatureName)} · #5294 · paste into Gmail signature editor -->
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0;">
  <tr>
    <td valign="top" style="padding:0 14px 0 0;">
      <a href="${esc(brand.website)}" style="text-decoration:none;">
        <img src="${esc(logoUrl)}" width="64" height="64" alt="${esc(brand.logoAlt)}" style="display:block;border:0;outline:none;width:64px;height:64px;border-radius:10px;">
      </a>
    </td>
    <td valign="top" style="padding:0;border-left:2px solid ${esc(brand.accent)};padding-left:14px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.25;font-weight:700;color:${esc(brand.ink)};">${esc(person.name)}</td></tr>
        <tr><td style="padding-top:2px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.35;color:${esc(brand.muted)};">${esc(brand.title)} · ${esc(brand.name)}</td></tr>
        <tr><td style="padding-top:4px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.4;color:${esc(brand.ink)};">${esc(brand.tagline)}</td></tr>
        <tr><td style="padding-top:8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.55;color:${esc(brand.muted)};">
          <a href="mailto:${esc(brand.primaryEmail)}" style="color:${esc(brand.accent)};text-decoration:none;">${esc(brand.primaryEmail)}</a>
          &nbsp;·&nbsp;
          <a href="tel:${esc(phoneTel)}" style="color:${esc(brand.muted)};text-decoration:none;">${esc(phone)}</a>
        </td></tr>
        <tr><td style="padding-top:2px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.55;color:${esc(brand.muted)};">
          <a href="${esc(brand.website)}" style="color:${esc(brand.accent)};text-decoration:none;font-weight:600;">${esc(brand.websiteLabel)}</a>
          &nbsp;·&nbsp;
          <a href="${esc(linkedin)}" style="color:${esc(brand.muted)};text-decoration:none;">${esc(person.linkedinLabel)}</a>
          &nbsp;·&nbsp;${esc(person.location)}
        </td></tr>
        ${draft}
      </table>
    </td>
  </tr>
</table>`;
}

function plainSignature(brand) {
	const lines = [
		person.name,
		`${brand.title} · ${brand.name}`,
		brand.tagline,
		brand.primaryEmail,
		person.phone,
		brand.websiteLabel,
		person.linkedin,
		person.location,
	];
	if (brand.status === 'draft') lines.push('[DRAFT brand — pending lock]');
	return lines.join('\n');
}

const cards = [];

for (const brand of brands) {
	const html = htmlSignature(brand);
	const plain = plainSignature(brand);
	fs.writeFileSync(path.join(PASTE, brand.id + '.html'), html + '\n');
	fs.writeFileSync(path.join(PASTE, brand.id + '.txt'), plain + '\n');
	cards.push({ brand, html });
}

const gallery = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Email signatures · #5294</title>
<style>
  :root { color-scheme: light; --bg:#eef2f4; --paper:#fff; --ink:#1a2430; --muted:#4a5560; --line:#d5dce3; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, sans-serif; background: var(--bg); color: var(--ink); }
  header { padding: 28px 20px 8px; max-width: 920px; margin: 0 auto; }
  h1 { margin:0; font-size: 1.5rem; }
  .lede { color: var(--muted); margin: 8px 0 0; max-width: 42rem; line-height: 1.45; }
  .grid { max-width: 920px; margin: 0 auto; padding: 16px 20px 48px; display: grid; gap: 18px; }
  article { background: var(--paper); border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
  .meta { display:flex; flex-wrap:wrap; gap:8px 14px; align-items:baseline; margin-bottom: 14px; }
  .meta h2 { margin:0; font-size: 1.05rem; }
  .badge { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 2px 8px; border-radius: 999px; background:#d7ecee; color:#08545b; }
  .badge.draft { background:#fde8e6; color:#b42318; }
  .emails { font-size: 12px; color: var(--muted); }
  .sig { padding: 16px; background: #f7f8fa; border-radius: 10px; overflow-x: auto; }
  pre { margin: 12px 0 0; padding: 12px; background: #10161d; color: #e8eef2; border-radius: 10px; font-size: 11px; overflow: auto; max-height: 180px; }
  .howto { max-width: 920px; margin: 0 auto; padding: 0 20px 48px; }
  .howto ol { line-height: 1.55; color: var(--muted); }
  code { font-size: 0.92em; }
</style>
</head>
<body>
<header>
  <h1>Brand email signatures</h1>
  <p class="lede">Ticket <a href="https://github.com/kaanmuar/kaanmuar.github.io/issues/5294">#5294</a>.
  Paste each fragment into Gmail → Settings → Signature. Assign one signature per Send-as address so switching From switches brand.</p>
</header>
<section class="grid">
${cards
	.map(
		({ brand, html }) => `
<article>
  <div class="meta">
    <h2>${esc(brand.gmailSignatureName)}</h2>
    <span class="badge${brand.status === 'draft' ? ' draft' : ''}">${esc(brand.status)}</span>
    <span class="emails">${esc((brand.sendAs || []).join(' · '))}</span>
  </div>
  <div class="sig">${html}</div>
  <pre>${esc(html)}</pre>
</article>`
	)
	.join('\n')}
</section>
<section class="howto">
  <h2>Gmail switch</h2>
  <ol>
    <li>Add each brand address under <strong>Settings → Accounts → Send mail as</strong> (ImprovMX / Workspace alias is fine).</li>
    <li>Create a named signature for each brand (names match the badges above).</li>
    <li>Under <strong>Signature defaults</strong>, map each Send-as address → its brand signature.</li>
    <li>When composing, change <strong>From</strong> — Gmail applies that address’s default signature.</li>
    <li>Until brand domains have MX, host logos at <code>${esc(assetBase)}</code> (already in these templates).</li>
  </ol>
  <p class="lede">Rebuild: <code>node designs/email-signatures/build.js</code>. Source: <code>brands.json</code>.</p>
</section>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT, 'index.html'), gallery);
fs.writeFileSync(path.join(ROOT, 'index.html'), gallery);

const map = brands
	.map(
		(b) =>
			`| ${b.gmailSignatureName} | \`${b.primaryEmail}\` | ${(b.sendAs || []).map((e) => '`' + e + '`').join(', ')} | ${b.status} |`
	)
	.join('\n');

const readme = `# Brand email signatures (#5294)

Gmail-safe HTML signatures for every commercial face, plus a personal one, so Carlos can switch brands from one Gmail account.

## Brands

| Signature name | Primary From | Send-as addresses | Status |
|---|---|---|---|
${map}

## Files

- \`brands.json\` — source of truth (colors, emails, taglines)
- \`build.js\` — regenerates paste fragments + gallery
- \`paste/<id>.html\` — **copy this into Gmail** (HTML fragment)
- \`paste/<id>.txt\` — plain-text for Instantly / cold tools
- \`index.html\` / \`out/index.html\` — visual gallery
- \`../../assets/email-signatures/*-192.png\` — hosted marks (absolute URLs in HTML)

## Gmail: switch brands at will

See **[GMAIL-SETUP.md](./GMAIL-SETUP.md)**. Short version: one named signature per brand + Signature defaults per Send-as address. Changing **From** swaps the signature.

## Notes

- Markeleo / PulseLoto domains may still be pending DNS/MX — signatures still work from Gmail once Send-as is verified; logos load from \`carlosandmunoz.com\` until brand CDNs exist.
- PulseLoto is **draft** (placeholder mark). Replace after brand lock.
- Do not cold-email from transactional \`pitchmein.com\` (use get/try). Signature still exists for human replies.
`;

fs.writeFileSync(path.join(ROOT, 'README.md'), readme);

console.log('Built', brands.length, 'signatures →', path.relative(process.cwd(), PASTE), '+ gallery');
