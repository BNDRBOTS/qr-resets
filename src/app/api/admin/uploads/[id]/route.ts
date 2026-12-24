// One chunk (PUT), completion (POST), or the lines that could not be read (GET).
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdminRateLimited, apiError } from "@/lib/require-admin";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { appendChunk, CHUNK_BYTES, completeUpload, UploadError } from "@/lib/upload-pipeline";
import { parseWaitingUploads } from "@/lib/verification-worker";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

function failure(error: unknown) {
  if (error instanceof UploadError) return apiError(error.code, error.message, error.status);
  console.error("[api/admin/uploads/:id]", error);
  return apiError("INTERNAL", "The upload failed.", 500);
}

/** Read the request body, giving up as soon as it exceeds one chunk. */
async function readChunk(req: NextRequest): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let total = 0;
  if (!req.body) throw new UploadError("EMPTY_CHUNK", "The chunk was empty.");
  const reader = req.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    total += next.value.length;
    if (total > CHUNK_BYTES) {
      await reader.cancel();
      throw new UploadError("CHUNK_TOO_LARGE", "Chunk too large.", 413);
    }
    parts.push(next.value);
  }
  if (!total) throw new UploadError("EMPTY_CHUNK", "The chunk was empty.");
  return Buffer.concat(parts);
}

export async function PUT(req: NextRequest, { params }: Context) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.uploadChunk);
  if (blocked) return blocked;
  try {
    const offset = Number(req.nextUrl.searchParams.get("offset"));
    if (!Number.isInteger(offset) || offset < 0) return apiError("VALIDATION_ERROR", "Invalid offset.", 400);
    const upload = await appendChunk((await params).id, offset, await readChunk(req));
    return NextResponse.json({ ok: true, received: upload.received });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: NextRequest, { params }: Context) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.bulkImport);
  if (blocked) return blocked;
  try {
    const upload = await completeUpload((await params).id);
    void parseWaitingUploads();
    return NextResponse.json({ ok: true, status: upload.status });
  } catch (error) {
    return failure(error);
  }
}

export async function GET(req: NextRequest, { params }: Context) {
  const blocked = await requireAdminRateLimited(req, RATE_LIMITS.adminRead);
  if (blocked) return blocked;
  try {
    const upload = await db.upload.findUnique({ where: { id: (await params).id } });
    if (!upload) return apiError("NOT_FOUND", "Upload not found.", 404);
    const unread = (upload.report as { unread?: Array<{ line: number; text: string }> } | null)?.unread ?? [];
    return new NextResponse(unread.map((row) => `line ${row.line}\t${row.text}`).join("\n"), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="unread-lines.txt"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
