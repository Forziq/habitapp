import { getParcelsView } from "@/server/queries";
import { ParcelsScreen } from "./ParcelsScreen";

export default async function ParcelsPage() {
  return <ParcelsScreen {...await getParcelsView()} />;
}
