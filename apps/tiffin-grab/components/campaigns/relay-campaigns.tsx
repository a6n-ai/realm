"use client";

import { createRelayClient, type RelayClient } from "@relay/sdk";
import { CampaignForm, CampaignView, Campaigns, RelayProvider } from "@relay/ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@foundry/ui/button";
import { AdminNotice } from "@/components/ds/admin-notice";
import type { EmbedErrorCode } from "@/lib/relay/embed-session";
import type { Brand, MintResult } from "@/src/lib/relay-embed.fns";
import { audienceSlot } from "./audience-fields";

export type RelayScreen = { kind: "list" } | { kind: "view"; id: string } | { kind: "form"; id?: string };

type Props = {
  brand: Brand;
  screen: RelayScreen;
  /** Asks the server for a short-lived Relay token; the key never leaves the server. */
  mint: (brand: Brand) => Promise<MintResult>;
  /** Router navigation stays TiffinGrab's: the screens only say where to go. */
  onNavigate: (to: RelayScreen) => void;
  /** A token the route already minted on the server, so the first paint needs no extra round trip. */
  initial?: MintResult;
  fetch?: typeof fetch;
};

type State = { status: "loading" } | { status: "ready"; client: RelayClient } | { status: "error"; code: EmbedErrorCode };

const NOTICES: Record<EmbedErrorCode, { title: string; body: string }> = {
  origin_not_allowed: { title: "This site is not allowed to use Relay yet.", body: "Ask a Relay admin to register this site, then reload the page." },
  not_configured: { title: "Relay is not set up for this brand.", body: "An admin needs to connect this brand to Relay before it can send campaigns." },
  refused: { title: "Relay could not start. Try again in a moment.", body: "If it keeps happening, tell an admin." },
};

/** One client per brand per mount: the provider's value must stay put or every screen would refetch. */
function useRelayClient(brand: Brand, mint: Props["mint"], fetchImpl: Props["fetch"], initial: MintResult | undefined): [State, () => void] {
  const mintRef = useRef(mint);
  mintRef.current = mint;
  const build = (first: string) => {
    // The first call uses the token already minted; a later one (a token that ended) mints a new one.
    let pending: string | null = first;
    return createRelayClient({
      fetch: fetchImpl,
      getToken: async () => {
        if (pending) {
          const t = pending;
          pending = null;
          return t;
        }
        const next = await mintRef.current(brand);
        if (!next.ok) throw new Error("Relay session refused");
        return next.token;
      },
    });
  };
  const [state, setState] = useState<State>(() => (initial ? (initial.ok ? { status: "ready", client: build(initial.token) } : { status: "error", code: initial.code }) : { status: "loading" }));
  const [attempt, setAttempt] = useState(0);
  // The route already minted a token on the server, so the first run has nothing to fetch.
  const seeded = useRef(initial !== undefined);

  useEffect(() => {
    if (seeded.current && attempt === 0) {
      seeded.current = false;
      return;
    }
    let live = true;
    setState({ status: "loading" });
    const fail = (code: EmbedErrorCode) => live && setState({ status: "error", code });
    mintRef.current(brand).then((first) => {
      if (!live) return;
      if (!first.ok) return fail(first.code);
      setState({ status: "ready", client: build(first.token) });
    }, () => fail("refused"));
    return () => {
      live = false;
    };
  }, [brand, fetchImpl, attempt]);

  return [state, () => setAttempt((n) => n + 1)];
}

export function RelayCampaigns({ brand, screen, mint, onNavigate, initial, fetch: fetchImpl }: Props) {
  const [state, retry] = useRelayClient(brand, mint, fetchImpl, initial);
  if (state.status === "loading")
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading
      </p>
    );
  if (state.status === "error") {
    const { title, body } = NOTICES[state.code];
    return (
      <AdminNotice
        tone="warning"
        title={title}
        action={
          state.code === "refused" ? (
            <Button type="button" variant="outline" onClick={retry}>
              Try again
            </Button>
          ) : undefined
        }
      >
        {body}
      </AdminNotice>
    );
  }
  return (
    <RelayProvider client={state.client}>
      {screen.kind === "list" ? (
        <Campaigns onOpen={(id) => onNavigate({ kind: "view", id })} onCreate={() => onNavigate({ kind: "form" })} />
      ) : screen.kind === "view" ? (
        <CampaignView id={screen.id} onBack={() => onNavigate({ kind: "list" })} onEdit={(id) => onNavigate({ kind: "form", id })} />
      ) : (
        <CampaignForm id={screen.id} lists={[]} audience={audienceSlot} onDone={(id) => onNavigate({ kind: "view", id })} />
      )}
    </RelayProvider>
  );
}
