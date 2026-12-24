// What a card may show: only values the organization's own website confirms.
// Uploaded text is a claim. Anything the site does not support is left out.

const STOP = new Set(("that this with from your have will their they them been being were what when where which " +
  "about into over under than then also more most such each other some only very including includes provides offer offers").split(" "));

const flat = (value) => String(value ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'")
  .replace(/[^a-z0-9$%']+/g, " ").trim();
const words = (value) => flat(value).split(" ").filter((word) => word.length > 3 && !STOP.has(word));
const numbers = (value) => (String(value).match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, "").replace(/,/g, ""));
const stem = (word) => word.replace(/(?:ing|ed|es|s)$/, "");

/** Keep the sentences of a claim that the page text backs up. */
export function supportedSentences(claim, pageText) {
  const have = new Set(words(pageText).map(stem));
  const figures = new Set(numbers(pageText));
  return String(claim ?? "")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"$(])/)
    .filter((sentence) => {
      // Instructions about where to click are not facts about the program.
      if (/^(how to apply|learn more|details|apply)\b/i.test(sentence.trim())) return false;
      const own = words(sentence).map(stem);
      if (own.length < 3) return false;
      // Every figure must appear: a changed amount or date is a different claim.
      if (!numbers(sentence).every((n) => figures.has(n))) return false;
      return own.filter((word) => have.has(word)).length / own.length >= 0.8;
    })
    .join(" ")
    .trim();
}

const REACHABLE = "VERIFIED_REACHABLE";
const text = (value) => (typeof value === "string" ? value.trim() : "");
const unique = (values) => [...new Set(values.filter(Boolean))];

/**
 * @param {object} raw     verifier output for one record
 * @param {object} source  the staged record, with any copies found as `alternates`
 */
export function verifiedFields(raw, source = {}) {
  const pages = (Array.isArray(raw?.urls) ? raw.urls : []).filter((page) => page?.website_status === REACHABLE);
  // Prefer the page that best matches the name, then the uploader's own link.
  const best = [...pages].sort((a, b) =>
    (Number(b.name_similarity) || 0) - (Number(a.name_similarity) || 0) ||
    Number(a.discovery_method === "SEARCH_FALLBACK") - Number(b.discovery_method === "SEARCH_FALLBACK"))[0];
  const pageText = pages.map((page) => `${page.text_full || page.text_excerpt || ""} ${page.site_description || ""}`).join(" ");
  const confirmed = (list) => unique((Array.isArray(list) ? list : [])
    .filter((entry) => entry?.corroboration === "OFFICIAL_SITE").map((entry) => text(entry.value)));

  const copies = unique([source.description, ...(source.alternates?.description ?? [])].map(text));
  const described = copies.map((copy) => supportedSentences(copy, pageText))
    .sort((a, b) => b.length - a.length)[0] || "";
  const addresses = unique([source.location, source.address, ...(source.alternates?.address ?? [])].map(text));
  const address = addresses.find((value) => flat(value).length > 8 && ` ${flat(pageText)} `.includes(` ${flat(value)} `)) ?? "";
  const acronym = text(source.acronym);

  return {
    website: best ? text(best.canonical_url) || text(best.requested_url) : "",
    phone: confirmed(raw?.phones).join(" | "),
    email: confirmed(raw?.emails)[0] ?? "",
    address,
    // The upload's wording where the site supports it, else the site's own summary.
    description: described || text(best?.site_description),
    acronym: acronym && new RegExp(`\\b${acronym.replace(/[^A-Za-z0-9]/g, "")}\\b`).test(pageText) ? acronym : "",
  };
}

/** Issues that no longer block once the unconfirmed value is simply left out. */
export const OMITTABLE_ISSUES = new Set(["PHONE_NOT_ON_SITE", "EMAIL_NOT_ON_SITE", "PHONE_NOT_CHECKED", "WEBSITE_NOT_CONFIRMED"]);
