"use client";

import { Check, Clock, ShieldAlert, X } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Amount } from "@/ui/components/Amount";
import { DataState, type DataStatus } from "@/ui/components/DataState";
import { StreamStatusBadge } from "@/ui/components/StreamStatusBadge";
import { Badge, Button, Card, PageTitle } from "@/ui/components/primitives";
import type { Copy, UiKey } from "@/ui/copy";
import { useCopy } from "@/ui/ThemeProvider";
import { type EventStreamOptions, useEventStream } from "@/ui/events/use-event-stream";
import { agentLabel } from "@/ui/feed/agent-label";
import { type InboxApproval, approvalTitle, parseApprovals, timeLeft } from "./approval-view";

export interface ApprovalsApi {
  list: () => Promise<{ status: number; body: unknown }>;
  act: (id: string, action: "approve" | "deny") => Promise<{ status: number; body: unknown }>;
}

/** Arguments the inbox can name (UI-9), in the order they're shown. */
const ARG_LABELS = [
  ["payee_ref", "approvals.arg.payeeRef"],
  ["rail", "approvals.arg.rail"],
  ["payment_ref", "approvals.arg.paymentRef"],
] as const satisfies readonly (readonly [string, UiKey])[];
const RAIL_NAMES: Readonly<Record<string, UiKey>> = { stripe: "audit.rail.stripe", x402: "audit.rail.x402", paypal: "audit.rail.paypal" };

/** A card's arguments with plain labels, known ones first; any other keeps its field name, so nothing is hidden. */
export function argRows(args: Readonly<Record<string, string>>, c: Copy): { key: string; label: string; value: string }[] {
  const known = ARG_LABELS.filter(([key]) => Object.hasOwn(args, key)).map(([key, label]) => {
    const value = args[key] ?? "";
    const rail = key === "rail" && Object.hasOwn(RAIL_NAMES, value) ? RAIL_NAMES[value] : undefined;
    return { key, label: c.t(label), value: rail ? c.t(rail) : value };
  });
  const names = new Set<string>(ARG_LABELS.map(([key]) => key));
  const rest = Object.entries(args)
    .filter(([key]) => !names.has(key))
    .map(([key, value]) => ({ key, label: key, value }));
  return [...known, ...rest];
}

const asJson = async (response: Response) => ({ status: response.status, body: await response.json().catch(() => null) });

