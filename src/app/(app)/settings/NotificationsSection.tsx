"use client";

import { Bell, BellOff, Laptop, Smartphone } from "lucide-react";
import { startTransition, useEffect, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { timeClass } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { dayMonth, instantParts } from "@/lib/dates";
import { BIRTHDAY_DAYS, DAILY_LIMIT, RENEWAL_DAYS } from "@/lib/notifications";
import { WEEKDAY_NAMES } from "@/lib/reviews";
import { removePushSubscription, savePushSubscription, sendTestNotification } from "@/server/actions/push";
import { updateSettings } from "@/server/actions/settings";
import type { AppSettings } from "@/server/services/settings";
import { Row, RowIcon, RowLabel, Section, addedLabel } from "./ui";

export type PushDevice = { id: number; endpoint: string; label: string; createdAt: string };

type Support = "checking" | "no-key" | "ios-install" | "unsupported" | "blocked" | "ready";

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function deviceKind(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPod/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  return ["Android", "Mac", "Windows", "Linux"].find((os) => ua.includes(os)) ?? "device";
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const kind = deviceKind();
  const browser = isStandalone()
    ? "Home Screen app"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Firefox|FxiOS/.test(ua)
        ? "Firefox"
        : /Chrome|CriOS/.test(ua)
          ? "Chrome"
          : /Safari/.test(ua)
            ? "Safari"
            : "Browser";
  return `${kind === "device" ? "Device" : kind} · ${browser}`;
}

function keyToBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

type Props = { settings: AppSettings; publicKey: string | null; devices: PushDevice[] };

/** Push on the device you're holding, what is sent and when, then the other devices. */
export function NotificationsSection({ settings, publicKey, devices }: Props) {
  const toast = useToast();
  const [support, setSupport] = useState<Support>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PushDevice | null>(null);
  const [kind, setKind] = useState("device");
  const [summaries, patch] = useOptimistic(settings, (state, change: Partial<AppSettings>) => ({ ...state, ...change }));

  function save(change: Partial<AppSettings>) {
    startTransition(async () => {
      patch(change);
      const result = await updateSettings(change);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  useEffect(() => {
    let cancelled = false;
    async function resolve() {
      let next: Support = "ready";
      let current: string | null = null;
      if (!publicKey) next = "no-key";
      else if (isIos() && !isStandalone()) next = "ios-install";
      else if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) next = "unsupported";
      else if (Notification.permission === "denied") next = "blocked";
      else {
        try {
          const registration = await navigator.serviceWorker.ready;
          current = (await registration.pushManager.getSubscription())?.endpoint ?? null;
        } catch {
          next = "unsupported";
        }
      }
      if (cancelled) return;
      setKind(deviceKind());
      setEndpoint(current);
      setSupport(next);
    }
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const here = endpoint === null ? undefined : devices.find((d) => d.endpoint === endpoint);
  const others = devices.filter((d) => d !== here);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Notifications weren't allowed");
        if (permission === "denied") setSupport("blocked");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
      const json = subscription.toJSON();
      const result = await savePushSubscription({
        endpoint: subscription.endpoint,
        keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
        label: deviceLabel(),
      });
      if (result.ok) setEndpoint(subscription.endpoint);
      else toast(result.error, { tone: "error" });
    } catch {
      toast("Couldn't turn on notifications here. Try again.", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    const device = removing;
    setRemoving(null);
    const result = await removePushSubscription(device.id);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    if (device.endpoint === endpoint) {
      try {
        const registration = await navigator.serviceWorker.ready;
        await (await registration.pushManager.getSubscription())?.unsubscribe();
      } catch {
        // The server no longer sends here, so a lingering browser subscription is harmless.
      }
      setEndpoint(null);
    }
  }

  async function sendTest() {
    setBusy(true);
    const result = await sendTestNotification();
    setBusy(false);
    if (!result.ok) toast(result.error, { tone: "error" });
    else toast(`Sent to ${result.data.sent} ${result.data.sent === 1 ? "device" : "devices"}`);
  }

  const StateIcon = here ? Bell : support === "blocked" || support === "unsupported" ? BellOff : Smartphone;
  const message: Partial<Record<Support, string>> = {
    "no-key": "Not set up on the server yet",
    "ios-install": "Add to Home Screen first: in Safari, Share, then Add to Home Screen",
    unsupported: "This browser can't show notifications",
    blocked: "Blocked. Allow them in your browser or system settings",
  };

  return (
    <>
      <Card as="section" hero aria-label={`This ${kind}`} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
        <StateIcon aria-hidden strokeWidth={1.8} className="size-6 shrink-0" />
        <span className="min-w-36 flex-1">
          <span className="block font-medium">This {kind}</span>
          <span className="text-small block text-ink-2">{here ? `On since ${dayMonth(instantParts(here.createdAt).date)}` : (message[support] ?? "Off. Nothing is sent here")}</span>
        </span>
        {here && (
          <>
            <Button variant="quiet" size="small" disabled={busy} onClick={sendTest}>Send test</Button>
            <Button variant="ghost" size="small" onClick={() => setRemoving(here)} className="-ml-2 text-danger!">Turn off</Button>
          </>
        )}
        {support === "ready" && !here && <Button size="small" disabled={busy} onClick={enable}>Turn on</Button>}
      </Card>

      <Section title="Send me">
        <SummaryRow label="Morning summary" note="Sleep, classes and today’s tasks" on={summaries.morningOn} time={summaries.morningTime} onToggle={(morningOn) => save({ morningOn })} onTime={(morningTime) => save({ morningTime })} />
        <SummaryRow label="Streak at risk" note="Only if one would break" on={summaries.streakAlertOn} time={summaries.streakAlertTime} onToggle={(streakAlertOn) => save({ streakAlertOn })} onTime={(streakAlertTime) => save({ streakAlertTime })} />
        <SummaryRow label="Weekly review" note="How it went, then next week’s tasks. The quarter’s too, on its first day" on={summaries.reviewOn} time={summaries.reviewTime} onToggle={(reviewOn) => save({ reviewOn })} onTime={(reviewTime) => save({ reviewTime })} />
        {summaries.reviewOn && (
          <Row>
            <RowLabel title="Review day" htmlFor="review-day" />
            <select id="review-day" value={summaries.reviewDay} onChange={(event) => save({ reviewDay: Number(event.target.value) })} className={`${timeClass} font-sans!`}>
              {WEEKDAY_NAMES.map((name, day) => <option key={name} value={day}>{name}</option>)}
            </select>
          </Row>
        )}
        <Row>
          <RowLabel title="Birthdays" note={summaries.birthdayDays === 0 ? "On the day, with your gift ideas" : "This many days before, with your gift ideas"} />
          <NumberInput label="Days before a birthday" value={summaries.birthdayDays} range={BIRTHDAY_DAYS} onSave={(birthdayDays) => save({ birthdayDays })} />
          <Toggle id="birthdays-toggle" label="Birthdays" checked={summaries.birthdaysOn} onChange={(birthdaysOn) => save({ birthdaysOn })} />
        </Row>
        <Row>
          <RowLabel title="Subscriptions" note="Days before one renews. Each has its own switch in Money" />
          <NumberInput label="Days before a subscription renews" value={summaries.renewalDays} range={RENEWAL_DAYS} onSave={(renewalDays) => save({ renewalDays })} />
        </Row>
        <Row>
          <RowLabel title="Parcels" note="Out for delivery, or one that needs you" />
          <Toggle id="parcels-toggle" label="Parcels" checked={summaries.parcelsOn} onChange={(parcelsOn) => save({ parcelsOn })} />
        </Row>
      </Section>

      <Section title="When" note="Quiet hours leave a time you set yourself alone, like a habit’s or a task’s.">
        <Row>
          <RowLabel htmlFor="all-day-time" title="Without a time" note="All-day tasks, birthdays and subscriptions" />
          <input id="all-day-time" type="time" value={summaries.allDayTime} onChange={(e) => e.target.value && save({ allDayTime: e.target.value })} className={timeClass} />
        </Row>
        <Row>
          <RowLabel title="Quiet hours" note="Parcels and backup warnings wait until they end" />
          <Toggle id="quiet-toggle" label="Quiet hours" checked={summaries.quietOn} onChange={(quietOn) => save({ quietOn })} />
        </Row>
        {summaries.quietOn && (
          <Row>
            <RowLabel title="Between" />
            <input type="time" aria-label="Quiet hours from" value={summaries.quietFrom} onChange={(e) => e.target.value && save({ quietFrom: e.target.value })} className={timeClass} />
            <input type="time" aria-label="Quiet hours until" value={summaries.quietUntil} onChange={(e) => e.target.value && save({ quietUntil: e.target.value })} className={timeClass} />
          </Row>
        )}
        <Row>
          <RowLabel title="Most in a day" note="Deadlines, streaks, reviews and birthdays always come" />
          <NumberInput label="Most notifications in a day" value={summaries.dailyLimit} range={DAILY_LIMIT} disabled={!summaries.dailyLimitOn} onSave={(dailyLimit) => save({ dailyLimit })} />
          <Toggle id="daily-limit-toggle" label="Most in a day" checked={summaries.dailyLimitOn} onChange={(dailyLimitOn) => save({ dailyLimitOn })} />
        </Row>
      </Section>

      {others.length > 0 && (
        <Section title="Other devices">
          {others.map((device) => (
            <ListRow
              key={device.id}
              leading={<RowIcon Icon={/iPhone|iPad|Android/.test(device.label) ? Smartphone : Laptop} />}
              title={device.label || "Device"}
              subtitle={addedLabel(device.createdAt)}
              trailing={
                <Button variant="quiet" size="small" aria-label={`Remove ${device.label || "device"}`} onClick={() => setRemoving(device)}>
                  Remove
                </Button>
              }
            />
          ))}
        </Section>
      )}

      <ConfirmSheet
        open={removing !== null}
        title={removing && removing === here ? "Turn off notifications?" : `Remove ${removing?.label || "this device"}?`}
        message="It stops getting summaries and reminders. You can turn them on again from that device."
        confirmLabel={removing && removing === here ? "Turn off" : "Remove device"}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}

/** A whole number, saved when he leaves the field. One that can't be goes back to what it was. */
function NumberInput({ label, value, range, disabled, onSave }: { label: string; value: number; range: { min: number; max: number }; disabled?: boolean; onSave: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);

  function leave() {
    if (typed === null) return;
    setTyped(null);
    const next = Number(typed);
    if (typed.trim() === "" || !Number.isInteger(next) || next === value) return;
    onSave(Math.min(Math.max(next, range.min), range.max));
  }

  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={range.min}
      max={range.max}
      disabled={disabled}
      value={typed ?? value}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={leave}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={`${timeClass} min-w-16 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
    />
  );
}

function SummaryRow({ label, note, on, time, onToggle, onTime }: {
  label: string;
  note: string;
  on: boolean;
  time: string;
  onToggle: (on: boolean) => void;
  onTime: (time: string) => void;
}) {
  return (
    <Row>
      <RowLabel title={label} note={note} />
      <input
        type="time"
        aria-label={`${label} time`}
        value={time}
        onChange={(e) => e.target.value && onTime(e.target.value)}
        className={timeClass}
      />
      <Toggle id={`${label.toLowerCase().replaceAll(" ", "-")}-toggle`} label={label} checked={on} onChange={onToggle} />
    </Row>
  );
}
