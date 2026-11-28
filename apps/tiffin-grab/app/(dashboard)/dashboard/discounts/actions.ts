"use server";

import { activeStaffWhere } from "@/lib/staff/staff-roster";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ValidationError } from "@foundry/commons";
import { parseInput, staffAction } from "@/lib/actions/staff-action";
import type { ActionResult } from "@/lib/actions/action-result";
import { db } from "@/db/client";
import { coupons, customerGroups, users } from "@/db/schema";
import { couponKind, type CouponConfig } from "@/db/schema/coupons";
import type { DiscountPolicy } from "@/db/schema/types";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { currentUserId } from "@/lib/services/session-service";
import { recordCouponGroupAction } from "@/lib/customer-groups/customer-groups.service";
import { couponsService } from "@/lib/coupons/coupons.service";
import { getDiscountPolicy, setDiscountPolicy } from "@/lib/coupons/discount-policy-settings";
import { revalidatePublicSite } from "@/lib/landing/revalidate-site";

const OPTS = { guard: { discount: ["write"] }, revalidate: [["/dashboard/discounts", "layout"]] } as const;

// Numeric columns are dollar strings; null clears the column.
const money = (n: number | null | undefined): string | null => (n == null ? null : n.toFixed(2));

const couponSchema = z.object({
  code: z.string().trim().min(1, "Code is required").max(64),
  kind: z.enum(couponKind.enumValues),
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().max(500).nullish(),
  valuePct: z.number().min(0).max(100).nullish(),
  valueAmount: z.number().min(0).nullish(),
  mode: z.enum(["percentage", "fixed"]).optional(),
  minSubtotal: z.number().min(0).nullish(),
  maxRedemptions: z.number().int().min(1).nullish(),
  maxPerUser: z.number().int().min(1).nullish(),
  stackable: z.boolean(),
  autoApply: z.boolean(),
  visible: z.boolean(),
  // Food category keys; saveCoupon checks them against food_categories.
  planTypes: z.array(z.string().trim().min(1)).default([]),
  // Empty = valid with every payment method.
  allowedPaymentMethods: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  startsAt: z.number().int().nullish(),
  expiresAt: z.number().int().nullish(),
  active: z.boolean(),
  // null = Everyone.
  customerGroupPublicId: z.string().trim().min(1).nullish(),
});

export async function saveCoupon(publicId: string | null, patch: unknown): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const data = parseInput(couponSchema, patch);

    // rep_daily coupons are minted by the scheduler with snapshotted ceilings —
    // they are never hand-created or hand-edited from this admin surface.
    if (data.kind === "rep_daily" || data.kind === "rep_code") {
      throw new ValidationError("Rep coupons are issued through the rep allowance and cannot be created here");
    }

    if (data.kind === "free_delivery") {
      throw new ValidationError("Free delivery coupons are not supported yet: they would take off $0. Use a fixed or percentage coupon");
    }

    // Creation-time gating: a kind disabled in the policy may not be created or edited
    // from this surface (honor-time enforcement at checkout is a later WF).
    const policy = await getDiscountPolicy();
    if (!policy.enabledKinds.includes(data.kind)) {
      throw new ValidationError(`The ${data.kind} coupon kind is currently disabled`);
    }

    if (data.startsAt != null && data.expiresAt != null && data.expiresAt <= data.startsAt) {
      throw new ValidationError("Expiry must be after the start date");
    }
    if (data.kind === "percentage" && data.valuePct == null) {
      throw new ValidationError("Percentage coupons need a percentage value");
    }
    if (data.kind === "fixed" && data.valueAmount == null) {
      throw new ValidationError("Fixed coupons need an amount");
    }
    if (data.kind === "first_order") {
      const mode = data.mode ?? "fixed";
      if (mode === "percentage" && data.valuePct == null) throw new ValidationError("Set the percentage value");
      if (mode === "fixed" && data.valueAmount == null) throw new ValidationError("Set the amount value");
    }

    const knownCategories = new Set((await foodCategoryRef({ fresh: true })).map((c) => c.key));
    if (data.planTypes.some((k) => !knownCategories.has(k))) throw new ValidationError("Pick food categories from the list");

    if (data.customerGroupPublicId && data.autoApply) throw new ValidationError("A group-only coupon can't be auto-apply");

    const config: CouponConfig =
      data.kind === "first_order" ? { kind: "first_order", mode: data.mode ?? "fixed" } : { kind: data.kind };

    // Persist only the value column that the resolved kind/mode actually reads; clear
    // the other so a kind switch on edit cannot leave a stale, misleading value behind.
    const usesPct = data.kind === "percentage" || (data.kind === "first_order" && (data.mode ?? "fixed") === "percentage");
    const usesAmount = data.kind === "fixed" || (data.kind === "first_order" && (data.mode ?? "fixed") === "fixed");

    const values = {
      code: data.code,
      kind: data.kind,
      name: data.name,
      description: data.description ?? null,
      valuePct: usesPct ? money(data.valuePct) : null,
      valueAmount: usesAmount ? money(data.valueAmount) : null,
      minSubtotal: money(data.minSubtotal),
      maxRedemptions: data.maxRedemptions ?? null,
      maxPerUser: data.maxPerUser ?? null,
      stackable: data.stackable,
      autoApply: data.autoApply,
      visible: data.visible,
      planTypes: data.planTypes,
      allowedPaymentMethods: data.allowedPaymentMethods,
      startsAt: data.startsAt ?? null,
      expiresAt: data.expiresAt ?? null,
      active: data.active,
      config,
    };

    // Resolve the group before any write and save it with the coupon in ONE write: an unknown id or a
    // second-step failure must never leave a coupon saved as open to Everyone. Omitted = unchanged; null = Everyone.
    let groupId: bigint | null | undefined;
    if (data.customerGroupPublicId) {
      const [g] = await db.select({ id: customerGroups.id }).from(customerGroups).where(eq(customerGroups.publicId, data.customerGroupPublicId));
      if (!g) throw new ValidationError("Group not found");
      groupId = g.id;
    } else if (data.customerGroupPublicId === null) {
      groupId = null;
    }
    const before = publicId
      ? (await db.select({ customerGroupId: coupons.customerGroupId }).from(coupons).where(eq(coupons.publicId, publicId)))[0]
      : undefined;
    const writeValues = groupId === undefined ? values : { ...values, customerGroupId: groupId };

    await (publicId ? couponsService.update(publicId, writeValues) : couponsService.create(writeValues));
    if (groupId != null && groupId !== (before?.customerGroupId ?? null)) {
      await recordCouponGroupAction(groupId, data.code, await currentUserId());
    }
    revalidatePublicSite();
  });
}

