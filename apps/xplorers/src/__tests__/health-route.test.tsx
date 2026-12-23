import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { otherMethods } from "../lib/other-methods";
import { maskedError } from "../lib/mask-error";
import { parseSearch, stringifySearch } from "../search";

describe("otherMethods", () => {
  const call = (method: string) => otherMethods("GET")({ request: new Request("http://x/api/health", { method }) }) as Response;
  it("answers DELETE with 405", () => expect(call("DELETE").status).toBe(405));
  it("answers OPTIONS with an Allow list", () => {
    const res = call("OPTIONS");
    expect(res.status).toBe(204);
    expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });
});

describe("maskedError", () => {
  it("hides a database error's text", () => {
    const masked = maskedError(new Error('select * from "users"')) as Error;
    expect(masked.message).toBe("Something went wrong. Please try again.");
  });
});

describe("search", () => {
  it("keeps values as plain strings", () => {
    expect(parseSearch("?from=1700000000000")).toEqual({ from: "1700000000000" });
    expect(stringifySearch({ a: 1, b: undefined, c: "x" })).toBe("?a=1&c=x");
  });
});

describe("jsdom project", () => {
  it("renders a component", () => {
    render(<p>hello</p>);
    expect(screen.getByText("hello")).toBeTruthy();
  });
});
