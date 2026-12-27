"use client";

import { CostingNote } from "./costing-note";
import { round2 } from "@foundry/commons/util/money";
import { useEffect, useId, useState } from "react";
import { CalendarDaysIcon, ChevronDownIcon, CopyIcon, MinusIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { showError, toast } from "@foundry/ui/toast";
import { weekdayKey } from "@foundry/commons";
import { appToday } from "@/lib/dates/start-date";
import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import { BRAND_NAME } from "@/lib/brand";
import { AddressFields } from "@foundry/address/ui";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@foundry/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@foundry/ui/command";
import { RadioGroup, RadioGroupItem } from "@foundry/ui/radio-group";
import { Badge } from "@/components/reui/badge";
import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import { toggleVariants } from "@foundry/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@foundry/ui/tooltip";
import { DateInput } from "@/components/dashboard/date-fields";
import { DeliveryAreaNote } from "@/components/address/delivery-area";
import { ScheduleCard } from "@/components/wizard/schedule-card";
import { discountLine } from "@/components/customer/home/coupons-section";
import { dropOffSummary } from "@/lib/catalog/drop-off";
import { allowedDaysError, dayAllowed, eatingDaysError, onlyOnMessage, type DayOfWeek, WEEK_DAYS } from "@/lib/deliveries/schedule/delivery-days";
import { toggleTrialPick } from "@/lib/trial/schedule";
import type { CheckoutPaymentMethod } from "@/lib/wizard/actions";
import type { useOrderDraft } from "./use-order-draft";
import { type Catalog, startDayOk } from "./order-draft";
import { unitCount } from "@/lib/orders/ordering";
import { CustomerCodeField } from "./customer-code-field";
import { CoinsField } from "./coins-field";
import { OrderPricingBreakdown } from "./order-pricing-breakdown";
import { DropOffToggles } from "./drop-off-toggles";
import { addDaysIso, daysBetween, isoToUtcDate, utcIso } from "@foundry/commons/util/dates";
import { useAppCurrency, useFormatMoney } from "@/components/app-currency";
import { isSubmitEnter } from "@/lib/enter-key";
import { HoverHint } from "@/components/ds/hover-hint";
import { LoadFailed } from "@foundry/ui/load-failed";

export type Draft = ReturnType<typeof useOrderDraft>;

const dayName = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

export function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, hint, error, children }: { label: React.ReactNode; hint?: React.ReactNode; error?: string | null; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-describedby={error ? `${id}-error` : undefined} className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <Label>{label}</Label>
        {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
      </div>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="text-destructive text-xs">{error}</p>}
    </div>
  );
}

function chargeHint(item: { chargeType: "none" | "fixed" | "percent"; chargeValue: number }, fmtMoney: (n: number) => string): string {
  if (item.chargeType === "none" || item.chargeValue === 0) return "Free";
  return item.chargeType === "fixed" ? `+${fmtMoney(item.chargeValue)}` : `+${item.chargeValue}%`;
}

function MealStepper({ label, count, lessLabel, moreLabel, lessDisabled, moreDisabled, onLess, onMore }: {
  label: string; count: number; lessLabel: string; moreLabel: string; lessDisabled: boolean; moreDisabled: boolean; onLess: () => void; onMore: () => void;
}) {
  return (
    <span role="group" aria-label={label} className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon-xs" aria-label={lessLabel} disabled={lessDisabled} onClick={onLess}><MinusIcon /></Button>
      <span className="w-6 text-center text-sm tabular-nums" aria-live="polite">{count}</span>
      <Button type="button" variant="outline" size="icon-xs" aria-label={moreLabel} disabled={moreDisabled} onClick={onMore}><PlusIcon /></Button>
    </span>
  );
}

