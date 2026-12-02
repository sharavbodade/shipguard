# ShipGuard — Codegeist 2026 Devpost Submission Copy

> Copy and paste the sections below directly into your **Codegeist 2026** Devpost submission (`codegeist2026.devpost.com`).

---

## Project Name
**ShipGuard**

## Tagline (max 100 chars)
Contextual blast-radius graph, SHA-256 ADR drift radar & release confidence gates for Jira + Rovo.

## Target Categories
- **Main Category:** Apps for Software Teams
- **Bonus Tracks:** Best Agents · Best App with Atlassian MCP · Best Teamwork Graph Integration

## Built With (Tags)
`atlassian-forge` · `jira` · `confluence` · `atlassian-rovo` · `atlassian-mcp` · `teamwork-graph` · `forge-kvs` · `react` · `typescript` · `nodejs24`

---

## Inspiration
Every high-severity production outage shares the same root cause: **disconnected organizational context**.

When a software team prepares to ship a release:
- Architectural invariants (*"MUST NOT bypass dual-write reconciliation"*, *"72h idempotency TTL"*) live in **Confluence ADRs** that quietly change mid-sprint.
- Cross-team blockers hide two or three hops away across other **Jira projects**.
- Hard-won lessons from past P1 outages sit unread inside **Confluence Postmortems**.
- Coding agents and engineers opening Pull Requests have **zero visibility** into whether their change violates an updated ADR or echoes last quarter's outage.

Codegeist 2026 challenged us to **"Build with context. Ship with confidence."** We built **ShipGuard** to turn Atlassian's connected context graph into an active, explainable release safety net across Jira, Confluence, Rovo, and external IDE agents via Atlassian MCP.

---

## What It Does
ShipGuard is a **100% native Atlassian Forge app** ("Runs on Atlassian" — zero external servers or paid LLM API keys needed) spanning **three native UI surfaces**, **live product triggers**, **Teamwork Graph**, a **Rovo Agent + Reusable Skill**, and an **Atlassian MCP Server**:

1. **5-Pillar Explainable Release Confidence Index (0–100):**
   Scores every release across five auditable pillars—*Dependency & Blocker Health (25%)*, *ADR & Spec Alignment (25%)*, *Institutional Incident Safety (20%)*, *Operational & Rollback Readiness (15%)*, and *Graph Cohesion & Context (15%)*—issuing a deterministic **`SHIP_READY`**, **`NEEDS_MITIGATION`**, or **`HOLD_RELEASE`** verdict with hard-gate caps for active P1 blockers and dependency cycles.
2. **Interactive Multi-Hop Blast-Radius Graph (`jira:projectPage`):**
   Constructs a typed cross-product multigraph across Jira issues, Pull Requests, services, Confluence ADRs, Rollback Runbooks, and Postmortems using **Teamwork Graph (`requestTeamworkGraph`)** + Jira/Confluence REST APIs. Runs weighted multi-hop BFS traversal, DFS cycle detection, and shortest-path backtracking to show the exact chain linking a ticket to production risk.
3. **SHA-256 Upstream ADR Drift Detection & Guardrail Verification (`avi:confluence:updated:page`):**
   Computes pure RFC 6234 SHA-256 fingerprints per Confluence heading section and stores baselines in **`@forge/kvs`**. When an architect updates an ADR mid-sprint, ShipGuard immediately flags downstream Jira tickets with a **Before/After section diff**, extracts deterministic `MUST` / `MUST NOT` / `INVARIANT` / `SLA` rules, and verifies ticket compliance.
4. **Institutional Memory — Postmortem Echo Radar:**
   Uses weighted TF-IDF cosine similarity + service overlap + reliability domain signals to warn engineers when an upcoming change echoes a historical P1/P2 Confluence postmortem whose preventative safeguards haven't been verified yet.
5. **Confluence ADR Impact Radar (`confluence:macro`) & Jira Issue Guard (`jira:issuePanel`):**
   - In **Jira issues**, engineers see local confidence, blast-radius tier, shortest risk paths, and 1-click *Acknowledge Drift* / *Create Mitigation Task* actions.
   - In **Confluence ADRs**, architects see a live **Downstream Blast Radius** warning showing every active Jira issue and upcoming release impacted *before* they hit publish.
6. **Rovo Release Officer (`rovo:agent`), Reusable Skill (`rovo:skill`) & Atlassian MCP (`rovo:mcp`):**
   - Ask **ShipGuard Release Officer** in Rovo: *"Is release v2.14.0 safe to ship?"* — powered by our reusable `skills/release-readiness-audit/SKILL.md` package.
   - External IDE coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) invoke all 5 ShipGuard tools via **`rovo:mcp`** (`assess-release-confidence`, `trace-issue-blast-radius`, `check-adr-drift`, `create-mitigation-task`, `publish-readiness-report`) *before opening a PR*.

---

