import { WhatsAppGlyph } from "@foundry/whatsapp/client";
import { buttonClass, type ButtonVariant } from "@/components/kit/button-class";

export function ManageOnWhatsApp({ href, variant, className }: { href: string; variant?: ButtonVariant; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant, className })}>
      <WhatsAppGlyph className="size-4 shrink-0" />
      Manage on WhatsApp
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
