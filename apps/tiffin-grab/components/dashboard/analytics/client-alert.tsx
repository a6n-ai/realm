import Link from "@/lib/web/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

export function ClientUnavailable({ href }: { href: string }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Client not available</AlertTitle>
      <AlertDescription>
        You don&apos;t have access to this client.{" "}
        <Link href={href} className="underline underline-offset-2">
          Show all my clients
        </Link>
      </AlertDescription>
    </Alert>
  );
}
