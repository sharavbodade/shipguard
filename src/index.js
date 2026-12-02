/**
 * ShipGuard Forge Serverless Entry Point (`src/index.js`).
 *
 * Exports:
 *  - `resolverHandler` -> Serves all Custom UI surfaces (Jira Project Page, Jira Issue Panel, Confluence Macro)
 *  - `triggerHandler`  -> Processes live `avi:jira:*` and `avi:confluence:updated:page` events
 *  - 5 Rovo / MCP action exports referenced directly by `manifest.yml`
 */

import ResolverPkg from '@forge/resolver';
import { buildContextGraph, traceBlastRadius } from './engine/blastRadius.js';
import { assessReleaseConfidence } from './engine/confidenceScorer.js';
import {
  createJiraMitigationTask,
  loadWorkspaceData,
  publishConfluenceReadinessBrief
} from './services/atlassianClient.js';
import { seedRealAtlassianWorkspace } from './services/demoSeeder.js';
import {
  appendAuditEvent,
  getAuditLog,
  getSandboxState,
  resetSandboxState,
  saveAcknowledgment,
  updateSandboxState
} from './services/storageService.js';
import { handleProductEvent } from './triggers/contextTriggers.js';
import {
  assessReleaseConfidenceAction,
  checkAdrDriftAction,
  createMitigationTaskAction,
  publishReadinessReportAction,
  traceIssueBlastRadiusAction
} from './rovo/actions.js';
import {
  generateConfluenceReportMarkdown,
  generateConfluenceStorageHtml
} from './engine/confidenceScorer.js';

const Resolver = ResolverPkg.default ?? ResolverPkg;
const resolver = new Resolver();

function extractProjectAndIssue(req) {
  const ext = req.context?.extension ?? {};
  const projectKey = req.payload?.projectKey ?? ext.project?.key ?? undefined;
  const issueKey = req.payload?.issueKey ?? ext.issue?.key ?? undefined;
  const contentId = req.payload?.docId ?? (ext.content?.id ? `conf-${ext.content.id}` : undefined);
  return {
    projectKey,
    issueKey,
    contentId,
    accountId: req.context?.accountId ?? null,
    cloudId: req.context?.cloudId ?? null
  };
}

