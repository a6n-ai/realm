import { createFileRoute } from "@tanstack/react-router";
import { NotPorted } from "../../../components/shell/not-ported";

export const Route = createFileRoute("/app/staff/wallet")({
  component: () => <NotPorted title="Wallet" group="Money" description="Customer coin balances and their ledger." />,
});
