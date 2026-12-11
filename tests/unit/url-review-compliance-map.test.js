"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cmap = require("../../functions/url-review-compliance-map");
const evidencePdf = require("../../functions/url-review-evidence-pdf");

const TARGETED = {
  checkedAt: "2026-11-19T12:00:00.000Z",
  sourcesRead: ["CISA KEV", "OSV.dev", "Network DROP", "Feodo Tracker"],
  sourcesSkipped: ["CertSpotter CT (Deep check)"],
  kevHits: [],
  items: []
};

function record(findings, extra) {
  return Object.assign(
    {
      id: "abc123",
      paid: true,
      status: "complete",
      lang: "en",
      report: {
        id: "abc123",
        host: "shop.example.com",
        finalUrl: "https://shop.example.com/",
        fetchedAt: "2026-11-19T12:00:00.000Z",
        targeted: JSON.parse(JSON.stringify(TARGETED)),
        insights: { findings }
      }
    },
    extra || {}
  );
}

function control(packed, id) {
  return packed.controls.find((row) => row.id === id);
}

const ALL_PASS = [
  { key: "sec-hsts", verdict: "pass", severity: "info" },
  { key: "sec-tls", verdict: "pass", severity: "info" },
  { key: "sec-csp", verdict: "pass", severity: "info" },
  { key: "sec-sri", verdict: "pass", severity: "info" },
  { key: "sec-frame", verdict: "pass", severity: "info" },
  { key: "sec-cookies", verdict: "pass", severity: "info" },
  { key: "sec-spf", verdict: "pass", severity: "info" },
  { key: "sec-dmarc", verdict: "pass", severity: "info" },
  { key: "sec-exposed", verdict: "pass", severity: "info" },
  { key: "sec-securitytxt", verdict: "pass", severity: "info" }
];

test("a free or stopped report gets no control pack", () => {
  assert.equal(cmap.pack(record(ALL_PASS, { paid: false })).ok, false);
  assert.equal(cmap.pack(record(ALL_PASS, { status: "stopped" })).ok, false);
  assert.equal(cmap.pack(null).ok, false);
});

test("MFA and off-site controls are never evidenced, even when every check passes", () => {
  const packed = cmap.pack(record(ALL_PASS)).pack;
  ["ins-mfa", "nis2-21-2-j", "ins-backups", "ins-edr", "nis2-21-2-a", "gdpr-32-1-c"].forEach((id) => {
    const row = control(packed, id);
    assert.equal(row.status, "not_checked", id);
    assert.equal(row.checkable, false, id);
    assert.ok(row.notShown.length, id);
  });
  assert.match(control(packed, "ins-mfa").notShown.join(" "), /never reports it as evidenced/);
});

test("a failing HSTS finding is a gap on every transport control; passes are evidenced", () => {
  const gap = cmap.pack(record([{ key: "sec-hsts", verdict: "fail", severity: "medium" }])).pack;
  ["nis2-21-2-h", "gdpr-32-1-a", "pci-4-2-1", "ins-encryption"].forEach((id) => {
    assert.equal(control(gap, id).status, "gap", id);
    assert.deepEqual(control(gap, id).findings, [{ key: "sec-hsts", verdict: "fail", severity: "medium" }]);
  });
  const ok = cmap.pack(record(ALL_PASS)).pack;
  assert.equal(control(ok, "pci-4-2-1").status, "evidenced");
});

test("a review with no matching finding and no feed leaves checkable controls not checked", () => {
  const rec = record([]);
  delete rec.report.targeted;
  const packed = cmap.pack(rec).pack;
  packed.controls.forEach((row) => assert.equal(row.status, "not_checked", row.id));
  assert.deepEqual(packed.feeds, []);
});

test("a read KEV feed with no hit is evidenced with its date; a KEV hit is a gap listing the CVE", () => {
  const clean = cmap.pack(record([])).pack;
  const patching = control(clean, "ins-patching");
  assert.equal(patching.status, "evidenced");
  assert.deepEqual(
    patching.feeds.map((f) => f.name),
    ["OSV.dev", "CISA KEV"]
  );
  assert.equal(patching.feeds[1].checkedAt, "2026-11-19T12:00:00.000Z");

  const hit = record([{ key: "sec-kev", verdict: "fail", severity: "critical" }]);
  hit.report.targeted.kevHits = [{ cve: "CVE-2024-9999", software: "jquery", added: "2026-01-15" }];
  const packed = cmap.pack(hit).pack;
  assert.equal(control(packed, "ins-patching").status, "gap");
  const kev = packed.feeds.find((f) => f.name === "CISA KEV");
  assert.deepEqual(kev.entries, [{ cve: "CVE-2024-9999", added: "2026-01-15" }]);
});

