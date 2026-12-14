import type { ReactNode } from "react";
import { Hexagon } from "lucide-react";
import { useSearchParams } from "react-router";
import { subtleButton } from "../dashboard/styles";

const loginErrors = new Map([
  ["cancelled", "GitHub sign-in was cancelled."],
  ["invalid-callback", "This sign-in attempt expired or was invalid. Please try again."],
  ["github-error", "GitHub sign-in could not be completed. Please try again."],
  ["owner-required", "Sign in with the GitHub account configured as the DevHive owner."],
]);

function AuthPanel({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center px-6 py-12">
      <section className="w-full max-w-sm rounded-xl border border-border bg-card p-8 shadow-xs">
        <div className="flex items-center gap-3">
          <Hexagon size={29} className="fill-blue-100 text-blue-700 dark:fill-blue-950 dark:text-blue-300" aria-hidden="true" />
          <h1 className="text-3xl font-semibold tracking-tight">DevHive</h1>
        </div>
        {children}
      </section>
    </main>
  );
}

export function LoginPage({ onRetry }: { onRetry?: () => void }) {
  const [search] = useSearchParams();
  const error = loginErrors.get(search.get("auth") ?? "");

  return (
    <AuthPanel>
      <a href="/api/auth/github" className="mt-6 flex min-h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        Sign in with GitHub
      </a>
      {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
      {onRetry && (
        <div className="mt-4 space-y-3">
          <p role="alert" className="text-sm text-muted-foreground">Sign-in may be unavailable. Check that the DevHive API is running.</p>
          <button className={subtleButton} onClick={onRetry}>Retry session check</button>
        </div>
      )}
    </AuthPanel>
  );
}

export function SessionStatusPage() {
  return (
    <AuthPanel>
      <p role="status" className="mt-3 text-sm text-muted-foreground">Checking your session…</p>
    </AuthPanel>
  );
}
