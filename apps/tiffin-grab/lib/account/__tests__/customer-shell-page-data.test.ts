// @vitest-db
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { usersService } from "@/lib/services/users.service";
import { customerShellData } from "../customer-shell.page-data";

describe("customerShellData", () => {
  it("is plain wire data about the session user only", async () => {
    const [row] = await db.select({ publicId: users.publicId }).from(users).limit(1);
    const user = await usersService.read(row!.publicId);
    const data = await customerShellData(user, { host: "localhost", cookies: { get: () => undefined } });
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(data.userPublicId).toBe(user.publicId);
    expect(Object.keys(data).sort()).toEqual(["coinBalance", "coinValue", "currency", "cutoffHour", "mode", "notifyBootstrap", "showModeSwitch", "staffReplies", "timezone", "userImage", "userName", "userPublicId", "weekly"]);
    expect(data.staffReplies).toEqual({});
  });
});
