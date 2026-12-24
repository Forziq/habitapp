import { notFound } from "next/navigation";
import { getPersonView } from "@/server/queries";
import { RecordLinks } from "../../RecordLinks";
import { PersonScreen } from "./PersonScreen";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getPersonView(Number((await params).id));
  if (!view) notFound();
  return (
    <div className="flex flex-col gap-6">
      <PersonScreen key={view.person.id} {...view} />
      <RecordLinks type="person" id={view.person.id} />
    </div>
  );
}
