"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { LOGGED_SOURCES } from "@/lib/trading";
import { addListItem } from "@/server/actions/trading";
import type { TradingLists } from "@/server/services/trading";

type Source = (typeof LOGGED_SOURCES)[number];
type Instruments = TradingLists["instruments"];

/** Stands for "Add another" in the list: no instrument has a name in small letters. */
const ADD = "add";

/** The market a new trade starts in: the one all his instruments are from. */
export const usualSource = (instruments: Instruments): Source => (instruments.length > 0 && instruments.every(({ source }) => source === "forex") ? "forex" : "futures");

/** An instrument picked for one market isn't one of the other's. */
export const keepInstrument = (instruments: Instruments, value: string, source: Source): string => (instruments.some((one) => one.name === value && one.source !== source) ? "" : value);

type Props = { id: string; instruments: Instruments; source: Source; value: string; onChange: (value: string) => void };

/** Picks one of his instruments, or adds one to the list without leaving the form. */
export function InstrumentField({ id, instruments, source, value, onChange }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const field = useRef<HTMLDivElement>(null);
  const names = instruments.filter((one) => one.source === source).map((one) => one.name);

  function close(chosen?: string) {
    setAdding(false);
    setName("");
    setError(undefined);
    if (chosen) onChange(chosen);
    requestAnimationFrame(() => field.current?.querySelector("select")?.focus());
  }

  function add() {
    const wanted = name.trim().toUpperCase();
    if (pending) return;
    if (wanted === "") return setError("Type its name.");
    if (names.includes(wanted)) return close(wanted);
    start(async () => {
      const result = await addListItem({ kind: "instrument", name: wanted, source }).catch(() => ({ ok: false as const, error: "Couldn’t add it. Check your connection." }));
      if (result.ok) close(wanted);
      else setError(result.error);
    });
  }

  if (!adding) {
    return (
      <div ref={field} className="min-w-0">
        <Field as="select" id={id} label="Instrument" strong value={value} onChange={(e) => (e.target.value === ADD ? setAdding(true) : onChange(e.target.value))}>
          <option value="">Pick one</option>
          {/* From before the list, an import or a contract with its month. */}
          {value !== "" && !names.includes(value) && <option value={value}>{value}</option>}
          {names.map((one) => <option key={one} value={one}>{one}</option>)}
          <option value={ADD}>Add another…</option>
        </Field>
      </div>
    );
  }
  return (
    <div className="col-span-full flex flex-col gap-2.5">
      <Field
        id={id}
        label="New instrument"
        strong
        autoFocus
        maxLength={40}
        placeholder={source === "forex" ? "GBPJPY or XAUUSD" : "MES"}
        autoCapitalize="characters"
        autoComplete="off"
        value={name}
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          // The form around it isn't ready to be saved yet.
          if (e.key !== "Enter") return;
          e.preventDefault();
          add();
        }}
      />
      <div className="flex gap-2.5">
        <Button variant="quiet" size="small" onClick={() => close()} className="flex-1">Cancel</Button>
        <Button size="small" working={pending} onClick={add} className="flex-1">Add to my list</Button>
      </div>
    </div>
  );
}
