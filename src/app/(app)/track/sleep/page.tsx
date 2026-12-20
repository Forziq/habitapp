import { getSleepView } from "@/server/queries";
import { SleepView } from "./SleepView";

export default async function SleepPage() {
  return <SleepView {...await getSleepView()} />;
}
