/** Money columns hold integer cents; a raw SQL sum comes back as that integer. */
export const centsToAmount = (cents: number): string => (cents / 100).toFixed(2);
