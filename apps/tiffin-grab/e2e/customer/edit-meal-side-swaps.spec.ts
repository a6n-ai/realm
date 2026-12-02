import { expect, test } from "../fixtures";
import { PLAN_START, addDays, esc, longDay } from "../helpers/plan-dates";

/**
 * Fixed sides get radios when admin swap pairs start from that category.
 * QA order is pointed at Maharaja (rice/roti/raita/salad/daal) for this smoke;
 * the seeded plan starts next Monday, that week is released and its Tuesday is scheduled.
 */
test("Edit meal shows swap radios on fixed side categories from admin pairs", async ({ page }) => {
  const tuesday = addDays(PLAN_START, 1);
  await page.goto(`/me?week=${PLAN_START}&trip=${tuesday}`);
  await expect(page.getByRole("heading", { name: /Hi,/i })).toBeVisible({ timeout: 45_000 });

  const tue = page.getByRole("button", { name: new RegExp(esc(longDay(tuesday)), "i") });
  if (await tue.count()) await tue.first().click();

  const edit = page.getByRole("button", { name: /Edit meal/i }).first();
  await expect(edit).toBeVisible({ timeout: 20_000 });
  await expect(edit).toBeEnabled();
  await edit.click();

  const sheet = page.getByRole("dialog", { name: /Edit meal/i });
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  // Each slot is a row; opening one (the others close) shows its choices as a radio group.
  // A tap before the rows have hydrated does nothing, so tap again until the group shows.
  const open = async (category: string) => {
    const name = new RegExp(`^${category}`, "i");
    const group = sheet.getByRole("radiogroup", { name }).first();
    await expect(async () => {
      if (!(await group.isVisible())) {
        const row = sheet.getByRole("button", { expanded: false }).filter({ hasText: name }).first();
        if (await row.count()) await row.click({ timeout: 3_000 });
      }
      await expect(group).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    return group;
  };

  // Selectable + fixed-from-admin pairs should be radiogroups
  for (const category of ["Sabzi", "Rice", "Roti", "Salad", "Daal"]) {
    await open(category);
  }

  // Raita is only a TO target → Included, shown as a greyed box (never hidden)
  await expect(sheet.getByText("Included").first()).toBeVisible();
  const raita = await open("Raita");
  await expect(raita).toBeVisible();
  await expect(raita.getByRole("radio").first()).toBeDisabled();

  // Exchange options come from the admin swap pairs and are marked data-swap; an ordinary dish choice is not.
  for (const category of ["Rice", "Daal"]) {
    const group = await open(category);
    await expect(group.locator('[data-swap="true"]').getByRole("radio").first(), `${category} swap options`).toBeVisible();
  }

  await page.screenshot({ path: "e2e/.auth/edit-meal-side-swaps.png", fullPage: true });
});
