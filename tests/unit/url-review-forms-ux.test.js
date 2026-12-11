const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const formsUx = require("../../functions/url-review-forms-ux");
const { english, EN } = require("../../functions/url-review-findings-en");

const page = (body, head = "") => `<!doctype html><html lang="en"><head><title>t</title>${head}</head><body>${body}</body></html>`;

const GOOD = page(`
<form action="/contact" method="post">
  <label for="name">Name</label><input id="name" name="name">
  <label>Email <input type="email" name="email"></label>
  <select id="topic" aria-label="Topic"><option>Sales</option></select>
  <input type="hidden" name="csrf" value="x">
  <button type="submit">Send</button>
</form>`);

const BAD = page(
  `
<form id="signup" action="#">
  <input type="text" name="email" placeholder="Your email">
  <input name="nick">
  <input type="text" id="phone" name="phone" aria-label="Phone">
  <label for="ghost">Ghost label</label>
  <input type="password" name="pw" aria-labelledby="nowhere">
  <button type="button">Go</button>
</form>
<form action="/b" method="post">
  <label for="a">A</label><input id="a">
  <label for="b">B</label><input id="b">
  <button disabled>Send</button>
</form>
<div style="width: 960px">wide</div>
<table width="800"><tr><td>x</td></tr></table>
<div style="width: 900px; max-width: 100%">capped</div>`,
  '<meta name="viewport" content="width=1024">'
);

function run(html, opts) {
  const rows = [];
  const add = (...args) => rows.push(args);
  const report = formsUx.analyze(html);
  formsUx.findings(report, add, opts);
  return { report, rows, keys: rows.map((row) => row[3]) };
}

test("a clean form passes label and submit and raises nothing else", () => {
  const { report, rows } = run(GOOD);
  assert.deepEqual(rows.map((row) => [row[3], row[1]]), [["forms-label", "pass"], ["forms-submit", "pass"]]);
  assert.equal(report.label.total, 3);
  assert.equal(report.forms, 1);
  assert.match(english(rows[0][5]), /^All 3 visible fields/);
});

test("labels: none, placeholder-only, a label pointing nowhere and a dead aria-labelledby", () => {
  const { report } = run(BAD);
  // email (placeholder only), nick (none), phone (aria-label), pw (aria-labelledby to nothing), a and b (labels for)
  assert.equal(report.label.total, 6);
  assert.equal(report.label.placeholder, 1);
  assert.equal(report.label.none, 2);
  assert.equal(report.label.broken, 1);
  assert.equal(report.label.orphan, 1);
  assert.deepEqual(report.label.samples.none, ["input[name=nick]", "input[name=pw]"]);
  assert.deepEqual(report.label.samples.placeholder, ["input[name=email]"]);
  assert.ok(report.label.samples.orphan.includes("ghost"));
});

test("findings appends capture bundle DOM note when the forms lane is ready", () => {
  const { rows } = run(BAD, {
    captureBundle: {
      ok: true,
      lanes: { forms: { ready: true, parts: ["dom"], missing: [] } },
      counts: { domHtmlChars: 1500 },
    },
  });
  const row = rows.find((r) => r[3] === "forms-label");
  const text = english(row[5]);
  assert.match(text, /capture bundle/i);
  assert.match(text, /1500/);
});

test("the label finding is a medium risk with English evidence that names the fields", () => {
  const { rows } = run(BAD);
  const row = rows.find((r) => r[3] === "forms-label");
  assert.deepEqual([row[0], row[1], row[2]], ["Accessibility", "risk", "medium"]);
  const text = english(row[5]);
  assert.match(text, /^In the HTML as delivered, 3 of 6 fields/);
  assert.match(text, /2 with no name at all \(input\[name=nick\], input\[name=pw\]\)/);
  assert.match(text, /1 named only by a placeholder \(input\[name=email\]\)/);
  assert.match(text, /1 <label for> pointing at an id no field has \(ghost\)/);
  assert.match(text, /aria-labelledby that points at nothing/);
  assert.match(english(row[6]), /<label for>/);
});

test("placeholder-only fields alone are a low risk, and a wrapped label or title names a field", () => {
  const html = page(`<form action="/s"><input name="q2" placeholder="Search the shop"><label><input name="n"> Newsletter</label><input name="t" title="Tag"><button>Go</button></form>`);
  const { rows } = run(html);
  const row = rows.find((r) => r[3] === "forms-label");
  assert.equal(row[2], "low");
  assert.equal(formsUx.analyze(html).label.placeholder, 1);
  assert.equal(formsUx.analyze(html).label.none, 0);
});

test("empty label text and empty aria-label do not name a field", () => {
  const { report } = run(page(`<form action="/x"><label for="a"></label><input id="a"><label><input name="b"></label><input name="c" aria-label="  "><button>Go</button></form>`));
  assert.equal(report.label.none, 3);
});

