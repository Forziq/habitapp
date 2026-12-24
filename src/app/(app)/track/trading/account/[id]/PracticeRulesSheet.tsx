"use client";

import { ChevronDown, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { formToRules, rulesToForm, type RulesForm, type StageForm } from "@/lib/practice-form";
import { stageName } from "@/lib/practice-rules";
import { savePracticeRules } from "@/server/actions/trading";
import type { PracticeAccount } from "@/server/services/practice";

const FORM_ID = "practice-rules-form";
type Props = { open: boolean; onClose: () => void; account: PracticeAccount };

/** Every rule by hand, the common ones first and the rare ones folded. They count from the next attempt. */
export function PracticeRulesSheet({ open, onClose, account }: Props) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} locked={saving} title="Rules" intro="As your firm’s page has them. Empty means there’s no such rule." detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}>
      {open && <RulesFields account={account} saving={saving} setSaving={setSaving} onClose={onClose} />}
    </Sheet>
  );
}

const BREAK_OPTIONS = [["end", "Ends the attempt"], ["pause", "Pauses until the next day"], ["warn", "Only a warning"]] as const;
const MEASURE_OPTIONS = [["closed", "Closed trades only"], ["open", "Open profit and loss too"]] as const;
const ZONES = ["America/New_York", "America/Chicago", "Europe/London", "Europe/Dublin", "Europe/Prague", "UTC"];

