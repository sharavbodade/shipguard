import React, { useEffect, useState } from 'react';
import { callResolver } from '../api/bridge';

interface ConfluenceMacroViewProps {
  isForge: boolean;
  onNotify: (msg: string) => void;
}

export const ConfluenceMacroView: React.FC<ConfluenceMacroViewProps> = ({ isForge, onNotify }) => {
  const [selectedDocId, setSelectedDocId] = useState<string>('doc-adr-014');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadMacro = async (docId: string) => {
    setLoading(true);
    try {
      const res = await callResolver('getConfluenceMacroData', { docId });
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMacro(selectedDocId);
  }, [selectedDocId]);

  const handleSimulateEdit = async () => {
    setBusy(true);
    try {
      await callResolver('simulateAdrEdit', {});
      onNotify('Simulated ADR edit: SHA-256 digest mutated and dependent releases flagged.');
      await loadMacro(selectedDocId);
    } finally {
      setBusy(false);
    }
  };

  const handleAcknowledge = async () => {
    const drift = data?.docImpact?.drift;
    if (!drift) return;
    setBusy(true);
    try {
      await callResolver('acknowledgeDrift', {
        docId: drift.docId,
        currentFullHash: drift.currentFullHash,
        docCode: drift.docCode
      });
      onNotify(`Signed off drift for ${drift.docCode} v${drift.currentVersion}.`);
      await loadMacro(selectedDocId);
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data?.docImpact) {
    return <div className={isForge ? '' : 'embedded-shell'}>Loading document impact…</div>;
  }

  const impact = data.docImpact;
  const impactDot =
    impact.impactLevel === 'CRITICAL'
      ? 'dot-red'
      : impact.impactLevel === 'ELEVATED'
        ? 'dot-amber'
        : 'dot-green';
  const impactCls =
    impact.impactLevel === 'CRITICAL'
      ? 'red'
      : impact.impactLevel === 'ELEVATED'
        ? 'amber'
        : 'green';

  return (
    <div className={isForge ? '' : 'embedded-shell'}>
      <div className="section-frame" style={{ marginTop: 0 }}>
        <div className="section-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3 className="section-title">Downstream Jira impact</h3>
            <span className={`status-inline ${impactCls}`}>
              <span className={`dot ${impactDot}`} />
              {impact.impactLevel.toLowerCase()} impact
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!isForge && Array.isArray(data.allDocuments) && (
              <select
                className="release-select"
                style={{ fontSize: 12 }}
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                aria-label="Inspect Confluence document"
              >
                {data.allDocuments.map((d: any) => (
                  <option key={d.docId} value={d.docId}>
                    {d.docTitle.slice(0, 48)}
                  </option>
                ))}
              </select>
            )}
            {selectedDocId === 'doc-adr-014' && (
              <button type="button" className="btn btn-sm" disabled={busy} onClick={handleSimulateEdit}>
                Simulate edit
              </button>
            )}
            {impact.drift && !impact.drift.acknowledged && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={handleAcknowledge}>
                Acknowledge drift
              </button>
            )}
          </div>
        </div>

        {/* Document Summary Row */}
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: impact.drift && !impact.drift.acknowledged ? 'var(--status-red-bg)' : 'var(--bg-page)',
            fontSize: 12.5
          }}
        >
          <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{impact.docTitle}</div>
          <div style={{ color: 'var(--ink-secondary)', marginTop: 3 }}>
            Editing this {impact.docType === 'ADR' ? 'ADR' : impact.docType.toLowerCase()} affects{' '}
            <strong>{impact.activeIssueCount} active Jira issue(s)</strong> across release{' '}
            <strong>{impact.affectedReleases.join(', ') || 'Active Sprint'}</strong> ({impact.affectedTeams.length}{' '}
            teams).
          </div>
        </div>

        {/* Cryptographic Metadata Strip */}
        <div className="ledger-top" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="ledger-stat-cell">
            <span className="stat-label">Page version</span>
            <span className="stat-value mono" style={{ fontSize: 16 }}>
              v{impact.fingerprint?.version ?? 1}
            </span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">SHA-256 digest</span>
            <span className="stat-value mono" style={{ fontSize: 15 }}>
              {impact.fingerprint?.shortHash}
            </span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">Extracted guardrails</span>
            <span className="stat-value tnum" style={{ fontSize: 16 }}>
              {impact.guardrailCount}
            </span>
          </div>
          <div className="ledger-stat-cell">
            <span className="stat-label">Drift gate</span>
            <span
              className="stat-value"
              style={{
                fontSize: 14,
                color:
                  impact.drift && !impact.drift.acknowledged
                    ? 'var(--status-red)'
                    : 'var(--status-green)'
              }}
            >
              {impact.drift ? (impact.drift.acknowledged ? 'Signed off' : 'Drift active') : 'Synced'}
            </span>
          </div>
        </div>

        {/* Dependent Issues Table */}
        <table className="flat-table">
          <thead>
            <tr>
              <th>Key</th>
              <th>Summary</th>
              <th>Team</th>
              <th>Release</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {impact.downstreamIssues.map((di: any) => (
              <tr key={di.key}>
                <td>
                  <span className="key-chip">{di.key}</span>
                </td>
                <td>{di.title}</td>
                <td style={{ color: 'var(--ink-secondary)' }}>{di.team}</td>
                <td className="mono">{(di.fixVersions ?? []).join(', ') || '—'}</td>
                <td>
                  <span className="tag-muted">{di.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Section Hashes Footer */}
        {impact.fingerprint?.sections?.length > 0 && (
          <div
            style={{
              padding: '10px 16px',
              borderTop: '1px solid var(--border-subtle)',
              background: 'var(--bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 11.5,
              color: 'var(--ink-muted)'
            }}
          >
            <span>Monitored sections:</span>
            {impact.fingerprint.sections.map((sec: any, idx: number) => (
              <span key={idx}>
                <strong style={{ color: 'var(--ink-secondary)' }}>{sec.heading}</strong>{' '}
                <span className="mono">#{sec.hash.slice(0, 8)}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
