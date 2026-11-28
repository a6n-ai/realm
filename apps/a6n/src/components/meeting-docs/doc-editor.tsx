import { colorFor } from "@foundry/collab/colors";
import type { CollabEditorProps, CollabSave, CollabStatus } from "@foundry/collab/react";
import { Button } from "@foundry/ui/button";
import { Skeleton } from "@foundry/ui/skeleton";
import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { useDark } from "./use-dark";

// BlockNote loads only on a doc page, and never during SSR.
const CollabEditor = lazy(() => import("@foundry/collab/react").then((m) => ({ default: m.CollabEditor })));

// Per device: a laptop behind a proxy that blocks sockets stays offline across docs and reloads.
const LIVE_KEY = "a6n.docs.live";
const readLive = () => {
  try {
    return localStorage.getItem(LIVE_KEY) !== "off";
  } catch {
    return true;
  }
};

const SAVE_TEXT: Record<CollabSave, string> = {
  loading: "Loading…",
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Not saved yet, retrying",
  full: "That change is too large to save. Reload the page to keep editing.",
};

function statusText(live: boolean, status: CollabStatus, save: CollabSave): string {
  if (status === "full") return SAVE_TEXT.full;
  if (live && status === "connected") return "Live";
  if (!live) return `Offline · ${SAVE_TEXT[save]}`;
  return `Can't connect live · ${SAVE_TEXT[save]}`;
}

export type DocEditorProps = Pick<CollabEditorProps, "docId" | "getToken" | "readOnly" | "template" | "onDenied" | "onProvider"> & {
  /** `sub` picks the cursor colour; `name` labels the cursor. */
  user: { sub: string; name: string };
};

const loading = (
  <div role="status" className="grid gap-3 p-4">
    <span className="sr-only">Loading…</span>
    <Skeleton className="h-8 w-2/3" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-4 w-3/5" />
  </div>
);

function Live({ user, ...props }: DocEditorProps) {
  const dark = useDark();
  const [status, setStatus] = useState<CollabStatus>("connecting");
  const [save, setSave] = useState<CollabSave>("loading");
  const [live, setLiveState] = useState(readLive);
  // a new editor opens a new socket at once instead of waiting out the provider's backoff
  const [attempt, setAttempt] = useState(0);
  const busy = save === "saving" || save === "unsaved";

  function setLive(next: boolean) {
    try {
      localStorage.setItem(LIVE_KEY, next ? "on" : "off");
    } catch {}
    setStatus(next ? "connecting" : "disconnected");
    setLiveState(next);
  }

  const stuck = live && status !== "connected" && status !== "full";
  return (
    <div className="grid gap-2">
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <p role="status" className="text-xs text-muted-foreground">
          {statusText(live, status, save)}
          {props.readOnly ? " · Read only" : ""}
        </p>
        <span className="ml-auto flex items-center gap-1">
          {stuck ? (
            // remounting drops edits not yet saved, so it waits for them
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </Button>
          ) : null}
          {status !== "full" ? (
            <Button variant="ghost" size="sm" onClick={() => setLive(!live)}>
              {live ? "Work offline" : "Go live"}
            </Button>
          ) : null}
        </span>
      </div>
      <div className="meeting-doc min-h-96 rounded-lg border py-4">
        <Suspense fallback={loading}>
          <CollabEditor
            key={attempt}
            {...props}
            live={live}
            url={window.location.host}
            user={{ name: user.name, color: colorFor(user.sub) }}
            theme={dark ? "dark" : "light"}
            // "full" is final: a reconnect must not hide it
            onStatus={(next) => setStatus((now) => (now === "full" ? now : next))}
            onSave={setSave}
          />
        </Suspense>
      </div>
    </div>
  );
}

export function DocEditor(props: DocEditorProps) {
  return (
    <ClientOnly fallback={loading}>
      <Live {...props} />
    </ClientOnly>
  );
}
