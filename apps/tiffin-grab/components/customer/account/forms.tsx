"use client";

import { ValidationError } from "@foundry/commons/errors";
import { GENERIC_CLIENT_ERROR } from "@foundry/commons/util/client-error";
import dynamic from "@/lib/web/dynamic";
import { useRouter } from "@/lib/web/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type ComponentType, type FormEvent, type ReactNode } from "react";
import type { Area, CropperProps } from "react-easy-crop";
import { BellIcon, KeyRoundIcon, LockIcon, MailIcon, Trash2Icon } from "lucide-react";
import { Button, Field, IconTile, ListGroup, ListRow, Notice, Pill, Sheet, Textarea, Toggle, type IconTint } from "@/components/kit";
import { ManageOnWhatsApp } from "@/components/customer/manage-on-whatsapp";
import { cn, FONT, FOCUS } from "@/components/kit/cn";
import { getCroppedBlob } from "@foundry/design-system/image-crop";
import {
  updateMyContact,
  updateMyPreferences,
  updateMyProfile,
} from "@/lib/account/actions";
import { removeMyAvatar, updateMyAvatar } from "@/lib/account/avatar-actions";
import { ChangeEmailForm } from "@/components/account/leaves/change-email-form";
import { ChangePasswordForm } from "@/components/account/leaves/change-password-form";
import { DeleteAccountForm } from "@/components/account/leaves/delete-account-form";
import { PinForm } from "@foundry/auth-ui";
import { WhatsAppGlyph } from "@foundry/whatsapp/client";
import { GoogleConnectionField } from "@/components/account/leaves/google-connection-field";
import { setMyPin, removeMyPin } from "@/lib/account/actions";
import { ActionError, unwrapAction } from "@/lib/actions/unwrap";
import { disconnectMyWhatsApp } from "@/lib/whatsapp-service/customer-actions";
import { loadMyWhatsApp } from "@/src/lib/customer-pages.fns";
import { kitAuthUi } from "./auth-ui-kit";
import { SettingsBlock } from "./settings-block";
import { Avatar } from "./avatar";
import { showError } from "@foundry/ui/toast";

type CropperType = (typeof import("react-easy-crop"))["default"];
const Cropper = dynamic(() => import("react-easy-crop"), { ssr: false }) as ComponentType<
  React.JSX.LibraryManagedAttributes<CropperType, CropperProps>
>;

function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>, ok: string, onOk?: () => void) =>
    start(async () => {
      try {
        await fn();
        setStatus(ok);
        onOk?.();
        router.refresh();
      } catch (e) {
        setStatus(null);
        showError(e instanceof Error ? e.message : "Could not save. Try again.");
      }
    });
  return { pending, status, run, clear: () => setStatus(null) };
}

function SaveBar({ pending, dirty, status, label = "Save" }: { pending: boolean; dirty: boolean; status: string | null; label?: string }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <Button type="submit" variant="primary" size="lg" pending={pending} disabledReason={dirty ? undefined : "Nothing to save yet."} className="w-full sm:w-auto sm:min-w-40">
        {pending ? "Saving" : label}
      </Button>
      {status && <Notice tone="info">{status}</Notice>}
    </div>
  );
}

function Block({ title, subtitle, card, children }: { title: string; subtitle?: string; card?: boolean; children: ReactNode }) {
  return <SettingsBlock title={title} footer={subtitle} card={card}>{children}</SettingsBlock>;
}

function GoogleTile() {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-white">
      <svg viewBox="0 0 24 24" className="size-[18px]">
        <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81Z" />
        <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.27a12 12 0 0 0 0 10.78l4.01-3.11Z" />
        <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.27 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z" />
      </svg>
    </span>
  );
}

function submit(fn: () => void) {
  return (e: FormEvent) => {
    e.preventDefault();
    fn();
  };
}

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

