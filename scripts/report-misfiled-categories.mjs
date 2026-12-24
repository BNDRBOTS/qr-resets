// Read-only. Lists stored listings that the old categorizer may have filed under
// "victim-linked-programs" only because "voca" appears inside a longer word
// (advocacy, vocational). The database does not record whether a category was
// guessed or chosen, so nothing is changed: re-file each one from the admin page.
import { PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { resolvedDatabaseUrl } from "./storage-backend.mjs";

export function filedByVocaSubstring({ category, name, description }) {
  const text = `${name ?? ""} ${description ?? ""}`;
  return category === "victim-linked-programs"
    && /voca|vawa/i.test(text)
    && !/\bvoca\b|\bvawa\b|victim-linked|victim fund/i.test(text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new PrismaClient({ datasources: { db: { url: resolvedDatabaseUrl(process.env) } } });
  try {
    const rows = await db.resource.findMany({
      where: { category: "victim-linked-programs" },
      select: { id: true, name: true, description: true, category: true, published: true },
      orderBy: { name: "asc" },
    });
    const suspects = rows.filter(filedByVocaSubstring);
    for (const row of suspects) console.log(`${row.id}\t${row.published ? "public" : "hidden"}\t${row.name}`);
    console.log(`${suspects.length} of ${rows.length} victim-linked listings to check.`);
  } finally {
    await db.$disconnect();
  }
}
