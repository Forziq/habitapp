import { notFound } from "next/navigation";
import { getTasksView } from "@/server/queries";
import type { TaskView } from "@/server/services/tasks";
import { TasksView } from "../TasksView";

function parseView(view: string): TaskView | null {
  if (view === "inbox" || view === "today" || view === "upcoming") return { kind: view };
  if (/^\d+$/.test(view)) return { kind: "list", listId: Number(view) };
  return null;
}

export default async function TasksPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  const parsed = parseView(view);
  if (!parsed) notFound();
  const data = await getTasksView(parsed);
  if (!data) notFound();
  return <TasksView view={view} {...data} />;
}
