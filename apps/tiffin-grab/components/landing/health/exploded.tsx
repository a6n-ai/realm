import type { CSSProperties, ReactNode } from "react";
import { MacroBar, type Macros } from "@/components/landing/health/dish-card";
import type { HealthDish } from "@/lib/landing/health-dishes";

// "What is in the box": a pen drawing of one meal, seen from above and tilted in 3D, that lifts apart layer by layer while
// the section is pinned, then settles into the real photo. The drawing is for one dish, named here; the page skips the
// section when that dish is not on the menu.
export const EXPLODED_DISH = "Chicken Shawarma Bowl";

const INK = "var(--hg-ink)";

// Small seeded generator: the same scatter on the server and in the browser, and on every build.
function scatter(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const Sheet = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 400 300" fill="none" strokeLinecap="round" strokeLinejoin="round"><g filter="url(#hg-pen)">{children}</g></svg>
);

function Tub() {
  return (
    <Sheet>
      <rect x="6" y="6" width="388" height="288" rx="66" fill="#C9A56C" stroke={INK} strokeWidth="5" />
      <rect x="30" y="30" width="340" height="240" rx="48" fill="#B28A52" stroke={INK} strokeWidth="3" />
    </Sheet>
  );
}

function Rice() {
  const r = scatter(7);
  const grains = Array.from({ length: 90 }, () => { const x = 70 + r() * 260; const y = 66 + r() * 168; const a = r() * Math.PI; return `M${x.toFixed(0)} ${y.toFixed(0)}l${(Math.cos(a) * 9).toFixed(1)} ${(Math.sin(a) * 9).toFixed(1)}`; }).join("");
  return (
    <Sheet>
      <rect x="44" y="44" width="312" height="212" rx="72" fill="#F3D15E" stroke={INK} strokeWidth="4" />
      <path d={grains} stroke={INK} strokeWidth="2" opacity="0.5" />
    </Sheet>
  );
}

function Cauliflower() {
  const r = scatter(21);
  const florets = [[104, 96], [92, 168], [150, 212], [160, 120]] as const;
  return (
    <Sheet>
      {florets.map(([cx, cy]) => Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return <circle key={`${cx}-${i}`} cx={cx + Math.cos(a) * 15 + r() * 4} cy={cy + Math.sin(a) * 13 + r() * 4} r={13 + r() * 5} fill="#F6EEDA" stroke={INK} strokeWidth="3" />;
      }))}
    </Sheet>
  );
}

function Chicken() {
  const r = scatter(4);
  const strips = [[236, 84], [300, 112], [226, 132], [288, 158], [214, 182], [304, 204], [248, 216], [190, 104], [262, 60]] as const;
  return (
    <Sheet>
      {strips.map(([x, y], i) => {
        const turn = -34 + r() * 68;
        return (
          <g key={i} transform={`rotate(${turn.toFixed(0)} ${x} ${y})`}>
            <rect x={x - 32} y={y - 12} width="64" height="24" rx="11" fill="#B9692F" stroke={INK} strokeWidth="3" />
            <path d={`M${x - 16} ${y - 6}l8 12M${x + 2} ${y - 6}l8 12`} stroke={INK} strokeWidth="2.5" opacity="0.6" />
          </g>
        );
      })}
    </Sheet>
  );
}

function Sauce() {
  const zig = "M92 84 300 108 118 140 312 166 130 196 296 222";
  return (
    <Sheet>
      <path d={zig} stroke={INK} strokeWidth="17" />
      <path d={zig} stroke="#FFFDF4" strokeWidth="11" />
    </Sheet>
  );
}

function Herbs() {
  const r = scatter(33);
  return (
    <Sheet>
      {Array.from({ length: 30 }, (_, i) => {
        const x = 80 + r() * 240;
        const y = 70 + r() * 160;
        return <ellipse key={i} cx={x} cy={y} rx="7" ry="3.2" transform={`rotate(${(r() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})`} fill="#3FA65A" stroke={INK} strokeWidth="1.6" />;
      })}
    </Sheet>
  );
}

const LAYERS = [
  { key: "tub", name: "The tub", note: "Sealed airtight, packed insulated.", art: <Tub /> },
  { key: "rice", name: "Turmeric rice", note: "The base.", art: <Rice /> },
  { key: "cauliflower", name: "Roasted cauliflower", note: "On the side.", art: <Cauliflower /> },
  { key: "chicken", name: "Shawarma-spiced chicken", note: "Charred, sliced thin.", art: <Chicken /> },
  { key: "sauce", name: "Garlic yogurt sauce", note: "Over the top.", art: <Sauce /> },
  { key: "herbs", name: "Herbs", note: "To finish.", art: <Herbs /> },
] as const;

export function Exploded({ dish }: { dish: HealthDish & { macros: Macros } }) {
  const m = dish.macros;
  const steps = [...LAYERS.map((l) => ({ name: l.name, note: l.note })), { name: "The label", note: `${m.kcal} kcal, ${m.protein}g protein, ${m.carbs}g carbs, ${m.fat}g fat.` }];
  return (
    <section className="hg-boom" aria-labelledby="hg-boom-title">
      <div className="hg-boom__pin">
        <div className="lp-wrap hg-boom__in">
          <header className="hg-boom__head">
            <h2 id="hg-boom-title" className="lp-h2">What is <span className="c-accent">in the box.</span></h2>
            <p className="lp-lede">{dish.name}, taken apart.</p>
          </header>
          <div className="hg-boom__stage" aria-hidden>
            {/* One hand-drawn wobble for every layer. */}
            <svg width="0" height="0" className="absolute"><filter id="hg-pen" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3" /><feDisplacementMap in="SourceGraphic" scale="5" /></filter></svg>
            <div className="hg-boom__scene">
            <div className="hg-boom__stack">
              {LAYERS.map((l, i) => <div key={l.key} className="hg-layer" style={{ "--z": i } as CSSProperties}>{l.art}</div>)}
              <div className="hg-layer hg-layer--label" style={{ "--z": LAYERS.length } as CSSProperties}>
                <strong>{dish.name}</strong>
                <span className="hg-layer__kcal">{m.kcal}<small>kcal</small></span>
                <MacroBar m={m} />
                <span className="hg-layer__split">{m.protein}g protein, {m.carbs}g carbs, {m.fat}g fat</span>
              </div>
            </div>
            </div>
            {dish.photo ? <img className="hg-boom__photo" src={dish.photo} alt="" width={560} height={747} loading="lazy" decoding="async" /> : null}
          </div>
          <ol className="hg-boom__tags">
            {steps.map((s, i) => <li key={s.name} style={{ "--i": i } as CSSProperties}><strong>{s.name}</strong><span>{s.note}</span></li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}