function MealSchedule({ rows }: { rows: { date: string; units: number }[] }) {
  return (
    <ul className="grid gap-1 text-sm">
      {rows.map((r) => (
        <li key={r.date}>
          {isoToUtcDate(r.date).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · {unitCount(r.units, "meal")}
        </li>
      ))}
    </ul>
  );
}

export function PlanSection({ d, catalog }: { d: Draft; catalog: Catalog }) {
  const fmtMoney = useFormatMoney();
  const [addonPickerOpen, setAddonPickerOpen] = useState(false);
  const { form, planKey, mealSizeId, frequencyKey, eatingDays, startDate, bounds, sizeDays, isTrial, deliveryFrequencies, durations, eligibleAddons, estimateOnly } = d;
  const errors = form.formState.errors;
  const meals = planKey ? catalog.mealSizes.filter((m) => m.diet === planKey) : [];
  function pickPlan(key: string) {
    form.setValue("planKey", key, { shouldDirty: true, shouldValidate: true });
    const next = catalog.mealSizes.filter((m) => m.diet === key);
    if (!next.some((m) => m.id === mealSizeId)) form.setValue("mealSizeId", next[0]?.id ?? "", { shouldDirty: true, shouldValidate: true });
  }

  const mealDays = WEEK_DAYS.filter((x) => d.deliveryDays.includes(x));
  const mealTotal = d.unitsPerDelivery.reduce((a, b) => a + b, 0);
  const mealMin = d.rules?.limits.min ?? 0;
  const mealMax = d.rules?.limits.max ?? 0;
  const deliveryDays = (deliveryFrequencies.find((f) => f.key === frequencyKey)?.weekdays ?? []) as DayOfWeek[];
  const enough = eatingDays.length >= bounds.min;
  const eatingError = enough ? (eatingDaysError(deliveryDays, eatingDays, bounds) ?? allowedDaysError(eatingDays, sizeDays)) : `Pick ${bounds.min} to ${bounds.max} eating days a week.`;

  // The next three days this plan can start (cutoff, renewal, trial and weekend rules all apply),
  // named Today/Tomorrow/Day after when they are, else by date. A fixed "today/tomorrow" set would be
  // all-disabled from Friday to Sunday.
  const calendarToday = utcIso(appToday(catalog.timezone));
  const relative = ["Today", "Tomorrow", "Day after"];
  const quickStarts: { iso: string; label: string }[] = [];
  for (let n = 0, day = isoToUtcDate(d.minStart); n < 21 && quickStarts.length < 3; n++, day.setUTCDate(day.getUTCDate() + 1)) {
    const weekday = weekdayKey(day) as DayOfWeek;
    const startable = startDayOk(weekday, { quantity: d.quantity, trial: isTrial, trialWeekdays: d.trialWeekdays, deliveryWeekdays: d.deliveryDays });
    if (!startable) continue;
    const iso = utcIso(day);
    const offset = daysBetween(calendarToday, iso);
    const label = relative[offset] ?? day.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    quickStarts.push({ iso, label });
  }

  return (
        <Section title="Plan" hint={isTrial ? `${d.quantity ? "A meal trial is one delivery on its start date" : d.multiDayTrial ? "Pick the days the trial arrives" : "A one-day trial arrives on its start date"}${d.trialFrequencyName ? ` · ${d.trialFrequencyName}` : ""}.` : undefined}>
          <Field label="Diet">
            <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="flex-wrap" value={planKey} onValueChange={(v) => v && pickPlan(v)}>
              {catalog.plans.map((p) => <ToggleGroupItem key={p.key} value={p.key}>{p.name}</ToggleGroupItem>)}
            </ToggleGroup>
          </Field>
          {planKey && (
            <Field label="Meal size" error={meals.length === 0 ? "No meal sizes for this plan." : null}>
              {/* Equal cells keep the grid even; long names are cut and shown in full on hover. */}
              <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="grid w-full grid-cols-3" value={mealSizeId}
                onValueChange={(v) => v && form.setValue("mealSizeId", v, { shouldDirty: true, shouldValidate: true })}>
                {meals.map((m) => {
                  const label = m.trial ? `${m.name} · Trial` : m.name;
                  return (
                    <Tooltip key={m.id} delay={300}>
                      <TooltipTrigger render={<ToggleGroupItem value={m.id} aria-label={label} />}>
                        <span className="truncate">{label}</span>
                      </TooltipTrigger>
                      <TooltipContent>{label}</TooltipContent>
                    </Tooltip>
                  );
                })}
              </ToggleGroup>
            </Field>
          )}
          {eligibleAddons.length > 0 && (
            <Field label="Add-ons">
              <div className="flex flex-wrap items-center gap-2">
                {/* Searchable list: production menus have many add-ons. Picked ones leave the list and line up beside the button. */}
                <Popover open={addonPickerOpen} onOpenChange={setAddonPickerOpen}>
                  <PopoverTrigger render={<Button type="button" variant="outline" disabled={eligibleAddons.every((a) => d.qtyFor(a.key) > 0)} />}>
                    <PlusIcon /> Add-on
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64 p-0">
                    <Command>
                      <CommandInput placeholder="Find an add-on…" />
                      <CommandEmpty>No add-ons.</CommandEmpty>
                      <CommandList>
                        <CommandGroup>
                          {eligibleAddons.filter((a) => d.qtyFor(a.key) === 0).map((a) => (
                            <CommandItem key={a.key} value={a.name} onSelect={() => { d.setAddonQty(a.key, 1); setAddonPickerOpen(false); }}>
                              <span className="flex-1">{a.name}</span>
                              <span className="text-muted-foreground tabular-nums">{fmtMoney(a.pricePerTiffin)}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {eligibleAddons.filter((a) => d.qtyFor(a.key) > 0).map((a) => {
                  const qty = d.qtyFor(a.key);
                  return (
                    // Same box as a selected ToggleGroup pill, so picked add-ons read as choices, not tags.
                    <HoverHint key={a.key} text={a.portion}>
                    <span role="group" aria-label={`${a.name} quantity`} data-pressed className={toggleVariants({ variant: "outline", className: "gap-1 pr-1" })}>
                      {a.name}
                      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove one ${a.name}`} onClick={() => d.setAddonQty(a.key, qty - 1)}>{qty > 1 ? <MinusIcon /> : <XIcon />}</Button>
                      <span className="w-3 text-center tabular-nums" aria-live="polite">{qty}</span>
                      <Button type="button" variant="ghost" size="icon-xs" aria-label={`Add one ${a.name}`} disabled={qty >= a.maxQty} onClick={() => d.setAddonQty(a.key, qty + 1)}><PlusIcon /></Button>
                    </span>
                    </HoverHint>
                  );
                })}
              </div>
            </Field>
          )}
          {!isTrial && (
            <Field label="Duration">
              {/* One row, equal cells: each length shows what it saves, so staff can upsell a longer plan. */}
              <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="w-full" value={String(form.watch("durationWeeks"))}
                onValueChange={(v) => v && form.setValue("durationWeeks", Number(v), { shouldDirty: true, shouldValidate: true })}>
                {durations.map((x) => {
                  const pct = d.quantity ? 0 : x.savePctByCategory?.[d.rules?.key ?? "tiffin"] ?? x.savePct;
                  return (
                    <ToggleGroupItem key={x.weeks} value={String(x.weeks)} className="min-w-0 flex-1 gap-1 px-2 tabular-nums">
                      {x.weeks} wk
                      {!!pct && <span className="text-primary text-xs">−{pct}%</span>}
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
            </Field>
          )}
          {!estimateOnly && <Field label="Start date" error={errors.startDate?.message}>
            <div className="flex flex-wrap items-center gap-2">
              <DateInput min={d.minStart} value={startDate} onChange={(v) => form.setValue("startDate", v, { shouldDirty: true, shouldValidate: true })} className="min-w-0 flex-1" />
              <ToggleGroup type="single" variant="outline" size="default" spacing={2} value={startDate}
                onValueChange={(v) => v && form.setValue("startDate", v, { shouldDirty: true, shouldValidate: true })}>
                {quickStarts.map((q) => (
                  <ToggleGroupItem key={q.iso} value={q.iso}>
                    {q.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            {d.renewalBound && (
              <p className="text-muted-foreground text-xs text-pretty">
                Renewal: current plan runs through {addDaysIso(d.renewFrom!, -1)}. The new plan starts on or after{" "}
                <button type="button" className="text-primary font-medium underline-offset-2 hover:underline" onClick={() => form.setValue("startDate", d.renewalStart!, { shouldDirty: true, shouldValidate: true })}>
                  {d.renewalStart}
                </button>.
              </p>
            )}
          </Field>}

          {isTrial ? (
            <>
              {d.trialOpen && d.multiDayTrial && (
                <Field label="Trial days" hint={`${d.pickedDays.length} of ${d.trialMax} days`}>
                  <ToggleGroup type="multiple" variant="outline" size="default" spacing={1} className="w-full" value={d.pickedDays}
                    onValueChange={(next) => {
                      const changed = WEEK_DAYS.find((x) => next.includes(x) !== d.pickedDays.includes(x));
                      if (changed) d.setPickedDays((prev) => toggleTrialPick(prev, changed, d.trialWeekdays, d.trialMax) as DayOfWeek[]);
                    }}>
                    {WEEK_DAYS.map((x) => (
                      <ToggleGroupItem key={x} value={x} className="flex-1" disabled={!d.pickedDays.includes(x) && (!d.trialWeekdays.includes(x) || d.pickedDays.length >= d.trialMax)}>{dayName(x)}</ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>
              )}
              {d.trialOpen && d.quantity && (
                <Field label="Trial meals" hint={`${d.trialMealMin} to ${d.trialMealMax}`}>
                  <MealStepper label="Trial meals" count={d.trialMeals} lessLabel="One meal less" moreLabel="One meal more"
                    lessDisabled={d.trialMeals <= d.trialMealMin} moreDisabled={d.trialMeals >= d.trialMealMax}
                    onLess={() => d.setTrialMeals(d.trialMeals - 1)} onMore={() => d.setTrialMeals(d.trialMeals + 1)} />
                </Field>
              )}
              {!(d.trialOpen && startDate && d.trialStartOk) && (
                <p className={`text-xs text-pretty ${d.trialOpen && startDate ? "text-destructive" : "text-muted-foreground"}`}>
                  {!d.trialOpen
                    ? "Set a max and send days on Meal sizes → Trial before creating a trial order."
                    : !startDate
                      ? `Trials go out ${d.trialWeekdays.map(dayName).join(", ")}. Pick a start date.`
                      : `Start on ${(d.multiDayTrial ? d.pickedDays : d.trialWeekdays).map(dayName).join(" or ")}.`}
                </p>
              )}
            </>
          ) : (
            <>
              <Field label="Delivery days">
                <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="flex-wrap" value={frequencyKey}
                  onValueChange={(v) => v && form.setValue("frequencyKey", v, { shouldDirty: true, shouldValidate: true })}>
                  {deliveryFrequencies.map((f) => (
                    <HoverHint key={f.key} text={(f.weekdays ?? []).map(dayName).join(" · ")}>
                      <ToggleGroupItem value={f.key}>
                        {f.name}
                        {!d.quantity && !!f.savePct && <span className="text-primary text-xs tabular-nums">{f.tiered ? "Up to" : "Save"} {f.savePct}%</span>}
                      </ToggleGroupItem>
                    </HoverHint>
                  ))}
                </ToggleGroup>
              </Field>
              {d.quantity ? (
                <>
                  <Field label="Meals a week" hint={`${unitCount(mealTotal, "meal")} a week · ${mealMin} to ${mealMax}`} error={d.splitProblem}>
                    <MealStepper label="Meals a week" count={mealTotal} lessLabel="One meal less" moreLabel="One meal more"
                      lessDisabled={mealTotal <= Math.max(mealMin, mealDays.length)} moreDisabled={mealTotal >= mealMax}
                      onLess={() => d.setMealsPerWeek(mealTotal - 1)} onMore={() => d.setMealsPerWeek(mealTotal + 1)} />
                  </Field>
                  {mealDays.length === 2 && (
                    <Field label="Split" hint="Each delivery at least 1">
                      <div className="grid gap-2">
                        {mealDays.map((day, i) => {
                          const other = 1 - i;
                          return (
                            <div key={day} className="flex items-center justify-between gap-3">
                              <span className="text-sm">{dayName(day)}</span>
                              <MealStepper label={`${dayName(day)} meals`} count={d.unitsPerDelivery[i] ?? 0} lessLabel={`One meal less on ${dayName(day)}`} moreLabel={`One meal more on ${dayName(day)}`}
                                lessDisabled={(d.unitsPerDelivery[i] ?? 0) <= 1} moreDisabled={(d.unitsPerDelivery[other] ?? 0) <= 1}
                                onLess={() => d.moveMealBetween(i, other)} onMore={() => d.moveMealBetween(other, i)} />
                            </div>
                          );
                        })}
                      </div>
                    </Field>
                  )}
                </>
              ) : (
                <Field
                  label="Eating days"
                  hint={`${eatingDays.length} ${eatingDays.length === 1 ? "tiffin" : "tiffins"} a week · ${bounds.min} to ${bounds.max}`}
                  error={eatingError}
                >
                  <ToggleGroup type="multiple" variant="outline" size="default" spacing={1} className="w-full" value={eatingDays}
                    onValueChange={(next) => {
                      const changed = WEEK_DAYS.find((x) => next.includes(x) !== eatingDays.includes(x));
                      if (changed) d.toggleEating(changed);
                    }}>
                    {WEEK_DAYS.map((x) => (
                      <ToggleGroupItem key={x} value={x} className="flex-1" disabled={!eatingDays.includes(x) && (eatingDays.length >= bounds.max || !dayAllowed(x, sizeDays))}>{dayName(x)}</ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  {sizeDays?.length ? <p className="text-muted-foreground text-xs">{onlyOnMessage(sizeDays)}.</p> : null}
                </Field>
              )}
            </>
          )}

          {d.mealSchedule ? (
            <Collapsible>
              <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="justify-self-start" />}>
                <CalendarDaysIcon /> {d.mealSchedule.length} {d.mealSchedule.length === 1 ? "delivery" : "deliveries"} · show calendar
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <MealSchedule rows={d.mealSchedule} />
              </CollapsibleContent>
            </Collapsible>
          ) : d.schedule && (
            <Collapsible>
              <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="justify-self-start" />}>
                  <CalendarDaysIcon /> {d.schedule.trips.length} {d.schedule.trips.length === 1 ? "delivery" : "deliveries"} · show calendar
                </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <ScheduleCard trips={d.schedule.trips} shifted={d.schedule.shifted} planType={d.schedule.planType} />
              </CollapsibleContent>
            </Collapsible>
          )}
        </Section>
  );
}

export function DeliverySection({ d }: { d: Draft }) {
  const fmtMoney = useFormatMoney();
  const { form, estimateOnly, customerCtx, deliveryOptions, addressLine, city, postalCode, submitting } = d;
  const errors = form.formState.errors;
  const savedAddress = d.addressPublicId != null;
  const addressTags = deliveryOptions?.deliveryCharges?.addressTags ?? [];
  const tagName = addressTags.find((t) => t.id === d.addressTagId)?.name;
  const extrasSummary = [tagName, dropOffSummary(d.dropOffs, d.dropOff), !estimateOnly && d.notes.trim() && `"${d.notes.trim().slice(0, 30)}"`].filter(Boolean).join(" · ") || "None set";

  return (
        <Section title={estimateOnly ? "Delivery" : "Address"}>
          {!estimateOnly && customerCtx.addresses.length > 0 && (
            <RadioGroup value={d.addressPublicId ?? "new"} onValueChange={(v) => d.pickSavedAddress(v === "new" ? null : v)} aria-label="Saved addresses">
              {customerCtx.addresses.map((a) => (
                <Label key={a.publicId} className="flex items-start gap-2 rounded-lg border p-2.5 font-normal">
                  <RadioGroupItem value={a.publicId} className="mt-0.5" />
                  <span className="grid gap-0.5 text-sm">
                    <span className="font-medium">{a.label}{a.isDefault ? <span className="text-muted-foreground font-normal"> · Default</span> : null}</span>
                    <span className="text-muted-foreground text-xs">{[a.addressUnit, a.addressLine, a.city, a.postalCode].filter(Boolean).join(", ")}</span>
                  </span>
                </Label>
              ))}
              <Label className="flex items-center gap-2 rounded-lg border p-2.5 font-normal">
                <RadioGroupItem value="new" />
                <span className="text-sm font-medium">New address</span>
              </Label>
            </RadioGroup>
          )}
          {/* A picked saved address is shown in its card above; the fields are only for typing a new one. */}
          {!savedAddress && <fieldset className="grid gap-2">
            <AddressFields
              idPrefix="order"
              fields={estimateOnly ? ["postalCode"] : ["addressLine", "city", "postalCode"]}
              values={{ addressLine, city, postalCode }}
              onChange={(patch) => {
                for (const key of ["addressLine", "city", "postalCode"] as const) {
                  if (patch[key] !== undefined) form.setValue(key, patch[key], { shouldDirty: true, shouldValidate: true });
                }
              }}
              errors={{ addressLine: errors.addressLine?.message, city: errors.city?.message, postalCode: errors.postalCode?.message }}
              resolveUrl="/api/address/resolve"
            />
          </fieldset>}
          <DeliveryAreaNote area={d.deliveryArea} />
          <Collapsible className="grid gap-3">
            <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="justify-between" />}>
                <span>Delivery extras <span className="text-muted-foreground font-normal">· {extrasSummary}</span></span>
                <ChevronDownIcon />
              </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-3">
              {addressTags.length > 0 && (
                <Field label="Address type">
                  <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="flex-wrap" value={d.addressTagId ?? ""} onValueChange={(v) => d.setAddressTagId(v || null)}>
                    {addressTags.map((t) => (
                      <ToggleGroupItem key={t.id} value={t.id}>{t.name}<span className="text-muted-foreground text-xs">{chargeHint(t, fmtMoney)}</span></ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>
              )}
              <DropOffToggles catalog={d.dropOffs} value={d.dropOff} onChange={d.setDropOff} disabled={submitting} />
              {!estimateOnly && <Field label="Delivery notes" hint={savedAddress ? "For this plan only" : undefined}>
                <Textarea value={d.notes} onChange={(e) => d.setNotes(e.target.value)} disabled={submitting} placeholder="Buzzer code, leave at door, call on arrival…" rows={2} maxLength={500} />
              </Field>}
            </CollapsibleContent>
          </Collapsible>
        </Section>
  );
}

export function PaymentSection({ d, customerName, extra }: { d: Draft; customerName: string; extra?: React.ReactNode }) {
  const fmtMoney = useFormatMoney();
  const { shownPreview } = d;
  const selectedMethod = d.paymentMethods.find((m) => m.id === d.paymentMethodId);
  // Staff paste this into WhatsApp/SMS; the order code isn't known until create.
  async function copyPaymentDetails(m: CheckoutPaymentMethod) {
    const amount = shownPreview ? `${fmtMoney(shownPreview.total)}` : "the order total";
    const lines = [
      `Hi ${customerName.split(" ")[0] || "there"}, your ${BRAND_NAME} order total is ${amount}.`,
      m.id === "etransfer"
        ? `Please send an Interac e-Transfer of ${amount}${m.payeeHandle ? ` to ${m.payeeHandle}` : ""} with your name in the message, and share the screenshot with us.`
        : `Payment method: ${m.label}${m.payeeHandle ? ` (${m.payeeHandle})` : ""}.`,
      m.instructions?.trim() || null,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success("Payment details copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  return (
        <Section title="Payment">
          {d.realPayments ? (
            <>
              <ToggleGroup type="single" variant="outline" size="default" spacing={2} className="flex-wrap" value={d.paymentMethodId ?? ""} onValueChange={(v) => v && d.setPaymentMethodId(v)}>
                {d.paymentMethods.map((m) => <ToggleGroupItem key={m.id} value={m.id}>{m.label}</ToggleGroupItem>)}
              </ToggleGroup>
              {selectedMethod && (
                // One line per method: who to pay and a copy button. The full instructions travel in the copied text.
                selectedMethod.payeeHandle || selectedMethod.instructions?.trim() ? (
                  <div className="flex items-center justify-between gap-2">
                    <HoverHint text={selectedMethod.instructions}>
                      <p className="text-muted-foreground min-w-0 truncate text-xs">
                        {selectedMethod.payeeHandle ? <>Send to <span className="text-foreground font-medium">{selectedMethod.payeeHandle}</span></> : selectedMethod.instructions}
                      </p>
                    </HoverHint>
                    <Button type="button" variant="outline" size="sm" onClick={() => void copyPaymentDetails(selectedMethod)}>
                      <CopyIcon /> Copy details
                    </Button>
                  </div>
                ) : (
                  <p className="text-muted-foreground text-xs text-pretty">Copy or email the {selectedMethod.label.toLowerCase()} payment link after Create order.</p>
                )
              )}
              {extra}
            </>
          ) : (
            <p className="text-muted-foreground text-sm">Simulated. No real payment methods enabled.</p>
          )}
        </Section>
  );
}

export function DiscountsSection({ d, customerLabel }: { d: Draft; customerLabel: string }) {
  const fmtMoney = useFormatMoney();
  const currency = useAppCurrency();
  const { coupons, couponCodes, repInfo, discount, shownPreview } = d;
  const discountCount = (coupons?.applied.length ?? 0) + (discount > 0 ? 1 : 0) + ((d.coinPreview?.used ?? 0) > 0 ? 1 : 0);
  const savedTotal = (shownPreview?.adjustments ?? []).reduce((sum, a) => sum + a.amount, 0);

  return (
        <Collapsible className="grid gap-3">
          <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" className="justify-between" />}>
              <span className="flex items-center gap-2">
                Discounts
                {discountCount > 0 && <Badge variant="success-light">{discountCount}</Badge>}
                {savedTotal > 0 && <span className="text-muted-foreground font-normal tabular-nums">−{fmtMoney(savedTotal)}</span>}
              </span>
              <ChevronDownIcon />
            </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="couponCode">Coupon</Label>
              {coupons?.applied.map((c) => (
                <div key={c.code} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
                  <span><span className="font-medium tabular-nums">{c.code}</span> <span className="text-muted-foreground">{c.auto ? "Applied automatically" : c.name}</span></span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">−{fmtMoney(c.amount)}</span>
                    {!c.auto && <Button type="button" variant="ghost" size="sm" onClick={() => d.removeCoupon(c.code)}>Remove</Button>}
                  </span>
                </div>
              ))}
              <div className="flex gap-2">
                <Input id="couponCode" value={d.couponInput} placeholder="Enter code" onChange={(e) => d.setCouponInput(e.target.value.toUpperCase())}
                  // Enter would otherwise submit the order.
                  onKeyDown={(e) => { if (isSubmitEnter(e)) { e.preventDefault(); if (d.couponInput.trim()) d.applyCoupon(d.couponInput); } }} />
                <Button type="button" variant="outline" disabled={!d.couponInput.trim()} onClick={() => d.applyCoupon(d.couponInput)}>Apply</Button>
              </div>
              {coupons && couponCodes.filter((code) => !coupons.applied.some((c) => c.code.toUpperCase() === code)).map((code) => {
                const why = coupons.codeErrors.find((e) => e.code === code)?.error ?? coupons.notApplied.find((n) => n.code.toUpperCase() === code)?.reason ?? "Not applied";
                return <RefusedCoupon key={code} code={code} why={why} onRemove={() => d.removeCoupon(code)} />;
              })}
              {coupons?.error && <LoadFailed message={coupons.error} />}
              {coupons && coupons.applied.length === 0 && !coupons.available.some((c) => !couponCodes.includes(c.code.toUpperCase())) && (
                <p className="text-muted-foreground text-xs">No coupons for this customer.</p>
              )}
              {coupons && coupons.available.some((c) => !couponCodes.includes(c.code.toUpperCase())) && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-xs">Available</span>
                  {coupons.available.filter((c) => !couponCodes.includes(c.code.toUpperCase())).length > 1 && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => d.applyAllCoupons(coupons.available.map((c) => c.code))}>Apply all applicable</Button>
                  )}
                  {coupons.available.filter((c) => !couponCodes.includes(c.code.toUpperCase())).map((c) => (
                    <HoverHint key={c.code} text={c.name}>
                      <Button type="button" variant="outline" size="sm" onClick={() => d.applyCoupon(c.code)}>
                        <span className="tabular-nums">{c.code}</span> · {discountLine(c, currency)}
                      </Button>
                    </HoverHint>
                  ))}
                </div>
              )}
            </div>

            {/* Only a matched customer has a wallet; a new customer gets no coins row. */}
            {d.coinPreview && <CoinsField onOrder coins={d.coinPreview} setCoins={d.setCoinsWanted} />}

            <CustomerCodeField onOrder subtotal={d.subtotal} maxStaffDiscount={d.maxStaffDiscount} apply={d.applyStaffCode} note={`New order: ${customerLabel}`} />
            {d.subtotal > 0 ? <CostingNote costing={d.costing} /> : null}

            {repInfo && !(repInfo.available === false && repInfo.reason === "disabled") && (
              repInfo.available ? (
                <div className="grid gap-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">{repInfo.name} <span className="tabular-nums">({repInfo.code})</span></span>
                    <span className="text-muted-foreground text-xs">Up to {repInfo.capPct}% or {fmtMoney(repInfo.capAmount)}, whichever is lower</span>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="grid flex-1 gap-1.5">
                      <Label htmlFor="repDiscount">Discount amount</Label>
                      <Input id="repDiscount" type="number" inputMode="decimal" min={0} max={d.ceiling} step={0.01} value={discount ? String(discount) : ""}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          d.setDiscount(Number.isFinite(n) ? Math.max(0, Math.min(round2(n), d.ceiling)) : 0);
                        }} />
                    </div>
                    <Button type="button" variant="outline" onClick={() => d.setDiscount(d.ceiling)} disabled={d.ceiling <= 0}>Max</Button>
                    {discount > 0 && <Button type="button" variant="ghost" onClick={() => d.setDiscount(0)}>Clear</Button>}
                  </div>
                  <p className="text-muted-foreground text-xs tabular-nums">Ceiling for this order: {fmtMoney(d.ceiling)}</p>
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">
                  {repInfo.reason === "used" ? "Today's coupon was already used." : repInfo.reason === "expired" ? "Today's coupon has expired." : "No discount available today."}
                </p>
              )
            )}
          </CollapsibleContent>
        </Collapsible>
  );
}

/** A coupon the server refused: a toast once, and a line with Remove while the code is still on the order. */
export function RefusedCoupon({ code, why, onRemove }: { code: string; why: string; onRemove: () => void }) {
  useEffect(() => showError(`${code}: ${why}`), [code, why]);
  return (
    <p className="text-muted-foreground flex items-center justify-between gap-2 text-sm">
      <span><span className="tabular-nums">{code}</span>: {why}</span>
      <Button type="button" variant="ghost" size="sm" onClick={onRemove}>Remove</Button>
    </p>
  );
}

export function PriceSection({ d, currency }: { d: Draft; currency: string }) {
  const { shownPreview, previewError, mealSizeId } = d;
  return (
        <Section title="Price">
          {shownPreview ? (
            <OrderPricingBreakdown result={shownPreview} currency={currency} />
          ) : (
            <p className="text-muted-foreground text-sm">Pick a diet and meal size to see the price.</p>
          )}
          {!shownPreview && previewError && mealSizeId && <LoadFailed message={previewError} />}
        </Section>
  );
}

type RunningPlan = { publicId: string; deploymentId: string; mealSize: string; status: string; startDate: string; lastDay: string; tiffinCount: number };

/** A customer's running plans as pills: tapping one starts the new order from it (meal, schedule, add-ons, address). */
export function RunningPlansField({ plans, selectedId, busyId, onPick }: { plans: RunningPlan[]; selectedId: string | null; busyId: string | null; onPick: (p: RunningPlan) => void }) {
  if (plans.length === 0) return null;
  return (
    <Field label="Running plans" hint="Tap one to renew it">
      <div className="flex flex-wrap gap-2">
        {plans.map((p) => (
          <Tooltip key={p.publicId} delay={300}>
            <TooltipTrigger render={
              <button
                type="button"
                disabled={busyId != null}
                data-state={selectedId === p.publicId ? "on" : "off"}
                onClick={() => onPick(p)}
                className={toggleVariants({ variant: "outline", className: "max-w-full" })}
              />
            }>
              <RefreshCwIcon className={busyId === p.publicId ? "animate-spin" : undefined} />
              <span className="flex min-w-0 items-center gap-1">
                <span className="tabular-nums">{p.deploymentId}</span>
                <span className="text-muted-foreground truncate font-normal">· ends {p.lastDay}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>{p.mealSize} · <span className="capitalize">{p.status}</span> · {p.startDate} to {p.lastDay} · {p.tiffinCount} tiffins</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </Field>
  );
}
