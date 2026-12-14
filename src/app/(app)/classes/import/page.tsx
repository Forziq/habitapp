import { requireUser } from "@/server/auth/session";
import { ImportView } from "./ImportView";

export default async function ImportPage() {
  await requireUser();
  return <ImportView />;
}
