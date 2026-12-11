// TEMPORARY, see lib/import/service.ts.
import { FormError } from "@foundry/console/form-error";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { SettingsCard } from "../../../../components/page/settings-card";
import { errorText } from "../../../../lib/error-copy";
import { importWorkbookFn } from "../../../../lib/import/import.fns";

export const Route = createFileRoute("/app/staff/settings/import")({ component: ImportPage });

function ImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setPending(true);
    try {
      const data = new FormData();
      data.set("file", file);
      const res = await importWorkbookFn({ data });
      if (res.ok && "counts" in res) {
        const c = res.counts;
        setDone(`Imported ${c.dishes} dishes, ${c.ingredients} ingredients, ${c.recipeLines} recipe lines and ${c.mealSizes} meal sizes.`);
      } else if (!res.ok) {
        setError(
          "reason" in res ? res.reason
            : res.code === "has_data" ? "The catalogue already has data. The import only fills an empty catalogue."
            : res.code === "not_owner" ? "Only an owner can import."
            : errorText(new Error(res.code)),
        );
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsCard title="Import workbook">
      {done ? (
        <p role="status" className="text-sm">{done}</p>
      ) : (
        <form onSubmit={submit} className="grid max-w-md gap-3">
          <p className="text-sm text-muted-foreground">Loads the Indian Meal Plan Master System workbook into an empty catalogue. It runs once.</p>
          <div className="grid gap-2">
            <Label htmlFor="workbook">Workbook (.xlsx)</Label>
            <Input id="workbook" type="file" accept=".xlsx" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <FormError error={error} />
          <Button type="submit" className="justify-self-start" disabled={!file || pending}>
            {pending ? "Importing…" : "Import"}
          </Button>
        </form>
      )}
    </SettingsCard>
  );
}
