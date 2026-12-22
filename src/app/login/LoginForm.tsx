"use client";

import { browserSupportsWebAuthnAutofill, startAuthentication, type AuthenticationResponseJSON } from "@simplewebauthn/browser";
import { Check, KeyRound } from "lucide-react";
import { useActionState, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { LayersMark } from "@/components/shell/icons";
import { pressField } from "@/components/shell/press";
import { duration } from "@/lib/motion";
import { login, passkeyLogin, passkeyLoginOptions } from "@/server/actions/auth";

type PasskeyState = { busy?: boolean; done?: boolean; cancelled?: boolean; error?: string };

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(login, {});
  const [passkey, setPasskey] = useState<PasskeyState>({});

  const finish = useCallback(
    async (response: AuthenticationResponseJSON) => {
      const result = await passkeyLogin(response, next);
      if (!result.ok) {
        setPasskey({ error: result.error });
        return;
      }
      setPasskey({ done: true });
      pressField();
      // A full load, so the app starts with the signed-in theme and accent.
      setTimeout(() => window.location.replace(result.data), duration("base"));
    },
    [next],
  );

  // Offers a saved passkey from the password field, where the browser can.
  useEffect(() => {
    let left = false;
    async function offer() {
      if (!(await browserSupportsWebAuthnAutofill())) return;
      const options = await passkeyLoginOptions();
      if (left) return;
      const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: true });
      if (!left) await finish(response);
    }
    // Rejects when the passkey button takes over or nothing is picked: both are fine.
    offer().catch(() => {});
    return () => {
      left = true;
    };
  }, [finish]);

  async function signInWithPasskey() {
    setPasskey({ busy: true });
    let response: AuthenticationResponseJSON;
    try {
      response = await startAuthentication({ optionsJSON: await passkeyLoginOptions() });
    } catch {
      setPasskey({ cancelled: true });
      return;
    }
    await finish(response);
  }

  return (
    <>
      <LayersMark size={56} />
      <h1 className="text-display">Life OS</h1>
      <div className="glass glass-strong flex w-full flex-col gap-4 rounded-hero p-6">
        <div>
          <Button onClick={signInWithPasskey} working={passkey.busy} disabled={passkey.done} className="w-full disabled:opacity-100!">
            {passkey.done ? <Check aria-hidden strokeWidth={2.5} className="size-5" /> : <KeyRound aria-hidden strokeWidth={1.8} className="size-5" />}
            {passkey.done ? "Signed in" : passkey.busy ? "Waiting for your passkey…" : "Sign in with a passkey"}
          </Button>
          <div role="status">{passkey.cancelled && <p className="text-small mt-2 text-center text-ink-2">Passkey sign-in was cancelled.</p>}</div>
          {passkey.error && <FieldError>{passkey.error}</FieldError>}
        </div>
        <p className="text-small flex items-center gap-3 text-ink-2 before:h-px before:flex-1 before:bg-track after:h-px after:flex-1 after:bg-track">or</p>
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <Field id="password" name="password" label="Password" type="password" autoComplete="current-password webauthn" error={state.error} required />
          <Button type="submit" variant="quiet" working={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
        </form>
      </div>
    </>
  );
}
