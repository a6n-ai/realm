/** The wire format of a bridged action call (see server-actions.ts). Runs in the browser and in the Worker. */
const ARGS = "__action_args";
const FORM_SLOT = "__action_form";

const bad = () => new Error("not a list of action arguments");

export function packActionArgs(args: unknown[]): unknown[] | FormData {
  const forms = args.filter((a) => a instanceof FormData);
  if (forms.length === 0) return args;
  if (forms.length > 1) throw new Error("an action can take only one FormData argument");
  const wire = new FormData();
  for (const [key, value] of forms[0] as FormData) wire.append(key, value);
  wire.append(ARGS, JSON.stringify(args.map((a) => (a instanceof FormData ? { [FORM_SLOT]: true } : (a ?? null)))));
  return wire;
}

export function unpackActionArgs(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!(raw instanceof FormData)) throw bad();
  const list: unknown = JSON.parse(String(raw.get(ARGS) ?? "null"));
  if (!Array.isArray(list)) throw bad();
  const form = new FormData();
  for (const [key, value] of raw) if (key !== ARGS) form.append(key, value);
  return list.map((a) => (a && typeof a === "object" && FORM_SLOT in a ? form : a));
}
