import { Bot, FileText, Folder, GitBranch, House, ListChecks, Settings, ShieldCheck } from "lucide-react";

export const navigation = {
  overview: { path: "/", label: "Overview", icon: House },
  projects: { path: "/projects", label: "Projects", icon: Folder },
  templates: { path: "/templates", label: "Templates", icon: FileText },
  tasks: { path: "/tasks", label: "Tasks", icon: ListChecks },
  agents: { path: "/agents", label: "Agents", icon: Bot },
  approvals: { path: "/approvals", label: "Approvals", icon: ShieldCheck },
  github: { path: "/github", label: "GitHub", icon: GitBranch },
  settings: { path: "/settings", label: "Settings", icon: Settings },
} as const;

export const projectDetailRoute = `${navigation.projects.path}/:projectId`;
export const projectPath = (id: string) => `${navigation.projects.path}/${encodeURIComponent(id)}`;

export const workspaceAreas = {
  projects: { title: "Active Projects", metric: "Projects", message: "Project tracking isn’t set up yet." },
  tasks: { title: "Pending Tasks", metric: "Pending Tasks", message: "Task tracking isn’t set up yet." },
  agents: { title: "Active Agents", metric: "Active Agents", message: "Agent management isn’t set up yet." },
  approvals: { title: "Pending Approvals", metric: "Pending Approvals", message: "The approval queue isn’t set up yet." },
} as const;

export type WorkspaceArea = keyof typeof workspaceAreas;
export const workspaceRoutes = Object.keys(workspaceAreas) as WorkspaceArea[];
