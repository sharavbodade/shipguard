export type Verdict = 'SHIP_READY' | 'NEEDS_MITIGATION' | 'HOLD_RELEASE';
export type BlastTier = 'CONTAINED' | 'ELEVATED' | 'CRITICAL';
export type SurfaceMode = 'projectPage' | 'issuePanel' | 'confluenceMacro';

export interface PillarScore {
  key: string;
  label: string;
  weight: number;
  score: number;
  reasons: string[];
}

export interface BlockerRef {
  key: string;
  title: string;
  status: string;
  priority: string;
  reason: string;
}

export interface RiskPathHop {
  from: string;
  to: string;
  toLabel: string;
  toType: string;
  edgeType: string;
}

export interface RiskPath {
  targetId: string;
  targetLabel: string;
  targetTitle: string;
  riskKind: 'UNRESOLVED_BLOCKER' | 'ADR_DRIFT' | 'POSTMORTEM_ECHO';
  hopCount: number;
  pathText: string;
  hops: RiskPathHop[];
}

export interface IssueAssessment {
  key: string;
  summary: string;
  status: string;
  priority: string;
  issueType: string;
  team: string;
  assignee: string;
  services: string[];
  fixVersions: string[];
  confidenceScore: number;
  verdict: Verdict;
  blastRadiusScore: number;
  blastTier: BlastTier;
  impactedServices: string[];
  impactedTeams: string[];
  unresolvedBlockers: BlockerRef[];
  shortestRiskPaths: RiskPath[];
  driftCount: number;
  guardrailFindingCount: number;
  postmortemEchoCount: number;
  hasRunbook: boolean;
  hasFreshRunbook: boolean;
  needsRunbook: boolean;
  linkedRunbookTitles: string[];
}

export interface DriftSectionChange {
  heading: string;
  changeType: 'ADDED' | 'MODIFIED' | 'REMOVED';
  previousExcerpt: string;
  currentExcerpt: string;
}

export interface DriftAlert {
  id: string;
  docId: string;
  docCode: string;
  docTitle: string;
  docType: string;
  previousVersion: number;
  currentVersion: number;
  previousHash: string;
  currentHash: string;
  currentFullHash: string;
  updatedAt: string;
  updatedBy: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  acknowledged: boolean;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  changedSections: DriftSectionChange[];
  affectedIssues: Array<{ key: string; summary: string; status: string; priority: string }>;
  summary: string;
}

export interface GuardrailFinding {
  id: string;
  issueKey: string;
  issueSummary: string;
  docId: string;
  docCode: string;
  docTitle: string;
  directive: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  ruleText: string;
  reason: string;
}

export interface PostmortemEcho {
  id: string;
  issueKey: string;
  issueSummary: string;
  postmortemId: string;
  postmortemCode: string;
  postmortemTitle: string;
  severity: string;
  incidentDate: string;
  similarityPercent: number;
  sharedServices: string[];
  sharedTerms: string[];
  missingSafeguards: string[];
  safeguardVerified: boolean;
  summary: string;
}

export interface MitigationItem {
  id: string;
  actionType: 'ACKNOWLEDGE_DRIFT' | 'RESOLVE_BLOCKER' | 'CREATE_MITIGATION_TASK';
  mitigationRefId?: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  estimatedUplift: number;
  title: string;
  description: string;
  targetDocId?: string;
  targetHash?: string;
  targetIssueKey?: string;
  rationale?: string;
}

export interface GraphNode {
  id: string;
  type: 'ISSUE' | 'ADR' | 'RUNBOOK' | 'POSTMORTEM' | 'PR' | 'SERVICE' | 'TEAM';
  label: string;
  title: string;
  status?: string;
  statusCategory?: string;
  priority?: string;
  team?: string;
  services?: string[];
  severity?: string | null;
  version?: number;
  inDegree: number;
  outDegree: number;
  centrality: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  weight: number;
  label: string;
}

export interface DocumentImpact {
  docId: string;
  docTitle: string;
  docType: string;
  found: boolean;
  impactLevel: 'CRITICAL' | 'ELEVATED' | 'LOW';
  activeIssueCount: number;
  downstreamIssues: Array<{
    key: string;
    title: string;
    status: string;
    statusCategory: string;
    priority: string;
    team: string;
    fixVersions: string[];
    relationDepth: number;
  }>;
  affectedReleases: string[];
  affectedServices: string[];
  affectedTeams: string[];
  fingerprint: {
    docId: string;
    title: string;
    version: number;
    fullHash: string;
    shortHash: string;
    sections: Array<{ heading: string; text: string; hash: string }>;
  };
  drift: DriftAlert | null;
  guardrailCount: number;
}

export interface ReleaseAssessment {
  projectKey: string;
  releaseName: string;
  evaluatedAt: string;
  dataSource: string;
  overallScore: number;
  verdict: Verdict;
  hardGates: string[];
  maxBlastRadius: number;
  summaryMetrics: {
    totalIssues: number;
    doneIssues: number;
    unresolvedBlockers: number;
    unacknowledgedDrifts: number;
    guardrailFindings: number;
    postmortemEchoes: number;
    impactedServices: string[];
    impactedTeams: string[];
    dependencyCycles: number;
  };
  pillars: PillarScore[];
  issues: IssueAssessment[];
  driftAlerts: DriftAlert[];
  guardrailFindings: GuardrailFinding[];
  postmortemEchoes: PostmortemEcho[];
  cycles: string[][];
  mitigations: MitigationItem[];
  documentImpacts: DocumentImpact[];
  graph: {
    nodes: GraphNode[];
    edges: GraphEdge[];
  };
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  kind: string;
  severity: 'CRITICAL' | 'WARN' | 'SUCCESS' | 'INFO';
  title: string;
  detail: string;
}

export interface DashboardPayload {
  assessment: ReleaseAssessment;
  availableReleases: string[];
  teamworkGraphTelemetry: {
    provider: string;
    executedAt: string;
    queriesAttempted: string[];
    status: string;
    nodesDiscovered: number;
    relationsDiscovered: number;
    fallbackReason?: string | null;
  };
  mitigationState: {
    mitigatedIds: string[];
    createdTasks: any[];
    publishedReports: any[];
  };
  sandboxState: {
    mode: string;
    releaseName: string;
    resolvedBlockers: string[];
    simulatedEdits: number;
  };
  auditLog: AuditEvent[];
}
