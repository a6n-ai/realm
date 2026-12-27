import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "../../lib/tickets/schemas";

export const STATUS_OPTIONS = STATUSES.map((value) => ({ value: value as string, label: STATUS_LABEL[value] }));
export const PRIORITY_OPTIONS = PRIORITIES.map((value) => ({ value: value as string, label: PRIORITY_LABEL[value] }));
