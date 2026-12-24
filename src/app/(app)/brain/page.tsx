import { getMediaView } from "@/server/queries";
import { MediaScreen } from "./MediaScreen";

export default async function BrainPage() {
  return <MediaScreen {...await getMediaView()} />;
}
