import postgres from "postgres";
import { expect, test } from "@playwright/test";
import { assertDisposableDb } from "../../db/disposable-db";
import { failures, openHydrated } from "../helpers/hydrated";
import { slowPageData, stayedVisible } from "../helpers/slow-actions";

const SECRET = "Not for the seeded customer";

/** A ticket raised by somebody else; removed again by the returned function. */
async function foreignTicket() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const id = `tkt_e2e_foreign_${Date.now()}`;
  await sql`insert into tickets (public_id, raised_by, subject, category, created_at, updated_at)
    select ${id}, u.id, ${SECRET}, 'general', ${Date.now()}, ${Date.now()} from users u where u.email <> 'customer@tiffingrab.ca' order by u.id limit 1`;
  return { id, remove: async () => { await sql`delete from tickets where public_id = ${id}`; await sql.end(); } };
}

test.describe("customer support", () => {
  test("raises a ticket and moves between it and the list under slow data", async ({ page }) => {
    const errors = failures(page);
    const subject = `Roti count ${Date.now()}`;
    await openHydrated(page, "/me/support/new");
    await page.getByLabel("Subject", { exact: true }).fill(subject);
    await page.getByLabel("Category", { exact: true }).selectOption("general");
    await page.getByLabel("Sub-category", { exact: true }).selectOption("something_else");
    await page.getByLabel("Message", { exact: true }).fill("One roti short today.");
    await page.getByRole("button", { name: "Submit ticket" }).click();
    await expect(page).toHaveURL(/\/me\/support\/tkt_/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(subject);
    await expect(page.getByText("One roti short today.")).toBeVisible();

    await slowPageData(page);
    const heading = page.getByRole("heading", { level: 1 });
    await page.getByRole("link", { name: "Support", exact: true }).first().click();
    expect(await stayedVisible(page, page.getByRole("main"), 1_500)).toBe(true);
    await expect(heading).toContainText("help?", { timeout: 20_000 });
    await page.getByRole("link", { name: new RegExp(subject) }).click();
    await expect(heading).toContainText(subject, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test("shows nothing of another customer's ticket", async ({ page }) => {
    const other = await foreignTicket();
    try {
      const res = await page.goto(`/me/support/${other.id}`);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("wrong door");
      expect(await res!.text()).not.toContain(SECRET);
      await expect(page.getByText(SECRET)).toHaveCount(0);
    } finally {
      await other.remove();
    }
  });
});
