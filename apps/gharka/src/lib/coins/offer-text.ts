import { formatAed } from "../plan-builder";

export const coinsAed = (coins: number, coinValueFils: number) => formatAed((coins * coinValueFils) / 100);

/** What a referral gives, promising only the sides that get something. */
export function referHeadline({ referrerCoins, friendCoins, coinValueFils }: { referrerCoins: number; friendCoins: number; coinValueFils: number }) {
  if (!referrerCoins) return `Give a friend ${coinsAed(friendCoins, coinValueFils)}`;
  if (!friendCoins) return `Get ${coinsAed(referrerCoins, coinValueFils)} for each friend`;
  return `Give ${coinsAed(friendCoins, coinValueFils)}, get ${coinsAed(referrerCoins, coinValueFils)}`;
}
export const coinsText = (coins: number) => `${coins} ${coins === 1 ? "coin" : "coins"}`;
