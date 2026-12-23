import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { referralRedirect } from "../lib/coins/referral-cookie";

// A customer's share link. Sets the cookie only; the referral is linked at sign-in.
export const Route = createFileRoute("/r/$code")({
  server: {
    handlers: {
      GET: ({ params }) => referralRedirect(params.code, env.PUBLIC_URL),
    },
  },
});