function AvatarEditor({ image, name }: { image: string | null; name: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [pending, setPending] = useState(false);
  const onComplete = useCallback((_: Area, px: Area) => setArea(px), []);

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) return showError("Choose a PNG, JPEG, or WebP image.");
    if (file.size > MAX_BYTES) return showError("Image must be 2 MB or smaller.");
    const r = new FileReader();
    r.onload = () => {
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setArea(null);
      setSrc(r.result as string);
    };
    r.readAsDataURL(file);
  }

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) {
    setPending(true);
    try {
      const res = await fn();
      if (!res.ok) showError(res.error ?? GENERIC_CLIENT_ERROR);
      else {
        done?.();
        router.refresh();
      }
    } catch {
      showError(GENERIC_CLIENT_ERROR);
    } finally {
      setPending(false);
    }
  }

  const save = () =>
    src && area
      ? run(async () => {
          const fd = new FormData();
          fd.append("file", await getCroppedBlob(src, area), "avatar.webp");
          return updateMyAvatar(fd) as Promise<{ ok: boolean; error?: string }>;
        }, () => setSrc(null))
      : undefined;

  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} image={image} className="size-24 text-title-1" />
      <div className="flex flex-wrap gap-2">
        <Button variant="quiet" onClick={() => input.current?.click()}>
          {image ? "Change photo" : "Add photo"}
        </Button>
        {image && (
          <Button variant="quiet" pending={pending && !src} onClick={() => run(() => removeMyAvatar() as Promise<{ ok: boolean; error?: string }>)}>
            Remove
          </Button>
        )}
      </div>
      <input ref={input} type="file" accept={ACCEPTED.join(",")} className="hidden" onChange={pick} aria-label="Photo file" />
      <Sheet
        open={src !== null}
        onClose={() => setSrc(null)}
        title="Crop photo"
        footer={
          <Button variant="primary" size="lg" pending={pending} onClick={save} className="w-full">
            Save photo
          </Button>
        }
      >
        {src && (
          <div className="space-y-4">
            <div className="relative h-72 w-full overflow-hidden rounded-3xl bg-muted">
              <Cropper image={src} crop={crop} zoom={zoom} aspect={1} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onComplete} />
            </div>
            <label className="block text-sm font-semibold">
              Zoom
              <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="mt-2 w-full accent-primary" />
            </label>
          </div>
        )}
      </Sheet>
    </div>
  );
}

export function ProfileForm({ image, name, username }: { image: string | null; name: string; username: string }) {
  const [v, setV] = useState({ name, username });
  const [saved, setSaved] = useState({ name, username });
  const [err, setErr] = useState<{ name?: string; username?: string }>({});
  const s = useSave();
  const dirty = v.name !== saved.name || v.username !== saved.username;

  function go() {
    const e: typeof err = {};
    if (v.name.length > 120) e.name = "Name is too long.";
    if (v.username && !/^[a-zA-Z0-9_.]{3,30}$/.test(v.username)) e.username = "3 to 30 characters: letters, numbers, _ or .";
    setErr(e);
    if (e.name || e.username) return;
    s.run(() => unwrapAction(updateMyProfile(v)), "Profile saved.", () => setSaved(v));
  }

  return (
    <Block title="Profile" subtitle="Your photo, display name, and username.">
      <AvatarEditor image={image} name={name || null} />
      <form onSubmit={submit(go)} className="grid max-w-md gap-4" noValidate>
        <Field label="Name" value={v.name} error={err.name} autoComplete="name" onChange={(e) => setV({ ...v, name: e.target.value })} />
        <Field label="Username (optional)" value={v.username} error={err.username} autoComplete="username" placeholder="e.g. priya.sharma" onChange={(e) => setV({ ...v, username: e.target.value })} />
        <SaveBar pending={s.pending} dirty={dirty} status={s.status} label="Save profile" />
      </form>
    </Block>
  );
}

