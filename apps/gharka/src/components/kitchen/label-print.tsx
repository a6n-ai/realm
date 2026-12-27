import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { MenuSub, MenuSubContent, MenuSubTrigger } from "@foundry/ui/admin/dots-menu";
import { Menu, MenuButton, MenuContainer, MenuDivider, MenuItem } from "@foundry/ui/admin/menu";
import { Modal, ModalActions, ModalBody, ModalHeader, ModalTitle } from "@foundry/ui/admin/modal";
import { DownloadIcon, PrinterIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { renderSVG } from "uqr";

/** One order's day, as the labels page builds it. */
export type LabelPack = {
  orderId: string;
  customerName: string | null;
  phone: string | null;
  address: string | null;
  area: string | null;
  emirate: string | null;
  planName: string;
  sizeName: string;
  dietary: string | null;
  notes: string | null;
  items: { category: string; label: string; code: string; dish: string; grams: number }[];
};

export type Sheet = { name: string; rows: Record<string, string | number>[] };

type Target = "box" | "bag" | "menu";
type Format = { id: string; label: string; page: string; across: number; height: string };

// Roll printers take one label per page; A4 sheets tile them.
const FORMATS: Record<Target, Format[]> = {
  box: [
    { id: "70x99", label: "Label printer 70x99", page: "70mm 99mm", across: 1, height: "99mm" },
    { id: "a4", label: "Printer (A4 format)", page: "A4", across: 3, height: "70mm" },
  ],
  bag: [
    { id: "90x60", label: "Label printer 90x60", page: "90mm 60mm", across: 1, height: "60mm" },
    { id: "a4", label: "Printer (A4 format)", page: "A4", across: 2, height: "55mm" },
  ],
  menu: [{ id: "a4", label: "Printer (A4 format)", page: "A4", across: 1, height: "138mm" }],
};

const TARGET_LABEL: Record<Target, string> = { box: "Labels on box", bag: "Labels on bag", menu: "Menu" };

export type LabelField = Field;
type Field = "qr" | "customer" | "plan" | "area" | "address" | "phone" | "dishes" | "grams" | "dietary" | "notes" | "date";
const FIELD_LABEL: Record<Field, string> = {
  qr: "QR code (opens the customer's order)",
  customer: "Customer name",
  plan: "Meal plan and size",
  area: "Area",
  address: "Address",
  phone: "Phone",
  dishes: "Dishes (codes on bag labels)",
  grams: "Grams",
  dietary: "Exclusions",
  notes: "Notes",
  date: "Date",
};
const FIELDS: Record<Target, Field[]> = {
  box: ["qr", "customer", "plan", "dishes", "grams", "dietary", "date"],
  bag: ["qr", "customer", "plan", "area", "address", "phone", "dishes", "dietary", "notes", "date"],
  menu: ["qr", "customer", "plan", "dishes", "grams", "dietary", "date"],
};
const DEFAULT_FIELDS: Record<Target, Field[]> = {
  box: ["qr", "customer", "dishes", "grams", "dietary", "date"],
  bag: ["qr", "customer", "plan", "area", "address", "phone", "dishes", "dietary", "notes", "date"],
  menu: ["qr", "customer", "plan", "dishes", "dietary", "date"],
};
const fieldsKey = (t: Target) => `gharka.labels.${t}.fields.v2`;

// Per device, like the packing columns: each station's printer keeps its own label layout.
function readFields(t: Target): Field[] {
  if (typeof window === "undefined") return DEFAULT_FIELDS[t];
  try {
    const saved = JSON.parse(window.localStorage.getItem(fieldsKey(t)) ?? "null");
    return Array.isArray(saved) ? saved.filter((f): f is Field => FIELDS[t].includes(f)) : DEFAULT_FIELDS[t];
  } catch {
    return DEFAULT_FIELDS[t];
  }
}

const FIELDS_CHANGED = "gharka:label-fields";

/** The saved fields for a target; re-reads when Configure labels saves on this device. */
export function useLabelFields(t: Target): Field[] {
  const [fields, setFields] = useState<Field[]>(() => readFields(t));
  useEffect(() => {
    const sync = () => setFields(readFields(t));
    window.addEventListener(FIELDS_CHANGED, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(FIELDS_CHANGED, sync);
      window.removeEventListener("storage", sync);
    };
  }, [t]);
  return fields;
}

/** "Breakfast, Lunch, 2x Snack": repeats counted, first-seen order kept. */
export function counted(values: string[]) {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([v, c]) => (c > 1 ? `${c}x ${v}` : v)).join(", ");
}
const shortId = (id: string) => id.slice(-8).toUpperCase();

