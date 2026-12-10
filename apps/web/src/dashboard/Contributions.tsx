import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, GitBranch, GitCommitHorizontal, Link2, RotateCw } from "lucide-react";
import { Link } from "react-router";
import {
  ApiError, contributionKey, getContributions, sessionKey,
  type ContributionCalendar, type ContributionDay, type ContributionRange,
} from "../api";
import { cn } from "../lib/utils";
import { navigation } from "./navigation";
import { emptyIcon, panel, panelHeading, panelIcon, panelLink, panelTitle, panelTitleGroup, subtleButton } from "./styles";

const levels = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
} satisfies Record<ContributionDay["contributionLevel"], number>;

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" });
const numberFormat = new Intl.NumberFormat();
const weekdays = ["", "Mon", "", "Wed", "", "Fri", ""];
const heatColors = [
  "bg-slate-200 dark:bg-slate-800",
  "bg-green-200 dark:bg-[#1b4230]",
  "bg-green-400 dark:bg-[#24693e]",
  "bg-green-600 dark:bg-[#31974f]",
  "bg-green-800 dark:bg-[#51cc70]",
];

function contributionLabel(day: ContributionDay) {
  return `${numberFormat.format(day.contributionCount)} ${day.contributionCount === 1 ? "contribution" : "contributions"}`;
}

function formattedDate(day: ContributionDay) {
  return dayFormat.format(new Date(day.date));
}

