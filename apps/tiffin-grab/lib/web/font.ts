// Also what a shared package's `next/font` resolves to (vite/next-aliases.ts).
// Pages only use `.variable`, whose faces are in fonts.css.
type Options = { variable?: string; [key: string]: unknown };

function font({ variable }: Options) {
  const name = variable ? `tg-${variable.replace(/^--/, "")}` : "";
  return { className: name, variable: name, style: {} as Record<string, string> };
}

export default function localFont(options: Options) {
  return font(options);
}

export const Poppins = font;
export const Caveat = font;
export const Space_Mono = font;
export const Bricolage_Grotesque = font;
