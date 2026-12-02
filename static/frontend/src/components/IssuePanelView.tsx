import React, { useEffect, useState } from 'react';
import { callResolver } from '../api/bridge';

interface IssuePanelViewProps {
  isForge: boolean;
  onNotify: (msg: string) => void;
}

export const IssuePanelView: React.FC<IssuePanelViewProps> = ({ isForge, onNotify }) => {
  const [selectedIssueKey, setSelectedIssueKey] = useState<string>('PAY-104');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const fetchData = async (issueKey: string) => {
    setLoading(true);
    try {
      const res = await callResolver('getIssuePanelData', { issueKey });
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(selectedIssueKey);
  }, [selectedIssueKey]);

  const handleAckDrift = async (docId: string, hash: string, docCode: string) => {
    setBusy(true);
    try {
      await callResolver('acknowledgeDrift', { docId, currentFullHash: hash, docCode });
      onNotify(`Acknowledged ${docCode} drift.`);
      await fetchData(selectedIssueKey);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMitigation = async (title: string, rationale: string, mitigationRefId?: string) => {
    setBusy(true);
    try {
      const res = await callResolver('createMitigation', {
        parentIssueKey: data?.issueKey || selectedIssueKey,
        title,
        rationale,
        mitigationRefId
      });
      onNotify(`Created ${res.record?.issueKey} linked to ${data?.issueKey}.`);
      await fetchData(selectedIssueKey);
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return <div className={isForge ? '' : 'embedded-shell'}>Loading issue context…</div>;
  }

  const issue = data.issue;
  const blast = data.blast;
  const statusCls =
    issue?.verdict === 'SHIP_READY'
      ? 'green'
      : issue?.verdict === 'NEEDS_MITIGATION'
        ? 'amber'
        : 'red';
  const dotCls =
    issue?.verdict === 'SHIP_READY'
      ? 'dot-green'
      : issue?.verdict === 'NEEDS_MITIGATION'
        ? 'dot-amber'
        : 'dot-red';

  return (
    <div className={isForge ? '' : 'embedded-shell'}>
      <div className="section-frame" style={{ marginTop: 0 }}>
        <div className="section-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="key-chip">{data.issueKey}</span>
            <h3 className="section-title">ShipGuard issue context</h3>
            <span className={`status-inline ${statusCls}`}>
              <span className={`dot ${dotCls}`} />
              {issue?.confidenceScore}/100 · {issue?.verdict?.replace(/_/g, ' ').toLowerCase()}
            </span>
          </div>

          {!isForge && Array.isArray(data.allIssues) && (
            <select
              className="release-select"
              style={{ fontSize: 12 }}
              value={selectedIssueKey}
              onChange={(e) => setSelectedIssueKey(e.target.value)}
              aria-label="Inspect Jira issue"
            >
              {data.allIssues.map((i: any) => (
                <option key={i.key} value={i.key}>
                  {i.key} — {i.summary.slice(0, 40)}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Metrics Ledger Row */}
        <div className="ledger-top" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="ledger-stat-cell">
            <span className="stat-label">Issue confidence</span>
            <span className="stat-value tnum">{issue?.confidenceScore} / 100</span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">Blast radius</span>
            <span className="stat-value tnum">
              {blast?.blastRadiusScore}{' '}
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-muted)' }}>
                ({blast?.tier?.toLowerCase()})
              </span>
            </span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">Services touched</span>
            <span className="stat-value tnum">{blast?.impactedServices?.length ?? 0}</span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">Teams affected</span>
            <span className="stat-value tnum">{blast?.impactedTeams?.length ?? 0}</span>
          </div>
        </div>

        {/* Summary & Metadata */}
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-subtle)', fontSize: 12.5 }}>
          <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{issue?.summary}</div>
          <div style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
            Services: <span className="mono">{(blast?.impactedServices ?? []).join(', ') || '—'}</span> · Teams:{' '}
            {(blast?.impactedTeams ?? []).join(', ')} · Rollback runbook:{' '}
            <strong style={{ color: issue?.hasRunbook ? 'var(--status-green)' : 'var(--status-red)' }}>
              {issue?.hasRunbook ? 'linked' : 'missing'}
            </strong>
          </div>
        </div>

        {/* Risk Paths */}
        {blast?.shortestRiskPaths?.length > 0 && (
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
            <h4 className="block-heading">Shortest production risk paths</h4>
            {blast.shortestRiskPaths.map((rp: any, idx: number) => (
              <div key={idx} className="path-row" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="mono" style={{ color: 'var(--ink-primary)' }}>
                  {rp.pathText}
                </span>
                <span className="tag-muted">{rp.riskKind.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        )}

        {/* Drift Alerts */}
        {data.drifts?.length > 0 && (
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
            <h4 className="block-heading">Governing ADR drift</h4>
            {data.drifts.map((drift: any) => (
              <div
                key={drift.id}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
              >
                <div style={{ fontSize: 12.5 }}>
                  <span className="key-chip" style={{ marginRight: 8 }}>
                    {drift.docCode}
                  </span>
                  v{drift.previousVersion} → v{drift.currentVersion}{' '}
                  <span className="mono" style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                    ({drift.currentHash})
                  </span>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                    Changed: {drift.changedSections.map((s: any) => s.heading).join(', ')}
                  </div>
                </div>
                {drift.acknowledged ? (
                  <span className="status-inline green">
                    <span className="dot dot-green" /> Acknowledged
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => handleAckDrift(drift.docId, drift.currentFullHash, drift.docCode)}
                  >
                    Acknowledge
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Echoes & Guardrails */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          <div style={{ padding: '12px 16px', borderRight: '1px solid var(--border-subtle)' }}>
            <h4 className="block-heading">Postmortem echoes ({data.echoes?.length ?? 0})</h4>
            {data.echoes?.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>None detected.</div>
            ) : (
              data.echoes.map((echo: any) => (
                <div key={echo.id} style={{ marginBottom: 10, fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>
                    <span className="mono" style={{ color: 'var(--status-red)', marginRight: 6 }}>
                      {echo.postmortemCode}
                    </span>
                    {echo.similarityPercent}% match
                  </div>
                  <div style={{ color: 'var(--ink-secondary)', margin: '3px 0 6px' }}>
                    {echo.missingSafeguards[0] || echo.postmortemTitle}
                  </div>
                  {echo.missingSafeguards.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() =>
                        handleCreateMitigation(
                          `Verify ${echo.postmortemCode} safeguard on ${data.issueKey}`,
                          echo.summary,
                          echo.id
                        )
                      }
                    >
                      Create safeguard task
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div style={{ padding: '12px 16px' }}>
            <h4 className="block-heading">Unverified guardrails ({data.guardrails?.length ?? 0})</h4>
            {data.guardrails?.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>All guardrails verified.</div>
            ) : (
              data.guardrails.map((gr: any) => (
                <div key={gr.id} style={{ marginBottom: 10, fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>
                    {gr.docCode} · {gr.directive}
                  </div>
                  <div style={{ color: 'var(--ink-secondary)', margin: '3px 0 6px' }}>{gr.ruleText}</div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() =>
                      handleCreateMitigation(
                        `Verify ${gr.docCode} ${gr.directive} guardrail`,
                        gr.reason,
                        gr.id
                      )
                    }
                  >
                    Create task
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
