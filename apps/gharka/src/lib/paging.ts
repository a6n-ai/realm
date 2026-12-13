/** The server's side of a numbered list: a page past the end becomes the last one. */
export function pageAt(total: number, page: number, size: number) {
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.min(page, pages);
  return { page: at, pages, offset: (at - 1) * size };
}
