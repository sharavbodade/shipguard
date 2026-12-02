/**
 * ShipGuard Multi-Hop Blast-Radius Graph Engine.
 * Builds a typed cross-product context graph from Teamwork Graph, Jira, and Confluence
 * objects, detects dependency cycles, computes weighted blast-radius propagation,
 * identifies bottleneck centrality, and extracts shortest paths to production risks.
 */

export const NODE_TYPES = {
  ISSUE: 'ISSUE',
  ADR: 'ADR',
  RUNBOOK: 'RUNBOOK',
  POSTMORTEM: 'POSTMORTEM',
  PR: 'PR',
  SERVICE: 'SERVICE',
  TEAM: 'TEAM'
};

export const EDGE_WEIGHTS = {
  BLOCKS: 1.0,
  DEPENDS_ON: 0.85,
  GOVERNED_BY_ADR: 0.9,
  ECHOES_POSTMORTEM: 0.95,
  HAS_RUNBOOK: 0.6,
  TOUCHES_SERVICE: 0.72,
  PARENT_OF: 0.65,
  LINKED_PR: 0.55,
  OWNED_BY_TEAM: 0.4
};

const PRIORITY_FACTOR = {
  Highest: 1.35,
  Critical: 1.35,
  High: 1.15,
  Medium: 1.0,
  Low: 0.8,
  Lowest: 0.65
};

/**
 * Constructs a normalized typed multigraph across Jira issues, Confluence docs,
 * PRs, services, and teams.
 * @param {object} workspaceData
 */
