import { notFound } from "next/navigation";
import { getGradeModuleView } from "@/server/queries";
import { ModuleScreen } from "./ModuleScreen";

/** ?name= is the module's code, or its title: either can hold a slash. */
export default async function GradeModulePage({ searchParams }: { searchParams: Promise<{ name?: string }> }) {
  const { name } = await searchParams;
  const view = typeof name === "string" ? await getGradeModuleView(name) : null;
  if (!view) notFound();
  return <ModuleScreen {...view} />;
}
