import { handleMcp } from "@/server/api/mcp";
import { errorResponse } from "@/server/auth/api-token";

export function POST(request: Request) {
  return handleMcp(request);
}

// Stateless: there is no stream to reopen and no session to end.
function notAllowed() {
  return errorResponse(405, "method_not_allowed", "Use POST.", { Allow: "POST" });
}

export { notAllowed as GET, notAllowed as DELETE };
