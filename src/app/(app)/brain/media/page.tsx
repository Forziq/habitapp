import { getMediaView } from "@/server/queries";
import { MediaScreen } from "../MediaScreen";

export default async function MediaPage() {
  return <MediaScreen {...await getMediaView()} />;
}
