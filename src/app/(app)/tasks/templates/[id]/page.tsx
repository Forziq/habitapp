import { notFound } from "next/navigation";
import { getTemplatesView } from "@/server/queries";
import { TemplateEditor } from "../TemplateEditor";

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { templates, lists } = await getTemplatesView();
  const template = templates.find((one) => String(one.id) === id) ?? null;
  if (!template && id !== "new") notFound();
  return <TemplateEditor key={id} template={template} lists={lists} />;
}
