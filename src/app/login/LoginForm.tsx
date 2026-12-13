"use client";

import { useActionState, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { login, passkeyLogin, passkeyLoginOptions } from "@/server/actions/auth";

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(login, {});
  const [passkeyError, setPasskeyError] = useState<string>();
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  async function usePasskey() {
    setPasskeyError(undefined);
    setPasskeyBusy(true);
    try {
      const options = await passkeyLoginOptions();
      let response;
      try {
        response = await startAuthentication({ optionsJSON: options });
      } catch {
        setPasskeyError("Passkey sign-in was cancelled.");
        return;
      }
      const result = await passkeyLogin(response, next);
      if (result && !result.ok) setPasskeyError(result.error);
    } finally {
      setPasskeyBusy(false);
    }
  }

  const error = state.error ?? passkeyError;

  return (
    <div className="w-full max-w-[22rem]">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG needs no optimisation */}
      <img src="/icons/icon.svg" alt="" width={72} height={72} className="mx-auto size-[72px] rounded-control" />
      <h1 className="text-title mb-6 mt-4 text-center">Habit</h1>
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <Field
          id="password"
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
        />
        {error && <p role="alert" className="text-control text-danger">{error}</p>}
        <Button type="submit" size="large" disabled={pending} className="w-full">
          Sign in
        </Button>
      </form>
      <Button variant="quiet" size="large" onClick={usePasskey} disabled={passkeyBusy} className="mt-3 w-full">
        Sign in with a passkey
      </Button>
    </div>
  );
}