test("feeds come only from sourcesRead, never invented", () => {
  const rec = record([]);
  rec.report.targeted.sourcesRead = ["CISA KEV"];
  const names = cmap.pack(rec).pack.feeds.map((f) => f.name);
  assert.deepEqual(names, ["CISA KEV"]);
});

test("family keys match by exact key or dash suffix only", () => {
  assert.equal(cmap.keyInFamily("sec-exposed-git", "exposure"), true);
  assert.equal(cmap.keyInFamily("sec-tls-chain", "transport"), true);
  assert.equal(cmap.keyInFamily("sec-tlsrpt", "transport"), false);
  assert.equal(cmap.keyInFamily("sec-csp-bypass", "scripts"), true);
});

test("every family key is a finding key URL Review really produces", () => {
  const dir = path.join(__dirname, "../../functions");
  const src = fs
    .readdirSync(dir)
    .filter((f) => /^url-review-.*\.js$/.test(f) && f !== "url-review-compliance-map.js")
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
  Object.keys(cmap.FAMILIES).forEach((family) => {
    cmap.FAMILIES[family].keys.forEach((key) => {
      assert.ok(src.includes("'" + key), family + ": " + key);
    });
  });
});

test("every control has its own short name, and every family says what it does not show, in six languages", () => {
  cmap.CONTROLS.forEach((c) => {
    assert.equal(cmap.TOPIC[c.id].length, 6, c.id);
    cmap.TOPIC[c.id].forEach((t) => assert.ok(t, c.id));
    c.families.forEach((f) => assert.ok(cmap.FAMILIES[f], c.id + " → " + f));
    if (c.note) assert.equal(cmap.NOTE_COPY[c.note].length, 6, c.note);
  });
  Object.keys(cmap.FAMILIES).forEach((f) => {
    const copy = cmap.FAMILY_COPY[f];
    assert.equal(copy.not.length, 6, f);
    copy.not.forEach((t) => assert.ok(t, f));
    if (cmap.FAMILIES[f].checkable !== false) copy.shows.forEach((t) => assert.ok(t, f));
  });
  cmap.LANGS.forEach((lang) => {
    const packed = cmap.pack(record(ALL_PASS, { lang })).pack;
    assert.equal(packed.lang, lang);
    assert.ok(packed.disclaimer.length > 80, lang);
    if (lang !== "en") assert.notEqual(packed.disclaimer, cmap.LABEL.en.disclaimer, lang);
  });
});

test("the English copy never claims compliance or certification outside the disclaimer", () => {
  const en = [];
  Object.values(cmap.TOPIC).forEach((list) => en.push(list[0]));
  Object.values(cmap.FAMILY_COPY).forEach((c) => en.push(c.shows[0], c.not[0]));
  Object.values(cmap.NOTE_COPY).forEach((list) => en.push(list[0]));
  en.forEach((line) => assert.doesNotMatch(line, /complian|complies|certified|certification|guarantee/i, line));
  assert.match(cmap.LABEL.en.disclaimer, /not an audit, a certification or a statement of compliance/);
});

test("the pack names the URL, UTC review time, tool and map version, and a disclaimer", () => {
  const packed = cmap.pack(record(ALL_PASS), { toolVersion: "rev-42", now: "2026-12-06T10:00:00Z" }).pack;
  assert.equal(packed.schema, "qa-lab.control-map.v1");
  assert.equal(packed.reviewedUrl, "https://shop.example.com/");
  assert.equal(packed.reviewedAt, "2026-11-19T12:00:00.000Z");
  assert.equal(packed.generatedAt, "2026-12-06T10:00:00.000Z");
  assert.deepEqual(packed.tool, { name: "QA-lab URL Review", version: "rev-42" });
  assert.equal(packed.mapVersion, cmap.MAP_VERSION);
  assert.equal(packed.controls.length, cmap.CONTROLS.length);
  const sum = packed.summary.evidenced + packed.summary.gap + packed.summary.not_checked;
  assert.equal(sum, packed.controls.length);
});

