"use client";

import { Gauge, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { PageHeader } from "@/components/PageHeader";
import { useOpenKey } from "@/components/useSheetDialog";
import { KindChips } from "../KindChips";
import { AddSheet } from "./AddPerfume";
import { CheckSheet } from "./CheckSheet";

/** Media's title and kinds, with the buttons to check and to add one once there is a cabinet. */
export function CabinetHeader({ empty = false }: { empty?: boolean }) {
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  const addKey = useOpenKey(adding);
  const checkKey = useOpenKey(checking);
  return (
    <>
      <PageHeader
        title="Media"
        back={{ href: "/brain", label: "Brain" }}
        backOnPhoneOnly
        eyebrow="Brain"
        actions={!empty && (
          <>
            <IconButton label="Check a perfume" onClick={() => setChecking(true)} icon={<Gauge aria-hidden strokeWidth={1.8} className="size-5" />} />
            <IconButton label="Add a perfume" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />
          </>
        )}
        desktopActions={!empty && (
          <>
            <Button variant="quiet" onClick={() => setChecking(true)}><Gauge aria-hidden strokeWidth={1.8} className="size-4.5" />Check a perfume</Button>
            <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a perfume</Button>
          </>
        )}
      />
      <KindChips kind="perfume" />
      <CheckSheet key={`check-${checkKey}`} open={checking} onClose={() => setChecking(false)} />
      <AddSheet key={`add-${addKey}`} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
