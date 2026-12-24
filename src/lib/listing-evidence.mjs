/**
 * Applies reviewed evidence to packaged listings that nobody has decided on.
 * It never publishes or unpublishes: every packaged listing ships published, so
 * a hidden one is hidden because somebody chose that.
 */

/** Audit actions that record a person's decision about one listing. */
export const DECISION_ACTIONS = [
  "update",
  "publish-toggle",
  "override-toggle",
  "delete-undo",
  "piipass-resource",
];

/**
 * These delete and re-create every row. The history relation is SetNull, so all
 * earlier decisions lose their listing ID and can no longer be ruled out.
 */
const HISTORY_RESET_ACTIONS = ["bulk-replace", "snapshot-restore"];

/**
 * True when the stored row or its history shows that somebody decided about this
 * listing, so a deployment must leave it as it is.
 */
export async function isDecided(tx, row) {
  if (!row.published || row.adminOverride) return true;
  if (await tx.auditLog.count({ where: { action: { in: HISTORY_RESET_ACTIONS } } })) return true;
  if (await tx.auditLog.count({ where: { resourceId: row.id, action: { in: DECISION_ACTIONS } } })) return true;
  // A check that confirmed the website dead withdrew the verified mark.
  return Boolean(await tx.verificationResult.count({
    where: { resourceId: row.id, organizationStatus: "WEBSITE_DEAD_CONFIRMED" },
  }));
}

/**
 * IDs that have been in the directory before. Every delete, replace and restore
 * snapshots the rows first, so a listed ID that is now missing was removed.
 */
export async function removedCandidates(tx) {
  const snapshots = await tx.resourceSnapshot.findMany({ select: { dataJson: true } });
  return new Set(snapshots.flatMap(({ dataJson }) => (Array.isArray(dataJson) ? dataJson : []).map((row) => row.id)));
}

const IDENTITY_FIELDS = ["name", "phoneRaw", "email", "website", "address"];

/**
 * True while the row still holds the packaged values, or the values an earlier
 * run of this evidence wrote.
 */
function unchanged(entry, row, dataset) {
  return IDENTITY_FIELDS.every((field) => {
    const current = row[field] || "";
    return current === (dataset[field] || "") || current === entry.set[field];
  });
}

/**
 * Returns the database update for one listing, or null when nothing applies.
 * `decided` is true when stored history shows a decision the row alone cannot.
 */
export function evidenceUpdate(entry, row, dataset, { decided = false } = {}) {
  if (!row || !dataset || !entry.publish || decided) return null;
  if (!row.published || row.adminOverride || !unchanged(entry, row, dataset)) return null;
  const data = {};
  for (const [field, value] of Object.entries(entry.set)) {
    const replacesPlaceholder = field === "description" && /^UNVERIFIED/i.test(row[field] ?? "");
    if ((!row[field] || replacesPlaceholder || field === "website") && row[field] !== value) data[field] = value;
  }
  if (entry.addTags && !(row.tags ?? "").includes(entry.addTags)) {
    data.tags = [row.tags, entry.addTags].filter(Boolean).join(", ");
  }
  const contactable = ["phoneRaw", "email", "website"].some((field) => data[field] ?? row[field]);
  if (!row.verified && contactable && entry.checked) {
    data.verified = true;
    data.sourceNote = `Checked ${entry.checked} (${entry.method}): ${entry.sources.map((s) => s.url).join(" ")}`;
  }
  return Object.keys(data).length ? data : null;
}
