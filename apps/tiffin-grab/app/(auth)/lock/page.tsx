import { redirect } from "next/navigation";

// Lock/unlock lives in /login (PIN mode); this redirect keeps old links working.
export default function LockPage() {
  redirect("/login");
}