export async function setCouponActive(publicId: string, active: boolean): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    // Defense-in-depth: this server action is independently invokable, so reject
    // toggling rep_daily coupons here too (consistent with saveCoupon's guard).
    const [row] = await db
      .select({ kind: coupons.kind })
      .from(coupons)
      .where(eq(coupons.publicId, publicId))
      .limit(1);
    if (!row) throw new ValidationError("Unknown coupon");
    // An issued staff code can be revoked (never revived: a fresh one comes from the allowance).
    if (row.kind === "rep_daily" || (row.kind === "rep_code" && active)) {
      throw new ValidationError("Rep coupons are managed through the rep allowance and cannot be toggled here");
    }
    await couponsService.update(publicId, { active });
    revalidatePublicSite();
  });
}

const policySchema = z.object({
  enabledKinds: z.array(z.enum(couponKind.enumValues)),
  repDaily: z.object({
    enabled: z.boolean(),
    defaultCapPct: z.number().min(0).max(100),
    defaultCapAmount: z.number().min(0),
    defaultDailyUses: z.number().int().min(1).max(99),
    codeValidityHours: z.number().int().min(1).max(720),
    perRep: z.record(
      z.string(),
      z.object({
        capPct: z.number().min(0).max(100).optional(),
        capAmount: z.number().min(0).optional(),
        dailyUses: z.number().int().min(1).max(99).optional(),
        active: z.boolean(),
      }),
    ),
  }),
});

export async function saveDiscountPolicy(policy: unknown): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const data = parseInput(policySchema, policy) as DiscountPolicy;
    // The ceilings / enabled-kinds sections send a full policy snapshot that may carry a
    // stale perRep map. perRep is owned exclusively by setRepCeiling, so keep the server's
    // current perRep and only take enabledKinds + the global repDaily fields from the client,
    // preventing a stale snapshot from clobbering concurrent per-rep overrides.
    const current = await getDiscountPolicy();
    const merged: DiscountPolicy = {
      enabledKinds: data.enabledKinds,
      repDaily: { ...data.repDaily, perRep: current.repDaily.perRep },
    };
    await setDiscountPolicy(merged);
    revalidatePublicSite();
  });
}

const repCeilingSchema = z.object({
  capPct: z.number().min(0).max(100).optional(),
  capAmount: z.number().min(0).optional(),
  dailyUses: z.number().int().min(1).max(99).optional(),
  active: z.boolean(),
});

export async function setRepCeiling(
  repPublicId: string,
  input: { capPct?: number; capAmount?: number; dailyUses?: number; active: boolean },
): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const parsed = parseInput(repCeilingSchema, input);

    // Resolve the rep public_id to its bigint here so no internal id crosses the
    // client boundary, and reject anything that is not an actual sales rep.
    const [rep] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.publicId, repPublicId), activeStaffWhere()))
      .limit(1);
    if (!rep) throw new ValidationError("Unknown staff member");

    // Build the next policy from a shallow clone — never mutate the cached object the
    // getter returns, or a concurrent read could observe the unpersisted change.
    const current = await getDiscountPolicy();
    const perRep = { ...current.repDaily.perRep };
    if (parsed.capPct == null && parsed.capAmount == null && parsed.dailyUses == null && parsed.active) {
      // Fully default (no overrides, allowed) — drop the key so "absent = use default"
      // holds rather than accumulating a redundant override entry.
      delete perRep[repPublicId];
    } else {
      perRep[repPublicId] = {
        ...(parsed.capPct != null ? { capPct: parsed.capPct } : {}),
        ...(parsed.capAmount != null ? { capAmount: parsed.capAmount } : {}),
        ...(parsed.dailyUses != null ? { dailyUses: parsed.dailyUses } : {}),
        active: parsed.active,
      };
    }
    const next: DiscountPolicy = { ...current, repDaily: { ...current.repDaily, perRep } };
    await setDiscountPolicy(next);
  });
}
