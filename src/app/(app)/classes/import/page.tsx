import { getImportView } from "@/server/queries";
import { ImportView } from "./ImportView";

export default async function ImportPage() {
  return <ImportView {...await getImportView()} />;
}
