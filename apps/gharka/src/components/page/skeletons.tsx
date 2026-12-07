import { Toolbar } from "@foundry/console/toolbar";
import { Skeleton } from "@foundry/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import type { ReactNode } from "react";
import { Panel } from "./panel";
import { SettingsCard } from "./settings-card";

// Every piece sits in the same box as the loaded one (text-sm line = h-5), so nothing shifts when data lands.
export function Loading() {
  return (
    <span role="status" className="sr-only">
      Loading…
    </span>
  );
}

export function Bar({ w = "w-24", lines = 1 }: { w?: string; lines?: 1 | 2 }) {
  return (
    <div className="grid gap-0">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex h-5 items-center">
          <Skeleton className={`h-3.5 ${i === 1 ? "w-3/5" : w}`} />
        </div>
      ))}
    </div>
  );
}

export function ToolbarSkeleton({ chips = 3 }: { chips?: number }) {
  return (
    <Toolbar
      search={<Skeleton className="h-8 w-full" />}
      filters={
        <>
          <Skeleton className="h-8 w-28" />
          {Array.from({ length: chips }, (_, i) => (
            <Skeleton key={i} shape="pill" className="h-7 w-24" />
          ))}
        </>
      }
    />
  );
}

export type SkeletonColumn = { header: string; w?: string; lines?: 1 | 2; secondary?: boolean; numeric?: boolean; pill?: boolean };

// Real column headers, skeleton cells; secondary columns hide under sm like ResourceTable's.
export function TableSkeleton({ columns, rows = 6 }: { columns: SkeletonColumn[]; rows?: number }) {
  const hide = (c: SkeletonColumn) => (c.secondary ? "hidden sm:table-cell" : undefined);
  return (
    <Panel>
      <Table aria-hidden="true">
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">#</TableHead>
            {columns.map((c) => (
              <TableHead key={c.header} className={[hide(c), c.numeric && "text-right"].filter(Boolean).join(" ") || undefined}>
                {c.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r}>
              <TableCell className="w-10">
                <Bar w="w-3" />
              </TableCell>
              {columns.map((c) => (
                <TableCell key={c.header} className={hide(c)}>
                  {c.pill ? <Skeleton shape="pill" className="h-5 w-20" /> : <Bar w={c.w} lines={c.lines} />}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

// A SettingsCard with its real title and description; the footer strip and action are skeleton.
export function SettingsCardSkeleton({ title, description, action = true, children }: { title: string; description?: string; action?: boolean; children?: ReactNode }) {
  return (
    <SettingsCard title={title} description={description} footer={<Skeleton className="h-4 w-48" />} action={action ? <Skeleton className="h-9 w-28" /> : undefined}>
      {children}
    </SettingsCard>
  );
}

// Two-line rows with a menu button on the right: roles, teams, organisations.
export function RowListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="grid divide-y" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
          <div className="grid min-w-0 flex-1 gap-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-56 max-w-full" />
          </div>
          <Skeleton className="size-9" />
        </li>
      ))}
    </ul>
  );
}

export function FieldSkeleton() {
  return (
    <div className="grid gap-2">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-9 w-full" />
    </div>
  );
}

const memberColumns: SkeletonColumn[] = [
  { header: "Member", w: "w-40", lines: 2 },
  { header: "Role", w: "w-20", secondary: true },
  { header: "Status", pill: true },
  { header: "Invite", w: "w-20", secondary: true },
  { header: "Last sign-in", w: "w-24", secondary: true },
];

export function MembersSkeleton() {
  return (
    <>
      <SettingsCardSkeleton title="Invite Team Members" description="They get an email to set a password.">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" aria-hidden="true">
          <FieldSkeleton />
          <FieldSkeleton />
          <FieldSkeleton />
        </div>
      </SettingsCardSkeleton>
      <section aria-label="Members" className="grid [&>div:first-child]:px-0 [&_[data-slot=card-content]]:mx-0 [&_[data-slot=card-content]]:mb-0">
        <ToolbarSkeleton chips={2} />
        <TableSkeleton columns={memberColumns} />
      </section>
      <Loading />
    </>
  );
}

export function RolesSkeleton() {
  return (
    <>
      <SettingsCardSkeleton title="Roles" description="What each role can do in this organisation. Owner, Admin and Member are built in; create your own for anything else.">
        <RowListSkeleton />
      </SettingsCardSkeleton>
      <Loading />
    </>
  );
}

export function TeamsSkeleton() {
  return (
    <>
      <SettingsCardSkeleton title="Teams" description="Group people in this organisation. Someone can be in several teams.">
        <RowListSkeleton />
      </SettingsCardSkeleton>
      <Loading />
    </>
  );
}
