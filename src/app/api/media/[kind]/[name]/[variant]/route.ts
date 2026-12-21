import { readImage } from "@/server/media";
import { LINK_SECONDS, VARIANTS, verifyImageUrl, type Variant } from "@/server/media-links";
import { reportError } from "@/server/report-error";

/** Serves one stored image through a signed link. */
export async function GET(request: Request, { params }: { params: Promise<{ kind: string; name: string; variant: string }> }) {
  const { kind, name, variant } = await params;
  const key = `${kind}/${name}`;
  const { searchParams } = new URL(request.url);
  if (!(VARIANTS as readonly string[]).includes(variant) || !verifyImageUrl(key, variant as Variant, searchParams.get("exp"), searchParams.get("sig"))) {
    return new Response("This link has expired.", { status: 403 });
  }
  try {
    const bytes = await readImage(key, variant as Variant);
    if (!bytes) return new Response("Not found.", { status: 404 });
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/webp", "Cache-Control": `private, max-age=${LINK_SECONDS}`, "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    reportError("[media] read failed", error);
    return new Response("Couldn't load the image.", { status: 502 });
  }
}
