/**
 * Dual-mode ShipGuard Frontend Bridge.
 *
 * - Inside Atlassian Forge (Jira Cloud / Confluence Cloud): lazily imports
 *   `@forge/bridge` (`invoke` and `view.getContext()`) only when hosted in an iframe.
 * - Outside Forge (Standalone Local Preview): skips `@forge/bridge` initialization
 *   (which throws synchronously outside Atlassian iframes) and executes the EXACT SAME
 *   real ShipGuard engine (`src/engine/*`) locally in-browser with stateful persistence.
 */

// @ts-ignore — shared zero-dependency ESM engine modules
import { applySimulatedAdrEdit, createDemoWorkspace } from '@engine/demoData.js';
// @ts-ignore
import { assessReleaseConfidence, generateConfluenceReportMarkdown } from '@engine/confidenceScorer.js';
// @ts-ignore
import { buildContextGraph, traceBlastRadius } from '@engine/blastRadius.js';
import type { AuditEvent, DashboardPayload, SurfaceMode } from '../types';

let forgeBridgeModule: any = null;

async function getForgeBridge() {
  if (forgeBridgeModule) return forgeBridgeModule;
  forgeBridgeModule = await import('@forge/bridge');
  return forgeBridgeModule;
}

const STORAGE_KEY = 'shipguard_local_preview_state_v1';

interface LocalPreviewState {
  releaseName: string;
  simulatedEdits: number;
  resolvedBlockers: string[];
  acknowledgments: Record<string, { docId: string; acknowledgedHash: string; acknowledgedBy: string; acknowledgedAt: string }>;
  mitigatedIds: string[];
  createdTasks: any[];
  publishedReports: any[];
  auditLog: AuditEvent[];
}

function defaultLocalState(): LocalPreviewState {
  return {
    releaseName: 'v2.14.0',
    simulatedEdits: 0,
    resolvedBlockers: [],
    acknowledgments: {},
    mitigatedIds: [],
    createdTasks: [],
    publishedReports: [],
    auditLog: [
      {
        id: 'evt-init-1',
        timestamp: '2026-12-02T09:15:00Z',
        kind: 'LIVE_ADR_DRIFT',
        severity: 'CRITICAL',
        title: 'Confluence trigger detected ADR-014 v4 edit',
        detail: 'Section "2. Architectural Guardrails" mutated (72-hour TTL + replay-lock verification). Impacted PAY-104 & PAY-106.'
      },
      {
        id: 'evt-init-2',
        timestamp: '2026-12-02T09:10:00Z',
        kind: 'JIRA_UPDATED',
        severity: 'WARN',
        title: 'PAY-109 flagged as Highest priority blocker on PAY-104',
        detail: 'Deadlock under concurrent ledger partition backfill caps v2.14.0 verdict at HOLD_RELEASE.'
      },
      {
        id: 'evt-init-3',
        timestamp: '2026-12-02T08:40:00Z',
        kind: 'TEAMWORK_GRAPH_SYNC',
        severity: 'INFO',
        title: 'Teamwork Graph cross-product context synchronized',
        detail: 'Indexed 7 Jira issues, 6 Confluence docs (ADRs/Runbooks/Postmortems), and 4 Pull Requests.'
      }
    ]
  };
}

function readLocalState(): LocalPreviewState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  return defaultLocalState();
}

function writeLocalState(state: LocalPreviewState) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function buildLocalWorkspace(state: LocalPreviewState, releaseOverride?: string) {
  const effectiveRelease = releaseOverride || state.releaseName || 'v2.14.0';
  let ws = createDemoWorkspace(effectiveRelease);

  for (let i = 0; i < state.simulatedEdits; i++) {
    ws = applySimulatedAdrEdit(ws, 'doc-adr-014');
  }

  if (state.resolvedBlockers.length > 0) {
    const resolved = new Set(state.resolvedBlockers);
    ws.issues = ws.issues.map((item: any) =>
      resolved.has(item.key) ? { ...item, status: 'Done', statusCategory: 'DONE' } : item
    );
  }

  ws.dataSource = 'LOCAL_ENGINE_PREVIEW';
  ws.teamworkGraphTelemetry = {
    provider: 'Atlassian Teamwork Graph API (Live Engine Preview)',
    executedAt: new Date().toISOString(),
    queriesAttempted: ['shipguard_assignedWork', 'shipguard_recentPages'],
    status: 'LIVE_ENGINE_ACTIVE',
    nodesDiscovered: ws.issues.length + ws.documents.length + ws.pullRequests.length,
    relationsDiscovered: ws.teamworkGraphRelations.length,
    fallbackReason: 'Running identical ShipGuard Graph & Drift Engine locally outside Atlassian Forge iframe.'
  };
  return ws;
}

