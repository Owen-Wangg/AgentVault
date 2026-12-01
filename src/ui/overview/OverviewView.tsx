"use client";

import { AlertTriangle, ArrowRight, Ban, Lock, type LucideIcon, PauseCircle, Wallet } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Micros } from "@/core/money";
import { Amount } from "@/ui/components/Amount";
import { DataState } from "@/ui/components/DataState";
import { StreamStatusBadge } from "@/ui/components/StreamStatusBadge";
import { ReasonTags } from "@/ui/components/ReasonTags";
import { Card, CardTitle, PageTitle, cn } from "@/ui/components/primitives";
import { fill } from "@/ui/copy";
import { LocalTime } from "@/ui/LocalTime";
import { useCopy } from "@/ui/ThemeProvider";
import { type Alert, RANGES, type Range, isCapped, summarize } from "@/ui/events/summarize";
import { type EventStreamOptions, useEventStream } from "@/ui/events/use-event-stream";
import { agentLabel } from "@/ui/feed/agent-label";
import { DecisionsChart, SpendChart } from "./Charts";
import { type Tour, TourCard } from "./TourCard";

/**
 * The overview page (UI-5): KPI cards, spend over time, decisions by
 * outcome, and recent alerts. `tour` is passed only for the public
 * sandbox, which then shows the "Start here" card first (UI-23).
 */
