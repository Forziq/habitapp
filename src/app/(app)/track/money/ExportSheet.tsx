"use client";

import { useEffect, useState } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { StatTile } from "@/components/StatTile";
import { useToast } from "@/components/Toast";
import { addMonths, formatMoney, mainCurrency, monthRange } from "@/lib/money";
import { previewExport } from "@/server/actions/money";
import type { MoneyListItem, Sum } from "@/server/services/money";
import { ListPicker } from "./shared";

type Props = { open: boolean; onClose: () => void; today: string; lists: MoneyListItem[]; list: number };
type Range = { from: string; to: string };
type Preview = { entries: number; totals: Sum[] } | { error: string };

function rangesFor(today: string): { label: string; range: Range }[] {
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  return [
    { label: "This month", range: monthRange(month) },
    { label: "Last month", range: monthRange(addMonths(month, -1)) },
    { label: "This year", range: { from: `${year}-01-01`, to: `${year}-12-31` } },
    { label: "Last year", range: { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` } },
  ];
}

const FORM_ID = "money-export-form";
type Format = "csv" | "pdf";

/** One list over some dates, as a file. */
export function ExportSheet({ open, onClose, ...rest }: Props) {
  const [format, setFormat] = useState<Format>("csv");
  const [working, setWorking] = useState(false);
  const [empty, setEmpty] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Export a list" primaryAction={{ label: working ? "Making the file…" : `Download ${format.toUpperCase()}`, form: FORM_ID, working, disabled: empty }}>
      {open && <ExportForm onClose={onClose} format={format} setFormat={setFormat} working={working} setWorking={setWorking} setEmpty={setEmpty} {...rest} />}
    </Sheet>
  );
}

type FormProps = Omit<Props, "open"> & {
  format: Format;
  setFormat: (format: Format) => void;
  working: boolean;
  setWorking: (working: boolean) => void;
  /** Whether there is nothing to export. */
  setEmpty: (empty: boolean) => void;
};

function ExportForm({ today, lists, list, onClose, format, setFormat, working, setWorking, setEmpty }: FormProps) {
  const toast = useToast();
  const ranges = rangesFor(today);
  const [listId, setListId] = useState(list);
  const [chosen, setChosen] = useState<string | null>(ranges[2].label);
  const [range, setRange] = useState(ranges[2].range);
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    let stale = false;
    void previewExport({ listId, ...range }).then((result) => {
      if (stale) return;
      setPreview(result.ok ? result.data : { error: result.error });
      setEmpty(!result.ok || result.data.entries === 0);
    });
    return () => {
      stale = true;
    };
  }, [listId, range, setEmpty]);

  // The last figures stay until the new ones are here, so the sheet doesn't jump.
  const found = preview && "totals" in preview ? preview : null;
  const error = preview && "error" in preview ? preview.error : null;
  const currency = mainCurrency(found?.totals ?? []);
  const total = found?.totals.find((sum) => sum.currency === currency) ?? { expense: 0, income: 0 };
  const others = found?.totals.filter((sum) => sum.currency !== currency) ?? [];

  async function download() {
    if (working) return;
    setWorking(true);
    try {
      await saveFile(`/api/money/export?${new URLSearchParams({ list: String(listId), ...range, format })}`);
      onClose();
    } catch (problem) {
      // Closing the share sheet isn't a mistake.
      if (!(problem instanceof DOMException && problem.name === "AbortError")) toast("The file couldn’t be made. Try again.", { tone: "error" });
    } finally {
      setWorking(false);
    }
  }

  return (
    <form
      id={FORM_ID}
      onSubmit={(event) => {
        event.preventDefault();
        void download();
      }}
      className="flex flex-col gap-4"
    >
      {error && <FieldError>{error}</FieldError>}
      <ListPicker name="export-list" lists={lists.map((one) => ({ ...one, archived: false }))} value={listId} onChange={setListId} />
      <div role="group" aria-label="Dates" className="flex flex-col gap-2">
        <p aria-hidden className="text-field-label">Dates</p>
        <div className="flex flex-wrap gap-2">
          {ranges.map((one) => (
            <Chip
              key={one.label}
              selected={chosen === one.label}
              onClick={() => {
                setChosen(one.label);
                setRange(one.range);
              }}
            >
              {one.label}
            </Chip>
          ))}
          <Chip selected={chosen === null} onClick={() => setChosen(null)}>Other dates</Chip>
        </div>
        {chosen === null && (
          <div className="grid grid-cols-2 gap-3">
            <Field id="export-from" type="date" label="From" figure required value={range.from} onChange={(event) => event.target.value && setRange({ ...range, from: event.target.value })} />
            <Field id="export-to" type="date" label="To" figure required value={range.to} onChange={(event) => event.target.value && setRange({ ...range, to: event.target.value })} />
          </div>
        )}
      </div>
      <SegmentedControl name="export-format" legend="File" options={[{ value: "csv" as const, label: "CSV, every entry" }, { value: "pdf" as const, label: "PDF, totals" }]} value={format} onChange={setFormat} />
      <div aria-live="polite" className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2">
          {[{ label: "In", minor: total.income }, { label: "Out", minor: total.expense }, { label: "Net", minor: total.income - total.expense }].map(({ label, minor }) => (
            <StatTile key={label} label={label}><span className="text-sm desk:text-lg">{found ? formatMoney(minor, currency) : "–"}</span></StatTile>
          ))}
        </div>
        <p className="text-small text-ink-2">
          {found ? `${found.entries} ${found.entries === 1 ? "entry" : "entries"}` : "Counting…"}
          {others.length > 0 && `, also in ${others.map((sum) => sum.currency).join(" and ")}`}
        </p>
      </div>
    </form>
  );
}

/** An app on the Home Screen has no downloads: there the share sheet saves or sends the file. */
async function saveFile(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(await response.text());
  const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "money";
  const file = new File([await response.blob()], name, { type: response.headers.get("Content-Type")?.split(";")[0] });
  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Not at once: Safari is still reading it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
