import { z } from "zod";

export const renameOrgSchema = z.object({ name: z.string().max(200) });
