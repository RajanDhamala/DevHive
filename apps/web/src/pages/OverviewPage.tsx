import { Activity, ArrowRight, Folder } from "lucide-react";
import { Link } from "react-router";
import { useAgents } from "../agents/api";
import { ContributionsPanel } from "../dashboard/Contributions";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation, workspaceAreas, workspaceRoutes, type WorkspaceArea } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelHeading, panelIcon, panelLink, panelTitle, panelTitleGroup, summaryEmpty, summaryGrid } from "../dashboard/styles";
import { WorkspacePanel } from "../dashboard/WorkspacePanel";
import { cn } from "../lib/utils";
import { useProjects, type Project } from "../projects/api";
import { RunnerPanel } from "../runner/RunnerPanel";
import { useTasks } from "../tasks/api";

function RecentActivity() {
  return (
    <section className={cn(panel, "min-h-52 p-4 sm:p-5")}>
      <header className={panelHeading}>
        <div className={panelTitleGroup}>
          <Activity size={19} className={panelIcon} aria-hidden="true" />
          <h2 className={panelTitle}>Recent Activity</h2>
        </div>
      </header>
      <div className={summaryEmpty}>
        <span className={emptyIcon}><Activity size={20} aria-hidden="true" /></span>
        <p>Activity history isn’t available yet.</p>
      </div>
    </section>
  );
}

function ActiveProjects({ projects }: { projects: Project[] | undefined }) {
  const active = projects?.filter(({ status }) => status === "IN_PROGRESS");

  return (
    <section className={cn(panel, "min-h-52 p-4 sm:p-5")}>
      <header className={panelHeading}>
        <div className={panelTitleGroup}>
          <Folder size={19} className={panelIcon} aria-hidden="true" />
          <h2 className={panelTitle}>Active Projects</h2>
        </div>
        <Link className={panelLink} to={navigation.projects.path}>View all <ArrowRight size={15} aria-hidden="true" /></Link>
      </header>
      {active?.length ? (
        <ul className="mt-3 divide-y divide-border">
          {active.slice(0, 4).map((project) => (
            <li className="flex items-center gap-2 py-2.5 text-sm font-medium" key={project.id}>
              <span className="size-1.5 shrink-0 rounded-full bg-blue-500" aria-hidden="true" />
              <span className="truncate">{project.name}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className={summaryEmpty}>
          <span className={emptyIcon}><Folder size={20} aria-hidden="true" /></span>
          <p>{projects ? "No projects in progress." : "Project status is unavailable."}</p>
        </div>
      )}
    </section>
  );
}

export function OverviewPage() {
  const { owner, range, setRange } = useDashboard();
  const projects = useProjects(owner.id);
  const tasks = useTasks(owner.id);
  const agents = useAgents(owner.id);
  const metrics: Partial<Record<WorkspaceArea, { count?: number; pending: boolean; label: string }>> = {
    projects: { count: projects.data?.length, pending: projects.isPending, label: "All statuses" },
    tasks: { count: tasks.data?.filter((task) => task.status === "PENDING").length, pending: tasks.isPending, label: "Across projects" },
    agents: { count: agents.data?.agents.length, pending: agents.isPending, label: "Registered planners" },
  };

  return (
    <>
      <header>
        <h1 className={pageTitle}>Welcome to DevHive</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your projects, agents, and development workflow.</p>
      </header>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 min-[900px]:grid-cols-4" aria-label="Workspace metrics">
        {workspaceRoutes.map((area) => {
          const { icon: Icon, path } = navigation[area];
          const metric = metrics[area];
          return (
            <Link className={cn(panel, "flex min-h-27 items-start gap-2.5 p-3 hover:border-ring sm:min-h-32 sm:gap-[clamp(10px,1.1vw,20px)] sm:p-[clamp(12px,1.4vw,22px)]")} to={path} key={area}>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground xl:size-12">
                <Icon className="size-5 xl:size-6" aria-hidden="true" />
              </span>
              <span className="grid gap-1">
                <span className="text-[13px] font-semibold sm:text-sm">{workspaceAreas[area].metric}</span>
                <strong className="text-[29px] leading-none font-bold tracking-tight" aria-hidden={metric?.count === undefined}>{metric?.count ?? "—"}</strong>
                <span className="text-xs text-muted-foreground">{metric?.count !== undefined ? metric.label : metric?.pending ? "Loading…" : "Unavailable"}</span>
              </span>
            </Link>
          );
        })}
      </div>
      <RunnerPanel ownerId={owner.id} />
      <ContributionsPanel githubId={owner.githubId} range={range} onRangeChange={setRange} />
      <div className={summaryGrid}>
        <ActiveProjects projects={projects.data} />
        <RecentActivity />
        <WorkspacePanel area="approvals" link />
      </div>
    </>
  );
}
