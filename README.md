# ShipGuard — Contextual Blast-Radius, ADR Drift & Release Confidence Engine

> **Codegeist 2026 Submission** · Theme: *"Build with context. Ship with confidence."*  
> **Main Track:** Apps for Software Teams  
> **Bonus Tracks:** Best Agents (`rovo:agent` + `rovo:skill`) · Best App with Atlassian MCP (`rovo:mcp`) · Best Teamwork Graph Integration

**ShipGuard** is a 100% native Atlassian Forge application (`nodejs24.x`, zero external servers or API keys required) that turns scattered Jira issues, Confluence ADRs/Runbooks/Postmortems, Pull Requests, and Teamwork Graph relationships into an auditable **Release Confidence Index (0–100)**, an interactive **Multi-Hop Blast-Radius Graph**, real-time **SHA-256 ADR Drift Detection**, and **Institutional Outage Memory**.

---

## Why ShipGuard?

Engineering teams do not ship outages because they lack tickets—they ship outages because **critical context is disconnected across tools**:
1. An architect updates **ADR-014** in Confluence mid-sprint (changing idempotency TTL from 24h to 72h), and the engineer merging **PAY-104** never sees it.
2. A cross-team P1 deadlock bug (**PAY-109**) hides two hops away in another board.
3. A release modifies `checkout-ledger`—the exact service behind **INC-88**, a P1 double-charge outage 42 days ago—without verifying the preventative safeguard.

ShipGuard closes that gap natively inside **Jira**, **Confluence**, **Rovo**, **Teamwork Graph**, and **Atlassian MCP**.

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Surfaces["Atlassian Cloud Surfaces (Custom UI)"]
    PP["jira:projectPage\nShipGuard Release Hub"]
    IP["jira:issuePanel\nIssue Context Guard"]
    CM["confluence:macro\nADR Impact Radar"]
  end

  subgraph AI["Rovo & MCP Ecosystem"]
    RA["rovo:agent\nShipGuard Release Officer"]
    RS["rovo:skill\nrelease-readiness-audit"]
    MCP["rovo:mcp\n5 MCP Tools for IDEs"]
  end

  subgraph Forge["Atlassian Forge Serverless Backend (nodejs24.x)"]
    ENG["Deterministic Core Engine\n• Multi-Hop Blast-Radius Graph\n• SHA-256 Section Drift Diff\n• Guardrail & TF-IDF Echo Matcher\n• 5-Pillar Confidence Scorer"]
    TRG["Forge Product Triggers\navi:confluence:updated:page\navi:jira:updated:issue"]
    KVS["@forge/kvs\nSHA-256 Baselines, Acks, Audit Log"]
  end

  subgraph Data["Atlassian Context Data"]
    TWG["Teamwork Graph API\nrequestTeamworkGraph"]
    JIRA["Jira REST API v3"]
    CONF["Confluence REST API v2"]
  end

  Surfaces --> ENG
  AI --> ENG
  TRG --> ENG
  ENG <--> KVS
  ENG <--> TWG
  ENG <--> JIRA
  ENG <--> CONF
