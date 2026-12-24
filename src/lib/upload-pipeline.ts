// Uploads: chunks are written to disk as they arrive, then a background job
// reads the file, merges copies and stages records for verification. The job is
// a database row, so a restart resumes it.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { db } from "@/lib/db";
import { DocumentRejectedError, ingestFile } from "@/lib/document-ingest";
import { inferCategorySlug } from "@/lib/resource-ingestion-core.mjs";
import { toStagedSource } from "@/lib/resource-ingestion";
import { groupCopies } from "@/lib/upload-grouping.mjs";
import { mapCategorySlug, stageVerificationRun } from "@/lib/verification-pipeline";

export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
export const CHUNK_BYTES = 512 * 1024;
/** Each batch is verified and published on its own, so results appear early. */
const RECORDS_PER_RUN = 250;
const MAX_REJECTS_KEPT = 2000;
const STALE_MS = 15 * 60 * 1000;

export class UploadError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export function uploadPath(id: string): string {
  return join(process.env.BNDR_DATA_DIR ?? join(process.cwd(), ".data"), "uploads", id);
}

export async function startUpload(input: { filename: string; size: number; sha256: string; actor: string }) {
  if (input.size > MAX_UPLOAD_BYTES) {
    throw new UploadError("FILE_TOO_LARGE", `The limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB per file.`, 413);
  }
  // Choosing the same file again continues an interrupted transfer.
  const partial = await db.upload.findFirst({
    where: { sha256: input.sha256, size: input.size, status: "receiving", actor: input.actor },
  });
  if (partial) return partial;
  const created = await db.upload.create({ data: input });
  await mkdir(join(uploadPath(created.id), ".."), { recursive: true });
  await (await open(uploadPath(created.id), "w")).close();
  return created;
}

