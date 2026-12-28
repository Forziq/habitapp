import { notFound, redirect } from "next/navigation";
import { mediaHref } from "@/lib/media";
import { getMediaItem } from "@/server/queries";
import { RecordLinks } from "../../RecordLinks";
import { TitleScreen } from "./TitleScreen";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ in?: string }> };

export default async function TitlePage({ params, searchParams }: Props) {
  const view = await getMediaItem(Number((await params).id), Number((await searchParams).in) || null);
  if (!view) notFound();
  if (view.item.kind === "book") redirect(mediaHref(view.item));
  return (
    <div className="flex flex-col gap-6">
      <TitleScreen {...view} />
      <RecordLinks type="media" id={view.item.id} />
    </div>
  );
}
