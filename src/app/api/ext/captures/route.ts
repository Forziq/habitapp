import { captureBatch } from "@/lib/extension/captures";
import { answer, forExtension, logExtension, readBody } from "@/server/api/extension";
import { storeCaptures } from "@/server/services/extension-captures";
import { activeWallet } from "@/server/services/solana-sync";

/** What the extension saw at each buy, up to 50 at a time. Sending one again only brings a better recap. */
export async function POST(request: Request) {
  return forExtension(request, async (token) => {
    const body = await readBody(request, captureBatch);
    if ("refused" in body) return body.refused;
    const wallet = activeWallet();
    if (!wallet) return answer({ error: "no_wallet" }, 409);
    const { accepted, added } = storeCaptures(wallet.id, body.data.captures);
    if (added > 0) logExtension(token, "create", `The extension sent ${added} ${added === 1 ? "capture" : "captures"} of a buy`);
    return answer({ accepted });
  });
}
