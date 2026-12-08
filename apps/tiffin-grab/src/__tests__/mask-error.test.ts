import { describe, expect, it } from "vitest";
import { redirect, notFound } from "@tanstack/react-router";
import { ForbiddenError, ValidationError } from "@foundry/commons";
import { maskedError } from "../lib/mask-error";

const caught = (fn: () => unknown) => {
  try {
    return fn();
  } catch (e) {
    return e;
  }
};

describe("what a failed server function tells the browser", () => {
  it("hides a database error", () => {
    const err = Object.assign(new Error('Failed query: select "id" from "users"'), { cause: new Error('relation "users" does not exist') });
    const out = maskedError(err) as Error;
    expect(out.message).toBe("Something went wrong. Please try again.");
    expect(out.cause).toBeUndefined();
    expect(JSON.stringify(Object.entries(out))).not.toMatch(/users/);
  });

  it("keeps the sentences the app wrote for people", () => {
    for (const err of [new ValidationError("Pick a date"), new ForbiddenError()]) expect(maskedError(err)).toBe(err);
  });

  it("lets control flow through", () => {
    for (const err of [caught(() => { throw redirect({ href: "/login" }); }), caught(() => { throw notFound(); }), new Error("NEXT_FORBIDDEN"), { message: "NEXT_FORBIDDEN" }]) {
      expect(maskedError(err)).toBe(err);
    }
  });

  it("hides anything else that is thrown", () => {
    expect((maskedError("select * from users") as Error).message).toBe("Something went wrong. Please try again.");
  });
});
