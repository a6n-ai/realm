import "@/app/styles/app.css";
import { AuthLayoutView } from "@/components/auth/auth-layout-view";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthLayoutView>{children}</AuthLayoutView>;
}