function SettingsItem({ tint, icon, tile, title, footer, children }: { tint?: IconTint; icon?: ReactNode; tile?: ReactNode; title: string; footer: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 px-4 py-4">
      <div className="flex items-center gap-3">
        {tile ?? <IconTile tint={tint ?? "gray"}>{icon}</IconTile>}
        <div className="min-w-0">
          <h2 className="text-subhead font-semibold">{title}</h2>
          <p className="text-footnote text-muted-foreground">{footer}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export type WhatsAppState = { href: string | null; connected: boolean };

// The scroll margin keeps what takes the focus above the phone's tab bar.
const FOCUSED = "scroll-mb-32 outline-none lg:scroll-mb-0";

function WhatsAppItem({ whatsapp }: { whatsapp: WhatsAppState }) {
  const s = useSave();
  const [step, setStep] = useState<"idle" | "confirm" | "kept">("idle");
  const textId = useId();
  // The newest of the page's data, this card's own reads and a disconnect made here.
  const [{ href, connected: on }, setShown] = useState(whatsapp);
  const [loaded, setLoaded] = useState(whatsapp);
  if (loaded !== whatsapp) {
    setLoaded(whatsapp);
    setShown(whatsapp);
  }
  // Reads are numbered. One up to `settled` is older than what is shown, and its answer is dropped.
  const asked = useRef(0);
  const settled = useRef(0);
  useLayoutEffect(() => {
    settled.current = asked.current;
  }, [whatsapp]);
  // A later change from the chat must not bring back an old question or message.
  if (on && s.status) s.clear();
  if (!on && step !== "idle") setStep("idle");

  // Connecting happens in the chat, usually in another tab. Not router.refresh(): if that fails, the page becomes its error
  // screen and typed text is lost.
  useEffect(() => {
    const read = async () => {
      if (document.visibilityState !== "visible") return;
      const mine = ++asked.current;
      const now = await loadMyWhatsApp().catch(() => null);
      if (!now || mine <= settled.current) return;
      settled.current = mine;
      setShown(now);
    };
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, []);
  // The control that had the focus is gone by then.
  const focusOnMount = useCallback((el: HTMLDivElement | null) => el?.focus(), []);

  const disconnect = () =>
    s.run(
      () =>
        unwrapAction(disconnectMyWhatsApp()).catch((e) => {
          throw e instanceof ActionError || e instanceof ValidationError ? e : new Error("Could not disconnect WhatsApp. Try again.");
        }),
      "WhatsApp is disconnected. Your plan hasn't changed.",
      () => {
        settled.current = asked.current;
        setShown((shown) => ({ ...shown, connected: false }));
      },
    );

  if (!on && !href && !s.status) return null;
  return (
    <ListGroup>
      <SettingsItem
        tint="green"
        icon={<WhatsAppGlyph />}
        title={on ? "WhatsApp connected" : "WhatsApp"}
        footer={on ? "Your WhatsApp is connected to this account." : href ? "See your next delivery and manage your plan in a chat." : "Not connected to this account."}
      >
        {!on && s.status && (
          <div ref={focusOnMount} tabIndex={-1} className={FOCUSED}>
            <Notice>{s.status}</Notice>
          </div>
        )}
        {on && step === "confirm" ? (
          <div ref={focusOnMount} tabIndex={-1} role="group" aria-label="Disconnect WhatsApp?" aria-describedby={textId} className={cn("grid gap-3", FOCUSED)}>
            <p id={textId} className="text-sm">
              {href
                ? "Disconnect WhatsApp? It will no longer be able to see or change your tiffins. Your plan stays the same, and you can connect again later."
                : "Disconnect WhatsApp from this account? Your plan stays the same."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" pending={s.pending} onClick={disconnect}>Disconnect</Button>
              <Button variant="quiet" disabled={s.pending} onClick={() => setStep("kept")}>Keep connected</Button>
            </div>
          </div>
        ) : (href || on) && (
          <div className="flex flex-wrap gap-2">
            {href && <ManageOnWhatsApp href={href} />}
            {on && <Button variant="quiet" autoFocus={step === "kept"} onClick={() => setStep("confirm")}>Disconnect WhatsApp</Button>}
          </div>
        )}
      </SettingsItem>
    </ListGroup>
  );
}

export function ContactForm({ phone, email, emailVerified, phoneVerified, whatsapp }: { phone: string; email: string; emailVerified: boolean; phoneVerified: boolean; whatsapp: WhatsAppState | null }) {
  const [v, setV] = useState(phone);
  const [saved, setSaved] = useState(phone);
  const s = useSave();
  return (
    <div className="space-y-6">
      <Block title="Phone" subtitle="We text you when your tiffin is out for delivery.">
        <form onSubmit={submit(() => s.run(() => unwrapAction(updateMyContact({ phone: v })), "Phone saved.", () => setSaved(v)))} className="grid max-w-md gap-4">
          <Field label="Phone number" type="tel" inputMode="tel" autoComplete="tel" value={v} onChange={(e) => setV(e.target.value)} hint={phone ? (phoneVerified ? "Verified" : "Not verified yet") : undefined} />
          <SaveBar pending={s.pending} dirty={v !== saved} status={s.status} label="Save phone" />
        </form>
        <ListGroup>
          <ListRow icon={<MailIcon />} tint="teal" label="Email" sublabel={`${email}. Change it under Security`} value={<Pill tone={emailVerified ? "ok" : "neutral"}>{emailVerified ? "Verified" : "Unverified"}</Pill>} />
        </ListGroup>
      </Block>
      {whatsapp && <WhatsAppItem whatsapp={whatsapp} />}
    </div>
  );
}

const ALLERGENS = ["Peanuts", "Tree nuts", "Dairy", "Eggs", "Gluten", "Soy", "Shellfish", "Fish", "Sesame"];

export function DietaryForm({ allergens, dietaryNotes }: { allergens: string[]; dietaryNotes: string }) {
  const [picked, setPicked] = useState(allergens);
  const [notes, setNotes] = useState(dietaryNotes);
  const [saved, setSaved] = useState({ picked: allergens, notes: dietaryNotes });
  const s = useSave();
  const dirty = notes !== saved.notes || picked.length !== saved.picked.length || picked.some((a) => !saved.picked.includes(a));
  const toggle = (a: string) => setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  return (
    <Block title="Dietary & allergens" subtitle="Tell the kitchen what to avoid. Allergens are flagged on every order.">
      <form
        onSubmit={submit(() => s.run(() => unwrapAction(updateMyPreferences({ allergens: picked, dietaryNotes: notes.trim() })), "Dietary preferences saved.", () => setSaved({ picked, notes: notes.trim() })))}
        className="space-y-5"
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Allergens</legend>
          <div className="flex flex-wrap gap-2">
            {ALLERGENS.map((a) => {
              const on = picked.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(a)}
                  className={cn(
                    FONT,
                    FOCUS,
                    "c-surface min-h-11 rounded-full px-4 text-sm font-semibold [touch-action:manipulation] active:scale-[.97]",
                    on ? "ring-[1.5px] ring-primary bg-primary/10" : "bg-card",
                  )}
                >
                  {a}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Textarea label="Dietary notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Vegetarian, low spice, no onion or garlic." hint="Anything else the kitchen should know." />
        <SaveBar pending={s.pending} dirty={dirty} status={s.status} label="Save preferences" />
      </form>
    </Block>
  );
}

export function NotificationsForm({ notifyEmail }: { notifyEmail: boolean }) {
  const [state, setState] = useState({ notifyEmail });
  const s = useSave();
  const set = (patch: Partial<typeof state>) => {
    const prev = state;
    setState({ ...state, ...patch });
    s.run(() => unwrapAction(updateMyPreferences({ ...state, ...patch })).catch((e) => { setState(prev); throw e; }), "Saved.");
  };
  return (
    <Block card={false} title="Notifications" subtitle="Choose how we reach you about orders and account updates.">
      <ListGroup>
        <ListRow icon={<BellIcon />} tint="red" label="Email" sublabel="Confirmations, receipts, important updates" value={<Toggle label="Email notifications" checked={state.notifyEmail} disabled={s.pending} onChange={(v) => set({ notifyEmail: v })} />} />
      </ListGroup>
      {s.status && <Notice tone="info">{s.status}</Notice>}
    </Block>
  );
}

export function SecurityPanel({
  email,
  staffPin,
  google = null,
}: {
  email: string | null;
  staffPin: { hasPin: boolean } | null;
  google?: { connected: boolean } | null;
}) {
  return (
    <div className="space-y-6">
      <ListGroup>
        {staffPin && (
          <SettingsItem tint="indigo" icon={<LockIcon />} title="PIN" footer="Unlocks the console after idle.">
            <PinForm hasPin={staffPin.hasPin} onSetPin={setMyPin} onRemovePin={removeMyPin} ui={kitAuthUi} />
          </SettingsItem>
        )}
        <SettingsItem tint="blue" icon={<MailIcon />} title="Email address" footer="Used for sign-in and account notices. We verify your current and new address.">
          <ChangeEmailForm currentEmail={email} ui={kitAuthUi} />
        </SettingsItem>
        {google ? (
          <SettingsItem tile={<GoogleTile />} title="Google" footer="Sign in with your Google account instead of a code.">
            <GoogleConnectionField connected={google.connected} callbackURL="/me/account?section=security" ui={kitAuthUi} />
          </SettingsItem>
        ) : null}
        <SettingsItem tint="green" icon={<KeyRoundIcon />} title="Password" footer="Change your password. Other devices are signed out.">
          <ChangePasswordForm ui={kitAuthUi} />
        </SettingsItem>
      </ListGroup>
      <ListGroup>
        <SettingsItem tint="red" icon={<Trash2Icon />} title="Delete account" footer="Permanently close your account. This can't be undone.">
          <DeleteAccountForm ui={kitAuthUi} />
        </SettingsItem>
      </ListGroup>
    </div>
  );
}
