import { Suspense, type ComponentProps } from "react";
import { AuthForm } from "@/app/(auth)/login/auth-form";

export function LoginView(props: ComponentProps<typeof AuthForm>) {
  return (
    <Suspense>
      <AuthForm {...props} />
      <p className="mt-6 text-center text-sm text-pretty text-muted-foreground">
        Signed in, you can pause a day, change your meals and follow every delivery.
      </p>
    </Suspense>
  );
}
