import { InviteDialog } from "@foundry/ui/admin/org/members";
import { useNavigate, useRouteContext, useRouter } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { inviteFn } from "../../lib/team/team.fns";
import type { CreateKind } from "../nav";
import { NewEnquiryDialog } from "../enquiries/forms";

const CreateContext = createContext<(kind: CreateKind) => void>(() => {});

export const useCreate = () => useContext(CreateContext);

// The Create New menu and Find open the same dialog, mounted once here.
export function CreateProvider({ children }: { children: ReactNode }) {
  const { shell } = useRouteContext({ from: "/app/staff" });
  const router = useRouter();
  const navigate = useNavigate();
  const [open, setOpen] = useState<CreateKind | null>(null);
  return (
    <CreateContext.Provider value={setOpen}>
      {children}
      {open === "enquiry" ? <NewEnquiryDialog onClose={() => setOpen(null)} onCreated={(id) => void navigate({ to: "/app/staff/enquiries/$id", params: { id } })} /> : null}
      <InviteDialog
        open={open === "invite"}
        onOpenChange={(next) => !next && setOpen(null)}
        roles={shell.grantableRoles}
        invite={(data) => inviteFn({ data })}
        errorText={errorText}
        onChanged={() => router.invalidate()}
      />
    </CreateContext.Provider>
  );
}
