import { getSettingsView } from "@/server/queries";
import { PasskeysSection, PasswordRow, SignOutButton } from "../SignInSection";
import { PhoneHeader, Section } from "../ui";

export default async function SignInPage() {
  const { passkeys } = await getSettingsView();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Sign-in" />
      <PasskeysSection passkeys={passkeys} />
      <Section title="Password">
        <PasswordRow />
      </Section>
      <SignOutButton />
    </div>
  );
}
