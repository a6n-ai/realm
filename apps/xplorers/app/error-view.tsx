import { AlertTriangleIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";

export function ErrorView({ error, reset }: { error: unknown; reset: () => void }) {
  const digest = (error as { digest?: string } | null)?.digest;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <AlertTriangleIcon className="text-muted-foreground size-6" />
      <h1 className="text-lg font-semibold text-balance">Something went wrong</h1>
      <p className="text-muted-foreground text-sm text-pretty">This page failed to load. Try again.</p>
      {digest ? <p className="text-muted-foreground text-xs">Ref: {digest}</p> : null}
      <Button onClick={reset} className="mt-1">
        Try again
      </Button>
    </main>
  );
}
