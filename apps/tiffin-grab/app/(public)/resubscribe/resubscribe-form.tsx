"use client";

import { useState, useTransition } from "react";
import { Button } from "@foundry/ui/button";
import { confirmResubscribe } from "./actions";
import { showError } from "@foundry/ui/toast";

export function ResubscribeForm({ address, token }: { address: string; token: string }) {
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">You&apos;re subscribed again</h1>
        <p className="mt-3 text-muted-foreground">TiffinGrab emails to {address} will start arriving again.</p>
      </>
    );
  }
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Get TiffinGrab emails again?</h1>
      <p className="mt-3 text-muted-foreground">
        {address} unsubscribed earlier. Confirm to start getting menu reminders and news from TiffinGrab again.
      </p>
      <Button
        className="mt-6"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await confirmResubscribe(address, token);
            if (result === "done") setDone(true);
            else showError(result === "invalid" ? "This link is not valid. Ask us for a new one." : "We could not update your preference right now. Please try again in a few minutes.");
          })
        }
      >
        Yes, subscribe me
      </Button>
    </>
  );
}
