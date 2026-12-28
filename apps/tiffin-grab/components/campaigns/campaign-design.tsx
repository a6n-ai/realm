"use client";

import { Editor } from "@foundry/editor/client";
import type { EmailValue, TemplateChoice } from "@foundry/editor/protocol";
import type { DesignSlot } from "@relay/ui";
import type { RelayCampaignDesign } from "@/lib/relay/client";
import type { siteOfBrand } from "@/lib/relay/embed-flag";
import { openRelayTemplate, reviewRelayDesign, saveRelayDesign, testRelayCampaign, undoRelayDesign, uploadRelayImage } from "@/src/lib/relay-design.fns";

/** What an email can fill in for each person, with a sample for the preview. Relay fills these when it sends. */
const VARIABLES = [
  { name: "contact.first_name", label: "First name", sample: "Priya" },
  { name: "contact.last_name", label: "Last name", sample: "Sharma" },
  { name: "contact.name", label: "Full name", sample: "Priya Sharma" },
  { name: "contact.email", label: "Email address", sample: "priya@example.com" },
  { name: "postal_address", label: "Postal address", sample: "100 Sample Street, Toronto ON" },
  { name: "unsubscribe_url", label: "Unsubscribe link", sample: "https://example.com/unsubscribe" },
];

/** A server function answers a refusal as a value, so its message survives; here it becomes an error again. */
function orThrow<T extends { ok: true } | { ok: false; message: string }>(done: T): Extract<T, { ok: true }> {
  if (!done.ok) throw new Error(done.message);
  return done as Extract<T, { ok: true }>;
}

type Props = Parameters<DesignSlot["render"]>[0] & {
  templates: TemplateChoice[];
  onUploadImage: (file: File) => Promise<{ url: string }>;
  onLoadTemplate: (id: string) => Promise<EmailValue>;
};

/** The email itself: subject, preview text, reply-to and content. */
export function CampaignDesign({ value, ...rest }: Props) {
  return (
    <div className="h-[70dvh] min-h-[32rem] overflow-hidden rounded-md border">
      <Editor surface="email" value={value as EmailValue} variables={VARIABLES} canSetReplyTo {...rest} />
    </div>
  );
}

/** Relay's email editor for the campaign form. Every call goes through this app's own server, which checks permission. */
export function designSlot(site: ReturnType<typeof siteOfBrand>, opened: RelayCampaignDesign, templates: TemplateChoice[]): DesignSlot {
  const upload = async (file: File) => {
    const data = new FormData();
    data.set("file", file);
    data.set("site", site);
    return { url: orThrow(await uploadRelayImage({ data })).url };
  };
  const loadTemplate = async (id: string) => orThrow(await openRelayTemplate({ data: { site, id } })).value;
  return {
    opened,
    save: async (id, { rev, value, keep }) => ({ rev: orThrow(await saveRelayDesign({ data: { site, id, rev, value: value as EmailValue, keep } })).rev }),
    review: async (id) => {
      const { html, checks } = orThrow(await reviewRelayDesign({ data: { site, id } }));
      return { html, checks };
    },
    undo: async (id, rev) => {
      const back = orThrow(await undoRelayDesign({ data: { site, id, rev } }));
      return { rev: back.rev, value: back.value };
    },
    sendTest: async (id) => void orThrow(await testRelayCampaign({ data: { site, id } })),
    render: (props) => <CampaignDesign {...props} templates={templates} onUploadImage={upload} onLoadTemplate={loadTemplate} />,
  };
}
