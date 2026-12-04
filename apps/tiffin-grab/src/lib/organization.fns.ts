import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { clientPageData, clientsPageData, memberPageHref, organizationFrame, organizationOverviewData } from "@/lib/services/organization.page-data";
import { guard } from "./guarded";

const id = (raw: unknown) => z.string().parse(raw);

export const loadOrganizationFrame = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ member: ["update"] });
  return organizationFrame();
});

export const loadOrganizationOverview = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ member: ["update"] });
  return organizationOverviewData();
});

export const loadClients = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ sort: z.string().optional(), dir: z.string().optional() }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ member: ["update"] });
    return clientsPageData(data);
  });

export const loadClient = createServerFn({ method: "GET" })
  .validator(id)
  .handler(async ({ data }) => {
    await guard({ member: ["update"] });
    const client = await clientPageData(data);
    if (!client) notFound();
    return client;
  });

export const loadMemberPageHref = createServerFn({ method: "GET" })
  .validator(id)
  .handler(async ({ data }) => {
    await guard({ member: ["update"] });
    return memberPageHref(data);
  });
