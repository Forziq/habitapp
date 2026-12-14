import { oauthJson, oauthReply, readForm } from "@/server/oauth";
import { revokeConnection } from "@/server/services/oauth";

export function POST(request: Request) {
  return oauthReply(async () => {
    revokeConnection(await readForm(request));
    return oauthJson({});
  });
}
