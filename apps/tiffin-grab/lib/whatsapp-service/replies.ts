/** The words that open the menu: the manage link fills them in, and the webhook listens for them. */
export const MANAGE_TEXT = "Manage my tiffins";

export type Button = { id: string; label: string };
export type Reply =
  | { kind: "buttons"; body: string; buttons: Button[] }
  | { kind: "list"; body: string; open: string; rows: { id: string; title: string; note?: string }[] }
  | { kind: "days"; body: string; token: string; submit: string; days: { id: string; title: string }[] }
  | { kind: "text"; body: string };
