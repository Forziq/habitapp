import { LOOKS } from "@/lib/page-design";
import { getCurrentUser } from "@/server/auth/session";
import { designDocument, designPolicy } from "@/server/page-document";
import { designHtml } from "@/server/services/media-pages";

/**
 * A page Claude designed, for the frame on its collection or tab. Its code hasn't been read by anyone, so it comes with a
 * policy that gives it nothing: no cookies, storage or network, also when this address is opened by itself.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Sign in first.", { status: 401, headers: designPolicy() });
  const design = designHtml(Number((await params).id));
  if (!design) return new Response("Not found.", { status: 404, headers: designPolicy() });
  const { searchParams } = new URL(request.url);
  const look = LOOKS.find((one) => one === searchParams.get("look")) ?? "light";
  return new Response(await designDocument(design, look, searchParams.has("calm")), { headers: { ...designPolicy(), "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