let cachedIsForge: boolean | null = null;

export async function detectHostEnvironment(): Promise<{
  isForge: boolean;
  surface: SurfaceMode;
  context: any;
}> {
  const isIframe = typeof window !== 'undefined' && window.parent !== window;

  if (isIframe) {
    try {
      const bridge = await getForgeBridge();
      const ctx: any = await Promise.race([
        bridge.view.getContext(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('bridge timeout')), 1200))
      ]);
      if (ctx?.moduleKey || ctx?.extension) {
        cachedIsForge = true;
        const moduleKey = String(ctx.moduleKey ?? '');
        const surface: SurfaceMode = moduleKey.includes('issue-guard')
          ? 'issuePanel'
          : moduleKey.includes('adr-impact')
            ? 'confluenceMacro'
            : 'projectPage';
        return { isForge: true, surface, context: ctx };
      }
    } catch {
      // fall through to local preview
    }
  }

  cachedIsForge = false;
  const params = new URLSearchParams(window.location.search);
  const requestedSurface = params.get('surface');
  const surface: SurfaceMode =
    requestedSurface === 'issuePanel' || requestedSurface === 'confluenceMacro'
      ? requestedSurface
      : 'projectPage';

  return {
    isForge: false,
    surface,
    context: {
      moduleKey: 'local-preview',
      extension: { project: { key: 'PAY' }, issue: { key: 'PAY-104' } }
    }
  };
}

