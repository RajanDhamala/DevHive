import { useState } from "react";
import { ArrowRight, Eye, FileText, Plus } from "lucide-react";
import { Link } from "react-router";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation } from "../dashboard/navigation";
import { pageTitle, panel, subtleButton } from "../dashboard/styles";
import { useTemplates, type TemplateSummary } from "../templates/api";
import { TemplateDialog } from "../templates/TemplateDialog";

export function TemplatesPage() {
  const { owner } = useDashboard();
  const templates = useTemplates(owner.id);
  const [selected, setSelected] = useState<TemplateSummary | "new">();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Templates</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Create, preview, and edit Markdown instructions you reuse across projects.</p>
        </div>
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:opacity-90" onClick={() => setSelected("new")}>
          <Plus size={18} aria-hidden="true" /> New template
        </button>
      </header>

      {templates.isPending && <p role="status" className="text-sm text-muted-foreground">Loading templates…</p>}
      {templates.isError && (
        <div className="grid gap-3 text-sm">
          <p role="alert" className="text-destructive">{templates.error.message}</p>
          <button type="button" className={subtleButton} onClick={() => void templates.refetch()}>Try again</button>
        </div>
      )}
      {templates.data && <ul className="grid gap-4 lg:grid-cols-2">
        {templates.data.map((template) => (
          <li key={template.id} className={`${panel} flex flex-col`}>
            <div className="flex flex-1 items-start gap-3 px-4 py-5 sm:px-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                <FileText size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 wrap-anywhere">
                <h2 className="font-semibold">{template.name}</h2>
                {template.description && <p className="mt-0.5 text-sm text-muted-foreground">{template.description}</p>}
              </div>
            </div>
            <footer className="flex flex-wrap justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <button type="button" className={subtleButton} onClick={() => setSelected(template)} aria-label={`View and edit ${template.name}`}>
                <Eye size={15} aria-hidden="true" /> View and edit
              </button>
              <Link className={subtleButton} to={`${navigation.projects.path}?template=${template.id}`} aria-label={`Use ${template.name} template`}>
                Use template <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </footer>
          </li>
        ))}
      </ul>}
      {selected && <TemplateDialog ownerId={owner.id} summary={selected === "new" ? undefined : selected} onClose={() => setSelected(undefined)} />}
    </>
  );
}
