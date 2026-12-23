import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { open, read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { siteOrgId } from "../site-org";
import { catalogIdSchema, productListSchema, saveCategorySchema, saveProductSchema } from "./schemas";
import { createCatalogService } from "./service";

const svc = (organizationId: string) => createCatalogService(depsFor(env).db, organizationId);

// Public: live categories and products only.
export const shopFn = createServerFn({ method: "GET" }).handler(() =>
  open(async () => {
    const org = await siteOrgId(depsFor(env).db);
    return org ? svc(org).shop() : [];
  }),
);

export const categoriesFn = createServerFn({ method: "GET" }).handler(() =>
  read("catalog:read", async (actor) => ({ categories: await svc(actor.organizationId).categories(), canUpdate: actor.permissions.includes("catalog:update") })),
);

export const productsFn = createServerFn({ method: "GET" })
  .validator(validate(productListSchema))
  .handler(({ data }) =>
    read("catalog:read", async (actor) => {
      const s = svc(actor.organizationId);
      const [list, categories] = await Promise.all([s.products(data), s.categories()]);
      return { ...list, categories, canUpdate: actor.permissions.includes("catalog:update") };
    }),
  );

export const productFn = createServerFn({ method: "GET" })
  .validator(validate(catalogIdSchema))
  .handler(({ data }) => read("catalog:read", async (actor) => ({ product: await svc(actor.organizationId).product(data.id), categories: await svc(actor.organizationId).categories() })));

export const saveCategoryFn = createServerFn({ method: "POST" })
  .validator(validate(saveCategorySchema))
  .handler(({ data }) => refusing(WRITE("catalog:update"), (actor) => svc(actor.organizationId).saveCategory(data, actor)));

export const saveProductFn = createServerFn({ method: "POST" })
  .validator(validate(saveProductSchema))
  .handler(({ data }) => refusing(WRITE("catalog:update"), (actor) => svc(actor.organizationId).saveProduct(data, actor)));
