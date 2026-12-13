// Apple Reminders' way in. The only API route outside src/app: route handlers refuse WebDAV
// methods such as PROPFIND. next.config.ts sends /dav/… here.
import type { NextApiRequest, NextApiResponse } from "next";
import { handleDav } from "@/server/dav/handler";

export const config = { api: { bodyParser: false } };

const MAX_BODY_BYTES = 256 * 1024;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return res.status(413).end();
    chunks.push(chunk);
  }
  const method = req.method ?? "GET";
  const headers = Object.entries(req.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : []));
  const response = await handleDav(
    new Request(new URL(req.url ?? "/", "http://localhost"), {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
    }),
  );
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}
