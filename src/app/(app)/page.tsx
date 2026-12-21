import { getTodayView } from "@/server/queries";
import { Cockpit } from "./cockpit/Cockpit";
import { lifeosFonts } from "./cockpit/fonts";

export default async function TodayPage() {
  const view = await getTodayView();
  return (
    <>
      {/* On the page rather than the layout, so only Today loads these faces. */}
      <style>{lifeosFonts}</style>
      <Cockpit {...view} />
    </>
  );
}
