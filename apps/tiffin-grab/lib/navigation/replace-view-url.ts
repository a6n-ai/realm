/** Rewrites the query for view state the server need not load again, such as the picked day. */
export function replaceViewUrl(url: string) {
  window.history.replaceState(null, "", url);
}
