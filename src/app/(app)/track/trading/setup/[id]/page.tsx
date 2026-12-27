import { notFound } from "next/navigation";
import { TRADING_SIDES } from "@/lib/trading";
import { getSetupView } from "@/server/queries";
import { SideLook } from "../../SideLook";
import { SetupDetail } from "./SetupDetail";

export default async function SetupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ side?: string }> }) {
  const [{ id }, { side }] = await Promise.all([params, searchParams]);
  const view = /^\d+$/.test(id) ? await getSetupView(Number(id), TRADING_SIDES.find((value) => value === side)) : null;
  if (!view) notFound();
  return (
    <SideLook side={view.side}>
      <SetupDetail {...view} />
    </SideLook>
  );
}
