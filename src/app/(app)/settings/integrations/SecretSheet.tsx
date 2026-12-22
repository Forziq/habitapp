"use client";

import { Check, Eye } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";

export const codeClass = "mono text-[0.8125rem] block break-all rounded-field row px-3.5 py-3 leading-5!";

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
      <dt className="shrink-0 text-ink-2">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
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
  const key = useOpenKey(props.secret !== null);
  return <SecretContent key={key} {...props} />;
}

function SecretContent({ title, kind, secret, mask, onClose, children }: Props) {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const [saved, setSaved] = useState(false);

  const value = secret ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setSaved(true);
    } catch {
      setShown(true);
      toast(`Couldn't copy it. Select the ${kind} and copy it by hand.`, { tone: "error" });
    }
  }

  return (
    <Sheet
      open={secret !== null}
      onClose={onClose}
      title={title}
      locked={!saved}
      primaryAction={saved ? { label: "Done", onClick: onClose } : { label: `Copy ${kind}`, onClick: copy }}
      secondaryAction={{ label: shown ? "Hide" : "Show", onClick: () => setShown(!shown) }}
    >
      <div className="flex flex-col gap-3.5">
        <code data-testid={`new-${kind}`} className={`${codeClass} ${shown ? "select-all" : ""}`}>{shown ? value : mask(value)}</code>
        <p role="status" className={`flex gap-2 text-sm ${saved ? "text-ok-text" : "text-warn"}`}>
          {saved ? <Check aria-hidden strokeWidth={2.4} className="mt-px size-4.5 shrink-0" /> : <Eye aria-hidden strokeWidth={1.8} className="mt-px size-4.5 shrink-0" />}
          {saved ? "Copied" : "Shown once. If you lose it, revoke it and make a new one."}
        </p>
        {children && <dl className="divide-y divide-line">{children}</dl>}
      </div>
    </Sheet>
  );
}
