import { notFound } from "next/navigation";
import { getTradingDayView } from "@/server/queries";
import { DayDetail } from "./DayDetail";
import { SideLook } from "../../SideLook";

export default async function TradingDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  const view = await getTradingDayView(date, "futures_forex");
  if (!view) notFound();
  return (
    <SideLook side="futures_forex">
      <DayDetail {...view} />
    </SideLook>
  );
}
