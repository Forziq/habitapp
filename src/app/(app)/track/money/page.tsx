import { isMonth } from "@/lib/money";
import { getMoneyView } from "@/server/queries";
import { MoneyScreen } from "./MoneyScreen";

export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ month?: string; list?: string }> }) {
  const { month, list } = await searchParams;
  return <MoneyScreen {...await getMoneyView({ month: isMonth(month) ? month : undefined, list: /^\d+$/.test(list ?? "") ? Number(list) : undefined })} />;
}
