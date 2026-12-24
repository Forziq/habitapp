import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { kindOfShelf } from "@/lib/brain";
import { getShelfView } from "@/server/queries";
import { ShelfScreen } from "./ShelfScreen";

type Props = { children: ReactNode; params: Promise<{ shelf: string }> };

/** The list stays where it is while one after another opens beside it. */
export default async function ShelfLayout({ children, params }: Props) {
  const kind = kindOfShelf((await params).shelf);
  if (!kind) notFound();
  return <ShelfScreen {...await getShelfView(kind)}>{children}</ShelfScreen>;
}
