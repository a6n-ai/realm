import { readCutoffSettings, saveGeneralSettings } from "@/lib/wire/settings.d1";
import { rebaseOpenCutoffs } from "./cutoff-rebase";

export async function setAppSettings(input: Parameters<typeof saveGeneralSettings>[0]): Promise<void> {
  await saveGeneralSettings(input);
  await rebaseOpenCutoffs(await readCutoffSettings());
}
