import { notFound } from "next/navigation";
import { sideOf } from "@/lib/trading";
import { getTradeView } from "@/server/queries";
import { TradeDetail } from "./TradeDetail";
import { RecordLinks } from "../../../brain/RecordLinks";
import { SideLook } from "../SideLook";

export default async function TradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = /^\d+$/.test(id) ? await getTradeView(Number(id)) : null;
  if (!view) notFound();
  return (
    <SideLook side={sideOf(view.trade.source)}>
      <TradeDetail {...view} linked={<RecordLinks type="trade" id={view.trade.id} />} />
    </SideLook>
  );
}
