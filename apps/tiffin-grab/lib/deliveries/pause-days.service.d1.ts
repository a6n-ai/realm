// D1 sibling of pause-days.service.ts. The three transactions (pause days, resume days, lapse elapsed pauses) and the readers are already
// ported in the calendar core as locked, guarded commits; this file is the service-named entry point. Same arguments as the PG service
// plus `db` first and the read-only `deps` the calendar needs; every function also returns the OptimoRoute stops the caller removes/refreshes
// after the commit (the PG service did that itself).
export {
  pauseDays, releasePausedDaysDetailed,
  type PauseResult, type ReclosedDay, type ResumeResult,
} from "./calendar/pause";
export {
  autoResumeIfElapsed, lapseAllElapsedPauses, lapseElapsedPauses, lapseElapsedPausesSafe, listPauseDays, setAutoMovePaused, sharedCutoffHour,
  type PauseDay,
} from "./calendar/pause-lapse";
