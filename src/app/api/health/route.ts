import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

export async function GET() {
  try {
    getDb().get(sql`SELECT 1`);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
