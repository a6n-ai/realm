import type { CSSProperties, ReactNode } from "react";
import { MacroBar, type Macros } from "@/components/landing/health/dish-card";
import type { HealthDish } from "@/lib/landing/health-dishes";

// "What is in the box": a pen drawing of one meal, seen from above and tilted in 3D, that lifts apart layer by layer while
// the section is pinned, then settles into the real photo. The drawing is for one dish, named here; the page skips the
// section when that dish is not on the menu.
export const EXPLODED_DISH = "Chicken Shawarma Bowl";

const INK = "var(--hg-ink)";
type Rand = () => number;

// Small seeded generator: the same drawing on the server and in the browser, and on every build.
function seeded(seed: number): Rand {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const n1 = (v: number) => v.toFixed(1);

/** A closed, hand-shaped outline: points round an ellipse, each pushed in or out a little (and scalloped when `bumps` is set),
 *  joined by curves through their midpoints so there is never a corner. */
function blob(r: Rand, cx: number, cy: number, rx: number, ry: number, { points = 12, wobble = 0.14, bumps = 0, turn = 0 } = {}) {
  const pts = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * Math.PI * 2;
    const k = 1 + (r() - 0.5) * 2 * wobble + (bumps ? Math.abs(Math.sin((a * bumps) / 2)) * 0.2 : 0);
    const x = Math.cos(a) * rx * k;
    const y = Math.sin(a) * ry * k;
    return [cx + x * Math.cos(turn) - y * Math.sin(turn), cy + x * Math.sin(turn) + y * Math.cos(turn)] as const;
  });
  const mid = (i: number) => { const p = pts[i % points]!; const q = pts[(i + 1) % points]!; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as const; };
  const start = mid(points - 1);
  return `M${n1(start[0])} ${n1(start[1])}${pts.map((p, i) => { const m = mid(i); return `Q${n1(p[0])} ${n1(p[1])} ${n1(m[0])} ${n1(m[1])}`; }).join("")}Z`;
}

/** Short parallel pen strokes: shading the way a marker sketch does it. */
function hatch(x: number, y: number, count: number, gap: number, len: number, angle: number) {
  const dx = Math.cos(angle) * len;
  const dy = Math.sin(angle) * len;
  return Array.from({ length: count }, (_, i) => `M${n1(x + i * gap)} ${n1(y + (i % 2) * 2)}l${n1(dx)} ${n1(dy)}`).join("");
}

/** Ink over colour the way a marker sheet prints: the fill sits a little off its outline. */
const Shape = ({ d, fill, weight = 3 }: { d: string; fill: string; weight?: number }) => (
  <>
    <path d={d} fill={fill} transform="translate(3 2.5)" />
    <path d={d} stroke={INK} strokeWidth={weight} />
  </>
);

const Sheet = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 400 300" fill="none" strokeLinecap="round" strokeLinejoin="round"><g filter="url(#hg-pen)">{children}</g></svg>
);

// The tub is a rounded box: its rim on top, then rings stepping down and in to the floor, so it has walls when tilted.
const RING = "M72 8h256a64 64 0 0 1 64 64v156a64 64 0 0 1-64 64H72a64 64 0 0 1-64-64V72A64 64 0 0 1 72 8Z";
const around = (s: number) => `translate(200 150) scale(${s}) translate(-200 -150)`;
const WALLS = 10;

function TubWall({ floor }: { floor: boolean }) {
  const r = seeded(51);
  // Kraft fibres on the floor of the tub.
  const fibres = Array.from({ length: 46 }, () => { const x = 50 + r() * 300; const y = 40 + r() * 220; const a = r() * Math.PI; return `M${n1(x)} ${n1(y)}l${n1(Math.cos(a) * 7)} ${n1(Math.sin(a) * 7)}`; }).join("");
  return (
    <Sheet>
      <path d={RING} fill={floor ? "#B8905A" : "none"} stroke="#A67C45" strokeWidth="14" />
      {floor ? <path d={fibres} stroke="#8D6634" strokeWidth="1.6" opacity="0.6" /> : null}
    </Sheet>
  );
}

