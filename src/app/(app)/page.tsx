import { getTodayView } from "@/server/queries";
import { TodayView } from "./TodayView";

export default async function TodayPage() {
  const view = await getTodayView();
  return <TodayView {...view} />;
}
