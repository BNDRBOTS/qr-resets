"use client";

// What became of each uploaded file, in numbers.

import { useQuery } from "@tanstack/react-query";

interface UploadRow {
  id: string;
  filename: string;
  createdAt: string;
  status: "receiving" | "uploaded" | "parsing" | "verifying" | "done" | "failed";
  error: string | null;
  records: number;
  merged: number;
  unread: number;
  warnings: string[];
  total: number;
  checked: number;
  published: number;
  updated: number;
  alreadyListed: number;
  held: number;
}

const LABEL: Record<UploadRow["status"], string> = {
  receiving: "Not finished (choose the same file again to resume)",
  uploaded: "Waiting to be read",
  parsing: "Reading",
  verifying: "Checking websites",
  done: "Done",
  failed: "Failed",
};

export function AdminUploads() {
  const query = useQuery({
    queryKey: ["admin-uploads"],
    queryFn: async () => {
      const response = await fetch("/api/admin/uploads", { cache: "no-store" });
      if (!response.ok) throw new Error(`Uploads could not be loaded (${response.status})`);
      return (await response.json()) as { uploads: UploadRow[] };
    },
    refetchInterval: 5_000,
  });
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{(query.error as Error).message}</p>;
  const uploads = query.data?.uploads ?? [];
  if (!uploads.length) return null;

  return (
    <section aria-label="Uploads" className="rounded-xl border border-border/70 bg-card/35 p-5">
      <h3 className="text-lg font-semibold text-foreground">Uploads</h3>
      <ul className="mt-3 space-y-3">
        {uploads.map((upload) => (
          <li key={upload.id} className="rounded-lg border border-border/60 p-3 text-sm">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0 break-all font-medium text-foreground">{upload.filename}</span>
              <span className="text-xs text-muted-foreground">{LABEL[upload.status]}</span>
            </p>
            {upload.status === "verifying" ? (
              <progress className="mt-2 h-2 w-full" value={upload.checked} max={upload.total || 1} aria-label={`Checked ${upload.checked} of ${upload.total}`} />
            ) : null}
            {upload.total ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {[
                  `${upload.records} records`,
                  `${upload.merged} copies merged`,
                  `${upload.checked} of ${upload.total} checked`,
                  `${upload.published} published`,
                  `${upload.updated} existing cards improved`,
                  `${upload.alreadyListed} already listed`,
                  `${Math.max(0, upload.held - (upload.total - upload.checked))} not confirmed (not public)`,
                ].join(" · ")}
              </p>
            ) : null}
            {upload.error ? <p className="mt-1 text-xs text-destructive">{upload.error}</p> : null}
            {upload.warnings.map((warning) => <p key={warning} className="mt-1 text-xs text-muted-foreground">{warning}</p>)}
            {upload.unread ? (
              <p className="mt-1 text-xs">
                <a className="underline underline-offset-4" href={`/api/admin/uploads/${upload.id}`} download>
                  Download {upload.unread} line{upload.unread === 1 ? "" : "s"} that could not be read
                </a>
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
