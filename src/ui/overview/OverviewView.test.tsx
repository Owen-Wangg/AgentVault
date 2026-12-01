// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventStreamOptions } from "@/ui/events/use-event-stream";

// The charts need a real layout engine; their colors are checked by the chart code itself.
vi.mock("./Charts", () => ({ SpendChart: () => null, DecisionsChart: () => null }));
const { OverviewView } = await import("./OverviewView");

afterEach(cleanup);

class FakeSource extends EventTarget {
  static last: FakeSource;
  readyState = 1;
  constructor(readonly url: string) {
    super();
    FakeSource.last = this;
  }
  close() {}
  emit(type: string, data: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}
const stream: EventStreamOptions = { createEventSource: (url) => new FakeSource(url) as unknown as EventSource, onRetired: () => {} };

const NOW = Date.UTC(2026, 10, 24, 12, 0);
let seq = 0;
const ev = (type: string, payload: unknown) => {
  seq += 1;
  return { workspace_id: "w1", seq, type, created_at: new Date(NOW - 60_000).toISOString(), payload, prev_hash: "", hash: "" };
};
const decision = (decision: string, amount: string, codes: string[]) =>
  ev("decision", { agent_id: "a1", request: { vendor: "acme", tool: "payout.create", amount_micros: amount }, decision, reasons: codes.map((code) => ({ code })) });

const card = (label: string) => screen.getByRole("heading", { name: label }).closest("section")!;
const flush = () => act(async () => await Promise.resolve());

function mount(events: ReturnType<typeof ev>[]) {
  render(<OverviewView workspaceId="w1" agentNames={{ a1: "payout-bot" }} now={() => NOW} stream={stream} />);
  act(() => {
    for (const e of events) FakeSource.last.emit("audit", e);
    FakeSource.last.emit("ready", {});
  });
  return flush();
}

describe("<OverviewView>", () => {
  it("UI-35: each KPI card has a line of context, and the held card stands out with the amount waiting and a link", async () => {
    const allowed = decision("allow", "1500", []);
    const held = decision("hold", "900000000", ["HELD_TAINTED"]);
    await mount([
      allowed,
      ev("rail_result", { status: "settled", rail: "mock", decision_seq: allowed.seq, settled_micros: "1500" }),
      decision("deny", "9000", ["OVER_TX_MAX"]),
      held,
      ev("approval_created", { approval_id: "p1", decision_seq: held.seq }),
    ]);
    expect(card("Total spend").textContent).toContain("1 payments settled");
    expect(card("Blocked spend").textContent).toContain("1 requests denied");
    const heldCard = card("Held for approval");
    expect(heldCard.getAttribute("data-tone")).toBe("hold");
    expect(heldCard.textContent).toContain("$900.00 waiting");
    expect(within(heldCard).getByRole("link", { name: /Review/ }).getAttribute("href")).toBe("/approvals");
    expect(card("Agents frozen").textContent).toContain("No agents frozen");
  });

  it("UI-35: with nothing pending, the held card is plain and says so", async () => {
    await mount([decision("allow", "1500", [])]);
    const heldCard = card("Held for approval");
    expect(heldCard.getAttribute("data-tone")).toBeNull();
    expect(heldCard.textContent).toContain("Nothing waiting");
    expect(within(heldCard).queryByRole("link")).toBeNull();
  });

  it("UI-34: recent alerts show reason labels, with the sentence on hover", async () => {
    await mount([decision("hold", "900000000", ["HELD_TAINTED"])]);
    const alerts = card("Recent alerts");
    expect(within(alerts).getByTitle(/^Held: this session read untrusted content/).textContent).toContain("Untrusted input");
  });
});
