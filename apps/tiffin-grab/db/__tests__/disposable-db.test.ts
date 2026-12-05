import { describe, expect, it } from "vitest";
import { assertDisposableDb } from "../disposable-db";

describe("assertDisposableDb", () => {
  it.each(["tiffin_ci", "tiffin_baseline"])("accepts local %s", (name) => {
    const url = `postgres://ci:ci@localhost:5499/${name}`;
    expect(assertDisposableDb(url)).toBe(url);
  });
  it.each(["tiffin", "tiffin_v2"])("refuses the developer database %s", (name) => {
    expect(() => assertDisposableDb(`postgres://u@localhost:5432/${name}`)).toThrow(/disposable/);
  });
  it("refuses a remote host", () => {
    expect(() => assertDisposableDb("postgres://u@db.example.com:5432/x_ci")).toThrow(/local/);
  });
  it("refuses a missing URL", () => {
    expect(() => assertDisposableDb(undefined)).toThrow(/DATABASE_URL/);
  });
});