function TubRim() {
  return (
    <Sheet>
      <path d={RING} stroke="#DDBE89" strokeWidth="22" />
      <path d={RING} stroke={INK} strokeWidth="3.5" transform={around(1.04)} />
      <path d={RING} stroke={INK} strokeWidth="2.5" transform={around(0.95)} />
      {/* The rolled lip, the fold seams at the corners and a little shading on the near side. */}
      <path d={RING} stroke={INK} strokeWidth="1.4" opacity="0.4" strokeDasharray="10 7" />
      <path d="M26 30l22 22M374 30l-22 22M26 270l22-22M374 270l-22-22" stroke={INK} strokeWidth="2" opacity="0.5" />
      <path d={hatch(86, 286, 9, 26, 12, -0.75)} stroke={INK} strokeWidth="1.8" opacity="0.55" />
    </Sheet>
  );
}

function Rice() {
  const r = seeded(7);
  const mound = blob(r, 200, 150, 150, 102, { points: 18, wobble: 0.05 });
  const grains = Array.from({ length: 170 }, () => {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const x = 200 + Math.cos(a) * d * 134;
    const y = 150 + Math.sin(a) * d * 88;
    const t = r() * Math.PI;
    return `M${n1(x)} ${n1(y)}q${n1(Math.cos(t) * 4 - 2)} ${n1(Math.sin(t) * 4 - 2)} ${n1(Math.cos(t) * 9)} ${n1(Math.sin(t) * 9)}`;
  }).join("");
  return (
    <Sheet>
      <Shape d={mound} fill="#F4D160" weight={3.5} />
      {/* A darker turmeric patch where the mound turns away, then the grains. */}
      <path d={blob(r, 268, 196, 62, 34, { points: 10, wobble: 0.12, turn: -0.4 })} fill="#E4B93F" opacity="0.75" />
      <path d={grains} stroke={INK} strokeWidth="1.7" opacity="0.5" />
      <path d={hatch(232, 214, 8, 11, 14, -0.9)} stroke={INK} strokeWidth="1.6" opacity="0.45" />
    </Sheet>
  );
}

function Cauliflower() {
  const r = seeded(21);
  const florets = [[104, 104, 34], [94, 176, 30], [150, 216, 27], [160, 142, 25], [128, 62, 22]] as const;
  return (
    <Sheet>
      {florets.map(([cx, cy, size], i) => (
        <g key={i}>
          {/* The stalk first, so the head sits over it. */}
          <Shape d={blob(r, cx + size * 0.55, cy + size * 0.6, size * 0.34, size * 0.2, { points: 8, wobble: 0.12, turn: 0.8 })} fill="#DCE8B8" weight={2.2} />
          <Shape d={blob(r, cx, cy, size, size * 0.86, { points: 30, wobble: 0.04, bumps: 7 })} fill="#F7F0DE" />
          {/* The curds, and where the oven caught the edge. */}
          <path d={`M${n1(cx - size * 0.4)} ${cy - 2}q${n1(size * 0.2)} ${n1(-size * 0.4)} ${n1(size * 0.42)} ${n1(-size * 0.08)}M${cx} ${n1(cy + size * 0.3)}q${n1(size * 0.2)} ${n1(-size * 0.34)} ${n1(size * 0.4)} ${n1(-size * 0.04)}M${n1(cx - size * 0.1)} ${n1(cy - size * 0.42)}q${n1(size * 0.18)} ${n1(-size * 0.2)} ${n1(size * 0.34)} 0M${n1(cx - size * 0.55)} ${n1(cy + size * 0.2)}q${n1(size * 0.14)} ${n1(-size * 0.2)} ${n1(size * 0.3)} ${n1(-size * 0.02)}`} stroke={INK} strokeWidth="1.9" opacity="0.6" />
          <path d={hatch(cx - size * 0.7, cy - size * 0.5, 4, 6, 8, 0.9)} stroke="#9A5A1E" strokeWidth="2" opacity="0.7" />
        </g>
      ))}
    </Sheet>
  );
}

