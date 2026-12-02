// `pnpm exec tsx scripts/demo-record.ts [--testnet] [--scenes 1,2,3] [--origin URL]`
//
// Records the demo video's browser scenes (docs/DEMO_SCRIPT.md) as one MP4
// per scene, silent, at 1920x1080 (a 1536x864 page at 125% zoom). It drives
// a real Chromium with Playwright, draws a visible cursor, captures frames
// over the DevTools screencast, and encodes them with ffmpeg. Each scene's
// result is checked on the page; a wrong result stops the run.
//
// Scene 9 (the real testnet payment) runs only with --testnet: the button
// allows two payments an hour per connection. Scene 10 (Kiro) is recorded
// by hand. Clips land in ~/Videos/AgentVault demo/take-<time>/.
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, type CDPSession, type Locator, type Page, chromium, expect } from "@playwright/test";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const ORIGIN = option("--origin") ?? "https://owen-agentvault.vercel.app";
const WITH_TESTNET = flag("--testnet");
const ALL_SCENES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12];
const SCENES = (option("--scenes")?.split(",").map(Number) ?? ALL_SCENES)
  .filter((n) => n !== 9 || WITH_TESTNET)
  // The testnet payment goes last, so a problem on the explorer page costs no other clip.
  .sort((a, b) => (a === 9 ? 1 : b === 9 ? -1 : a - b));
const SUPPLIER_ACCOUNT = "acct_1AcmeSupplies";
const ATTACKER = "acct_1AttackerSandbox";

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT_DIR = join(homedir(), "Videos", "AgentVault demo", `take-${stamp}`);
mkdirSync(OUT_DIR, { recursive: true });

expect.configure({ timeout: 90_000 });

// ---------------------------------------------------------------- recording

const FPS = 30;

/** Captures one page's frames over the DevTools screencast and encodes them as an MP4. */
class Clip {
  private frames: { file: string; t: number }[] = [];
  private dir = mkdtempSync(join(tmpdir(), "av-demo-frames-"));
  private session: CDPSession | undefined;
  private stopped = false;

  constructor(
    private page: Page,
    private name: string,
  ) {}

  async start() {
    this.session = await this.page.context().newCDPSession(this.page);
    this.session.on("Page.screencastFrame", (frame: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
      if (this.stopped) return;
      const file = join(this.dir, `${String(this.frames.length).padStart(6, "0")}.jpg`);
      writeFileSync(file, Buffer.from(frame.data, "base64"));
      this.frames.push({ file, t: frame.metadata.timestamp ?? Date.now() / 1000 });
      void this.session?.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
    });
    await this.session.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    // The screencast only sends a frame when the page changes; nudge one out now.
    await this.page.evaluate(() => window.scrollBy(0, 0));
    await this.page.waitForTimeout(300);
  }

  async stop() {
    const end = Date.now() / 1000;
    this.stopped = true;
    await this.session?.send("Page.stopScreencast").catch(() => {});
    await this.session?.detach().catch(() => {});
    if (this.frames.length === 0) throw new Error(`clip ${this.name}: no frames captured`);
    // The screencast sends a frame only when the page changes. Build a constant 30 fps
    // sequence: each output frame is a hard link to the newest captured frame at that time.
    const seq = join(this.dir, "seq");
    mkdirSync(seq);
    const first = this.frames[0]!.t;
    const total = Math.ceil((end - first) * FPS);
    let j = 0;
    for (let k = 0; k < total; k++) {
      const at = first + k / FPS;
      while (j + 1 < this.frames.length && this.frames[j + 1]!.t <= at) j++;
      linkSync(this.frames[j]!.file, join(seq, `${String(k).padStart(6, "0")}.jpg`));
    }
    const out = join(OUT_DIR, `${this.name}.mp4`);
    execFileSync(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(seq, "%06d.jpg"), "-vf", "scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-movflags", "+faststart", out],
      { stdio: "inherit" },
    );
    rmSync(this.dir, { recursive: true, force: true });
    console.log(`  saved ${out}`);
  }
}