export function buildContextGraph(workspaceData) {
  const nodes = new Map();
  const edges = [];
  const edgeKeys = new Set();

  const addNode = (node) => {
    if (!node?.id) return;
    const existing = nodes.get(node.id);
    if (existing) {
      nodes.set(node.id, { ...existing, ...node });
    } else {
      nodes.set(node.id, node);
    }
  };

  const addEdge = (source, target, type, label = '') => {
    if (!source || !target || source === target) return;
    if (!nodes.has(source) || !nodes.has(target)) return;
    const key = `${source}->${target}::${type}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({
      id: key,
      source,
      target,
      type,
      weight: EDGE_WEIGHTS[type] ?? 0.5,
      label: label || type.replace(/_/g, ' ').toLowerCase()
    });
  };

  const issues = workspaceData.issues ?? [];
  const documents = workspaceData.documents ?? [];
  const pullRequests = workspaceData.pullRequests ?? [];
  const graphRelations = workspaceData.teamworkGraphRelations ?? [];

  // 1. Register Jira Issues + Services + Teams
  for (const issue of issues) {
    const issueId = issue.key;
    addNode({
      id: issueId,
      type: NODE_TYPES.ISSUE,
      key: issue.key,
      label: issue.key,
      title: issue.summary,
      status: issue.status,
      statusCategory: issue.statusCategory ?? inferStatusCategory(issue.status),
      priority: issue.priority ?? 'Medium',
      issueType: issue.issueType ?? 'Story',
      team: issue.team ?? 'Core Engineering',
      assignee: issue.assignee ?? 'Unassigned',
      services: issue.services ?? issue.components ?? [],
      fixVersions: issue.fixVersions ?? [],
      url: issue.url ?? `#issue/${issue.key}`,
      meta: {
        storyPoints: issue.storyPoints ?? 3,
        updatedAt: issue.updatedAt
      }
    });

    for (const svc of issue.services ?? issue.components ?? []) {
      const svcId = `svc:${svc.toLowerCase()}`;
      addNode({
        id: svcId,
        type: NODE_TYPES.SERVICE,
        label: svc,
        title: `Service: ${svc}`,
        status: 'ACTIVE'
      });
      addEdge(issueId, svcId, 'TOUCHES_SERVICE', 'modifies service');
    }

    if (issue.team) {
      const teamId = `team:${issue.team.toLowerCase().replace(/\s+/g, '-')}`;
      addNode({
        id: teamId,
        type: NODE_TYPES.TEAM,
        label: issue.team,
        title: `Team: ${issue.team}`,
        status: 'ACTIVE'
      });
      addEdge(issueId, teamId, 'OWNED_BY_TEAM', 'owned by');
    }
  }

  // 2. Register Confluence Documents (ADR, Runbook, Postmortem)
  for (const doc of documents) {
    const docType = normalizeDocType(doc.docType);
    addNode({
      id: doc.id,
      type: docType,
      key: doc.code ?? doc.id,
      label: doc.code ?? doc.title.slice(0, 24),
      title: doc.title,
      status: doc.status ?? 'CURRENT',
      version: doc.version ?? 1,
      updatedAt: doc.updatedAt,
      author: doc.author ?? 'Architecture Guild',
      services: doc.services ?? [],
      severity: doc.severity ?? null,
      spaceKey: doc.spaceKey ?? 'ENG',
      url: doc.url ?? `#doc/${doc.id}`
    });

    for (const svc of doc.services ?? []) {
      const svcId = `svc:${svc.toLowerCase()}`;
      if (!nodes.has(svcId)) {
        addNode({
          id: svcId,
          type: NODE_TYPES.SERVICE,
          label: svc,
          title: `Service: ${svc}`,
          status: 'ACTIVE'
        });
      }
      const edgeType =
        docType === NODE_TYPES.ADR
          ? 'GOVERNED_BY_ADR'
          : docType === NODE_TYPES.RUNBOOK
            ? 'HAS_RUNBOOK'
            : 'ECHOES_POSTMORTEM';
      addEdge(svcId, doc.id, edgeType, edgeType === 'GOVERNED_BY_ADR' ? 'governed by' : 'documented by');
    }
  }

  // 3. Register Linked Pull Requests
  for (const pr of pullRequests) {
    const prId = pr.id;
    addNode({
      id: prId,
      type: NODE_TYPES.PR,
      label: `PR #${pr.number ?? pr.id}`,
      title: pr.title,
      status: pr.status ?? 'OPEN',
      repo: pr.repo ?? 'payments-core',
      filesChanged: pr.filesChanged ?? 0,
      additions: pr.additions ?? 0,
      deletions: pr.deletions ?? 0,
      url: pr.url ?? `#pr/${pr.id}`
    });

    for (const issueKey of pr.issueKeys ?? []) {
      addEdge(issueKey, prId, 'LINKED_PR', 'implemented by');
    }
  }

  // 4. Register Explicit Issue Links (BLOCKS, DEPENDS_ON, PARENT_OF, Doc Links)
  for (const issue of issues) {
    for (const blockedKey of issue.blocks ?? []) {
      addEdge(issue.key, blockedKey, 'BLOCKS', 'blocks');
    }
    for (const depKey of issue.dependsOn ?? []) {
      addEdge(issue.key, depKey, 'DEPENDS_ON', 'depends on');
    }
    if (issue.parentKey) {
      addEdge(issue.parentKey, issue.key, 'PARENT_OF', 'parent of');
    }
    for (const docId of issue.linkedDocIds ?? []) {
      const docNode = nodes.get(docId);
      if (!docNode) continue;
      if (docNode.type === NODE_TYPES.ADR) {
        addEdge(issue.key, docId, 'GOVERNED_BY_ADR', 'governed by ADR');
      } else if (docNode.type === NODE_TYPES.RUNBOOK) {
        addEdge(issue.key, docId, 'HAS_RUNBOOK', 'rollback runbook');
      } else if (docNode.type === NODE_TYPES.POSTMORTEM) {
        addEdge(issue.key, docId, 'ECHOES_POSTMORTEM', 'related postmortem');
      }
    }
  }

  // 5. Merge Live Teamwork Graph Relations (if present from requestTeamworkGraph)
  for (const rel of graphRelations) {
    addEdge(rel.source, rel.target, rel.type ?? 'DEPENDS_ON', rel.label ?? 'Teamwork Graph link');
  }

  // Build adjacency indexes
  const outgoing = new Map();
  const incoming = new Map();
  for (const nodeId of nodes.keys()) {
    outgoing.set(nodeId, []);
    incoming.set(nodeId, []);
  }
  for (const edge of edges) {
    outgoing.get(edge.source)?.push(edge);
    incoming.get(edge.target)?.push(edge);
  }

  return {
    nodes,
    edges,
    outgoing,
    incoming
  };
}

