import type { LeadAssignmentConfig, Strategy } from "./assignment";

export const ASSIGNMENT_DEFAULT: LeadAssignmentConfig = { strategy: "round_robin", perSource: {}, cursor: {} };

// "creator" is legacy: staff creators always own their records now, so for everything else it means round robin.
const noCreator = (s: Strategy | undefined): Strategy | undefined => (s === "creator" ? "round_robin" : s);

export function normalizeAssignment(c: LeadAssignmentConfig): LeadAssignmentConfig {
  return {
    ...c,
    strategy: noCreator(c.strategy) ?? "round_robin",
    perSource: Object.fromEntries(Object.entries(c.perSource ?? {}).map(([k, v]) => [k, noCreator(v) ?? "round_robin"])),
    ...(c.orders ? { orders: { ...c.orders, strategy: noCreator(c.orders.strategy) ?? "round_robin" } } : {}),
    ...(c.tickets ? { tickets: { ...c.tickets, strategy: noCreator(c.tickets.strategy) ?? "round_robin" } } : {}),
  };
}

/** The stored column (maybe null or partial) as a usable config. */
export const readAssignment = (stored: unknown): LeadAssignmentConfig =>
  normalizeAssignment({ ...ASSIGNMENT_DEFAULT, ...((stored as Partial<LeadAssignmentConfig> | null) ?? {}) });
