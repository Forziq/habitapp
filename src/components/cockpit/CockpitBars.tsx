"use client";

import { Moon, Plus, Search, SlidersHorizontal, Sun } from "lucide-react";
import Link from "next/link";
import { useCapture } from "@/components/Capture";
import { useSearch } from "@/components/Search";
import { useToast } from "@/components/Toast";
import { updateSettings } from "@/server/actions/settings";
import { LayersMark, TodayIcon, TrackIcon } from "./icons";
import { pressField } from "./press";

const icon = "size-5.5 shrink-0";

/** Phone: Today and Track, with Capture raised between them. */
export function CockpitTabBar() {
  const capture = useCapture();
  const tab = "flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium [-webkit-touch-callout:none]";
  return (
    <nav
      aria-label="Main"
      className="glass glass-bar fixed inset-x-0 bottom-0 z-40 select-none border-x-0! border-b-0! px-2 pb-[max(8px,calc(env(safe-area-inset-bottom)-12px))] pt-1.5 desk:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-3">
        <Link href="/" aria-current="page" className={`${tab} text-accent-text`}>
          <TodayIcon aria-hidden strokeWidth={1.8} className={icon} />
          Today
        </Link>
        <div className="flex justify-center">
          <button
            type="button"
            aria-label="Capture"
            onClick={() => {
              pressField();
              capture();
            }}
            className="-mt-5.5 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-[0_0_0_6px_var(--ground),0_0_0_7px_var(--outline),0_10px_24px_-8px_var(--accent)] transition-[scale] duration-fast active:scale-[0.97]"
          >
            <Plus aria-hidden strokeWidth={2.4} className="size-6" />
          </button>
        </div>
        {/* Full prefetch keeps the tab in the client cache, so switching is instant. */}
        <Link href="/track" prefetch className={`${tab} text-ink-3`}>
          <TrackIcon aria-hidden strokeWidth={1.8} className={icon} />
          Track
        </Link>
      </div>
    </nav>
  );
}

/** Desktop: the spaces on frosted glass, with search, settings and the theme at the foot. */
export function CockpitSidebar() {
  const openSearch = useSearch();
  const space = "flex h-14 items-center gap-3.5 rounded-2xl border px-4 text-[0.9375rem] font-medium transition-colors duration-fast";
  const quiet = "flex h-11 items-center gap-2.5 rounded-[14px] px-4 text-sm font-medium text-ink-2 transition-colors duration-fast hover:text-ink";
  return (
    <div className="glass fixed inset-y-0 left-0 z-40 hidden w-(--sidebar) flex-col gap-7 overflow-y-auto border-y-0! border-l-0! px-5 py-7 desk:flex">
      <p className="flex h-10 items-center gap-2.5 px-2 text-[1.0625rem] font-semibold tracking-[-0.02em]">
        <LayersMark />
        Life OS
      </p>
      <nav aria-label="Main" className="flex flex-col gap-2">
        <Link href="/" aria-current="page" className={`${space} border-(--hairline) bg-(--glass-strong) text-accent-text shadow-[0_0_0_1px_var(--outline),0_8px_20px_-14px_rgb(20_30_70/0.4)]`}>
          <TodayIcon aria-hidden strokeWidth={1.8} className={icon} />
          Today
          <span aria-hidden className="ml-auto size-1.5 rounded-full bg-accent ring-4 ring-accent-soft" />
        </Link>
        <Link href="/track" prefetch className={`${space} border-transparent text-ink-2 hover:bg-(--glass-strong) hover:text-ink`}>
          <TrackIcon aria-hidden strokeWidth={1.8} className={icon} />
          Track
        </Link>
      </nav>
      <div className="mt-auto flex flex-col gap-1">
        <button type="button" onClick={openSearch} className={quiet}>
          <Search aria-hidden strokeWidth={1.8} className="size-4.5" />
          Search or add
          <kbd aria-hidden className="small-mono ml-auto text-ink-3">⌘K</kbd>
        </button>
        <Link href="/settings" className={quiet}>
          <SlidersHorizontal aria-hidden strokeWidth={1.8} className="size-4.5" />
          Settings
        </Link>
        <ThemeSwitch />
      </div>
    </div>
  );
}

/** Light or dark, saved like the choice in Settings. */
function ThemeSwitch() {
  const toast = useToast();

  async function change() {
    const { dataset } = document.documentElement;
    const before = dataset.theme;
    const dark = before === "dark" || (before === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const theme = dark ? "light" : "dark";
    dataset.theme = theme;
    pressField();
    const result = await updateSettings({ theme });
    if (result.ok) return;
    dataset.theme = before;
    toast(result.error, { tone: "error" });
  }

  return (
    <button type="button" onClick={change} className="row pressable mt-2 flex h-12 items-center gap-2.5 rounded-[14px] px-4 text-sm font-medium text-ink-2">
      <span className="when-light flex items-center gap-2.5">
        <Moon aria-hidden strokeWidth={1.9} className="size-4.5" />
        Dark mode
      </span>
      <span className="when-dark flex items-center gap-2.5">
        <Sun aria-hidden strokeWidth={1.9} className="size-4.5" />
        Light mode
      </span>
    </button>
  );
}
