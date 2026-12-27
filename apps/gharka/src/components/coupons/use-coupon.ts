import { useEffect, useState } from "react";
import type { CouponQuote } from "../../lib/subscribe/customer";
import { showError } from "@foundry/ui/toast";

type Applied = Extract<CouponQuote, { ok: true }>;

/**
 * The code a customer applied and what the server says it takes off. `key` names the pick it was judged on: when the pick
 * changes the server judges the same code again, and a code that no longer fits is dropped with its reason. Null asks nothing.
 */
export function useCoupon(key: string | null, ask: (code: string) => Promise<CouponQuote>) {
  const [code, setCode] = useState<string | null>(null);
  const [state, setState] = useState<{ key: string; applied: Applied } | null>(null);
  // For the field's note: a refusal is a toast as well.
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!code || key === null || state?.key === key) return;
    let gone = false;
    ask(code).then(
      (res) => {
        if (gone) return;
        if (res.ok) return setState({ key, applied: res });
        setCode(null);
        setState(null);
        setError(res.message);
        showError(res.message);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [code, key, state?.key]);

  async function apply(typed: string) {
    if (key === null || !typed.trim()) return;
    setChecking(true);
    setError(null);
    try {
      const res = await ask(typed.trim());
      if (!res.ok) {
        setError(res.message);
        return showError(res.message);
      }
      setCode(res.code);
      setState({ key, applied: res });
    } catch {
      showError("We could not check that code. Try again.");
    } finally {
      setChecking(false);
    }
  }
  const remove = () => {
    setCode(null);
    setState(null);
    setError(null);
  };
  /** The server refused the code at the order's own write: show why, and take it off. */
  const refuse = (message: string) => {
    remove();
    setError(message);
    showError(message);
  };
  return { code, applied: state && state.key === key ? state.applied : null, error, checking, apply, remove, refuse, clearError: () => setError(null) };
}
