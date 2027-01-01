"use client";

import { BellOff, Plus, Repeat as RepeatIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field, FieldError } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { ToneSquare } from "@/components/TonePicker";
import { Toggle } from "@/components/Toggle";
import { useToast } from "@/components/Toast";
import { dayMonth, fullDate, relativeDay } from "@/lib/dates";
import { CADENCES, CADENCE_LABELS, CURRENCIES, formatMoney, HOME_CURRENCY, mainCurrency, monthlyMinor, type Cadence, type Currency } from "@/lib/money";
import type { Repeat } from "@/lib/repeats";
import { minorToDecimal, parseMoney } from "@/lib/trading";
import { createSubscription, deleteSubscription, refuseSuggestion, restoreSubscription, unrefuseSuggestion, updateSubscription } from "@/server/actions/money";
import type { MoneyListItem } from "@/server/services/money";
import type { SubscriptionItem } from "@/server/services/subscriptions";
import { AmountField, BigAmount, ListPicker } from "../shared";

const FORM_ID = "subscription-form";
const CADENCE_SHORT: Record<Cadence, string> = { weekly: "Week", monthly: "Month", quarterly: "3 months", yearly: "Year" };

type Props = { today: string; lists: MoneyListItem[]; usualList: number; renewalDays: number; subscriptions: SubscriptionItem[]; suggested: Repeat[] };

