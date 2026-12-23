"use client";

import { FilterPill } from "@/components/ds";

const noop = () => {};

export function PillsRowSkeleton({ labels }: { labels: readonly string[] }) {
  return (
    <div inert className="contents">
      {labels.map((label, i) => (
        <FilterPill key={label} label={label} active={i === 0} onClick={noop} />
      ))}
    </div>
  );
}
