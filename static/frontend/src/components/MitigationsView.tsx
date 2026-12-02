import React from 'react';
import type { AuditEvent, MitigationItem, ReleaseAssessment } from '../types';

interface MitigationsViewProps {
  assessment: ReleaseAssessment;
  auditLog: AuditEvent[];
  createdTasks: any[];
  onExecuteMitigation: (item: MitigationItem) => void;
  busyAction: string | null;
}

export const MitigationsView: React.FC<MitigationsViewProps> = ({
  assessment,
  auditLog,
  createdTasks,
  onExecuteMitigation,
  busyAction
}) => {
  return (
    <div className="split-frame">
      {/* Left: Ranked Release Gate Checklist */}
      <div className="split-main">
        <div className="pane-toolbar">
          <strong style={{ fontSize: 13 }}>Release gate checklist</strong>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {assessment.mitigations.length} open · ordered by score impact
          </span>
        </div>

        {assessment.mitigations.length === 0 ? (
          <div style={{ padding: 24, fontSize: 13, color: 'var(--status-green)', fontWeight: 500 }}>
            All release gate items cleared for {assessment.releaseName}.
          </div>
        ) : (
          <div>
            {assessment.mitigations.map((item) => (
              <div key={item.id} className="list-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      className={`dot ${item.severity === 'CRITICAL' ? 'dot-red' : 'dot-amber'}`}
                    />
                    <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink-primary)' }}>
                      {item.title}
                    </span>
                    {item.targetIssueKey && <span className="key-chip">{item.targetIssueKey}</span>}
                    <span className="mono tnum" style={{ fontSize: 11.5, color: 'var(--status-green)' }}>
                      +{item.estimatedUplift} pts
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 4, paddingLeft: 15 }}>
                    {item.description}
                  </div>
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    item.actionType === 'ACKNOWLEDGE_DRIFT' || item.actionType === 'RESOLVE_BLOCKER'
                      ? 'btn-primary'
                      : ''
                  }`}
                  disabled={busyAction !== null}
                  onClick={() => onExecuteMitigation(item)}
                >
                  {item.actionType === 'ACKNOWLEDGE_DRIFT'
                    ? 'Acknowledge'
                    : item.actionType === 'RESOLVE_BLOCKER'
                      ? 'Resolve gate'
                      : 'Create task'}
                </button>
              </div>
            ))}
          </div>
        )}

        {createdTasks.length > 0 && (
          <div style={{ borderTop: '1px solid var(--border)' }}>
            <div className="pane-toolbar" style={{ background: 'var(--bg-subtle)' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                Tasks created this session ({createdTasks.length})
              </span>
            </div>
            {createdTasks.slice(0, 6).map((task, idx) => (
              <div key={idx} className="list-row" style={{ paddingTop: 9, paddingBottom: 9 }}>
                <div style={{ fontSize: 12.5 }}>
                  <span className="key-chip" style={{ marginRight: 8 }}>
                    {task.issueKey}
                  </span>
                  <span>{task.title}</span>
                </div>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  → {task.parentIssueKey}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right: Event & Trigger Audit Log */}
      <aside className="split-side">
        <div className="side-header">
          <h3 className="side-title">Audit log</h3>
          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Forge KVS
          </span>
        </div>

        <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-subtle)', fontSize: 11.5, color: 'var(--ink-muted)' }}>
          Triggers: <span className="mono">avi:confluence:updated:page</span>,{' '}
          <span className="mono">avi:jira:updated:issue</span>
        </div>

        <div>
          {auditLog.slice(0, 14).map((evt) => {
            const dotCls =
              evt.severity === 'CRITICAL'
                ? 'dot-red'
                : evt.severity === 'WARN'
                  ? 'dot-amber'
                  : evt.severity === 'SUCCESS'
                    ? 'dot-green'
                    : 'dot-blue';
            return (
              <div key={evt.id} className="feed-entry">
                <span className={`dot ${dotCls}`} style={{ marginTop: 5 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 12.5 }}>{evt.title}</span>
                    <span className="mono tnum" style={{ fontSize: 11, color: 'var(--ink-muted)', flexShrink: 0 }}>
                      {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {evt.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
