import { notFound } from "next/navigation";
import { getTradeView } from "@/server/queries";
import { TradeDetail } from "./TradeDetail";

export default async function TradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getTradeView(Number(id)) : null;
  if (!view) notFound();
  return <TradeDetail {...view} />;
}