function normalizeDocType(docType) {
  const upper = String(docType ?? 'ADR').toUpperCase();
  if (upper.includes('RUNBOOK')) return NODE_TYPES.RUNBOOK;
  if (upper.includes('POSTMORTEM') || upper.includes('INCIDENT')) return NODE_TYPES.POSTMORTEM;
  return NODE_TYPES.ADR;
}

export function inferStatusCategory(status) {
  const s = String(status ?? '').toLowerCase();
  if (['done', 'closed', 'resolved', 'released', 'shipped', 'merged'].includes(s)) return 'DONE';
  if (['in progress', 'in review', 'testing', 'staging', 'blocked'].includes(s)) return 'IN_PROGRESS';
  return 'TODO';
}

/**
 * Detects directed cycles among Jira issue dependency links.
 * Normalizes both `A BLOCKS B` and `B DEPENDS_ON A` into the same prerequisite
 * execution order (`A -> B`) so bidirectional Jira link representations never
 * trigger false-positive 2-cycles while real circular dependencies are always caught.
 *
 * @param {ReturnType<typeof buildContextGraph>} graph
 */
export function detectDependencyCycles(graph) {
  const visited = new Set();
  const stack = new Set();
  const path = [];
  const cycles = [];
  const seenSignatures = new Set();

  const issueIds = [...graph.nodes.values()]
    .filter((n) => n.type === NODE_TYPES.ISSUE)
    .map((n) => n.id);

  // Build normalized prerequisite adjacency map: prereq -> Set<dependent>
  const prereqAdj = new Map(issueIds.map((id) => [id, new Set()]));
  for (const edge of graph.edges) {
    if (edge.type === 'BLOCKS' && prereqAdj.has(edge.source) && prereqAdj.has(edge.target)) {
      prereqAdj.get(edge.source).add(edge.target);
    } else if (edge.type === 'DEPENDS_ON' && prereqAdj.has(edge.source) && prereqAdj.has(edge.target)) {
      // source DEPENDS_ON target => target is prerequisite of source
      prereqAdj.get(edge.target).add(edge.source);
    }
  }

  function dfs(nodeId) {
    visited.add(nodeId);
    stack.add(nodeId);
    path.push(nodeId);

    for (const next of prereqAdj.get(nodeId) ?? []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (stack.has(next)) {
        const cycleStart = path.indexOf(next);
        const cycleNodes = [...path.slice(cycleStart), next];
        const canonical = [...cycleNodes.slice(0, -1)].sort().join('|');
        if (!seenSignatures.has(canonical)) {
          seenSignatures.add(canonical);
          cycles.push(cycleNodes);
        }
      }
    }

    path.pop();
    stack.delete(nodeId);
  }

  for (const id of issueIds) {
    if (!visited.has(id)) {
      dfs(id);
    }
  }

  return cycles;
}

/**
 * Traces multi-hop blast radius from a starting Jira issue across the cross-product graph.
 * Computes weighted risk propagation, impacted services, cross-team fan-out, and
 * shortest paths to critical risk artifacts (open blockers, ADRs, postmortems).
 *
 * @param {ReturnType<typeof buildContextGraph>} graph
 * @param {string} startNodeId
 * @param {{ maxDepth?: number, driftDocIds?: Set<string>, echoedPostmortemIds?: Set<string> }} [options]
 */
