import { ClassCard } from "@/components/marketing/class-card";
import type { PublicClass } from "@/lib/sessions/format";

export function HomeClasses({ classes }: { classes: PublicClass[] }) {
  if (classes.length === 0) {
    return <p className="xl-body">New classes are on their way. Private sessions run Monday to Saturday by arrangement.</p>;
  }
  return (
    <div className="xl-grid">
      {classes.map((c) => (
        <ClassCard key={c.publicId} item={c} />
      ))}
    </div>
  );
}
