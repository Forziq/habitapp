import { oauthJson, oauthReply, readForm } from "@/server/oauth";
import { exchange } from "@/server/services/oauth";

export function POST(request: Request) {
  return oauthReply(async () => oauthJson(exchange(await readForm(request))));
}
