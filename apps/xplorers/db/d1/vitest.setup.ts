import { afterAll } from "vitest";
import { bindDb } from "./client";
import { openD1 } from "./testing";

// A fresh database per test file, so files cannot see each other's rows.
const h = await openD1();
bindDb(h.db);

afterAll(async () => {
  bindDb(null);
  await h.close();
});
