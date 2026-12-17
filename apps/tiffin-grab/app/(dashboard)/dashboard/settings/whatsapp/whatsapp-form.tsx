"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { toast } from "@foundry/ui/toast";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Button } from "@foundry/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@foundry/ui/input";
import { Switch } from "@foundry/ui/switch";
import { Textarea } from "@foundry/ui/textarea";
import { Label } from "@foundry/ui/label";
import { saveWhatsAppSettings } from "./actions";

export function WhatsAppForm({ site, showButton, number, greeting, defaults }: {
  site: string;
  showButton: boolean;
  number: string;
  greeting: string;
  defaults: { e164: string; greeting: string };
}) {
  const router = useRouter();
  const [values, setValues] = useState({ showButton, number, greeting });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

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
        <Input
          id="wa-number"
          inputMode="tel"
          value={values.number}
          onChange={(e) => setValues((v) => ({ ...v, number: e.target.value }))}
          placeholder={`+${defaults.e164}`}
        />
        <FieldDescription>With the country code. Blank uses the support number, +{defaults.e164}.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="wa-greeting">Greeting</FieldLabel>
        <Textarea
          id="wa-greeting"
          rows={3}
          maxLength={300}
          value={values.greeting}
          onChange={(e) => setValues((v) => ({ ...v, greeting: e.target.value }))}
          placeholder={defaults.greeting}
        />
        <FieldDescription>The message a customer sees ready to send. Blank uses: {defaults.greeting}</FieldDescription>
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
