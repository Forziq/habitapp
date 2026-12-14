import { isValidDate } from "@/lib/day";
import { getClassesView } from "@/server/queries";
import { ClassesView } from "./ClassesView";

export default async function ClassesPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { week } = await searchParams;
  const view = await getClassesView(typeof week === "string" && isValidDate(week) ? week : undefined);
  return <ClassesView {...view} />;
}
