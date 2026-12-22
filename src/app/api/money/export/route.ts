import { getCurrentUser } from "@/server/auth/session";
import { verifyExportUrl } from "@/server/media-links";
import { moneyPdf } from "@/server/money-pdf";
import { ServiceError } from "@/server/services/errors";
import { EXPORT_FORMATS, exportFileName, moneyCsv, moneyExport, type ExportFormat } from "@/server/services/money-export";

const TYPES: Record<ExportFormat, string> = { csv: "text/csv; charset=utf-8", pdf: "application/pdf" };

/** One money list as a file: for Egor when he's signed in, or for whoever has a link signed minutes ago. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const get = (name: string) => searchParams.get(name) ?? "";
  const params = { listId: Number(get("list")), from: get("from"), to: get("to"), format: get("format") };
  if (!verifyExportUrl(params, searchParams.get("exp"), searchParams.get("sig")) && !(await getCurrentUser())) {
    return new Response("Sign in, or ask for a new link.", { status: 401 });
  }
  const format = EXPORT_FORMATS.find((one) => one === params.format);
  if (!format) return new Response("Choose csv or pdf.", { status: 400 });
  try {
    const data = moneyExport(params);
    // The mark at the start tells Excel the file is UTF-8, so € survives.
    const body = format === "csv" ? `\uFEFF${moneyCsv(data)}` : new Uint8Array(await moneyPdf(data));
    return new Response(body, {
      headers: {
        "Content-Type": TYPES[format],
        "Content-Disposition": `attachment; filename="${exportFileName(data, format)}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof ServiceError) return new Response(error.message, { status: error.code === "not_found" ? 404 : 400 });
    throw error;
  }
}
