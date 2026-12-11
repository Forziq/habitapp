import { getHabitsView } from "@/server/queries";
import { HabitsView } from "./HabitsView";

export default async function HabitsPage() {
  const { active, archived } = await getHabitsView();
  return <HabitsView active={active} archived={archived} />;
}
