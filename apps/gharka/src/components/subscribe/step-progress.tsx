import { cn } from "@foundry/ui/cn";

export function StepProgress({ step, names }: { step: number; names: readonly string[] }) {
  const total = names.length;
  if (total === 0) return null;
  const current = Math.min(Math.max(1, step), total);
  const currentName = names[current - 1];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="type-label font-medium text-muted-foreground">{`Step ${current} of ${total}`}</span>
        <span className="type-label font-semibold text-foreground">{currentName}</span>
      </div>
      <ol aria-label="Steps" className="flex gap-1.5">
        {names.map((name, i) => {
          const n = i + 1;
          const isCurrent = n === current;
          const isDone = n < current;
          return (
            <li
              key={`${n}-${name}`}
              aria-current={isCurrent ? "step" : undefined}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-opacity duration-200 motion-reduce:transition-none",
                isCurrent ? "bg-brand" : isDone ? "bg-brand opacity-65" : "bg-ink/15",
              )}
            >
              <span className="sr-only">
                {name}
                {isDone ? " (completed)" : isCurrent ? " (current)" : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
