"use client";

import { CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";

const COPIED_MS = 1500;

export const codeClass = "text-data block break-all rounded-control border border-line bg-ground px-3 py-2.5 text-ink";

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="text-small flex min-h-11 items-center justify-between gap-3 py-1.5">
      <dt className="shrink-0 text-ink-2">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

type Props = {
  title: string;
  /** "token" or "password". */
  kind: string;
  /** null keeps the sheet closed. */
  secret: string | null;
  /** The secret as it's shown before Show is pressed. */
  mask: (secret: string) => string;
  onClose: () => void;
  /** Detail rows under the secret. */
  children?: ReactNode;
};

/** Shows a secret once. It stays masked until asked, and the sheet can't be swiped away until it's copied. */
export function SecretSheet(props: Props) {
  return <SecretContent key={props.secret ?? ""} {...props} />;
}

function SecretContent({ title, kind, secret, mask, onClose, children }: Props) {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const [saved, setSaved] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  useEffect(() => {
    if (!justCopied) return;
    const timer = setTimeout(() => setJustCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [justCopied]);

  const value = secret ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setSaved(true);
      setJustCopied(true);
    } catch {
      setShown(true);
      toast(`Couldn't copy it. Select the ${kind} and copy it by hand.`, { tone: "error" });
    }
  }

  return (
    <Sheet open={secret !== null} onClose={onClose} title={title} cancelLabel="Done" locked={!saved}>
      <div className="space-y-3.5">
        <p className="text-small flex gap-2.5 rounded-card bg-warn-soft px-3.5 py-3 text-warn">
          <CircleAlert aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
          Copy it now. You won&apos;t see it again; if you lose it, revoke it and make a new one.
        </p>
        <code data-testid={`new-${kind}`} className={`${codeClass} ${shown ? "select-all" : ""}`}>
          {shown ? value : mask(value)}
        </code>
        <div className="flex gap-2">
          <Button variant="quiet" onClick={() => setShown(!shown)} className="flex-1">{shown ? "Hide" : "Show"}</Button>
          <Button onClick={copy} className="flex-2">
            <span aria-live="polite">{justCopied ? "Copied" : `Copy ${kind}`}</span>
          </Button>
        </div>
        {children && <dl className="divide-y divide-line">{children}</dl>}
      </div>
    </Sheet>
  );
}
