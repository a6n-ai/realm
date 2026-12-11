import { errorText } from "../../lib/error-copy";

/** A refusal from Relay carries its own words; one from the guard (no permission, signed out) carries a code. */
export const refusalText = (r: { message: string } | { code: string }): string => ("message" in r ? r.message : errorText(new Error(r.code)));