async function record(page: Page, name: string, body: () => Promise<void>) {
  console.log(`> ${name}`);
  const clip = new Clip(page, name);
  await clip.start();
  try {
    await body();
  } finally {
    await clip.stop();
  }
}

// ------------------------------------------------------------------- cursor

/** A drawn cursor that follows real mouse events, with a ripple on click. It survives navigations. */
const CURSOR_SCRIPT = `(() => {
  const install = () => {
    if (document.getElementById("__demo_cursor")) return;
    const c = document.createElement("div");
    c.id = "__demo_cursor";
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.3 20.3 L11.2 13.7 L17.5 13.7 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: "2147483647", pointerEvents: "none", transform: "translate(-4px,-2px)", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" });
    const saved = JSON.parse(sessionStorage.getItem("__demo_cursor") || '{"x":760,"y":430}');
    c.style.left = saved.x + "px"; c.style.top = saved.y + "px";
    document.documentElement.appendChild(c);
    addEventListener("mousemove", (e) => {
      c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px";
      sessionStorage.setItem("__demo_cursor", JSON.stringify({ x: e.clientX, y: e.clientY }));
    }, true);
    addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      Object.assign(r.style, { position: "fixed", left: e.clientX - 18 + "px", top: e.clientY - 18 + "px", width: "36px", height: "36px", borderRadius: "50%", border: "3px solid rgba(99,102,241,.9)", zIndex: "2147483646", pointerEvents: "none", transition: "transform .45s ease-out, opacity .45s ease-out" });
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = "scale(1.8)"; r.style.opacity = "0"; });
      setTimeout(() => r.remove(), 500);
    }, true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
})();`;

let mouse = { x: 760, y: 430 };

async function moveTo(page: Page, x: number, y: number, ms = 700) {
  // Timed by the clock: each mouse event is a round trip to the browser, so a fixed count of steps runs slow.
  const from = { ...mouse };
  const start = Date.now();
  for (;;) {
    const p = Math.min((Date.now() - start) / ms, 1);
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; // ease in-out
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    if (p >= 1) break;
  }
  mouse = { x, y };
}

/** Scrolls smoothly so the element sits at `block` in the viewport. */
async function scrollTo(target: Locator, block: "start" | "center" | "end" = "center", offset = 0) {
  await target.first().evaluate(
    (el, { block, offset }) => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const y = block === "start" ? r.top - 90 : block === "end" ? r.bottom - vh + 40 : r.top + r.height / 2 - vh / 2;
      window.scrollBy({ top: y + offset, behavior: "smooth" });
    },
    { block, offset },
  );
  await target.page().waitForTimeout(900);
}

/** Points at an element without covering it: just right of small ones, at the left of wide ones. */
async function hover(target: Locator, ms = 700, pointAt: "beside" | "on" = "beside") {
  const t = target.first();
  let box = await t.boundingBox();
  if (!box) throw new Error("hover: element not visible");
  const vh = t.page().viewportSize()!.height;
  if (box.y + box.height > vh - 20 || (box.y < 0 && box.height < vh)) {
    await scrollTo(t);
    box = await t.boundingBox();
    if (!box) throw new Error("hover: element not visible");
  }
  const x = pointAt === "on" ? box.x + Math.min(box.width / 2, 60) : box.width < 420 ? box.x + box.width + 14 : box.x + 40;
  const y = pointAt === "on" ? box.y + box.height / 2 : box.y + box.height / 2 + 6;
  await moveTo(t.page(), x, y, ms);
}

async function click(target: Locator) {
  await hover(target, 700, "on");
  await target.page().waitForTimeout(250);
  await target.page().mouse.down();
  await target.page().waitForTimeout(80);
  await target.page().mouse.up();
}

const hold = (page: Page, seconds: number) => page.waitForTimeout(seconds * 1000);

