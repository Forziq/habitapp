import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no session cookie → login page. Every page, action
// and route handler still verifies the session against the database.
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
    "/((?!login|api/health|cal/|manifest\\.webmanifest|sw\\.js|icons/|splash/|favicon\\.ico|apple-touch-icon\\.png|_next/static|_next/image).*)",
  ],
};
