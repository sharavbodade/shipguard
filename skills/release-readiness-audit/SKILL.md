---
name: release-readiness-audit
description: Execute a structured 5-pillar ShipGuard release confidence audit across Jira issues, Confluence ADRs, runbooks, historical postmortems, and Teamwork Graph blast radius before approving a release or pull request.
allowed-tools:
  - assess-release-confidence
  - trace-issue-blast-radius
  - check-adr-drift
  - create-mitigation-task
  - publish-readiness-report
---

# ShipGuard Release Readiness Audit Skill

Use this skill whenever an engineer, release manager, or external IDE agent asks whether a Jira issue, sprint, or release version is safe to ship, asks about architectural compliance, or wants to understand downstream blast radius.

## Mandatory Audit Protocol

1. **Baseline Release Assessment**
   - Call `assess-release-confidence` for the requested `projectKey` and `releaseName` (or default workspace release).
   - Inspect all five confidence pillars defined in `references/scoring-rubric.md`:
     1. Dependency & Blocker Health (25%)
     2. ADR & Spec Alignment (25%)
     3. Institutional Incident Safety (20%)
     4. Operational & Rollback Readiness (15%)
     5. Graph Cohesion & Context Completeness (15%)

2. **Deep Blast-Radius Inspection**
   - For the highest-risk issue(s) returned by the baseline assessment—or any specific issue key requested—call `trace-issue-blast-radius` with `maxDepth: 3`.
   - Identify cross-team fan-out, transitive unresolved blockers, and high-centrality bottleneck nodes.

3. **ADR Drift & Postmortem Echo Verification**
   - Call `check-adr-drift` to retrieve SHA-256 content drift alerts, violated `MUST` / `MUST NOT` / `INVARIANT` clauses from Confluence ADRs, and matching historical incident postmortems.
   - Never dismiss an unacknowledged ADR drift or an unverified postmortem safeguard.

4. **Structured Decision Output**
   Present your audit in this exact structure:
   - **Verdict & Score:** State the numeric Confidence Score (0–100) and verdict (`SHIP_READY` >= 80, `NEEDS_MITIGATION` 55–79, `HOLD_RELEASE` < 55).
   - **Top 3 Concrete Risks:** Cite exact Jira keys, Confluence ADR titles/versions, and postmortem incident IDs.
   - **Blast-Radius Summary:** State impacted services, downstream work items, and shortest risk path.
   - **Actionable Next Steps:** Offer concrete follow-ups the user can confirm immediately:
     - Invoke `create-mitigation-task` to open tracked remediation tickets in Jira.
     - Invoke `publish-readiness-report` to publish a timestamped Pre-Flight Release Readiness Brief to Confluence.

## Guardrails
- Always ask for user confirmation before invoking write actions (`create-mitigation-task` or `publish-readiness-report`) unless the user explicitly requested creating the task or publishing the brief.
- Never fabricate Jira issue keys, Confluence page IDs, or confidence scores; report exact figures returned by ShipGuard tools.
