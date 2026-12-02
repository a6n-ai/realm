import type { ReactNode, SVGProps } from "react";

// Our own glyphs, drawn to the SF Symbols Regular rules (1024 grid, stroke 88, round caps and joins).
// Apple's symbols are licensed for Apple-platform apps only, so none of them ship on the web.
type GlyphProps = Omit<SVGProps<SVGSVGElement>, "children">;

function Glyph({ children, ...props }: GlyphProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 1024 1024" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={88} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      {children}
    </svg>
  );
}

// Figures inside a glyph are filled type, not strokes: a stroked "15" at this weight closes up.
const FIGURE = { fill: "currentColor", stroke: "none", fontWeight: 800, textAnchor: "middle" } as const;

/** Airtight box: a lid over the tub, with the lock tab that snaps it shut. */
export const AirtightBoxGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <rect x="152" y="300" width="720" height="150" rx="64" />
    <path d="M222 450v270a90 90 0 0 0 90 90h400a90 90 0 0 0 90-90V450" />
    <path d="M432 450v70a44 44 0 0 0 44 44h72a44 44 0 0 0 44-44v-70" />
  </Glyph>
);

/** Insulated bag: a carry bag with a cold mark. */
export const InsulatedBagGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M262 392h500l42 388a80 80 0 0 1-80 88H300a80 80 0 0 1-80-88Z" />
    <path d="M392 392v-70a120 120 0 0 1 240 0v70" />
    <path d="M512 548v180M434 593l156 90M590 593l-156 90" />
  </Glyph>
);

/** Fridge with the 15-day figure. */
export const FridgeGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M532 132H362a90 90 0 0 0-90 90v580a90 90 0 0 0 90 90h60" />
    <path d="M532 132h130a90 90 0 0 1 90 90v230" />
    <path d="M272 432h480M392 252v70M392 552v90" />
    <text x="712" y="892" fontSize="330" {...FIGURE}>15</text>
  </Glyph>
);

/** Calories. */
export const FlameGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M548 120c20 200 232 300 232 520 0 150-120 260-268 260S244 790 244 640c0-120 66-200 136-280 20 80 60 120 100 130-10-130 10-270 68-370Z" />
  </Glyph>
);

/** A delivery day: a calendar leaf with the day marked. */
export const CalendarGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <rect x="162" y="212" width="700" height="660" rx="120" />
    <path d="M352 132v150M672 132v150M162 452h700" />
    <path d="m392 652 80 80 160-170" />
  </Glyph>
);