export function traceBlastRadius(graph, startNodeId, options = {}) {
  const maxDepth = Math.min(4, Math.max(1, Number(options.maxDepth ?? 3)));
  const driftDocIds = options.driftDocIds ?? new Set();
  const echoedPostmortemIds = options.echoedPostmortemIds ?? new Set();

  const root = graph.nodes.get(startNodeId);
  if (!root) {
    return {
      rootId: startNodeId,
      found: false,
      blastRadiusScore: 0,
      tier: 'CONTAINED',
      impactedNodes: [],
      impactedEdges: [],
      impactedServices: [],
      impactedTeams: [],
      shortestRiskPaths: [],
      unresolvedBlockers: [],
      summary: `Node ${startNodeId} was not found in the workspace context graph.`
    };
  }

  const visitedDepth = new Map([[startNodeId, 0]]);
  const parentTrace = new Map();
  const queue = [{ id: startNodeId, depth: 0, attenuation: 1.0 }];
  const impactedNodes = [];
  const impactedEdgeIds = new Set();
  const impactedEdges = [];
  let rawImpactWeight = 0;

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= maxDepth) continue;

    // Traverse both outgoing links and critical incoming links (who blocks us or shares a service)
    const outEdges = graph.outgoing.get(current.id) ?? [];
    const inEdges = (graph.incoming.get(current.id) ?? []).filter((e) =>
      ['BLOCKS', 'DEPENDS_ON', 'TOUCHES_SERVICE', 'GOVERNED_BY_ADR', 'ECHOES_POSTMORTEM'].includes(e.type)
    );

    const neighbors = [
      ...outEdges.map((edge) => ({ edge, nextId: edge.target, direction: 'OUT' })),
      ...inEdges.map((edge) => ({ edge, nextId: edge.source, direction: 'IN' }))
    ];

    for (const { edge, nextId, direction } of neighbors) {
      // Avoid exploding through TEAM nodes into every unrelated issue in the company
      const currentNode = graph.nodes.get(current.id);
      if (currentNode?.type === NODE_TYPES.TEAM && current.depth > 0) continue;

      const nextNode = graph.nodes.get(nextId);
      if (!nextNode) continue;

      if (!impactedEdgeIds.has(edge.id)) {
        impactedEdgeIds.add(edge.id);
        impactedEdges.push(edge);
      }

      if (visitedDepth.has(nextId)) continue;

      const nextDepth = current.depth + 1;
      const hopDecay = Math.pow(0.72, nextDepth - 1);
      const nextAttenuation = current.attenuation * (edge.weight ?? 0.6) * hopDecay;

      visitedDepth.set(nextId, nextDepth);
      parentTrace.set(nextId, { from: current.id, edge, direction });

      const priorityMult = PRIORITY_FACTOR[nextNode.priority] ?? 1.0;
      let nodeRiskContribution = 0;

      if (nextNode.type === NODE_TYPES.ISSUE) {
        const activeMult = nextNode.statusCategory === 'DONE' ? 0.35 : 1.0;
        nodeRiskContribution = 11 * nextAttenuation * priorityMult * activeMult;
      } else if (nextNode.type === NODE_TYPES.SERVICE) {
        nodeRiskContribution = 12 * nextAttenuation;
      } else if (nextNode.type === NODE_TYPES.ADR) {
        const driftBoost = driftDocIds.has(nextId) ? 1.85 : 1.0;
        nodeRiskContribution = 10 * nextAttenuation * driftBoost;
      } else if (nextNode.type === NODE_TYPES.POSTMORTEM) {
        const sevBoost = nextNode.severity === 'P1' ? 1.7 : 1.2;
        nodeRiskContribution = 13 * nextAttenuation * sevBoost;
      } else if (nextNode.type === NODE_TYPES.PR) {
        const sizeBoost = (nextNode.filesChanged ?? 0) > 15 ? 1.4 : 1.0;
        nodeRiskContribution = 7 * nextAttenuation * sizeBoost;
      } else if (nextNode.type === NODE_TYPES.RUNBOOK) {
        nodeRiskContribution = 4 * nextAttenuation;
      }

      rawImpactWeight += nodeRiskContribution;

      impactedNodes.push({
        ...nextNode,
        hopDistance: nextDepth,
        impactWeight: Number(nodeRiskContribution.toFixed(1)),
        relationType: edge.type,
        direction
      });

      queue.push({ id: nextId, depth: nextDepth, attenuation: nextAttenuation });
    }
  }

  const impactedServices = [...new Set(
    impactedNodes
      .filter((n) => n.type === NODE_TYPES.SERVICE)
      .map((n) => n.label)
  )];

  const impactedTeams = [...new Set([
    ...(root.team ? [root.team] : []),
    ...impactedNodes
      .filter((n) => n.type === NODE_TYPES.TEAM)
      .map((n) => n.label),
    ...impactedNodes
      .filter((n) => n.type === NODE_TYPES.ISSUE && n.team)
      .map((n) => n.team)
  ])];

  // Unresolved upstream blockers specifically blocking startNodeId (deduplicated across BLOCKS & DEPENDS_ON)
  const unresolvedBlockers = [];
  const seenBlockerKeys = new Set();
  const registerBlocker = (blocker, reason) => {
    if (!blocker || blocker.statusCategory === 'DONE' || seenBlockerKeys.has(blocker.id)) return;
    // Co-shipping Story already in review is an active sequence dependency, not a hard blocker
    const isCoShippingInReviewStory =
      String(blocker.status ?? '').toLowerCase() === 'in review' &&
      !['bug', 'incident'].includes(String(blocker.issueType ?? '').toLowerCase()) &&
      (blocker.fixVersions ?? []).some((v) => (root.fixVersions ?? []).includes(v));
    if (isCoShippingInReviewStory) return;

    seenBlockerKeys.add(blocker.id);
    unresolvedBlockers.push({
      key: blocker.id,
      title: blocker.title,
      status: blocker.status,
      priority: blocker.priority,
      issueType: blocker.issueType ?? 'Issue',
      reason
    });
  };

  for (const edge of graph.incoming.get(startNodeId) ?? []) {
    if (edge.type === 'BLOCKS') {
      const blocker = graph.nodes.get(edge.source);
      registerBlocker(blocker, `${blocker?.id} directly blocks ${startNodeId}`);
    }
  }
  for (const edge of graph.outgoing.get(startNodeId) ?? []) {
    if (edge.type === 'DEPENDS_ON') {
      const dep = graph.nodes.get(edge.target);
      registerBlocker(dep, `${startNodeId} depends on unresolved ${dep?.id}`);
    }
  }

  // Reconstruct shortest paths to critical risk targets (blockers, drifted ADRs, postmortems)
  const reconstructPath = (targetId) => {
    const chain = [];
    let cursor = targetId;
    while (cursor && cursor !== startNodeId) {
      const step = parentTrace.get(cursor);
      if (!step) break;
      const targetNode = graph.nodes.get(cursor);
      chain.unshift({
        from: step.from,
        to: cursor,
        toLabel: targetNode?.label ?? cursor,
        toType: targetNode?.type ?? 'NODE',
        edgeType: step.edge.type
      });
      cursor = step.from;
    }
    return chain;
  };

  const shortestRiskPaths = [];
  for (const node of impactedNodes) {
    const isBlocker = unresolvedBlockers.some((b) => b.key === node.id);
    const isDriftedAdr = node.type === NODE_TYPES.ADR && driftDocIds.has(node.id);
    const isPostmortem = node.type === NODE_TYPES.POSTMORTEM || echoedPostmortemIds.has(node.id);

    if (isBlocker || isDriftedAdr || isPostmortem) {
      const hops = reconstructPath(node.id);
      if (hops.length > 0) {
        shortestRiskPaths.push({
          targetId: node.id,
          targetLabel: node.label,
          targetTitle: node.title,
          riskKind: isBlocker ? 'UNRESOLVED_BLOCKER' : isDriftedAdr ? 'ADR_DRIFT' : 'POSTMORTEM_ECHO',
          hopCount: hops.length,
          pathText: [startNodeId, ...hops.map((h) => `${h.edgeType.toLowerCase()} -> ${h.toLabel}`)].join(' '),
          hops
        });
      }
    }
  }

  shortestRiskPaths.sort((a, b) => a.hopCount - b.hopCount);

  // Cross-team multiplier & normalization into 0-100 Blast-Radius Score
  const crossTeamBonus = Math.max(0, impactedTeams.length - 1) * 7;
  const blockerBonus = unresolvedBlockers.length * 10;
  const rootPriorityBoost = PRIORITY_FACTOR[root.priority] ?? 1.0;

  const blastRadiusScore = Math.min(
    100,
    Math.round((rawImpactWeight * rootPriorityBoost + crossTeamBonus + blockerBonus) * 0.92)
  );

  const tier =
    blastRadiusScore >= 70 ? 'CRITICAL' : blastRadiusScore >= 38 ? 'ELEVATED' : 'CONTAINED';

  return {
    rootId: startNodeId,
    rootTitle: root.title,
    found: true,
    maxDepth,
    blastRadiusScore,
    tier,
    impactedCount: impactedNodes.length,
    impactedNodes: impactedNodes.sort((a, b) => b.impactWeight - a.impactWeight),
    impactedEdges,
    impactedServices,
    impactedTeams,
    unresolvedBlockers,
    shortestRiskPaths: shortestRiskPaths.slice(0, 6),
    summary: `${startNodeId} has a ${tier} blast radius (${blastRadiusScore}/100) spanning ${impactedServices.length} service(s), ${impactedTeams.length} team(s), and ${impactedNodes.length} connected context artifacts.`
  };
}

