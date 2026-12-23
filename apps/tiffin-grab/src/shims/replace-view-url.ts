/** TanStack Router wraps window.history.replaceState and would load the page's data again; the browser's own does not. */
export function replaceViewUrl(url: string) {
  History.prototype.replaceState.call(window.history, window.history.state, "", url);
}