function RulesFields({ account, saving, setSaving, onClose }: { account: PracticeAccount; saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void }) {
  const toast = useToast();
  const current = account.newer?.rules ?? account.rules;
  const [form, setForm] = useState<RulesForm>(() => rulesToForm(current));
  const [shown, setShown] = useState(Math.min(account.attempt.stage.stage, current.stages.length - 1));
  const [fix, setFix] = useState(false);
  const [error, setError] = useState<string>();
  const set = (change: Partial<RulesForm>) => { setError(undefined); setForm((all) => ({ ...all, ...change })); };
  const stage = form.stages[shown];
  const setStage = (change: Partial<StageForm>) => set({ stages: form.stages.with(shown, { ...stage, ...change }) });
  const { currency } = account;

  type Texts<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];
  const top = (key: Texts<RulesForm>) => ({ id: `practice-${key}`, value: form[key], autoComplete: "off", onChange: (event: { target: { value: string } }) => set({ [key]: event.target.value }) });
  const own = (key: Texts<StageForm>) => ({ id: `stage-${key}`, value: stage[key], autoComplete: "off", onChange: (event: { target: { value: string } }) => setStage({ [key]: event.target.value }) });
  const amount = { figure: true, inputMode: "decimal" as const, maxLength: 14, placeholder: "None" };
  const count = { figure: true, inputMode: "numeric" as const, maxLength: 5, placeholder: "None" };
  const pick = (label: string, key: Texts<StageForm>, options: readonly (readonly [string, string])[]) => (
    <Field as="select" label={label} {...own(key)}>
      <option value="">Choose…</option>
      {options.map(([value, words]) => <option key={value} value={value}>{words}</option>)}
    </Field>
  );
  const breaks = (key: Texts<StageForm>) => pick("Breaking it", key, BREAK_OPTIONS);
  const unit = (label: string, key: Texts<StageForm>, more?: ReactNode) => (
    <Field as="select" label={label} {...own(key)}><option value="money">{currency}</option><option value="percent">% of the start</option>{more}</Field>
  );
  const named = { ...current, stages: form.stages.map((one) => ({ ...current.stages[0], kind: one.kind })) };
  const funded = stage.kind === "funded";
  const hasFunded = form.stages.at(-1)!.kind === "funded";
  const fixed = account.attempt.stages.length;

  function addStage() {
    const last = form.stages.at(-1)!;
    // An evaluation goes before the funded stage, which stays last.
    const at = hasFunded ? form.stages.length - 1 : form.stages.length;
    set({ stages: form.stages.toSpliced(at, 0, { ...(form.stages.find((one) => one.kind === "evaluation") ?? { ...last, target: "" }), kind: "evaluation" }) });
    setShown(at);
  }

  function addFunded() {
    set({ stages: [...form.stages, { ...form.stages.at(-1)!, kind: "funded", target: "", tradingDays: "", winning: { count: "", profit: "" }, timeLimit: "" }] });
    setShown(form.stages.length);
  }

  function removeStage() {
    set({ stages: form.stages.toSpliced(shown, 1) });
    setShown(Math.max(0, shown - 1));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = await savePracticeRules(account.id, formToRules(form, current), fix);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast(fix ? "Rules saved, also for this attempt" : "Rules saved for the next attempt");
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <div className="grid grid-cols-2 gap-3">
        <Field {...top("name")} label="Name" strong required maxLength={60} />
        <Field {...top("firm")} label="Firm" required maxLength={60} />
        <Field {...top("size")} label={`Account size, ${currency}`} figure inputMode="decimal" required maxLength={14} />
        <Field {...top("startsAt")} label="Firm’s day starts" type="time" figure required />
      </div>
      <Field {...top("timeZone")} label="In the time zone" list="practice-zones" required placeholder="America/New_York" />
      <datalist id="practice-zones">{ZONES.map((zone) => <option key={zone} value={zone} />)}</datalist>

      {form.stages.length > 1 && form.stages.length < 4 ? (
        <SegmentedControl name="practice-stage" legend="Stage" options={form.stages.map((_, i) => ({ value: String(i), label: stageName(named, i) }))} value={String(shown)} onChange={(value) => setShown(Number(value))} />
      ) : form.stages.length > 1 && (
        <Field as="select" id="practice-stage" label="Stage" value={shown} onChange={(event) => setShown(Number(event.target.value))}>
          {form.stages.map((_, i) => <option key={i} value={i}>{stageName(named, i)}</option>)}
        </Field>
      )}

      <div className="grid grid-cols-2 items-end gap-3">
        {!funded && <><Field {...own("target")} {...amount} label="Profit target" />{unit("In", "targetIn")}</>}
        <Field {...own("loss")} {...amount} label="Maximum loss" required />{unit("In", "lossIn")}
      </div>
      {pick("The floor", "floor", [["fixed", "Stays fixed"], ["end_of_day", "Follows the best end of day"], ["every_high", "Follows every new high"]])}
      {pick("It looks at", "lossMeasures", MEASURE_OPTIONS)}
      {stage.floor !== "fixed" && stage.floor !== "" && <Field {...own("stopsAt")} {...amount} placeholder="Never" label="Floor stops at the start plus" />}
      {breaks("lossBreak")}

      <div className="grid grid-cols-2 items-end gap-3 border-t border-line pt-4">
        <Field {...own("daily")} {...amount} label="Daily loss" />
        {unit("In", "dailyIn", <option value="day_open">% of the day’s open</option>)}
      </div>
      {stage.daily.trim() !== "" && <>{pick("It looks at", "dailyMeasures", MEASURE_OPTIONS)}{breaks("dailyBreak")}</>}

      <div className="grid grid-cols-2 items-end gap-3 border-t border-line pt-4">
        <Field {...own("bestDay")} {...amount} label="Best day at most, %" />
        {stage.bestDay.trim() !== "" && pick("Holds back", "bestDayBlocks", [["pass", "Passing"], ["payout", "Payouts"], ["pass payout", "Both"]])}
      </div>

      <div className="border-t border-line">
        <Fold title="Days" used={!!(stage.tradingDays || stage.winning.count || stage.timeLimit || stage.gap)}>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field {...own("tradingDays")} {...count} label="Trading days, at least" className="col-span-2" />
            <Field id="stage-winning-count" {...count} autoComplete="off" label="Winning days" value={stage.winning.count} onChange={(event) => setStage({ winning: { ...stage.winning, count: event.target.value } })} />
            <Field id="stage-winning-profit" {...amount} autoComplete="off" placeholder="Any profit" label="Of at least" value={stage.winning.profit} onChange={(event) => setStage({ winning: { ...stage.winning, profit: event.target.value } })} />
            <Field {...own("timeLimit")} {...count} label="Time limit, days" />
            {stage.timeLimit.trim() !== "" && breaks("timeLimitBreak")}
            <Field {...own("gap")} {...count} className="col-start-1" label="Days without a trade" />
            {stage.gap.trim() !== "" && breaks("gapBreak")}
          </div>
        </Fold>
        <Fold title="Size and risk" used={!!(stage.size || stage.stop || stage.risk)}>
          <Field {...own("size")} {...amount} label="Most contracts or lots" />
          {stage.size.trim() !== "" && (
            <>
              {stage.steps.map((step, i) => (
                <div key={i} className="flex items-end gap-2">
                  <Field id={`step-profit-${i}`} label="From a profit of" figure inputMode="decimal" autoComplete="off" className="flex-1" value={step.profit} onChange={(event) => setStage({ steps: stage.steps.with(i, { ...step, profit: event.target.value }) })} />
                  <Field id={`step-most-${i}`} label="At most" figure inputMode="decimal" autoComplete="off" className="flex-1" value={step.most} onChange={(event) => setStage({ steps: stage.steps.with(i, { ...step, most: event.target.value }) })} />
                  <IconButton label={`Remove step ${i + 1}`} onClick={() => setStage({ steps: stage.steps.toSpliced(i, 1) })} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
                </div>
              ))}
              <Button variant="quiet" size="small" className="self-start" onClick={() => setStage({ steps: [...stage.steps, { profit: "", most: "" }] })}><Plus aria-hidden strokeWidth={1.8} className="size-4.5" />Add a step</Button>
              {stage.steps.length > 0 && pick("Steps go by", "follows", [["now", "The profit at that moment"], ["end_of_day", "The last end of day"]])}
              {breaks("sizeBreak")}
            </>
          )}
          <Switch id="stage-stop" label="Every trade needs a stop" checked={stage.stop} onChange={(stop) => setStage({ stop })} />
          <div className="grid grid-cols-2 items-end gap-3"><Field {...own("risk")} {...amount} label="Most risk in a trade" />{unit("In", "riskIn")}</div>
          {(stage.stop || stage.risk.trim() !== "") && breaks("riskBreak")}
        </Fold>
        <Fold title="Times and news" used={!!(stage.flatBy || !stage.overnight || !stage.weekend || stage.shortest || stage.newsBefore || stage.newsAfter)}>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field {...own("flatBy")} label="Flat by" type="time" figure />
            <Field {...own("flatZone")} label="In the time zone" list="practice-zones" placeholder={form.timeZone || "The firm’s"} />
          </div>
          <Switch id="stage-overnight" label="Holding overnight is allowed" checked={stage.overnight} onChange={(overnight) => setStage({ overnight })} />
          <Switch id="stage-weekend" label="Holding over the weekend is allowed" checked={stage.weekend} onChange={(weekend) => setStage({ weekend })} />
          <Field {...own("shortest")} {...count} label="Seconds in a trade, at least" />
          {(stage.flatBy || !stage.overnight || !stage.weekend || stage.shortest.trim() !== "") && breaks("timeBreak")}
          <div className="grid grid-cols-2 items-end gap-3">
            <Field {...own("newsBefore")} {...count} label="Minutes before news" />
            <Field {...own("newsAfter")} {...count} label="Minutes after news" />
          </div>
          {(stage.newsBefore.trim() !== "" || stage.newsAfter.trim() !== "") && <>{pick("In that time", "newsCovers", [["open_close", "No opening or closing"], ["holding", "Nothing may be open"]])}{breaks("newsBreak")}</>}
        </Fold>
        {funded && (
          <Fold title="Payouts" used>
            <div className="grid grid-cols-2 items-end gap-3">
              <Field {...own("payoutSplit")} {...amount} label="Your share, %" required />
              <Field {...own("payoutShare")} {...amount} placeholder="All of it" label="Of the profit, %" />
              <Field {...own("payoutDays")} {...count} label="Trading days needed" />
              <Field {...own("payoutLeast")} {...amount} label="Smallest payout" />
              <Field id="stage-payout-winning" {...count} autoComplete="off" label="Winning days needed" value={stage.payoutWinning.count} onChange={(event) => setStage({ payoutWinning: { ...stage.payoutWinning, count: event.target.value } })} />
              <Field id="stage-payout-winning-profit" {...amount} autoComplete="off" placeholder="Any profit" label="Of at least" value={stage.payoutWinning.profit} onChange={(event) => setStage({ payoutWinning: { ...stage.payoutWinning, profit: event.target.value } })} />
              <Field {...own("payoutBuffer")} {...amount} label="Profit that stays in" />
              <Field {...own("afterPayout")} {...amount} placeholder="Doesn’t move" label="Then the floor is start plus" />
            </div>
            <Field {...own("payoutMost")} figure label="Highest payouts, in order" placeholder="2000, 2500" />
          </Fold>
        )}
        <Fold title="Prices" used={!!(form.evaluation || form.reset || form.monthly || form.activation)}>
          <div className="grid grid-cols-2 items-end gap-3">
            <Field {...top("evaluation")} {...amount} label="Evaluation" />
            <Field {...top("reset")} {...amount} label="Another attempt" />
            <Field {...top("monthly")} {...amount} label="Each month" />
            <Field {...top("activation")} {...amount} label="Activation" />
          </div>
          <Switch id="practice-refunded" label="Back with the first payout" checked={form.refunded} onChange={(refunded) => set({ refunded })} />
        </Fold>
        <Fold title="Rules the app can’t check" used={form.reminders.trim() !== ""}>
          <Field as="textarea" rows={4} label="One on each line" {...top("reminders")} />
        </Fold>
      </div>

      <div className="flex flex-wrap gap-2">
        {form.stages.length < 6 && <Button variant="quiet" size="small" onClick={addStage}><Plus aria-hidden strokeWidth={1.8} className="size-4.5" />Add an evaluation</Button>}
        {!hasFunded && <Button variant="quiet" size="small" onClick={addFunded}><Plus aria-hidden strokeWidth={1.8} className="size-4.5" />Add a funded stage</Button>}
        {form.stages.length > 1 && <Button variant="quiet" size="small" onClick={removeStage}><X aria-hidden strokeWidth={1.8} className="size-4.5" />Remove {stageName(named, shown).toLowerCase()}</Button>}
      </div>
      {account.attempt.state !== "stopped" && form.stages.length >= fixed && (
        <div className="row rounded-field px-4 py-1.5">
          <Switch id="practice-fix" label="Fix a mistake in this attempt too" checked={fix} onChange={setFix} />
          <p className="text-small pb-2 text-ink-2">Off: they count from the next attempt.</p>
        </div>
      )}
    </form>
  );
}

/** A group of rare rules. Open when it has any. */
function Fold({ title, used, children }: { title: string; used: boolean; children: ReactNode }) {
  const [start] = useState(used);
  return (
    <details open={start} className="group border-b border-line">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
        <span>{title}{!used && <span className="ml-2 text-sm font-normal text-ink-2">None</span>}</span>
        <ChevronDown aria-hidden strokeWidth={1.8} className="size-5 text-ink-3 transition-transform duration-fast group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-4 pb-4 pt-1">{children}</div>
    </details>
  );
}

function Switch({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <div className="flex min-h-11 items-center justify-between gap-3 text-sm"><span aria-hidden>{label}</span><Toggle id={id} label={label} checked={checked} onChange={onChange} /></div>;
}
