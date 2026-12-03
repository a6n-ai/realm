import Link from "next/link";
import { Button } from "@foundry/ui/button";

/** /subscribe?mode=healthy while no Health plan has a size to sell: say so instead of offering Indian tiffins. */
export function ModeNotOpen({ menuHref }: { menuHref: string }) {
  return (
    <main id="main" className="customer-app mx-auto flex min-h-[70dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Health plans open soon</h1>
        <p className="text-sm text-muted-foreground">We are finishing the Health menu and prices. Browse the dishes now, or start an Indian tiffin plan today.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button render={<Link href={menuHref} />}>See the Health menu</Button>
        <Button variant="outline" render={<Link href="/subscribe?mode=tiffin" />}>Indian tiffins</Button>
      </div>
    </main>
  );
}
