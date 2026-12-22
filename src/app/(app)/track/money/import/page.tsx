import { getStatementView } from "@/server/queries";
import { StatementScreen } from "./StatementScreen";

export default async function StatementPage() {
  return <StatementScreen {...await getStatementView()} />;
}