/** What comes back by itself, and what it all comes to in a month. */
export function SubscriptionsScreen({ today, lists, usualList, renewalDays, subscriptions, suggested }: Props) {
  const toast = useToast();
  const [sheet, setSheet] = useState<{ item?: SubscriptionItem; from?: Repeat } | null>(null);
  const [saving, setSaving] = useState(false);

  const monthly = CURRENCIES.map((currency) => ({
    currency,
    income: 0,
    expense: Math.round(subscriptions.reduce((sum, one) => (one.currency === currency ? sum + monthlyMinor(one.amountMinor, one.cadence) : sum), 0)),
  })).filter((sum) => sum.expense > 0);
  const currency = mainCurrency(monthly);
  const others = monthly.filter((sum) => sum.currency !== currency);

  async function remove(id: number) {
    setSheet(null);
    const result = await deleteSubscription(id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Subscription deleted", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreSubscription(id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  async function refuse(one: Repeat) {
    const payment = { name: one.name, amount: one.amountMinor / 100, currency: one.currency as Currency };
    const result = await refuseSuggestion(payment);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${one.name} won’t be suggested again`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await unrefuseSuggestion(payment);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  const found = suggested.length > 0 && <Found suggested={suggested} onAdd={(from) => setSheet({ from })} onRefuse={(one) => void refuse(one)} />;

  const add = (
    <Button onClick={() => setSheet({})}>
      <Plus aria-hidden strokeWidth={2.4} className="size-4.5" />Add a subscription
    </Button>
  );

  return (
    <div className="flex flex-col gap-6 desk:max-w-180">
      <PageHeader title="Subscriptions" back={{ href: "/track/money", label: "Money" }} />
      {subscriptions.length === 0 ? (
        <>
          {found}
          <EmptyState icon={RepeatIcon} title="No subscriptions yet" message="Each one adds itself on the day it renews.">{add}</EmptyState>
        </>
      ) : (
        <>
          <Card as="section" hero aria-label="In an average month" className="flex flex-col gap-4 p-5 desk:flex-row desk:items-end desk:justify-between desk:p-8">
            <div>
              <h2 className="eyebrow text-ink-2!">In an average month</h2>
              <BigAmount amount={formatMoney(monthly.find((sum) => sum.currency === currency)?.expense ?? 0, currency)} />
              {others.length > 0 && <p className="text-sm text-ink-2">and <span className="mono">{others.map((sum) => formatMoney(sum.expense, sum.currency)).join(", ")}</span></p>}
            </div>
            {add}
          </Card>
          {found}
          <Section label="Next to renew">
            <ListGroup label="Subscriptions">
              {subscriptions.map((one) => (
                <ListRow
                  key={one.id}
                  tall
                  onClick={() => setSheet({ item: one })}
                  title={one.name}
                  subtitle={
                    <span className="flex flex-wrap items-center gap-x-1.5">
                      <ToneSquare tone={one.listColour} className="size-2" />
                      {one.listName} · {one.nextRenewal.slice(0, 4) === today.slice(0, 4) ? relativeDay(one.nextRenewal, today) : fullDate(one.nextRenewal)}
                      {!one.remind && <BellOff aria-label="No reminder" strokeWidth={1.8} className="size-3.5" />}
                    </span>
                  }
                  after={
                    <span className="flex shrink-0 flex-col items-end">
                      <span className="figure-sm whitespace-nowrap">{formatMoney(one.amountMinor, one.currency)}</span>
                      <span className="text-small text-ink-2">{CADENCE_LABELS[one.cadence].toLowerCase()}</span>
                    </span>
                  }
                />
              ))}
            </ListGroup>
          </Section>
        </>
      )}
      <Sheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet?.item ? "Edit subscription" : "Add a subscription"}
        primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
        secondaryAction={sheet?.item && { label: "Delete", onClick: () => void remove(sheet.item!.id), disabled: saving }}
      >
        {sheet && <SubscriptionForm item={sheet.item} from={sheet.from} today={today} lists={lists} usualList={usualList} renewalDays={renewalDays} setSaving={setSaving} onDone={() => setSheet(null)} />}
      </Sheet>
    </div>
  );
}

/** Payments that come back every month. He says which are subscriptions: adding one opens it filled in. */
function Found({ suggested, onAdd, onRefuse }: { suggested: Repeat[]; onAdd: (one: Repeat) => void; onRefuse: (one: Repeat) => void }) {
  return (
    <Section label="Is this a subscription?" title={suggested.length === 1 ? "Is this a subscription?" : "Are these subscriptions?"}>
      <ul className="glass divide-y divide-line rounded-panel px-4">
        {suggested.map((one) => {
          const name = `${one.name}, ${formatMoney(one.amountMinor, one.currency)}`;
          return (
            <li key={`${name} ${one.date}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{one.name}</span>
                <span className="text-small block text-ink-2">{one.times} months in a row, last <span className="mono">{dayMonth(one.date)}</span></span>
              </span>
              <span className="figure-sm whitespace-nowrap">{formatMoney(one.amountMinor, one.currency)}</span>
              <span className="flex gap-2 max-desk:w-full">
                <Button variant="quiet" size="small" aria-label={`Add ${name}`} onClick={() => onAdd(one)} className="max-desk:flex-1">Add</Button>
                <Button variant="quiet" size="small" aria-label={`${name}: not one`} onClick={() => onRefuse(one)} className="max-desk:flex-1">Not one</Button>
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

type FormProps = { item?: SubscriptionItem; /** What to fill a new one in with. */ from?: Repeat; today: string; lists: MoneyListItem[]; usualList: number; /** How many days before the reminder comes. */ renewalDays: number; setSaving: (saving: boolean) => void; onDone: () => void };

function SubscriptionForm({ item, from, today, lists, usualList, renewalDays, setSaving, onDone }: FormProps) {
  const filled = item ?? from;
  const [name, setName] = useState(filled?.name ?? "");
  const [amount, setAmount] = useState(filled ? minorToDecimal(filled.amountMinor, filled.currency) : "");
  const [currency, setCurrency] = useState<Currency>((filled?.currency as Currency | undefined) ?? HOME_CURRENCY);
  const [cadence, setCadence] = useState<Cadence>(item?.cadence ?? "monthly");
  const [nextRenewal, setNextRenewal] = useState(filled?.nextRenewal ?? "");
  const [listId, setListId] = useState(filled?.listId ?? usualList);
  const [remind, setRemind] = useState(item?.remind ?? true);
  const [error, setError] = useState<string>();
  const remindLabel = `Remind me ${renewalDays === 1 ? "the day" : `${renewalDays} days`} before`;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (nextRenewal === "") return setError("Pick the day it renews next.");
    setSaving(true);
    const input = { name, amount, currency, cadence, nextRenewal, remind, listId };
    const result = item ? await updateSubscription(item.id, input) : await createSubscription(input);
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onDone();
    pressField();
  }

  return (
    <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <AmountField id="subscription-amount" value={amount} currency={currency} invalid={error !== undefined && !parseMoney(amount)} onChange={setAmount} />
      <Field id="subscription-name" label="Name" strong maxLength={60} autoComplete="off" placeholder="Netflix" value={name} onChange={(event) => setName(event.target.value)} />
      <SegmentedControl name="subscription-cadence" legend="Renews every" options={CADENCES.map((value) => ({ value, label: CADENCE_SHORT[value] }))} value={cadence} onChange={setCadence} />
      <Field id="subscription-next" type="date" label="Next renewal" figure min={today} value={nextRenewal} onChange={(event) => setNextRenewal(event.target.value)} />
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span aria-hidden className="font-medium">{remindLabel}</span>
        <Toggle id="subscription-remind" label={remindLabel} checked={remind} onChange={setRemind} />
      </div>
      <ListPicker name="subscription-list" lists={lists} value={listId} onChange={setListId} />
      <SegmentedControl name="subscription-currency" legend="Currency" options={CURRENCIES.map((value) => ({ value, label: value }))} value={currency} onChange={setCurrency} />
    </form>
  );
}
