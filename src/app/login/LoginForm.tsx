"use client";

import { useActionState, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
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
    <div className="w-full max-w-sm rounded-3xl bg-surface p-6 shadow-sm">
      <h1 className="mb-6 text-center text-3xl font-bold">Habit</h1>
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div>
          <label htmlFor="password" className="mb-1 block text-sm text-muted">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            className="min-h-12 w-full rounded-xl border border-separator bg-background px-4"
          />
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button
          type="submit"
          disabled={pending}
          className="min-h-12 w-full rounded-xl bg-accent font-semibold text-white disabled:opacity-60"
        >
          Sign in
        </button>
      </form>
      <button
        type="button"
        onClick={usePasskey}
        disabled={passkeyBusy}
        className="mt-3 min-h-12 w-full rounded-xl bg-background font-medium disabled:opacity-60"
      >
        Use passkey
      </button>
    </div>
  );
}
