// OpenNext's revalidation queue lives in a Durable Object, and migration v2 created its class on `tiffin-grab`. The
// TanStack build has no OpenNext, but a deploy that stops exporting a class named by a migration is refused, so this
// keeps the name. Nothing sends it work. Phase 8 removes it with a `deleted_classes` migration.
import { DurableObject } from "cloudflare:workers";

export class DOQueueHandler extends DurableObject {
  fetch() {
    return new Response(null, { status: 404 });
  }
}
