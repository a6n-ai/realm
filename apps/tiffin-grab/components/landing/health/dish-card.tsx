import type { CSSProperties } from "react";
import type { HealthDish } from "@/lib/landing/health-dishes";

export type Macros = NonNullable<HealthDish["macros"]>;

/** Where a dish's calories come from: protein and carbs at 4 kcal a gram, fat at 9. */
export function MacroBar({ m }: { m: Macros }) {
  const parts = [["protein", m.protein * 4], ["carbs", m.carbs * 4], ["fat", m.fat * 9]] as const;
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1;
  return (
    <span className="hg-bar" role="img" aria-label={parts.map(([k, v]) => `${Math.round((v / total) * 100)}% of calories from ${k}`).join(", ")}>
      {parts.map(([k, v]) => <span key={k} data-macro={k} style={{ flexGrow: v }} />)}
    </span>
  );
}

/** A dish on its plate: the photo cut round on a colour block, then its name and numbers. Without a photo the calories fill the plate.
 *  `tone` picks the block's colour; `detail` adds what is in it and its allergens (the menu page). */
export function DishCard({ dish, tone, style, detail = false }: { dish: HealthDish; tone: number; style?: CSSProperties; detail?: boolean }) {
  const m = dish.macros;
  return (
    <li className="hg-dish" data-tone={tone % 5} style={style}>
      <div className="hg-dish__block">
        {/* Decorative: the dish is named right under it. */}
        {dish.photo ? <img src={dish.photo} alt="" width={560} height={747} loading="lazy" decoding="async" /> : <span className="hg-dish__blank">{m ? m.kcal : dish.name.charAt(0)}</span>}
      </div>
      <div className="hg-dish__info">
        <h3>{dish.name}</h3>
        {detail && dish.blurb ? <p className="hg-dish__blurb">{dish.blurb}</p> : null}
        {m ? (
          <>
            <MacroBar m={m} />
            <p className="hg-dish__nums"><strong>{m.kcal} kcal</strong><span>{m.protein}g protein</span><span>{m.carbs}g carbs</span><span>{m.fat}g fat</span></p>
          </>
        ) : null}
        {detail && dish.allergens.length > 0 ? <p className="hg-dish__nums"><strong>Contains</strong>{dish.allergens.join(", ")}</p> : null}
      </div>
    </li>
  );
}