test("the HTML section escapes values and starts on a new page", () => {
  const rec = record(ALL_PASS);
  rec.report.finalUrl = "https://shop.example.com/<script>";
  const out = cmap.html(cmap.pack(rec).pack);
  assert.ok(out.includes('class="cmap"'));
  assert.ok(!out.includes("<script>"));
  assert.ok(out.includes("&lt;script&gt;"));
  assert.match(cmap.STYLE, /break-before:page/);
});

test("the paid evidence PDF and its JSON manifest carry the control mapping", () => {
  const rec = record([
    { key: "sec-kev", area: "Security", verdict: "fail", severity: "critical", title: "KEV", evidence: "CVE" },
    { key: "sec-hsts", area: "Security", verdict: "fail", severity: "medium", title: "HSTS", evidence: "missing" }
  ]);
  rec.report.targeted.kevHits = [{ cve: "CVE-2024-9999", software: "jquery", added: "2026-01-15" }];
  const built = evidencePdf.page(rec, { lang: "de", toolVersion: "rev-42" });
  assert.ok(built.html.includes('class="cmap"'));
  assert.ok(built.html.includes("Kontrollzuordnung"));
  const out = evidencePdf.manifest(rec, { lang: "de", toolVersion: "rev-42" });
  assert.equal(out.ok, true);
  assert.equal(out.pack.controls.schema, "qa-lab.control-map.v1");
  assert.equal(out.pack.controls.tool.version, "rev-42");
  assert.equal(out.pack.integrity.htmlSha256, evidencePdf.hashBytes(built.html));
});

test("variant filters the same map to one framework and keeps the disclaimer", () => {
  const rec = record(ALL_PASS);
  const count = (fw) => cmap.CONTROLS.filter((c) => c.framework === fw).length;
  const all = cmap.pack(rec).pack;
  assert.equal(all.variant, "all");
  assert.equal(all.controls.length, cmap.CONTROLS.length);
  const cases = {
    nis2: "NIS2",
    gdpr: "GDPR",
    pci: "PCI DSS 4.0.1",
    insurance: "Cyber insurance",
    artex: "ARTEX / FBI FLASH",
    owasp: "OWASP Top 10:2025",
  };
  Object.keys(cases).forEach((variant) => {
    const packed = cmap.pack(rec, { variant }).pack;
    assert.equal(packed.variant, variant);
    assert.equal(packed.controls.length, count(cases[variant]));
    assert.ok(packed.controls.every((c) => c.framework === cases[variant]));
    assert.equal(packed.summary.evidenced + packed.summary.gap + packed.summary.not_checked, packed.controls.length);
    assert.equal(packed.disclaimer, cmap.LABEL.en.disclaimer);
    const out = cmap.html(packed);
    assert.ok(out.includes('class="disclaimer"'));
    assert.ok(out.includes(cmap.LABEL.en.title + " · "));
  });
  assert.equal(cmap.pack(rec, { variant: "bogus" }).pack.controls.length, cmap.CONTROLS.length);
  assert.equal(cmap.pack(rec, { frameworks: ["NIS2", "GDPR"] }).pack.controls.length, count("NIS2") + count("GDPR"));
  assert.ok(!cmap.html(all).includes(cmap.LABEL.en.title + " · "));
});

test("the evidence PDF and manifest take the variant", () => {
  const rec = record([
    { key: "sec-kev", area: "Security", verdict: "fail", severity: "critical", title: "KEV", evidence: "CVE" }
  ]);
  rec.report.targeted.kevHits = [{ cve: "CVE-2024-9999", software: "jquery", added: "2026-01-15" }];
  const built = evidencePdf.page(rec, { variant: "nis2" });
  assert.ok(built.html.includes("Control mapping for auditors and insurers · NIS2"));
  assert.ok(!built.html.includes("<strong>PCI DSS 4.0.1</strong>"));
  assert.ok(built.html.includes('class="disclaimer"'));
  const out = evidencePdf.manifest(rec, { variant: "pci" });
  assert.equal(out.pack.controls.variant, "pci");
});

