import { ThinkingOrb } from "@/components/thinking-orb";

// Stays until the page has streamed in; OrbNavOverlay covers the moment before this boundary appears.

export function OrbLoading() {
  return (
    <div className="tg-orbload" role="status" aria-label="Loading">
      <ThinkingOrb size={72} small />
    </div>
  );
}

/** Hidden until NavPending's html[data-nav="orb"] shows it after 250 ms, so a quick navigation never flashes it. */
export function OrbNavOverlay() {
  return (
    <div className="tg-orbload tg-orbload--overlay" aria-hidden>
      <ThinkingOrb size={72} small />
    </div>
  );
}
