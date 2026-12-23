import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { depsFor } from "../deps";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { listEmails } from "./log";
import { emailAnalytics } from "./analytics";
import { createReminderService } from "./reminders";
import { addBlockSchema, announceSchema, emailListSchema, remindersSchema, removeBlockSchema, saveTemplateSchema, templateEventSchema, unsubscribedSchema } from "./schemas";
import { sendAnnouncement } from "./announce";
import { createTemplateService } from "./template-service";
import { createSuppressionService, suppressionClient } from "./suppressions";
import { logMail } from "../subscribe/account/marketing";

export const emailsFn = createServerFn({ method: "GET" })
  .validator(validate(emailListSchema))
  .handler(({ data }) =>
    read("notification:read", (actor) => listEmails(depsFor(env).db, actor.organizationId, data)),
  );

const NOT_SET_UP = { ok: false as const, message: "Email through Relay is not set up for this kitchen yet." };

export const unsubscribedFn = createServerFn({ method: "GET" })
  .validator(validate(unsubscribedSchema))
  .handler(({ data }) =>
    read("notification:read", async (actor) => {
      const client = await suppressionClient(env);
      if (!client) return { setUp: false as const };
      return { setUp: true as const, canWrite: actor.permissions.includes("notification:write"), ...(await createSuppressionService(client).list(data)) };
    }),
  );

export const removeBlockFn = createServerFn({ method: "POST" })
  .validator(validate(removeBlockSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), async (actor) => {
      const client = await suppressionClient(env);
      if (!client) return NOT_SET_UP;
      const res = await createSuppressionService(client).remove(data.email, data.reason);
      if (res.ok) await logMail(depsFor(env).db, actor.organizationId, actor.userId, data.email, "marketing.staff_unblock");
      return res;
    }),
  );

export const addBlockFn = createServerFn({ method: "POST" })
  .validator(validate(addBlockSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), async (actor) => {
      const client = await suppressionClient(env);
      if (!client) return NOT_SET_UP;
      const res = await createSuppressionService(client).add(data.email);
      if (res.ok) await logMail(depsFor(env).db, actor.organizationId, actor.userId, data.email, "marketing.staff_block");
      return res;
    }),
  );

export const templatesFn = createServerFn({ method: "GET" }).handler(() =>
  read("notification:read", async (actor) => ({ rows: await createTemplateService(depsFor(env).db, actor.organizationId).list(), canWrite: actor.permissions.includes("notification:write") })),
);

export const templateFn = createServerFn({ method: "GET" })
  .validator(validate(templateEventSchema))
  .handler(({ data }) =>
    read("notification:read", async (actor) => ({
      template: await createTemplateService(depsFor(env).db, actor.organizationId).get(data.event),
      canWrite: actor.permissions.includes("notification:write"),
    })),
  );

export const saveTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(saveTemplateSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), (actor) => createTemplateService(depsFor(env).db, actor.organizationId).save(data.event, data, actor)),
  );

export const resetTemplateFn = createServerFn({ method: "POST" })
  .validator(validate(templateEventSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), async (actor) => {
      await createTemplateService(depsFor(env).db, actor.organizationId).reset(data.event);
      return { ok: true as const };
    }),
  );

export const remindersFn = createServerFn({ method: "GET" }).handler(() =>
  read("notification:read", async (actor) => ({
    settings: await createReminderService(depsFor(env).db, actor.organizationId).get(),
    canWrite: actor.permissions.includes("notification:write"),
  })),
);

export const saveRemindersFn = createServerFn({ method: "POST" })
  .validator(validate(remindersSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), async (actor) => {
      await createReminderService(depsFor(env).db, actor.organizationId).save(data, actor);
      return { ok: true as const };
    }),
  );

export const emailAnalyticsFn = createServerFn({ method: "GET" }).handler(() =>
  read("notification:read", (actor) => emailAnalytics(depsFor(env).db, actor.organizationId, Date.now())),
);

export const announceFn = createServerFn({ method: "POST" })
  .validator(validate(announceSchema))
  .handler(({ data }) =>
    refusing(WRITE("notification:write"), async (actor) => {
      const { db, mailer } = depsFor(env);
      let mail: ReturnType<typeof mailer> | null = null;
      try {
        mail = mailer();
      } catch {
        // Email through Relay is not set up: the bell still gets the notice.
      }
      const sent = await sendAnnouncement(db, mail, actor.organizationId, data);
      // Wake the sender now; the cron is the backstop.
      if (sent.emails) await env.OUTBOX?.send({ at: Date.now() });
      return { ok: true as const, ...sent };
    }),
  );
