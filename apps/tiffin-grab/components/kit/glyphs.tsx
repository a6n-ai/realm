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

/** Protein. */
export const DrumstickGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M430 600c-96-96-96-252 0-348s252-96 348 0 96 252 0 348c-60 60-150 84-232 64" />
    <path d="M430 600 300 730" />
    <path d="M300 730c-40-40-110-12-110 44 0 36 30 62 62 60-2 32 24 62 60 62 56 0 84-70 44-110" />
  </Glyph>
);

/** Carbs. */
export const WheatGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M512 904V430" />
    <path d="M512 430c-90-80-90-210 0-310 90 100 90 230 0 310Z" />
    <path d="M512 660c-120 0-212-70-232-190 120 0 212 70 232 190ZM512 660c120 0 212-70 232-190-120 0-212 70-232 190Z" />
    <path d="M512 880c-120 0-212-70-232-190M512 880c120 0 212-70 232-190" />
  </Glyph>
);

/** Fat. */
export const DropGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M512 128S250 420 250 632a262 262 0 0 0 524 0C774 420 512 128 512 128Z" />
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

export const PauseGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <circle cx="512" cy="512" r="380" />
    <path d="M432 392v240M592 392v240" />
  </Glyph>
);

/** Delivery pin. */
export const PinGlyph = (p: GlyphProps) => (
  <Glyph {...p}>
    <path d="M512 904S232 640 232 420a280 280 0 0 1 560 0c0 220-280 484-280 484Z" />
    <circle cx="512" cy="420" r="84" />
  </Glyph>
);
