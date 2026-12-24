"use client";

import { X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { ActionResult } from "@/server/actions/result";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { pressField } from "./shell/press";
import { useToast } from "./Toast";

export type Step = {
  /** Beside its node on desktop. */
  name: string;
  /** The page's heading while it's on. */
  title: ReactNode;
  subtitle?: ReactNode;
  body: ReactNode;
};

/** One thing at a time over the whole screen: the wind-down and the reviews. */
export function Steps({ label, closeHref, steps, canSkip = false, finish, save, onFinished }: {
  label: string;
  closeHref: string;
  steps: Step[];
  /** Next saves something on some steps, so there is a way past without it. */
  canSkip?: boolean;
  /** The last step's button. */
  finish: string;
  /** What Next saves on a step, if anything. */
  save: (step: number) => Promise<ActionResult> | null;
  onFinished: () => void;
}) {
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  /** The first step is there at once; the others slide in. */
  const [moved, setMoved] = useState(false);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const last = step === steps.length - 1;
  const { title, subtitle, body } = steps[step];

  function go(to: number) {
    setBack(to < step);
    setMoved(true);
    setStep(to);
    window.scrollTo(0, 0);
    // The new step is read out, and the keyboard starts at its top.
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function next() {
    if (saving) return;
    setSaving(true);
    const result = await save(step);
    setSaving(false);
    if (result && !result.ok) return toast(result.error, { tone: "error" });
    pressField();
    if (last) onFinished();
    else go(step + 1);
  }

  return (
    <div className="flex min-h-[calc(100dvh-2.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col gap-5 desk:min-h-0 desk:gap-6">
      <header className="flex items-center justify-between gap-3">
        <p className="eyebrow text-ink-2!">{label} · {step + 1} of {steps.length}</p>
        <IconButton label="Close" href={closeHref} icon={<X aria-hidden strokeWidth={1.8} className="size-5" />} />
      </header>
      <Thread step={step} names={steps.map(({ name }) => name)} className="desk:hidden" />
      <div className="flex flex-1 flex-col gap-5 desk:grid desk:grid-cols-[220px_minmax(0,1fr)] desk:content-start desk:gap-8">
        <ol aria-label="Steps" className="flex flex-col max-desk:hidden">
          {steps.map(({ name }, index) => (
            <li key={name} aria-current={index === step ? "step" : undefined} className="relative flex h-12 items-center gap-4">
              {index > 0 && <span aria-hidden className={`absolute -top-6 left-[7px] h-12 w-px ${index <= step ? "bg-ink" : "bg-node"}`} />}
              <StepNode state={index < step ? "done" : index === step ? "current" : "next"} />
              <span className={index === step ? "font-medium" : "text-ink-2"}>{name}</span>
            </li>
          ))}
        </ol>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <section key={step} aria-labelledby="step-heading" data-back={back ? "" : undefined} className={`flex flex-col gap-5 ${moved ? "step-in" : ""}`}>
            <div>
              <h1 ref={heading} id="step-heading" tabIndex={-1} className="text-display outline-hidden!">{title}</h1>
              {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
            </div>
            {body}
          </section>
          <div className="mt-auto flex items-center gap-2.5 pt-3 desk:mt-0 desk:justify-end">
            <Button variant="quiet" disabled={step === 0} onClick={() => go(step - 1)}>Back</Button>
            {canSkip && !last && <Button variant="ghost" onClick={() => go(step + 1)}>Skip</Button>}
            <Button onClick={next} disabled={saving} className="flex-1 desk:max-w-44">{last ? finish : "Next"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepNode({ state }: { state: "done" | "current" | "next" }) {
  const look = { done: "bg-ink", current: "bg-accent ring-4 ring-accent-soft", next: "border-[1.5px] border-node bg-ground" }[state];
  return <span aria-hidden className={`relative size-[15px] shrink-0 rounded-full transition-colors duration-base ${look}`} />;
}

/** The steps as nodes on one thread, which fills on the way. */
export function Thread({ step, names, className = "" }: { step: number; names: string[]; className?: string }) {
  return (
    <div aria-hidden className={`relative flex h-5 items-center justify-between ${className}`}>
      <span className="absolute inset-x-1 top-1/2 h-px bg-edge" />
      <span className="absolute inset-x-1 top-1/2 h-px origin-left bg-ink transition-transform duration-(--page) ease-calm" style={{ transform: `scaleX(${names.length > 1 ? step / (names.length - 1) : 1})` }} />
      {names.map((name, index) => <StepNode key={name} state={index < step ? "done" : index === step ? "current" : "next"} />)}
    </div>
  );
}