export function OverviewView({
  workspaceId,
  agentNames,
  now = Date.now,
  stream,
  tour,
}: {
  workspaceId: string;
  agentNames: Record<string, string>;
  now?: () => number;
  stream?: EventStreamOptions;
  tour?: Tour | undefined;
}) {
  const { t } = useCopy();
  const { events, status, ready, resume } = useEventStream(workspaceId, stream);
  const [range, setRange] = useState<Range>("day");
  // Recomputed when events arrive or the range changes; `now` is read then.
  const overview = useMemo(() => summarize(events, range, now()), [events, range, now]);

  return (
    <>
      <PageTitle
        actions={
          <div className="flex items-center gap-3">
            <StreamStatusBadge status={status} onResume={resume} />
            <label className="flex items-center gap-2 text-sm">
              <span className="text-text-muted">{t("overview.range")}</span>
              <select
                value={range}
                onChange={(e) => setRange(e.target.value as Range)}
                className="min-h-10 rounded-card border border-control-border bg-surface px-2 text-sm"
              >
                {RANGES.map((r) => (
                  <option key={r} value={r}>
                    {t(`range.${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        }
      >
        {t("overview.title")}
      </PageTitle>
      {tour ? <TourCard tour={tour} /> : null}
      <DataState status={ready || events.length > 0 ? "ready" : "loading"} empty="">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* UI-35: each card has one line of context; held stands out while anything waits. */}
          <Kpi icon={Wallet} label={t("overview.spend")} context={fill(t("overview.ctx.settled"), { n: String(overview.settledCount) })}>
            {isCapped(overview.spendMicros) ? "≥ " : null}
            <Amount value={overview.spendMicros} />
          </Kpi>
          <Kpi icon={Ban} tone="deny" label={t("overview.blocked")} context={fill(t("overview.ctx.denied"), { n: String(overview.decisions.deny) })}>
            {isCapped(overview.blockedMicros) ? "≥ " : null}
            <Amount value={overview.blockedMicros} />
          </Kpi>
          <Kpi
            icon={PauseCircle}
            tone={overview.pendingApprovals > 0 ? "hold" : undefined}
            label={t("overview.held")}
            context={
              overview.pendingApprovals > 0 ? (
                <>
                  {isCapped(overview.heldMicros) ? "≥ " : null}
                  <HeldContext amount={overview.heldMicros} />
                  <CardLink href="/approvals">{t("overview.ctx.review")}</CardLink>
                </>
              ) : (
                t("overview.ctx.noneHeld")
              )
            }
          >
            {overview.pendingApprovals}
          </Kpi>
          <Kpi
            icon={Lock}
            tone={overview.frozenAgents.length > 0 ? "deny" : undefined}
            label={t("overview.frozen")}
            context={overview.frozenAgents.length > 0 ? <CardLink href="/agents">{t("overview.ctx.frozen")}</CardLink> : t("overview.ctx.noneFrozen")}
          >
            {overview.frozenAgents.length}
          </Kpi>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardTitle>{t("overview.spendOverTime")}</CardTitle>
            <SpendChart series={overview.spendSeries} range={range} />
          </Card>
          <Card>
            <CardTitle>{t("overview.decisions")}</CardTitle>
            <DecisionsChart decisions={overview.decisions} />
          </Card>
        </div>
        <Card className="mt-4">
          <CardTitle>{t("overview.alerts")}</CardTitle>
          {overview.alerts.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">{t("overview.noAlerts")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {overview.alerts.map((a) => (
                <AlertItem key={`${a.kind}-${a.seq}`} alert={a} agentNames={agentNames} />
              ))}
            </ul>
          )}
        </Card>
      </DataState>
    </>
  );
}

const KPI_TONE = {
  hold: { card: "border-hold", value: "text-hold" },
  deny: { card: "", value: "text-deny" },
} as const;

function Kpi({
  icon: Icon,
  label,
  tone,
  context,
  children,
}: {
  icon: LucideIcon;
  label: string;
  tone?: keyof typeof KPI_TONE | undefined;
  context: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col", tone && KPI_TONE[tone].card)} data-tone={tone}>
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{label}</CardTitle>
        <Icon aria-hidden="true" className={cn("size-4 shrink-0 text-text-muted", tone && KPI_TONE[tone].value)} />
      </div>
      <p className={cn("mt-2 text-3xl font-semibold tabular-nums", tone && KPI_TONE[tone].value)}>{children}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-text-muted">{context}</p>
    </Card>
  );
}

/** "$1,380.00 waiting", with the amount exact (UI-11). */
function HeldContext({ amount }: { amount: Micros }) {
  const { t } = useCopy();
  const [before, after] = t("overview.ctx.held").split("{amount}");
  return (
    <span>
      {before}
      <Amount value={amount} />
      {after}
    </span>
  );
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 font-medium text-accent underline-offset-2 hover:underline">
      {children}
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}

function AlertItem({ alert, agentNames }: { alert: Alert; agentNames: Record<string, string> }) {
  const { t } = useCopy();
  const when = <LocalTime iso={alert.at} format="time" />;
  if (alert.kind === "frozen") {
    return (
      <li className="flex items-start gap-3 py-2 text-sm">
        <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-deny" />
        <span>
          <span className="font-medium">{agentLabel(agentNames, alert.agentId)}</span>: {t("agents.frozen")} · {when}
        </span>
      </li>
    );
  }
  if (alert.kind === "taint") {
    return (
      <li className="flex items-start gap-3 py-2 text-sm">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-hold" />
        <span className="min-w-0">
          <span className="font-medium">{agentLabel(agentNames, alert.agentId)}</span>: {t("agents.tainted")} · <span className="break-all font-mono text-xs">{alert.url}</span> ·{" "}
          {when}
        </span>
      </li>
    );
  }
  const { row } = alert;
  const Icon = row.decision === "deny" ? Ban : PauseCircle;
  return (
    <li className="flex items-start gap-3 py-2 text-sm">
      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${row.decision === "deny" ? "text-deny" : "text-hold"}`} />
      <span>
        <span className="font-medium">{agentLabel(agentNames, row.agentId)}</span> → {row.vendor} <Amount value={row.amountMicros} /> ·{" "}
        {when}
        {/* UI-34: short labels; the sentences are on hover and for screen readers. */}
        <ReasonTags codes={row.reasons.map((r) => r.code)} className="mt-1" />
      </span>
    </li>
  );
}