export const httpApprovalsApi: ApprovalsApi = {
  list: async () => asJson(await fetch("/api/v1/approvals?status=pending", { cache: "no-store" })),
  act: async (id, action) =>
    asJson(await fetch(`/api/v1/approvals/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) })),
};

/** Events that can change the pending list. */
const APPROVAL_EVENTS = new Set(["approval_created", "approval_decided", "approval_expired", "approval_executed"]);

type Outcome = { id: string; tone: "allow" | "hold" | "deny"; text: string };

/** What happened after approve or deny, in plain language (HITL-2 to HITL-6). */
function outcomeOf(id: string, status: number, body: unknown, { t, reasonText }: Copy): Outcome {
  const b = (body ?? {}) as { status?: unknown; error?: unknown; reasons?: unknown };
  if (status === 200 && b.status === "executed") return { id, tone: "allow", text: t("approvals.executed") };
  if (status === 200 && b.status === "denied") return { id, tone: "deny", text: t("approvals.denied") };
  if (status === 200 && b.status === "failed_recheck") {
    const codes = Array.isArray(b.reasons) ? b.reasons.map((r) => String((r as { code?: unknown }).code ?? "")).filter(Boolean) : [];
    return { id, tone: "deny", text: [t("approvals.failedRecheck"), ...codes.map((c) => reasonText(c))].join(" ") };
  }
  if (status === 409 && b.error === "APPROVAL_EXPIRED") return { id, tone: "hold", text: t("approvals.expiredConflict") };
  if (status === 409) return { id, tone: "hold", text: t("approvals.notPending") };
  if (status === 429) return { id, tone: "hold", text: t("error.rateLimited") };
  if (status === 401) return { id, tone: "hold", text: t("error.unauthorized") };
  return { id, tone: "deny", text: t("error.generic") };
}

/** The current time, ticking every second for the countdowns. */
function useNow(now: () => number): number {
  const [value, setValue] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setValue(now()), 1000);
    return () => clearInterval(timer);
  }, [now]);
  return value;
}

/**
 * The approvals inbox (UI-9): each pending approval with its request,
 * reasons, taint source, and time left, and approve and deny buttons.
 * It reloads the list when the event stream reports an approval change,
 * so a hold shows up without a page reload.
 */
export function ApprovalsInbox({
  workspaceId,
  canAct,
  agentNames,
  api = httpApprovalsApi,
  now = Date.now,
  stream,
}: {
  workspaceId: string;
  canAct: boolean;
  agentNames: Record<string, string>;
  api?: ApprovalsApi;
  now?: () => number;
  stream?: EventStreamOptions;
}) {
  const copy = useCopy();
  const { t } = copy;
  const [approvals, setApprovals] = useState<InboxApproval[]>([]);
  const [status, setStatus] = useState<DataStatus>("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const clock = useNow(now);
  const { events, status: streamStatus, resume } = useEventStream(workspaceId, stream);

  const load = useCallback(async () => {
    try {
      const r = await api.list();
      if (r.status !== 200) throw new Error(String(r.status));
      const list = parseApprovals(r.body).filter((a) => a.status === "pending");
      setApprovals(list);
      setStatus(list.length === 0 ? "empty" : "ready");
    } catch {
      setStatus("error");
    }
  }, [api]);

  // Reload on the first render and whenever an approval event arrives.
  const lastApprovalSeq = events.reduce((seq, e) => (APPROVAL_EVENTS.has(e.type) ? e.seq : seq), 0);
  const loaded = useRef<number | null>(null);
  useEffect(() => {
    if (loaded.current === lastApprovalSeq) return;
    loaded.current = lastApprovalSeq;
    void load();
  }, [lastApprovalSeq, load]);

  async function act(approval: InboxApproval, action: "approve" | "deny") {
    setBusy(approval.id);
    try {
      const r = await api.act(approval.id, action);
      setOutcome(outcomeOf(approval.id, r.status, r.body, copy));
    } catch {
      setOutcome({ id: approval.id, tone: "deny", text: t("error.generic") });
    } finally {
      setBusy(null);
      await load();
    }
  }

  return (
    <>
      <PageTitle actions={<StreamStatusBadge status={streamStatus} onResume={resume} />}>{t("approvals.title")}</PageTitle>
      <p role="status" aria-live="polite" className="mb-4 text-sm">
        {outcome ? <Badge tone={outcome.tone}>{outcome.text}</Badge> : null}
      </p>
      <DataState status={status} empty={t("approvals.empty")} onRetry={() => void load()}>
        <ul className="flex flex-col gap-4">
          {approvals.map((a) => (
            <li key={a.id}>
              <ApprovalCard approval={a} agentNames={agentNames} now={clock} canAct={canAct} busy={busy === a.id} onAct={(action) => void act(a, action)} />
            </li>
          ))}
        </ul>
      </DataState>
    </>
  );
}

function ApprovalCard({
  approval: a,
  agentNames,
  now,
  canAct,
  busy,
  onAct,
}: {
  approval: InboxApproval;
  agentNames: Record<string, string>;
  now: number;
  canAct: boolean;
  busy: boolean;
  onAct: (action: "approve" | "deny") => void;
}) {
  const copy = useCopy();
  const { t, reasonText } = copy;
  const left = timeLeft(a.expiresAt, now);
  const titleId = `approval-${a.id}`;
  const metaId = `approval-${a.id}-meta`;
  return (
    // UI-36: the card's name is both lines, so it still names the agent, tool, and vendor.
    <Card aria-labelledby={`${titleId} ${metaId}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold">
            <ApprovalTitle approval={a} />
          </h2>
          <p id={metaId} className="mt-0.5 text-sm text-text-muted">
            {agentLabel(agentNames, a.agentId)} → <span className="font-mono">{a.tool}</span> · {a.vendor}
          </p>
        </div>
        <Badge tone={left ? "hold" : "deny"}>
          <Clock aria-hidden="true" className="size-3" />
          {left ? (
            <>
              <span className="sr-only">{t("approvals.timeLeft")}: </span>
              <span className="font-mono">{left}</span>
            </>
          ) : (
            t("approvals.expired")
          )}
        </Badge>
      </div>
      {Object.keys(a.args).length > 0 ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
          {argRows(a.args, copy).map(({ key, label, value }) => (
            <div key={key} className="contents">
              <dt className="text-text-muted">{label}</dt>
              <dd className="break-all font-mono">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ul className="mt-3 flex flex-col gap-1 text-sm">
        {a.reasons.map((r) => (
          <li key={r.code} className="flex gap-2">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-hold" />
            {reasonText(r.code)}
          </li>
        ))}
      </ul>
      {a.taintSource ? (
        <p className="mt-2 text-sm">
          <span className="text-text-muted">{t("approvals.taintSource")} </span>
          {/* Shown as text, never as a link: it's the untrusted page itself (security-standards §3). */}
          <span className="break-all font-mono">{a.taintSource}</span>
        </p>
      ) : null}
      {canAct ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy || !left} onClick={() => onAct("approve")} aria-label={`${t("approvals.approve")}: ${a.tool} ${a.vendor}`}>
            <Check aria-hidden="true" className="size-4" />
            {t("approvals.approve")}
          </Button>
          <Button variant="danger" disabled={busy || !left} onClick={() => onAct("deny")} aria-label={`${t("approvals.deny")}: ${a.tool} ${a.vendor}`}>
            <X aria-hidden="true" className="size-4" />
            {t("approvals.deny")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * What approving would do, in plain language (UI-36). The account a
 * payee change would switch to is emphasized, as text, never a link.
 */
function ApprovalTitle({ approval: a }: { approval: InboxApproval }) {
  const { t } = useCopy();
  const title = approvalTitle(a);
  const slots: Record<string, ReactNode> = {
    vendor: a.vendor,
    tool: <span className="font-mono">{a.tool}</span>,
    amount: <Amount value={a.amountMicros} />,
    payee: title.kind === "payee" ? <span className="break-all font-mono text-deny">{title.payee}</span> : null,
  };
  // Split the copy string on its {slots} so the parts can be styled; odd entries are slot names.
  const parts = t(`approvals.title.${title.kind}`).split(/\{(\w+)\}/);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>{i % 2 === 1 ? (slots[part] ?? `{${part}}`) : part}</Fragment>
      ))}
    </>
  );
}
