import { filedByVocaSubstring } from "../scripts/report-misfiled-categories.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  canonicalizeResourceCandidate,
  inferCategorySlug,
  resourceIdentityKeys,
  tolerantResourceMapping,
  validateContactCandidates,
} from "../src/lib/resource-ingestion-core.mjs";

const validate = (raw) => {
  const result = validateContactCandidates(canonicalizeResourceCandidate(raw).canonical);
  return { ...result.canonical, phoneNormalized: result.phoneNormalized, issues: result.issues };
};
const read = (content) => {
  const run = spawnSync("python3", ["verifier/ingest.py"], { input: content, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout).records;
};

test("pasted wrappers and invisible characters are removed from addresses", () => {
  for (const [input, expected] of [
    ["\u201chttps://www.example.org\u201d", "https://www.example.org"],
    ["<https://example.org>", "https://example.org"],
    ["(https://example.org/a).", "https://example.org/a"],
    ["https://www.example.org/about\u2026", "https://www.example.org/about"],
    ["https://exam\u00adple.org/a", "https://example.org/a"],
  ]) assert.equal(validate({ name: "X", website: input }).website, expected, input);
  assert.equal(validate({ name: "X", email: "<help@exam\u200bple.org>." }).email, "help@example.org");
  assert.equal(validate({ name: "X", phoneRaw: "480-\u200b264-5111" }).phoneNormalized, "4802645111");
});

test("characters that belong to an address are kept", () => {
  for (const url of [
    "https://en.wikipedia.org/wiki/Shelter_(animal)",
    "https://example.org/?q=hi!",
    "https://example.org/women\u2019s-center",
  ]) assert.equal(validate({ name: "X", website: url }).website, new URL(url).toString(), url);
  assert.equal(validate({ name: "X", website: "javascript:alert(1)" }).website?.startsWith("javascript:") ?? false, false);
});

test("hostile runs of punctuation are trimmed without stalling", () => {
  const started = Date.now();
  for (const tail of [")", "]", ".", "\u201d"]) {
    assert.equal(validate({ name: "X", website: `https://a.org/x${tail.repeat(100_000)}` }).website, "https://a.org/x", tail);
  }
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
});

test("names, descriptions and notes are stored exactly as written", () => {
  const row = {
    name: "ResourceCite\u2122 \u2013 Founder\u2019s \u201cLab\u201d \u{1F468}\u200d\u{1F469}",
    description: "\u00bd-day clinic, 5 m\u00b2, \u2116 4\u2026",
    sourceNote: "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645",
  };
  const { canonical } = canonicalizeResourceCandidate(row);
  for (const key of Object.keys(row)) assert.equal(canonical[key], row[key], key);
});

test("an invisible character does not defeat duplicate detection", () => {
  const key = (name) => resourceIdentityKeys({ name, website: "https://a.org" });
  assert.deepEqual(key("Exam\u200bple Org"), key("Example Org"));
});

test("the document reader finds contacts typed with word-processor punctuation", () => {
  const [record] = read("## A Org\nCall 480\u2011264\u20115111 or visit \u201chttps://a.org\u201d\n");
  assert.equal(record.phone, "480-264-5111");
  assert.equal(record.website, "https://a.org");
  const [csv] = read("name,website\nA Org,https://en.wikipedia.org/wiki/A\u2013B\n");
  assert.equal(csv.website, "https://en.wikipedia.org/wiki/A\u2013B");
});

test("a typographic dash inside a phone number reads the same as a plain hyphen", () => {
  const names = (dash, url) => read(`## A Org\nA family support office. Call 480${dash}264${dash}5111 or see ${url}\n`).map((r) => [r.name, r.phone]);
  for (const url of ['"https://a.org"', "https://a.org"]) {
    for (const dash of ["\u2013", "\u2014"]) {
      assert.deepEqual(names(dash, url).map(([, phone]) => phone), ["480-264-5111"]);
      assert.equal(names(dash, url)[0][0].replace(/[\u2013\u2014]/g, "-"), names("-", url)[0][0]);
    }
  }
  const [dashed] = read("B Org\u2014help@b.org\n");
  assert.equal(dashed.name, "B Org");
});

test("words that merely contain 'voca' are not victim-linked programs", () => {
  for (const text of ["Vocational training", "Veterans advocacy group"]) assert.equal(inferCategorySlug(text), null, text);
  assert.equal(inferCategorySlug("Disability advocacy"), null);
  assert.equal(inferCategorySlug("VOCA funded program"), "victim-linked-programs");
});

test("ambiguous single words stay blank for review", () => {
  for (const text of ["Animal shelter and pet adoption", "Grant County Legal Clinic", "Courthouse gift shop"]) {
    assert.equal(inferCategorySlug(text), null, text);
  }
});

test("clear wording is categorized", () => {
  for (const [text, slug] of [
    ["Emergency homeless shelter offering rental assistance.", "housing-financial-aid"],
    ["Shelter for women fleeing abuse", "domestic-violence-family-violence"],
    ["Women\u2019s shelter", "domestic-violence-family-violence"],
    ["Father\u2019s rights group", "parental-alienation-fathers-rights"],
    ["Fathers' Rights Movement", "parental-alienation-fathers-rights"],
    ["Legal aid for tenants facing eviction and homelessness", "legal-aid-court-access"],
    ["Pro bono family law firm", "attorneys-firms"],
  ]) assert.equal(inferCategorySlug(text), slug, text);
});

test("every phrase the first-match rules covered still has a category", () => {
  const phrases = "child abduction|missing child|custodial interference|kidnapping|victim rights|victim compensation|crime victim|domestic violence|family violence|child abuse|trauma recovery|family advocacy|advocacy center|protective parent|family court abuse|darvo|gaslighting|institutional betrayal|coercive control|parental alienation|father's rights|equal parenting|legal aid|court access|pro bono|law firm|attorney|lawyer|disability rights|patient advocacy|medical gaslighting|voca|vawa|victim-linked|victim fund|lyme|babesia|co-infection|housing|rental assistance|financial aid|food assistance";
  for (const phrase of phrases.split("|")) assert.ok(inferCategorySlug(phrase), phrase);
});

test("the packaged listings pass through unchanged and categorize no worse than before", () => {
  const { resources } = JSON.parse(readFileSync("prisma/verified-resources.json", "utf8"));
  let agree = 0;
  let disagree = 0;
  for (const row of resources) {
    const { canonical } = canonicalizeResourceCandidate(tolerantResourceMapping(row));
    assert.equal(canonical.name, row.name);
    const guess = inferCategorySlug(row.name, row.description);
    if (guess === row.category) agree += 1;
    else if (guess) disagree += 1;
  }
  assert.ok(agree >= 49 && disagree <= 12, `agree ${agree}, disagree ${disagree}`);
});

test("the misfiled-category report picks only substring matches", () => {
  const row = { category: "victim-linked-programs", name: "Parent Advocacy Group" };
  assert.equal(filedByVocaSubstring(row), true);
  assert.equal(filedByVocaSubstring({ ...row, description: "VOCA funded advocacy" }), false);
  assert.equal(filedByVocaSubstring({ ...row, description: "victim-linked advocacy" }), false);
  assert.equal(filedByVocaSubstring({ ...row, category: "legal-aid-court-access" }), false);
  assert.equal(filedByVocaSubstring({ ...row, name: "Family office" }), false);
});

test("possessive victim wording matches and an Attorney General is not a law firm", async () => {
  const { inferCategorySlug } = await import("../src/lib/resource-ingestion-core.mjs");
  for (const text of ["Victims' rights", "Victims’ rights clinic", "victim's compensation",
    "Office of the Attorney General Crime Victims' Compensation"]) {
    assert.equal(inferCategorySlug(text), "victim-rights-compensation", text);
  }
  assert.equal(inferCategorySlug("Office of the Attorney General"), null);
  assert.equal(inferCategorySlug("Family law attorneys"), "attorneys-firms");
});
