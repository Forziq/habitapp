import { MAX_UPLOAD_BYTES, MediaError, removeImage, storeImage } from "@/server/media";
import { imageUrl, verifyUploadUrl } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { ServiceError } from "@/server/services/errors";
import { addScreenshot, tradeExists } from "@/server/services/trading";

/** Takes one image through a signed upload link (from a server action): a trade's screenshot or a capture's photo. */
export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const target = verifyUploadUrl(searchParams.get("to"), searchParams.get("exp"), searchParams.get("sig"));
  if (!target) return Response.json({ error: "This upload link has expired. Try again." }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "That image is over 15 MB." }, { status: 413 });
  }
  if (target.kind === "trade" && !tradeExists(target.tradeId)) return Response.json({ error: "Unknown trade." }, { status: 404 });
  try {
    const image = await storeImage(target.kind, Buffer.from(await request.arrayBuffer()));
    if (target.kind === "trade") {
      try {
        addScreenshot(target.tradeId, image);
      } catch (error) {
        await removeImage(image.key);
        throw error;
      }
    }
    return Response.json({ key: image.key, thumb: imageUrl(image.key, "thumb") });
  } catch (error) {
    if (error instanceof MediaError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: 404 });
    reportError("[media] upload failed", error);
    return Response.json({ error: "Couldn't save the image. Try again." }, { status: 502 });
  }
}
