import { notFound } from "next/navigation";
import { getVideoView } from "@/server/queries";
import { SideLook } from "../../SideLook";
import { VideoScreen } from "./VideoScreen";

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getVideoView(Number(id)) : null;
  if (!view) notFound();
  return (
    <SideLook side="futures_forex">
      <VideoScreen key={view.video.id} {...view} />
    </SideLook>
  );
}