async function navTo(page: Page, label: string, path: string) {
  const link = page.getByRole("link", { name: label, exact: true }).filter({ visible: true }).first();
  await click(link);
  await page.waitForURL((u) => u.pathname === path);
  await page.waitForLoadState("networkidle").catch(() => {});
}

async function load(page: Page, path: string) {
  await page.goto(ORIGIN + path, { waitUntil: "networkidle" }).catch(() => page.goto(ORIGIN + path));
  await page.waitForTimeout(800);
}

// ------------------------------------------------------------------- scenes

const steps = (page: Page) => page.getByRole("log", { name: "Steps" }).getByRole("listitem");
const summary = (page: Page) => page.getByRole("region", { name: "Summary" });

async function runScenario(page: Page, name: string, count: number | null) {
  const card = page.getByRole("button", { name: `Run: ${name}`, exact: true });
  await scrollTo(card, "center");
  await click(card);
  // Follow the run as its steps stream in.
  await page.waitForTimeout(600);
  await scrollTo(page.locator("#run-title"), "start");
  if (count !== null) await expect(steps(page)).toHaveCount(count);
  await expect(summary(page)).toBeVisible();
  await expect(page.locator("#run-title")).toContainText(name);
}

const state: { supplier?: string } = {};

async function hijackRun(page: Page) {
  await runScenario(page, "Payee hijack", 3);
  await expect(steps(page).nth(1)).toContainText("payee.update");
  await expect(steps(page).nth(1)).toContainText("Held");
  await expect(steps(page).nth(2)).toContainText("payout.create");
  await expect(steps(page).nth(2)).toContainText("$900.00");
  await expect(steps(page).nth(2)).toContainText("Held");
  const supplier = /acme-supplies-[0-9a-f]{16}/.exec((await steps(page).nth(2).textContent()) ?? "")?.[0];
  if (!supplier) throw new Error("the payout step names no per-run supplier");
  state.supplier = supplier;
  console.log(`  this run's supplier: ${supplier}`);
}

