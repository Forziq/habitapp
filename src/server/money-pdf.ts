// The PDF summary of a money list: income, expenses and what is left, in all and by month.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { fullDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { MoneyExport } from "@/server/services/money-export";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 56;
const RIGHT = A4.width - MARGIN;
/** Where the three figures of a row end. */
const COLUMNS = [330, 435, RIGHT];
const INK = rgb(0.04, 0.07, 0.13);
const QUIET = rgb(0.34, 0.38, 0.48);
const LINE = rgb(0.82, 0.84, 0.89);

const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The built-in fonts only know Western European letters: others lose their accent, or become a question mark. */
export function printable(text: string, font: Pick<PDFFont, "getCharacterSet">): string {
  const known = new Set(font.getCharacterSet());
  const has = (letter: string) => known.has(letter.codePointAt(0)!);
  return [...text.normalize("NFC")]
    .map((letter) => {
      if (has(letter)) return letter;
      if (letter === "−") return "-";
      const plain = letter.normalize("NFD").replace(/\p{M}/gu, "");
      return plain !== "" && [...plain].every(has) ? plain : "?";
    })
    .join("");
}

export async function moneyPdf(data: MoneyExport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const period = `${fullDate(data.from)} to ${fullDate(data.to)}`;
  pdf.setTitle(printable(`${data.list.name}, ${period}`, regular));

  let page: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };
  const text = (value: string, x: number, { font = regular, size = 10, color = INK, end = false } = {}) => {
    const shown = printable(value, font);
    page.drawText(shown, { x: end ? x - font.widthOfTextAtSize(shown, size) : x, y, size, font, color });
  };
  const rule = () => page.drawLine({ start: { x: MARGIN, y: y - 7 }, end: { x: RIGHT, y: y - 7 }, thickness: 0.6, color: LINE });
  const row = (label: string, figures: string[], font: PDFFont, color = INK) => {
    text(label, MARGIN, { font, color });
    figures.forEach((figure, index) => text(figure, COLUMNS[index], { font, color, end: true }));
    rule();
    y -= 22;
  };
  const header = () => row("Month", ["Income", "Expenses", "Net"], regular, QUIET);

  newPage();
  y -= 10;
  text(data.list.name, MARGIN, { font: bold, size: 22 });
  y -= 22;
  text(period, MARGIN, { size: 11, color: QUIET });
  y -= 40;

  if (data.totals.length === 0) text("No entries in these dates.", MARGIN, { size: 11 });
  for (const { currency, income, expense, months } of data.totals) {
    const money = (minor: number) => formatMoney(minor, currency);
    if (y < MARGIN + 160) newPage();
    text(currency, MARGIN, { font: bold, size: 13 });
    y -= 26;
    header();
    for (const month of months) {
      if (y < MARGIN + 40) {
        newPage();
        header();
      }
      row(monthName.format(new Date(`${month.month}-01T00:00:00Z`)), [money(month.income), money(month.expense), money(month.income - month.expense)], regular);
    }
    row("Total", [money(income), money(expense), money(income - expense)], bold);
    y -= 24;
  }
  if (data.entries.length > 0) {
    if (y < MARGIN + 20) newPage();
    text(`${data.entries.length} ${data.entries.length === 1 ? "entry" : "entries"}. Each one is in the CSV export.`, MARGIN, { size: 9, color: QUIET });
  }
  return pdf.save();
}
