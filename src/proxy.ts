import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no session cookie → login page. Every page, action
// and route handler still verifies the session against the database. The API and
// MCP paths are left out because they take a Bearer token instead, media and money
// export links because they can be signed, and the ready-made shortcuts because the
// Shortcuts app fetches them itself. They hold no secret.
const SESSION_COOKIE = "habit_session";

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!login|api/health|api/v1/|api/ext/|api/mt5/|api/widget/|api/media/|api/money/export$|mcp$|cal/|dav(?:/|$)|\\.well-known/|oauth/(?:register|token|revoke)$|manifest\\.webmanifest|sw\\.js|icons/|splash/|shortcuts/|favicon\\.ico|apple-touch-icon\\.png|_next/static|_next/image).*)",
  ],
};
