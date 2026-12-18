/** Runs the last `run` handed in once `ms` after the first call. One staff reply pings both the ticket and the user's channel. */
export function createCoalescer(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: () => void = () => {};
  return {
    schedule(run: () => void) {
      latest = run;
      timer ??= setTimeout(() => {
        timer = undefined;
        latest();
      }, ms);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
