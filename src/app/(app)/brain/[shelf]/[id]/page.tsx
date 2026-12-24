import { notFound, redirect } from "next/navigation";
import { BRAIN_WORDS, brainHref } from "@/lib/brain";
import { getBrainItemView } from "@/server/queries";
import { NoteScreen } from "./NoteScreen";

export default async function NotePage({ params }: { params: Promise<{ shelf: string; id: string }> }) {
  const { shelf, id } = await params;
  const view = /^\d+$/.test(id) ? await getBrainItemView(Number(id)) : null;
  if (!view) notFound();
  // It moved to another shelf since the link was made.
  if (BRAIN_WORDS[view.item.kind].shelf !== shelf) redirect(brainHref(view.item));
  return <NoteScreen key={view.item.id} {...view} />;
}
