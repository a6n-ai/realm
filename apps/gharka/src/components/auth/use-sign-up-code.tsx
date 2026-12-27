import { showError } from "@foundry/ui/toast";
import { useCallback, useState } from "react";
import type { SignUpInput } from "../../lib/auth/schemas";
import { signUpFn } from "../../lib/auth/sign-up.fns";
import { TurnstileWidget } from "./turnstile-widget";

/** Mails a code to any address, a new one included, behind the security check. `gate` is the check; draw it in the form. */
export function useSignUpCode(siteKey: string) {
  const [token, setToken] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const checkFailed = useCallback(() => {
    setFailed(true);
    showError("The security check did not load. Check your internet connection and reload the page.");
  }, []);

  const send = async (input: Omit<SignUpInput, "turnstileToken">) => {
    const res = await signUpFn({ data: { ...input, turnstileToken: token } });
    // A Turnstile token is good once.
    setToken("");
    setAttempt((n) => n + 1);
    return res;
  };

  return { gate: siteKey ? <TurnstileWidget key={attempt} siteKey={siteKey} onToken={setToken} onError={checkFailed} /> : null, checked: Boolean(token), failed, send };
}
