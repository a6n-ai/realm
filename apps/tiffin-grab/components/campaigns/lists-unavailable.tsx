"use client";

import { useRouter } from "@tanstack/react-router";
import { useTransition } from "react";
import { Button } from "@foundry/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

export function ListsUnavailable() {
  const router = useRouter();
  const [retrying, start] = useTransition();
  return (
    <Alert variant="destructive">
      <AlertTitle>Contact lists could not be loaded</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        Relay keeps the lists and did not answer. Nothing is lost.
        <Button variant="outline" disabled={retrying} onClick={() => start(() => router.invalidate())}>
          {retrying ? "Retrying…" : "Retry"}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
