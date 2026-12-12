import { ArrowUpRight, ChevronDown, Clock3 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { panelLink } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { deepSeekPeriod, peakHoursUtc, peakRates, pricingUrl } from "./deepseekRates";

const timeZone = "Asia/Kathmandu";
const timeOptions = { timeZone, hour: "numeric", minute: "2-digit" } as const;
const time = new Intl.DateTimeFormat("en-US", timeOptions);
const dayTime = new Intl.DateTimeFormat("en-US", { ...timeOptions, weekday: "short" });
const date = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
const hours = peakHoursUtc.map(([start, end]) =>
  time.formatRange(Date.UTC(2026, 0, 1, start), Date.UTC(2026, 0, 1, end))
).join(" and ");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 3 });

function duration(milliseconds: number) {
  const minutes = Math.ceil(milliseconds / 60_000);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${minutes}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function useCurrentMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      timer = window.setTimeout(refresh, 60_000 - current % 60_000);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return now;
}

export function DeepSeekPricing() {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const now = useCurrentMinute();
  const { peak, startsAt, endsAt, estimated } = deepSeekPeriod(now);
  return (
    <>
      <div className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold tabular-nums",
          peak ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300"
            : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300")}>
          <Clock3 size={14} aria-hidden="true" />
          {peak ? `Peak · ${duration(endsAt - now)} left` : "Off-peak · 50% off"}
        </span>
        <button type="button" className={cn(panelLink, "min-h-9 rounded-sm")} aria-expanded={open}
          aria-controls={detailsId} onClick={() => setOpen(!open)}>
          {open ? "Hide pricing" : "View pricing"}
          <ChevronDown size={15} className={open ? "rotate-180" : undefined} aria-hidden="true" />
        </button>
      </div>
      <div id={detailsId} hidden={!open} className="@container order-last min-w-0 basis-full sm:ml-13">
        <div className="grid items-center gap-3 rounded-lg bg-background p-3 text-[13px] @3xl:grid-cols-[minmax(0,auto)_minmax(27rem,1fr)] @3xl:gap-8 @3xl:px-4">
          <div className="grid gap-1.5">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <strong>{peak ? "Peak pricing" : "Off-peak pricing"}</strong>
              <span className="text-muted-foreground">{dayTime.format(now)} Nepal time</span>
            </p>
            <p>
              {peak ? "Current peak" : "Next peak"} · {date.format(startsAt)} ·{" "}
              <span className="whitespace-nowrap">{time.formatRange(startsAt, endsAt)} ({duration(endsAt - startsAt)})</span>
            </p>
            <p className="text-xs text-pretty text-muted-foreground">Peak hours run Mon–Fri, {hours}, excluding Chinese public holidays.</p>
            {estimated && <p className="text-xs text-muted-foreground">Estimated schedule. Holiday dates are available through 2027.</p>}
          </div>
          <PriceTable peak={peak} />
        </div>
      </div>
    </>
  );
}

function PriceTable({ peak }: { peak: boolean }) {
  return (
    <table className="w-full text-right text-xs tabular-nums @md:text-[13px] [&_th]:font-medium [&_td]:py-1">
      <caption className="sr-only">Current DeepSeek API prices in US dollars per million tokens</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="pb-1 text-left">
            <a href={pricingUrl} target="_blank" rel="noreferrer" aria-label="DeepSeek pricing in USD per million tokens" className="hover:text-foreground hover:underline">
              USD / 1M <span className="whitespace-nowrap">tokens <ArrowUpRight className="inline" aria-hidden="true" size={13} /></span>
            </a>
          </th>
          <th scope="col" className="pb-1 pl-2">Input <span className="hidden @md:inline">(uncached)</span></th>
          <th scope="col" className="pb-1 pl-2">Cached input</th>
          <th scope="col" className="pb-1 pl-2">Output</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {peakRates.map(({ model, input, cached, output }) => (
          <tr key={model}>
            <th scope="row" className="text-left">{model}</th>
            {[input, cached, output].map((rate, index) => (
              <td key={index} className="pl-2 font-semibold">
                {!peak && <s className="block text-xs font-normal text-muted-foreground @md:mr-2 @md:inline">
                  <span className="sr-only">Peak </span>{usd.format(rate)}
                </s>}
                {usd.format(peak ? rate : rate / 2)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
