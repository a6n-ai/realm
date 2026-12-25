import { describe, expect, it } from "vitest";
import { shownError } from "../shown-error";

const failing = (err: Error) => shownError(async () => { throw err; });

describe("shownError", () => {
  it("marks a message that lost its name over the server boundary as showable", async () => {
    await expect(failing(new Error("Coins must be a whole number of 0 or more."))(null)).rejects.toMatchObject({
      name: "ValidationError",
      status: 400,
      message: "Coins must be a whole number of 0 or more.",
    });
  });

  it("leaves a failed fetch to the form's fallback", async () => {
    await expect(failing(new TypeError("Failed to fetch"))(null)).rejects.toMatchObject({ name: "TypeError" });
  });
});
