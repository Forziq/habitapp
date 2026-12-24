import { isPeriod } from "@/lib/goals";
import { getGoalsView } from "@/server/queries";
import { GrowScreen } from "./GrowScreen";

/** ?goal=2027 opens a new goal for that year: Wrapped ends there. */
export default async function GrowPage({ searchParams }: { searchParams: Promise<{ goal?: string }> }) {
  const [{ goal }, view] = await Promise.all([searchParams, getGoalsView()]);
  return <GrowScreen {...view} add={goal !== undefined && isPeriod(goal) && goal >= view.today.slice(0, goal.length) ? goal : null} />;
}
