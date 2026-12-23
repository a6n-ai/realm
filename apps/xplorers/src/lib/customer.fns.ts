import { createServerFn } from "@tanstack/react-start";
import { accountPageData } from "@/lib/customer/account.page-data";
import { bookPageData, type BookSearch } from "@/lib/customer/book.page-data";
import { classesPageData } from "@/lib/customer/classes.page-data";
import { friendsPageData } from "@/lib/customer/friends.page-data";
import { homePageData } from "@/lib/customer/home.page-data";
import { payPageData } from "@/lib/customer/pay.page-data";
import { supportPageData, ticketPageData } from "@/lib/customer/support.page-data";
import { walletPageData } from "@/lib/customer/wallet.page-data";
import { welcomePageData } from "@/lib/customer/welcome.page-data";
import { customerSession } from "./guarded";

/** A URL value: a string of sane length, or nothing. */
const text =(v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : undefined);
const one = (key: string) => (raw: unknown) => text((raw as Record<string, unknown> | null)?.[key]);

export const loadMeHome = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await customerSession();
  return homePageData({ id: session.user.id, name: session.user.name ?? null, email: session.user.email });
});

export const loadMeAccount = createServerFn({ method: "GET" })
  .validator(one("section"))
  .handler(async ({ data }) => {
    const { session } = await customerSession();
    return accountPageData(session.user.id, data);
  });

export const loadMeBook = createServerFn({ method: "GET" })
  .validator((raw: unknown): BookSearch => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return { session: text(s.session), class: text(s.class), from: text(s.from, 10), to: text(s.to, 10), date: text(s.date, 10) };
  })
  .handler(async ({ data }) => {
    await customerSession();
    return bookPageData(data);
  });

export const loadMeClasses = createServerFn({ method: "GET" })
  .validator(one("booked"))
  .handler(async ({ data }) => {
    const { session } = await customerSession();
    return classesPageData(session.user.id, data);
  });

export const loadMeFriends = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await customerSession();
  return friendsPageData(session.user.id, session.user.name ?? null);
});

export const loadMePay = createServerFn({ method: "GET" })
  .validator((raw: unknown) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return { id: text(s.id) ?? "", codeError: text(s.codeError) };
  })
  .handler(async ({ data }) => {
    const { session } = await customerSession();
    return payPageData(data.id, session.user.id, data.codeError);
  });

export const loadMeSupport = createServerFn({ method: "GET" })
  .validator(one("bookingId"))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    return supportPageData(session.user.id, user.id, data);
  });

export const loadMeTicket = createServerFn({ method: "GET" })
  .validator((id: unknown) => text(id) ?? "")
  .handler(async ({ data }) => {
    await customerSession();
    return ticketPageData(data);
  });

export const loadMeWallet = createServerFn({ method: "GET" })
  .validator(one("tab"))
  .handler(async ({ data }) => {
    const { session, user } = await customerSession();
    return walletPageData(session.user.id, user.id, data);
  });

export const loadMeWelcome = createServerFn({ method: "GET" })
  .validator((raw: unknown) => (raw as Record<string, unknown> | null)?.edit === "1")
  .handler(async ({ data }) => {
    await customerSession();
    return welcomePageData(data);
  });
