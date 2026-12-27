"use client";

import { useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, UnplugIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Switch } from "@foundry/ui/switch";
import { toast } from "@foundry/ui/toast";
import { SectionCard } from "@/components/ds";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import type { ActionResult } from "@/lib/actions/action-result";
import { useCopy } from "@/lib/hooks/use-copy";
import dynamic from "@/lib/web/dynamic";
import { useRouter } from "@/lib/web/navigation";
import type { ServiceField, serviceStatus } from "@/lib/whatsapp-service/config.d1";
import { checkWhatsAppService, saveWhatsAppService, setWhatsAppServiceOn } from "./service-actions";

// Heavy (~265 flag SVGs): lazy-loaded behind a plain disabled input.
const PhoneInput = dynamic(() => import("@foundry/ui/phone-input").then((m) => m.PhoneInput), {
  ssr: false,
  loading: () => <Input disabled placeholder="Phone number" />,
});

export type ServiceView = Awaited<ReturnType<typeof serviceStatus>> & {
  /** Null while self-service is off. */
  manageLink: string | null;
  webhookUrl: string;
};

type Action = "save" | "switch" | "check";
type Problem = { at: Action | ServiceField; message: string };

const SECRETS = [
  { key: "accessToken", label: "Access token", help: "Lets us send replies. In Meta Business Settings, open System users and generate a token for your app. Pick one that never expires." },
  { key: "appSecret", label: "App secret", help: "Proves that a message really came from Meta. In Meta for Developers, open your app, then App settings → Basic." },
  { key: "verifyToken", label: "Verify token", help: "You make this one up: a long word with no spaces. Save it here, then paste the same one into Meta next to the webhook address." },
] as const;
const NO_SECRETS = { accessToken: "", appSecret: "", verifyToken: "" };
const FIELDS: readonly string[] = ["e164", "phoneNumberId", "formId", ...SECRETS.map((s) => s.key)];
const digits = (v: string) => v.replace(/\D/g, "");

