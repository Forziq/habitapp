import { createHash } from "node:crypto";
import { env } from "@/server/env";
import { DEMO_TAKES_NO_IMAGES, MAX_UPLOAD_BYTES, MediaError, removeImage, storeImage } from "@/server/media";
import { imageUrl, verifyUploadUrl } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { ServiceError } from "@/server/services/errors";
import { setCaptureShot } from "@/server/services/extension-captures";
import { addMoneyShot } from "@/server/services/money-shots";
import { addOldShot, oldShotTrade } from "@/server/services/solana-attach";
import { addSetupExample, setupExists } from "@/server/services/setups";
import { addTaskImage, taskExists } from "@/server/services/task-images";
import { addPlanScreenshot, planExists } from "@/server/services/trade-plans";
import { addScreenshot, startSession, tradeExists } from "@/server/services/trading";
import { saveTradingDay } from "@/server/services/trading-days";

/**
 * Takes one image through a signed upload link: from a server action, Claude's add_trading_screenshot, the Chrome
 * extension (which uses PUT) or the script that copies the old journal's screenshots, which checks the checksum.
 */
async function upload(request: Request) {
  const { searchParams } = new URL(request.url);
  const target = verifyUploadUrl(searchParams.get("to"), searchParams.get("exp"), searchParams.get("sig"));
  if (!target) return Response.json({ error: "This upload link has expired. Try again." }, { status: 403 });
  if (env.demo) return Response.json({ error: DEMO_TAKES_NO_IMAGES }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "That image is over 15 MB." }, { status: 413 });
  }
  if (target.kind === "trade" && !tradeExists(target.tradeId)) return Response.json({ error: "Unknown trade." }, { status: 404 });
  if (target.kind === "plan" && !planExists(target.planId)) return Response.json({ error: "Unknown planned trade." }, { status: 404 });
  if (target.kind === "task" && !taskExists(target.taskId)) return Response.json({ error: "Unknown task." }, { status: 404 });
  if (target.kind === "setup" && !setupExists(target.setupId)) return Response.json({ error: "Unknown setup." }, { status: 404 });
  try {
    if (target.kind === "old") oldShotTrade(target.shotId);
    const bytes = Buffer.from(await request.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    // Every journal image is stored under trade/, whatever it ends up on.
    const image = await storeImage(target.kind === "capture" || target.kind === "money" || target.kind === "task" ? target.kind : "trade", bytes);
    try {
      if (target.kind === "trade") addScreenshot(target.tradeId, image);
      else if (target.kind === "plan") addPlanScreenshot(target.planId, image, target.after);
      else if (target.kind === "session") startSession({ date: target.date, side: target.side }, [image]);
      else if (target.kind === "wrap_up") saveTradingDay({ date: target.date, side: target.side }, [image]);
      else if (target.kind === "task") addTaskImage(target.taskId, image);
      else if (target.kind === "setup") addSetupExample(target.setupId, image);
      else if (target.kind === "money") addMoneyShot(image.key);
      else if (target.kind === "old") addOldShot(target.shotId, image, sha256);
      else if (target.kind === "shot") {
        const replaced = setCaptureShot(target.captureId, image);
        if (replaced) await removeImage(replaced);
      }
    } catch (error) {
      await removeImage(image.key);
      throw error;
    }
    return Response.json({ ...image, sha256, thumb: imageUrl(image.key, "thumb") });
  } catch (error) {
    if (error instanceof MediaError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof ServiceError) return Response.json({ error: error.message }, { status: error.code === "conflict" ? 409 : 404 });
    reportError("[media] upload failed", error);
    return Response.json({ error: "Couldn't save the image. Try again." }, { status: 502 });
  }
}

export { upload as POST, upload as PUT };
