import { getHabitsView } from "@/server/queries";
import { HabitsView } from "./HabitsView";

export default async function HabitsPage() {
  return <HabitsView {...await getHabitsView()} />;
}
