import { passwordSchema } from "@foundry/commons";
import { z } from "zod";

export const setPasswordSchema = z.object({ password: passwordSchema });

export const signUpSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  name: z.string().trim().min(1).max(80),
  // Cloudflare's documented maximum. An empty token is the bot check's to refuse.
  turnstileToken: z.string().max(2048),
});

export type SignUpInput = z.input<typeof signUpSchema>;
