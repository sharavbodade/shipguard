# ShipGuard 5-Pillar Release Confidence Rubric

ShipGuard computes an explainable, auditable **Release Confidence Index (0–100)** from live Teamwork Graph, Jira, and Confluence signals.

| Pillar | Weight | What It Measures | Primary Deduction Triggers |
| --- | :---: | --- | --- |
| **Dependency & Blocker Health** | 25% | Open `BLOCKS` links, transitive blocked chains, circular dependencies, cross-team unresolved work | Active P1/Highest blocker (-28), unresolved upstream blocker (-16 each), dependency cycle (-25) |
| **ADR & Spec Alignment** | 25% | SHA-256 version drift on linked Confluence ADRs/RFCs and deterministic `MUST` / `MUST NOT` / `INVARIANT` guardrail checks | Unacknowledged upstream ADR edit (-22 each), unaddressed `MUST NOT` or `INVARIANT` violation (-18 each), high-impact ticket without governing ADR (-12) |
| **Institutional Incident Safety** | 20% | TF-IDF & component/domain echo matching against historical Confluence Postmortems and past P1/P2 Jira incidents | High-similarity P1 postmortem echo with unverified preventative action (-25 each), active incident on shared service (-30) |
| **Operational & Rollback Readiness** | 15% | Presence and freshness of linked Confluence Rollback Runbooks, canary/feature-flag notes, and clear owner coverage | High/Critical blast-radius issue missing rollback runbook (-25), stale runbook >90 days (-15), unassigned critical item (-12) |
| **Graph Cohesion & Context Completeness** | 15% | Cross-product Teamwork Graph link density (Jira ↔ Confluence ↔ PRs), spec completeness, stale documentation | Orphan high-priority issues with 0 linked docs/PRs (-15 each), stale governing docs >90 days (-10 each) |

## Verdict Thresholds

- **80–100 (`SHIP_READY`)**: All critical guardrails satisfied, zero active P1 blockers, and operational runbooks are linked and fresh.
- **55–79 (`NEEDS_MITIGATION`)**: Conditional go. Resolve or explicitly acknowledge listed ADR drift items, postmortem safeguards, or missing runbooks before production cutover.
- **0–54 (`HOLD_RELEASE`)**: High probability of production regression or compliance failure. Do not promote release until critical blockers and drift items are remediated.
