// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { EventStreamOptions } from "@/ui/events/use-event-stream";
import { FeedView } from "./FeedView";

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

let seq = 0;
function decision(agent: string, vendor: string, amount: string, decision: string, codes: string[]) {
  seq += 1;
  return {
    workspace_id: "w1",
    seq,
    type: "decision",
    created_at: "2026-11-24T12:00:00.000Z",
    payload: { agent_id: agent, request: { vendor, tool: "x402.pay", amount_micros: amount }, decision, reasons: codes.map((code) => ({ code })) },
    prev_hash: "",
    hash: "",
  };
}

const flush = () => act(async () => await Promise.resolve());
const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

describe("<FeedView>", () => {
  it("UI-15: shows loading until the backlog arrives, then the empty message", async () => {
    render(<FeedView workspaceId="w1" agentNames={{}} stream={stream} />);
    expect(screen.getByRole("status", { busy: true })).toBeTruthy();
    act(() => FakeSource.last.emit("ready", { seq: 0 }));
    await flush();
    expect(screen.getByText(/No decisions yet/)).toBeTruthy();
  });

  it("UI-6: new decisions appear without a reload, newest first, with exact amounts and plain-language reasons", async () => {
    render(<FeedView workspaceId="w1" agentNames={{ a1: "billing-bot" }} stream={stream} />);
    act(() => {
      FakeSource.last.emit("audit", decision("a1", "nimbus-weather", "1500", "allow", []));
      FakeSource.last.emit("ready", {});
    });
    await flush();
    expect(bodyRows()).toHaveLength(1);
    act(() => FakeSource.last.emit("audit", decision("a2", "stripe", "480000000", "hold", ["HELD_TAINTED", "NEEDS_APPROVAL"])));
    await flush();
    const [first, second] = bodyRows();
    expect(first!.textContent).toContain("$480.00");
    expect(first!.textContent).toContain("Held: this session read untrusted content");
    expect(first!.textContent).toContain("agent a2");
    expect(second!.textContent).toContain("billing-bot");
    expect(second!.textContent).toContain("$0.0015");
    expect(second!.textContent).toContain("All checks passed.");
  });

  it("UI-34, UI-37: reasons are short labels with the sentence on hover, amounts are right-aligned, and held and denied rows carry an edge", async () => {
    render(<FeedView workspaceId="w1" agentNames={{}} stream={stream} />);
    act(() => {
      FakeSource.last.emit("audit", decision("a1", "nimbus-weather", "1500", "allow", []));
      FakeSource.last.emit("audit", decision("a1", "nimbus-weather", "9000000", "deny", ["OVER_TX_MAX"]));
      FakeSource.last.emit("audit", decision("a2", "stripe", "480000000", "hold", ["HELD_TAINTED"]));
      FakeSource.last.emit("ready", {});
    });
    await flush();
    const [held, denied, allowed] = bodyRows();
    const tag = within(held!).getByTitle("Held: this session read untrusted content, so refunds and payouts need approval.");
    expect(tag.querySelector("[aria-hidden]")!.textContent).toBe("Untrusted input");
    expect(held!.querySelector("td")!.className).toContain("border-l-hold");
    expect(denied!.querySelector("td")!.className).toContain("border-l-deny");
    expect(allowed!.querySelector("td")!.className).toContain("border-l-transparent");
    expect(held!.querySelectorAll("td")[3]!.className).toContain("text-right");
    // The reason filter lists the labels.
    expect(screen.getByRole("option", { name: "Untrusted input" })).toBeTruthy();
  });

  it("UI-25: a held payee change shows the requested account as text, and the applied change replaces it", async () => {
    render(<FeedView workspaceId="w1" agentNames={{}} stream={stream} />);
    const held = decision("a1", "acme-supplies", "0", "hold", ["HELD_TAINTED"]);
    const payload = held.payload as { request: Record<string, unknown> };
    payload.request = { ...payload.request, tool: "payee.update", args: { payee_ref: "acct_1AttackerPayout" } };
    act(() => {
      FakeSource.last.emit("audit", held);
      FakeSource.last.emit("ready", {});
    });
    await flush();
    const shown = screen.getByTestId("requested-payee");
    expect(shown.textContent).toBe("Requested payout account: acct_1AttackerPayout");
    expect(within(screen.getByRole("table")).queryByRole("link")).toBeNull();

    seq += 1;
    act(() =>
      FakeSource.last.emit("audit", {
        workspace_id: "w1",
        seq,
        type: "payee_updated",
        created_at: "2026-11-24T12:00:01.000Z",
        payload: { decision_seq: held.seq, rail: "stripe", old_ref: "acct_1AcmeSupplies", new_ref: "acct_1AttackerPayout" },
        prev_hash: "",
        hash: "",
      }),
    );
    await flush();
    expect(screen.queryByTestId("requested-payee")).toBeNull();
    expect(screen.getByTestId("payee-change").textContent).toContain("acct_1AcmeSupplies to acct_1AttackerPayout");
  });

  it("UI-6: filters by agent, decision, and reason", async () => {
    render(<FeedView workspaceId="w1" agentNames={{ a1: "billing-bot", a2: "research-bot" }} stream={stream} />);
    act(() => {
      FakeSource.last.emit("audit", decision("a1", "v", "1", "allow", []));
      FakeSource.last.emit("audit", decision("a2", "v", "2", "deny", ["VENDOR_NOT_ALLOWED"]));
      FakeSource.last.emit("audit", decision("a1", "v", "3", "hold", ["NEEDS_APPROVAL"]));
      // The server sends `ready` once the backlog is out.
      FakeSource.last.emit("ready", { seq: 3 });
    });
    await flush();
    expect(bodyRows()).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Agent"), { target: { value: "a1" } });
    expect(bodyRows()).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Decision"), { target: { value: "hold" } });
    expect(bodyRows()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Agent"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Decision"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "VENDOR_NOT_ALLOWED" } });
    expect(bodyRows().map((r) => r.textContent)).toEqual([expect.stringContaining("research-bot")]);
  });
});
