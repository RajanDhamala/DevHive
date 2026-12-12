import { useQuery } from "@tanstack/react-query";
import { lazy } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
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
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => getOwner(signal),
    staleTime: 30_000,
    retry: false,
  });

  if (session.isPending) return <SessionStatusPage />;
  if (session.isError && !session.data) return <SessionStatusPage onRetry={() => void session.refetch()} />;

  const owner = session.data;
  const login = { pathname: "/login", search: location.search };
  if (owner && location.pathname === "/" && location.hash) {
    const legacyRoute = Object.entries(navigation).find(([name]) => location.hash === "#" + name);
    if (legacyRoute) return <Navigate to={legacyRoute[1].path} replace />;
  }

  return (
    <Routes>
      <Route path="/login" element={owner ? <Navigate to={navigation.overview.path} replace /> : <LoginPage />} />
      <Route element={owner ? <DashboardLayout owner={owner} /> : <Navigate to={login} replace />}>
        <Route index element={<OverviewPage />} />
        <Route path={navigation.projects.path} element={<ProjectsPage />} />
        <Route path={projectDetailRoute} element={<ProjectDetailPage />} />
        <Route path={navigation.templates.path} element={<TemplatesPage />} />
        <Route path={navigation.tasks.path} element={<TasksPage />} />
        <Route path={navigation.agents.path} element={<AgentsPage key={owner?.id} />} />
        <Route path={navigation.approvals.path} element={<WorkspacePage area="approvals" />} />
        <Route path={navigation.github.path} element={<GitHubPage />} />
        <Route path={navigation.settings.path} element={<SettingsPage />} />
        <Route path="*" element={<Navigate to={navigation.overview.path} replace />} />
      </Route>
    </Routes>
  );
}
