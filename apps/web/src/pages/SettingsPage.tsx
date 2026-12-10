import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LogOut, Moon, Sun } from "lucide-react";
import { Link } from "react-router";
import { contributionKey, sessionKey, signOut } from "../api";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation } from "../dashboard/navigation";
import { pageTitle, panel, panelLink, panelTitle, subtleButton, summaryGrid } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { projectsKey } from "../projects/api";
import { runnerKey } from "../runner/api";
import { tasksKey } from "../tasks/api";
import { templatesKey } from "../templates/api";
import { useTheme } from "../theme";

const settingsPanel = cn(panel, "flex flex-col items-start gap-3 p-5 text-sm");
const themeOption = cn(subtleButton, "aria-pressed:border-ring aria-pressed:bg-blue-100 aria-pressed:text-blue-700 dark:aria-pressed:bg-blue-950 dark:aria-pressed:text-blue-300");

export function SettingsPage() {
  const { owner, profile } = useDashboard();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: sessionKey });
      queryClient.setQueryData(sessionKey, null);
      queryClient.removeQueries({ queryKey: contributionKey });
      queryClient.removeQueries({ queryKey: projectsKey });
      queryClient.removeQueries({ queryKey: runnerKey });
      queryClient.removeQueries({ queryKey: tasksKey });
      queryClient.removeQueries({ queryKey: templatesKey });
    },
  });

  return (
    <>
      <header><h1 className={pageTitle}>Settings</h1></header>
      <div className={summaryGrid}>
        <section className={settingsPanel}>
          <h2 className={panelTitle}>Account</h2>
          <p className="text-muted-foreground">Signed in as <a className={panelLink} href={profile} target="_blank" rel="noreferrer">@{owner.githubLogin}</a></p>
          <button className={subtleButton} disabled={logout.isPending} onClick={() => logout.mutate()}>
            <LogOut size={16} aria-hidden="true" /> {logout.isPending ? "Signing out…" : "Sign out"}
          </button>
          {logout.isError && <p role="alert" className="text-destructive">Sign-out failed. Please try again.</p>}
        </section>
        <section className={settingsPanel}>
          <h2 className={panelTitle}>Appearance</h2>
          <div className="flex gap-2" role="group" aria-label="Color theme">
            <button className={themeOption} aria-pressed={theme === "light"} onClick={() => setTheme("light")}><Sun size={16} aria-hidden="true" /> Light</button>
            <button className={themeOption} aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}><Moon size={16} aria-hidden="true" /> Dark</button>
          </div>
        </section>
        <section className={settingsPanel}>
          <h2 className={panelTitle}>GitHub contribution access</h2>
          <p className="text-muted-foreground">Reconnect your GitHub account to grant read-only access to your contribution calendar.</p>
          <div className="flex flex-wrap items-center gap-3">
            <a className={subtleButton} href="/api/auth/github">Reconnect GitHub</a>
            <Link className={panelLink} to={navigation.github.path}>Open contributions <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>
      </div>
    </>
  );
}
