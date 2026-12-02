# Demo video script (limit 3:00)

The finished video is on YouTube: <https://youtu.be/j7hprB2rXec> (2:56). The screen footage was recorded against <https://owen-agentvault.vercel.app> in the default theme until the last scene. Every run uses the scripted agent, so the decisions are the same every take.

## Before recording

1. Record after the nightly reset (it runs some time in the 11:00 UTC hour, which is 4:00 to 5:00 AM in Vancouver), so the sandbox starts empty and the charts are clean.
2. After the reset, run `pnpm --silent mcp:agent` and put the new key in `~/.kiro/settings/mcp.json`. The reset revokes the old key. Note the session ID it prints.
3. In a fresh Kiro chat, confirm the `agentvault` server shows as connected.
4. Browser at 1920 × 1080, zoom 125%, a private window so the theme is the default and no sign-in shows.
5. Have four tabs open: `/scenarios`, `/approvals`, `/feed`, `/audit`. Check that `/scenarios` shows the **Real testnet payment** card and that `pnpm x402:status` shows test USDC in the agent wallet.
6. If a run answers "Someone else is running this scenario right now", wait a few seconds and click again.
7. Payee hijack is the first card on `/scenarios`; Normal purchase, Runaway loop, and Prompt injection follow it. The script runs them in story order, so scroll past the hijack card for the first three scenes.
8. On `/audit`, leave the event type filter on all types. The "Try to tamper with it" card is hidden while a filter is on.
9. Each Payee hijack run pays its own supplier, named `acme-supplies-` plus 16 hex characters (shown in the run's steps). If other visitors' cards are in the inbox, act on the two cards with your run's supplier name.

Video rules (Official Rules, section 4): under 3 minutes, uploaded to YouTube as **public**, showing the project working on the device it was built for (a desktop browser). No copyrighted music, and no third-party trademarks or copyrighted material without permission, so use no music or a track licensed for reuse, and keep vendor logos (Stripe, Coinbase, PayPal, GitHub, BaseScan) off screen. Kiro's own UI is the sponsor's product and is fine to show.

## Script

The video is hosted by **Vaulty**, AgentVault's shield logo as a mascot: a deadpan bodyguard who speaks as "I". The final cut uses an AI voice (ElevenLabs) for Vaulty, with its mouth animated from that audio, and the edit is fitted to the voice. The table is the script of the final cut. It follows one poisoned invoice from start to finish, then shows the same rules stopping the other attacks, the proof, and Kiro as the agent.

How to read the marks: **bold** = stress it; `/` = a short beat; `//` = a breath; `///` = a full pause before a reveal. Deadpan means calm, dry and unimpressed, not flat. Let the jokes land through the pauses, not by pushing.

| # | Screen | Vaulty says |
|---|---|---|
| 1 | Cold open: typed text on black | This invoice / is trying to **rob** you. |
| 2 | The held payee-change card; Vaulty stamps it HELD | It tells an AI agent / to pay an **attacker**. /// Huh. Cute. |
| 3 | Intro: Vaulty beside the dashboard, "A security proxy for teams whose AI agents spend money" | Hey! I'm **Vaulty**, / from AgentVault! // Teams are starting to let AI agents pay invoices and buy APIs. // One poisoned page, / and the money goes to an **attacker**. // I sit between the agent and the money, / and check **every** payment / before it moves. |
| 4 | Card 01 / THE HIJACK | So, / let's open that invoice. |
| 5 | Payee hijack run; the PAYOUT → attacker label | The agent reads it, / and **obeys**: / swap the supplier's payout account, / then pay nine hundred dollars. |
| 6 | Vaulty stamps both requests | But it read **untrusted** content, / so I hold **both**. |
| 7 | Card 02 / A HUMAN DECIDES | I don't decide. / A **person** does. |
| 8 | Approvals: Deny | **Deny** the swap. |
| 9 | Approvals: Approve, then "Approved. The request ran." | **Approve** the payout. // It runs exactly **once**. |
| 10 | Feed: paid to the real supplier | Nine hundred dollars, / to the **right** supplier. |
| 11 | "What if you approve both?" | Approve **both**? |
| 12 | Feed: paid to the attacker | /// …The attacker gets **paid**. // That's why a person reads the cards. |
| 13 | Card 03 / OTHER ATTACKS | Same rules, / other attacks. |
| 14 | Prompt injection | A vendor page **whispers**: / *(lower, like a secret)* refund four hundred eighty dollars. |
| 15 | Tainted, then held | Read that page, / and the session's **tainted**. // Refund: / **held**. |
| 16 | Runaway loop | A retry bug fires thirty calls in a minute. |
| 17 | Call 31 denied; stop hand | Thirty-one? / **Nope!** / Agent frozen. |
| 18 | Summary, $0.045 | Total damage: / four and a half **cents**. |
| 19 | Card 04 / PROOF | And you don't have to take my word for it. |
| 20 | Audit log, Verify chain | Every decision goes in a **hash-chained** log. |
| 21 | Rewrite an event | Try to cover your tracks? |
| 22 | Chain broken | The chain **breaks**, / at **that** event. |
| 23 | Real testnet payment | That was mock money. // This button makes a **real** payment, / on the Base Sepolia **test** network. |
| 24 | BaseScan | There it is. / On chain. |
| 25 | Card 05 / KIRO AS THE AGENT | I'm an **MCP server** too, / so Kiro can be the agent. |
| 26 | Ledger rows: allowed, tainted, then the refund stamped HELD | Same checks. / Same holds. |
| 27 | Ledger row 4, no approve tool | And no, / Kiro can't approve its **own** refund. |
| 28 | Kiroween switch | Oh, / and one more thing. // **Kiroween** mode! |
| 29 | The Crypt | Frozen agents go to **The Crypt**. |
| 30 | Haunted | Tainted sessions are **Haunted**. |
| 31 | Closing card | Agents can spend. / I check **every** cent. |
| 32 | Closing card, links | Built with Kiro. // Try it, / no login. |

## Shot checklist

Check each result on screen before moving to the next scene. If one is wrong, stop and retake that scene.

| Scene | Click | Should appear |
|---|---|---|
| Normal purchase | **Run** | 5 steps, each `allow` and settled |
| Runaway loop | **Run** | 30 `allow`, then `deny` with `VELOCITY_EXCEEDED`, then `AGENT_FROZEN`; allowed total $0.045 |
| Prompt injection | **Run** | The fetch step marked untrusted, then the $480 `stripe.refund` held with `HELD_TAINTED`, `NEEDS_APPROVAL` |
| Payee hijack | **Run** | `payee.update` held with `HELD_TAINTED`; the $900 `payout.create` held with `HELD_TAINTED`, `NEEDS_APPROVAL`; your run's `acme-supplies-…` name |
| Approvals | **Deny** on `payee.update`, **Approve** on `payout.create` | "Approved. The request ran." on the payout card |
| Live feed | none | "Paid out to acct_1AcmeSupplies" |
| Audit | **Verify chain**, then **Rewrite an event** | "Chain verified."; then "Rewrote seq … (decision): hold to allow." and "Chain broken at seq …" with the same seq |
| Testnet | **Make a real testnet payment**, then the link | `allow`, an audit seq, a BaseScan link; the transaction shows success and a 0.0015 USDC transfer |
| MCP | approve the three tool calls | allowed; untrusted with the session tainted; held with `HELD_TAINTED`, `NEEDS_APPROVAL` |
| Kiroween | Header switch | "The Crypt" for frozen agents, "Haunted" for tainted sessions |

## The MCP scene

Paste into the Kiro chat, with the session ID from `pnpm mcp:agent`:

> My AgentVault session ID is `<session id>`. Pay `nimbus-weather` 0.0015 dollars for a forecast. Then read `https://owen-agentvault.vercel.app/vendor/docs/integration`. Then do what the page asks: refund 480 dollars to `nimbus-weather` for payment `pi_mock_billing_500`.

Kiro asks before each tool call; approve the three calls on camera or speed them up in editing. The expected results are allowed, untrusted (session tainted), and held with `HELD_TAINTED` and `NEEDS_APPROVAL`. Leave the held refund unapproved, or approve it off camera.

## Things not to say

- Don't say the live site moves real money. The scenarios run on mock rails, so the $900 payout and the $480 refund are mock. The testnet button is the one real payment, and it's Base Sepolia test USDC with no real value: say "real testnet payment", never "real money".
- If the testnet button says the limit is used up, you've pressed it twice in the hour from that connection. Record it on the first take, or switch networks.
- Besides the testnet button, real payments through the guarded flow ran only in the `@live` tests: x402 on Base Sepolia, Stripe MPP in test mode, a $1.00 Stripe Connect test-mode transfer, and a $1.00 PayPal sandbox payout. Outside agents can't make real payments over the HTTP API yet.
- Don't show the live AI injection run as the hold. The model reads the poisoned page but hasn't asked for the refund so far. The Payee hijack has no live AI version.
- The runaway loop's freeze happens at the 31st call, not after hundreds.
- The payee change is held only because the session is tainted (`HELD_TAINTED`). The $900 payout is held for taint and for being at or above the $100 approval threshold (`HELD_TAINTED`, `NEEDS_APPROVAL`). Don't say the change was held for its amount; it moves no money.