export function ServiceSection({ service, installed, chatNumber }: { service: ServiceView; installed: boolean; chatNumber: string }) {
  const router = useRouter();
  const [values, setValues] = useState(() => {
    const number = service.e164 || chatNumber;
    return { e164: number ? `+${number}` : "", phoneNumberId: service.phoneNumberId, formId: service.formId, ...NO_SECRETS };
  });
  const [busy, setBusy] = useState<Action | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [passed, setPassed] = useState(false);
  const [savedWhileOn, setSavedWhileOn] = useState(false);

  const filled = Boolean(digits(values.e164) && values.phoneNumberId.trim() && values.formId.trim()) && SECRETS.every((s) => values[s.key].trim() || service.saved[s.key]);
  const dirty =
    digits(values.e164) !== service.e164 ||
    values.phoneNumberId.trim() !== service.phoneNumberId ||
    values.formId.trim() !== service.formId ||
    SECRETS.some((s) => values[s.key].trim());
  const saveFirst = !filled ? "Fill in and save every field first." : dirty ? "Save your changes first." : null;
  const turnedOffBySave = savedWhileOn && !service.on && !service.disconnected;

  const set = (key: ServiceField) => (value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setPassed(false);
    setProblem((p) => (p?.at === key || p?.at === "check" ? null : p));
  };
  const errorAt = (at: Problem["at"]) => (problem?.at === at ? problem.message : undefined);

  // Buttons stay enabled while busy, so the keyboard focus is not lost; a second press does nothing.
  async function run(action: Action, call: () => Promise<ActionResult<{ reason?: string }> | ActionResult>, done: () => void) {
    if (busy) return;
    setBusy(action);
    setProblem(null);
    setPassed(false);
    let error: string | undefined;
    let at: Problem["at"] = action;
    try {
      const res = await call();
      if ("error" in res) {
        error = res.error;
        if (res.errorCode && FIELDS.includes(res.errorCode)) at = res.errorCode as ServiceField;
      } else if ("reason" in res) error = res.reason;
    } catch {
      error = "That did not go through. Check your internet connection and try again.";
    }
    if (error) {
      setProblem({ at, message: error });
      // A successful action reloads the page's data by itself. After a refusal the switch may have changed too.
      router.refresh();
    } else done();
    setBusy(null);
  }

  const save = () =>
    run("save", () => saveWhatsAppService(values), () => {
      setValues((v) => ({ ...v, ...NO_SECRETS }));
      setSavedWhileOn(service.on);
      toast.success("Self-service settings saved");
    });
  const turn = (on: boolean) =>
    run("switch", () => setWhatsAppServiceOn(on), () => {
      setSavedWhileOn(false);
      toast.success(on ? "Self-service is on" : "Self-service is off");
    });
  const check = () => run("check", checkWhatsAppService, () => setPassed(true));

  return (
    <SectionCard
      title="Customer self-service"
      subtitle="Customers send “manage” on WhatsApp to see their tiffins, pause days or move a delivery. Your team still gets every other message."
      action={<StatusBadge service={service} />}
    >
      <div className="flex flex-col gap-6">
        {service.disconnected ? <DisconnectedAlert code={service.disconnected} /> : null}

        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2">
            <Switch
              id="wa-service-on"
              aria-describedby="wa-service-on-help"
              checked={service.on}
              disabled={!service.on && (!installed || saveFirst !== null)}
              onCheckedChange={(on) => void turn(on)}
            />
            <div className="grid min-w-0 gap-1">
              <Label htmlFor="wa-service-on">Let customers manage tiffins in WhatsApp</Label>
              <p id="wa-service-on-help" className="text-muted-foreground text-sm">
                {busy === "switch"
                  ? "Checking with Meta…"
                  : service.on
                    ? "On. Turn it off any time; customers are then sent to the website."
                    : !installed
                      ? "Off. Install WhatsApp to turn it on."
                      : (saveFirst ?? "Off. We check the connection with Meta before turning it on.")}
              </p>
            </div>
          </div>
          {turnedOffBySave ? null : <FieldError>{errorAt("switch")}</FieldError>}
        </div>

        <form
          className="flex flex-col gap-6"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-6 lg:grid-cols-2">
            <ServiceInput label="Public number" help="The WhatsApp number customers write to, with its country code." error={errorAt("e164")} id="wa-service-e164">
              {(aria) => <PhoneInput {...aria} autoComplete="off" value={values.e164} onChange={(v) => set("e164")(v ?? "")} defaultCountry="CA" />}
            </ServiceInput>
            <ServiceInput
              id="wa-service-phone-id"
              label="Phone number ID"
              help="Meta's own ID for your number, not the phone number itself. In Meta for Developers, open your app, then WhatsApp → API Setup."
              error={errorAt("phoneNumberId")}
            >
              {(aria) => <Input {...aria} autoComplete="off" inputMode="numeric" value={values.phoneNumberId} onChange={(e) => set("phoneNumberId")(e.target.value)} />}
            </ServiceInput>
            <ServiceInput
              id="wa-service-form-id"
              label="Form ID"
              help="The form where customers tick days. In WhatsApp Manager, open Account tools → Flows and copy the ID of the published form."
              error={errorAt("formId")}
            >
              {(aria) => <Input {...aria} autoComplete="off" inputMode="numeric" value={values.formId} onChange={(e) => set("formId")(e.target.value)} />}
            </ServiceInput>
            {SECRETS.map((s) => (
              <ServiceInput key={s.key} id={`wa-service-${s.key}`} label={s.label} help={s.help} error={errorAt(s.key)} saved={service.saved[s.key]}>
                {(aria) => (
                  <SecretInput {...aria} value={values[s.key]} onChange={(e) => set(s.key)(e.target.value)} placeholder={service.saved[s.key] ? "Paste a new one to replace it" : undefined} />
                )}
              </ServiceInput>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-sm">The access token, app secret and verify token are stored encrypted and never shown again.</p>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">{busy === "save" ? "Saving…" : "Save"}</Button>
              <Button type="button" variant="outline" disabled={saveFirst !== null} aria-describedby="wa-service-check-help" onClick={() => void check()}>
                {busy === "check" ? "Checking…" : "Check connection"}
              </Button>
              <p id="wa-service-check-help" className="text-muted-foreground text-sm">
                {saveFirst ? `To check the connection: ${saveFirst.toLowerCase()}` : "Checks what is saved. Nothing is sent to customers."}
              </p>
            </div>
            <FieldError>{errorAt("save")}</FieldError>
            {errorAt("check") ? (
              <Alert variant="destructive">
                <AlertTitle>The connection does not work yet</AlertTitle>
                <AlertDescription>{errorAt("check")}</AlertDescription>
              </Alert>
            ) : null}
            {passed ? (
              <Alert variant="success" role="status">
                <AlertDescription>{service.on ? "The connection works." : "The connection works. You can turn self-service on."}</AlertDescription>
              </Alert>
            ) : null}
            {turnedOffBySave ? (
              <Alert variant="warning">
                <AlertTitle>Self-service is now off</AlertTitle>
                <AlertDescription>
                  You changed the number, an ID or the access token, so it has to be checked again.
                  <FieldError>{errorAt("switch")}</FieldError>
                </AlertDescription>
                <AlertAction>
                  <Button type="button" size="sm" variant="outline" disabled={!installed || saveFirst !== null} onClick={() => void turn(true)}>
                    {busy === "switch" ? "Checking…" : "Turn on again"}
                  </Button>
                </AlertAction>
              </Alert>
            ) : null}
          </div>
        </form>

        <CopyField
          id="wa-service-webhook"
          label="Webhook address"
          value={service.webhookUrl}
          help="Where Meta sends new messages. Save first, then in Meta for Developers open WhatsApp → Configuration and paste this as the callback URL, with your verify token. Subscribe to messages, smb_message_echoes and account_update."
        />
        {service.on && service.manageLink ? (
          <CopyField
            id="wa-service-manage"
            label="Manage link"
            value={service.manageLink}
            help="Paste it into a chat with a customer. It opens WhatsApp with “Manage my tiffins” ready to send."
          />
        ) : null}
      </div>
    </SectionCard>
  );
}

function StatusBadge({ service }: { service: ServiceView }) {
  if (service.on) return <Badge variant="success-light">On</Badge>;
  if (service.disconnected) return <Badge variant="destructive-light">Disconnected</Badge>;
  return <Badge variant="outline">Off</Badge>;
}

function DisconnectedAlert({ code }: { code: string }) {
  return (
    <Alert variant="warning">
      <UnplugIcon aria-hidden />
      <AlertTitle>Meta disconnected this number</AlertTitle>
      <AlertDescription>
        <p>
          Self-service was turned off, so customers cannot manage tiffins in WhatsApp. This happens when the number is unlinked in the WhatsApp Business app or in Meta. Connect the number again, then
          turn self-service on here.
        </p>
        <p className="text-xs">For support, Meta&apos;s code is {code}</p>
      </AlertDescription>
    </Alert>
  );
}

type InputAria = { id: string; "aria-describedby": string; "aria-invalid"?: true };

function ServiceInput({ id, label, help, error, saved, children }: { id: string; label: string; help: string; error?: string; saved?: boolean; children: (aria: InputAria) => ReactNode }) {
  return (
    <Field data-invalid={error ? true : undefined}>
      <div className="flex items-center gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {saved ? <Badge variant="success-light">Saved</Badge> : null}
      </div>
      {children({ id, "aria-describedby": error ? `${id}-error ${id}-help` : `${id}-help`, ...(error ? { "aria-invalid": true } : {}) })}
      <FieldError id={`${id}-error`}>{error}</FieldError>
      <FieldDescription id={`${id}-help`}>{help}</FieldDescription>
    </Field>
  );
}

/** Dotted like a password, but a text field: browsers offer to fill in or save the login for a password field, whatever `autoComplete` says. */
function SecretInput(props: Omit<React.ComponentProps<typeof Input>, "type">) {
  return (
    <Input
      type="text"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      data-1p-ignore
      data-bwignore
      data-lpignore="true"
      className="[-webkit-text-security:disc] placeholder-shown:[-webkit-text-security:none]"
      {...props}
    />
  );
}

function CopyField({ id, label, value, help }: { id: string; label: string; value: string; help: string }) {
  const { copied, copy } = useCopy(2000);
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} aria-describedby={`${id}-help`} onFocus={(e) => e.currentTarget.select()} />
        <Button
          type="button"
          variant="outline"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => void copy(value).then((ok) => (ok ? toast.success(`${label} copied`) : toast.error("Could not copy. Select the text and copy it yourself.")))}
        >
          {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <FieldDescription id={`${id}-help`}>{help}</FieldDescription>
    </Field>
  );
}