// The customer's own plan page on this (app) host; it shows the order only to the account that placed it.
const orderUrl = (orderId: string) => `${window.location.origin}/deliveries/${encodeURIComponent(orderId)}`;
function Qr({ orderId, size }: { orderId: string; size: string }) {
  return <div aria-label="Order QR code" className="shrink-0 [&>svg]:size-full" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: renderSVG(orderUrl(orderId), { border: 1 }) }} />;
}

const sizeOf = (p: LabelPack) => [p.planName, p.sizeName].filter(Boolean).join(" · ");
const placeOf = (p: LabelPack) => [p.area, p.emirate].filter(Boolean).join(", ");

/** Box labels: one per dish, since each dish goes in its own box. */
function boxRows(packs: LabelPack[], date: string) {
  return packs.flatMap((p) =>
    p.items.map((i) => ({ Customer: p.customerName ?? "", Plan: sizeOf(p), Meal: i.label, Code: i.code, Dish: i.dish, Grams: i.grams, Exclusions: p.dietary ?? "", Date: date })),
  );
}
function bagRows(packs: LabelPack[], date: string) {
  return packs.map((p) => ({
    Customer: p.customerName ?? "",
    Phone: p.phone ?? "",
    Plan: sizeOf(p),
    Area: placeOf(p),
    Address: p.address ?? "",
    "Meal types": counted(p.items.map((i) => i.label)),
    Codes: counted(p.items.map((i) => i.code)),
    Meals: p.items.map((i) => `${i.label}: ${i.dish}`).join("; "),
    Exclusions: p.dietary ?? "",
    Notes: p.notes ?? "",
    Date: date,
  }));
}

export async function downloadXlsx(file: string, sheets: Sheet[]) {
  // Loaded on click: the sheet library is large and only the export needs it.
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(s.rows), s.name.slice(0, 31));
  XLSX.writeFile(book, file);
}

export function downloadCsv(file: string, rows: Record<string, string | number>[]) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    // Names and notes come from customers: a leading = + - @ would run as a formula in Excel.
    const raw = String(v ?? "");
    const t = typeof v === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  const text = [cols.map(esc).join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
  // BOM so Excel reads Arabic and other non-Latin names correctly.
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: file });
  a.click();
  URL.revokeObjectURL(url);
}

type Job = { target: Target; format: Format };

