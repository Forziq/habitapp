import { authenticate } from "@/server/auth/api-token";
import { widgetCountdowns } from "@/server/services/countdowns";
import { verifyWidgetToken } from "@/server/services/tokens";

/** The countdowns' names, dates and times for the Home Screen widget. Its token works here and nowhere else. */
export async function GET(request: Request) {
  const token = authenticate(request, { verify: verifyWidgetToken });
  if (token instanceof Response) return token;
  return Response.json({ countdowns: widgetCountdowns() }, { headers: { "Cache-Control": "no-store" } });
}
