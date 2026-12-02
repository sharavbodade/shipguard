# ShipGuard — Codegeist 2026 Demo Video Script (4m 15s)

> **Target Runtime:** 4 minutes 15 seconds (comfortably under Codegeist's strict 5-minute limit).  
> **Pacing Tip:** Speak clearly, zoom browser to 110% for crisp text legibility, and keep every shot moving through live product interactions—no slide decks!

---

## [0:00 – 0:30] The Hook — Why Teams Ship Outages (30s)
**Visual:** Start immediately on **ShipGuard Release Hub** inside Jira showing Release `v2.14.0` at **52/100 · HOLD RELEASE** with the pulsing red **ADR-014 DRIFT** and **PAY-109 BLOCKER** rings on the Blast-Radius Graph.

**Narration:**
> "Engineering teams rarely ship production outages because they forgot to write a Jira ticket. They ship outages because critical context is scattered: an architect updates an ADR in Confluence mid-sprint, a P1 database deadlock hides two hops away on another board, and nobody remembers that this exact service caused a P1 double-charge outage six weeks ago.
>
> Meet **ShipGuard** — a 100% native Atlassian Forge app built for Codegeist 2026 that connects Jira, Confluence, Teamwork Graph, Rovo, and Atlassian MCP so teams **build with context and ship with confidence**."

---

## [0:30 – 1:25] Blast-Radius Graph & 5-Pillar Confidence Engine (55s)
**Visual:**
1. Highlight the **Release Confidence Gauge** (`HOLD RELEASE`, hard-gate warning banners) and the **5-Pillar Breakdown** (Dependency Health, ADR Alignment, Incident Safety, Operational Readiness, Graph Cohesion).
2. Switch to Release `v2.13.2` briefly to show a healthy **`SHIP_READY` (90+/100)** release, then switch back to `v2.14.0`.
3. On the **Blast-Radius Graph**, select Focus → `PAY-104` so non-impacted nodes dim and `PAY-104`'s multi-hop blast radius lights up across PR `#4821`, `checkout-ledger`, `ADR-014`, `INC-88`, and `CHK-219`.
4. Point to the **Context Inspector Drawer**: Blast Radius score, Cross-Team Fan-out, and **Shortest Production Risk Paths**.

**Narration:**
> "ShipGuard is not a shallow LLM wrapper. Underneath the hood is a deterministic multi-hop graph and scoring engine running natively on Forge `nodejs24.x`.
>
> Here on Release `v2.14.0`, ShipGuard evaluates five weighted pillars and issues a hard-gated `HOLD RELEASE` verdict. Unlike our clean `v2.13.2` release which scores over 90, `v2.14.0` has hidden cross-team risk.
>
> Focusing the Teamwork Graph Blast-Radius Canvas on `PAY-104` reveals its exact multi-hop impact across Pull Requests, services, teams, and Confluence knowledge—complete with shortest paths to every production risk."

---

## [1:25 – 2:20] SHA-256 ADR Drift, Guardrails & Postmortem Echoes (55s)
**Visual:**
1. Click the **ADR Drift & Postmortem Echoes** tab.
2. Scroll through the **ADR-014 v3 → v4 Before/After Section Diff** showing the exact SHA-256 hash change (`v3 -> v4`, 24h TTL → 72h TTL + replay-lock).
3. Point to **Institutional Memory — Postmortem Echoes**, showing `PAY-104 ↔ INC-88 (P1)` matched via TF-IDF + service overlap with unverified preventative safeguards.
4. Click **Release Gate & Audit Log** tab → click **Acknowledge**, **Resolve Gate** on `PAY-109`, and **Create Task** for `INC-88` safeguard — watch the animated radial gauge climb live into **`SHIP_READY`**!
5. Click **Publish Confluence Brief** and show the generated Pre-Flight Release Readiness Brief modal.

**Narration:**
> "On the Drift Radar tab, ShipGuard fingerprints every Confluence ADR section using pure RFC 6234 SHA-256 stored in Forge KVS. When Dr. Sato updated ADR-014 to require a 72-hour idempotency TTL, our `avi:confluence:updated:page` trigger caught the exact section diff and flagged `PAY-104` and `PAY-106`.
>
> Below that, ShipGuard's Institutional Memory engine matches active tickets against historical Confluence Postmortems using TF-IDF and service overlap—warning us that `PAY-104` echoes P1 outage `INC-88` without verifying its replay stress-test safeguard.
>
> Now watch the Release Gate in action: we acknowledge ADR-014's diff, clear the `PAY-109` deadlock blocker, and generate the tracked `INC-88` mitigation task in Jira. Our confidence score climbs in real time into `SHIP_READY`, and with one click we publish a timestamped Pre-Flight Readiness Brief straight to Confluence."

---

## [2:20 – 3:05] Embedded Across Jira Issues & Confluence ADRs (45s)
**Visual:**
1. Switch to the **Jira Issue Panel (`jira:issuePanel`)** on `PAY-104` — show the compact embedded issue confidence, blast radius, and shortest risk paths right where engineers work.
2. Switch to the **Confluence ADR Macro (`confluence:macro`)** on `ADR-014` — show the reverse **CRITICAL DOWNSTREAM IMPACT** warning listing active dependent Jira issues.
3. Click **Simulate ADR Edit** inside the macro — watch the SHA-256 hash mutate (`v4 → v5`) and flip Drift Gate Status back to **DRIFT ACTIVE** immediately!

**Narration:**
> "Context only works if it meets people where they work. Inside every Jira ticket, the ShipGuard Issue Panel surfaces local blast radius and risk paths without switching tabs.
>
> And inside Confluence, our **ADR Impact Radar Macro** reverses the graph—warning architects *before* they edit an ADR that three active Jira tickets in `v2.14.0` depend on it. If an emergency compliance addendum is added right now—watch the SHA-256 digest mutate live, instantly re-flagging downstream releases."

---

## [3:05 – 3:55] Rovo Agent, Reusable Skill & Atlassian MCP (`rovo:mcp`) (50s)
**Visual:**
1. Switch back to the **Rovo Agent & Atlassian MCP** tab (or live Rovo Chat if recording on Atlassian Cloud).
2. Highlight **ShipGuard Release Officer** (`rovo:agent`), the reusable `skills/release-readiness-audit/SKILL.md` (`rovo:skill`), and the 5 exposed **`rovo:mcp`** tools.
3. Select `trace-issue-blast-radius` (`issueKey: PAY-104`, `maxDepth: 3`) and click **Execute** — show the live structured JSON blast-radius payload!
4. Then select `check-adr-drift` and click **Execute** — show live SHA-256 drift + postmortem echo JSON!

**Narration:**
> "Finally, ShipGuard extends this context to AI teammates everywhere. Our **ShipGuard Release Officer** Rovo Agent pairs with a reusable `rovo:skill` package (`release-readiness-audit`) so any Rovo Agent can audit all five release pillars consistently.
>
> And through Atlassian's **`rovo:mcp`** module, ShipGuard exposes all five tools directly over MCP—so coding agents in Cursor, Claude Code, or Rovo Dev can call `trace-issue-blast-radius` and `check-adr-drift` *before* opening a pull request."

---

## [3:55 – 4:15] Closing — Native, Verified & Ready to Install (20s)
**Visual:** Return briefly to the full **ShipGuard Release Hub** dashboard showing the Teamwork Graph telemetry badge and clean UI.

**Narration:**
> "ShipGuard runs 100% natively on Atlassian Forge `nodejs24.x` with zero external servers, built-in sandbox and 1-click live site seeding, and full unit test coverage. Install it via our Devpost link and start shipping with confidence. Thank you!"
