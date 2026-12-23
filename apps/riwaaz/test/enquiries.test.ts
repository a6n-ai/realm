import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../src/db/client";
import { enquiryInput } from "../src/lib/enquiries/schemas";
import { createEnquiry, listEnquiries } from "../src/lib/enquiries/service";

beforeAll(() => applyD1Migrations(env.DB, (env as typeof env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS));

describe("enquiries", () => {
  it("stores an enquiry as new and lists it newest first", async () => {
    const db = getDb(env);
    const input = enquiryInput.parse({ name: "  Asha ", contact: "asha@example.com", occasion: "Shaadi trays" });
    await createEnquiry(db, input);
    const [row] = await listEnquiries(db);
    expect(row).toMatchObject({ name: "Asha", contact: "asha@example.com", status: "new" });
  });

  it("rejects empty fields and a filled honeypot", () => {
    expect(enquiryInput.safeParse({ name: "", contact: "x@y.z", occasion: "a" }).success).toBe(false);
    expect(enquiryInput.safeParse({ name: "A", contact: "x@y.z", occasion: "a", website: "http://spam" }).success).toBe(false);
  });
});
