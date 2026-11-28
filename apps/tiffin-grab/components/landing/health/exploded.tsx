import { Fragment, type CSSProperties } from "react";
import { MacroBar, type Macros } from "@/components/landing/health/dish-card";
import type { HealthDish } from "@/lib/landing/health-dishes";

// "What is in the box": one meal as seven photo cut-outs, packed into the tub when the section arrives and lifted apart
// layer by layer while it is pinned. The cut-outs are of one dish, named here; the page skips the section when that dish
// is not on the menu.
export const EXPLODED_DISH = "Chicken Shawarma Bowl";

// The cut-outs come from one 1594 x 2656 image of the meal already apart (public/landing/health/exploded), one connected
// piece per layer. x, y, w, h are where each sits in that image, which is also where it rests when the meal is open.
// `packed` is its top edge when it is back in the tub: the food lies inside the opening (drawn flatter, see health.css) and
// the lid sits on the rim. `at` is when the layer starts to lift (0 to 1 along the scroll), top layer first.
const SHEET = { w: 1594, h: 2656 };
// The tub's cut-out carries a faint shadow, so its box is wider than the tub: `body` is the tub itself, for the arrows.
const TUB = { x: 198, y: 2086, w: 1217, h: 570, body: { x: 295, w: 1047 } };
const LAYERS = [
  { key: "tub", name: "Kraft tub", note: "Stacks in the fridge. The macros are printed on its label.", x: TUB.x, y: TUB.y, w: TUB.w, h: TUB.h, packed: TUB.y, at: 0.72 },
  { key: "rice", name: "Turmeric rice", note: "The base.", x: 316, y: 1701, w: 961, h: 351, packed: 2168, at: 0.6 },
  { key: "cauliflower", name: "Roasted cauliflower", note: "On the side.", x: 333, y: 1371, w: 924, h: 322, packed: 2152, at: 0.48 },
  { key: "chicken", name: "Shawarma-spiced chicken", note: "Charred, sliced thin, held in its own juices.", x: 317, y: 1014, w: 965, h: 357, packed: 2140, at: 0.36 },
  { key: "sauce", name: "Garlic yogurt sauce", note: "Over the top.", x: 365, y: 756, w: 862, h: 232, packed: 2178, at: 0.24 },
  { key: "herbs", name: "Herbs", note: "To finish.", x: 336, y: 445, w: 917, h: 287, packed: 2158, at: 0.12 },
  { key: "lid", name: "Airtight lid", note: "Keeps air out and freshness in.", x: 251, y: 107, w: 1102, h: 294, packed: 2078, at: 0 },
] as const;

const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(3)}%`;

/** What is printed on the tub: the dish and its real numbers. */
function Label({ dish }: { dish: HealthDish & { macros: Macros } }) {
  const m = dish.macros;
  return (
    <>
      <strong>{dish.name}</strong>
      <span className="hg-layer__kcal">{m.kcal}<small>kcal</small></span>
      <MacroBar m={m} />
      <span className="hg-layer__split">{m.protein}g protein, {m.carbs}g carbs, {m.fat}g fat</span>
    </>
  );
}

export function Exploded({ dish }: { dish: HealthDish & { macros: Macros } }) {
  return (
    <section className="hg-boom" aria-labelledby="hg-boom-title">
      <div className="hg-boom__pin">
        <div className="lp-wrap hg-boom__in">
          <header className="hg-boom__head">
            <h2 id="hg-boom-title" className="lp-h2">What is <span className="c-accent">in the box.</span></h2>
            <p className="lp-lede">{dish.name}, taken apart.</p>
          </header>
          <div className="hg-boom__stage" aria-hidden>
            <div className="hg-boom__sheet">
              {LAYERS.map((l, i) => (
                <Fragment key={l.key}>
                  {/* The tub's front wall again, over the food and under the lid: packed, the food sits inside the tub, not on it. */}
                  {l.key === "lid" ? <div className="hg-layer hg-layer--front" style={{ left: pct(TUB.x, SHEET.w), top: pct(TUB.y, SHEET.h), width: pct(TUB.w, SHEET.w) }}><img src="/landing/health/exploded/tub.webp" alt="" width={TUB.w} height={TUB.h} loading="lazy" decoding="async" /><div className="hg-layer__label"><Label dish={dish} /></div></div> : null}
                  <div
                    className="hg-layer"
                    data-layer={l.key}
                    // --drop: how far down (in hundredths of the sheet's height) the layer sits when packed. --at: when it starts to lift.
                    // --lean: which way it tips while it travels.
                    style={{ left: pct(l.x, SHEET.w), top: pct(l.y, SHEET.h), width: pct(l.w, SHEET.w), "--drop": (((l.packed - l.y) / SHEET.h) * 100).toFixed(3), "--at": l.at, "--lean": `${i % 2 ? 5 : -5}deg`, "--i": i } as CSSProperties}
                  >
                    <img src={`/landing/health/exploded/${l.key}.webp`} alt="" width={l.w} height={l.h} loading="lazy" decoding="async" />
                  </div>
                </Fragment>
              ))}
              {/* The diagram's labels: one per layer, alternating sides, each with a dashed line and arrow to its layer.
                  --reach is how far the layer's near edge is from the sheet's edge, in hundredths of the sheet's width. */}
              {LAYERS.map((l, i) => {
                const side = i % 2 === 0 ? "left" : "right";
                const box = l.key === "tub" ? TUB.body : l;
                const reach = side === "left" ? box.x : SHEET.w - (box.x + box.w);
                return (
                  <div key={l.key} className="hg-call" data-side={side} style={{ top: pct(l.y + l.h / 2, SHEET.h), "--reach": ((reach / SHEET.w) * 100).toFixed(2), "--at": l.at, "--i": i } as CSSProperties}>
                    <b>{i + 1}</b>
                    <div><strong>{l.name}</strong><span>{l.note}</span></div>
                  </div>
                );
              })}
              {/* The printed label, out to the side of the tub and large enough to read. */}
              <div className="hg-call hg-call--label" data-side="right" style={{ top: pct(TUB.y + TUB.h * 0.74, SHEET.h), "--reach": (((SHEET.w - TUB.body.x - TUB.body.w) / SHEET.w) * 100).toFixed(2), "--at": LAYERS[0].at } as CSSProperties}>
                <div className="hg-label"><Label dish={dish} /></div>
              </div>
            </div>
          </div>
          {/* The same layers as a list: what small screens show, and what a screen reader reads (the diagram is decoration).
              Read bottom layer first; shown top layer first, the way the meal stacks (health.css). */}
          <ol className="hg-boom__tags">
            {LAYERS.map((l, i) => <li key={l.key} style={{ "--i": i } as CSSProperties}><b>{i + 1}</b><div><strong>{l.name}</strong><span>{l.note}</span></div></li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}
