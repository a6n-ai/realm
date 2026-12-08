import { IconTile } from "@/components/kit/icon-tile";
import { makeCategoryLook } from "@/components/kit/category-look";

export function splitPart(part: string): { count: string | null; name: string } {
  const m = /^(\d+)\s*[×x]\s*(.+)$/.exec(part.trim());
  return m ? { count: `${m[1]}×`, name: m[2]! } : { count: null, name: part.trim() };
}

/** Pass one `look` per list so spare colours stay distinct. */
export function MealParts({ parts, look }: { parts: string[]; look: ReturnType<typeof makeCategoryLook> }) {
  if (parts.length === 0) return null;
  return (
    <ul className="lp-parts" aria-label="In this tiffin">
      {parts.map((c) => {
        const part = splitPart(c);
        const l = look(part.name);
        return (
          <li key={c}>
            <IconTile tint={l.tint} className="lp-parts__icon"><l.icon /></IconTile>
            {part.count ? <><b>{part.count}</b>{" "}</> : null}
            {part.name}
          </li>
        );
      })}
    </ul>
  );
}
