import { createServerFn } from "@tanstack/react-start";
import { notFound, redirect } from "@/lib/web/navigation";
import { z } from "zod";
import { personHref } from "@/app/(dashboard)/dashboard/organization/redirects";
import { clientPageData, clientsPageData, memberPageHref, organizationFrame, organizationOverviewData, peoplePageData, personPageData, rolesPageData } from "@/lib/services/organization.page-data";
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

export const loadPeople = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw))
  .handler(async ({ data }) => {
    await guard({ member: ["update"] });
    if (data.member) redirect(personHref(data.member));
    return peoplePageData(data);
  });

export const loadPerson = createServerFn({ method: "GET" })
  .validator(id)
  .handler(async ({ data }) => {
    await guard({ member: ["update"] });
    const person = await personPageData(data);
    if (!person) notFound();
    return person;
  });

export const loadRoles = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ member: ["update"] });
  await guard({ ac: ["read"] });
  return rolesPageData();
});
