import { openApiDocument } from "@/server/api/openapi";

// Public and the same for everyone: it describes the API but holds no data.
export const dynamic = "force-static";

export function GET() {
  return Response.json(openApiDocument());
}