function Chicken() {
  const r = seeded(4);
  const strips = [[244, 82], [304, 116], [228, 136], [292, 164], [220, 190], [300, 210], [250, 228], [196, 106], [268, 54], [330, 160], [196, 232], [322, 82]] as const;
  // Spice from the rub, scattered over the pile.
  const spice = Array.from({ length: 44 }, () => `M${n1(190 + r() * 150)} ${n1(50 + r() * 190)}h0.1`).join("");
  return (
    <Sheet>
      {strips.map(([x, y], i) => {
        const turn = -0.6 + r() * 1.2;
        const len = 28 + r() * 12;
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        const char = [-0.5, -0.15, 0.2, 0.52].map((t) => `M${n1(x + cos * len * t - sin * 7)} ${n1(y + sin * len * t + cos * 7)}l${n1(sin * 13 + cos * 4)} ${n1(-cos * 13 + sin * 4)}`).join("");
        return (
          <g key={i}>
            <Shape d={blob(r, x, y, len, 12.5, { points: 11, wobble: 0.17, turn })} fill={i % 3 === 0 ? "#C98242" : "#B4652C"} />
            <path d={char} stroke={INK} strokeWidth="2.5" opacity="0.72" />
            {/* A highlight along the top edge of the slice. */}
            <path d={`M${n1(x - cos * len * 0.55 + sin * 6)} ${n1(y - sin * len * 0.55 - cos * 6)}l${n1(cos * len * 0.7)} ${n1(sin * len * 0.7)}`} stroke="#F3C98E" strokeWidth="2.2" opacity="0.8" />
          </g>
        );
      })}
      <path d={spice} stroke="#7A2E12" strokeWidth="3.4" opacity="0.75" />
    </Sheet>
  );
}

function Sauce() {
  const drizzle = "M84 86C150 66 250 110 312 96C250 132 150 118 104 150C170 150 262 162 318 176C250 196 170 184 116 212C180 214 250 228 298 232";
  return (
    <Sheet>
      <path d={drizzle} stroke={INK} strokeWidth="22" />
      <path d={drizzle} stroke="#FFFDF4" strokeWidth="15.5" />
      {/* Drips where the bottle paused, a pooled turn, and a wet highlight down the middle. */}
      <Shape d={blob(seeded(9), 84, 88, 13, 12, { points: 8, wobble: 0.1 })} fill="#FFFDF4" weight={3} />
      <Shape d={blob(seeded(10), 300, 233, 12, 11, { points: 8, wobble: 0.1 })} fill="#FFFDF4" weight={3} />
      <Shape d={blob(seeded(11), 316, 138, 9, 8, { points: 8, wobble: 0.14 })} fill="#FFFDF4" weight={2.6} />
      <Shape d={blob(seeded(12), 92, 188, 7, 6, { points: 8, wobble: 0.14 })} fill="#FFFDF4" weight={2.4} />
      <path d={drizzle} stroke="#D8D2BF" strokeWidth="2.4" strokeDasharray="26 34" transform="translate(0 4)" />
    </Sheet>
  );
}

function Herbs() {
  const r = seeded(33);
  return (
    <Sheet>
      {Array.from({ length: 34 }, (_, i) => {
        const x = 80 + r() * 240;
        const y = 68 + r() * 164;
        const turn = r() * Math.PI;
        return (
          <g key={i}>
            <Shape d={blob(r, x, y, 9, 5.6, { points: 9, wobble: 0.3, bumps: 3, turn })} fill={i % 4 === 0 ? "#2F8F4E" : "#46AE62"} weight={1.8} />
            {/* The leaf's rib. */}
            <path d={`M${n1(x - Math.cos(turn) * 6)} ${n1(y - Math.sin(turn) * 6)}l${n1(Math.cos(turn) * 12)} ${n1(Math.sin(turn) * 12)}`} stroke={INK} strokeWidth="1.1" opacity="0.6" />
          </g>
        );
      })}
    </Sheet>
  );
}

