import { handleRest } from "@/server/api/rest";

async function handle(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return handleRest(request, (await params).path);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
