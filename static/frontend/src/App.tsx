import React, { useCallback, useEffect, useState } from 'react';
import { callResolver, detectHostEnvironment } from './api/bridge';
import { BlastRadiusGraph } from './components/BlastRadiusGraph';
import { ConfidenceGauge } from './components/ConfidenceGauge';
import { ConfluenceMacroView } from './components/ConfluenceMacroView';
import { DriftRadarView } from './components/DriftRadarView';
import { IssuePanelView } from './components/IssuePanelView';
import { McpRovoView } from './components/McpRovoView';
import { MitigationsView } from './components/MitigationsView';
import { ReportModal } from './components/ReportModal';
import type { DashboardPayload, MitigationItem, SurfaceMode } from './types';

type HubTab = 'graph' | 'drift' | 'mitigations' | 'mcp';

/** Minimal custom geometric ShipGuard mark (monochrome ink, no gradient box) */
const ShipGuardMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <rect x="1.5" y="1.5" width="15" height="15" rx="3" stroke="currentColor" strokeWidth="1.6" />
    <path d="M5.5 11.5L9 5.5L12.5 11.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="9" cy="12" r="1.2" fill="#0C66E4" />
  </svg>
);

export const App: React.FC = () => {
  const [isForge, setIsForge] = useState<boolean>(false);
  const [surface, setSurface] = useState<SurfaceMode>('projectPage');
  const [envReady, setEnvReady] = useState<boolean>(false);

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [selectedRelease, setSelectedRelease] = useState<string>('v2.14.0');
  const [activeTab, setActiveTab] = useState<HubTab>('graph');
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [publishedReport, setPublishedReport] = useState<any | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3800);
  }, []);

  const loadDashboard = useCallback(async (releaseOverride?: string) => {
    setLoading(true);
    try {
      const payload = await callResolver<DashboardPayload>('getDashboardData', {
        releaseName: releaseOverride
      });
      setDashboard(payload);
      if (payload?.assessment?.releaseName) {
        setSelectedRelease(payload.assessment.releaseName);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    detectHostEnvironment().then((env) => {
      setIsForge(env.isForge);
      setSurface(env.surface);
      setEnvReady(true);
    });
  }, []);

  useEffect(() => {
    if (envReady && surface === 'projectPage') {
      loadDashboard(selectedRelease);
    }
  }, [envReady, surface]);

  const handleReleaseChange = async (nextRelease: string) => {
    setSelectedRelease(nextRelease);
    await loadDashboard(nextRelease);
  };

  const handleAcknowledgeDrift = async (docId: string, currentFullHash: string, docCode: string) => {
    setBusyAction('ack');
    try {
      await callResolver('acknowledgeDrift', { docId, currentFullHash, docCode });
      notify(`Acknowledged ${docCode} drift.`);
      await loadDashboard(selectedRelease);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveBlocker = async (issueKey: string) => {
    setBusyAction('blocker');
    try {
      await callResolver('resolveBlocker', { issueKey });
      notify(`Marked blocker ${issueKey} resolved.`);
      await loadDashboard(selectedRelease);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateMitigation = async (args: {
    parentIssueKey: string;
    title: string;
    rationale: string;
    mitigationRefId?: string;
  }) => {
    setBusyAction('mitigation');
    try {
      const res = await callResolver('createMitigation', args);
      notify(`Created ${res.record?.issueKey} linked to ${args.parentIssueKey}.`);
      await loadDashboard(selectedRelease);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteMitigation = async (item: MitigationItem) => {
    if (item.actionType === 'ACKNOWLEDGE_DRIFT' && item.targetDocId && item.targetHash) {
      await handleAcknowledgeDrift(item.targetDocId, item.targetHash, item.title);
      return;
    }
    if (item.actionType === 'RESOLVE_BLOCKER' && item.targetIssueKey) {
      await handleResolveBlocker(item.targetIssueKey);
      return;
    }
    await handleCreateMitigation({
      parentIssueKey: item.targetIssueKey || 'PAY-104',
      title: item.title,
      rationale: item.rationale || item.description,
      mitigationRefId: item.mitigationRefId
    });
  };

  const handleSimulateAdrEdit = async () => {
    setBusyAction('sim');
    try {
      const res = await callResolver('simulateAdrEdit', {});
      notify(`Simulated ADR-014 edit (v${4 + (res?.simulatedEdits ?? 1)}). Drift detected.`);
      await loadDashboard('v2.14.0');
      setActiveTab('drift');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishReport = async () => {
    setBusyAction('report');
    try {
      const res = await callResolver('publishReadinessReport', { releaseName: selectedRelease });
      setPublishedReport(res.report);
      notify(`Generated readiness brief for ${selectedRelease}.`);
      await loadDashboard(selectedRelease);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeedRealSite = async () => {
    setBusyAction('seed');
    try {
      const res = await callResolver('seedRealWorkspace', {});
      if (res?.success) {
        notify(`Seeded ${res.createdIssues?.length ?? 0} Jira issues and ${res.createdPages?.length ?? 0} Confluence pages.`);
        await loadDashboard();
      } else {
        notify(res?.previewNote || 'Live seeding runs once deployed to Atlassian Cloud.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetDemo = async () => {
    setBusyAction('reset');
    try {
      await callResolver('resetSandbox', {});
      setSelectedRelease('v2.14.0');
      notify('Reset workspace state to baseline.');
      await loadDashboard('v2.14.0');
    } finally {
      setBusyAction(null);
    }
  };

  if (!envReady) {
    return <div className="workspace-shell" style={{ paddingTop: 24 }}>Loading ShipGuard…</div>;
  }

  return (
    <div>
      {/* Quiet developer surface switcher (hidden inside Atlassian Forge iframe) */}
      {!isForge && (
        <div className="preview-bar">
          <div className="preview-bar-left">
            <span className="preview-env-dot" />
            <span>Local preview · ShipGuard engine</span>
          </div>

          <div className="surface-nav" role="tablist" aria-label="Atlassian surfaces">
            <button
              type="button"
              className={`surface-tab ${surface === 'projectPage' ? 'active' : ''}`}
              onClick={() => setSurface('projectPage')}
            >
              Jira Project Page
            </button>
            <button
              type="button"
              className={`surface-tab ${surface === 'issuePanel' ? 'active' : ''}`}
              onClick={() => setSurface('issuePanel')}
            >
              Jira Issue Panel
            </button>
            <button
              type="button"
              className={`surface-tab ${surface === 'confluenceMacro' ? 'active' : ''}`}
              onClick={() => setSurface('confluenceMacro')}
            >
              Confluence ADR Macro
            </button>
          </div>
        </div>
      )}

      {surface === 'issuePanel' && <IssuePanelView isForge={isForge} onNotify={notify} />}

      {surface === 'confluenceMacro' && <ConfluenceMacroView isForge={isForge} onNotify={notify} />}

      {surface === 'projectPage' && (
        <div className="workspace-shell">
          {/* Clean Workspace Breadcrumb Header */}
          <header className="workspace-header">
            <div className="breadcrumb-row">
              <span className="brand-mark">
                <ShipGuardMark />
              </span>
              <span className="crumb-text">ShipGuard</span>
              <span className="crumb-sep">/</span>
              <span className="crumb-muted">{dashboard?.assessment?.projectKey ?? 'PAY'}</span>
              <span className="crumb-sep">/</span>
              <select
                className="release-select"
                value={selectedRelease}
                onChange={(e) => handleReleaseChange(e.target.value)}
                aria-label="Select release version"
              >
                {(dashboard?.availableReleases ?? ['v2.14.0', 'v2.13.2']).map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>

            <div className="header-tools">
              <button
                type="button"
                className="btn"
                disabled={busyAction !== null}
                onClick={handleSimulateAdrEdit}
              >
                Simulate ADR edit
              </button>

              {isForge && (
                <button
                  type="button"
                  className="btn"
                  disabled={busyAction !== null}
                  onClick={handleSeedRealSite}
                >
                  Seed site data
                </button>
              )}

              <button
                type="button"
                className="btn"
                disabled={busyAction !== null}
                onClick={handleResetDemo}
              >
                Reset
              </button>

              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction !== null || !dashboard}
                onClick={handlePublishReport}
              >
                Publish brief
              </button>
            </div>
          </header>

          {loading || !dashboard ? (
            <div style={{ padding: '24px 0', color: 'var(--ink-muted)' }}>
              Evaluating release context graph…
            </div>
          ) : (
            <>
              {/* Compact Executive Readiness Ledger + 5-Pillar Strip */}
              <ConfidenceGauge assessment={dashboard.assessment} />

              {/* Flat Underline Navigation Bar */}
              <nav className="nav-bar" aria-label="Release hub views">
                <div className="nav-tabs" role="tablist">
                  <button
                    type="button"
                    className={`nav-tab ${activeTab === 'graph' ? 'active' : ''}`}
                    onClick={() => setActiveTab('graph')}
                  >
                    Blast-Radius Graph
                    <span className="nav-count">{dashboard.assessment.graph.nodes.length}</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-tab ${activeTab === 'drift' ? 'active' : ''}`}
                    onClick={() => setActiveTab('drift')}
                  >
                    ADR Drift &amp; Echoes
                    <span className="nav-count">
                      {dashboard.assessment.summaryMetrics.unacknowledgedDrifts +
                        dashboard.assessment.summaryMetrics.guardrailFindings +
                        dashboard.assessment.summaryMetrics.postmortemEchoes}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`nav-tab ${activeTab === 'mitigations' ? 'active' : ''}`}
                    onClick={() => setActiveTab('mitigations')}
                  >
                    Release Gate &amp; Audit
                    <span className="nav-count">{dashboard.assessment.mitigations.length}</span>
                  </button>
                  <button
                    type="button"
                    className={`nav-tab ${activeTab === 'mcp' ? 'active' : ''}`}
                    onClick={() => setActiveTab('mcp')}
                  >
                    Rovo &amp; MCP Console
                    <span className="nav-count">5</span>
                  </button>
                </div>

                <div className="graph-meta-note">
                  Teamwork Graph · {dashboard.teamworkGraphTelemetry?.nodesDiscovered ?? 0} nodes ·{' '}
                  {dashboard.assessment.graph.edges.length} edges
                </div>
              </nav>

              {activeTab === 'graph' && (
                <BlastRadiusGraph
                  assessment={dashboard.assessment}
                  onAcknowledgeDrift={handleAcknowledgeDrift}
                  onResolveBlocker={handleResolveBlocker}
                  onCreateMitigation={handleCreateMitigation}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'drift' && (
                <DriftRadarView
                  assessment={dashboard.assessment}
                  onAcknowledgeDrift={handleAcknowledgeDrift}
                  onCreateMitigation={handleCreateMitigation}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'mitigations' && (
                <MitigationsView
                  assessment={dashboard.assessment}
                  auditLog={dashboard.auditLog}
                  createdTasks={dashboard.mitigationState?.createdTasks ?? []}
                  onExecuteMitigation={handleExecuteMitigation}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'mcp' && (
                <McpRovoView
                  projectKey={dashboard.assessment.projectKey}
                  releaseName={dashboard.assessment.releaseName}
                  onActionSideEffect={() => loadDashboard(selectedRelease)}
                />
              )}
            </>
          )}
        </div>
      )}

      <ReportModal report={publishedReport} onClose={() => setPublishedReport(null)} />

      {toast && (
        <div className="toast" role="status">
          <span className="dot dot-green" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
};
