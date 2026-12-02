import React from 'react';
import type { ReleaseAssessment } from '../types';

interface ConfidenceGaugeProps {
  assessment: ReleaseAssessment;
}

/**
 * Compact executive readiness ledger strip:
 * Replaces generic circular gauges + floating KPI boxes with a hairline-divided
 * typographic ledger and 5-pillar micro-bars so primary graph context starts above the fold.
 */
export const ConfidenceGauge: React.FC<ConfidenceGaugeProps> = ({ assessment }) => {
  const { overallScore, verdict, hardGates, summaryMetrics, pillars } = assessment;

  const statusMeta =
    verdict === 'SHIP_READY'
      ? { dot: 'dot-green', cls: 'green', label: 'Ship ready', color: '#1F845A' }
      : verdict === 'NEEDS_MITIGATION'
        ? { dot: 'dot-amber', cls: 'amber', label: 'Needs mitigation', color: '#974F0C' }
        : { dot: 'dot-red', cls: 'red', label: 'Hold release', color: '#C9372C' };

  return (
    <section className="readiness-ledger" aria-label="Release readiness summary">
      {/* Row 1: Score + Operational Counters */}
      <div className="ledger-top">
        <div className="ledger-score-cell">
          <div className="score-headline">
            <span className="score-big tnum" style={{ color: statusMeta.color }}>
              {overallScore}
              <span className="score-denom">/100</span>
            </span>
            <span className={`status-inline ${statusMeta.cls}`}>
              <span className={`dot ${statusMeta.dot}`} />
              {statusMeta.label}
            </span>
          </div>
          <div className="gate-note">
            {hardGates.length > 0
              ? hardGates[0]
              : 'All release gates satisfied. Safe for progressive canary rollout.'}
          </div>
        </div>

        <div className="ledger-stat-cell">
          <span className="stat-label">Issues ready</span>
          <span className="stat-value tnum">
            {summaryMetrics.doneIssues} / {summaryMetrics.totalIssues}
          </span>
        </div>

        <div className="ledger-stat-cell">
          <span className="stat-label">Active blockers</span>
          <span
            className="stat-value tnum"
            style={{ color: summaryMetrics.unresolvedBlockers > 0 ? 'var(--status-red)' : 'var(--ink-primary)' }}
          >
            {summaryMetrics.unresolvedBlockers}
          </span>
        </div>

        <div className="ledger-stat-cell">
          <span className="stat-label">ADR drift</span>
          <span
            className="stat-value tnum"
            style={{ color: summaryMetrics.unacknowledgedDrifts > 0 ? 'var(--status-red)' : 'var(--ink-primary)' }}
          >
            {summaryMetrics.unacknowledgedDrifts}
          </span>
        </div>

        <div className="ledger-stat-cell">
          <span className="stat-label">Outage echoes</span>
          <span
            className="stat-value tnum"
            style={{ color: summaryMetrics.postmortemEchoes > 0 ? 'var(--status-amber)' : 'var(--ink-primary)' }}
          >
            {summaryMetrics.postmortemEchoes}
          </span>
        </div>

        <div className="ledger-stat-cell">
          <span className="stat-label">Peak blast radius</span>
          <span className="stat-value tnum">{assessment.maxBlastRadius}</span>
        </div>
      </div>

      {/* Row 2: Compact 5-Pillar Breakdown Strip */}
      <div className="pillar-strip">
        {pillars.map((pillar) => {
          const barColor =
            pillar.score >= 80 ? '#1F845A' : pillar.score >= 55 ? '#CF9F02' : '#C9372C';
          return (
            <div key={pillar.key} className="pillar-cell" title={pillar.reasons.join(' • ')}>
              <div className="pillar-head">
                <span className="pillar-name">{pillar.label}</span>
                <span className="pillar-val tnum" style={{ color: barColor }}>
                  {pillar.score}
                </span>
              </div>
              <div className="hairline-meter">
                <div
                  className="hairline-meter-fill"
                  style={{ width: `${pillar.score}%`, background: barColor }}
                />
              </div>
              <div className="pillar-evidence">{pillar.reasons[0]}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
