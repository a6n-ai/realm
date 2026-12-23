import { CommandMenu, CommandMenuEmpty, CommandMenuGroup, CommandMenuInput, CommandMenuItem, CommandMenuList } from "@foundry/ui/admin/command-menu";
import { Kbd } from "@foundry/ui/admin/keyboard-input";
import { useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Permission } from "../../lib/auth/permissions";
import { useCreate } from "./create-dialogs";
import { type FindEntry, findEntries } from "./find";
import { isTypingTarget } from "./keys";

const GROUPS: FindEntry["group"][] = ["Pages", "Actions"];

export function FindPalette({ permissions }: { permissions: Permission[] }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const create = useCreate();
  const entries = useMemo(() => findEntries(permissions), [permissions]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      const cmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      const bareF = e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (!cmdK && !bareF) return;
      if (isTypingTarget(document.activeElement as HTMLElement | null)) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const pick = (entry: FindEntry) => {
    setOpen(false);
    if (entry.create) create(entry.create);
    else if (entry.to) void navigate({ to: entry.to as never });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 w-full items-center gap-2 rounded-(--ui-radius-control) border bg-sidebar px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-data-[collapsible=icon]:hidden"
      >
        <SearchIcon className="size-4" />
        <span className="flex-1 text-left">Find</span>
        <Kbd>F</Kbd>
      </button>
      <CommandMenu open={open} onOpenChange={setOpen} title="Find" description="Jump to a page or action" shortcut={false} className="duration-0">
        <CommandMenuInput placeholder="Find…" />
        <CommandMenuList>
            <CommandMenuEmpty className="empty:hidden">No results.</CommandMenuEmpty>
            {GROUPS.map((group) => {
              const items = entries.filter((e) => e.group === group);
              return items.length === 0 ? null : (
                <CommandMenuGroup key={group} heading={group}>
                  {items.map((e) => (
                    <CommandMenuItem key={e.id} value={`${e.label} ${e.id}`} onSelect={() => pick(e)}>
                      {e.label}
                    </CommandMenuItem>
                  ))}
                </CommandMenuGroup>
              );
            })}
        </CommandMenuList>
      </CommandMenu>
    </>
  );
}
