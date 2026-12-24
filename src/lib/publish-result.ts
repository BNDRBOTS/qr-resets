// The publication gate, shared by the admin button and the automatic publish
// of records that passed every check.
import { db } from "@/lib/db";
import { createResourceRecordInTransaction } from "@/lib/resource-service";
import { ResourceIngestionError } from "@/lib/resource-ingestion";
import { ORG_VERIFIED, VERIFIER_MIN_VERSION } from "@/lib/verification-core.mjs";
import { OMITTABLE_ISSUES, type VerifiedFields } from "@/lib/verified-fields.mjs";

export type PublishOutcome =
  | { ok: true; resourceId: string; name: string; verified: boolean; published: boolean }
  | { ok: false; code: string; message: string; status: number };

function fail(code: string, message: string, status: number): PublishOutcome {
  return { ok: false, code, message, status };
}

function versionAtLeast(actual: string | null, minimum: string): boolean {
  if (!actual) return false;
  const a = actual.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const b = minimum.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) return true;
    if ((a[i] ?? 0) < (b[i] ?? 0)) return false;
  }
  return true;
}

function pick(source: Record<string, unknown> | null, keys: string[]): string {
  for (const key of keys) {
    const value = source?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export async function publishResult(
  id: string,
  actor: string,
  options: { automatic?: boolean; category?: string } = {},
): Promise<PublishOutcome> {
    const row = await db.verificationResult.findUnique({
      where: { id },
      include: {
        issues: true,
        run: { select: { status: true, verifierVersion: true, error: true } },
      },
    });
    if (!row) return fail("NOT_FOUND", "Verification result not found.", 404);

    if (
      row.checkedAt === null ||
      row.run.status !== "completed" ||
      row.run.error ||
      !versionAtLeast(row.run.verifierVersion, VERIFIER_MIN_VERSION)
    ) {
      return fail(
        "VERIFICATION_INCOMPLETE",
        "This candidate cannot be published until a successful supported verifier run has completed.",
        409,
      );
    }
    if (row.publishState === "published") {
      return fail("ALREADY_PUBLISHED", "This candidate is already published.", 409);
    }
    if (row.publishState === "canonical_match" || row.duplicateKind === "strong") {
      return fail(
        "CANONICAL_MATCH",
        "This candidate matches an existing canonical resource; publishing would duplicate it.",
        409,
      );
    }
    if (row.publishState === "excluded") {
      return fail("EXCLUDED_RECORD", "Excluded records cannot be published.", 409);
    }
    const gateOpen =
      row.publishState === "publish_eligible" ||
      (row.publishState === "held" && row.reviewState === "reviewed");
    if (!gateOpen) {
      return fail(
        "PUBLISH_GATE",
        "Only publish-eligible candidates or explicitly reviewed holds can be published.",
        409,
      );
    }
    // sourceJson holds admin-reviewed edits; candidateJson holds the staged
    // source. Both tolerant shapes are supported: canonical candidate keys
    // (url/location/source) and app/import keys (website/address/sourceNote).
    const source = (row.sourceJson ?? row.candidateJson) as Record<string, unknown> | null;
    const name = pick(source, ["name", "Resource_Name"]) || row.name;
    const category = options.category ?? row.category ?? pick(source, ["category", "Category"]);
    if (!name.trim() || name === "(unnamed record)" || !category.trim()) {
      return fail(
        "SCHEMA_MAPPING_INCOMPLETE",
        "Set the candidate's name and category (via review source edits) before publishing.",
        400,
      );
    }

    // Nothing unconfirmed is ever shown: there is no way to publish around this.
    const fields = (row.evidenceJson as { verified_fields?: VerifiedFields } | null)?.verified_fields;
    const blocking = row.issues.some(
      (issue) => issue.severity === "critical" && !OMITTABLE_ISSUES.has(issue.code) && issue.reviewState === "unresolved",
    );
    if (blocking) {
      return fail("UNRESOLVED_CRITICAL_ISSUES", "Resolve the critical issues before publishing.", 409);
    }
    if (row.organizationStatus !== ORG_VERIFIED || !fields?.website) {
      return fail("PUBLISH_GATE", "The checks did not confirm this record, so it cannot be shown.", 409);
    }

    const input = {
      name,
      description: fields.description,
      category: category.trim(),
      phoneRaw: fields.phone || null,
      email: fields.email || null,
      website: fields.website,
      address: fields.address || null,
      sourceNote:
        pick(source, ["source", "sourceNote", "Source_Document"]) || "verification-pipeline",
      acronym: fields.acronym || null,
      subcategory: null,
      tags: "",
      priority: 0,
      verified: true,
      published: true,
    } as Parameters<typeof createResourceRecordInTransaction>[1];

    try {
      const created = await db.$transaction(async (tx) => {
        const resource = await createResourceRecordInTransaction(tx, input, actor);
        await tx.verificationResult.update({
          where: { id },
          data: {
            publishState: "published",
            resourceId: resource.id,
            reviewState: "reviewed",
            resolvedAt: new Date(),
            resolvedBy: actor,
          },
        });
        await tx.auditLog.create({
          data: {
            action: "verification-publish",
            resourceId: resource.id,
            actor,
            summary: `Published verified candidate '${name}' to the directory`,
            details: JSON.stringify({ resultId: id, resourceId: resource.id }),
          },
        });
        return resource;
      });
      return {
        ok: true as const,
        resourceId: created.id,
        name: created.name,
        verified: created.verified,
        published: created.published,
      };
    } catch (error) {
      if (error instanceof ResourceIngestionError) {
        const status = error.code.startsWith("DUPLICATE_") ? 409 : 400;
        return fail(error.code, error.message, status);
      }
      throw error;
    }
}
