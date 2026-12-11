import { SiteHeader } from "../site/site-header";

/** The app host has no public routes: the same bar, with plain links back to the site. */
export function PageHeader({ publicUrl, appUrl }: { publicUrl: string; appUrl: string }) {
  return (
    <SiteHeader
      login={new URL("/login", appUrl).href}
      link={({ to, hash, children, className, onClick, ...rest }) => (
        <a href={new URL(to, publicUrl).href + (hash ? `#${hash}` : "")} className={className} onClick={onClick} {...rest}>
          {children}
        </a>
      )}
    />
  );
}
