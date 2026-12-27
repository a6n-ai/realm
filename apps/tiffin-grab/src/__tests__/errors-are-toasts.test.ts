/// <reference types="vite/types/importMeta.d.ts" />
import { findInlineErrors } from "@foundry/ui/testing/inline-errors";
import { expect, it } from "vitest";

it("shows every error as a toast, never as text in the page", () => {
  const sources = import.meta.glob<string>(["../../app/**/*.tsx", "../../components/**/*.tsx", "../../src/**/*.tsx"], { query: "?raw", import: "default", eager: true });
  expect(Object.keys(sources).length).toBeGreaterThan(0);
  expect(findInlineErrors(sources)).toEqual([]);
});
