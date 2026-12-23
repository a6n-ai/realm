"use client";

import type { ButtonHTMLAttributes, ComponentProps, ComponentType, ReactNode } from "react";
import { Button, Field, Notice, OptionCard, PillToggle, Reason, Segmented, Sheet, Skeleton, Toggle } from "@/components/kit";
import { AddressFields } from "@/components/address/address-fields";
import { CategorySection, ChoiceRow } from "./choice-row";

/** Sheets own every rule and server call; this swaps only primitives, so customer and admin cannot drift. */
export type SheetUi = {
  Shell: ComponentType<{ open: boolean; onClose: () => void; title: string; footer: ReactNode; children: ReactNode }>;
  PrimaryButton: ComponentType<{ pending: boolean; disabled?: boolean; disabledReason?: string; onClick: () => void; children: ReactNode }>;
  SecondaryButton: ComponentType<{ pending?: boolean; onClick: () => void; children: ReactNode }>;
  Notice: ComponentType<{ tone?: "info" | "error"; children: ReactNode }>;
  Reason: ComponentType<{ children: ReactNode }>;
  Loading: ComponentType;
  Segmented: ComponentType<{ label: string; idPrefix: string; value: string | undefined; onChange: (v: string) => void; items: { id: string; label: string }[] }>;
  ChoiceRow: typeof ChoiceRow;
  CategorySection: typeof CategorySection;
  OptionCard: ComponentType<ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }>;
  PillToggle: ComponentType<ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean }>;
  Field: ComponentType<{ label: string; placeholder?: string; maxLength?: number; value: string; error?: string; onChange: (e: { target: { value: string } }) => void }>;
  AddressFields: ComponentType<ComponentProps<typeof AddressFields>>;
  Switch: ComponentType<{ label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }>;
};

export const KIT_UI: SheetUi = {
  Shell: ({ open, onClose, title, footer, children }) => <Sheet open={open} onClose={onClose} title={title} footer={footer}>{children}</Sheet>,
  PrimaryButton: ({ pending, disabled, disabledReason, onClick, children }) => (
    <Button variant="primary" size="lg" className="w-full" pending={pending} disabled={disabled} disabledReason={disabledReason} onClick={onClick}>
      {children}
    </Button>
  ),
  SecondaryButton: ({ pending, onClick, children }) => (
    <Button variant="quiet" pending={pending} onClick={onClick}>
      {children}
    </Button>
  ),
  Notice,
  Reason,
  Loading: () => (
    <div className="grid gap-3" aria-busy="true" aria-label="Loading menu">
      <Skeleton className="h-11 w-full rounded-full" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[72px] w-full rounded-[20px]" />
      ))}
    </div>
  ),
  Segmented: (p) => <Segmented {...p} value={p.value ?? ""} />,
  ChoiceRow,
  CategorySection,
  OptionCard,
  PillToggle,
  Field,
  AddressFields,
  Switch: Toggle,
};

export const useSheetUi = (ui?: Partial<SheetUi>): SheetUi => (ui ? { ...KIT_UI, ...ui } : KIT_UI);