export function PrintLabelsMenu({ packs, date }: { packs: LabelPack[]; date: string }) {
  const [job, setJob] = useState<Job | null>(null);
  const [configuring, setConfiguring] = useState<Target | null>(null);
  const exportRows = (t: Target) => void downloadXlsx(`${t}-labels-${date}.xlsx`, [{ name: TARGET_LABEL[t], rows: t === "box" ? boxRows(packs, date) : bagRows(packs, date) }]);
  return (
    <>
      <MenuContainer position="bottom-end">
        <MenuButton className="print:hidden" prefix={<PrinterIcon />} showChevron disabled={!packs.length}>
          Print labels
        </MenuButton>
        <Menu width={200}>
          {(Object.keys(FORMATS) as Target[]).map((t) => (
            <MenuSub key={t}>
              <MenuSubTrigger>{TARGET_LABEL[t]}</MenuSubTrigger>
              <MenuSubContent>
                {FORMATS[t].map((f) => (
                  <MenuItem key={f.id} onClick={() => setJob({ target: t, format: f })}>
                    {f.label}
                  </MenuItem>
                ))}
                {t === "menu" ? null : <MenuItem onClick={() => exportRows(t)}>Export to XLS</MenuItem>}
                <MenuDivider />
                <MenuItem onClick={() => setConfiguring(t)}>Configure labels</MenuItem>
              </MenuSubContent>
            </MenuSub>
          ))}
        </Menu>
      </MenuContainer>
      {configuring ? <ConfigureLabels target={configuring} onClose={() => setConfiguring(null)} /> : null}
      {job ? <PrintJob job={job} packs={packs} date={date} onDone={() => setJob(null)} /> : null}
    </>
  );
}

function ConfigureLabels({ target, onClose }: { target: Target; onClose: () => void }) {
  const [fields, setFields] = useState<Field[]>(() => readFields(target));
  const toggle = (f: Field) => setFields((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));
  const save = () => {
    window.localStorage.setItem(fieldsKey(target), JSON.stringify(fields));
    window.dispatchEvent(new Event(FIELDS_CHANGED));
    onClose();
  };
  return (
    <Modal open onOpenChange={(open) => (open ? null : onClose())}>
      <ModalBody>
        <ModalHeader>
          <ModalTitle>Configure labels: {TARGET_LABEL[target]}</ModalTitle>
        </ModalHeader>
        <p className="text-sm text-muted-foreground">Saved on this device. Pick what each label shows.</p>
        <div className="grid gap-2 pt-2">
          {FIELDS[target].map((f) => (
            <Checkbox key={f} checked={fields.includes(f)} onChange={() => toggle(f)}>
              {FIELD_LABEL[f]}
            </Checkbox>
          ))}
        </div>
      </ModalBody>
      <ModalActions>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save}>Save</Button>
      </ModalActions>
    </Modal>
  );
}

/**
 * Renders the labels into a print-only sheet at the end of <body>, hides the rest of the page
 * while printing, prints, and cleans up. The page size comes from the chosen printer format.
 */
