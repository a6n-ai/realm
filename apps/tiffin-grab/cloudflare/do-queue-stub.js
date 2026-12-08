// A deploy that stops exporting a Durable Object class named by a migration is refused. Migration v2 named OpenNext's queue
// class on `tiffin-grab`, so the TanStack build keeps the name; nothing sends it work. Removing it needs `deleted_classes`.
import { DurableObject } from "cloudflare:workers";

export class DOQueueHandler extends DurableObject {
  fetch() {
    return new Response(null, { status: 404 });
  }
}
