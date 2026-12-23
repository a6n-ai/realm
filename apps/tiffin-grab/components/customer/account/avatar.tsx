import { initials } from "@foundry/ui/initials";
import { cn } from "@/components/kit/cn";

export function Avatar({ name, image, className }: { name: string | null; image: string | null; className: string }) {
  return (
    <span aria-hidden className={cn("c-liquid grid shrink-0 place-items-center overflow-hidden rounded-full border border-transparent font-semibold", className)}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- secured file URL carries a per-request token
        <img src={image} alt="" className="size-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