export async function appendChunk(id: string, offset: number, chunk: Buffer) {
  const upload = await db.upload.findUnique({ where: { id } });
  if (!upload) throw new UploadError("NOT_FOUND", "Upload not found.", 404);
  if (upload.status !== "receiving") throw new UploadError("NOT_RECEIVING", "This upload is already complete.", 409);
  // A chunk sent twice (a retry) is acknowledged without being written again.
  if (offset + chunk.length <= upload.received) return upload;
  if (offset !== upload.received) throw new UploadError("WRONG_OFFSET", "Resume from the received position.", 409);
  if (offset + chunk.length > upload.size) throw new UploadError("TOO_MUCH_DATA", "More data than announced.");
  const file = await open(uploadPath(id), "r+");
  try {
    await file.write(chunk, 0, chunk.length, offset);
  } finally {
    await file.close();
  }
  return db.upload.update({ where: { id }, data: { received: offset + chunk.length } });
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export async function completeUpload(id: string) {
  const upload = await db.upload.findUnique({ where: { id } });
  if (!upload) throw new UploadError("NOT_FOUND", "Upload not found.", 404);
  if (upload.status !== "receiving") return upload;
  if (upload.received !== upload.size || (await stat(uploadPath(id))).size !== upload.size) {
    throw new UploadError("INCOMPLETE", "Not every part of the file has arrived.", 409);
  }
  if ((await hashFile(uploadPath(id))) !== upload.sha256) {
    await db.upload.update({ where: { id }, data: { status: "failed", error: "The file arrived damaged. Upload it again." } });
    throw new UploadError("CHECKSUM_MISMATCH", "The file arrived damaged. Upload it again.", 409);
  }
  return db.upload.update({ where: { id }, data: { status: "uploaded" } });
}

async function parseUpload(id: string): Promise<void> {
  const upload = await db.upload.findUniqueOrThrow({ where: { id } });
  const report = await ingestFile(uploadPath(id));
  if (!report.records.length) {
    throw new DocumentRejectedError("No resource records were found in this file.");
  }
  const sources = groupCopies(report.records.map((record) => {
    const slug = mapCategorySlug(record.category) ??
      inferCategorySlug(record.category, record.name, record.description);
    return toStagedSource(record, slug);
  }));
  const runIds: string[] = [];
  for (let start = 0; start < sources.length; start += RECORDS_PER_RUN) {
    const runId = `${id}-${start / RECORDS_PER_RUN + 1}`;
    runIds.push(runId);
    if (await db.verificationRun.findUnique({ where: { id: runId }, select: { id: true } })) continue;
    await stageVerificationRun({
      id: runId,
      actor: upload.actor,
      origin: "upload",
      candidates: sources.slice(start, start + RECORDS_PER_RUN).map((source) => ({ source })),
    });
    await db.upload.update({ where: { id }, data: { heartbeatAt: new Date() } });
  }
  await db.upload.update({
    where: { id },
    data: {
      status: "parsed",
      error: null,
      report: {
        runIds,
        records: report.records.length + report.duplicates.length,
        merged: report.duplicates.length + report.records.length - sources.length,
        unreadCount: report.unassigned.length,
        unread: report.unassigned.slice(0, MAX_REJECTS_KEPT),
        warnings: report.warnings,
      },
    },
  });
  await rm(uploadPath(id), { force: true });
}

/** Claim and parse one waiting upload. Returns false when there was none. */
export async function processNextUpload(): Promise<boolean> {
  const next = await db.upload.findFirst({
    where: {
      OR: [{ status: "uploaded" }, { status: "parsing", heartbeatAt: { lt: new Date(Date.now() - STALE_MS) } }],
    },
    orderBy: { createdAt: "asc" },
  });
  if (!next) return false;
  const claimed = await db.upload.updateMany({
    where: { id: next.id, status: next.status, attempts: next.attempts },
    data: { status: "parsing", heartbeatAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return true;
  try {
    await parseUpload(next.id);
  } catch (error) {
    console.error("[upload] parse failed", next.id, error);
    // A problem with the file will not fix itself; anything else gets two retries.
    const final = error instanceof DocumentRejectedError || next.attempts + 1 >= 3;
    await db.upload.update({
      where: { id: next.id },
      data: {
        status: final ? "failed" : "uploaded",
        error: error instanceof DocumentRejectedError ? error.message : "The file could not be processed.",
      },
    });
  }
  return true;
}

/** Progress per upload, counted from the verification results it produced. */
export async function listUploads() {
  const uploads = await db.upload.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return Promise.all(uploads.map(async (upload) => {
    const report = (upload.report ?? {}) as {
      runIds?: string[]; records?: number; merged?: number; unreadCount?: number; warnings?: string[];
    };
    const runIds = report.runIds ?? [];
    const where = { runId: { in: runIds } };
    const [states, checked, updated, runs] = await Promise.all([
      db.verificationResult.groupBy({ by: ["publishState"], where, _count: { _all: true } }),
      db.verificationResult.count({ where: { ...where, checkedAt: { not: null } } }),
      db.verificationResult.count({ where: { ...where, publishState: "canonical_match", resolvedAt: { not: null } } }),
      db.verificationRun.findMany({ where: { id: { in: runIds } }, select: { status: true, error: true } }),
    ]);
    const count = (state: string) => states.find((row) => row.publishState === state)?._count._all ?? 0;
    const total = states.reduce((sum, row) => sum + row._count._all, 0);
    const failed = runs.find((run) => run.status === "failed");
    const done = runs.length > 0 && runs.every((run) => run.status === "completed" || run.status === "failed");
    const status = upload.status !== "parsed" ? upload.status : failed && done ? "failed" : done ? "done" : "verifying";
    return {
      id: upload.id,
      filename: upload.filename,
      createdAt: upload.createdAt,
      status,
      size: upload.size,
      received: upload.received,
      error: upload.error ?? runs.find((run) => run.error)?.error ?? null,
      records: report.records ?? 0,
      merged: report.merged ?? 0,
      unread: report.unreadCount ?? 0,
      warnings: report.warnings ?? [],
      total,
      checked,
      published: count("published"),
      updated,
      alreadyListed: count("canonical_match") - updated,
      held: count("held") + count("excluded"),
    };
  }));
}