function Lid() {
  return (
    <Sheet>
      {/* A clear lid: a pale sheet, its pressed rim, a pull tab and a few glints. */}
      <path d={RING} fill="#FFFFFF" opacity="0.5" />
      <path d={RING} stroke={INK} strokeWidth="3.5" />
      <path d={RING} stroke={INK} strokeWidth="2" opacity="0.6" transform={around(0.9)} />
      <path d="M352 286c10 0 30 6 34 18s-10 18-22 14-18-18-12-32Z" fill="#FFFFFF" opacity="0.8" />
      <path d="M352 286c10 0 30 6 34 18s-10 18-22 14-18-18-12-32Z" stroke={INK} strokeWidth="3" />
      <path d="M56 70c6-18 18-30 36-36M52 96c0-6 1-10 2-14M300 262c22-2 40-12 50-32" stroke={INK} strokeWidth="2.4" opacity="0.5" />
    </Sheet>
  );
}

const LAYERS = [
  { key: "tub", name: "Kraft tub", note: "Holds the heat and stacks in the fridge.", art: <TubRim /> },
  { key: "rice", name: "Turmeric rice", note: "The base.", art: <Rice /> },
  { key: "cauliflower", name: "Roasted cauliflower", note: "On the side.", art: <Cauliflower /> },
  { key: "chicken", name: "Shawarma-spiced chicken", note: "Charred, sliced thin, held in its own juices.", art: <Chicken /> },
  { key: "sauce", name: "Garlic yogurt sauce", note: "Over the top.", art: <Sauce /> },
  { key: "herbs", name: "Herbs", note: "To finish.", art: <Herbs /> },
  { key: "lid", name: "Airtight lid", note: "Keeps air out and freshness in.", art: <Lid /> },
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
            <svg width="0" height="0" className="absolute"><filter id="hg-pen" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="3" /><feDisplacementMap in="SourceGraphic" scale="3.5" /></filter></svg>
            <div className="hg-boom__scene">
              <div className="hg-boom__stack">
                {Array.from({ length: WALLS }, (_, k) => <div key={k} className="hg-layer hg-layer--wall" style={{ "--w": WALLS - k } as CSSProperties}><TubWall floor={k === 0} /></div>)}
                {LAYERS.map((l, i) => (
                  <div key={l.key} className="hg-layer" data-layer={l.key} style={{ "--z": i } as CSSProperties}>
                    {l.art}
                    <b className="hg-layer__n">{i + 1}</b>
                  </div>
                ))}
                <div className="hg-layer hg-layer--label" style={{ "--z": LAYERS.length } as CSSProperties}>
                  <strong>{dish.name}</strong>
                  <span className="hg-layer__kcal">{m.kcal}<small>kcal</small></span>
                  <MacroBar m={m} />
                  <span className="hg-layer__split">{m.protein}g protein, {m.carbs}g carbs, {m.fat}g fat</span>
                  <b className="hg-layer__n">{LAYERS.length + 1}</b>
                </div>
              </div>
            </div>
            {dish.photo ? <img className="hg-boom__photo" src={dish.photo} alt="" width={560} height={747} loading="lazy" decoding="async" /> : null}
          </div>
          {/* Read bottom layer first; shown top layer first, the way the drawing stacks (health.css). The numbers match the markers on it. */}
          <ol className="hg-boom__tags">
            {steps.map((s, i) => <li key={s.name} style={{ "--i": i } as CSSProperties}><b>{i + 1}</b><div><strong>{s.name}</strong><span>{s.note}</span></div></li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}
