import { Suspense, useEffect, useState } from "react";
import { ArrowUpRight, ChevronRight, GitBranch, Hexagon, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import { Link, matchPath, NavLink, Outlet, useLocation, useOutletContext } from "react-router";
import type { ContributionRange, Owner } from "../api";
import { cn } from "../lib/utils";
import { useTheme } from "../theme";
import { navigation } from "./navigation";

const sidebarPreference = "devhive-sidebar-collapsed";

type DashboardContext = {
  owner: Owner;
  profile: string;
  range: ContributionRange;
  setRange: (range: ContributionRange) => void;
};

export function useDashboard() {
  return useOutletContext<DashboardContext>();
}

export function DashboardLayout({ owner }: { owner: Owner }) {
  const [range, setRange] = useState<ContributionRange>("year");
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(sidebarPreference) === "true");
  const { theme, setTheme } = useTheme();
  const { pathname } = useLocation();
  const label = Object.values(navigation).find(({ path }) => matchPath({ path, end: path !== navigation.projects.path }, pathname))?.label ?? "Overview";
  const nextTheme = theme === "dark" ? "light" : "dark";
  const ThemeIcon = theme === "dark" ? Sun : Moon;
  const SidebarIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const sidebarAction = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const profile = `https://github.com/${encodeURIComponent(owner.githubLogin)}`;
  const initial = owner.githubLogin.slice(0, 1).toUpperCase();
  const context: DashboardContext = { owner, profile, range, setRange };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    localStorage.setItem(sidebarPreference, String(collapsed));
  }, [collapsed]);

  return (
    <div className={cn(
      "min-h-svh min-[821px]:grid [&_:is(a,button,select,[tabindex]):focus-visible]:outline-2 [&_:is(a,button,select,[tabindex]):focus-visible]:outline-offset-2 [&_:is(a,button,select,[tabindex]):focus-visible]:outline-ring",
      collapsed ? "min-[821px]:grid-cols-[4.5rem_minmax(0,1fr)]" : "min-[821px]:grid-cols-[clamp(185px,15.25vw,254px)_minmax(0,1fr)]",
    )}>
      <aside id="dashboard-sidebar" className={cn(
        "flex min-w-0 flex-col border-border bg-[#fbfcfe] min-[821px]:sticky min-[821px]:top-0 min-[821px]:h-svh min-[821px]:border-r min-[821px]:pb-4 dark:bg-[#101114]",
        collapsed ? "min-[821px]:px-2" : "min-[821px]:px-3.5",
      )}>
        <Link
          className={cn(
            "flex min-h-14 w-fit items-center gap-3 px-4 text-[23px] font-bold tracking-tight min-[821px]:min-h-[67px]",
            collapsed ? "min-[821px]:w-full min-[821px]:justify-center min-[821px]:px-0" : "min-[821px]:px-3",
          )}
          to={navigation.overview.path}
          title={collapsed ? "DevHive" : undefined}
        >
          <Hexagon size={29} strokeWidth={2.1} className="fill-blue-100 text-blue-700 dark:fill-blue-950 dark:text-blue-300" aria-hidden="true" />
          <span className={collapsed ? "sr-only" : undefined}>DevHive</span>
        </Link>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2 min-[821px]:mt-4 min-[821px]:grid min-[821px]:overflow-visible min-[821px]:p-0" aria-label="Dashboard navigation">
          {Object.values(navigation).map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path !== navigation.projects.path}
              title={collapsed ? label : undefined}
              className={cn(
                "flex min-h-9 items-center rounded-lg text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-blue-100 aria-[current=page]:font-semibold aria-[current=page]:text-blue-700 min-[821px]:min-h-11 min-[821px]:last:mt-3 dark:aria-[current=page]:bg-[#172544] dark:aria-[current=page]:text-blue-300",
                collapsed ? "min-w-9 justify-center" : "gap-1.5 px-2.5 min-[821px]:gap-3 min-[821px]:px-3.5",
              )}
            >
              <Icon className="size-4 shrink-0 min-[821px]:size-5" aria-hidden="true" />
              <span className={collapsed ? "sr-only" : undefined}>{label}</span>
            </NavLink>
          ))}
        </nav>
        <Link
          className={cn(
            "mt-auto hidden items-center rounded-xl border border-border bg-card hover:bg-muted min-[821px]:flex",
            collapsed ? "justify-center p-1.5" : "gap-2.5 p-2.5",
          )}
          to={navigation.settings.path}
          aria-label={`Account settings for @${owner.githubLogin}`}
          title={collapsed ? "Account settings" : undefined}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted font-semibold" aria-hidden="true">{initial}</span>
          {!collapsed && (
            <>
              <span className="grid min-w-0 flex-1 text-[13px]"><strong className="truncate">{owner.githubLogin}</strong><small className="text-muted-foreground">Owner</small></span>
              <ChevronRight size={16} aria-hidden="true" />
            </>
          )}
        </Link>
      </aside>

      <div className="min-w-0">
        <header className="flex min-h-14 items-center justify-between gap-3 border-y border-border bg-[#fbfcfe] px-4 min-[821px]:min-h-[67px] min-[821px]:border-t-0 min-[821px]:px-7 dark:bg-[#101114]">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setCollapsed((current) => !current)}
              aria-label={sidebarAction}
              aria-controls="dashboard-sidebar"
              aria-expanded={!collapsed}
              title={sidebarAction}
            >
              <SidebarIcon size={18} aria-hidden="true" />
            </button>
            <span className="text-xl font-bold tracking-tight sm:text-[23px]">{label}</span>
          </div>
          <div className="inline-flex items-center gap-2 sm:gap-3">
            <a className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-[13px] font-semibold hover:bg-muted" href={profile} target="_blank" rel="noreferrer" aria-label={`Open @${owner.githubLogin} on GitHub`}>
              <GitBranch size={17} aria-hidden="true" />
              <span>GitHub</span><span className="ml-1 hidden items-center gap-2 whitespace-nowrap font-normal text-muted-foreground sm:inline-flex"><span className="size-1.5 rounded-full bg-green-500" aria-hidden="true" />Signed in</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            <button className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-muted" onClick={() => setTheme(nextTheme)} aria-label={`Switch to ${nextTheme} mode`} title={`Switch to ${nextTheme} mode`}>
              <ThemeIcon size={19} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="mx-auto grid min-w-0 gap-4 px-[clamp(16px,1.65vw,28px)] pt-5 pb-7 sm:gap-[18px]" id="dashboard-content">
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading page…</p>}>
            <Outlet context={context} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
