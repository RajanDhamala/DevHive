import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect } from "react";
import { matchPath, Navigate, Route, Routes, useLocation } from "react-router";
import { getOwner, sessionKey } from "./api";
import { DashboardLayout } from "./dashboard/DashboardLayout";
import { navigation, projectDetailRoute } from "./dashboard/navigation";
import { LoginPage, SessionStatusPage } from "./pages/LoginPage";

const OverviewPage = lazy(() => import("./pages/OverviewPage").then(({ OverviewPage }) => ({ default: OverviewPage })));
const ProjectsPage = lazy(() => import("./pages/ProjectsPage").then(({ ProjectsPage }) => ({ default: ProjectsPage })));
const ProjectDetailPage = lazy(() => import("./pages/ProjectDetailPage").then(({ ProjectDetailPage }) => ({ default: ProjectDetailPage })));
const TemplatesPage = lazy(() => import("./pages/TemplatesPage").then(({ TemplatesPage }) => ({ default: TemplatesPage })));
const TasksPage = lazy(() => import("./pages/TasksPage").then(({ TasksPage }) => ({ default: TasksPage })));
const AgentsPage = lazy(() => import("./pages/AgentsPage").then(({ AgentsPage }) => ({ default: AgentsPage })));
const WorkspacePage = lazy(() => import("./pages/WorkspacePage").then(({ WorkspacePage }) => ({ default: WorkspacePage })));
const GitHubPage = lazy(() => import("./pages/GitHubPage").then(({ GitHubPage }) => ({ default: GitHubPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then(({ SettingsPage }) => ({ default: SettingsPage })));

export default function App() {
  const location = useLocation();
  const queryClient = useQueryClient();
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => getOwner(signal),
    staleTime: 30_000,
    retry: false,
  });

  const owner = session.data;
  useEffect(() => {
    if (owner === null) {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== sessionKey[0] });
    }
  }, [owner, queryClient]);

  if (matchPath("/login", location.pathname)) {
    if (owner) return <Navigate to={navigation.overview.path} replace />;
    return <LoginPage onRetry={session.isError ? () => void session.refetch() : undefined} />;
  }

  if (!owner) {
    if (session.isLoading) return <SessionStatusPage />;
    return <Navigate to={{ pathname: "/login", search: location.search }} replace />;
  }

  if (location.pathname === "/" && location.hash) {
    const legacyRoute = Object.entries(navigation).find(([name]) => location.hash === "#" + name);
    if (legacyRoute) return <Navigate to={legacyRoute[1].path} replace />;
  }

  return (
    <Routes>
      <Route element={<DashboardLayout owner={owner} />}>
        <Route index element={<OverviewPage />} />
        <Route path={navigation.projects.path} element={<ProjectsPage />} />
        <Route path={projectDetailRoute} element={<ProjectDetailPage />} />
        <Route path={navigation.templates.path} element={<TemplatesPage />} />
        <Route path={navigation.tasks.path} element={<TasksPage />} />
        <Route path={navigation.agents.path} element={<AgentsPage key={owner.id} />} />
        <Route path={navigation.approvals.path} element={<WorkspacePage area="approvals" />} />
        <Route path={navigation.github.path} element={<GitHubPage />} />
        <Route path={navigation.settings.path} element={<SettingsPage />} />
        <Route path="*" element={<Navigate to={navigation.overview.path} replace />} />
      </Route>
    </Routes>
  );
}
