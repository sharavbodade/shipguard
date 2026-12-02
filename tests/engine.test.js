import test from 'node:test';
import assert from 'node:assert/strict';

import { computeDocumentFingerprint, normalizeContent, sha256 } from '../src/engine/hash.js';
import {
  buildContextGraph,
  detectDependencyCycles,
  traceBlastRadius,
  traceDocumentImpact
} from '../src/engine/blastRadius.js';
import {
  detectAdrDrift,
  detectPostmortemEchoes,
  extractAdrGuardrails
} from '../src/engine/driftDetector.js';
import {
  assessReleaseConfidence,
  generateConfluenceReportMarkdown,
  generateConfluenceStorageHtml
} from '../src/engine/confidenceScorer.js';
import { applySimulatedAdrEdit, createDemoWorkspace } from '../src/engine/demoData.js';

test('SHA-256 matches official NIST test vectors', () => {
  assert.equal(
    sha256(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    sha256('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(
    sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'
  );
});

test('Document fingerprinting ignores harmless HTML formatting but catches semantic section edits', () => {
  const htmlDoc = {
    id: 'doc-1',
    title: 'ADR-001',
    version: 1,
    body: '<h2>Guardrails</h2><p>MUST: Enforce idempotency keys.</p>'
  };
  const mdDoc = {
    id: 'doc-1',
    title: 'ADR-001',
    version: 1,
    body: '## Guardrails\nMUST: Enforce idempotency keys.'
  };
  const fpA = computeDocumentFingerprint(htmlDoc);
  const fpB = computeDocumentFingerprint(mdDoc);
  assert.equal(fpA.fullHash, fpB.fullHash);
  assert.equal(fpA.sections.length, 1);
  assert.equal(fpA.sections[0].heading, 'Guardrails');

  const edited = { ...mdDoc, version: 2, body: '## Guardrails\nMUST: Enforce 72h idempotency keys.' };
  const fpC = computeDocumentFingerprint(edited);
  assert.notEqual(fpA.fullHash, fpC.fullHash);
  assert.equal(normalizeContent('<p>Hello &amp; World</p>'), 'Hello & World');
});

test('Multi-hop blast radius traces cross-team risk paths and detects dependency cycles', () => {
  const ws = createDemoWorkspace('v2.14.0');
  const graph = buildContextGraph(ws);

  const trace = traceBlastRadius(graph, 'PAY-104', {
    maxDepth: 3,
    driftDocIds: new Set(['doc-adr-014'])
  });
  assert.equal(trace.found, true);
  assert.ok(trace.blastRadiusScore >= 60, `Expected elevated/critical blast radius, got ${trace.blastRadiusScore}`);
  assert.ok(trace.impactedServices.includes('checkout-ledger'));
  assert.ok(trace.impactedTeams.length >= 2);
  assert.ok(trace.unresolvedBlockers.some((b) => b.key === 'PAY-109'));
  assert.ok(trace.shortestRiskPaths.length >= 2);

  // Reverse document impact for Confluence Macro
  const adrImpact = traceDocumentImpact(graph, 'doc-adr-014');
  assert.equal(adrImpact.found, true);
  assert.ok(adrImpact.downstreamIssues.some((i) => i.key === 'PAY-104'));
  assert.ok(adrImpact.affectedReleases.includes('v2.14.0'));

  // Explicit cycle detection verification
  const cyclicWs = createDemoWorkspace('v2.14.0');
  cyclicWs.issues[0].blocks.push('PAY-109'); // PAY-104 -> PAY-109 -> PAY-104
  const cyclicGraph = buildContextGraph(cyclicWs);
  const cycles = detectDependencyCycles(cyclicGraph);
  assert.ok(cycles.length >= 1, 'Expected circular dependency to be detected');
});

test('ADR drift detection, guardrail extraction, and TF-IDF postmortem echo matching work accurately', () => {
  const ws = createDemoWorkspace('v2.14.0');

  const adr014 = ws.documents.find((d) => d.id === 'doc-adr-014');
  const guardrails = extractAdrGuardrails(adr014);
  assert.ok(guardrails.length >= 4, `Expected >=4 guardrails extracted, got ${guardrails.length}`);
  assert.ok(guardrails.some((g) => g.directive === 'MUST NOT' && g.severity === 'CRITICAL'));

  const { driftAlerts } = detectAdrDrift(ws);
  assert.equal(driftAlerts.length, 1);
  assert.equal(driftAlerts[0].docCode, 'ADR-014');
  assert.equal(driftAlerts[0].acknowledged, false);
  assert.ok(driftAlerts[0].changedSections.length >= 2);

  // Acknowledging exact hash clears unacknowledged status
  const { driftAlerts: acked } = detectAdrDrift(ws, {}, {
    'doc-adr-014': {
      acknowledgedHash: driftAlerts[0].currentFullHash,
      acknowledgedBy: 'Test Lead',
      acknowledgedAt: '2026-12-02T11:00:00Z'
    }
  });
  assert.equal(acked[0].acknowledged, true);

  // Postmortem echo matcher catches INC-88 double-charge outage echo on PAY-104
  const echoes = detectPostmortemEchoes(ws);
  assert.ok(
    echoes.some((e) => e.issueKey === 'PAY-104' && e.postmortemCode === 'INC-88'),
    'Expected PAY-104 to echo historical P1 outage INC-88'
  );
});

test('5-pillar confidence scorer distinguishes HOLD_RELEASE (v2.14.0) vs SHIP_READY (v2.13.2) and lifts score upon mitigation', () => {
  const riskyWs = createDemoWorkspace('v2.14.0');
  const riskyAssessment = assessReleaseConfidence(riskyWs, { releaseName: 'v2.14.0' });

  assert.equal(riskyAssessment.verdict, 'HOLD_RELEASE');
  assert.ok(riskyAssessment.overallScore <= 54, `Expected hard-gated score <=54, got ${riskyAssessment.overallScore}`);
  assert.equal(riskyAssessment.pillars.length, 5);
  assert.ok(riskyAssessment.mitigations.length >= 3);

  // Healthy comparison release v2.13.2 should score SHIP_READY >= 80
  const healthyWs = createDemoWorkspace('v2.13.2');
  const healthyAssessment = assessReleaseConfidence(healthyWs, { releaseName: 'v2.13.2' });
  assert.equal(healthyAssessment.verdict, 'SHIP_READY');
  assert.ok(healthyAssessment.overallScore >= 80, `Expected healthy score >=80, got ${healthyAssessment.overallScore}`);

  // Resolving blocker + acknowledging ADR drift + mitigating echoes lifts v2.14.0 into SHIP_READY!
  const mitigatedWs = createDemoWorkspace('v2.14.0');
  mitigatedWs.issues = mitigatedWs.issues.map((i) =>
    i.key === 'PAY-109' ? { ...i, status: 'Done', statusCategory: 'DONE' } : i
  );
  // Link runbook to PAY-106 too
  mitigatedWs.issues = mitigatedWs.issues.map((i) =>
    i.key === 'PAY-106' ? { ...i, linkedDocIds: [...i.linkedDocIds, 'doc-rb-ledger'] } : i
  );
  const adrDrift = riskyAssessment.driftAlerts[0];
  const allFindingIds = [
    ...riskyAssessment.guardrailFindings.map((f) => f.id),
    ...riskyAssessment.postmortemEchoes.map((e) => e.id)
  ];

  const afterMitigation = assessReleaseConfidence(mitigatedWs, {
    releaseName: 'v2.14.0',
    acknowledgments: {
      'doc-adr-014': {
        acknowledgedHash: adrDrift.currentFullHash,
        acknowledgedBy: 'Release Lead',
        acknowledgedAt: '2026-12-02T12:00:00Z'
      }
    },
    mitigatedIds: allFindingIds
  });

  assert.ok(
    afterMitigation.overallScore > riskyAssessment.overallScore + 25,
    `Expected significant score lift (${riskyAssessment.overallScore} -> ${afterMitigation.overallScore})`
  );
  assert.equal(afterMitigation.verdict, 'SHIP_READY');

  // Simulated upstream ADR edit immediately re-triggers drift even after previous ack!
  const editedWs = applySimulatedAdrEdit(mitigatedWs, 'doc-adr-014');
  const afterEdit = assessReleaseConfidence(editedWs, {
    releaseName: 'v2.14.0',
    acknowledgments: {
      'doc-adr-014': {
        acknowledgedHash: adrDrift.currentFullHash,
        acknowledgedBy: 'Release Lead',
        acknowledgedAt: '2026-12-02T12:00:00Z'
      }
    }
  });
  assert.equal(afterEdit.summaryMetrics.unacknowledgedDrifts, 1);
  assert.ok(afterEdit.overallScore < afterMitigation.overallScore);
});

test('Confluence Storage XHTML and Markdown Readiness Brief generators output structured reports', () => {
  const ws = createDemoWorkspace('v2.14.0');
  const assessment = assessReleaseConfidence(ws, { releaseName: 'v2.14.0' });

  const html = generateConfluenceStorageHtml(assessment);
  assert.ok(html.includes('ac:structured-macro'));
  assert.ok(html.includes('ShipGuard Pre-Flight Release Readiness Brief'));
  assert.ok(html.includes(assessment.verdict));

  const md = generateConfluenceReportMarkdown(assessment);
  assert.ok(md.includes('# ShipGuard Pre-Flight Readiness Brief'));
  assert.ok(md.includes('5-Pillar Breakdown'));
});
