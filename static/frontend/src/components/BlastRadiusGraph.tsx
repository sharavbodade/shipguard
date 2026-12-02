import React, { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { GraphNode, ReleaseAssessment } from '../types';

interface BlastRadiusGraphProps {
  assessment: ReleaseAssessment;
  onAcknowledgeDrift: (docId: string, hash: string, code: string) => void;
  onResolveBlocker: (issueKey: string) => void;
  onCreateMitigation: (args: {
    parentIssueKey: string;
    title: string;
    rationale: string;
    mitigationRefId?: string;
  }) => void;
  busyAction: string | null;
}

const ACCENT_BY_TYPE: Record<string, { bar: string; label: string }> = {
  PR: { bar: '#5E4DB2', label: 'PRs' },
  ISSUE: { bar: '#0C66E4', label: 'Issues' },
  SERVICE: { bar: '#1D7A8C', label: 'Services' },
  ADR: { bar: '#44546F', label: 'ADRs' },
  RUNBOOK: { bar: '#1F845A', label: 'Runbooks' },
  POSTMORTEM: { bar: '#C9372C', label: 'Postmortems' },
  TEAM: { bar: '#8590A2', label: 'Teams' }
};

const EDGE_STROKE: Record<string, string> = {
  BLOCKS: '#C9372C',
  DEPENDS_ON: '#CF9F02',
  GOVERNED_BY_ADR: '#44546F',
  ECHOES_POSTMORTEM: '#C9372C',
  HAS_RUNBOOK: '#1F845A',
  TOUCHES_SERVICE: '#8590A2',
  LINKED_PR: '#7A68C8',
  PARENT_OF: '#97A0AF'
};

export const BlastRadiusGraph: React.FC<BlastRadiusGraphProps> = ({
  assessment,
  onAcknowledgeDrift,
  onResolveBlocker,
  onCreateMitigation,
  busyAction
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    assessment.issues[0]?.key || assessment.graph.nodes[0]?.id || ''
  );
  const [focusIssueKey, setFocusIssueKey] = useState<string>('ALL');
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set(['TEAM']));
  const [zoom, setZoom] = useState<number>(1);

  const driftDocIds = useMemo(
    () => new Set(assessment.driftAlerts.filter((d) => !d.acknowledged).map((d) => d.docId)),
    [assessment.driftAlerts]
  );

  const activeBlockerKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const issue of assessment.issues) {
      for (const b of issue.unresolvedBlockers) keys.add(b.key);
    }
    return keys;
  }, [assessment.issues]);

  const visibleNodes = useMemo(
    () => assessment.graph.nodes.filter((n) => !hiddenTypes.has(n.type)),
    [assessment.graph.nodes, hiddenTypes]
  );

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      assessment.graph.edges.filter(
        (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
      ),
    [assessment.graph.edges, visibleNodeIds]
  );

  const highlightedIds = useMemo(() => {
    if (focusIssueKey === 'ALL') return null;
    const set = new Set<string>([focusIssueKey]);
    for (let hop = 0; hop < 2; hop++) {
      for (const e of visibleEdges) {
        if (set.has(e.source)) set.add(e.target);
        if (set.has(e.target)) set.add(e.source);
      }
    }
    return set;
  }, [focusIssueKey, visibleEdges]);

  const layout = useMemo(() => {
    const colOrder: Record<string, number> = {
      PR: 0,
      ISSUE: 1,
      SERVICE: 2,
      ADR: 3,
      RUNBOOK: 3,
      POSTMORTEM: 3,
      TEAM: 2
    };

    const columns: GraphNode[][] = [[], [], [], []];
    for (const node of visibleNodes) {
      columns[colOrder[node.type] ?? 1].push(node);
    }

    const docRank: Record<string, number> = { ADR: 0, POSTMORTEM: 1, RUNBOOK: 2 };
    columns[3].sort((a, b) => (docRank[a.type] ?? 9) - (docRank[b.type] ?? 9));

    const colX = [24, 238, 464, 686];
    const nodeW = 192;
    const nodeH = 54;
    const rowGap = 20;
    const maxRows = Math.max(4, ...columns.map((c) => c.length));
    const canvasH = Math.max(480, maxRows * (nodeH + rowGap) + 78);
    const canvasW = 902;

    const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

    columns.forEach((colNodes, cIdx) => {
      const totalH = colNodes.length * nodeH + Math.max(0, colNodes.length - 1) * rowGap;
      const startY = Math.max(48, (canvasH - totalH) / 2);
      colNodes.forEach((node, rIdx) => {
        positions.set(node.id, {
          x: colX[cIdx],
          y: startY + rIdx * (nodeH + rowGap),
          w: nodeW,
          h: nodeH
        });
      });
    });

    return { positions, canvasW, canvasH };
  }, [visibleNodes]);

  const selectedNode =
    assessment.graph.nodes.find((n) => n.id === selectedNodeId) ?? visibleNodes[0] ?? null;
  const selectedIssue = selectedNode
    ? assessment.issues.find((i) => i.key === selectedNode.id) ?? null
    : null;
  const selectedDocImpact = selectedNode
    ? assessment.documentImpacts.find((d) => d.docId === selectedNode.id) ?? null
    : null;

  const toggleType = (t: string) => {
    const next = new Set(hiddenTypes);
    if (next.has(t)) next.delete(t);
    else next.add(t);
    setHiddenTypes(next);
  };

  return (
    <div className="split-frame">
      {/* Left Pane: Architectural Blast-Radius Canvas */}
      <div className="split-main">
        <div className="pane-toolbar">
          <div className="filter-group">
            <select
              className="release-select"
              style={{ fontSize: 12, paddingTop: 3, paddingBottom: 3 }}
              value={focusIssueKey}
              onChange={(e) => {
                setFocusIssueKey(e.target.value);
                if (e.target.value !== 'ALL') setSelectedNodeId(e.target.value);
              }}
              aria-label="Focus blast radius on issue"
            >
              <option value="ALL">All artifacts ({assessment.releaseName})</option>
              {assessment.issues.map((iss) => (
                <option key={iss.key} value={iss.key}>
                  Focus: {iss.key} (blast {iss.blastRadiusScore})
                </option>
              ))}
            </select>

            <span style={{ width: 1, height: 16, background: 'var(--border)', margin: '0 4px' }} />

            {(['PR', 'ISSUE', 'SERVICE', 'ADR', 'RUNBOOK', 'POSTMORTEM'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`filter-toggle ${!hiddenTypes.has(t) ? 'on' : ''}`}
                onClick={() => toggleType(t)}
              >
                {ACCENT_BY_TYPE[t].label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}
              aria-label="Zoom out"
            >
              <Minus size={13} />
            </button>
            <span className="mono tnum" style={{ fontSize: 11.5, color: 'var(--ink-muted)', minWidth: 38, textAlign: 'center' }}>
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setZoom((z) => Math.min(1.25, Number((z + 0.1).toFixed(2))))}
              aria-label="Zoom in"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setZoom(1);
                setFocusIssueKey('ALL');
              }}
              aria-label="Reset zoom"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>

        <div className="canvas-viewport">
          <svg
            width={layout.canvasW * zoom}
            height={layout.canvasH * zoom}
            viewBox={`0 0 ${layout.canvasW} ${layout.canvasH}`}
            style={{ display: 'block', minWidth: '100%' }}
            role="img"
            aria-label="Blast-radius dependency graph"
          >
            <defs>
              {Object.entries(EDGE_STROKE).map(([edgeType, color]) => (
                <marker
                  key={edgeType}
                  id={`edge-arrow-${edgeType}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={color} />
                </marker>
              ))}
            </defs>

            {/* Quiet Column Titles */}
            {[
              { x: 24, label: 'Pull requests' },
              { x: 238, label: 'Jira issues' },
              { x: 464, label: 'Services' },
              { x: 686, label: 'Confluence docs' }
            ].map((col) => (
              <text key={col.label} x={col.x} y={24} fill="#6B778C" fontSize="11" fontWeight="600">
                {col.label}
              </text>
            ))}

            {/* Directed Bezier Wires */}
            {visibleEdges.map((edge) => {
              const src = layout.positions.get(edge.source);
              const dst = layout.positions.get(edge.target);
              if (!src || !dst) return null;

              const isConnected = edge.source === selectedNode?.id || edge.target === selectedNode?.id;
              const isDimmed =
                highlightedIds !== null &&
                (!highlightedIds.has(edge.source) || !highlightedIds.has(edge.target));

              const sameCol = Math.abs(src.x - dst.x) < 20;
              let d = '';
              if (sameCol) {
                const sx = src.x + src.w;
                const sy = src.y + src.h / 2;
                const ex = dst.x + dst.w;
                const ey = dst.y + dst.h / 2;
                d = `M ${sx} ${sy} C ${sx + 34} ${sy}, ${ex + 34} ${ey}, ${ex} ${ey}`;
              } else {
                const ltr = src.x < dst.x;
                const sx = ltr ? src.x + src.w : src.x;
                const sy = src.y + src.h / 2;
                const ex = ltr ? dst.x : dst.x + dst.w;
                const ey = dst.y + dst.h / 2;
                const dx = Math.abs(ex - sx) * 0.46;
                d = `M ${sx} ${sy} C ${ltr ? sx + dx : sx - dx} ${sy}, ${ltr ? ex - dx : ex + dx} ${ey}, ${ex} ${ey}`;
              }

              const stroke = EDGE_STROKE[edge.type] ?? '#97A0AF';
              const isRiskEdge = edge.type === 'BLOCKS' || edge.type === 'ECHOES_POSTMORTEM';

              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isConnected ? 2 : isRiskEdge ? 1.6 : 1.15}
                  strokeDasharray={edge.type === 'ECHOES_POSTMORTEM' || edge.type === 'DEPENDS_ON' ? '4 3' : undefined}
                  strokeOpacity={isDimmed ? 0.12 : isConnected ? 0.92 : isRiskEdge ? 0.65 : 0.42}
                  markerEnd={`url(#edge-arrow-${edge.type})`}
                />
              );
            })}

            {/* Architectural Flat Nodes (left accent stripe, crisp typography, zero badge clutter) */}
            {visibleNodes.map((node) => {
              const pos = layout.positions.get(node.id);
              if (!pos) return null;

              const accent = ACCENT_BY_TYPE[node.type]?.bar ?? '#6B778C';
              const isSelected = node.id === selectedNode?.id;
              const isDrifted = driftDocIds.has(node.id);
              const isBlocker = activeBlockerKeys.has(node.id);
              const isDimmed = highlightedIds !== null && !highlightedIds.has(node.id);
              const issueMeta = assessment.issues.find((i) => i.key === node.id);

              const border = isSelected
                ? '#0C66E4'
                : isDrifted || isBlocker
                  ? '#C9372C'
                  : '#D5D9E0';

              const shortTitle = node.title.length > 27 ? `${node.title.slice(0, 26)}…` : node.title;
              const primaryLabel = node.label.length > 17 ? `${node.label.slice(0, 16)}…` : node.label;

              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => setSelectedNodeId(node.id)}
                  style={{ cursor: 'pointer', opacity: isDimmed ? 0.24 : 1, transition: 'opacity 0.16s ease' }}
                >
                  <rect
                    width={pos.w}
                    height={pos.h}
                    rx={4}
                    fill={isSelected ? '#F7FAFF' : '#FFFFFF'}
                    stroke={border}
                    strokeWidth={isSelected ? 1.8 : 1}
                  />
                  {/* Left 3px structural accent bar */}
                  <rect
                    x={0.5}
                    y={0.5}
                    width={3.5}
                    height={pos.h - 1}
                    rx={2}
                    fill={isDrifted || isBlocker ? '#C9372C' : accent}
                  />

                  {/* Primary monospace key */}
                  <text
                    x={12}
                    y={21}
                    fill="#172B4D"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {primaryLabel}
                  </text>

                  {/* Right-aligned restrained status text */}
                  {isDrifted && (
                    <g>
                      <circle cx={pos.w - 44} cy={17} r={3} fill="#C9372C" />
                      <text x={pos.w - 37} y={20.5} fill="#C9372C" fontSize="10" fontWeight="600">
                        Drift
                      </text>
                    </g>
                  )}

                  {!isDrifted && isBlocker && (
                    <g>
                      <circle cx={pos.w - 54} cy={17} r={3} fill="#C9372C" />
                      <text x={pos.w - 47} y={20.5} fill="#C9372C" fontSize="10" fontWeight="600">
                        Blocker
                      </text>
                    </g>
                  )}

                  {!isDrifted && !isBlocker && issueMeta && (
                    <text
                      x={pos.w - 11}
                      y={20.5}
                      textAnchor="end"
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={
                        issueMeta.confidenceScore >= 80
                          ? '#1F845A'
                          : issueMeta.confidenceScore >= 55
                            ? '#974F0C'
                            : '#C9372C'
                      }
                    >
                      {issueMeta.confidenceScore}
                    </text>
                  )}

                  {/* Clean summary line */}
                  <text x={12} y={40} fill="#505F79" fontSize="11" fontWeight="400">
                    {shortTitle}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="canvas-footer">
          <span className="legend-swatch">
            <span className="swatch-line" style={{ background: '#C9372C' }} /> Blocks / Postmortem echo
          </span>
          <span className="legend-swatch">
            <span className="swatch-line" style={{ background: '#44546F' }} /> Governed by ADR
          </span>
          <span className="legend-swatch">
            <span className="swatch-line" style={{ background: '#1F845A' }} /> Rollback runbook
          </span>
          <span className="legend-swatch">
            <span className="swatch-line" style={{ background: '#7A68C8' }} /> Linked pull request
          </span>
        </div>
      </div>

      {/* Right Pane: Attached Context Inspector */}
      <aside className="split-side" aria-label="Selected node inspector">
        <div className="side-header">
          <h3 className="side-title">Inspector</h3>
          {selectedNode && <span className="tag-muted">{selectedNode.type}</span>}
        </div>

        {!selectedNode ? (
          <div className="side-block" style={{ color: 'var(--ink-muted)' }}>
            Select any node on the canvas to inspect its upstream links, risk paths, and drift status.
          </div>
        ) : (
          <>
            <div className="side-block" style={{ background: 'var(--bg-page)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="key-chip">{selectedNode.label}</span>
                {selectedNode.status && <span className="tag-muted">{selectedNode.status}</span>}
              </div>
              <div style={{ fontWeight: 600, fontSize: 13, marginTop: 8, color: 'var(--ink-primary)' }}>
                {selectedNode.title}
              </div>
              <div className="tnum" style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 5 }}>
                Degree {selectedNode.centrality} ({selectedNode.inDegree} in, {selectedNode.outDegree} out)
              </div>
            </div>

            {selectedIssue && (
              <>
                <div className="side-block">
                  <div className="kv-grid">
                    <div>
                      <div className="kv-label">Issue confidence</div>
                      <div
                        className="kv-val tnum"
                        style={{
                          color:
                            selectedIssue.confidenceScore >= 80
                              ? 'var(--status-green)'
                              : selectedIssue.confidenceScore >= 55
                                ? 'var(--status-amber)'
                                : 'var(--status-red)'
                        }}
                      >
                        {selectedIssue.confidenceScore} / 100
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">Blast radius</div>
                      <div className="kv-val tnum">
                        {selectedIssue.blastRadiusScore} ({selectedIssue.blastTier.toLowerCase()})
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">Rollback runbook</div>
                      <div className="kv-val">
                        {selectedIssue.hasRunbook ? (
                          <span style={{ color: 'var(--status-green)' }}>Linked</span>
                        ) : (
                          <span style={{ color: 'var(--status-red)' }}>Missing</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="kv-label">Teams touched</div>
                      <div className="kv-val tnum">{selectedIssue.impactedTeams.length}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 10 }}>
                    Services: <span className="mono">{selectedIssue.impactedServices.join(', ') || '—'}</span>
                  </div>
                </div>

                {selectedIssue.shortestRiskPaths.length > 0 && (
                  <div className="side-block">
                    <h4 className="block-heading">Shortest risk paths</h4>
                    {selectedIssue.shortestRiskPaths.map((rp, idx) => (
                      <div key={idx} className="path-row">
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                          <span style={{ fontWeight: 600, color: 'var(--ink-primary)', fontSize: 11 }}>
                            {rp.riskKind.replace(/_/g, ' ')}
                          </span>
                          <span className="tnum" style={{ color: 'var(--ink-muted)', fontSize: 11 }}>
                            {rp.hopCount} hop{rp.hopCount > 1 ? 's' : ''}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                          {rp.pathText}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="side-block" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activeBlockerKeys.has(selectedIssue.key) && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyAction !== null}
                      onClick={() => onResolveBlocker(selectedIssue.key)}
                    >
                      Mark {selectedIssue.key} resolved
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    disabled={busyAction !== null}
                    onClick={() =>
                      onCreateMitigation({
                        parentIssueKey: selectedIssue.key,
                        title: `Verify pre-flight guardrails for ${selectedIssue.key}`,
                        rationale: `Impacts ${selectedIssue.impactedServices.join(', ')} across ${selectedIssue.impactedTeams.join(', ')}.`
                      })
                    }
                  >
                    Create mitigation task
                  </button>
                </div>
              </>
            )}

            {selectedDocImpact && (
              <>
                <div className="side-block">
                  <div className="kv-grid">
                    <div>
                      <div className="kv-label">Version</div>
                      <div className="kv-val mono">v{selectedDocImpact.fingerprint?.version ?? 1}</div>
                    </div>
                    <div>
                      <div className="kv-label">SHA-256</div>
                      <div className="kv-val mono">{selectedDocImpact.fingerprint?.shortHash}</div>
                    </div>
                    <div>
                      <div className="kv-label">Downstream impact</div>
                      <div className="kv-val">{selectedDocImpact.impactLevel}</div>
                    </div>
                    <div>
                      <div className="kv-label">Guardrails</div>
                      <div className="kv-val tnum">{selectedDocImpact.guardrailCount}</div>
                    </div>
                  </div>
                </div>

                {selectedDocImpact.drift && !selectedDocImpact.drift.acknowledged && (
                  <div className="side-block">
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--status-red)',
                        marginBottom: 8,
                        lineHeight: 1.4
                      }}
                    >
                      Unacknowledged edit v{selectedDocImpact.drift.previousVersion} → v
                      {selectedDocImpact.drift.currentVersion} across{' '}
                      {selectedDocImpact.drift.changedSections.length} section(s).
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={busyAction !== null}
                      onClick={() =>
                        onAcknowledgeDrift(
                          selectedDocImpact.docId,
                          selectedDocImpact.drift!.currentFullHash,
                          selectedDocImpact.drift!.docCode
                        )
                      }
                    >
                      Acknowledge {selectedDocImpact.drift.docCode} drift
                    </button>
                  </div>
                )}

                {selectedDocImpact.downstreamIssues.length > 0 && (
                  <div className="side-block">
                    <h4 className="block-heading">
                      Dependent issues ({selectedDocImpact.downstreamIssues.length})
                    </h4>
                    {selectedDocImpact.downstreamIssues.map((di) => (
                      <div
                        key={di.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 0',
                          borderBottom: '1px solid var(--border-subtle)',
                          fontSize: 12
                        }}
                      >
                        <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span className="mono" style={{ fontWeight: 600, marginRight: 6 }}>
                            {di.key}
                          </span>
                          <span style={{ color: 'var(--ink-secondary)' }}>{di.title}</span>
                        </div>
                        <span className="tag-muted">{di.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {selectedNode.type === 'PR' && (
              <div className="side-block" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                Linked pull request indexed via Teamwork Graph. High file churn increases operational
                runbook requirements for the parent Jira ticket.
              </div>
            )}

            {selectedNode.type === 'SERVICE' && (
              <div className="side-block" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                Shared service boundary connecting Jira tickets, Confluence ADRs, rollback runbooks,
                and historical postmortems touching <span className="mono">{selectedNode.label}</span>.
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
};
