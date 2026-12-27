import { AlertTriangleIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@foundry/ui/button";
import { showError } from "@foundry/ui/toast";

const MESSAGE = "This page failed to load. Try again.";

export function ErrorView({ error, reset }: { error: unknown; reset: () => void }) {
  const digest = (error as { digest?: string } | null)?.digest;
  useEffect(() => showError(MESSAGE), []);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <AlertTriangleIcon className="text-muted-foreground size-6" />
      <h1 className="text-lg font-semibold text-balance">Something went wrong</h1>
      <p className="text-muted-foreground text-sm text-pretty">{MESSAGE}</p>
      {digest ? <p className="text-muted-foreground text-xs">Ref: {digest}</p> : null}
      <Button onClick={reset} className="mt-1">
        Try again
      </Button>
    </main>
  );
}
