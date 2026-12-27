import { useState } from "react";
import type { EstimateChoices } from "../../lib/estimate/schemas";
import { CodeForm } from "../auth/code-form";
import { useSignUpCode } from "../auth/use-sign-up-code";
import { Field } from "./field";

const ERRORS = {
  captcha: "The security check failed. Try again.",
  rate_limited: "Too many attempts. Wait an hour and try again.",
  invalid: "Enter your name (up to 80 characters) and a valid email address.",
};

/** The checkout's account step: name and email, then the emailed code. Stays on the page, so the choices in the URL survive. */
export function SignIn({ siteKey, draft, onDone }: { siteKey: string; draft?: EstimateChoices; onDone: () => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const code = useSignUpCode(siteKey);

  if (!siteKey) {
    return (
      <p role="status" className="type-body text-muted-foreground">
        Sign-up is not available right now.
      </p>
    );
  }

  return (
    <CodeForm
      Field={Field}
      email={email}
      onEmail={setEmail}
      send={async (to) => {
        const res = await code.send({ name, email: to, draft });
        return res.ok ? null : ERRORS[res.code];
      }}
      onDone={onDone}
      ready={code.checked}
      before={
        <>
          <p className="type-body-s text-muted-foreground">We will email you a code. You do not need a password.</p>
          <Field label="Name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required />
        </>
      }
      gate={code.gate}
    />
  );
}
