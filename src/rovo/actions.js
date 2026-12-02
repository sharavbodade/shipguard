/**
 * ShipGuard Rovo Agent & Atlassian MCP (`rovo:mcp`) Action Handlers.
 *
 * Each handler serves both:
 *  - Atlassian Rovo Agent (`shipguard-release-officer`) & `release-readiness-audit` skill
 *  - External MCP clients (Cursor, Claude Code, Antigravity, Rovo Dev) via `rovo:mcp`
 *  - The Custom UI interactive MCP Tool Explorer
 */

import { buildContextGraph, traceBlastRadius } from '../engine/blastRadius.js';
import {
  assessReleaseConfidence,
  generateConfluenceReportMarkdown,
  generateConfluenceStorageHtml
} from '../engine/confidenceScorer.js';
import {
  createJiraMitigationTask,
  loadWorkspaceData,
  publishConfluenceReadinessBrief
} from '../services/atlassianClient.js';

function extractAuthContext(payload, context) {
  return {
    accountId: context?.accountId ?? payload?.context?.accountId ?? null,
    cloudId: context?.cloudId ?? payload?.context?.cloudId ?? null
  };
}

/**
 * Action: `assess-release-confidence` (GET)
 */
export async function assessReleaseConfidenceAction(payload = {}, context = {}) {
  const { accountId, cloudId } = extractAuthContext(payload, context);
  const { workspace, baselines, acknowledgments, mitigationState } = await loadWorkspaceData({
    projectKey: payload.projectKey,
    releaseName: payload.releaseName,
    accountId,
    cloudId
  });

  const assessment = assessReleaseConfidence(workspace, {
    releaseName: payload.releaseName || workspace.releaseName,
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  return {
    tool: 'assess-release-confidence',
    projectKey: assessment.projectKey,
    releaseName: assessment.releaseName,
    dataSource: assessment.dataSource,
    overallScore: assessment.overallScore,
    verdict: assessment.verdict,
    hardGates: assessment.hardGates,
    maxBlastRadius: assessment.maxBlastRadius,
    summaryMetrics: assessment.summaryMetrics,
    pillars: assessment.pillars.map((p) => ({
      pillar: p.label,
      weightPercent: p.weight,
      score: p.score,
      primaryReason: p.reasons[0]
    })),
    highestRiskIssues: assessment.issues.slice(0, 4).map((i) => ({
      key: i.key,
      summary: i.summary,
      confidenceScore: i.confidenceScore,
      verdict: i.verdict,
      blastRadiusScore: i.blastRadiusScore,
      blastTier: i.blastTier,
      unresolvedBlockers: i.unresolvedBlockers.map((b) => b.key)
    })),
    topMitigations: assessment.mitigations.slice(0, 5),
    teamworkGraphTelemetry: workspace.teamworkGraphTelemetry,
    summary: `Release ${assessment.releaseName} (${assessment.projectKey}) scored ${assessment.overallScore}/100 [${assessment.verdict}]. Blockers: ${assessment.summaryMetrics.unresolvedBlockers}, Unacknowledged ADR Drifts: ${assessment.summaryMetrics.unacknowledgedDrifts}, Postmortem Echoes: ${assessment.summaryMetrics.postmortemEchoes}.`
  };
}

/**
 * Action: `trace-issue-blast-radius` (GET)
 */
export async function traceIssueBlastRadiusAction(payload = {}, context = {}) {
  const { accountId, cloudId } = extractAuthContext(payload, context);
  const issueKey = String(payload.issueKey ?? 'PAY-104').trim().toUpperCase();
  const maxDepth = Math.min(4, Math.max(1, Number(payload.maxDepth ?? 3)));
  const projectKey = issueKey.includes('-') ? issueKey.split('-')[0] : payload.projectKey;

  const { workspace, baselines, acknowledgments, mitigationState } = await loadWorkspaceData({
    projectKey,
    accountId,
    cloudId
  });

  const assessment = assessReleaseConfidence(workspace, {
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  const graph = buildContextGraph(workspace);
  const driftDocIds = new Set(assessment.driftAlerts.filter((d) => !d.acknowledged).map((d) => d.docId));
  const echoedPmIds = new Set(
    assessment.postmortemEchoes.filter((e) => !e.safeguardVerified).map((e) => e.postmortemId)
  );

  const trace = traceBlastRadius(graph, issueKey, {
    maxDepth,
    driftDocIds,
    echoedPostmortemIds: echoedPmIds
  });

  const issueAssessment = assessment.issues.find((i) => i.key === issueKey) ?? null;

  return {
    tool: 'trace-issue-blast-radius',
    issueKey,
    found: trace.found,
    dataSource: workspace.dataSource,
    blastRadiusScore: trace.blastRadiusScore,
    tier: trace.tier,
    localConfidenceScore: issueAssessment?.confidenceScore ?? null,
    localVerdict: issueAssessment?.verdict ?? null,
    impactedServices: trace.impactedServices,
    impactedTeams: trace.impactedTeams,
    impactedArtifactCount: trace.impactedCount,
    unresolvedBlockers: trace.unresolvedBlockers,
    shortestRiskPaths: trace.shortestRiskPaths,
    topImpactedNodes: trace.impactedNodes.slice(0, 10).map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
      title: n.title,
      hopDistance: n.hopDistance,
      relationType: n.relationType,
      impactWeight: n.impactWeight
    })),
    summary: trace.summary
  };
}

/**
 * Action: `check-adr-drift` (GET)
 */
export async function checkAdrDriftAction(payload = {}, context = {}) {
  const { accountId, cloudId } = extractAuthContext(payload, context);
  const issueKey = payload.issueKey ? String(payload.issueKey).trim().toUpperCase() : null;
  const projectKey = payload.projectKey || (issueKey?.includes('-') ? issueKey.split('-')[0] : undefined);

  const { workspace, baselines, acknowledgments, mitigationState } = await loadWorkspaceData({
    projectKey,
    accountId,
    cloudId
  });

  const assessment = assessReleaseConfidence(workspace, {
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  const driftAlerts = issueKey
    ? assessment.driftAlerts.filter((d) => d.affectedIssues.some((i) => i.key === issueKey))
    : assessment.driftAlerts;

  const guardrailFindings = issueKey
    ? assessment.guardrailFindings.filter((f) => f.issueKey === issueKey)
    : assessment.guardrailFindings;

  const postmortemEchoes = issueKey
    ? assessment.postmortemEchoes.filter((e) => e.issueKey === issueKey)
    : assessment.postmortemEchoes;

  const unackCount = driftAlerts.filter((d) => !d.acknowledged).length;

  return {
    tool: 'check-adr-drift',
    scope: issueKey || assessment.projectKey,
    dataSource: workspace.dataSource,
    unacknowledgedDriftCount: unackCount,
    driftAlerts,
    guardrailFindings,
    postmortemEchoes,
    summary: `Found ${unackCount} unacknowledged ADR drift alert(s), ${guardrailFindings.length} unverified guardrail finding(s), and ${postmortemEchoes.length} historical postmortem echo(es) for ${issueKey || assessment.projectKey}.`
  };
}

/**
 * Action: `create-mitigation-task` (CREATE)
 */
export async function createMitigationTaskAction(payload = {}, context = {}) {
  const { accountId, cloudId } = extractAuthContext(payload, context);
  const parentIssueKey = String(payload.parentIssueKey ?? 'PAY-104').trim().toUpperCase();
  const title = String(payload.title ?? 'Verify ADR guardrails & rollback safeguard').trim();
  const rationale = String(
    payload.rationale ?? 'Generated by ShipGuard release readiness audit to mitigate identified release risk.'
  ).trim();
  const priority = payload.priority || 'High';
  const projectKey = parentIssueKey.includes('-') ? parentIssueKey.split('-')[0] : 'PAY';

  const { workspace } = await loadWorkspaceData({
    projectKey,
    accountId,
    cloudId
  });

  const created = await createJiraMitigationTask({
    projectKey,
    parentIssueKey,
    title,
    rationale,
    priority,
    mitigationRefId: payload.mitigationRefId,
    dataSource: workspace.dataSource
  });

  return {
    tool: 'create-mitigation-task',
    created: true,
    ...created,
    summary: `Created mitigation task ${created.issueKey} (${created.mode}) linked to ${parentIssueKey}: "${title}".`
  };
}

/**
 * Action: `publish-readiness-report` (CREATE)
 */
export async function publishReadinessReportAction(payload = {}, context = {}) {
  const { accountId, cloudId } = extractAuthContext(payload, context);
  const { workspace, baselines, acknowledgments, mitigationState } = await loadWorkspaceData({
    projectKey: payload.projectKey,
    releaseName: payload.releaseName,
    accountId,
    cloudId
  });

  const releaseName = payload.releaseName || workspace.releaseName;
  const assessment = assessReleaseConfidence(workspace, {
    releaseName,
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  const title = `ShipGuard Pre-Flight Readiness Brief — ${assessment.projectKey} ${releaseName} (${assessment.overallScore}/100)`;
  const storageHtml = generateConfluenceStorageHtml(assessment);
  const markdownSummary = generateConfluenceReportMarkdown(assessment);

  const report = await publishConfluenceReadinessBrief({
    title,
    storageHtml,
    markdownSummary,
    spaceKey: payload.spaceKey,
    projectKey: assessment.projectKey,
    releaseName,
    overallScore: assessment.overallScore,
    verdict: assessment.verdict,
    dataSource: workspace.dataSource
  });

  return {
    tool: 'publish-readiness-report',
    published: true,
    ...report,
    summary: `Published "${title}" (${report.mode}) with verdict ${assessment.verdict} (${assessment.overallScore}/100).`
  };
}
