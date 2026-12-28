import { backupIsLate } from "@/lib/backups";
import { timeAgo } from "@/lib/dates";
import { getAppContext } from "@/server/queries";
import { backupCheck } from "@/server/services/backups";
import { DataSection, ErrorReportsSection } from "../SignInSection";
import { PhoneHeader } from "../ui";

export default async function DataPage() {
  const { settings } = await getAppContext();
  const check = backupCheck(settings);
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Data" />
      <DataSection backup={check && { when: check.newestAt ? timeAgo(check.newestAt.toISOString(), now.getTime()) : "none yet", late: backupIsLate(check) }} />
      <ErrorReportsSection />
    </div>
  );
}
