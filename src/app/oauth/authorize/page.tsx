import { redirect } from "next/navigation";
import { Button } from "@/components/Button";
import { getCurrentUser } from "@/server/auth/session";
import { readAuthorizeRequest, type AuthorizeParams } from "@/server/services/oauth";
import { ConsentForm } from "./ConsentForm";
import { ConsentPanel } from "./ConsentPanel";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Where an app such as Claude sends the user to agree to a connection. */
export default async function AuthorizePage({ searchParams }: Props) {
  const entries = Object.entries(await searchParams).filter((entry): entry is [string, string | string[]] => entry[1] !== undefined);
  const params: AuthorizeParams = Object.fromEntries(entries.filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  if (!(await getCurrentUser())) {
    const here = `/oauth/authorize?${new URLSearchParams(params as Record<string, string>)}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  const repeats = Object.keys(params).length !== entries.length;
  const result = repeats ? { refused: "The app's request isn't valid. Go back to the app and try again." } : await readAuthorizeRequest(params);
  if ("redirect" in result) redirect(result.redirect);
  if ("refused" in result) {
    return (
      <ConsentPanel title="This app can't connect" intro={result.refused}>
        <Button href="/" variant="quiet" size="large" className="w-full">Open Habit</Button>
      </ConsentPanel>
    );
  }
  const { clientName, redirectHost, scope } = result.request;
  return <ConsentForm params={params as Record<string, string>} clientName={clientName} redirectHost={redirectHost} scope={scope} />;
}