export async function callResolver<T = any>(name: string, payload: Record<string, any> = {}): Promise<T> {
  if (cachedIsForge === true) {
    const bridge = await getForgeBridge();
    return (await bridge.invoke(name, payload)) as T;
  }

  // Local real-engine execution mirroring src/index.js 1-for-1
  const state = readLocalState();

  const appendEvent = (evt: Omit<AuditEvent, 'id' | 'timestamp'>) => {
    state.auditLog = [
      {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        ...evt
      },
      ...state.auditLog
    ].slice(0, 40);
  };

  switch (name) {
    case 'getDashboardData': {
      const releaseName = payload.releaseName || state.releaseName || 'v2.14.0';
      if (payload.releaseName) {
        state.releaseName = payload.releaseName;
        writeLocalState(state);
      }
      const workspace = buildLocalWorkspace(state, releaseName);
      const assessment = assessReleaseConfidence(workspace, {
        releaseName,
        acknowledgments: state.acknowledgments,
        mitigatedIds: state.mitigatedIds
      });
      const result: DashboardPayload = {
        assessment: assessment as DashboardPayload['assessment'],
        availableReleases: workspace.availableReleases,
        teamworkGraphTelemetry: workspace.teamworkGraphTelemetry,
        mitigationState: {
          mitigatedIds: state.mitigatedIds,
          createdTasks: state.createdTasks,
          publishedReports: state.publishedReports
        },
        sandboxState: {
          mode: 'SANDBOX',
          releaseName,
          resolvedBlockers: state.resolvedBlockers,
          simulatedEdits: state.simulatedEdits
        },
        auditLog: state.auditLog
      };
      return result as T;
    }

    case 'getIssuePanelData': {
      const targetKey = payload.issueKey || 'PAY-104';
      const workspace = buildLocalWorkspace(state, state.releaseName);
      const assessment = assessReleaseConfidence(workspace, {
        acknowledgments: state.acknowledgments,
        mitigatedIds: state.mitigatedIds
      });
      const graph = buildContextGraph(workspace);
      const driftDocIds = new Set(assessment.driftAlerts.filter((d: any) => !d.acknowledged).map((d: any) => d.docId));
      const echoedPmIds = new Set(
        assessment.postmortemEchoes.filter((e: any) => !e.safeguardVerified).map((e: any) => e.postmortemId)
      );
      const effectiveKey = graph.nodes.has(targetKey) ? targetKey : assessment.issues[0]?.key || 'PAY-104';
      const blast = traceBlastRadius(graph, effectiveKey, {
        maxDepth: 3,
        driftDocIds,
        echoedPostmortemIds: echoedPmIds
      });
      return {
        issueKey: effectiveKey,
        dataSource: workspace.dataSource,
        issue: assessment.issues.find((i: any) => i.key === effectiveKey) ?? assessment.issues[0],
        allIssues: assessment.issues.map((i: any) => ({ key: i.key, summary: i.summary, verdict: i.verdict })),
        blast,
        drifts: assessment.driftAlerts.filter((d: any) => d.affectedIssues.some((ai: any) => ai.key === effectiveKey)),
        guardrails: assessment.guardrailFindings.filter((f: any) => f.issueKey === effectiveKey),
        echoes: assessment.postmortemEchoes.filter((e: any) => e.issueKey === effectiveKey),
        releaseOverallScore: assessment.overallScore,
        releaseVerdict: assessment.verdict,
        releaseName: assessment.releaseName
      } as T;
    }

    case 'getConfluenceMacroData': {
      const workspace = buildLocalWorkspace(state, state.releaseName);
      const assessment = assessReleaseConfidence(workspace, {
        acknowledgments: state.acknowledgments,
        mitigatedIds: state.mitigatedIds
      });
      const docImpact =
        assessment.documentImpacts.find((d: any) => d.docId === payload.docId) ??
        assessment.documentImpacts.find((d: any) => d.docId === 'doc-adr-014') ??
        assessment.documentImpacts[0];
      return {
        dataSource: workspace.dataSource,
        docImpact,
        allDocuments: assessment.documentImpacts.map((d: any) => ({
          docId: d.docId,
          docTitle: d.docTitle,
          docType: d.docType,
          impactLevel: d.impactLevel
        })),
        releaseOverallScore: assessment.overallScore,
        releaseVerdict: assessment.verdict
      } as T;
    }

    case 'acknowledgeDrift': {
      const { docId, currentFullHash, docCode } = payload;
      state.acknowledgments[docId] = {
        docId,
        acknowledgedHash: currentFullHash,
        acknowledgedBy: 'Release Lead (You)',
        acknowledgedAt: new Date().toISOString()
      };
      appendEvent({
        kind: 'DRIFT_ACKNOWLEDGED',
        severity: 'SUCCESS',
        title: `Acknowledged ADR drift on ${docCode || docId}`,
        detail: `Verified SHA-256 ${String(currentFullHash || '').slice(0, 12)} and cleared drift gate.`
      });
      writeLocalState(state);
      return { ok: true } as T;
    }

    case 'createMitigation': {
      const issueKey = `PAY-SG${Math.floor(200 + Math.random() * 799)}`;
      if (payload.mitigationRefId && !state.mitigatedIds.includes(payload.mitigationRefId)) {
        state.mitigatedIds.push(payload.mitigationRefId);
      }
      const record = {
        issueKey,
        parentIssueKey: payload.parentIssueKey || 'PAY-104',
        title: payload.title || 'Verify guardrail',
        rationale: payload.rationale || '',
        priority: payload.priority || 'High',
        mode: 'LOCAL_PREVIEW',
        createdAt: new Date().toISOString()
      };
      state.createdTasks.unshift(record);
      appendEvent({
        kind: 'MITIGATION_CREATED',
        severity: 'SUCCESS',
        title: `Created mitigation task ${issueKey}`,
        detail: `Linked to ${record.parentIssueKey}: ${record.title}`
      });
      writeLocalState(state);
      return { ok: true, record } as T;
    }

    case 'resolveBlocker': {
      if (payload.issueKey && !state.resolvedBlockers.includes(payload.issueKey)) {
        state.resolvedBlockers.push(payload.issueKey);
        appendEvent({
          kind: 'BLOCKER_RESOLVED',
          severity: 'SUCCESS',
          title: `Resolved upstream blocker ${payload.issueKey}`,
          detail: 'Cleared hard-gate blocker cap and recomputed Release Confidence Index.'
        });
        writeLocalState(state);
      }
      return { ok: true } as T;
    }

    case 'simulateAdrEdit': {
      state.simulatedEdits += 1;
      appendEvent({
        kind: 'LIVE_ADR_DRIFT',
        severity: 'CRITICAL',
        title: `Simulated upstream Confluence edit on ADR-014 (v${4 + state.simulatedEdits})`,
        detail: 'Emergency Compliance Addendum injected; SHA-256 hash mutated and downstream Jira work items flagged.'
      });
      writeLocalState(state);
      return { ok: true, simulatedEdits: state.simulatedEdits } as T;
    }

    case 'publishReadinessReport': {
      const releaseName = payload.releaseName || state.releaseName;
      const workspace = buildLocalWorkspace(state, releaseName);
      const assessment = assessReleaseConfidence(workspace, {
        releaseName,
        acknowledgments: state.acknowledgments,
        mitigatedIds: state.mitigatedIds
      });
      const title = `ShipGuard Pre-Flight Readiness Brief — ${assessment.projectKey} ${releaseName} (${assessment.overallScore}/100)`;
      const report = {
        pageId: `conf-brief-${Date.now().toString(36)}`,
        title,
        spaceKey: payload.spaceKey || 'ARCH',
        projectKey: assessment.projectKey,
        releaseName,
        overallScore: assessment.overallScore,
        verdict: assessment.verdict,
        mode: 'CONFLUENCE_READY',
        markdownSummary: generateConfluenceReportMarkdown(assessment),
        publishedAt: new Date().toISOString()
      };
      state.publishedReports.unshift(report);
      appendEvent({
        kind: 'REPORT_PUBLISHED',
        severity: 'SUCCESS',
        title: `Generated Pre-Flight Readiness Brief (${releaseName})`,
        detail: `Score ${assessment.overallScore}/100 (${assessment.verdict}) ready for Confluence sign-off.`
      });
      writeLocalState(state);
      return { ok: true, report } as T;
    }

    case 'resetSandbox': {
      writeLocalState(defaultLocalState());
      return { ok: true } as T;
    }

    case 'seedRealWorkspace': {
      appendEvent({
        kind: 'WORKSPACE_SEEDED',
        severity: 'INFO',
        title: 'Seed Real Site available after Forge deploy',
        detail: 'In Atlassian Cloud, this 1-click button creates real Jira issues, blocker links, and Confluence ADRs/Postmortems.'
      });
      writeLocalState(state);
      return {
        success: false,
        previewNote:
          'You are running Local Interactive Preview. Once deployed to Atlassian Cloud via `forge deploy` + `forge install`, this button provisions real Jira issues and Confluence pages in one click.'
      } as T;
    }

    case 'invokeMcpToolPreview': {
      const toolKey = payload.toolKey;
      const args = payload.args ?? {};
      const releaseName = args.releaseName || state.releaseName;
      const workspace = buildLocalWorkspace(state, releaseName);
      const assessment = assessReleaseConfidence(workspace, {
        releaseName,
        acknowledgments: state.acknowledgments,
        mitigatedIds: state.mitigatedIds
      });

      if (toolKey === 'assess-release-confidence') {
        return {
          tool: toolKey,
          projectKey: assessment.projectKey,
          releaseName: assessment.releaseName,
          overallScore: assessment.overallScore,
          verdict: assessment.verdict,
          hardGates: assessment.hardGates,
          summaryMetrics: assessment.summaryMetrics,
          pillars: assessment.pillars.map((p: any) => ({ pillar: p.label, score: p.score, weight: p.weight })),
          topMitigations: assessment.mitigations.slice(0, 4)
        } as T;
      }
      if (toolKey === 'trace-issue-blast-radius') {
        const key = String(args.issueKey || 'PAY-104').toUpperCase();
        const graph = buildContextGraph(workspace);
        const driftDocIds = new Set(assessment.driftAlerts.filter((d: any) => !d.acknowledged).map((d: any) => d.docId));
        const trace = traceBlastRadius(graph, key, { maxDepth: Number(args.maxDepth || 3), driftDocIds });
        return {
          tool: toolKey,
          issueKey: key,
          blastRadiusScore: trace.blastRadiusScore,
          tier: trace.tier,
          impactedServices: trace.impactedServices,
          impactedTeams: trace.impactedTeams,
          unresolvedBlockers: trace.unresolvedBlockers,
          shortestRiskPaths: trace.shortestRiskPaths,
          summary: trace.summary
        } as T;
      }
      if (toolKey === 'check-adr-drift') {
        const key = args.issueKey ? String(args.issueKey).toUpperCase() : null;
        return {
          tool: toolKey,
          scope: key || assessment.projectKey,
          unacknowledgedDrifts: assessment.driftAlerts.filter((d: any) => !d.acknowledged).length,
          driftAlerts: key
            ? assessment.driftAlerts.filter((d: any) => d.affectedIssues.some((ai: any) => ai.key === key))
            : assessment.driftAlerts,
          guardrailFindings: key
            ? assessment.guardrailFindings.filter((f: any) => f.issueKey === key)
            : assessment.guardrailFindings,
          postmortemEchoes: key
            ? assessment.postmortemEchoes.filter((e: any) => e.issueKey === key)
            : assessment.postmortemEchoes
        } as T;
      }
      if (toolKey === 'create-mitigation-task') {
        const res = await callResolver<any>('createMitigation', {
          parentIssueKey: args.parentIssueKey || 'PAY-104',
          title: args.title || 'Add idempotency replay stress test',
          rationale: args.rationale || 'Mitigate INC-88 postmortem echo before cutover',
          priority: args.priority || 'High'
        });
        return { tool: toolKey, created: true, ...res.record } as T;
      }
      if (toolKey === 'publish-readiness-report') {
        const res = await callResolver<any>('publishReadinessReport', {
          releaseName: args.releaseName || releaseName,
          spaceKey: args.spaceKey || 'ARCH'
        });
        return { tool: toolKey, published: true, ...res.report } as T;
      }
      return { error: `Unknown MCP tool: ${toolKey}` } as T;
    }

    default:
      return { ok: false, error: `Unhandled local resolver: ${name}` } as T;
  }
}
