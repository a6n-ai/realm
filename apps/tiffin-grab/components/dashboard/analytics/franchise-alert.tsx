import Link from "@/lib/web/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

export function FranchiseUnavailable({ href }: { href: string }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Franchise not available</AlertTitle>
      <AlertDescription>
        You don&apos;t have access to this franchise.{" "}
        <Link href={href} className="underline underline-offset-2">
          Show all my franchises
        </Link>
      </AlertDescription>
    </Alert>
  );
}
