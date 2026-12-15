import type { Env } from "../../env";
import { getSession } from "./session";

/** What the public header may know about a signed-in visitor. No email, no ids. */
export type Viewer = { name: string; image: string | null; href: string };

// The app index sends each role to its own landing page (customers /home, staff /staff), so the link needs no membership read.
export async function loadViewer(env: Env, headers: Headers): Promise<Viewer | null> {
  try {
    const user = await getSession(env, headers);
    if (!user) return null;
    return { name: user.name, image: user.image?.startsWith("https://") ? user.image : null, href: new URL("/", env.BETTER_AUTH_URL).href };
  } catch {
    return null;
  }
}
