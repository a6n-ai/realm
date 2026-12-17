"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { useCopy } from "@/lib/hooks/use-copy";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Button } from "@foundry/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@foundry/ui/input";
import dynamic from "@/lib/web/dynamic";
import { Switch } from "@foundry/ui/switch";
import { Textarea } from "@foundry/ui/textarea";
import { Label } from "@foundry/ui/label";
import { saveWhatsAppSettings } from "./actions";

// Heavy (~265 flag SVGs): lazy-loaded behind a plain disabled input.
const PhoneInput = dynamic(() => import("@foundry/ui/phone-input").then((m) => m.PhoneInput), {
  ssr: false,
  loading: () => <Input disabled placeholder="Phone number" />,
});

export function WhatsAppForm({ site, showButton, number, greeting, link }: {
  site: string;
  showButton: boolean;
  number: string;
  greeting: string;
  link: string;
}) {
  const router = useRouter();
  // The saved number is digits only; the field wants the leading "+".
  const [values, setValues] = useState({ showButton, number: number ? `+${number}` : "", greeting });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { copied, copy } = useCopy(2000);

  const save = () =>
    start(async () => {
      const res = await saveWhatsAppSettings(values, site);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      toast.success("WhatsApp saved");
      router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-2">
        <Switch id="wa-button" checked={values.showButton} onCheckedChange={(showButton) => setValues((v) => ({ ...v, showButton }))} />
        <Label htmlFor="wa-button">Show the chat button on the public site</Label>
      </div>

      <Field>
        <FieldLabel htmlFor="wa-number">WhatsApp number</FieldLabel>
        <PhoneInput id="wa-number" value={values.number} onChange={(v) => setValues((s) => ({ ...s, number: v ?? "" }))} defaultCountry="CA" />
        <FieldDescription>With the country code. The chat button and the /wa link need it.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="wa-greeting">Greeting</FieldLabel>
        <Textarea
          id="wa-greeting"
          rows={3}
          maxLength={300}
          value={values.greeting}
          onChange={(e) => setValues((v) => ({ ...v, greeting: e.target.value }))}
        />
        <FieldDescription>The message a customer sees ready to send. Blank uses this site's standard greeting.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="wa-link">Share link</FieldLabel>
        <div className="flex gap-2">
          <Input id="wa-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" variant="outline" onClick={() => void copy(link).then((ok) => (ok ? toast.success("Link copied") : toast.error("Could not copy the link")))}>
            {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />} {copied ? "Copied" : "Copy"}
          </Button>
          <Button type="button" variant="outline" render={<a href={link} target="_blank" rel="noopener noreferrer" />}>
            Open
          </Button>
        </div>
        <FieldDescription>Opens a WhatsApp chat with your greeting filled in. Open it to check, then share it. It follows the saved number, so save first.</FieldDescription>
      </Field>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
