import type { ReactNode } from "react";
import { getPeopleView } from "@/server/queries";
import { PeopleScreen } from "./PeopleScreen";

/** The list stays where it is while one person after another opens beside it. */
export default async function PeopleLayout({ children }: { children: ReactNode }) {
  return <PeopleScreen {...await getPeopleView()}>{children}</PeopleScreen>;
}
