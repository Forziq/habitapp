import { getImportView } from "@/server/queries";
import { ImportView } from "./ImportView";

export default async function ImportPage() {
  const view = await getImportView();
  // Following a link and not are two different pages, so one never starts where the other was left.
  return <ImportView key={view.link ? "linked" : "unlinked"} {...view} />;
}
