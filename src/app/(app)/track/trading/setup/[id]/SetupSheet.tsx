"use client";

import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListRow } from "@/components/ListGroup";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { pressField } from "@/components/shell/press";
import { useOpenKey } from "@/components/useSheetDialog";
import { SIDE_LABELS, TRADING_SIDES, type TradingSide } from "@/lib/trading";
import { setListItemSide, updateSetup } from "@/server/actions/trading";
import type { SetupView } from "@/server/services/setups";

const FORM_ID = "setup-form";
const CONDITION_MAX = 120;
const CONDITIONS_MAX = 12;
/** What fits beside the handle on the phone. */
const LINE = 27;
type Row = { id: number; text: string };
type Use = TradingSide | "both";

export function SetupSheet({ open, onClose, setup }: { open: boolean; onClose: () => void; setup: SetupView }) {
  const [saving, setSaving] = useState(false);
  const key = useOpenKey(open);
  return (
    <Sheet open={open} onClose={onClose} title="Edit setup" detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      <SetupForm key={key} setup={setup} onClose={onClose} saving={saving} setSaving={setSaving} />
    </Sheet>
  );
}

function SetupForm({ setup, onClose, saving, setSaving }: { setup: SetupView; onClose: () => void; saving: boolean; setSaving: (saving: boolean) => void }) {
  const toast = useToast();
  const [name, setName] = useState(setup.name);
  const [idea, setIdea] = useState(setup.idea ?? "");
  const [use, setUse] = useState<Use>(setup.side ?? "both");
  const [rows, setRows] = useState<Row[]>(setup.conditions.map(({ id, text }) => ({ id, text })));
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string>();
  /** Those that aren't saved yet count down from −1. */
  const nextId = useRef(-1);

  function withAdded(): Row[] {
    const text = adding.trim();
    return text === "" ? rows : [...rows, { id: nextId.current--, text }];
  }

  function add() {
    setRows(withAdded());
    setAdding("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaving(true);
    const conditions = withAdded().filter((row) => row.text.trim() !== "").map(({ id, text }) => (id > 0 ? { id, text } : { text }));
    try {
      const result = await updateSetup({ id: setup.id, name, idea, conditions });
      if (!result.ok) return setError(result.error);
      const side = use === "both" ? null : use;
      if (side !== setup.side) await setListItemSide("setup", setup.id, side);
      pressField();
      toast("Setup saved");
      onClose();
    } catch {
      setError("Couldn’t save it. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field id="setup-name" label="Name" strong required maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      <Field as="textarea" id="setup-idea" label="What it is, and why it works" rows={3} maxLength={4000} value={idea} onChange={(e) => setIdea(e.target.value)} />
      <fieldset className="min-w-0">
        <legend className="text-field-label mb-1.5">Before you take it</legend>
        {rows.length > 0 && (
          <div className="mb-2">
            <SortableGroup
              items={rows}
              label="Conditions"
              reordering={false}
              onReorder={(ids) => setRows(ids.map((id) => rows.find((row) => row.id === id)!))}
              nameOf={(row) => row.text}
              renderRow={(row, _controls, handle) => (
                <ListRow
                  as="div"
                  title={<textarea aria-label="Condition" rows={row.text.length > LINE ? 2 : 1} value={row.text} maxLength={CONDITION_MAX} onChange={(e) => setRows(rows.map((one) => (one.id === row.id ? { ...one, text: e.target.value } : one)))} onKeyDown={(e) => e.key === "Enter" && !e.metaKey && !e.ctrlKey && e.preventDefault()} className="text-body block w-full min-w-0 min-h-11 resize-none rounded-field bg-transparent py-2.5" />}
                  trailing={<>{handle}<IconButton variant="plain" label={`Remove ${row.text}`} onClick={() => setRows(rows.filter((one) => one.id !== row.id))} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} className="-mr-2 text-ink-3!" /></>}
                />
              )}
            />
          </div>
        )}
        {rows.length < CONDITIONS_MAX && (
          <div className="flex gap-2">
            <input
              aria-label="Add a condition"
              placeholder="Liquidity swept first"
              value={adding}
              maxLength={CONDITION_MAX}
              enterKeyHint="done"
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                add();
              }}
              className={`${fieldClass} min-w-0 flex-1`}
            />
            <IconButton label="Add condition" disabled={adding.trim() === ""} onClick={add} icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} className="size-12!" />
          </div>
        )}
      </fieldset>
      <SegmentedControl<Use> name="setup-use" legend="Used for" options={[{ value: "both", label: "Both" }, ...TRADING_SIDES.map((side) => ({ value: side, label: SIDE_LABELS[side] }))]} value={use} onChange={setUse} />
    </form>
  );
}
