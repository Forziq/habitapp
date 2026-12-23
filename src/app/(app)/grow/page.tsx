import { getGoalsView } from "@/server/queries";
import { GrowScreen } from "./GrowScreen";

export default async function GrowPage() {
  return <GrowScreen {...await getGoalsView()} />;
}
