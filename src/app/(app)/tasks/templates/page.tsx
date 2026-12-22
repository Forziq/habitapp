import { getTemplatesView } from "@/server/queries";
import { TemplatesView } from "./TemplatesView";

export default async function TemplatesPage() {
  const { templates, today } = await getTemplatesView();
  return <TemplatesView templates={templates} today={today} />;
}
