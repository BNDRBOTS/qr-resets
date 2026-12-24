import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { supportedSentences, verifiedFields } from "../src/lib/verified-fields.mjs";
import { groupCopies } from "../src/lib/upload-grouping.mjs";

const read = (path) => readFileSync(path, "utf8");

test("a chat training export is read into clean records, with nothing left over", () => {
  const report = JSON.parse(execFileSync("python3", ["verifier/ingest.py", "tests/fixtures/chat-export.jsonl"], { encoding: "utf8" }));
  assert.equal(report.records.length, 4);
  assert.equal(report.unassigned.length, 0);
  for (const record of report.records) {
    assert.match(record.website, /^https:\/\/www\.azcommerce\.com\//);
    assert.doesNotMatch(`${record.name} ${record.description}`, /•|→|https?:|forensic|List the details|"role"|\t/);
  }
  assert.equal(report.records[0].name, "Quality Job Tax Credit");
});

const page = {
  website_status: "VERIFIED_REACHABLE", name_similarity: 1, canonical_url: "https://org.example/",
  text_full: "Emergency shelter for survivors of domestic violence. Call (213) 555-0199.",
  site_description: "Shelter for survivors.",
};

test("only what the organization's site confirms can be shown", () => {
  const raw = {
    urls: [page],
    phones: [
      { value: "+1-213-555-0142", corroboration: "NOT_CORROBORATED" },
      { value: "+1-213-555-0199", corroboration: "OFFICIAL_SITE" },
      { value: "+1-213-555-0100", corroboration: "OFFICIAL_SITE_DISCOVERED" },
    ],
    emails: [{ value: "made-up@org.example", corroboration: "NOT_CORROBORATED" }],
  };
  const fields = verifiedFields(raw, { description: "Every caller receives $50,000 in cash.", location: "1 Nowhere Street" });
  assert.deepEqual(fields, {
    website: "https://org.example/", phone: "+1-213-555-0199", email: "", address: "",
    description: "Shelter for survivors.", acronym: "",
  });
  assert.equal(verifiedFields({ ...raw, urls: [{ ...page, website_status: "PAGE_MISSING_OR_MOVED" }] }).website, "");
});

test("a changed figure is not supported, and the best supported copy wins", () => {
  const text = "Grants of up to $5,000 for tenants facing eviction.";
  assert.equal(supportedSentences("Grants of up to $9,000 for tenants facing eviction.", text), "");
  const fields = verifiedFields(
    { urls: [{ ...page, text_full: text }] },
    { description: "Free cars for everyone.", alternates: { description: [text] } },
  );
  assert.equal(fields.description, text);
});

test("copies of one organization become one candidate carrying every value", () => {
  const [one, other] = groupCopies([
    { name: "Harbor House", url: "https://harbor.example", phone: "111" },
    { name: "harbor  house", url: "https://www.harbor.example/", phone: "222", email: "a@harbor.example" },
    { name: "Harbor House", url: "https://different.example" },
  ]);
  assert.deepEqual([one.phone, one.alternates.phone, one.email], ["222", ["111"], "a@harbor.example"]);
  assert.equal(other.url, "https://different.example");
});

test("nothing unverified can be made public", () => {
  assert.doesNotMatch(read("src/lib/public-visibility.ts"), /adminOverride/);
  assert.doesNotMatch(read("src/lib/publish-result.ts"), /override/i);
  assert.doesNotMatch(read("src/app/api/admin/verification/results/[id]/publish/route.ts"), /override/i);
  // Uploaded text is never sent to the dashboard.
  assert.doesNotMatch(read("src/app/api/admin/attention/route.ts"), /candidateJson|unassigned/);
});

test("the pinned lookup answers both forms Node asks for", () => {
  assert.match(read("src/lib/ssrf.ts"), /if \(options\.all\)/);
});
