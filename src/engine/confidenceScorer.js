/**
 * ShipGuard 5-Pillar Explainable Release Confidence Engine.
 *
 * Combines Teamwork Graph multi-hop blast radius, SHA-256 ADR drift alerts,
 * deterministic guardrail compliance, historical postmortem echoes, and
 * operational readiness into a transparent 0-100 Release Confidence Index.
 */

import {
  NODE_TYPES,
  buildContextGraph,
  detectDependencyCycles,
  serializeGraphForUi,
  traceBlastRadius,
  traceDocumentImpact
} from './blastRadius.js';
import {
  detectAdrDrift,
  detectPostmortemEchoes,
  evaluateGuardrailCompliance
} from './driftDetector.js';

const PILLAR_WEIGHTS = {
  dependencyHealth: 0.25,
  adrAlignment: 0.25,
  incidentSafety: 0.20,
  operationalReadiness: 0.15,
  graphCohesion: 0.15
};

const STALE_DOC_DAYS = 90;

function daysBetween(isoDate, referenceIso) {
  if (!isoDate) return 0;
  const a = new Date(isoDate).getTime();
  const b = new Date(referenceIso ?? Date.now()).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
}

function clamp(val, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Evaluates complete release readiness across all five pillars and produces
 * per-issue risk diagnostics, serialized graph topology, and ranked 1-click mitigations.
 *
 * @param {object} workspaceData
 * @param {{
 *   releaseName?: string,
 *   baselines?: Record<string, object>,
 *   acknowledgments?: Record<string, object>,
 *   mitigatedIds?: string[] | Set<string>,
 *   referenceDate?: string
 * }} [options]
 */
export function assessReleaseConfidence(workspaceData, options = {}) {
  const referenceDate = options.referenceDate ?? workspaceData.referenceDate ?? new Date().toISOString();
  const releaseName = options.releaseName ?? workspaceData.releaseName ?? 'Active Release';
  const mitigatedSet = new Set(options.mitigatedIds ?? []);

  // Filter issues by releaseName when explicitly scoped and matching issues exist
  const allIssues = workspaceData.issues ?? [];
  const matchingReleaseIssues = options.releaseName
    ? allIssues.filter((i) => (i.fixVersions ?? []).includes(options.releaseName))
    : allIssues;
  const scopedIssues = matchingReleaseIssues.length > 0 ? matchingReleaseIssues : allIssues;

  // Keep cross-project blocking issues in the graph even if they belong to another version
  const referencedKeys = new Set(scopedIssues.map((i) => i.key));
  for (const issue of scopedIssues) {
    for (const k of [...(issue.blocks ?? []), ...(issue.dependsOn ?? [])]) {
      referencedKeys.add(k);
    }
    if (issue.parentKey) referencedKeys.add(issue.parentKey);
  }
  const graphIssues = allIssues.filter(
    (i) =>
      referencedKeys.has(i.key) ||
      (i.blocks ?? []).some((b) => referencedKeys.has(b))
  );

  const scopedWorkspace = {
    ...workspaceData,
    issues: graphIssues
  };

  const graph = buildContextGraph(scopedWorkspace);
  const cycles = detectDependencyCycles(graph);
  const { fingerprints, driftAlerts } = detectAdrDrift(
    scopedWorkspace,
    options.baselines ?? workspaceData.baselines ?? {},
    options.acknowledgments ?? workspaceData.acknowledgments ?? {}
  );
  const guardrailAudit = evaluateGuardrailCompliance(scopedWorkspace, mitigatedSet);
  const postmortemEchoes = detectPostmortemEchoes(scopedWorkspace, mitigatedSet);

  const unacknowledgedDrifts = driftAlerts.filter((d) => !d.acknowledged);
  const driftDocIds = new Set(unacknowledgedDrifts.map((d) => d.docId));
  const echoedPostmortemIds = new Set(
    postmortemEchoes.filter((e) => !e.safeguardVerified).map((e) => e.postmortemId)
  );

  // Per-issue blast radius & diagnostics
  const issueAssessments = scopedIssues.map((issue) => {
    const blast = traceBlastRadius(graph, issue.key, {
      maxDepth: 3,
      driftDocIds,
      echoedPostmortemIds
    });

    const issueDrifts = unacknowledgedDrifts.filter((d) =>
      d.affectedIssues.some((ai) => ai.key === issue.key)
    );
    const issueGuardrails = guardrailAudit.findings.filter((f) => f.issueKey === issue.key);
    const issueEchoes = postmortemEchoes.filter((e) => e.issueKey === issue.key);

    // Check rollback runbook linkage (direct link or shared service runbook)
    const issueServices = new Set((issue.services ?? issue.components ?? []).map((s) => s.toLowerCase()));
    const linkedRunbooks = (workspaceData.documents ?? []).filter((d) => {
      if (String(d.docType ?? '').toUpperCase() !== 'RUNBOOK') return false;
      const direct = (issue.linkedDocIds ?? []).includes(d.id);
      const viaService = (d.services ?? []).some((s) => issueServices.has(s.toLowerCase()));
      return direct || viaService;
    });

    const hasFreshRunbook = linkedRunbooks.some(
      (rb) => daysBetween(rb.updatedAt, referenceDate) <= STALE_DOC_DAYS
    );
    const needsRunbook =
      blast.tier === 'CRITICAL' ||
      blast.tier === 'ELEVATED' ||
      ['Highest', 'High'].includes(issue.priority ?? '');

    let localScore = 100;
    localScore -= blast.unresolvedBlockers.length * 18;
    localScore -= issueDrifts.length * 20;
    localScore -= issueGuardrails.length * 14;
    localScore -= issueEchoes.filter((e) => !e.safeguardVerified).length * 18;
    if (needsRunbook && linkedRunbooks.length === 0) localScore -= 16;
    else if (needsRunbook && !hasFreshRunbook) localScore -= 8;

    const confidenceScore = clamp(localScore);
    const statusVerdict =
      confidenceScore >= 80
        ? 'SHIP_READY'
        : confidenceScore >= 55
          ? 'NEEDS_MITIGATION'
          : 'HOLD_RELEASE';

    return {
      key: issue.key,
      summary: issue.summary,
      status: issue.status,
      priority: issue.priority ?? 'Medium',
      issueType: issue.issueType ?? 'Story',
      team: issue.team ?? 'Core Engineering',
      assignee: issue.assignee ?? 'Unassigned',
      services: issue.services ?? issue.components ?? [],
      fixVersions: issue.fixVersions ?? [],
      confidenceScore,
      verdict: statusVerdict,
      blastRadiusScore: blast.blastRadiusScore,
      blastTier: blast.tier,
      impactedServices: blast.impactedServices,
      impactedTeams: blast.impactedTeams,
      unresolvedBlockers: blast.unresolvedBlockers,
      shortestRiskPaths: blast.shortestRiskPaths,
      driftCount: issueDrifts.length,
      guardrailFindingCount: issueGuardrails.length,
      postmortemEchoCount: issueEchoes.length,
      hasRunbook: linkedRunbooks.length > 0,
      hasFreshRunbook,
      needsRunbook,
      linkedRunbookTitles: linkedRunbooks.map((r) => r.title)
    };
  });

  // ── PILLAR 1: Dependency & Blocker Health (25%) ──────────────────────────
  let depScore = 100;
  const depReasons = [];
  const allUnresolvedBlockers = [];
  const seenBlockerEdges = new Set();

  for (const ia of issueAssessments) {
    for (const blocker of ia.unresolvedBlockers) {
      const k = `${blocker.key}->${ia.key}`;
      if (seenBlockerEdges.has(k)) continue;
      seenBlockerEdges.add(k);
      allUnresolvedBlockers.push({ ...blocker, blockedIssueKey: ia.key });
      const penalty = ['Highest', 'Critical'].includes(blocker.priority) ? 28 : 16;
      depScore -= penalty;
      depReasons.push(`${blocker.key} (${blocker.priority}, ${blocker.status}) blocks ${ia.key} (-${penalty})`);
    }
  }

  for (const cycle of cycles) {
    depScore -= 25;
    depReasons.push(`Circular dependency detected: ${cycle.join(' -> ')} (-25)`);
  }

  const uniqueTeams = new Set(issueAssessments.flatMap((i) => i.impactedTeams));
  if (uniqueTeams.size >= 4 && allUnresolvedBlockers.length > 0) {
    depScore -= 8;
    depReasons.push(`Cross-team blast radius spans ${uniqueTeams.size} teams with active blockers (-8)`);
  }
  depScore = clamp(depScore);

  // ── PILLAR 2: ADR & Spec Alignment (25%) ─────────────────────────────────
  let adrScore = 100;
  const adrReasons = [];

  for (const drift of unacknowledgedDrifts) {
    const penalty = drift.severity === 'CRITICAL' ? 24 : 16;
    adrScore -= penalty;
    adrReasons.push(
      `Unacknowledged drift on ${drift.docCode} (v${drift.previousVersion}->v${drift.currentVersion}) affecting ${drift.affectedIssues.length} issue(s) (-${penalty})`
    );
  }

  for (const finding of guardrailAudit.findings) {
    const penalty = finding.severity === 'CRITICAL' ? 16 : 10;
    adrScore -= penalty;
    adrReasons.push(
      `${finding.issueKey} missing ${finding.docCode} ${finding.directive} guardrail verification (-${penalty})`
    );
  }

  const adrs = (workspaceData.documents ?? []).filter(
    (d) => String(d.docType ?? '').toUpperCase() === 'ADR'
  );
  const criticalIssuesWithoutAdr = scopedIssues.filter((issue) => {
    const isHighImpact = ['Highest', 'High'].includes(issue.priority ?? '');
    if (!isHighImpact) return false;
    const hasLinkedAdr = (issue.linkedDocIds ?? []).some((id) =>
      adrs.some((a) => a.id === id)
    );
    const hasServiceAdr = adrs.some((a) =>
      (a.services ?? []).some((s) =>
        (issue.services ?? issue.components ?? []).map((x) => x.toLowerCase()).includes(s.toLowerCase())
      )
    );
    return !hasLinkedAdr && !hasServiceAdr;
  });

  for (const orphan of criticalIssuesWithoutAdr) {
    adrScore -= 12;
    adrReasons.push(`High-priority ${orphan.key} has no governing Confluence ADR linked (-12)`);
  }
  adrScore = clamp(adrScore);

  // ── PILLAR 3: Institutional Incident Safety (20%) ────────────────────────
  let incScore = 100;
  const incReasons = [];

  const activeIncidents = scopedIssues.filter(
    (i) =>
      ['incident', 'bug'].includes(String(i.issueType ?? '').toLowerCase()) &&
      ['Highest', 'Critical'].includes(i.priority ?? '') &&
      !['done', 'closed', 'resolved'].includes(String(i.status ?? '').toLowerCase())
  );

  for (const inc of activeIncidents) {
    incScore -= 24;
    incReasons.push(`Active ${inc.priority} ${inc.issueType} ${inc.key} open in release scope (-24)`);
  }

  for (const echo of postmortemEchoes) {
    if (!echo.safeguardVerified) {
      const penalty = echo.severity === 'P1' ? 22 : 14;
      incScore -= penalty;
      incReasons.push(
        `${echo.issueKey} echoes ${echo.severity} postmortem ${echo.postmortemCode} (${echo.similarityPercent}% match) with ${echo.missingSafeguards.length} unverified safeguard(s) (-${penalty})`
      );
    }
  }
  incScore = clamp(incScore);

  // ── PILLAR 4: Operational & Rollback Readiness (15%) ─────────────────────
  let opsScore = 100;
  const opsReasons = [];

  for (const ia of issueAssessments) {
    if (ia.needsRunbook && !ia.hasRunbook) {
      opsScore -= 24;
      opsReasons.push(`${ia.key} (${ia.blastTier} blast radius) is missing a linked rollback runbook (-24)`);
    } else if (ia.needsRunbook && !ia.hasFreshRunbook) {
      opsScore -= 12;
      opsReasons.push(`${ia.key} rollback runbook is older than ${STALE_DOC_DAYS} days (-12)`);
    }
    if (ia.assignee === 'Unassigned' && ['Highest', 'High'].includes(ia.priority)) {
      opsScore -= 12;
      opsReasons.push(`High-priority ${ia.key} has no assigned owner (-12)`);
    }
  }
  opsScore = clamp(opsScore);

  // ── PILLAR 5: Graph Cohesion & Context Completeness (15%) ────────────────
  let graphScore = 100;
  const graphReasons = [];
  const prs = workspaceData.pullRequests ?? [];

  for (const issue of scopedIssues) {
    const hasDocs = (issue.linkedDocIds ?? []).length > 0;
    const hasPr = prs.some((pr) => (pr.issueKeys ?? []).includes(issue.key));
    if (!hasDocs && !hasPr && ['Highest', 'High'].includes(issue.priority ?? '')) {
      graphScore -= 15;
      graphReasons.push(`${issue.key} is a context orphan (0 linked Confluence docs or PRs) (-15)`);
    }
  }

  for (const doc of workspaceData.documents ?? []) {
    if (String(doc.docType ?? '').toUpperCase() === 'POSTMORTEM') continue;
    const ageDays = daysBetween(doc.updatedAt, referenceDate);
    if (ageDays > STALE_DOC_DAYS) {
      graphScore -= 10;
      graphReasons.push(`${doc.code ?? doc.title} has not been verified in ${ageDays} days (-10)`);
    }
  }
  graphScore = clamp(graphScore);

  // Weighted composite score + hard-gate guardrails
  const weightedScore =
    depScore * PILLAR_WEIGHTS.dependencyHealth +
    adrScore * PILLAR_WEIGHTS.adrAlignment +
    incScore * PILLAR_WEIGHTS.incidentSafety +
    opsScore * PILLAR_WEIGHTS.operationalReadiness +
    graphScore * PILLAR_WEIGHTS.graphCohesion;

  const hasP1Blocker = allUnresolvedBlockers.some((b) =>
    ['Highest', 'Critical'].includes(b.priority)
  );
  const hasCriticalUnackDrift = unacknowledgedDrifts.some((d) => d.severity === 'CRITICAL');

  let overallScore = clamp(weightedScore);
  const hardGates = [];

  if (cycles.length > 0) {
    overallScore = Math.min(overallScore, 49);
    hardGates.push('Dependency cycle detected in release graph (score capped below 50)');
  }
  if (hasP1Blocker) {
    overallScore = Math.min(overallScore, 54);
    hardGates.push('Active Highest/Critical blocker prevents automatic SHIP_READY verdict');
  }
  if (hasCriticalUnackDrift) {
    overallScore = Math.min(overallScore, 74);
    hardGates.push('Unacknowledged CRITICAL ADR drift requires explicit review sign-off');
  }

  const verdict =
    overallScore >= 80
      ? 'SHIP_READY'
      : overallScore >= 55
        ? 'NEEDS_MITIGATION'
        : 'HOLD_RELEASE';

  // Build ranked actionable mitigations
  const mitigations = [];

  for (const drift of unacknowledgedDrifts) {
    mitigations.push({
      id: `mit:drift:${drift.docId}`,
      actionType: 'ACKNOWLEDGE_DRIFT',
      severity: drift.severity,
      estimatedUplift: drift.severity === 'CRITICAL' ? 12 : 8,
      title: `Review & acknowledge ${drift.docCode} v${drift.currentVersion} drift`,
      description: `${drift.changedSections.map((s) => s.heading).join(', ') || 'Spec content'} changed; verify ${drift.affectedIssues.map((i) => i.key).join(', ')}.`,
      targetDocId: drift.docId,
      targetHash: drift.currentFullHash,
      targetIssueKey: drift.affectedIssues[0]?.key ?? scopedIssues[0]?.key
    });
  }

  for (const blocker of allUnresolvedBlockers) {
    mitigations.push({
      id: `mit:blocker:${blocker.key}:${blocker.blockedIssueKey}`,
      actionType: 'RESOLVE_BLOCKER',
      severity: ['Highest', 'Critical'].includes(blocker.priority) ? 'CRITICAL' : 'HIGH',
      estimatedUplift: ['Highest', 'Critical'].includes(blocker.priority) ? 14 : 7,
      title: `Resolve upstream blocker ${blocker.key} before promoting ${blocker.blockedIssueKey}`,
      description: `${blocker.title} (${blocker.status}, ${blocker.priority}) directly blocks release cutover.`,
      targetIssueKey: blocker.key
    });
  }

  for (const echo of postmortemEchoes.filter((e) => !e.safeguardVerified)) {
    mitigations.push({
      id: `mit:echo:${echo.id}`,
      actionType: 'CREATE_MITIGATION_TASK',
      mitigationRefId: echo.id,
      severity: echo.severity === 'P1' ? 'CRITICAL' : 'HIGH',
      estimatedUplift: 9,
      title: `Add ${echo.postmortemCode} safeguard verification to ${echo.issueKey}`,
      description: `Unverified safeguard from historical outage "${echo.postmortemTitle}": ${echo.missingSafeguards[0] ?? 'Add regression verification test'}.`,
      targetIssueKey: echo.issueKey,
      rationale: echo.summary
    });
  }

  for (const finding of guardrailAudit.findings.slice(0, 4)) {
    mitigations.push({
      id: `mit:gr:${finding.id}`,
      actionType: 'CREATE_MITIGATION_TASK',
      mitigationRefId: finding.id,
      severity: finding.severity,
      estimatedUplift: 6,
      title: `Verify ${finding.docCode} ${finding.directive} guardrail on ${finding.issueKey}`,
      description: finding.ruleText,
      targetIssueKey: finding.issueKey,
      rationale: finding.reason
    });
  }

  for (const ia of issueAssessments.filter((i) => i.needsRunbook && !i.hasRunbook)) {
    mitigations.push({
      id: `mit:runbook:${ia.key}`,
      actionType: 'CREATE_MITIGATION_TASK',
      severity: 'HIGH',
      estimatedUplift: 7,
      title: `Link Confluence rollback runbook for ${ia.key}`,
      description: `${ia.key} has ${ia.blastTier} blast radius (${ia.blastRadiusScore}/100) across ${ia.impactedServices.join(', ') || 'core services'} without a rollback procedure.`,
      targetIssueKey: ia.key,
      rationale: `Missing rollback runbook for ${ia.blastTier} blast-radius issue ${ia.key}`
    });
  }

  mitigations.sort((a, b) => b.estimatedUplift - a.estimatedUplift);

  // Compute Confluence document reverse-impact index (used by Confluence Macro & UI preview)
  const documentImpacts = (workspaceData.documents ?? []).map((doc) => ({
    ...traceDocumentImpact(graph, doc.id),
    fingerprint: fingerprints[doc.id],
    drift: driftAlerts.find((d) => d.docId === doc.id) ?? null,
    guardrailCount: guardrailAudit.guardrails.filter((g) => g.docId === doc.id).length
  }));

  const maxBlastRadius = Math.max(0, ...issueAssessments.map((i) => i.blastRadiusScore));

  return {
    projectKey: workspaceData.projectKey ?? 'PAY',
    releaseName,
    evaluatedAt: referenceDate,
    dataSource: workspaceData.dataSource ?? 'TEAMWORK_GRAPH_AND_APIS',
    overallScore,
    verdict,
    hardGates,
    maxBlastRadius,
    summaryMetrics: {
      totalIssues: scopedIssues.length,
      doneIssues: scopedIssues.filter((i) => ['done', 'closed', 'resolved'].includes(String(i.status ?? '').toLowerCase())).length,
      unresolvedBlockers: allUnresolvedBlockers.length,
      unacknowledgedDrifts: unacknowledgedDrifts.length,
      guardrailFindings: guardrailAudit.findings.length,
      postmortemEchoes: postmortemEchoes.length,
      impactedServices: [...new Set(issueAssessments.flatMap((i) => i.impactedServices))],
      impactedTeams: [...uniqueTeams],
      dependencyCycles: cycles.length
    },
    pillars: [
      {
        key: 'dependencyHealth',
        label: 'Dependency & Blocker Health',
        weight: 25,
        score: depScore,
        reasons: depReasons.length > 0 ? depReasons : ['Zero unresolved upstream blockers or dependency cycles.']
      },
      {
        key: 'adrAlignment',
        label: 'ADR & Spec Alignment',
        weight: 25,
        score: adrScore,
        reasons: adrReasons.length > 0 ? adrReasons : ['All linked Confluence ADRs are current and guardrails are verified.']
      },
      {
        key: 'incidentSafety',
        label: 'Institutional Incident Safety',
        weight: 20,
        score: incScore,
        reasons: incReasons.length > 0 ? incReasons : ['No unmitigated historical postmortem echoes or active P1 incidents.']
      },
      {
        key: 'operationalReadiness',
        label: 'Operational & Rollback Readiness',
        weight: 15,
        score: opsScore,
        reasons: opsReasons.length > 0 ? opsReasons : ['Fresh rollback runbooks and assigned owners confirmed for all critical items.']
      },
      {
        key: 'graphCohesion',
        label: 'Graph Cohesion & Context',
        weight: 15,
        score: graphScore,
        reasons: graphReasons.length > 0 ? graphReasons : ['Strong Teamwork Graph linkage across Jira work items, ADRs, and PRs.']
      }
    ],
    issues: issueAssessments.sort((a, b) => a.confidenceScore - b.confidenceScore),
    driftAlerts,
    guardrailFindings: guardrailAudit.findings,
    postmortemEchoes,
    cycles,
    mitigations,
    documentImpacts,
    graph: serializeGraphForUi(graph)
  };
}

/**
 * Generates a clean Confluence Storage Format XHTML Pre-Flight Release Readiness Brief.
 * @param {ReturnType<typeof assessReleaseConfidence>} assessment
 */
export function generateConfluenceStorageHtml(assessment) {
  const statusColor =
    assessment.verdict === 'SHIP_READY'
      ? 'Green'
      : assessment.verdict === 'NEEDS_MITIGATION'
        ? 'Yellow'
        : 'Red';

  const esc = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const pillarRows = assessment.pillars
    .map(
      (p) => `<tr>
        <td><strong>${esc(p.label)}</strong></td>
        <td>${p.weight}%</td>
        <td><strong>${p.score} / 100</strong></td>
        <td>${esc(p.reasons[0])}</td>
      </tr>`
    )
    .join('');

  const mitigationRows =
    assessment.mitigations.length > 0
      ? assessment.mitigations
          .slice(0, 8)
          .map(
            (m) => `<tr>
              <td>${esc(m.severity)}</td>
              <td>${esc(m.targetIssueKey ?? m.targetDocId ?? '-')}</td>
              <td><strong>${esc(m.title)}</strong><br/>${esc(m.description)}</td>
              <td>+${m.estimatedUplift} pts</td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="4">No open release mitigations required.</td></tr>';

  return `
<ac:structured-macro ac:name="info">
  <ac:rich-text-body>
    <p><strong>ShipGuard Pre-Flight Release Readiness Brief</strong> — Generated ${esc(assessment.evaluatedAt)}</p>
    <p>Project: <strong>${esc(assessment.projectKey)}</strong> | Release: <strong>${esc(assessment.releaseName)}</strong> | Verdict: <ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${statusColor}</ac:parameter><ac:parameter ac:name="title">${esc(assessment.verdict)}</ac:parameter></ac:structured-macro> (<strong>${assessment.overallScore}/100</strong>)</p>
  </ac:rich-text-body>
</ac:structured-macro>

<h2>5-Pillar Release Confidence Breakdown</h2>
<table>
  <thead>
    <tr><th>Pillar</th><th>Weight</th><th>Score</th><th>Primary Evidence</th></tr>
  </thead>
  <tbody>${pillarRows}</tbody>
</table>

<h2>Actionable Pre-Flight Mitigations</h2>
<table>
  <thead>
    <tr><th>Severity</th><th>Target</th><th>Required Action</th><th>Confidence Uplift</th></tr>
  </thead>
  <tbody>${mitigationRows}</tbody>
</table>

<h2>Release Sign-Off Checklist</h2>
<ac:task-list>
  <ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>Engineering Lead reviewed blast radius across ${esc(assessment.summaryMetrics.impactedServices.join(', ') || 'core services')}</ac:task-body></ac:task>
  <ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>All upstream ADR drift alerts acknowledged and guardrails verified</ac:task-body></ac:task>
  <ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>Rollback runbooks and postmortem safeguards confirmed prior to production cutover</ac:task-body></ac:task>
</ac:task-list>
`.trim();
}

/**
 * Generates a Markdown summary suitable for Rovo Agent / MCP tool responses.
 * @param {ReturnType<typeof assessReleaseConfidence>} assessment
 */
export function generateConfluenceReportMarkdown(assessment) {
  const lines = [
    `# ShipGuard Pre-Flight Readiness Brief — ${assessment.projectKey} (${assessment.releaseName})`,
    '',
    `- **Verdict:** \`${assessment.verdict}\` (**${assessment.overallScore}/100**)`,
    `- **Peak Blast Radius:** ${assessment.maxBlastRadius}/100 across ${assessment.summaryMetrics.impactedServices.join(', ') || 'core services'}`,
    `- **Unresolved Blockers:** ${assessment.summaryMetrics.unresolvedBlockers} | **Unacknowledged ADR Drift:** ${assessment.summaryMetrics.unacknowledgedDrifts} | **Postmortem Echoes:** ${assessment.summaryMetrics.postmortemEchoes}`,
    '',
    '## 5-Pillar Breakdown',
    ...assessment.pillars.map((p) => `- **${p.label} (${p.weight}%):** ${p.score}/100 — ${p.reasons[0]}`),
    '',
    '## Top Mitigations',
    ...(assessment.mitigations.length > 0
      ? assessment.mitigations.slice(0, 5).map((m, idx) => `${idx + 1}. **[${m.severity}] ${m.title}** (+${m.estimatedUplift} pts) — ${m.description}`)
      : ['None — ready to ship!'])
  ];
  return lines.join('\n');
}
