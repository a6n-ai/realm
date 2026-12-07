import { useRouteContext } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useState } from "react";
import { InviteDialog } from "../team/invite-dialog";
import type { CreateKind } from "../nav";

const CreateContext = createContext<(kind: CreateKind) => void>(() => {});

export const useCreate = () => useContext(CreateContext);

// The Create New menu and Find open the same dialog, mounted once here.
export function CreateProvider({ children }: { children: ReactNode }) {
  const { shell } = useRouteContext({ from: "/app/staff" });
  const [open, setOpen] = useState<CreateKind | null>(null);
  return (
    <CreateContext.Provider value={setOpen}>
      {children}
      <InviteDialog open={open === "invite"} onOpenChange={(next) => !next && setOpen(null)} roles={shell.grantableRoles} />
    </CreateContext.Provider>
  );
}
