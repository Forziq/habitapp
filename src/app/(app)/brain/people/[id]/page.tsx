import { notFound } from "next/navigation";
import { getPersonView } from "@/server/queries";
import { PersonScreen } from "./PersonScreen";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getPersonView(Number((await params).id));
  if (!view) notFound();
  return <PersonScreen key={view.person.id} {...view} />;
}
