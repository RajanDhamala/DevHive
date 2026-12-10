import { ContributionsPanel } from "../dashboard/Contributions";
import { useDashboard } from "../dashboard/DashboardLayout";
import { pageTitle } from "../dashboard/styles";

export function GitHubPage() {
  const { owner, range, setRange } = useDashboard();
  return (
    <>
      <header><h1 className={pageTitle}>GitHub</h1></header>
      <ContributionsPanel githubId={owner.githubId} range={range} onRangeChange={setRange} />
    </>
  );
}
