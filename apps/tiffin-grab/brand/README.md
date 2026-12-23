# App icons

`node scripts/build-brand-icons.ts` (run from `apps/tiffin-grab`) writes everything here and the web SVGs in `public/brand/`.

- `*.icon`: Icon Composer bundles (automatic-gradient fill, one glass layer with a white glyph, neutral shadow at 0.35).
- `public/brand/*-icon.svg`: the same tile for the web (favicon).
- `public/brand/*-apple-touch.png`: 180 px, full bleed (iOS rounds it). A browser screenshot of the SVG with the corner radius and rim removed.
- `healthgrab-candidate-*.svg`: the three HealthGrab glyphs to pick from. Set the pick in `ICONS` in the script and rerun.

Glyphs are our own drawings to the SF Symbols Regular rules (1024 grid, stroke 88, round caps and joins). No Apple symbol ships here.
