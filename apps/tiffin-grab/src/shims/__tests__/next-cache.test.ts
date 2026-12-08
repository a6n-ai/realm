import { describe, expect, it } from "vitest";
import { revalidatePath, revalidateTag } from "../next-cache";

describe("next/cache shim", () => {
  it("accepts the calls the app makes without doing anything yet", () => {
    expect(revalidatePath("/dashboard/orders")).toBeUndefined();
    expect(revalidatePath("/dashboard", "layout")).toBeUndefined();
    expect(revalidateTag("orders")).toBeUndefined();
  });
});
