import { passwordSchema } from "@foundry/commons";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { toast } from "@foundry/ui/toast";
import { useRouter } from "@tanstack/react-router";
import { KeyRound, Mail, MonitorSmartphone } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { authClient } from "../../../lib/auth/client";
import { setPasswordFn } from "../../../lib/auth/shell.fns";
import { errorText } from "../../../lib/error-copy";
import { ChangePasswordForm } from "../../auth/change-password-form";
import { CARD } from "../../home/parts";
import { Field } from "../field";
import { IconTile } from "../icon-tile";

function Block({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <div className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
      <div className="flex items-start gap-3">
        {icon}
        <div>
          <h3 className="type-body font-semibold">{title}</h3>
          <p className="type-caption text-muted-foreground">{text}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

/** For someone who only ever signed in by emailed code: there is no current password to ask for. */
function SetPassword() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
    if (password !== confirm) return setError("Passwords do not match.");
    setError(null);
    setPending(true);
    try {
      const res = await setPasswordFn({ data: { password } });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success("Password saved.");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-3">
      <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Field label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full rounded-full" disabled={pending}>
        {pending ? "Saving" : "Set password"}
      </Button>
    </form>
  );
}

export function Security({ email, passwordSet }: { email: string; passwordSet: boolean }) {
  const [pending, setPending] = useState(false);

  async function signOutOthers() {
    setPending(true);
    const res = await authClient.revokeOtherSessions().catch(() => ({ error: true }));
    setPending(false);
    if (res.error) toast.error("Could not sign out your other devices. Try again.");
    else toast.success("Your other devices are signed out.");
  }

  return (
    <>
      <Block icon={<IconTile Icon={Mail} tint="blue" />} title="Email address" text="You sign in with this.">
        <Field label="Email" type="email" value={email} readOnly />
      </Block>
      <Block icon={<IconTile Icon={KeyRound} tint="green" />} title="Password" text={passwordSet ? "Changing it signs out your other devices." : "You sign in with an emailed code. Add a password if you like."}>
        {passwordSet ? <ChangePasswordForm email={email} /> : <SetPassword />}
      </Block>
      <Block icon={<IconTile Icon={MonitorSmartphone} tint="plum" />} title="Other devices" text="Stay signed in here and sign out everywhere else.">
        <Button type="button" variant="outline" className="min-h-11 self-start rounded-full px-6" disabled={pending} onClick={signOutOthers}>
          {pending ? "Signing out" : "Sign out other devices"}
        </Button>
      </Block>
    </>
  );
}
