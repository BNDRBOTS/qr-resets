// Copies of one organization inside a single upload become one candidate that
// carries every value found, so the checks can keep the confirmed ones.

const flat = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const host = (value) => {
  try {
    return new URL(/^https?:/i.test(value) ? value : `https://${value}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const FIELDS = [["phone", "phone"], ["email", "email"], ["url", "website"], ["description", "description"], ["location", "address"]];
const filled = (source) => FIELDS.filter(([field]) => String(source[field] ?? "").trim()).length;

/** @param {Array<Record<string, any>>} sources */
export function groupCopies(sources) {
  const byName = new Map();
  for (const source of sources) {
    const key = flat(source.name);
    if (!byName.has(key)) byName.set(key, []);
    const groups = byName.get(key);
    const site = host(String(source.url ?? ""));
    // Same name on two different websites is two organizations (or a conflict).
    const same = key && groups.find((group) => !site || !group.site || group.site === site);
    if (same) {
      same.site ||= site;
      same.copies.push(source);
    } else {
      groups.push({ site, copies: [source] });
    }
  }
  return [...byName.values()].flat().map(({ copies }) => {
    const [first, ...rest] = [...copies].sort((a, b) => filled(b) - filled(a));
    if (!rest.length) return first;
    const merged = { ...first, alternates: structuredClone(first.alternates ?? {}) };
    for (const copy of rest) {
      for (const [field, key] of FIELDS) {
        for (const value of [copy[field], ...(copy.alternates?.[key] ?? [])]) {
          if (!value) continue;
          if (!merged[field]) merged[field] = value;
          else if (value !== merged[field] && !(merged.alternates[key] ??= []).includes(value)) merged.alternates[key].push(value);
        }
      }
      merged.category ||= copy.category;
      merged.ingestIssues = [...new Set([...(merged.ingestIssues ?? []), ...(copy.ingestIssues ?? [])])];
    }
    return merged;
  });
}
