/**
 * Realistic multi-release engineering workspace scenario for ShipGuard.
 *
 * Powers both:
 *  1. Zero-write Instant Judge Sandbox mode inside Atlassian Forge
 *  2. 1-Click Real Jira + Confluence Seeding on a blank developer site
 *  3. Local Interactive Preview executing the real ShipGuard engine in-browser
 */

export const DEFAULT_REFERENCE_DATE = '2026-12-02T10:30:00Z';

export function createDemoWorkspace(releaseName = 'v2.14.0') {
  const adr014BaselineBody = `# ADR-014: Distributed Ledger Idempotency & Settlement Semantics

## 1. Context
All payment capture and ledger posting endpoints in checkout-ledger must guarantee exactly-once settlement under client retries and network partitions.

## 2. Architectural Guardrails
- MUST: Persist idempotency keys in PostgreSQL with a minimum 24-hour TTL before emitting settlement events.
- MUST NOT: Execute direct balance mutation bypassing the append-only ledger journal.
- INVARIANT: Every retry with an identical idempotency key returns the original HTTP status and ledger transaction reference.

## 3. Rollout & Verification
- Canary traffic must start at 5% for 30 minutes before expanding to 100%.
`;

  const adr014CurrentBody = `# ADR-014: Distributed Ledger Idempotency & Settlement Semantics

## 1. Context
All payment capture and ledger posting endpoints in checkout-ledger and billing-webhooks must guarantee exactly-once settlement under client retries, multi-region failover, and out-of-order webhook deliveries.

## 2. Architectural Guardrails
- MUST: Persist idempotency keys with composite tenant+key uniqueness and a 72-hour TTL plus replay-lock verification before emitting settlement events.
- MUST NOT: Execute direct balance mutation or skip dual-write reconciliation during schema migration.
- INVARIANT: Every retry with an identical idempotency key returns the original HTTP status and ledger transaction reference.
- SLA: P99 idempotency lookup latency must remain below 18ms under 2x peak load.

## 3. Rollout & Verification
- Canary traffic must start at 2% with automated double-charge anomaly guard before expanding to 100%.
`;

  const adr021Body = `# ADR-021: Event-Driven Webhook Delivery & Exponential Backoff

## 1. Context
Merchant webhook notifications must decouple from synchronous payment confirmation to eliminate cascading timeouts.

## 2. Architectural Guardrails
- MUST: Use jittered exponential backoff with dead-letter queue replay and circuit-breaker isolation.
- INVARIANT: Webhook delivery failures must never roll back a committed payment capture.
`;

  const runbookLedgerBody = `# Runbook: Checkout Ledger Cutover & Instant Rollback

## 1. Pre-Flight Checklist
- Verify dual-write shadow table parity lag is < 50ms.
- Confirm feature flag \`ledger.v2.dual_write_primary\` is controllable per tenant.

## 2. Emergency Rollback Procedure
- Flip \`ledger.v2.dual_write_primary\` to \`false\` in LaunchDarkly within 60 seconds.
- Drain in-flight settlement worker queue and verify zero orphan journal rows.
`;

  const runbookWebhookBody = `# Runbook: Webhook Dispatcher Backpressure Recovery

## 1. Trigger Signals
- Dead-letter queue depth exceeds 5,000 messages or retry latency exceeds 30s.

## 2. Recovery Steps
- Enable circuit-breaker isolation per slow merchant endpoint and replay DLQ after stabilization.
`;

  const postmortemInc88Body = `# Postmortem INC-88: Double-Charge Ledger Replay Outage (P1)

## 1. Incident Summary
During the v2.11.0 checkout-ledger schema migration, a retry storm triggered duplicate settlement postings across 1,420 transactions because idempotency keys expired after 15 minutes during failover and dual-write reconciliation was disabled mid-cutover.

## 2. Root Cause
- In-flight retries hit the new ledger partition without composite idempotency replay-lock verification.
- Direct balance mutation fallback executed before reconciliation checks finished.

## 3. Preventative Safeguards
- Mandatory idempotency replay stress test before any checkout-ledger migration release.
- Verify dual-write reconciliation lock remains active throughout schema cutover.
`;

  const postmortemInc94Body = `# Postmortem INC-94: Webhook Worker Pool Starvation (P2)

## 1. Incident Summary
A slow downstream merchant endpoint caused synchronous retry loops that saturated billing-webhooks worker threads.

## 2. Preventative Safeguards
- Enforce circuit-breaker isolation and jittered exponential backoff on all webhook retries.
`;

  const allIssues = [
    // ── Release v2.14.0 (High-stakes Payments Ledger Migration) ──
    {
      key: 'PAY-104',
      summary: 'Migrate checkout-ledger settlement writer to partitioned v2 schema',
      description:
        'Switches primary settlement writes to partitioned ledger_entries_v2 table during live checkout traffic. Includes schema migration script and direct balance mutation cleanup.',
      acceptanceCriteria:
        'Partitioned writes succeed in staging; backfill script verified on 1M synthetic rows.',
      status: 'In Review',
      priority: 'Highest',
      issueType: 'Story',
      team: 'Payments Core',
      assignee: 'Priya Nair',
      services: ['checkout-ledger', 'settlement-api'],
      fixVersions: ['v2.14.0'],
      labels: ['migration', 'ledger', 'release-critical'],
      linkedDocIds: ['doc-adr-014', 'doc-rb-ledger'],
      blocks: ['CHK-219'],
      dependsOn: ['PAY-109'],
      updatedAt: '2026-12-01T18:20:00Z'
    },
    {
      key: 'PAY-106',
      summary: 'Add composite idempotency cache layer for settlement-api retries',
      description:
        'Introduces Redis + PostgreSQL hybrid cache for settlement retry deduplication across multi-region active-active failover.',
      acceptanceCriteria:
        'Cache hit rate > 95% under staging retry simulation.',
      status: 'In Progress',
      priority: 'High',
      issueType: 'Story',
      team: 'Payments Core',
      assignee: 'Marcus Vance',
      services: ['settlement-api', 'auth-gateway'],
      fixVersions: ['v2.14.0'],
      labels: ['cache', 'retry', 'failover'],
      linkedDocIds: ['doc-adr-014'],
      blocks: [],
      dependsOn: [],
      updatedAt: '2026-12-02T07:45:00Z'
    },
    {
      key: 'PAY-109',
      summary: 'P1 Blocker: Deadlock under concurrent ledger partition backfill',
      description:
        'Concurrent settlement captures and partition backfill jobs trigger PostgreSQL lock contention and transaction timeouts on checkout-ledger.',
      acceptanceCriteria:
        'Zero deadlocks under 2x peak concurrent settlement replay load.',
      status: 'In Progress',
      priority: 'Highest',
      issueType: 'Bug',
      team: 'Data Infrastructure',
      assignee: 'Elena Rostova',
      services: ['checkout-ledger'],
      fixVersions: ['v2.14.0'],
      labels: ['deadlock', 'blocker', 'database'],
      linkedDocIds: ['doc-pm-inc88', 'doc-rb-ledger'],
      blocks: ['PAY-104'],
      dependsOn: [],
      updatedAt: '2026-12-02T09:10:00Z'
    },
    {
      key: 'CHK-219',
      summary: 'Expose v2 settlement receipt reference on Checkout Confirmation API',
      description:
        'Reads the new partitioned ledger transaction reference and renders receipt metadata for merchant checkout flows.',
      acceptanceCriteria:
        'Contract tests pass against settlement-api v2 payload and idempotency replay responses.',
      status: 'In Review',
      priority: 'High',
      issueType: 'Story',
      team: 'Checkout Experience',
      assignee: 'Devon Park',
      services: ['checkout-web', 'settlement-api'],
      fixVersions: ['v2.14.0'],
      labels: ['checkout', 'api-contract'],
      linkedDocIds: ['doc-rb-ledger'],
      blocks: [],
      dependsOn: ['PAY-104'],
      updatedAt: '2026-12-01T15:00:00Z'
    },
    {
      key: 'INFRA-72',
      summary: 'Provision feature-flag canary rules for ledger v2 traffic ramp',
      description:
        'Configures progressive canary rollout rules (2% -> 10% -> 50% -> 100%) and double-charge anomaly alert thresholds.',
      acceptanceCriteria:
        'Canary flag verified in pre-prod; rollback toggle flips traffic in under 30s.',
      status: 'Done',
      priority: 'Medium',
      issueType: 'Task',
      team: 'Platform SRE',
      assignee: 'Aisha Mensah',
      services: ['checkout-ledger'],
      fixVersions: ['v2.14.0'],
      labels: ['canary', 'feature-flag', 'rollback'],
      linkedDocIds: ['doc-rb-ledger'],
      blocks: [],
      dependsOn: [],
      updatedAt: '2026-11-30T14:00:00Z'
    },

    // ── Release v2.13.2 (Clean, SHIP_READY comparison release) ──
    {
      key: 'WHK-301',
      summary: 'Enforce jittered exponential backoff and circuit-breaker isolation on merchant webhooks',
      description:
        'Implements ADR-021 jittered exponential backoff with dead-letter queue replay and per-merchant circuit-breaker isolation so slow webhook endpoints never starve workers or roll back captures.',
      acceptanceCriteria:
        'Verified circuit-breaker isolation, jittered exponential backoff, and dead-letter queue replay under 5x slow-merchant chaos test.',
      status: 'Done',
      priority: 'High',
      issueType: 'Story',
      team: 'Merchant Integrations',
      assignee: 'Sofia Morales',
      services: ['billing-webhooks'],
      fixVersions: ['v2.13.2'],
      labels: ['webhook', 'circuit-breaker', 'backoff'],
      linkedDocIds: ['doc-adr-021', 'doc-rb-webhook', 'doc-pm-inc94'],
      blocks: [],
      dependsOn: [],
      updatedAt: '2026-11-29T16:10:00Z'
    },
    {
      key: 'WHK-304',
      summary: 'Add dead-letter queue depth telemetry dashboard and alert hook',
      description:
        'Publishes per-tenant DLQ depth and circuit-breaker state metrics to SRE alerting with runbook links.',
      acceptanceCriteria:
        'Alert fires cleanly when DLQ depth > 5,000; verified with webhook runbook.',
      status: 'In Review',
      priority: 'Medium',
      issueType: 'Task',
      team: 'Platform SRE',
      assignee: 'Aisha Mensah',
      services: ['billing-webhooks'],
      fixVersions: ['v2.13.2'],
      labels: ['telemetry', 'webhook'],
      linkedDocIds: ['doc-adr-021', 'doc-rb-webhook'],
      blocks: [],
      dependsOn: [],
      updatedAt: '2026-12-01T11:30:00Z'
    }
  ];

  const documents = [
    {
      id: 'doc-adr-014',
      code: 'ADR-014',
      docType: 'ADR',
      title: 'ADR-014: Distributed Ledger Idempotency & Settlement Semantics',
      spaceKey: 'ARCH',
      version: 4,
      status: 'CURRENT',
      author: 'Dr. Kenji Sato (Principal Architect)',
      updatedAt: '2026-12-01T21:15:00Z',
      services: ['checkout-ledger', 'settlement-api'],
      body: adr014CurrentBody,
      baselineSnapshot: {
        version: 3,
        body: adr014BaselineBody
      }
    },
    {
      id: 'doc-adr-021',
      code: 'ADR-021',
      docType: 'ADR',
      title: 'ADR-021: Event-Driven Webhook Delivery & Exponential Backoff',
      spaceKey: 'ARCH',
      version: 2,
      status: 'CURRENT',
      author: 'Dr. Kenji Sato (Principal Architect)',
      updatedAt: '2026-11-18T09:00:00Z',
      services: ['billing-webhooks'],
      body: adr021Body,
      baselineSnapshot: {
        version: 2,
        body: adr021Body
      }
    },
    {
      id: 'doc-rb-ledger',
      code: 'RB-LEDGER',
      docType: 'RUNBOOK',
      title: 'Runbook: Checkout Ledger Cutover & Instant Rollback',
      spaceKey: 'SRE',
      version: 5,
      status: 'CURRENT',
      author: 'Aisha Mensah',
      updatedAt: '2026-11-28T13:40:00Z',
      services: ['checkout-ledger'],
      body: runbookLedgerBody
    },
    {
      id: 'doc-rb-webhook',
      code: 'RB-WEBHOOK',
      docType: 'RUNBOOK',
      title: 'Runbook: Webhook Dispatcher Backpressure Recovery',
      spaceKey: 'SRE',
      version: 3,
      status: 'CURRENT',
      author: 'Aisha Mensah',
      updatedAt: '2026-11-25T10:15:00Z',
      services: ['billing-webhooks'],
      body: runbookWebhookBody
    },
    {
      id: 'doc-pm-inc88',
      code: 'INC-88',
      docType: 'POSTMORTEM',
      title: 'Postmortem INC-88: Double-Charge Ledger Replay Outage',
      spaceKey: 'INCIDENTS',
      version: 2,
      severity: 'P1',
      status: 'PUBLISHED',
      author: 'Incident Command',
      incidentDate: '2026-10-21T04:12:00Z',
      updatedAt: '2026-10-24T17:00:00Z',
      services: ['checkout-ledger', 'settlement-api'],
      body: postmortemInc88Body,
      preventativeSafeguards: [
        'Run idempotency replay stress test before any checkout-ledger schema migration release',
        'Verify dual-write reconciliation lock remains active throughout cutover'
      ]
    },
    {
      id: 'doc-pm-inc94',
      code: 'INC-94',
      docType: 'POSTMORTEM',
      title: 'Postmortem INC-94: Webhook Worker Pool Starvation',
      spaceKey: 'INCIDENTS',
      version: 1,
      severity: 'P2',
      status: 'PUBLISHED',
      author: 'Incident Command',
      incidentDate: '2026-09-14T19:30:00Z',
      updatedAt: '2026-09-16T12:00:00Z',
      services: ['billing-webhooks'],
      body: postmortemInc94Body,
      preventativeSafeguards: [
        'Enforce circuit-breaker isolation and jittered exponential backoff on webhook retries'
      ]
    }
  ];

  const pullRequests = [
    {
      id: 'pr-4821',
      number: 4821,
      repo: 'fincore/checkout-ledger',
      title: 'feat(ledger): switch settlement writer to ledger_entries_v2 partition',
      status: 'OPEN',
      filesChanged: 27,
      additions: 842,
      deletions: 319,
      issueKeys: ['PAY-104'],
      changedPaths: ['src/ledger/writer.ts', 'migrations/20261201_partition_ledger.sql']
    },
    {
      id: 'pr-4834',
      number: 4834,
      repo: 'fincore/settlement-api',
      title: 'feat(cache): composite redis+pg idempotency cache',
      status: 'OPEN',
      filesChanged: 14,
      additions: 410,
      deletions: 68,
      issueKeys: ['PAY-106'],
      changedPaths: ['src/idempotency/cache.ts', 'src/failover/router.ts']
    },
    {
      id: 'pr-4812',
      number: 4812,
      repo: 'fincore/checkout-web',
      title: 'feat(checkout): render v2 ledger receipt reference',
      status: 'APPROVED',
      filesChanged: 9,
      additions: 185,
      deletions: 44,
      issueKeys: ['CHK-219'],
      changedPaths: ['src/api/receipt.ts']
    },
    {
      id: 'pr-4790',
      number: 4790,
      repo: 'fincore/billing-webhooks',
      title: 'fix(webhooks): jittered exponential backoff + per-merchant circuit-breaker',
      status: 'MERGED',
      filesChanged: 11,
      additions: 294,
      deletions: 102,
      issueKeys: ['WHK-301'],
      changedPaths: ['src/dispatcher/backoff.ts', 'src/dispatcher/circuitBreaker.ts']
    }
  ];

  const teamworkGraphRelations = [
    { source: 'PAY-104', target: 'doc-adr-014', type: 'GOVERNED_BY_ADR', label: 'Teamwork Graph: Jira -> Confluence ADR' },
    { source: 'PAY-104', target: 'pr-4821', type: 'LINKED_PR', label: 'Teamwork Graph: IssueAssociatedPR' },
    { source: 'PAY-106', target: 'pr-4834', type: 'LINKED_PR', label: 'Teamwork Graph: IssueAssociatedPR' },
    { source: 'CHK-219', target: 'pr-4812', type: 'LINKED_PR', label: 'Teamwork Graph: IssueAssociatedPR' },
    { source: 'PAY-109', target: 'doc-pm-inc88', type: 'ECHOES_POSTMORTEM', label: 'Teamwork Graph: Related Outage Context' }
  ];

  return {
    projectKey: 'PAY',
    releaseName,
    availableReleases: ['v2.14.0', 'v2.13.2'],
    referenceDate: DEFAULT_REFERENCE_DATE,
    dataSource: 'SANDBOX_SCENARIO',
    issues: allIssues,
    documents,
    pullRequests,
    teamworkGraphRelations
  };
}

/**
 * Simulates an upstream Confluence ADR edit (used in live demo mode to show
 * real-time SHA-256 fingerprint mutation, drift detection, and confidence impact).
 * @param {object} workspace
 * @param {string} [docId]
 */
export function applySimulatedAdrEdit(workspace, docId = 'doc-adr-014') {
  const cloned = JSON.parse(JSON.stringify(workspace));
  const doc = cloned.documents.find((d) => d.id === docId);
  if (!doc) return cloned;

  doc.version = (doc.version ?? 1) + 1;
  doc.updatedAt = new Date().toISOString();
  doc.author = 'Security Architecture Board (Live Edit)';
  doc.body = `${doc.body}\n\n## ${doc.version}. Emergency Compliance Addendum (v${doc.version})\n- MUST: Require hardware-backed HMAC audit signatures and dual-write cryptographic checksum verification on all checkout-ledger settlement writes.\n- MUST NOT: Allow unencrypted PII fields in settlement-api retry cache payloads.\n`;
  return cloned;
}
