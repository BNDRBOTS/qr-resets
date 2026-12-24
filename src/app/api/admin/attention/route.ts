// Everything that needs an admin's eyes, read live from the database.
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminRateLimited, apiError } from "@/lib/require-admin";
import { RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const CARD = {
  id: true, name: true, verified: true, published: true,
  website: true, phoneRaw: true, email: true,
} as const;

export async function GET(req: NextRequest) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.adminRead);
  if (blocked) return blocked;
  try {
    const [hidden, failed, runs] = await Promise.all([
      db.resource.findMany({
        where: { published: true, verified: false },
        select: CARD,
        orderBy: { name: "asc" },
      }),
      // Uploaded records that did not become a card and were not set aside by an admin.
      db.verificationResult.findMany({
        where: {
          resourceId: null,
          checkedAt: { not: null },
          OR: [{ publishState: "held" }, { publishState: "excluded", reviewState: "unreviewed" }],
        },
        select: {
          id: true, name: true, category: true, publishState: true, errorsJson: true, organizationStatus: true,
          evidenceJson: true,
          issues: { where: { severity: "critical" }, select: { code: true, currentValue: true, suggestedValue: true } },
          run: { select: { status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 2000,
      }),
      db.verificationRun.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    const problems = runs
      .filter((run) => run.status !== "completed" || run.error)
      .map((run) => ({ id: run.id, status: run.status, error: run.error, createdAt: run.createdAt }));
    // Only the confirmed website leaves the server; uploaded text never does.
    const rows = failed.map(({ evidenceJson, ...row }) => ({
      ...row,
      website: (evidenceJson as { verified_fields?: { website?: string } } | null)?.verified_fields?.website ?? "",
    }));
    return NextResponse.json({ ok: true, hidden, failed: rows, problems });
  } catch (error) {
    console.error("[api/admin/attention GET]", error);
    return apiError("INTERNAL", "Failed to load the items that need attention.", 500);
  }
}
