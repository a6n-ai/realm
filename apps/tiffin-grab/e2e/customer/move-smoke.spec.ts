import { expect, test } from "../fixtures";
import { PLAN_START, addDays, esc, longDay, shortDay } from "../helpers/plan-dates";

/**
 * Move a delivery to a free plan weekday and confirm:
 * - old date reads "Moved" (source skipped → makeup)
 * - new date shows as Make-up on that calendar day
 */
test("moving a trip shows on the new date and not the old", async ({ page }) => {
  const fromDate = PLAN_START; // the plan's first Monday
  // The first plan weekday after the 4 seeded weeks: free until the plan is moved onto it.
  const toDate = addDays(PLAN_START, 28);
  const monday = (iso: string) => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

  await page.goto(`/me?week=${fromDate}&trip=${fromDate}`);
  await expect(page.getByRole("heading", { name: /Hi,/i })).toBeVisible({ timeout: 45_000 });

  const moveBtn = page.getByRole("button", { name: /^Move$/i }).or(page.getByRole("button", { name: /Move to another day/i })).first();
  await expect(moveBtn).toBeVisible({ timeout: 20_000 });

  const fromDay = page.getByRole("button", { name: new RegExp(esc(longDay(fromDate)), "i") });
  if (await fromDay.count()) await fromDay.first().click();

  await moveBtn.click();

  const sheet = page.getByRole("dialog", { name: /Move /i });
  await expect(sheet).toBeVisible({ timeout: 15_000 });

  for (let i = 0; i < 6; i++) {
    const target = sheet.getByRole("button", { name: new RegExp(esc(longDay(toDate)), "i") });
    if (await target.count()) {
      await target.first().click();
      break;
    }
    await sheet.getByRole("button", { name: "Next week" }).first().click();
  }

  const confirm = sheet.getByRole("button", { name: new RegExp(`Move to ${esc(shortDay(toDate))}`, "i") });
  await expect(confirm).toBeEnabled({ timeout: 10_000 });
  await confirm.click();
  await expect(sheet).toBeHidden({ timeout: 20_000 });

  // Old date: source trip is Moved (not a normal Upcoming eating day)
  await page.goto(`/me?week=${fromDate}&trip=${fromDate}`);
  const oldTrip = page.getByTestId("delivery-block");
  // A slow page can hold the old and the new block at once for a moment; wait for the one.
  await expect(oldTrip).toHaveCount(1, { timeout: 20_000 });
  await expect(oldTrip).toContainText(new RegExp(esc(shortDay(fromDate)).replace(/ /g, "\\s*"), "i"), { timeout: 20_000 });
  await expect(oldTrip).toContainText(/Moved/i);

  // New date: the make-up arrives there
  await page.goto(`/me?week=${monday(toDate)}&trip=${toDate}`);
  const newTrip = page.getByTestId("delivery-block");
  await expect(newTrip).toHaveCount(1, { timeout: 20_000 });
  await expect(newTrip).toContainText(new RegExp(esc(shortDay(toDate)).replace(/ /g, "\\s*"), "i"), { timeout: 20_000 });
  await expect(newTrip.getByRole("img", { name: "Scheduled delivery" })).toBeVisible();

  await page.screenshot({ path: "e2e/.auth/move-smoke.png", fullPage: true });
});
