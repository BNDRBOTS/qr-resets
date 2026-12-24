// Browser side of the chunked upload: hash, send in parts, resume, retry.

async function answer<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? `Upload failed (${response.status})`);
  return data as T;
}

async function retry<T>(send: () => Promise<Response>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await send();
      if (response.status < 500 || attempt === 4) return await answer<T>(response);
    } catch (error) {
      // fetch rejects with TypeError when the connection drops; anything else is final.
      if (!(error instanceof TypeError) || attempt === 4) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
}

export async function uploadFile(file: Blob, filename: string, onProgress: (share: number) => void): Promise<void> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const started = await answer<{ id: string; received: number; chunkBytes: number }>(
    await fetch("/api/admin/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename, size: file.size, sha256 }),
    }),
  );
  let sent = started.received;
  while (sent < file.size) {
    const part = file.slice(sent, sent + started.chunkBytes);
    const offset = sent;
    const result = await retry<{ received: number }>(() =>
      fetch(`/api/admin/uploads/${started.id}?offset=${offset}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: part,
      }),
    );
    if (result.received <= sent) throw new Error("The upload stopped making progress. Try again.");
    sent = result.received;
    onProgress(sent / file.size);
  }
  await retry(() => fetch(`/api/admin/uploads/${started.id}`, { method: "POST" }));
}
