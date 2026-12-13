"use client";

import { browserSupportsWebAuthnAutofill, startAuthentication, type AuthenticationResponseJSON } from "@simplewebauthn/browser";
import { Check, KeyRound } from "lucide-react";
import { useActionState, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { Logo } from "@/components/Logo";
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
    <div className="flex w-full max-w-md flex-1 flex-col gap-5 desk:max-w-[400px] desk:flex-none">
      <p className="flex items-center gap-2.5 text-[1.375rem] font-bold leading-7 tracking-[-0.02em] max-desk:mt-16">
        <Logo size={30} />
        Habit
      </p>
      <div className="flex flex-col gap-5 desk:gap-4.5 desk:rounded-card desk:border desk:border-line desk:bg-surface desk:p-7">
        <div>
          <h1 className="text-display desk:text-2xl">Welcome back</h1>
          <p className="mt-1.5 text-ink-2 desk:text-small desk:mt-1">Sign in to see today.</p>
        </div>
        <div>
          <Button size="large" onClick={signInWithPasskey} disabled={passkey.busy || passkey.done} className="w-full disabled:bg-accent! disabled:text-on-accent!">
            {passkey.done ? <Check aria-hidden strokeWidth={2.5} className="fade-in size-5" /> : <KeyRound aria-hidden strokeWidth={1.75} className="size-5" />}
            {passkey.done ? "Signed in" : "Sign in with a passkey"}
          </Button>
          <div role="status">{passkey.cancelled && <p className="text-small mt-2">Passkey sign-in was cancelled.</p>}</div>
          {passkey.error && <p role="alert" className="text-small mt-2 text-danger">{passkey.error}</p>}
        </div>
        <p className="text-small flex items-center gap-3 text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
          <span>or<span className="desk:hidden"> use your password</span></span>
        </p>
        <form action={formAction} className="space-y-5 desk:space-y-4.5">
          <input type="hidden" name="next" value={next} />
          <Field
            id="password"
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password webauthn"
            placeholder="Your password"
            error={state.error}
            required
          />
          <Button type="submit" variant="quiet" size="large" disabled={pending} className="w-full">
            Sign in
          </Button>
        </form>
      </div>
      <p className="text-small text-ink-3 max-desk:mt-auto max-desk:text-center">Private app. There&apos;s no sign-up.</p>
    </div>
  );
}
