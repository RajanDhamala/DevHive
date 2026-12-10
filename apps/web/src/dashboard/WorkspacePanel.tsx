import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { cn } from "../lib/utils";
import { navigation, workspaceAreas, type WorkspaceArea } from "./navigation";
import { emptyIcon, panel, panelHeading, panelIcon, panelLink, panelTitle, panelTitleGroup, summaryEmpty } from "./styles";

export function WorkspacePanel({ area, link }: { area: WorkspaceArea; link?: boolean }) {
  const { title, message } = workspaceAreas[area];
  const { path, icon: Icon } = navigation[area];
  return (
    <section className={cn(panel, "min-h-52 p-4 sm:p-5")}>
      <header className={panelHeading}>
        <div className={panelTitleGroup}>
          <Icon size={19} className={panelIcon} aria-hidden="true" />
          <h2 className={panelTitle}>{title}</h2>
        </div>
        {link && <Link className={panelLink} to={path}>View all <ArrowRight size={15} aria-hidden="true" /></Link>}
      </header>
      <div className={summaryEmpty}>
        <span className={emptyIcon}><Icon size={20} aria-hidden="true" /></span>
        <p>{message}</p>
      </div>
    </section>
  );
}
