"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { Button } from "@/components/Button";

/** Takes the place of the page; the navigation around it still works. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // An error from the server has a digest and was already reported there.
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-card border border-line bg-surface p-4">
      <h1 className="text-head">Something went wrong loading this page</h1>
      <p className="text-small text-ink-2">Your habits and tasks are safe. Try again, and if it keeps happening check /api/health.</p>
      <Button variant="quiet" onClick={reset} className="mt-1">
        Try again
      </Button>
    </div>
  );
}