test("an aria-labelledby that resolves to an id on the page names the field", () => {
  const { report } = run(page(`<span id="lbl">Phone</span><form action="/x"><input name="p" aria-labelledby="lbl"><button>Go</button></form>`));
  assert.equal(report.label.none, 0);
});

test("skipLabels leaves the label finding to a11y-labels but keeps the others", () => {
  const { keys } = run(BAD, { skipLabels: true });
  assert.ok(!keys.includes("forms-label"));
  assert.ok(keys.includes("forms-submit"));
});

test("submit: no button, a type=button only, action=#, and a disabled-from-the-start button", () => {
  const { report, rows } = run(BAD);
  assert.deepEqual([report.submit.forms, report.submit.none, report.submit.dead, report.submit.disabled], [2, 1, 1, 1]);
  assert.deepEqual(report.submit.samples.none, ["form#signup"]);
  const row = rows.find((r) => r[3] === "forms-submit");
  assert.equal(row[2], "medium");
  const text = english(row[5]);
  assert.match(text, /^Of 2 form\(s\)/);
  assert.match(text, /1 with several fields and no submit button \(form#signup\)/);
  assert.match(text, /1 with action="#" or javascript: and no onsubmit handler/);
  assert.match(text, /1 whose only submit button is disabled from the start \(form 2\)/);
});

test("a disabled submit alone is a low risk", () => {
  const { rows } = run(page(`<form action="/x"><label for="a">A</label><input id="a"><label for="b">B</label><input id="b"><input type="submit" value="Send" disabled></form>`));
  const row = rows.find((r) => r[3] === "forms-submit");
  assert.deepEqual([row[1], row[2]], ["risk", "low"]);
});

test("single-field, search and onsubmit forms are not flagged, and a button outside the form counts through form=", () => {
  const html = page(`
<form action="/s"><label for="q">Search</label><input id="q" type="search"></form>
<form role="search" action="/s2"><label for="q2">A</label><input id="q2"><label for="q3">B</label><input id="q3"></form>
<form action="#" onsubmit="send(event)"><label for="x">X</label><input id="x"><label for="y">Y</label><input id="y"></form>
<form id="f4" action="/f4"><label for="p">P</label><input id="p"><label for="r">R</label><input id="r"></form>
<button type="submit" form="f4">Send</button>
<form action="/f5"><div role="button">Send</div><label for="s">S</label><input id="s"><label for="t">T</label><input id="t"></form>`);
  const { report } = run(html);
  assert.equal(report.submit.none, 0);
  assert.equal(report.submit.dead, 0);
  assert.equal(report.submit.disabled, 0);
  assert.equal(report.submit.forms, 5);
});

test("javascript: and about:blank actions are dead; an empty action is not", () => {
  const html = page(`<form action="javascript:void(0)"><button>Go</button></form><form action="about:blank"><button>Go</button></form><form action=""><button>Go</button></form><form><button>Go</button></form>`);
  assert.equal(formsUx.analyze(html).submit.dead, 2);
});

test("input type: email, phone and password fields typed as text, judged by name, id and autocomplete only", () => {
  const html = page(`<form action="/x">
<label for="a">A</label><input id="a" name="user_email">
<label for="b">B</label><input id="b" type="text" name="telephone">
<label for="c">C</label><input id="c" type="text" name="pwd">
<label for="d">D</label><input id="d" type="text" autocomplete="email">
<label for="e">E</label><input id="e" type="email" name="email">
<label for="f">F</label><input id="f" type="text" name="hotel" placeholder="e-mail?">
<button>Go</button></form>`);
  const { report, rows } = run(html);
  assert.equal(report.inputType.count, 4);
  assert.deepEqual(report.inputType.samples.map((row) => row.want), ["email", "tel", "password", "email"]);
  const row = rows.find((r) => r[3] === "forms-input-type");
  assert.deepEqual([row[1], row[2]], ["risk", "low"]);
  const text = english(row[5]);
  assert.match(text, /^4 field\(s\) ask for an email address/);
  assert.match(text, /input#a should be type=email, input#b should be type=tel, input#c should be type=password and 1 more/);
});

test("overflow: fixed widths of 500px or more, a fixed-width viewport, and not capped, small, img or video sizes", () => {
  const { report, rows } = run(BAD);
  assert.deepEqual(report.overflow.samples, [{ tag: "div", px: 960 }, { tag: "table", px: 800 }]);
  assert.equal(report.overflow.viewport, 1024);
  assert.equal(report.overflow.count, 3);
  const row = rows.find((r) => r[3] === "ux-overflow");
  assert.deepEqual([row[1], row[2]], ["risk", "medium"]);
  const text = english(row[5]);
  assert.match(text, /the viewport tag fixes the page width at 1024px, <div> fixed at 960px, <table> fixed at 800px/);
  const calm = formsUx.analyze(page(`<img width="1200" src="a.png"><video width="900"></video><div style="width:480px"></div><div style="width:100%"></div><div style="min-width:320px"></div>`, '<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.equal(calm.overflow.count, 0);
});

test("one or two fixed widths without a fixed viewport are a low risk", () => {
  const { rows } = run(page(`<div style="width:700px">x</div>`));
  const row = rows.find((r) => r[3] === "ux-overflow");
  assert.equal(row[2], "low");
});

test("scripts, styles, comments and templates are not read as markup", () => {
  const html = page(`<script>document.write('<form><input name="a"><input name="b"></form>')</script><style>.x{width:900px}</style><!-- <form><input name="c"> --><template><input name="d"></template><noscript><input name="e"></noscript><p>hi</p>`);
  const report = formsUx.analyze(html);
  assert.equal(report.forms, 0);
  assert.equal(report.label.total, 0);
  assert.equal(run(html).rows.length, 0);
});

test("a page with no forms and no fixed widths raises nothing, and empty input is safe", () => {
  assert.equal(run(page("<p>hello</p>")).rows.length, 0);
  assert.equal(run("").rows.length, 0);
  assert.equal(run(null).rows.length, 0);
  assert.equal(formsUx.findings(null, () => {}), null);
});

test("hidden fields do not need labels", () => {
  const { report } = run(page(`<form action="/x"><input hidden name="a"><input type="hidden" name="b"><input style="display:none" name="c"><div aria-hidden="true"><input aria-hidden="true" name="d"></div><button>Go</button></form>`));
  assert.equal(report.label.total, 0);
});

test("hostile input stays fast", () => {
  const started = Date.now();
  formsUx.analyze("<input ".repeat(100000));
  formsUx.analyze("<form><label>" + "<input name=a ".repeat(50000));
  formsUx.analyze("<a " + 'x="'.repeat(100000));
  formsUx.analyze("<!--".repeat(50000) + "<form>".repeat(50000));
  formsUx.analyze('<div style="width:900px" '.repeat(30000));
  formsUx.analyze("<label>" + "<select>".repeat(50000) + "<label>".repeat(50000));
  assert.ok(Date.now() - started < 3000, "took " + (Date.now() - started) + "ms");
});

test("every English message the module can say exists, and each has es, pt, de, fr and it copy with the same slots", () => {
  const ids = Object.keys(EN).filter((id) => /^(forms-(label|submit|input-type)|ux-overflow)\./.test(id));
  assert.equal(ids.length, 26);
  const slots = (text) => (text.match(/\{\w+\}/g) || []).sort().join(",");
  const source = fs.readFileSync(path.join(__dirname, "../../js/qa-review-findings-copy.js"), "utf8");
  ids.forEach((id) => {
    assert.equal(source.split(`"${id}":`).length - 1, 5, id + " should be in es, pt, de, fr and it");
    const pattern = new RegExp(`"${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}": "((?:[^"\\\\]|\\\\.)*)"`, "g");
    for (const match of source.matchAll(pattern)) assert.equal(slots(JSON.parse(`"${match[1]}"`)), slots(EN[id]), id);
  });
});

test("insights.analyze wires the module: smells appear, and a11y-labels suppresses the label twin", () => {
  const insights = require("../../functions/url-review-insights");
  const home = { url: "https://example.com/", status: 200, inspect: { formsUx: formsUx.analyze(BAD) }, body: BAD };
  const keys = insights.analyze({ pages: [home] }).findings.map((f) => f.key);
  ["forms-label", "forms-submit", "ux-overflow"].forEach((key) => assert.ok(keys.includes(key), key + " in " + keys.join()));
  const withLabels = { url: "https://example.com/", status: 200, inspect: { formsUx: formsUx.analyze(BAD), unlabeled: 3 }, body: BAD };
  const keys2 = insights.analyze({ pages: [withLabels] }).findings.map((f) => f.key);
  assert.ok(keys2.includes("a11y-labels"));
  assert.ok(!keys2.includes("forms-label"));
  assert.ok(keys2.includes("forms-submit"));
  const quiet = insights.analyze({ pages: [{ url: "https://example.com/", status: 200, inspect: {}, body: "<html></html>" }] });
  assert.equal(quiet.findings.filter((f) => /^(forms-|ux-)/.test(f.key)).length, 0);
});

test("core's page inspect carries the formsUx report", () => {
  const core = fs.readFileSync(path.join(__dirname, "../../functions/url-review-core.js"), "utf8");
  assert.match(core, /formsUx: formsUx\.analyze\(html\)/);
});
