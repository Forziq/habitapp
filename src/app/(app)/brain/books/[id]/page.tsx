import { notFound } from "next/navigation";
import { getBookView } from "@/server/queries";
import { BookScreen } from "./BookScreen";

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const bookId = Number((await params).id);
  const view = Number.isInteger(bookId) ? await getBookView(bookId) : null;
  if (!view) notFound();
  return <BookScreen {...view} />;
}
