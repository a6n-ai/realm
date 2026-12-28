import { defaultTheme } from "@foundry/editor/theme";
import type { RelayCampaignDesign } from "./client";

/** A new campaign's email: nothing written, and no revision saved yet. */
export const emptyDesign: RelayCampaignDesign = {
  value: { subject: "", previewText: "", content: { v: 1, surface: "email", mode: "visual", blocks: [], theme: defaultTheme } },
  rev: 0,
  canUndo: false,
  imported: false,
};
