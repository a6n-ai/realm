"use client";

import { useRouter } from "@/lib/web/navigation";
import { useState, useTransition } from "react";
import { showError, toast } from "@foundry/ui/toast";
import { Button } from "@foundry/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@foundry/ui/input";
import { saveGoogleReviewsPlaceId } from "./actions";

const PLACE_ID_FINDER = "https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder";

export function PlaceIdForm({ placeId, disabled, site }: { placeId: string; disabled: boolean; site: string }) {
  const router = useRouter();
  const [value, setValue] = useState(placeId);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const res = await saveGoogleReviewsPlaceId(value.trim(), site);
      if ("error" in res) {
        setError(res.error);
        showError(res.error);
        return;
      }
      setError(null);
      toast.success(`Connected: ${res.rating.toFixed(1)} stars from ${res.total} reviews`);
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
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="place-id">Google Place ID</FieldLabel>
        <Input
          id="place-id"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="ChIJ..."
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "place-id-error" : undefined}
          disabled={disabled}
        />
        <FieldDescription>
          Search your business in{" "}
          <a href={PLACE_ID_FINDER} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-4">
            Google&apos;s Place ID Finder
          </a>{" "}
          and paste the ID it shows.
        </FieldDescription>
        {error ? <FieldError id="place-id-error">{error}</FieldError> : null}
      </Field>
      <div>
        <Button type="submit" disabled={disabled || pending || !value.trim()}>
          {pending ? "Checking with Google..." : "Save and test"}
        </Button>
      </div>
    </form>
  );
}
