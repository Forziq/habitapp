import { getActivityView } from "@/server/queries";
import { ActivityView } from "./ActivityView";

export default async function ActivityPage() {
  return <ActivityView {...await getActivityView()} />;
}
