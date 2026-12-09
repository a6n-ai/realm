import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const assertCanReply = vi.fn(async (_id: string) => void calls.push("check"));
const reply = vi.fn(async () => void calls.push("reply"));
const uploadAttachments = vi.fn(async () => {
  calls.push("upload");
  return [];
});
vi.mock("@/lib/support/tickets.service", () => ({ ticketsService: { assertCanReply, reply } }));
vi.mock("@/lib/support/ticket-attachments", () => ({ uploadAttachments }));
vi.mock("@/lib/services/session-service", () => ({ currentUserId: vi.fn() }));
vi.mock("@/lib/account/customer", () => ({ ownedOrderId: vi.fn() }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ redirect: vi.fn() }));

const { replyTicket } = await import("../customer-actions");

const form = () => {
  const f = new FormData();
  f.set("body", "hi");
  f.append("attachment", new File(["x"], "a.png"));
  return f;
};

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe("replyTicket", () => {
  it("stores nothing for a caller who may not reply: a server action is a public endpoint", async () => {
    assertCanReply.mockRejectedValueOnce(new Error("forbidden"));
    await expect(replyTicket("tkt_other", form())).rejects.toThrow("forbidden");
    expect(uploadAttachments).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  it("checks the ticket before writing its attachments", async () => {
    await replyTicket("tkt_mine", form());
    expect(assertCanReply).toHaveBeenCalledWith("tkt_mine");
    expect(calls).toEqual(["check", "upload", "reply"]);
  });
});
