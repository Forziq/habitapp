"use client";

import * as Sentry from "@sentry/nextjs";
import { Unlink } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";

/** Takes the place of the page; the navigation around it still works. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // An error from the server has a digest and was already reported there.
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState icon={Unlink} title="Something went wrong loading this page" message="The rest of the app still works, and nothing is lost." className="py-24">
        <Button onClick={reset}>Try again</Button>
      </EmptyState>
    </div>
  );
}
