import { Button } from "@foundry/ui/admin/button";
import { useRef, useState } from "react";
import { MAX_IMAGE_BYTES, type Prefix } from "../../lib/files/store";
import { showError } from "@foundry/ui/toast";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

/** Uploads one picture and hands back its public path; an empty string means none. */
export function ImageField({ id, area, value, onChange }: { id: string; area: Prefix; value: string; onChange: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) return showError("Image must be 5 MB or smaller");
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("prefix", area);
      const res = await fetch("/api/files/upload", { method: "POST", body });
      const out = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !out?.url) return showError(out?.error ?? "Upload failed. Try again.");
      onChange(out.url);
    } catch {
      showError("Upload failed. Try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="grid gap-2">
      {value ? <img src={value} alt="" className="size-20 rounded-md border object-cover" /> : null}
      <div className="flex items-center gap-2">
        <input ref={input} id={id} type="file" accept={ACCEPT} className="sr-only" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : value ? "Replace image" : "Choose image"}
        </Button>
        {value && !busy ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
