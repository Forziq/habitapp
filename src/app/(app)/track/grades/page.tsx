import { getGradesView } from "@/server/queries";
import { GradesScreen } from "./GradesScreen";

export default async function GradesPage() {
  return <GradesScreen {...await getGradesView()} />;
}
