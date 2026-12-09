// Also what a shared package's `next/font` resolves to (vite/next-aliases.ts).
// Pages only use `.variable`, whose faces are in fonts.css.
type Options = { variable?: string; [key: string]: unknown };

function font({ variable }: Options) {
  const name = variable ? `xp-${variable.replace(/^--/, "")}` : "";
  return { className: name, variable: name, style: {} as Record<string, string> };
}

export default function localFont(options: Options) {
  return font(options);
}

export const Bricolage_Grotesque = font;
export const DM_Sans = font;