resolver.define('getDashboardData', async (req) => {
  const { projectKey, accountId, cloudId } = extractProjectAndIssue(req);
  const releaseName = req.payload?.releaseName;

  const { workspace, baselines, acknowledgments, mitigationState, sandboxState } =
    await loadWorkspaceData({ projectKey, releaseName, accountId, cloudId });

  const assessment = assessReleaseConfidence(workspace, {
    releaseName: releaseName || workspace.releaseName,
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  const auditLog = await getAuditLog();

  return {
    assessment,
    availableReleases: workspace.availableReleases ?? [assessment.releaseName],
    teamworkGraphTelemetry: workspace.teamworkGraphTelemetry,
    mitigationState,
    sandboxState,
    auditLog
  };
});

resolver.define('getIssuePanelData', async (req) => {
  const { projectKey, issueKey, accountId, cloudId } = extractProjectAndIssue(req);
  const targetKey = issueKey || 'PAY-104';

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

  const effectiveKey = graph.nodes.has(targetKey)
    ? targetKey
    : assessment.issues[0]?.key ?? 'PAY-104';

  const blast = traceBlastRadius(graph, effectiveKey, {
    maxDepth: 3,
    driftDocIds,
    echoedPostmortemIds: echoedPmIds
  });

  const issue = assessment.issues.find((i) => i.key === effectiveKey) ?? assessment.issues[0] ?? null;
  const issueDrifts = assessment.driftAlerts.filter((d) =>
    d.affectedIssues.some((ai) => ai.key === effectiveKey)
  );
  const issueGuardrails = assessment.guardrailFindings.filter((f) => f.issueKey === effectiveKey);
  const issueEchoes = assessment.postmortemEchoes.filter((e) => e.issueKey === effectiveKey);

  return {
    issueKey: effectiveKey,
    dataSource: workspace.dataSource,
    issue,
    blast,
    drifts: issueDrifts,
    guardrails: issueGuardrails,
    echoes: issueEchoes,
    releaseOverallScore: assessment.overallScore,
    releaseVerdict: assessment.verdict,
    releaseName: assessment.releaseName
  };
});

resolver.define('getConfluenceMacroData', async (req) => {
  const { projectKey, contentId, accountId, cloudId } = extractProjectAndIssue(req);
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

  const docImpact =
    assessment.documentImpacts.find((d) => d.docId === contentId) ??
    assessment.documentImpacts.find((d) => d.docId === 'doc-adr-014') ??
    assessment.documentImpacts[0] ??
    null;

  return {
    dataSource: workspace.dataSource,
    docImpact,
    allDocuments: assessment.documentImpacts.map((d) => ({
      docId: d.docId,
      docTitle: d.docTitle,
      docType: d.docType,
      impactLevel: d.impactLevel
    })),
    releaseOverallScore: assessment.overallScore,
    releaseVerdict: assessment.verdict
  };
});

resolver.define('acknowledgeDrift', async (req) => {
  const { docId, currentFullHash, docCode } = req.payload ?? {};
  const actor = req.payload?.actor || req.context?.accountId || 'Release Engineer';
  const saved = await saveAcknowledgment(docId, currentFullHash, actor);

  await appendAuditEvent({
    kind: 'DRIFT_ACKNOWLEDGED',
    severity: 'SUCCESS',
    docId,
    title: `Acknowledged ADR drift on ${docCode || docId}`,
    detail: `Signed off SHA-256 ${String(currentFullHash ?? '').slice(0, 12)} by ${actor}.`
  });

  return { ok: true, acknowledgment: saved };
});

resolver.define('createMitigation', async (req) => {
  const { projectKey, accountId, cloudId } = extractProjectAndIssue(req);
  const { workspace } = await loadWorkspaceData({ projectKey, accountId, cloudId });
  const record = await createJiraMitigationTask({
    projectKey: req.payload?.projectKey || workspace.projectKey,
    parentIssueKey: req.payload?.parentIssueKey || 'PAY-104',
    title: req.payload?.title || 'Verify release guardrail',
    rationale: req.payload?.rationale || 'Mitigation generated from ShipGuard Release Hub',
    priority: req.payload?.priority || 'High',
    mitigationRefId: req.payload?.mitigationRefId,
    dataSource: workspace.dataSource
  });
  return { ok: true, record };
});

resolver.define('resolveBlocker', async (req) => {
  const issueKey = req.payload?.issueKey;
  if (!issueKey) return { ok: false, error: 'Missing issueKey' };
  const state = await getSandboxState();
  const nextResolved = [...new Set([...(state.resolvedBlockers ?? []), issueKey])];
  await updateSandboxState({ resolvedBlockers: nextResolved });
  await appendAuditEvent({
    kind: 'BLOCKER_RESOLVED',
    severity: 'SUCCESS',
    issueKey,
    title: `Marked blocker ${issueKey} resolved in release gate`,
    detail: 'Recomputed Release Confidence Index and cleared hard-gate cap.'
  });
  return { ok: true, resolvedBlockers: nextResolved };
});

resolver.define('simulateAdrEdit', async (req) => {
  const state = await getSandboxState();
  const nextCount = (state.simulatedEdits ?? 0) + 1;
  await updateSandboxState({ mode: 'SANDBOX', simulatedEdits: nextCount });
  await appendAuditEvent({
    kind: 'LIVE_ADR_DRIFT',
    severity: 'CRITICAL',
    docId: 'doc-adr-014',
    title: `Simulated upstream edit on ADR-014 (v${4 + nextCount})`,
    detail: 'Emergency Compliance Addendum added to Confluence ADR-014; SHA-256 fingerprint mutated and downstream Jira tickets flagged.'
  });
  return { ok: true, simulatedEdits: nextCount };
});

resolver.define('publishReadinessReport', async (req) => {
  const { projectKey, accountId, cloudId } = extractProjectAndIssue(req);
  const { workspace, baselines, acknowledgments, mitigationState } = await loadWorkspaceData({
    projectKey,
    releaseName: req.payload?.releaseName,
    accountId,
    cloudId
  });
  const releaseName = req.payload?.releaseName || workspace.releaseName;
  const assessment = assessReleaseConfidence(workspace, {
    releaseName,
    baselines,
    acknowledgments,
    mitigatedIds: mitigationState.mitigatedIds
  });

  const title = `ShipGuard Pre-Flight Readiness Brief — ${assessment.projectKey} ${releaseName} (${assessment.overallScore}/100)`;
  const report = await publishConfluenceReadinessBrief({
    title,
    storageHtml: generateConfluenceStorageHtml(assessment),
    markdownSummary: generateConfluenceReportMarkdown(assessment),
    spaceKey: req.payload?.spaceKey,
    projectKey: assessment.projectKey,
    releaseName,
    overallScore: assessment.overallScore,
    verdict: assessment.verdict,
    dataSource: workspace.dataSource
  });
  return { ok: true, report };
});

resolver.define('toggleDataMode', async (req) => {
  const mode = req.payload?.mode || 'SANDBOX';
  const releaseName = req.payload?.releaseName;
  const patch = { mode };
  if (releaseName) patch.releaseName = releaseName;
  const updated = await updateSandboxState(patch);
  return { ok: true, sandboxState: updated };
});

resolver.define('resetSandbox', async () => {
  await resetSandboxState();
  return { ok: true };
});

resolver.define('seedRealWorkspace', async (req) => {
  const { projectKey } = extractProjectAndIssue(req);
  return seedRealAtlassianWorkspace({
    projectKey: req.payload?.projectKey || projectKey,
    spaceKey: req.payload?.spaceKey
  });
});

resolver.define('invokeMcpToolPreview', async (req) => {
  const toolKey = req.payload?.toolKey;
  const args = req.payload?.args ?? {};
  const ctx = {
    accountId: req.context?.accountId ?? null,
    cloudId: req.context?.cloudId ?? null
  };

  switch (toolKey) {
    case 'assess-release-confidence':
      return assessReleaseConfidenceAction(args, ctx);
    case 'trace-issue-blast-radius':
      return traceIssueBlastRadiusAction(args, ctx);
    case 'check-adr-drift':
      return checkAdrDriftAction(args, ctx);
    case 'create-mitigation-task':
      return createMitigationTaskAction(args, ctx);
    case 'publish-readiness-report':
      return publishReadinessReportAction(args, ctx);
    default:
      return { error: `Unknown ShipGuard MCP tool: ${toolKey}` };
  }
});

export const resolverHandler = resolver.getDefinitions();
export const triggerHandler = handleProductEvent;
export {
  assessReleaseConfidenceAction,
  traceIssueBlastRadiusAction,
  checkAdrDriftAction,
  createMitigationTaskAction,
  publishReadinessReportAction
};