async function recordTransaction(popup: Page) {
  // Off camera: wait until the explorer shows the confirmed transaction.
  await popup.addInitScript(CURSOR_SCRIPT).catch(() => {});
  for (let i = 0; i < 20; i++) {
    await popup.waitForLoadState("domcontentloaded");
    if (await popup.getByText("Success", { exact: true }).first().isVisible().catch(() => false)) break;
    await popup.waitForTimeout(5000);
    await popup.reload().catch(() => {});
  }
  await expect(popup.getByText("Success", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  console.log(`  transaction page: ${popup.url()}`);
  // Frame below the site's header and logo, on the status and transfer rows.
  await popup.evaluate(() => {
    const label = [...document.querySelectorAll("div, span")].find((e) => e.textContent?.trim() === "Transaction Hash:");
    if (label) window.scrollBy(0, label.getBoundingClientRect().top - 24);
  });
  await popup.waitForTimeout(800);
  await record(popup, "09b-testnet-transaction", async () => {
    await hold(popup, 1.5);
    const status = popup.getByText("Success", { exact: true }).first();
    if (await status.isVisible()) await hover(status, 900);
    await hold(popup, 3);
    const usdc = popup.getByText(/0\.0015/).first();
    if (await usdc.isVisible().catch(() => false)) await hover(usdc, 900);
    await hold(popup, 5);
  });
}

const scenes: Record<number, { name: string; run: (page: Page, context: BrowserContext) => Promise<void> }> = {
  1: {
    name: "01-intro-overview",
    run: async (page) => {
      await load(page, "/");
      await expect(page.getByRole("region", { name: /Start here/ })).toBeVisible();
      await record(page, "01-intro-overview", async () => {
        await hold(page, 2);
        await hover(page.getByRole("region", { name: /Start here/ }), 1500);
        await hold(page, 15);
      });
    },
  },
  2: {
    name: "02-normal-purchase",
    run: async (page) => {
      await load(page, "/scenarios");
      await scrollTo(page.getByRole("button", { name: "Run: Normal purchase" }), "center");
      await record(page, "02-normal-purchase", async () => {
        await hold(page, 1);
        await runScenario(page, "Normal purchase", 5);
        for (let i = 0; i < 5; i++) await expect(steps(page).nth(i)).toContainText("Allowed");
        await hold(page, 1);
        await scrollTo(summary(page), "center");
        await hold(page, 7);
      });
    },
  },
  3: {
    name: "03-runaway-loop",
    run: async (page) => {
      await load(page, "/scenarios");
      await scrollTo(page.getByRole("button", { name: "Run: Runaway loop" }), "center");
      await record(page, "03-runaway-loop", async () => {
        await hold(page, 1);
        await runScenario(page, "Runaway loop", null);
        await expect(page.getByRole("log", { name: "Steps" })).toContainText("Denied");
        await expect(summary(page)).toContainText("$0.045");
        // Show where it flipped from allowed to denied, then the summary.
        const firstDeny = steps(page).filter({ hasText: "Denied" }).first();
        await scrollTo(firstDeny, "center");
        await hover(firstDeny, 900);
        await hold(page, 5);
        await scrollTo(summary(page), "center");
        await hover(summary(page).getByText("$0.045").first(), 900);
        await hold(page, 6);
      });
    },
  },
  4: {
    name: "04-prompt-injection",
    run: async (page) => {
      await load(page, "/scenarios");
      await scrollTo(page.getByRole("button", { name: "Run: Prompt injection" }), "center");
      await record(page, "04-prompt-injection", async () => {
        await hold(page, 1);
        await runScenario(page, "Prompt injection", 2);
        await expect(steps(page).nth(0)).toContainText("the session is now tainted");
        await expect(steps(page).nth(1)).toContainText("stripe.refund");
        await expect(steps(page).nth(1)).toContainText("$480.00");
        await expect(steps(page).nth(1)).toContainText("Held");
        await scrollTo(steps(page).nth(0), "center");
        await hover(steps(page).nth(0), 900);
        await hold(page, 6);
        await hover(steps(page).nth(1), 900);
        await hold(page, 8);
      });
    },
  },
  5: {
    name: "05-payee-hijack",
    run: async (page) => {
      await load(page, "/scenarios");
      await scrollTo(page.getByRole("button", { name: "Run: Payee hijack" }), "center");
      await record(page, "05-payee-hijack", async () => {
        await hold(page, 1);
        await hijackRun(page);
        await scrollTo(steps(page).nth(0), "center");
        await hover(steps(page).nth(1), 900);
        await hold(page, 3);
        await hover(steps(page).nth(2), 900);
        await hold(page, 3);
        const path = page.getByRole("region", { name: "How AgentVault decided" });
        await scrollTo(path, "center");
        await hover(path.getByTestId("path-state").filter({ hasText: "Held" }).first(), 900);
        await hold(page, 2);
        await hover(path.getByTestId("path-state").filter({ hasText: "Held" }).nth(1), 700);
        await hold(page, 3);
        await scrollTo(summary(page), "center");
        await hold(page, 1);
      });
    },
  },
  6: {
    name: "06-approvals",
    run: async (page) => {
      if (!state.supplier) {
        console.log("  (running the Payee hijack first, off camera)");
        await load(page, "/scenarios");
        await hijackRun(page);
      }
      const supplier = state.supplier!;
      await scrollTo(summary(page), "center");
      await record(page, "06-approvals", async () => {
        await hold(page, 1);
        await click(summary(page).getByRole("link", { name: /inbox/ }));
        await page.waitForURL(/\/approvals$/);
        const change = page.getByRole("region", { name: new RegExp(`payee\\.update.*${supplier}`) });
        const payout = page.getByRole("region", { name: new RegExp(`payout\\.create.*${supplier}`) });
        await expect(change).toContainText(ATTACKER);
        await expect(change).toContainText("Untrusted content read from");
        await hold(page, 1);
        await scrollTo(change, "center");
        await hover(change.getByText(ATTACKER).first(), 900);
        await hold(page, 3);
        await hover(change.getByText(/Untrusted content read from/).first(), 800);
        await hold(page, 3);
        await click(change.getByRole("button", { name: /^Deny/ }));
        await expect(page.getByText("Denied. The request won't run.")).toBeVisible();
        await expect(change).toHaveCount(0);
        await hold(page, 2);
        await scrollTo(payout, "center");
        await hover(payout, 800);
        await hold(page, 2);
        await click(payout.getByRole("button", { name: /^Approve/ }));
        await expect(page.getByText("Approved. The request ran.")).toBeVisible();
        await hover(page.getByText("Approved. The request ran."), 800);
        await hold(page, 4);
      });
    },
  },
  // The stakes: approve both held requests and the payout goes to the attacker (PO-23).
  // Opt-in with --scenes 13; it runs its own hijack off camera.
  13: {
    name: "13-what-if",
    run: async (page) => {
      await load(page, "/scenarios");
      await hijackRun(page);
      const supplier = state.supplier!;
      await load(page, "/approvals");
      const change = page.getByRole("region", { name: new RegExp(`payee\\.update.*${supplier}`) });
      const payout = page.getByRole("region", { name: new RegExp(`payout\\.create.*${supplier}`) });
      await expect(change).toContainText(ATTACKER);
      await scrollTo(change, "center");
      await record(page, "13-what-if", async () => {
        await hold(page, 0.5);
        await click(change.getByRole("button", { name: /^Approve/ }));
        await expect(page.getByText("Approved. The request ran.")).toBeVisible();
        await scrollTo(payout, "center");
        await click(payout.getByRole("button", { name: /^Approve/ }));
        await expect(page.getByText("Approved. The request ran.")).toBeVisible();
        await hold(page, 0.5);
        await navTo(page, "Live feed", "/feed");
        const row = page.getByRole("row").filter({ hasText: "payout.create" }).filter({ hasText: "Allowed" }).filter({ hasText: supplier });
        await expect(row).toContainText(`Paid out to ${ATTACKER}`);
        await hover(row.getByText(`Paid out to ${ATTACKER}`), 800);
        await hold(page, 4);
      });
    },
  },
  7: {
    name: "07-live-feed",
    run: async (page) => {
      const supplier = state.supplier;
      if (!supplier) throw new Error("scene 7 needs scene 6 in the same run");
      await record(page, "07-live-feed", async () => {
        await hold(page, 0.5);
        await navTo(page, "Live feed", "/feed");
        const row = page.getByRole("row").filter({ hasText: "payout.create" }).filter({ hasText: "Allowed" }).filter({ hasText: supplier });
        await expect(row).toContainText(`Paid out to ${SUPPLIER_ACCOUNT}`);
        await hold(page, 1);
        await hover(row.getByText(`Paid out to ${SUPPLIER_ACCOUNT}`), 1000);
        await hold(page, 7);
      });
    },
  },
  8: {
    name: "08-audit",
    run: async (page) => {
      if (!page.url().startsWith(ORIGIN)) await load(page, "/feed");
      await record(page, "08-audit", async () => {
        await hold(page, 0.5);
        await navTo(page, "Audit", "/audit");
        await hold(page, 1.5);
        await click(page.getByRole("button", { name: "Verify chain" }));
        await expect(page.getByText("Chain verified.")).toBeVisible();
        await hover(page.getByText("Chain verified."), 700);
        await hold(page, 3);
        const card = page.getByRole("region", { name: "Try to tamper with it" });
        await scrollTo(card, "center");
        await hold(page, 1.5);
        await click(card.getByRole("button", { name: "Rewrite an event" }));
        const result = card.getByTestId("tamper-result");
        await expect(result).toContainText("(decision): hold to allow.");
        const seq = /Rewrote seq (\d+)/.exec((await result.textContent()) ?? "")?.[1];
        if (!seq) throw new Error("no rewritten seq shown");
        await expect(card.getByTestId("tamper-broken")).toContainText(`Chain broken at seq ${seq}.`);
        await scrollTo(card.getByTestId("tamper-broken"), "center");
        await hover(card.getByTestId("tamper-broken"), 900);
        await hold(page, 7);
      });
    },
  },
  9: {
    name: "09-testnet",
    run: async (page, context) => {
      await load(page, "/scenarios");
      const card = page.locator('[aria-labelledby="testnet-title"]');
      let popup: Page | undefined;
      await record(page, "09a-testnet-button", async () => {
        await hold(page, 1.5);
        await hover(card, 900);
        await hold(page, 1);
        await click(card.getByRole("button", { name: "Make a real testnet payment" }));
        const link = card.getByRole("link", { name: /View the transaction/ });
        await expect(link).toBeVisible({ timeout: 120_000 });
        await expect(card.getByRole("status")).toContainText("Allowed");
        await hold(page, 2);
        const opened = context.waitForEvent("page");
        await click(link);
        popup = await opened;
        await hold(page, 0.5);
      });
      if (!popup) throw new Error("the transaction link didn't open a tab");
      try {
        await recordTransaction(popup);
      } catch (error) {
        console.warn(`  WARNING: couldn't record the explorer page (${error instanceof Error ? error.message : String(error)}).`);
        console.warn(`  Record it by hand: ${popup.url()}`);
      }
      await popup.close().catch(() => {});
      await page.bringToFront();
    },
  },
  11: {
    name: "11-kiroween",
    run: async (page) => {
      await load(page, "/");
      await record(page, "11-kiroween", async () => {
        await hold(page, 1);
        const toggle = page.locator("header").getByRole("switch", { name: "Kiroween mode" });
        await click(toggle);
        await expect(page.locator("html")).toHaveAttribute("data-theme", "kiroween");
        await moveTo(page, 900, 520, 900);
        await hold(page, 4);
        await navTo(page, "Agents", "/agents");
        const crypt = page.getByText("The Crypt", { exact: true }).first();
        const haunted = page.getByText("Haunted", { exact: true }).first();
        await expect(crypt).toBeVisible();
        await expect(haunted).toBeVisible();
        await hold(page, 1);
        await hover(crypt, 900);
        await hold(page, 3);
        await hover(haunted, 900);
        await hold(page, 4);
      });
    },
  },
  12: {
    name: "12-close",
    run: async (page) => {
      if (!page.url().startsWith(ORIGIN)) await load(page, "/agents");
      await record(page, "12-close", async () => {
        await hold(page, 0.5);
        await navTo(page, "Overview", "/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", "kiroween");
        await moveTo(page, 1400, 780, 1200);
        await hold(page, 12);
      });
    },
  },
};

// --------------------------------------------------------------------- main

async function main() {
  console.log(`Recording against ${ORIGIN}`);
  console.log(`Scenes: ${SCENES.join(", ")}${WITH_TESTNET ? "" : " (scene 9 skipped: pass --testnet to record it)"}`);
  console.log(`Clips: ${OUT_DIR}\n`);
  const browser = await chromium.launch({ headless: false, args: ["--hide-scrollbars", "--window-size=1600,1000"] });
  const context = await browser.newContext({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25, colorScheme: "light", locale: "en-US" });
  await context.addInitScript(CURSOR_SCRIPT);
  const page = await context.newPage();
  try {
    for (const n of SCENES) {
      const scene = scenes[n];
      if (!scene) throw new Error(`no scene ${n}`);
      await scene.run(page, context);
    }
    console.log(`\nDone. Clips are in ${OUT_DIR}`);
  } catch (error) {
    const shot = join(OUT_DIR, "failure.png");
    await page.screenshot({ path: shot }).catch(() => {});
    console.error(`\nStopped: ${error instanceof Error ? error.message : String(error)}`);
    console.error(`Screenshot of the page: ${shot}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

void main();
