/** Every per-delivery address / drop-off override column on a delivery row; any of them set means the customer or staff changed this day. */
export const ADDRESS_OVERRIDE_COLUMNS = ["addressId", "fullName", "addressLine", "addressUnit", "city", "postalCode", "deliveryInstructions", "deliveryStrategyId", "deliveryTagId", "addressTagId", "zoneId"] as const;

export type AddressOverrideRow = Record<(typeof ADDRESS_OVERRIDE_COLUMNS)[number], unknown> & { deliveryStrategyIds: unknown[] };

export const hasAddressOverride = (row: AddressOverrideRow): boolean =>
  ADDRESS_OVERRIDE_COLUMNS.some((col) => row[col] != null) || row.deliveryStrategyIds.length > 0;
