import { describe, expect, it, vi } from "vitest";

const setCookie = vi.fn();
const deleteCookie = vi.fn();
vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeaders: () => new Headers({ cookie: "a=1; b=%E0%A4%A; c=x%20y", "x-test": "t" }),
  setCookie,
  deleteCookie,
}));

const { headers, cookies } = await import("../next-headers");

describe("next/headers shim", () => {
  it("headers() gives the request headers", async () => {
    expect((await headers()).get("x-test")).toBe("t");
  });
  it("cookies() reads values, keeping a malformed one raw", async () => {
    const jar = await cookies();
    expect(jar.get("a")).toEqual({ name: "a", value: "1" });
    expect(jar.get("c")?.value).toBe("x y");
    expect(jar.get("b")?.value).toBe("%E0%A4%A");
    expect(jar.has("a")).toBe(true);
    expect(jar.has("zz")).toBe(false);
    expect(jar.getAll().map((c) => c.name)).toEqual(["a", "b", "c"]);
  });
  it("cookies().set and delete write the response cookie", async () => {
    const jar = await cookies();
    jar.set("n", "v", { path: "/" });
    jar.delete("n");
    expect(setCookie).toHaveBeenCalledWith("n", "v", { path: "/" });
    expect(deleteCookie).toHaveBeenCalledWith("n");
  });
});
