import { Stops } from "./stops";

/** The length of the plan: every length on sale, side by side. */
export function DurationPicker({ value, items, onChange }: { value: number; items: { days: number; note?: string }[]; onChange: (days: number) => void }) {
  return <Stops label="Duration" value={String(value)} onChange={(id) => onChange(Number(id))} items={items.map((i) => ({ id: String(i.days), big: String(i.days), small: i.note }))} />;
}