```

---

## Core Capabilities

### 1. Multi-Hop Blast-Radius Graph Engine (`src/engine/blastRadius.js`)
- Traverses Jira issues (`BLOCKS`, `DEPENDS_ON`, `PARENT_OF`), linked PRs, shared services, teams, Confluence ADRs, Rollback Runbooks, and historical Postmortems via **Teamwork Graph** + Jira/Confluence APIs.
- Computes weighted risk decay across hops, detects circular dependency cycles (DFS), calculates cross-team fan-out, and extracts **shortest paths to production risk**.
- Powers an interactive **SVG Blast-Radius Canvas** with node-type filters, single-issue blast isolation, animated risk rings, and a live Context Inspector Drawer.

### 2. Cryptographic SHA-256 ADR Drift & Guardrail Engine (`src/engine/hash.js`, `src/engine/driftDetector.js`)
- Fingerprints normalized Confluence Storage XHTML & Markdown sections using pure RFC 6234 **SHA-256**, ignoring cosmetic whitespace while catching semantic spec changes.
- Subscribes to `avi:confluence:updated:page` to alert teams immediately when an upstream ADR/Runbook drifts from the sprint baseline, showing **exact section-level Before/After diffs**.
- Extracts structured `MUST`, `MUST NOT`, `INVARIANT`, and `SLA` clauses from ADRs and flags active Jira tickets missing guardrail verification.

### 3. Institutional Memory — Historical Postmortem Echoes (`src/engine/driftDetector.js`)
- Matches active release work against historical Confluence Postmortems using **TF-IDF cosine similarity + service overlap + reliability domain term weighting**.
- Automatically checks whether each historical postmortem's preventative safeguards are satisfied and offers 1-click Jira mitigation task creation.

### 4. 5-Pillar Explainable Release Confidence Index (`src/engine/confidenceScorer.js`)
| Pillar | Weight | Signals Evaluated |
| --- | :---: | --- |
| Dependency & Blocker Health | 25% | Unresolved blockers, transitive chains, DFS cycle detection, cross-team risk |
| ADR & Spec Alignment | 25% | Unacknowledged SHA-256 ADR drift, violated `MUST`/`MUST NOT`/`INVARIANT` rules |
| Institutional Incident Safety | 20% | TF-IDF postmortem echoes with unverified safeguards, active P1 bugs/incidents |
| Operational & Rollback Readiness | 15% | Linked fresh (<90d) rollback runbooks on elevated/critical items, owner coverage |
| Graph Cohesion & Context | 15% | Teamwork Graph linkage density, context orphans, stale governing docs |

Verdicts: **`SHIP_READY`** (80–100), **`NEEDS_MITIGATION`** (55–79), **`HOLD_RELEASE`** (0–54, with deterministic hard-gate caps for active P1 blockers and dependency cycles).

### 5. Native Rovo Agent, Reusable Skill & Atlassian MCP (`manifest.yml`, `skills/`, `src/rovo/actions.js`)
- **`rovo:agent` (`shipguard-release-officer`):** Engineering release officer with 3 conversation starters and 5 grounded actions.
- **`rovo:skill` (`skills/release-readiness-audit/SKILL.md`):** Reusable 5-pillar release audit protocol shareable across Rovo Agents.
- **`rovo:mcp` (`shipguard-mcp`):** Exposes all 5 ShipGuard tools (`assess-release-confidence`, `trace-issue-blast-radius`, `check-adr-drift`, `create-mitigation-task`, `publish-readiness-report`) directly to external IDE coding agents (Cursor, Claude Code, Antigravity, Rovo Dev).

---

## Quick Start (Local Interactive Preview & Tests)

You can run the full test suite, validate the 2026 Forge manifest, and launch the live interactive UI preview (running the exact real ShipGuard engine in-browser across all 3 Atlassian surfaces) without an Atlassian site:

```bash
# 1. Validate Forge manifest.yml, rovo:skill package, and exported handlers
npm run validate:manifest

# 2. Run unit & integration tests (SHA-256 NIST vectors, graph cycles, drift, scoring)
npm test

# 3. Install & run the live Custom UI preview (Jira Project Page, Issue Panel, Confluence Macro)
npm --prefix static/frontend install
npm run dev:preview
```

Then open `http://localhost:5178` to explore all three Atlassian surfaces, simulate live upstream ADR edits, resolve blockers, watch the confidence score climb from **HOLD_RELEASE** to **SHIP_READY**, and run all 5 `rovo:mcp` tools interactively.

---

## Deploy to Atlassian Cloud (Forge)

See [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) for exact step-by-step instructions to run `forge register`, `forge deploy`, `forge install` (Jira + Confluence), seed live demo artifacts in 1 click, and generate your Codegeist 2026 Judge Installation Link.

## Codegeist 2026 Submission Kit
- [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) — Step-by-step Atlassian Forge deploy & judge install link walkthrough
- [`docs/DEVPOST_SUBMISSION.md`](./docs/DEVPOST_SUBMISSION.md) — Ready-to-paste Devpost story, rubric highlights, and judge test guide
- [`docs/DEMO_VIDEO_SCRIPT.md`](./docs/DEMO_VIDEO_SCRIPT.md) — Timestamped 4-minute 15-second YouTube demo script
