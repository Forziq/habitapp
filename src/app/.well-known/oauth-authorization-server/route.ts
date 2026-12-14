import { serverMetadata } from "@/server/services/oauth";

// The address comes from the environment, so it can't be worked out at build time.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(serverMetadata());
}
