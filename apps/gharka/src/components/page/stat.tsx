import { ConsoleLink } from "@foundry/console/router";

export function Stat({ label, value, hint, to }: { label: string; value: number | string; hint: string; to?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-2xl tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </>
  );
  const box = "grid content-start gap-1 rounded-xl border bg-card p-4";
  return to ? (
    <ConsoleLink to={to} className={`${box} transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring`}>
      {body}
    </ConsoleLink>
  ) : (
    <div className={box}>{body}</div>
  );
}
