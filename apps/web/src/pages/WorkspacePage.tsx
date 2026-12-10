import { navigation, type WorkspaceArea } from "../dashboard/navigation";
import { pageTitle } from "../dashboard/styles";
import { WorkspacePanel } from "../dashboard/WorkspacePanel";

export function WorkspacePage({ area }: { area: WorkspaceArea }) {
  return (
    <>
      <header><h1 className={pageTitle}>{navigation[area].label}</h1></header>
      <WorkspacePanel area={area} />
    </>
  );
}
