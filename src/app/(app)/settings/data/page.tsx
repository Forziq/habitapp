import { requireUser } from "@/server/auth/session";
import { DataSection, ErrorReportsSection } from "../SignInSection";
import { PhoneHeader } from "../ui";

export default async function DataPage() {
  await requireUser();
  return (
    <div className="space-y-5">
      <PhoneHeader title="Data" />
      <DataSection />
      <ErrorReportsSection />
    </div>
  );
}
