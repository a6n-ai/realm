// Replaces `next/error` in the TanStack build: only catchError, which components/ uses for per-card error boundaries
// (deleted in the final phase). retry() reloads the route's data before the children render again.
import { useRouter } from "@tanstack/react-router";
import { Component, type ReactNode } from "react";

export type ErrorInfo = { error: unknown; reset: () => void; retry: () => void; unstable_retry: () => void };

class Boundary extends Component<{ children?: ReactNode; reload: () => Promise<unknown>; render: (info: ErrorInfo) => ReactNode }, { failed: boolean; error: unknown }> {
  state = { failed: false, error: undefined as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }
  reset = () => this.setState({ failed: false, error: undefined });
  retry = () => void this.props.reload().then(this.reset);
  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.render({ error: this.state.error, reset: this.reset, retry: this.retry, unstable_retry: this.retry });
  }
}

export function catchError<P extends object>(Fallback: (props: P, info: ErrorInfo) => ReactNode) {
  return function CatchError({ children, ...props }: P & { children?: ReactNode }) {
    const router = useRouter();
    return (
      <Boundary reload={() => router.invalidate()} render={(info) => Fallback(props as unknown as P, info)}>
        {children}
      </Boundary>
    );
  };
}
