import { getSplitsView } from "@/server/queries";
import { SplitsScreen } from "./SplitsScreen";

export default async function SplitsPage() {
  return <SplitsScreen {...await getSplitsView()} />;
}
