import { getActivityView } from "@/server/queries";
import { ActivityView } from "./ActivityView";

export default async function ActivityPage() {
  const { today, activity } = await getActivityView();
  return <ActivityView today={today} activity={activity} />;
}
