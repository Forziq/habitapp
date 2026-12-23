import { passBatch } from "@/lib/extension/captures";
import { answer, forExtension, logExtension, readBody } from "@/server/api/extension";
import { storePasses } from "@/server/services/extension-captures";

/** Tokens Egor looked at and left alone, up to 50 at a time. */
export async function POST(request: Request) {
  return forExtension(request, async (token) => {
    const body = await readBody(request, passBatch);
    if ("refused" in body) return body.refused;
    const { accepted, added } = storePasses(body.data.passes);
    if (added > 0) logExtension(token, "create", `The extension sent ${added} passed ${added === 1 ? "token" : "tokens"}`);
    return answer({ accepted });
  });
}
