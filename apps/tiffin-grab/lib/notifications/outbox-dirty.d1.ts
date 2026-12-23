import { signalOutbox } from "./outbox-signal";

/** D1 has no transaction hook: the enqueue helpers write first, then signal once. Kept for call sites that signalled after commit. */
export const markOutboxDirty = (): Promise<void> => signalOutbox();
