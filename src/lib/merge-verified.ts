// One organization, one card: keep whichever copy has the most confirmed
// information. Confirmed values replace unconfirmed ones and fill gaps; they
// never overwrite another confirmed value.
import { db } from "@/lib/db";
import { formatPhoneDisplay } from "@/lib/pii";
import { prepareResourceCandidate } from "@/lib/resource-ingestion";
import { ORG_VERIFIED } from "@/lib/verification-core.mjs";
import { OMITTABLE_ISSUES, type VerifiedFields } from "@/lib/verified-fields.mjs";

export async function mergeIntoExisting(resultId: string, actor: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const row = await tx.verificationResult.findUnique({ where: { id: resultId }, include: { issues: true } });
    const fields = (row?.evidenceJson as { verified_fields?: VerifiedFields } | null)?.verified_fields;
    if (!row?.resourceId || !fields?.website || row.organizationStatus !== ORG_VERIFIED) return false;
    if (row.issues.some((issue) => issue.severity === "critical" && !OMITTABLE_ISSUES.has(issue.code))) return false;
    const card = await tx.resource.findUnique({ where: { id: row.resourceId } });
    if (!card) return false;

    const fresh = prepareResourceCandidate({
      name: card.name, category: card.category, description: fields.description,
      phoneRaw: fields.phone, email: fields.email, website: fields.website, address: fields.address,
    });
    const next = {
      description: fresh.input.description,
      phoneRaw: fields.phone || null,
      phoneNormalized: fields.phone ? fresh.phoneNormalized : null,
      phoneDisplay: fields.phone ? formatPhoneDisplay(fresh.phoneNormalized?.split("|")[0]?.trim() ?? null) : null,
      email: fields.email || null,
      website: fields.website,
      address: fields.address || null,
    };
    // An unverified card is replaced outright, so nothing unconfirmed survives.
    const patch = card.verified
      ? Object.fromEntries(Object.entries(next).filter(([key, value]) => value && !card[key as keyof typeof next]))
      : { ...next, acronym: fields.acronym || null, tags: "", verified: true };
    // The display form of a number is not new information on its own.
    if (!Object.keys(patch).some((key) => key !== "phoneDisplay")) return false;

    await tx.resource.update({ where: { id: card.id }, data: patch });
    await tx.verificationResult.update({
      where: { id: resultId },
      data: { reviewState: "reviewed", resolvedAt: new Date(), resolvedBy: actor },
    });
    await tx.auditLog.create({
      data: {
        action: "merge-verified", resourceId: card.id, actor,
        summary: `Added confirmed information from an upload: ${card.name}`,
        details: JSON.stringify({ before: card, changed: Object.keys(patch), resultId }),
      },
    });
    return true;
  });
}
