import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Link } from "react-router";
import { navigation } from "../dashboard/navigation";
import { panel, panelLink, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { projectDetailKey, queueProjectCheckout, type ProjectDetail } from "./api";

export function ProjectWorkspace({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const queryClient = useQueryClient();
  const queue = useMutation({
    mutationFn: () => queueProjectCheckout(project.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, project.id), exact: true }),
  });

  const status = project.checkoutStatus;
  return (
    <section aria-labelledby="project-workspace-title" className={cn(panel, "grid gap-2 p-4 sm:p-5")}>
      <h2 id="project-workspace-title" className={panelTitle}>Runner workspace</h2>
      {project.workspacePath && (
        <>
          <p className="text-sm text-muted-foreground" role="status">{!project.repositoryUrl ? "Local checkout" : status === "READY" ? "Checkout ready" : "Existing checkout"}</p>
          <code className="rounded-md bg-background px-2 py-1.5 text-xs wrap-anywhere">{project.workspacePath}</code>
        </>
      )}
      {status === "QUEUED" && (
        <>
          <p className="text-sm text-muted-foreground" role="status">{project.workspacePath ? "Repository URL update queued." : "Queued for checkout. The runner processes it when available."}</p>
          <Link to={navigation.overview.path} className={cn(panelLink, "w-fit")}>Runner controls</Link>
        </>
      )}
      {status === "CLONING" && <p className="text-sm text-muted-foreground" role="status">Cloning the repository…</p>}
      {status === "FAILED" && <p className="text-sm text-destructive" role="alert">{project.workspacePath ? "The runner could not update the checkout’s repository URL." : "Checkout failed. Check that the GitHub repository is public and reachable."}</p>}
      {!status && <p className="text-sm text-muted-foreground">{project.canCheckout ? "This project is ready to be cloned into the runner." : "Use your own checkout for this project."}</p>}
      {project.canCheckout && (!status || status === "FAILED") && (
        <button type="button" className={subtleButton} disabled={queue.isPending} onClick={() => queue.mutate()}>
          <Download size={15} aria-hidden="true" /> {queue.isPending ? "Queuing…" : project.workspacePath ? "Retry repository URL update" : status === "FAILED" ? "Retry checkout" : "Clone repository"}
        </button>
      )}
      {queue.isError && <p role="alert" className="text-sm text-destructive">{queue.error.message}</p>}
    </section>
  );
}
