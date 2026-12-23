import { isValidDate } from "@/lib/day";
import { getBodyView } from "@/server/queries";
import { BodyScreen } from "./BodyScreen";

export default async function BodyPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week } = await searchParams;
  return <BodyScreen {...await getBodyView(typeof week === "string" && isValidDate(week) ? week : undefined)} />;
}
