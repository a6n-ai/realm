// Writes the two app icons: Icon Composer bundles (brand/*.icon, the shape of the Rays tiles) and the web SVGs
// (public/brand/*-icon.svg). Run from apps/tiffin-grab: `node scripts/build-brand-icons.ts`.
// The PNG exports are screenshots of the SVGs (see brand/README.md); this script draws no raster.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Glyphs follow components/kit/glyphs.tsx: 1024 grid, stroke 88, round caps and joins, our own drawings.
const GLYPHS = {
  // Bowl with a leaf rising from it.
  bowlLeaf: `<path d="M172 520h680c0 190-150 330-340 330S172 710 172 520Z"/><path d="M512 520V410c0-140 90-240 240-260 0 150-90 250-240 260"/>`,
  // Sealed meal box: lid, tub and lock tab.
  mealBox: `<rect x="152" y="300" width="720" height="150" rx="64"/><path d="M222 450v270a90 90 0 0 0 90 90h400a90 90 0 0 0 90-90V450"/><path d="M432 450v70a44 44 0 0 0 44 44h72a44 44 0 0 0 44-44v-70"/>`,
  // H with a leaf on its right stem.
  leafH: `<path d="M342 330v520M682 420v430M342 600h340"/><path d="M682 420c0-140 80-230 220-250 0 140-80 230-220 250Z"/>`,
  // Tiffin carrier: three stacked tins under a carry handle.
  tiffin: `<rect x="292" y="372" width="440" height="150" rx="56"/><rect x="292" y="522" width="440" height="150" rx="56"/><rect x="292" y="672" width="440" height="150" rx="56"/><path d="M392 372v-80a120 120 0 0 1 240 0v80"/>`,
} as const;

type Icon = { name: string; glyph: keyof typeof GLYPHS; rgb: [number, number, number]; top: string; foot: string };

// The HealthGrab glyph is the owner's pick between bowlLeaf, mealBox and leafH: change it here and rerun.
const ICONS: Icon[] = [
  { name: "healthgrab", glyph: "bowlLeaf", rgb: [0, 0.6, 0.4], top: "#00D492", foot: "#007A55" },
  { name: "tiffingrab", glyph: "tiffin", rgb: [0.984, 0.502, 0.11], top: "#FFA24A", foot: "#E8650A" },
];

const stroke = `fill="none" stroke="#FFFFFF" stroke-width="88" stroke-linecap="round" stroke-linejoin="round"`;
const glyphSvg = (g: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><g ${stroke}>${g}</g></svg>\n`;

// Web tile: squircle (22.4% corners), tone gradient, a glass highlight on the top half, a thin inner rim.
const webSvg = ({ glyph, top, foot }: Icon) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${foot}"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.34"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>
<rect width="1024" height="1024" rx="229" fill="url(#t)"/>
<path d="M229 0h566a229 229 0 0 1 229 229v283H0V229A229 229 0 0 1 229 0Z" fill="url(#g)"/>
<rect x="8" y="8" width="1008" height="1008" rx="221" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="16"/>
<g transform="translate(184 184) scale(0.64)" ${stroke}>${GLYPHS[glyph]}</g>
</svg>
`;

for (const icon of ICONS) {
  const bundle = join("brand", `${icon.name}.icon`);
  mkdirSync(join(bundle, "Assets"), { recursive: true });
  writeFileSync(join(bundle, "Assets", "glyph.svg"), glyphSvg(GLYPHS[icon.glyph]));
  writeFileSync(join(bundle, "icon.json"), `${JSON.stringify({
    fill: { "automatic-gradient": `extended-srgb:${icon.rgb.join(",")},1.0` },
    groups: [{ layers: [{ glass: true, "image-name": "glyph.svg", name: "glyph" }], translucency: { enabled: false, value: 0 }, shadow: { kind: "neutral", opacity: 0.35 } }],
    "supported-platforms": { squares: ["macOS"] },
  })}\n`);
  writeFileSync(join("public", "brand", `${icon.name}-icon.svg`), webSvg(icon));
}

// The three HealthGrab candidates side by side, for the owner to pick from.
const health = ICONS[0]!;
for (const glyph of ["bowlLeaf", "mealBox", "leafH"] as const) writeFileSync(join("brand", `healthgrab-candidate-${glyph}.svg`), webSvg({ ...health, glyph }));
