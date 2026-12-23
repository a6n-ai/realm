import { AuthNav } from "@/app/(auth)/auth-nav";

// Keeps the public Poppins face (.customer-app): it is preloaded, so the form never swaps fonts on first paint.
export function AuthLayoutView({ children }: { children: React.ReactNode }) {
  return (
    <div className="customer-app">
      <a href="#main" className="sr-only z-50 rounded-full bg-foreground px-4 py-3 text-sm font-semibold text-background focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <main id="main" tabIndex={-1} className="outline-none bg-muted relative flex min-h-svh flex-col items-center justify-center px-6 pt-20 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-10">
        <AuthNav />
        <div className="flex w-full max-w-sm flex-1 flex-col justify-center sm:flex-none md:max-w-3xl">{children}</div>
      </main>
    </div>
  );
}
