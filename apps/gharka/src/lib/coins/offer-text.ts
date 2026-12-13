import { formatAed } from "../plan-builder";

export const coinsText = (coins: number) => `${coins} ${coins === 1 ? "coin" : "coins"}`;
export const coinsWorth = (coins: number, coinValueFils: number) => `${coinsText(coins)} (${formatAed((coins * coinValueFils) / 100)})`;
