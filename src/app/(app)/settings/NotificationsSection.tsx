"use client";

import { useEffect, useState } from "react";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { useToast } from "@/components/Toast";
import { removePushSubscription, savePushSubscription, sendTestNotification } from "@/server/actions/push";
import { addedLabel, Section } from "./ui";

export type PushDevice = { id: number; endpoint: string; label: string; createdAt: string };

type Support = "checking" | "no-key" | "ios-install" | "unsupported" | "blocked" | "ready";

const buttonClass = "min-h-12 w-full rounded-xl bg-bg font-medium text-accent-text disabled:opacity-50";

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPod/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "Device";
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
  return `${os} · ${browser}`;
}

function keyToBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export function NotificationsSection({ publicKey, devices }: { publicKey: string | null; devices: PushDevice[] }) {
  const toast = useToast();
  const [support, setSupport] = useState<Support>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<PushDevice | null>(null);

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
      setEndpoint(current);
      setSupport(next);
    }
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const enabledHere = endpoint !== null && devices.some((d) => d.endpoint === endpoint);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("Notifications weren't allowed.");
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
      else toast(result.error);
    } catch {
      toast("Couldn't enable notifications on this device.");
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
      toast(result.error);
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
    if (!result.ok) toast(result.error);
    else toast(`Sent to ${result.data.sent} device${result.data.sent === 1 ? "" : "s"}.`);
  }

  const message: Partial<Record<Support, string>> = {
    "no-key": "Notifications aren't set up on the server yet.",
    "ios-install": "On iPhone, add to Home Screen first (Share → Add to Home Screen), then enable here.",
    unsupported: "This browser can't show notifications.",
    blocked: "Notifications are blocked for this site. Allow them in your browser or system settings, then try again.",
  };

  return (
    <Section title="Notifications">
      {message[support] && <p className="text-label-2">{message[support]}</p>}
      {support === "ready" && !enabledHere && (
        <button type="button" disabled={busy} onClick={enable} className={buttonClass}>
          Enable on this device
        </button>
      )}
      {devices.length === 0 && <p className="text-label-2">No devices yet.</p>}
      <ul>
        {devices.map((device) => (
          <li key={device.id} className="flex items-center gap-2 border-b border-separator py-2 last:border-b-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {device.label || "Device"}
                {device.endpoint === endpoint && (
                  <span className="ml-2 rounded-full bg-fill px-2 py-0.5 text-xs text-label-2">This device</span>
                )}
              </span>
              <span className="block text-sm text-label-2">{addedLabel(device.createdAt)}</span>
            </span>
            <button
              type="button"
              aria-label={`Remove ${device.label || "device"}`}
              onClick={() => setRemoving(device)}
              className="min-h-11 rounded-lg px-3 text-danger"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy || devices.length === 0} onClick={sendTest} className={buttonClass}>
        Send test
      </button>
      <ConfirmSheet
        open={removing !== null}
        title="Remove device"
        message={removing ? `Stop sending notifications to ${removing.label || "this device"}?` : ""}
        confirmLabel="Remove device"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </Section>
  );
}
