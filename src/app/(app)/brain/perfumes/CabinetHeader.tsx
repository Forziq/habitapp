"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { PageHeader } from "@/components/PageHeader";
import { useOpenKey } from "@/components/useSheetDialog";
import { KindChips } from "../KindChips";
import { AddSheet } from "./AddPerfume";

/** Media's title and kinds, with the button for a new perfume once there is a cabinet to add to. */
export function CabinetHeader({ empty = false }: { empty?: boolean }) {
  const [adding, setAdding] = useState(false);
  const addKey = useOpenKey(adding);
  return (
    <>
      <PageHeader
        title="Media"
        back={{ href: "/brain", label: "Brain" }}
        backOnPhoneOnly
        eyebrow="Brain"
        actions={!empty && <IconButton label="Add a perfume" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={!empty && <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a perfume</Button>}
      />
      <KindChips kind="perfume" />
      <AddSheet key={addKey} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
