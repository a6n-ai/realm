import { FormError } from "@foundry/ui/admin/form-error";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useEffect, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { CATEGORIES, CATEGORY_LABEL, type Category, PRIORITIES, PRIORITY_LABEL, type Priority, SUBCATEGORIES } from "../../lib/tickets/schemas";
import { createTicketFn, newTicketDataFn } from "../../lib/tickets/tickets.fns";
import { Choice, Field } from "../customers/forms";
import { shortDate } from "../orders/format";
import { FormDialog } from "../page/form-dialog";

type Data = NonNullable<Awaited<ReturnType<typeof newTicketDataFn>>>;

export function NewTicketDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    newTicketDataFn()
      .then((d) => (d ? setData(d) : setLoadError(errorText(new Error("forbidden")))))
      .catch((e) => setLoadError(errorText(e)));
  }, []);
  if (data?.customers.length) return <TicketForm data={data} onClose={onClose} onCreated={onCreated} />;
  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title="New ticket">
      {loadError || data ? <FormError error={loadError ?? "Add a customer first."} /> : <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
    </ResponsiveDialog>
  );
}

function TicketForm({ data, onClose, onCreated }: { data: Data; onClose: () => void; onCreated: (id: string) => void }) {
  const [customerId, setCustomerId] = useState("");
  const [orderId, setOrderId] = useState("none");
  const [category, setCategory] = useState<Category | "">("");
  const [subcategory, setSubcategory] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const orders = data.orders.filter((o) => o.customerId === customerId);

  return (
    <FormDialog<{ ok: true; id: string }>
      title="New ticket"
      description="What the customer asked for. If they have an email address they are told we have it."
      label="Create ticket"
      success="Ticket created"
      onClose={onClose}
      done={(res) => {
        onClose();
        onCreated(res.id);
      }}
      run={async () => {
        if (!customerId) return { ok: false, code: "invalid", message: "Pick a customer." };
        if (!category || !subcategory) return { ok: false, code: "invalid", message: "Pick a category and a subcategory." };
        return createTicketFn({ data: { customerId, orderId: orderId === "none" ? undefined : orderId, category, subcategory, priority, subject, body } });
      }}
    >
      <Field id="tkt-customer" label="Customer">
        <Choice
          id="tkt-customer"
          value={customerId}
          onChange={(v) => {
            setCustomerId(v);
            setOrderId("none");
          }}
          placeholder="Pick a customer"
          options={data.customers.map((c) => ({ value: c.id, label: c.phone ? `${c.name} · ${c.phone}` : c.name }))}
        />
      </Field>
      {orders.length ? (
        <Field id="tkt-order" label="About order">
          <Choice
            id="tkt-order"
            value={orderId}
            onChange={setOrderId}
            placeholder="No order"
            options={[{ value: "none", label: "No order" }, ...orders.map((o) => ({ value: o.id, label: `${o.planName}, from ${shortDate(o.startDate)}${o.status === "cancelled" ? " (cancelled)" : ""}` }))]}
          />
        </Field>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tkt-category" label="Category">
          <Choice
            id="tkt-category"
            value={category}
            onChange={(v) => {
              setCategory(v);
              setSubcategory("");
            }}
            placeholder="Category"
            options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))}
          />
        </Field>
        <Field id="tkt-subcategory" label="Subcategory">
          <Choice
            id="tkt-subcategory"
            value={subcategory}
            onChange={setSubcategory}
            placeholder="Subcategory"
            options={category ? Object.entries(SUBCATEGORIES[category]).map(([value, label]) => ({ value, label })) : []}
          />
        </Field>
      </div>
      <Field id="tkt-priority" label="Priority">
        <Choice id="tkt-priority" value={priority} onChange={setPriority} placeholder="Priority" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
      </Field>
      <Field id="tkt-subject" label="Subject">
        <Input id="tkt-subject" required maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Lunch arrived late" />
      </Field>
      <Field id="tkt-body" label="What the customer said">
        <Textarea id="tkt-body" required rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
