import { getCurrentUser } from "@/server/auth/session";
import { videoPicture } from "@/server/services/learning";

/** A video's picture by way of the app, so the browser asks YouTube for nothing until a video is opened. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const picture = /^\d{1,9}$/.test(id) ? await videoPicture(Number(id)) : null;
  if (!picture) return new Response("Not found.", { status: 404 });
  return new Response(picture, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" } });
}
