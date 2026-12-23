import { Card } from "@foundry/ui/card";
import { ResubscribeForm } from "@/app/(public)/resubscribe/resubscribe-form";

// A button, not apply-on-load: mail scanners open every link, and a GET would undo an opt-out.
export function ResubscribeView({ address, token }: { address?: string; token?: string }) {
  return (
    <main className="mx-auto flex min-h-[80vh] max-w-xl items-center px-4 py-16">
      <Card className="border-foreground w-full rounded-3xl border-[1.5px] p-8 text-center shadow-[8px_8px_0_var(--primary)]">
        {address && token ? (
          <ResubscribeForm address={address} token={token} />
        ) : (
          <h1 className="text-2xl font-bold tracking-tight">This link is not valid</h1>
        )}
      </Card>
    </main>
  );
}
