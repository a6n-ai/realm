import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@foundry/ui/sheet";
import { Menu } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import wordmark from "../../assets/icons/wordmark.svg";
import { PAGE } from "../home/parts";

export type SiteTo = "/" | "/plans" | "/dishes" | "/menu" | "/about" | "/plan" | "/refer";
export type LinkProps = { to: SiteTo; hash?: string; className: string; children: ReactNode; onClick?: () => void; "data-cta"?: string };
/** The public site renders router links; the app host has no public routes, so it renders plain anchors. */
export type RenderLink = (props: LinkProps) => ReactNode;

const SECTIONS: { label: string; to: SiteTo; hash?: string }[] = [
  { label: "Meal plans", to: "/plans" },
  { label: "Menu", to: "/menu" },
  { label: "Dishes", to: "/dishes" },
  { label: "About", to: "/about" },
];
const NAV_LINK =
  "inline-flex h-11 md:h-9 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring data-[status=active]:text-foreground";
const MENU_LINK = "flex min-h-14 items-center border-b border-border type-title font-semibold focus-visible:outline-2 focus-visible:outline-ring";
const BUTTON = "h-12 w-full rounded-full";

/** One top bar for every page a customer sees, on either host. */
/** `quiet` keeps Log in out of the header itself (the plan page has its own sign-in step); the menu still has it. */
export function SiteHeader({ link, login, refer, quiet }: { link: RenderLink; login?: string; refer?: boolean; quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  const sections = refer ? [...SECTIONS, { label: "Refer", to: "/refer" as const }] : SECTIONS;
  const close = () => setOpen(false);
  return (
    <header>
      <div className={cn(PAGE, "flex h-16 items-center justify-between gap-2 md:grid md:h-20 md:grid-cols-[1fr_auto_1fr] lg:h-26")}>
        <div>
          {link({
            to: "/",
            className: "inline-flex min-h-11 items-center rounded-sm transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-ring",
            children: <img src={wordmark} alt="Ghar Ka" width={150} height={44} />,
          })}
        </div>
        <nav aria-label="Main" data-nav className="flex gap-1 max-md:hidden lg:gap-4">
          {sections.map((s) => (
            <Fragment key={s.label}>{link({ ...s, className: NAV_LINK, children: s.label })}</Fragment>
          ))}
        </nav>
        <div className="flex items-center gap-4 justify-self-end max-md:hidden">
          {login && !quiet ? (
            <a href={login} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-12 rounded-full px-6")}>
              Log in
            </a>
          ) : null}
          {link({ to: "/plan", "data-cta": "", className: cn(buttonVariants({ size: "lg" }), "h-12 rounded-full px-6"), children: "Start today" })}
        </div>
        {login && !quiet ? (
          <a href={login} className={cn(buttonVariants({ variant: "outline" }), "ml-auto h-11 rounded-full px-5 md:hidden")}>
            Log in
          </a>
        ) : (
          <span className="ml-auto md:hidden" />
        )}
        <Sheet side="right" open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<button type="button" aria-label="Menu" className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring md:hidden" />}>
            <Menu aria-hidden />
          </SheetTrigger>
          <SheetContent className="w-4/5 max-w-sm md:hidden">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <nav aria-label="Menu" className="flex flex-col px-5 pt-16">
              {sections.map((s) => (
                <Fragment key={s.label}>{link({ ...s, className: MENU_LINK, children: s.label, onClick: close })}</Fragment>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-3 p-5">
              {login ? (
                <a href={login} className={cn(buttonVariants({ variant: "outline", size: "lg" }), BUTTON)}>
                  Log in
                </a>
              ) : null}
              {link({ to: "/plan", className: cn(buttonVariants({ size: "lg" }), BUTTON), children: "Start today", onClick: close })}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