## How We Built It
- **Serverless Backend (`nodejs24.x` on Atlassian Forge):** Pure zero-dependency deterministic engine (`src/engine/`) shared cleanly across Forge serverless functions, automated Node tests, and the interactive UI runtime.
- **Persistence & Event Spine:** `@forge/kvs` stores SHA-256 document baselines, drift acknowledgments, mitigation tasks, and a live audit timeline fed by Forge `trigger` handlers (`avi:confluence:updated:page`, `avi:jira:updated:issue`, `avi:jira:created:issue` with `ignoreSelf: true`).
- **Teamwork Graph + REST Resilience:** Queries `api.asUser().requestTeamworkGraph(...)` with typed GraphQL curated queries and merges results with Jira REST API v3 (including recursive ADF parsing) and Confluence REST API v2, with automatic graceful degradation on newly created sites.
- **Custom UI (`static/frontend/`):** React 19 + TypeScript + Vite compiled into a single lightweight Custom UI bundle that dynamically routes between `jira:projectPage`, `jira:issuePanel`, and `confluence:macro` via `@forge/bridge` `view.getContext()`. Features a bespoke interactive SVG blast-radius graph with zoom, single-issue focus isolation, and animated risk pulses.
- **Zero-Friction Judge Experience:** Includes both an automatic interactive sandbox on blank sites AND a **1-Click "Seed Real Site"** button that provisions real linked Jira issues and Confluence ADR/Runbook/Postmortem pages directly onto the judge's test site.

---

## Challenges We Ran Into
- **Avoiding False-Positive Dependency Cycles:** Jira frequently stores bidirectional links (`PAY-104 blocks CHK-219` AND `CHK-219 depends on PAY-104`). Our initial DFS flagged bidirectional representations as 2-node cycles until we normalized all links into a canonical prerequisite execution DAG (`BLOCKS` forward, `DEPENDS_ON` reversed) while preserving true cycle detection.
- **Ignoring Noisy Confluence HTML Formatting:** Confluence Storage Format XHTML wraps headings and paragraphs differently from Markdown, causing spurious hash mismatches. We engineered a semantic content normalizer + section-level SHA-256 fingerprinter so cosmetic formatting edits never trigger false drift alerts while real guardrail mutations fire instantly.
- **Zero-Friction Testing for Hackathon Judges:** Fresh developer sites often lack linked ADRs, postmortems, and Teamwork Graph history. We solved this with dual-mode loading: real live Jira/Confluence/Teamwork Graph ingestion first, paired with instant sandbox fallback and a 1-click real workspace seeder.

---

## Accomplishments That We're Proud Of
- **Genuine Algorithmic Depth (Not a Shallow LLM Wrapper):** Real RFC 6234 SHA-256 section diffing, weighted multi-hop graph traversal, DFS cycle detection, deterministic guardrail parsing, and TF-IDF postmortem echo matching—all verified by automated unit tests and 39 manifest schema checks.
- **Full 2026 Forge Platform Cohesion:** Every modern Codegeist 2026 primitive (`nodejs24.x`, `jira:projectPage`, `jira:issuePanel`, `confluence:macro`, `trigger`, `@forge/kvs`, `requestTeamworkGraph`, `rovo:agent`, `rovo:skill`, `rovo:mcp`, and 5 typed `action` modules) works together to solve one crystal-clear engineering workflow.
- **Live End-to-End Score Transformation:** Judges can watch a real release climb from **52/100 (`HOLD_RELEASE`)** to **85+/100 (`SHIP_READY`)** as they resolve blockers, acknowledge ADR drift, and create safeguard tasks—then trigger a simulated live ADR edit and watch ShipGuard instantly catch the drift and re-gate the release.

---

## Judge Testing Instructions (2 Minutes)
1. Install ShipGuard using our Forge Installation Link on a Jira + Confluence Cloud site (or run locally via `npm run dev:preview`).
2. Open any Jira project → click **ShipGuard Release Hub** in the left navigation.
3. Inspect the **Release v2.14.0** Confidence Gauge (**HOLD_RELEASE**), explore the **Interactive Blast-Radius Graph** (click `PAY-104` and `ADR-014`), and review the **ADR Drift & Postmortem Echoes** tab.
4. Click **Acknowledge v4 Drift**, resolve blocker **PAY-109**, and create the **INC-88** safeguard task—watch the live Confidence Score jump into **SHIP_READY**, then click **Publish Confluence Brief**.
5. Click **Simulate ADR Edit** to see SHA-256 hash mutation re-flag downstream Jira tickets in real time.
6. Open the **Rovo Agent & Atlassian MCP** tab (or Rovo Chat → **ShipGuard Release Officer**) and run `trace-issue-blast-radius` on `PAY-104`.
7. *(Optional)* Click **Seed Real Site** to create real Jira issues & Confluence ADRs in your test site, then check the **Jira Issue Panel** and insert the `/ShipGuard` **Confluence Macro** on the seeded ADR page!