function Heatmap({ calendar }: { calendar: ContributionCalendar }) {
  const [focusedDate, setFocusedDate] = useState<string>();
  const [selectedDate, setSelectedDate] = useState<string>();
  const [tooltip, setTooltip] = useState<{ day: ContributionDay; left: number; top: number; above: boolean }>();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const weeks = calendar.weeks.filter((week) => week.contributionDays.length);
  const days = weeks.flatMap((week) => week.contributionDays);
  const first = days[0];
  const last = days.at(-1);
  const selected = days.find((day) => day.date === selectedDate);
  const tabStop = days.some((day) => day.date === focusedDate) ? focusedDate : last?.date;

  useEffect(() => {
    const hide = () => setTooltip(undefined);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  function showTooltip(day: ContributionDay, button: HTMLButtonElement) {
    const rect = button.getBoundingClientRect();
    const above = rect.top > 70;
    setTooltip({
      day,
      above,
      left: Math.min(Math.max(rect.left + rect.width / 2, 108), window.innerWidth - 108),
      top: above ? rect.top - 7 : rect.bottom + 7,
    });
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, day: ContributionDay) {
    if (event.key === "Escape") {
      setTooltip(undefined);
      return;
    }
    const index = days.findIndex((entry) => entry.date === day.date);
    const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const step = steps[event.key];
    if (step === undefined) return;

    event.preventDefault();
    const next = days[index + step];
    if (next) buttons.current.get(next.date)?.focus();
  }

  if (!first || !last) return <p className="mt-6 text-sm text-muted-foreground">No calendar days returned for this period.</p>;

  const months = weeks.flatMap(({ contributionDays }, index) => {
    const firstOfMonth = contributionDays.find(({ date }) => date.endsWith("-01"));
    return firstOfMonth ? [{ date: firstOfMonth.date, column: index + 1 }] : [];
  });
  if (months[0]?.column > 3 || !months.length) months.unshift({ date: first.date, column: 1 });

  return (
    <div className="mt-4">
      <div className="overflow-x-auto pb-1" tabIndex={0} aria-label="Scrollable GitHub contribution calendar">
        <div
          className="grid w-[min(100%,calc(36px+var(--weeks)*clamp(14px,1.33vw,22px)))] min-w-[calc(36px+var(--weeks)*13px)] grid-cols-[31px_minmax(0,1fr)] grid-rows-[21px_auto] gap-x-1 gap-y-1 [--cell-height:clamp(11px,1vw,15px)]"
          style={{ "--weeks": weeks.length } as CSSProperties}
          role="group"
          aria-label={`${numberFormat.format(calendar.totalContributions)} GitHub contributions from ${dayFormat.format(new Date(first.date))} to ${dayFormat.format(new Date(last.date))}`}
        >
          <div className="col-start-2 grid grid-cols-[repeat(var(--weeks),minmax(0,1fr))] gap-1 text-xs text-muted-foreground" aria-hidden="true">
            {months.map(({ date, column }) => (
              <span key={date} style={{ gridColumn: column }}>{monthFormat.format(new Date(date))}</span>
            ))}
          </div>
          <div className="grid grid-rows-[repeat(7,var(--cell-height))] items-center gap-1 text-[11px] text-muted-foreground" aria-hidden="true">
            {weekdays.map((label, i) => <span key={i}>{label}</span>)}
          </div>
          <div className="grid grid-cols-[repeat(var(--weeks),minmax(0,1fr))] gap-1">
            {weeks.map(({ contributionDays }) => (
              <div className="grid grid-rows-[repeat(7,var(--cell-height))] gap-1" key={contributionDays[0].date}>
                {contributionDays.map((day) => (
                  <button
                    type="button"
                    className={cn("min-w-0 rounded-[3px] hover:ring-1 hover:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring", heatColors[levels[day.contributionLevel]])}
                    data-level={levels[day.contributionLevel]}
                    style={{ gridRow: day.weekday + 1 }}
                    key={day.date}
                    aria-label={`${contributionLabel(day)} on ${formattedDate(day)}`}
                    aria-pressed={selectedDate === day.date}
                    tabIndex={tabStop === day.date ? 0 : -1}
                    ref={(button) => {
                      if (button) buttons.current.set(day.date, button);
                      else buttons.current.delete(day.date);
                    }}
                    onPointerEnter={(event) => {
                      if (event.pointerType !== "touch") showTooltip(day, event.currentTarget);
                    }}
                    onPointerLeave={() => setTooltip(undefined)}
                    onFocus={(event) => {
                      setFocusedDate(day.date);
                      showTooltip(day, event.currentTarget);
                    }}
                    onBlur={() => setTooltip(undefined)}
                    onKeyDown={(event) => moveFocus(event, day)}
                    onClick={() => {
                      setSelectedDate(day.date);
                      setTooltip(undefined);
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div aria-live="polite">
          {selected && <><strong className="text-foreground">{formattedDate(selected)}</strong> · {contributionLabel(selected)}</>}
        </div>
        <div className="ml-auto flex items-center gap-1" aria-label="Contribution intensity from less to more">
          <span className="mr-1">Less</span>
          {heatColors.map((color, level) => <span aria-hidden="true" className={cn("size-3 rounded-[3px]", color)} data-level={level} key={color} />)}
          <span className="ml-1">More</span>
        </div>
      </div>
      {tooltip && createPortal(
        <div
          role="tooltip"
          className={cn("pointer-events-none fixed z-50 w-max max-w-52 -translate-x-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-center text-xs text-slate-50 shadow-lg dark:bg-slate-100 dark:text-slate-900", tooltip.above && "-translate-y-full")}
          style={{ left: tooltip.left, top: tooltip.top }}
        >
          <strong className="block">{contributionLabel(tooltip.day)}</strong>
          {formattedDate(tooltip.day)}
        </div>,
        document.body,
      )}
    </div>
  );
}

export function ContributionsPanel({
  githubId, range, onRangeChange,
}: {
  githubId: string;
  range: ContributionRange;
  onRangeChange: (range: ContributionRange) => void;
}) {
  const queryClient = useQueryClient();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const query = useQuery({
    queryKey: [...contributionKey, githubId, range, timeZone],
    queryFn: ({ signal }) => getContributions(range, timeZone, signal),
    staleTime: 5 * 60 * 1000,
    refetchInterval: (current) => current.state.data?.status === "ready" ? 5 * 60 * 1000 : false,
    gcTime: 15 * 60 * 1000,
    retry: (attempt, error) => attempt < 1 && (!(error instanceof ApiError) || error.status >= 500),
  });
  const unauthorized = query.error instanceof ApiError && query.error.status === 401;
  useEffect(() => {
    if (unauthorized) void queryClient.invalidateQueries({ queryKey: sessionKey });
  }, [queryClient, unauthorized]);

  const data = query.data?.status === "ready" ? query.data : null;

  return (
    <section className={cn(panel, "px-4 py-5 sm:px-6")} aria-labelledby="contributions-title">
      <header className={panelHeading}>
        <div className={panelTitleGroup}>
          <GitBranch size={21} className={panelIcon} aria-hidden="true" />
          <div>
            <h2 id="contributions-title" className={panelTitle}>GitHub Contributions</h2>
            {data && (
              <p className="mt-1 text-[13px] text-muted-foreground">{numberFormat.format(data.calendar.totalContributions)} contributions in the {range === "year" ? "last year" : "last 90 days"}</p>
            )}
          </div>
        </div>
        <div className="relative shrink-0">
          <select
            className="min-h-9 appearance-none rounded-lg border border-border bg-card pr-8 pl-2.5 text-[13px]"
            aria-label="Contribution date range"
            value={range}
            onChange={(event) => onRangeChange(event.currentTarget.value === "quarter" ? "quarter" : "year")}
          >
            <option value="year">Last year</option>
            <option value="quarter">Last 90 days</option>
          </select>
          <ChevronDown size={14} className="pointer-events-none absolute top-3 right-2.5 text-muted-foreground" aria-hidden="true" />
        </div>
      </header>
      {data ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 font-semibold text-foreground" title={`${data.today.date} · ${data.today.timeZone}`}>
              <GitCommitHorizontal size={15} aria-hidden="true" />
              {numberFormat.format(data.today.commitCount)} {data.today.commitCount === 1 ? "commit" : "commits"} today
            </span>
            <span className="text-muted-foreground">{numberFormat.format(data.today.contributionCount)} total {data.today.contributionCount === 1 ? "contribution" : "contributions"} today</span>
          </div>
          <Heatmap calendar={data.calendar} />
        </>
      ) : (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2.5 p-3 text-center text-sm text-muted-foreground" aria-live="polite">
          {query.isPending ? <p>Loading GitHub contributions…</p> : query.isError ? (
            <>
              <p>{query.error.message}</p>
              <button className={subtleButton} onClick={() => void query.refetch()} disabled={query.isFetching}>
                <RotateCw size={15} aria-hidden="true" /> Try again
              </button>
            </>
          ) : (
            <>
              <span className={emptyIcon}><Link2 size={20} aria-hidden="true" /></span>
              <p>Reconnect GitHub to see your contribution calendar and today’s commits.</p>
              <div className="flex flex-wrap justify-center gap-3">
                <a className={subtleButton} href="/api/auth/github">Reconnect GitHub</a>
                <Link className={panelLink} to={navigation.settings.path}>View setup</Link>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
