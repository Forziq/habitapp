import { requireUser } from "@/server/auth/session";
import { DataSection, ErrorReportsSection } from "../SignInSection";
import { PhoneHeader } from "../ui";

export default async function DataPage() {
  await requireUser();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Data" />
      <DataSection />
      <ErrorReportsSection />
    </div>
  );
}
