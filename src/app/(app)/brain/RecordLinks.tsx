import { DRAFT_SOURCES, type RecordRef } from "@/lib/brain";
import { getRecordLinks } from "@/server/queries";
import { LinkedPanel } from "./Linked";

/** What belongs with a record, for its own page: nothing at all while there is nothing, unless a lesson can be drafted from it. */
export async function RecordLinks({ type, id }: RecordRef) {
  const { links, draft } = await getRecordLinks({ type, id });
  const drafts = DRAFT_SOURCES.some((source) => source === type);
  if (links.length === 0 && !drafts) return null;
  return <LinkedPanel of={{ type, id }} links={links} draft={drafts ? draft : undefined} />;
}
