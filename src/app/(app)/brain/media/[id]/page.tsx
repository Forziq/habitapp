import { notFound, redirect } from "next/navigation";
import { mediaHref } from "@/lib/media";
import { getMediaItem } from "@/server/queries";
import { RecordLinks } from "../../RecordLinks";
import { TitleScreen } from "./TitleScreen";

export default async function TitlePage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getMediaItem(Number((await params).id));
  if (!view) notFound();
  if (view.item.kind === "book") redirect(mediaHref(view.item));
  return (
    <div className="flex flex-col gap-6">
      <TitleScreen {...view} />
      <RecordLinks type="media" id={view.item.id} />
    </div>
  );
}
