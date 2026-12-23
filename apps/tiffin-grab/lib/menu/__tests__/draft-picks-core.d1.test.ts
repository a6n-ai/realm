import { describe, expect, it } from "vitest";
import { cleanDraftPicksWith } from "../draft-picks-core";

const planned = [{ date: "2030-01-06", units: 4 }, { date: "2030-01-09", units: 3 }];
const lists: Record<string, string[] | null> = { "2030-01-06": ["dsh_a", "dsh_b"], "2030-01-09": null };
const run = (input: unknown) => cleanDraftPicksWith(input, planned, async (d) => lists[d] ?? null);

describe("cleanDraftPicksWith", () => {
  it.each([
    ["not an array", { a: 1 }],
    ["non-string dishId", [{ delivery: 0, dishId: 5, quantity: 1 }]],
    ["NaN quantity", [{ delivery: 0, dishId: "dsh_a", quantity: Number.NaN }]],
    ["negative", [{ delivery: 0, dishId: "dsh_a", quantity: -1 }]],
    ["fraction", [{ delivery: 0, dishId: "dsh_a", quantity: 1.5 }]],
    ["index out of range", [{ delivery: 9, dishId: "dsh_a", quantity: 1 }]],
    ["an entry that is not an object", [7]],
    ["over 200 entries", Array.from({ length: 201 }, () => ({ delivery: 0, dishId: "dsh_a", quantity: 0 }))],
  ])("refuses %s", async (_, picks) => {
    await expect(run(picks)).rejects.toThrow("Invalid dish choices");
  });

  it("nothing chosen is null; refuses more meals than a delivery carries", async () => {
    expect(await run(undefined)).toBeNull();
    expect(await run([])).toBeNull();
    expect(await run([{ delivery: 0, dishId: "dsh_a", quantity: 0 }])).toBeNull();
    await expect(run([{ delivery: 0, dishId: "dsh_a", quantity: 5 }])).rejects.toThrow("Too many meals chosen for one delivery");
  });

  it("adds up a repeated dish and drops dishes the week does not list, and every dish of an unreleased week", async () => {
    expect(await run([
      { delivery: 0, dishId: "dsh_a", quantity: 1 }, { delivery: 0, dishId: "dsh_a", quantity: 2 },
      { delivery: 0, dishId: "dsh_zzz", quantity: 1 }, { delivery: 1, dishId: "dsh_a", quantity: 1 },
    ])).toEqual([{ delivery: 0, dishId: "dsh_a", quantity: 3 }]);
  });
});
