import { expect, test, vi } from "vitest";
import { createStaffContext } from "../staff-context";

const setup = () => {
  let time = 0;
  const load = vi.fn(async () => load.mock.calls.length);
  return { load, ctx: createStaffContext(load, () => time), wait: (ms: number) => void (time += ms) };
};
const SEARCH = { pathChanged: false, hrefChanged: true };
const PATH = { pathChanged: true, hrefChanged: true };
const RELOAD = { pathChanged: false, hrefChanged: false };

test("a tab change uses the last answer; a new page or a reload asks again", async () => {
  const { load, ctx } = setup();
  ctx.navigating(PATH);
  await ctx.get("/payments", false);
  ctx.navigating(SEARCH);
  await ctx.get("/payments", false);
  expect(load).toHaveBeenCalledTimes(1);
  ctx.navigating(RELOAD);
  await ctx.get("/payments", false);
  expect(load).toHaveBeenCalledTimes(2);
  ctx.navigating(PATH);
  await ctx.get("/orders", false);
  expect(load).toHaveBeenCalledTimes(3);
});

test("the answer lasts a minute and is dropped at sign-out", async () => {
  const { load, ctx, wait } = setup();
  ctx.navigating(PATH);
  await ctx.get("/payments", false);
  ctx.navigating(SEARCH);
  wait(60_000);
  await ctx.get("/payments", false);
  expect(load).toHaveBeenCalledTimes(2);
  ctx.forget();
  await ctx.get("/payments", false);
  expect(load).toHaveBeenCalledTimes(3);
});
