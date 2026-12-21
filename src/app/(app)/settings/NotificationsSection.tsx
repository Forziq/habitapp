"use client";

import { startTransition, useEffect, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { ListRow } from "@/components/ListGroup";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { dayMonth, instantParts } from "@/lib/dates";
import { removePushSubscription, savePushSubscription, sendTestNotification } from "@/server/actions/push";
import { updateSettings } from "@/server/actions/settings";
import type { AppSettings } from "@/server/services/settings";
import { ActionRow, Row, Section, addedLabel } from "./ui";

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

/** The two daily summaries, then push on the device you're holding, then the others. */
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

  const message: Partial<Record<Support, string>> = {
    "no-key": "Notifications aren't set up on the server yet.",
    "ios-install": "On iPhone, add to Home Screen first (Share → Add to Home Screen), then turn it on here.",
    unsupported: "This browser can't show notifications.",
    blocked: "Notifications are blocked for this site. Allow them in your browser or system settings, then try again.",
  };

  return (
    <>
      <Section title="Notifications" note="Streak at risk sends one late reminder when a habit with a streak is still open, and shows the same on Today. Wind-down is skipped once you’ve finished it for the day.">
        <SummaryRow
          label="Morning summary"
          on={summaries.morningOn}
          time={summaries.morningTime}
          onToggle={(morningOn) => save({ morningOn })}
          onTime={(morningTime) => save({ morningTime })}
        />
        <SummaryRow
          label="Evening summary"
          on={summaries.eveningOn}
          time={summaries.eveningTime}
          onToggle={(eveningOn) => save({ eveningOn })}
          onTime={(eveningTime) => save({ eveningTime })}
        />
        <SummaryRow
          label="Streak at risk"
          on={summaries.streakAlertOn}
          time={summaries.streakAlertTime}
          onToggle={(streakAlertOn) => save({ streakAlertOn })}
          onTime={(streakAlertTime) => save({ streakAlertTime })}
        />
        <SummaryRow
          label="Wind-down"
          on={summaries.windDownOn}
          time={summaries.windDownTime}
          onToggle={(windDownOn) => save({ windDownOn })}
          onTime={(windDownTime) => save({ windDownTime })}
        />
      </Section>

      <Section title={`This ${kind}`}>
        <Row>
          <span className="flex-1">
            Push notifications
            <span className="text-small block text-ink-2">
              {here ? `On since ${dayMonth(instantParts(here.createdAt).date)}` : (message[support] ?? "Off")}
            </span>
          </span>
          {here && <Button variant="ghost" disabled={busy} onClick={sendTest}>Send test</Button>}
        </Row>
        {support === "ready" && !here && <ActionRow label="Turn on notifications" disabled={busy} onClick={enable} />}
        {here && <ActionRow label="Turn off notifications" tone="danger" onClick={() => setRemoving(here)} />}
      </Section>

      {others.length > 0 && (
        <Section title="Other devices">
          {others.map((device) => (
            <ListRow
              key={device.id}
              title={device.label || "Device"}
              subtitle={addedLabel(device.createdAt)}
              trailing={
                <Button variant="ghost" aria-label={`Remove ${device.label || "device"}`} onClick={() => setRemoving(device)} className="text-danger!">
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

function SummaryRow({ label, on, time, onToggle, onTime }: {
  label: string;
  on: boolean;
  time: string;
  onToggle: (on: boolean) => void;
  onTime: (time: string) => void;
}) {
  return (
    <Row>
      <span aria-hidden className="flex-1">{label}</span>
      <input
        type="time"
        aria-label={`${label} time`}
        value={time}
        onChange={(e) => e.target.value && onTime(e.target.value)}
        className="mono h-11 appearance-none rounded-control bg-transparent px-2 text-base text-ink-2 hover:bg-raised desk:text-sm [&::-webkit-calendar-picker-indicator]:hidden"
      />
      <Toggle id={`${label.toLowerCase().replaceAll(" ", "-")}-toggle`} label={label} checked={on} onChange={onToggle} />
    </Row>
  );
}
