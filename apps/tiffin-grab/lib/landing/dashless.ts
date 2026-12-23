/** A meal size name with its dash separator shown as a dot: "Large — Veg" becomes "Large · Veg". */
export const dashless = (name: string) => name.replace(/\s+[—–]\s+/g, " · ");
