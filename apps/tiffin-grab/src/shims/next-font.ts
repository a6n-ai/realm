// Replaces `next/font/google` and `next/font/local` in the TanStack build (alias in vite.config.mts; deleted in the
// final phase). The pages only use `.variable`: the class that sets the font's CSS variable, declared in fonts.css.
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