test("OWASP Top 10:2025 view lists A01-A10, reuses existing finding keys and claims only real coverage", () => {
  assert.notEqual(cmap.MAP_VERSION, "2026-12-08.2");
  assert.deepEqual(cmap.VARIANTS.owasp, ["OWASP Top 10:2025"]);
  const rec = record([
    { key: "sec-cors", verdict: "fail", severity: "high" },
    { key: "sec-hsts", verdict: "pass", severity: "info" },
    { key: "sec-sri", verdict: "pass", severity: "info" },
    { key: "sec-frame", verdict: "pass", severity: "info" }
  ]);
  const packed = cmap.pack(rec, { variant: "owasp" }).pack;
  assert.equal(packed.variant, "owasp");
  assert.deepEqual(packed.controls.map((c) => c.ref), Object.values(cmap.OWASP_REF));
  packed.controls.forEach((c) => assert.match(c.ref, /A\d{2}:2025 — /));
  const status = (id) => control(packed, id).status;
  assert.equal(status("owasp-a01"), "gap");
  assert.equal(status("owasp-a02"), "evidenced");
  assert.equal(status("owasp-a03"), "evidenced");
  assert.equal(status("owasp-a04"), "evidenced");
  assert.equal(status("owasp-a08"), "evidenced");
  // Nothing we run maps to these themes from outside: never evidenced.
  ["owasp-a05", "owasp-a06", "owasp-a07", "owasp-a09", "owasp-a10"].forEach((id) =>
    assert.equal(status(id), "not_checked", id)
  );
  // Injection only with owner-proven chatbot probes; no SSRF claim anywhere.
  assert.deepEqual(cmap.CONTROLS.find((c) => c.id === "owasp-a05").families, ["aiChat"]);
  const a01 = control(packed, "owasp-a01").notShown.join(" ");
  assert.match(a01, /SSRF/);
  assert.match(a01, /do not test or claim/);
  cmap.CONTROLS.filter((c) => c.framework === "OWASP Top 10:2025").forEach((c) => {
    assert.ok(/^owasp/.test(c.note), c.id);
    cmap.LANGS.forEach((lang, at) => {
      assert.match(cmap.NOTE_COPY[c.note][at], /OWASP Top 10:2025|OWASP/, c.id + " " + lang);
    });
  });
});

test("the disclaimer names OWASP Top 10:2025 as pointers, not certification, and the NIS2 transposition note, in every language", () => {
  assert.match(cmap.LABEL.en.disclaimer, /OWASP Top 10:2025 view points checks at themes/);
  assert.match(cmap.LABEL.en.disclaimer, /not a security rating, a certification/);
  assert.match(cmap.LABEL.en.disclaimer, /2022\/2555/);
  assert.match(cmap.LABEL.en.disclaimer, /never shows NIS2 readiness/);
  assert.match(cmap.LABEL.en.disclaimer, /application deadlines/);
  cmap.LANGS.forEach((lang) => {
    assert.match(cmap.LABEL[lang].disclaimer, /OWASP Top 10:2025/, lang);
    assert.match(cmap.LABEL[lang].disclaimer, /2022\/2555/, lang);
    assert.equal(cmap.LABEL[lang].frameworks["OWASP Top 10:2025"], "OWASP Top 10:2025", lang);
  });
  const out = cmap.html(cmap.pack(record(ALL_PASS), { variant: "owasp" }).pack);
  assert.ok(out.includes("<strong>OWASP Top 10:2025</strong>"));
  assert.ok(out.includes("Software Supply Chain Failures"));
});

test("every NIS2 control row carries the framing note in six languages", () => {
  cmap.CONTROLS.filter((c) => c.framework === "NIS2").forEach((c) => {
    assert.equal(c.note, "nis2Framing", c.id);
    assert.equal(cmap.NOTE_COPY.nis2Framing.length, 6);
    cmap.NOTE_COPY.nis2Framing.forEach((line) => assert.match(line, /NIS2|nis2/i, c.id));
    assert.match(cmap.NOTE_COPY.nis2Framing[0], /does not prove NIS2 readiness or that you meet those obligations/);
  });
});

test("the review page offers the OWASP view in the evidence picker", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../js/qa-review.js"), "utf8");
  assert.ok(src.includes('<option value="owasp">OWASP Top 10:2025</option>'));
});