/**
 * Reverse impact analysis for a Confluence ADR, Runbook, or Postmortem page.
 * Powers the Confluence `shipguard-adr-impact` macro so authors see every active
 * Jira issue and release impacted before editing a critical document.
 *
 * @param {ReturnType<typeof buildContextGraph>} graph
 * @param {string} docId
 */
export function traceDocumentImpact(graph, docId) {
  const docNode = graph.nodes.get(docId);
  if (!docNode) {
    return {
      docId,
      found: false,
      downstreamIssues: [],
      affectedReleases: [],
      affectedServices: [],
      affectedTeams: [],
      impactLevel: 'LOW'
    };
  }

  const visited = new Set([docId]);
  const queue = [{ id: docId, depth: 0 }];
  const downstreamIssues = [];
  const affectedServices = new Set(docNode.services ?? []);
  const affectedReleases = new Set();
  const affectedTeams = new Set();

  while (queue.length > 0) {
    const { id, depth } = queue.shift();
    if (depth >= 2) continue;

    const inEdges = graph.incoming.get(id) ?? [];
    const outEdges = graph.outgoing.get(id) ?? [];

    for (const edge of [...inEdges, ...outEdges]) {
      const neighborId = edge.source === id ? edge.target : edge.source;
      if (visited.has(neighborId)) continue;
      visited.add(neighborId);

      const node = graph.nodes.get(neighborId);
      if (!node) continue;

      if (node.type === NODE_TYPES.SERVICE) {
        affectedServices.add(node.label);
        queue.push({ id: neighborId, depth: depth + 1 });
      } else if (node.type === NODE_TYPES.ISSUE) {
        downstreamIssues.push({
          key: node.id,
          title: node.title,
          status: node.status,
          statusCategory: node.statusCategory,
          priority: node.priority,
          team: node.team,
          fixVersions: node.fixVersions ?? [],
          relationDepth: depth + 1
        });
        for (const v of node.fixVersions ?? []) affectedReleases.add(v);
        if (node.team) affectedTeams.add(node.team);
        queue.push({ id: neighborId, depth: depth + 1 });
      }
    }
  }

  const activeIssueCount = downstreamIssues.filter((i) => i.statusCategory !== 'DONE').length;
  const impactLevel =
    activeIssueCount >= 3 || affectedReleases.size >= 2
      ? 'CRITICAL'
      : activeIssueCount >= 1
        ? 'ELEVATED'
        : 'LOW';

  return {
    docId,
    docTitle: docNode.title,
    docType: docNode.type,
    found: true,
    impactLevel,
    activeIssueCount,
    downstreamIssues,
    affectedReleases: [...affectedReleases],
    affectedServices: [...affectedServices],
    affectedTeams: [...affectedTeams]
  };
}

/**
 * Serializes the graph into layout-friendly arrays with computed degree centrality
 * for the Custom UI interactive SVG Blast-Radius Canvas.
 * @param {ReturnType<typeof buildContextGraph>} graph
 */
export function serializeGraphForUi(graph) {
  const nodes = [...graph.nodes.values()].map((node) => {
    const inDeg = graph.incoming.get(node.id)?.length ?? 0;
    const outDeg = graph.outgoing.get(node.id)?.length ?? 0;
    return {
      ...node,
      inDegree: inDeg,
      outDegree: outDeg,
      centrality: inDeg + outDeg
    };
  });

  return {
    nodes,
    edges: graph.edges
  };
}
