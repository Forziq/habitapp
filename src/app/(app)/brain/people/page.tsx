import { UserRound } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { getPeopleView } from "@/server/queries";
import { ComingUp } from "./parts";

/** Desktop: what stands beside the list until someone is opened. The phone has it all in the list. */
export default async function PeoplePage() {
  const { people, coming } = await getPeopleView();
  if (people.length === 0) return null;
  return <div className="max-desk:hidden">{coming.length > 0 ? <ComingUp coming={coming} hero /> : <EmptyState icon={UserRound} title="Pick someone" className="py-32" />}</div>;
}
