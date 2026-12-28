import { notFound } from "next/navigation";
import { getBookView } from "@/server/queries";
import { RecordLinks } from "../../RecordLinks";
import { BookScreen } from "./BookScreen";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ in?: string }> };

export default async function BookPage({ params, searchParams }: Props) {
  const bookId = Number((await params).id);
  const view = Number.isInteger(bookId) ? await getBookView(bookId, Number((await searchParams).in) || null) : null;
  if (!view) notFound();
  return (
    <div className="flex flex-col gap-6">
      <BookScreen {...view} />
      <RecordLinks type="media" id={bookId} />
    </div>
  );
}
