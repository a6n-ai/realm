export type PulledStop = {
  deliveryPublicId: string;
  driverSerial: string | null;
  driverName: string | null;
  driverCode: string | null;
  stopNumber: number | null;
};

export type PullResult = {
  date: string;
  matched: number;
  /** Deliveries that had a route but are no longer on one, cleared. */
  cleared: number;
  /** OptimoRoute stops we could not match: orders created outside this app. */
  unknownOrderNos: string[];
  stops: PulledStop[];
};

/** Display code for a driver: config maps driverSerial to e.g. "D4", else the driver's name. Never derived from digits in the name (see config.ts). */
export function driverCodeFor(codes: Record<string, string>, serial: string | null, name: string | null): string | null {
  if (serial && codes[serial]) return codes[serial];
  return name ?? serial ?? null;
}
