import React from 'react';
import type { ReleaseAssessment } from '../types';

interface DriftRadarViewProps {
  assessment: ReleaseAssessment;
  onAcknowledgeDrift: (docId: string, hash: string, code: string) => void;
  onCreateMitigation: (args: {
    parentIssueKey: string;
    title: string;
    rationale: string;
    mitigationRefId?: string;
  }) => void;
  busyAction: string | null;
}

export const DriftRadarView: React.FC<DriftRadarViewProps> = ({
  assessment,
  onAcknowledgeDrift,
  onCreateMitigation,
  busyAction
}) => {
  return (
    <div>
      {/* 1. Git-style Confluence ADR Diff Table */}
      <div className="section-frame">
        <div className="section-head">
          <h3 className="section-title">Confluence ADR & specification drift</h3>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {assessment.summaryMetrics.unacknowledgedDrifts} unacknowledged
          </span>
        </div>

        {assessment.driftAlerts.length === 0 ? (
          <div style={{ padding: 18, fontSize: 13, color: 'var(--ink-secondary)' }}>
            No upstream Confluence changes detected since baseline for {assessment.releaseName}.
          </div>
        ) : (
          assessment.driftAlerts.map((drift) => (
            <div key={drift.id} className="diff-block">
              <div className="diff-file-bar">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="key-chip">{drift.docCode}</span>
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{drift.docTitle}</span>
                    <span className={`status-inline ${drift.acknowledged ? 'green' : 'red'}`}>
                      <span className={`dot ${drift.acknowledged ? 'dot-green' : 'dot-red'}`} />
                      {drift.acknowledged ? `Signed off by ${drift.acknowledgedBy}` : 'Unacknowledged drift'}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                    v{drift.previousVersion} ({drift.previousHash}) → v{drift.currentVersion} ({drift.currentHash}) ·{' '}
                    {drift.updatedBy} · Impacts {drift.affectedIssues.map((i) => i.key).join(', ')}
                  </div>
                </div>

                {!drift.acknowledged && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyAction !== null}
                    onClick={() => onAcknowledgeDrift(drift.docId, drift.currentFullHash, drift.docCode)}
                  >
                    Acknowledge v{drift.currentVersion}
                  </button>
                )}
              </div>

              {drift.changedSections.map((sec, idx) => (
                <div key={idx} className="diff-hunk">
                  <div className="diff-hunk-header">
                    <span>@@ {sec.heading} @@</span>
                    <span>{sec.changeType}</span>
                  </div>
                  <div className="diff-columns">
                    <div className="diff-col del">
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--status-red)', marginBottom: 4 }}>
                        - baseline v{drift.previousVersion}
                      </div>
                      {sec.previousExcerpt || <span style={{ color: 'var(--ink-muted)' }}>(not present)</span>}
                    </div>
                    <div className="diff-col add">
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--status-green)', marginBottom: 4 }}>
                        + current v{drift.currentVersion}
                      </div>
                      {sec.currentExcerpt || <span style={{ color: 'var(--ink-muted)' }}>(removed)</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      {/* 2. Postmortem Echoes Table */}
      <div className="section-frame">
        <div className="section-head">
          <h3 className="section-title">Historical postmortem echoes</h3>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            Matched via TF-IDF similarity and shared service boundaries
          </span>
        </div>

        {assessment.postmortemEchoes.length === 0 ? (
          <div style={{ padding: 18, fontSize: 13, color: 'var(--ink-secondary)' }}>
            No unverified historical postmortem matches for this release.
          </div>
        ) : (
          <table className="flat-table">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Historical outage</th>
                <th>Match</th>
                <th>Unverified safeguard</th>
                <th style={{ width: 140 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {assessment.postmortemEchoes.map((echo) => (
                <tr key={echo.id}>
                  <td>
                    <span className="key-chip">{echo.issueKey}</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      <span className="mono" style={{ color: 'var(--status-red)', marginRight: 6 }}>
                        {echo.postmortemCode}
                      </span>
                      {echo.postmortemTitle}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                      {[...echo.sharedServices, ...echo.sharedTerms.slice(0, 3)].join(', ')}
                    </div>
                  </td>
                  <td className="mono tnum" style={{ fontWeight: 600 }}>
                    {echo.similarityPercent}%
                  </td>
                  <td style={{ color: 'var(--ink-secondary)' }}>
                    {echo.missingSafeguards.length > 0 ? (
                      echo.missingSafeguards[0]
                    ) : (
                      <span style={{ color: 'var(--status-green)', fontWeight: 500 }}>Verified in criteria</span>
                    )}
                  </td>
                  <td>
                    {echo.missingSafeguards.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyAction !== null}
                        onClick={() =>
                          onCreateMitigation({
                            parentIssueKey: echo.issueKey,
                            title: `Verify ${echo.postmortemCode} safeguard: ${echo.missingSafeguards[0].slice(0, 58)}`,
                            rationale: echo.summary,
                            mitigationRefId: echo.id
                          })
                        }
                      >
                        Create task
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* 3. Deterministic ADR Guardrails Table */}
      <div className="section-frame">
        <div className="section-head">
          <h3 className="section-title">Unverified ADR guardrails</h3>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {assessment.guardrailFindings.length} open
          </span>
        </div>

        {assessment.guardrailFindings.length === 0 ? (
          <div style={{ padding: 18, fontSize: 13, color: 'var(--ink-secondary)' }}>
            All extracted MUST / MUST NOT / INVARIANT constraints are satisfied.
          </div>
        ) : (
          <table className="flat-table">
            <thead>
              <tr>
                <th>Issue</th>
                <th>Rule</th>
                <th>Directive from ADR</th>
                <th style={{ width: 140 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {assessment.guardrailFindings.map((finding) => (
                <tr key={finding.id}>
                  <td>
                    <span className="key-chip">{finding.issueKey}</span>
                  </td>
                  <td>
                    <span className={`tag-muted ${finding.severity === 'CRITICAL' ? 'tag-red' : 'tag-amber'}`}>
                      {finding.docCode} · {finding.directive}
                    </span>
                  </td>
                  <td>
                    <div style={{ color: 'var(--ink-primary)' }}>{finding.ruleText}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>{finding.reason}</div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busyAction !== null}
                      onClick={() =>
                        onCreateMitigation({
                          parentIssueKey: finding.issueKey,
                          title: `Verify ${finding.docCode} ${finding.directive} guardrail on ${finding.issueKey}`,
                          rationale: finding.reason,
                          mitigationRefId: finding.id
                        })
                      }
                    >
                      Verify task
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
