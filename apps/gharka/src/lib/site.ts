export const PUBLIC_PATHS = ["/", "/plan", "/menu", "/about", "/privacy", "/terms"] as const;

export function pageHead({ title, description, path, publicUrl }: { title: string; description: string; path: string; publicUrl: string }) {
  return {
    meta: [{ title }, { name: "description", content: description }],
    links: [{ rel: "canonical", href: new URL(path, publicUrl).href }],
  };
}
