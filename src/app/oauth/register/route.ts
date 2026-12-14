import { oauthJson, oauthReply, readJson } from "@/server/oauth";
import { registerClient } from "@/server/services/oauth";

export function POST(request: Request) {
  return oauthReply(async () => oauthJson(registerClient(await readJson(request)), 201));
}
