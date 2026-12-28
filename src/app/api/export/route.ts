import { getAppContext } from "@/server/queries";
import { exportEverything, exportJson } from "@/server/services/export";

export async function GET() {
  const { today } = await getAppContext();
  return new Response(exportJson(exportEverything()), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="habit-export-${today}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
