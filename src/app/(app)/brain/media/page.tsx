import { getMediaView, getPerfumes, isLarping } from "@/server/queries";
import { MediaScreen } from "../MediaScreen";
import { PerfumeCabinet } from "../perfumes/PerfumeCabinet";

export default async function MediaPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  // Perfumes have tables of their own, so films and books never have to know about them.
  if ((await searchParams).kind === "perfume") return <PerfumeCabinet perfumes={await getPerfumes()} larping={await isLarping()} />;
  return <MediaScreen {...await getMediaView()} />;
}
