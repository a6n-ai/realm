"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useCopy } from "@/lib/hooks/use-copy";

/** Never render inside another button: the copy buttons can't nest. */
export function PaymentInstructions({
  payeeHandle,
  instructions,
  referenceHint,
  className = "",
}: {
  payeeHandle?: string | null;
  instructions?: string | null;
  referenceHint?: string | null;
  className?: string;
}) {
  if (!payeeHandle && !instructions && !referenceHint) return null;
  return (
    <div className={`space-y-1.5 text-sm ${className}`}>
      {payeeHandle ? (
        <Row label="Send to" value={payeeHandle} what="email" />
      ) : null}
      {instructions ? <p className="text-muted-foreground whitespace-pre-wrap">{instructions}</p> : null}
      {referenceHint ? (
        <Row label="Include reference" value={referenceHint} what="reference" mono />
      ) : null}
    </div>
  );
}

function Row({ label, value, what, mono = false }: { label: string; value: string; what: string; mono?: boolean }) {
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>
        {label}:{" "}
        <span className={`text-foreground font-semibold break-all ${mono ? "font-mono" : ""}`}>{value}</span>
      </span>
      <CopyValue value={value} what={what} />
    </p>
  );
}

export function CopyValue({ value, what = "email" }: { value: string; what?: string }) {
  const { copied, copy } = useCopy(1500);
  return (
    <button
      type="button"
      onClick={() => copy(value)}
      aria-label={copied ? `${what} copied` : `Copy ${what}`}
      className="text-foreground inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-current/20 px-2.5 text-xs font-semibold transition-colors hover:bg-current/5"
    >
      {copied ? <CheckIcon className="size-3.5" aria-hidden /> : <CopyIcon className="size-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
