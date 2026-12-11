/** Schedule, resume, pause and cancel all decide what goes to customers, so each needs `send`, as the old campaign routes did; `write` only edits a draft. */
export const RUN_PERMISSION = { notification: ["send"] } as const;
