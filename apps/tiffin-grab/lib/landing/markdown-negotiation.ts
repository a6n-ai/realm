// Imports only the pure page list: the front door uses it and must stay light.
import { PUBLIC_PAGES } from "@/lib/routing/public-pages";

export const MD_PAGES = new Set(PUBLIC_PAGES.filter((p) => p.markdown).map((p) => p.path));

export function wantsMarkdown(accept: string | null): boolean {
  return (accept ?? "").split(",").some((part) => {
    const [type, ...params] = part.trim().toLowerCase().split(";");
    if (type?.trim() !== "text/markdown") return false;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return !q || Number(q.slice(2)) > 0;
  });
}
