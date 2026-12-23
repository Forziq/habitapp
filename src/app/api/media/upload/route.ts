import { MAX_UPLOAD_BYTES, MediaError, removeImage, storeImage } from "@/server/media";
import { imageUrl, verifyUploadUrl } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { ServiceError } from "@/server/services/errors";
import { addMoneyShot } from "@/server/services/money-shots";
import { addPlanScreenshot, planExists } from "@/server/services/trade-plans";
import { addScreenshot, startSession, tradeExists } from "@/server/services/trading";
import { saveTradingDay } from "@/server/services/trading-days";

/** Takes one image through a signed upload link (from a server action, or Claude's add_trading_screenshot): a journal or money screenshot, or a capture's photo. */
export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const target = verifyUploadUrl(searchParams.get("to"), searchParams.get("exp"), searchParams.get("sig"));
  if (!target) return Response.json({ error: "This upload link has expired. Try again." }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "That image is over 15 MB." }, { status: 413 });
  }
  if (target.kind === "trade" && !tradeExists(target.tradeId)) return Response.json({ error: "Unknown trade." }, { status: 404 });
  if (target.kind === "plan" && !planExists(target.planId)) return Response.json({ error: "Unknown planned trade." }, { status: 404 });
  try {
    // Every journal image is stored under trade/, whatever it ends up on.
    const image = await storeImage(target.kind === "capture" || target.kind === "money" ? target.kind : "trade", Buffer.from(await request.arrayBuffer()));
    try {
      if (target.kind === "trade") addScreenshot(target.tradeId, image);
      else if (target.kind === "plan") addPlanScreenshot(target.planId, image, target.after);
      else if (target.kind === "session") startSession({ date: target.date }, [image]);
      else if (target.kind === "wrap_up") saveTradingDay({ date: target.date }, [image]);
      else if (target.kind === "money") addMoneyShot(image.key);
    } catch (error) {
      await removeImage(image.key);
      throw error;
    }
    return Response.json({ ...image, thumb: imageUrl(image.key, "thumb") });
  } catch (error) {
    if (error instanceof MediaError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: 404 });
    reportError("[media] upload failed", error);
    return Response.json({ error: "Couldn't save the image. Try again." }, { status: 502 });
  }
}
