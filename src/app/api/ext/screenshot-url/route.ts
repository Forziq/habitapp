import { shotRequest } from "@/lib/extension/captures";
import { answer, forExtension, readBody } from "@/server/api/extension";
import { env } from "@/server/env";
import { uploadUrl } from "@/server/media-links";
import { captureIdOf } from "@/server/services/extension-captures";

/** Where to PUT the screenshot of a capture that has been sent. A second upload replaces the first. */
export async function POST(request: Request) {
  return forExtension(request, async () => {
    const body = await readBody(request, shotRequest);
    if ("refused" in body) return body.refused;
    const captureId = captureIdOf(body.data.clientCaptureId);
    if (captureId === null) return answer({ error: "unknown_capture" }, 404);
    return answer({ path: `captures/${captureId}`, signedUrl: new URL(uploadUrl({ kind: "shot", captureId }), env.appUrl).href });
  });
}
