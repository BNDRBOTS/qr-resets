// List uploads with their progress, or announce a new file.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, requireAdminRateLimited, apiError } from "@/lib/require-admin";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { CHUNK_BYTES, listUploads, MAX_UPLOAD_BYTES, startUpload, UploadError } from "@/lib/upload-pipeline";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  filename: z.string().trim().min(1).max(500),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export async function GET(req: NextRequest) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.adminRead);
  if (blocked) return blocked;
  try {
    return NextResponse.json({ ok: true, maxBytes: MAX_UPLOAD_BYTES, uploads: await listUploads() });
  } catch (error) {
    console.error("[api/admin/uploads GET]", error);
    return apiError("INTERNAL", "Failed to load uploads.", 500);
  }
}

export async function POST(req: NextRequest) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.bulkImport);
  if (blocked) return blocked;
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return apiError("VALIDATION_ERROR", "Choose a file that is not empty.", 400);
    const actor = (await getAdminSession())?.user?.email;
    if (!actor) return apiError("UNAUTHORIZED", "Authentication required.", 401);
    const upload = await startUpload({ ...parsed.data, actor });
    return NextResponse.json({ ok: true, id: upload.id, received: upload.received, chunkBytes: CHUNK_BYTES });
  } catch (error) {
    if (error instanceof UploadError) return apiError(error.code, error.message, error.status);
    console.error("[api/admin/uploads POST]", error);
    return apiError("INTERNAL", "Failed to start the upload.", 500);
  }
}
