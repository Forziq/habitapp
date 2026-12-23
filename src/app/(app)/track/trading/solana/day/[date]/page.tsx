import { notFound } from "next/navigation";
import { getTradingDayView } from "@/server/queries";
import { DayDetail } from "../../../day/[date]/DayDetail";

export default async function SolanaDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  const view = await getTradingDayView(date, "solana");
  if (!view) notFound();
  return <DayDetail {...view} />;
}
