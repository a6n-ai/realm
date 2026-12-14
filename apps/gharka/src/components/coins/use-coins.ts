import { useEffect, useState } from "react";
import { coinsText } from "../../lib/coins/offer-text";
import type { UsableCoins } from "../../lib/coins/service";
import { formatAed } from "../../lib/plan-builder";

/** What the server says can be spent, and whether it is ticked. `key` names what `load` asks for; null asks nothing. */
export function useUsableCoins(key: string | null, load: () => Promise<UsableCoins | null>) {
  const [state, setState] = useState<{ key: string; coins: UsableCoins | null }>();
  const [ticked, setTicked] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let gone = false;
    load().then(
      (coins) => gone || setState({ key, coins }),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [key, turn]);
  const usable = state && state.key === key && state.coins?.usable ? state.coins : null;
  const on = ticked && usable !== null;
  return { balance: state?.coins?.balance ?? null, usable, on, offAed: on ? usable.discountAed : 0, setTicked, reload: () => setTurn((n) => n + 1) };
}

export const spendLabel = (c: UsableCoins) => `Use ${coinsText(c.usable)} (${formatAed(c.discountAed)} off)`;
