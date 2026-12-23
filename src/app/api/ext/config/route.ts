import { configPut } from "@/lib/extension/config";
import { answer, forExtension, logExtension, readBody } from "@/server/api/extension";
import { pullForExtension, putExtensionConfig } from "@/server/services/extension";

/** The extension's settings, when each part was last saved, and how the trading session is going. */
export async function GET(request: Request) {
  return forExtension(request, () => answer(pullForExtension()));
}

/** Settings saved in the extension. For each part the newer save wins. */
export async function PUT(request: Request) {
  return forExtension(request, async (token) => {
    const body = await readBody(request, configPut);
    if ("refused" in body) return body.refused;
    const result = putExtensionConfig(body.data);
    if (result.accepted.length > 0) logExtension(token, "update", `Changed the extension's settings (${result.accepted.join(", ")})`);
    return answer(result);
  });
}
