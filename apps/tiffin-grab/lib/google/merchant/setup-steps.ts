export type SetupState = {
  googleReady: boolean;
  connected: boolean;
  photos: { have: number; total: number };
  /** How many of the four store parts (website, return policy, contact, delivery) have been sent. */
  businessSent: number;
  listingsSynced: boolean;
};
export type SetupStep = { id: "google" | "account" | "photos" | "business" | "sync" | "review"; label: string; detail: string | null; done: boolean; href: string };

/** The page's checklist and the one thing to do next. Asking Google to review is last and only the owner can do it in Merchant Center. */
export function setupSteps(s: SetupState): { steps: SetupStep[]; next: SetupStep; completed: number } {
  const steps: SetupStep[] = [
    { id: "google", label: "Connect Google", detail: null, done: s.googleReady, href: "/dashboard/settings/google" },
    { id: "account", label: "Connect Merchant Center", detail: null, done: s.connected, href: "#account" },
    { id: "photos", label: "Add listing photos", detail: `${s.photos.have} of ${s.photos.total}`, done: s.photos.total > 0 && s.photos.have >= s.photos.total, href: "#listings" },
    { id: "business", label: "Send business info", detail: `${s.businessSent} of 4`, done: s.businessSent >= 4, href: "#store" },
    { id: "sync", label: "Sync the listings", detail: null, done: s.listingsSynced, href: "#sync" },
    { id: "review", label: "Ask Google to review", detail: "In Merchant Center", done: false, href: "https://merchants.google.com/" },
  ];
  const completed = steps.filter((step) => step.done).length;
  return { steps, next: steps.find((step) => !step.done)!, completed };
}