function PrintJob({ job, packs, date, onDone }: { job: Job; packs: LabelPack[]; date: string; onDone: () => void }) {
  const fields = readFields(job.target);
  const has = (f: Field) => fields.includes(f);
  useEffect(() => {
    document.body.classList.add("printing-labels");
    const done = () => {
      document.body.classList.remove("printing-labels");
      onDone();
    };
    window.addEventListener("afterprint", done, { once: true });
    // Wait a frame so the portal is in the DOM before the print dialog snapshots it.
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("printing-labels");
    };
  }, [onDone]);

  const { format } = job;
  const meta = (p: LabelPack) => (
    <>
      {has("dietary") && p.dietary ? <p className="font-medium">Exclusions: {p.dietary}</p> : null}
      {has("notes") && p.notes ? <p>Note: {p.notes}</p> : null}
      <p className="mt-auto">
        {[has("date") ? date : null, has("address") ? p.address : null, has("phone") ? p.phone : null].filter(Boolean).join(" · ")}
      </p>
    </>
  );
  const head = (p: LabelPack) => (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {has("customer") ? <p className="truncate font-semibold">{p.customerName}</p> : null}
        {has("plan") ? <p className="truncate">{sizeOf(p)}</p> : null}
      </div>
      <div className="flex shrink-0 items-start gap-2">
        {has("area") && placeOf(p) ? <p className="font-medium">{placeOf(p)}</p> : null}
        {has("qr") ? <Qr orderId={p.orderId} size="16mm" /> : null}
      </div>
    </div>
  );

  const labels =
    job.target === "box"
      ? packs.flatMap((p) =>
          p.items.map((i) => (
            <article key={`${p.orderId}-${i.category}`} className="label">
              {head(p)}
              <p className="font-medium">{i.label}</p>
              {has("dishes") ? (
                <p className="text-base font-semibold">
                  {i.code} · {i.dish}
                </p>
              ) : null}
              {has("grams") ? <p>{i.grams} g</p> : null}
              {meta(p)}
            </article>
          )),
        )
      : job.target === "bag"
        ? packs.map((p) => (
            // Laid out for the packer and driver: plan as the title, bold dish codes to check boxes against, address last.
            <article key={p.orderId} className="label">
              <div className="flex gap-3">
                <div className="grid w-[22mm] shrink-0 content-start gap-1">
                  {has("qr") ? <Qr orderId={p.orderId} size="20mm" /> : null}
                  <p>ID: {shortId(p.orderId)}</p>
                </div>
                <div className="grid min-w-0 gap-0.5">
                  {has("plan") ? <p className="text-base font-bold leading-tight">{sizeOf(p)}</p> : null}
                  {has("customer") ? <p>{p.customerName}</p> : null}
                  {has("phone") && p.phone ? <p>{p.phone}</p> : null}
                  <p>{counted(p.items.map((i) => i.label))}</p>
                  {has("dishes") ? <p className="text-sm font-bold">{counted(p.items.map((i) => i.code))}</p> : null}
                  {has("dietary") && p.dietary ? <p className="font-medium">Exclusions: {p.dietary}</p> : null}
                  {has("notes") && p.notes ? <p>Note: {p.notes}</p> : null}
                </div>
              </div>
              <div className="mt-auto flex items-end gap-3">
                {has("date") ? (
                  <p className="w-[22mm] shrink-0">
                    Date: <span className="font-bold">{date}</span>
                  </p>
                ) : null}
                <div className="min-w-0">
                  {has("area") && placeOf(p) ? <p className="text-lg font-bold leading-tight">{placeOf(p)}</p> : null}
                  {has("address") && p.address ? <p className="font-bold">{p.address}</p> : null}
                </div>
              </div>
            </article>
          ))
        : packs.map((p) => (
            <article key={p.orderId} className="label">
              {head(p)}
              {has("dishes") ? (
                <ul className="grid gap-0.5">
                  {p.items.map((i) => (
                    <li key={i.category}>
                      <span className="font-medium">{i.label}:</span> {i.dish}
                      {has("grams") ? ` (${i.grams} g)` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {meta(p)}
            </article>
          ));

  return createPortal(
    <div id="label-print" className="hidden text-xs text-black print:block">
      <style>{`
        @page { size: ${format.page}; margin: ${format.across === 1 ? "0" : "8mm"}; }
        @media print {
          body.printing-labels > *:not(#label-print) { display: none !important; }
          #label-print { display: grid; grid-template-columns: repeat(${format.across}, 1fr); }
          #label-print .label { display: flex; flex-direction: column; gap: 2mm; height: ${format.height}; padding: 3mm;
            overflow: hidden; break-inside: avoid; ${format.across === 1 ? "break-after: page;" : "border: 1px dashed #999;"} }
        }
      `}</style>
      {labels}
    </div>,
    document.body,
  );
}

export type ExportOption = { label: string; run: () => void };

/** Each option says what it exports; the caller builds them from what is on screen. */
export function ExportMenu({ options, disabled }: { options: ExportOption[]; disabled?: boolean }) {
  return (
    <MenuContainer position="bottom-end">
      <MenuButton variant="outline" className="print:hidden" prefix={<DownloadIcon />} showChevron disabled={disabled}>
        Export
      </MenuButton>
      <Menu width={240}>
        {options.map((o) => (
          <MenuItem key={o.label} onClick={o.run}>
            {o.label}
          </MenuItem>
        ))}
        <MenuDivider />
        <MenuItem onClick={() => window.print()}>Print this view</MenuItem>
      </Menu>
    </MenuContainer>
  );
}
