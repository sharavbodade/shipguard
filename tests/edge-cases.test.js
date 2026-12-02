import test from 'node:test';
import assert from 'node:assert/strict';

import { buildContextGraph, detectDependencyCycles, traceBlastRadius } from '../src/engine/blastRadius.js';
import { assessReleaseConfidence } from '../src/engine/confidenceScorer.js';
import { applySimulatedAdrEdit, createDemoWorkspace } from '../src/engine/demoData.js';
import { extractAdrGuardrails } from '../src/engine/driftDetector.js';

test('Empty workspace returns safe default SHIP_READY score without crashing', () => {
  const emptyWs = {
    projectKey: 'EMPTY',
    releaseName: 'v0.1.0',
    issues: [],
    documents: [],
    pullRequests: [],
    teamworkGraphRelations: []
  };

  const result = assessReleaseConfidence(emptyWs, { releaseName: 'v0.1.0' });
  assert.equal(result.overallScore, 100);
  assert.equal(result.verdict, 'SHIP_READY');
  assert.equal(result.driftAlerts.length, 0);
  assert.equal(result.mitigations.length, 0);
});

test('3-node circular dependency is caught and caps overall confidence below 50', () => {
  const ws = {
    projectKey: 'CYC',
    releaseName: 'v1.0.0',
    issues: [
      { key: 'CYC-1', summary: 'Service A', status: 'In Progress', priority: 'High', fixVersions: ['v1.0.0'], blocks: ['CYC-2'] },
      { key: 'CYC-2', summary: 'Service B', status: 'In Progress', priority: 'High', fixVersions: ['v1.0.0'], blocks: ['CYC-3'] },
      { key: 'CYC-3', summary: 'Service C', status: 'In Progress', priority: 'High', fixVersions: ['v1.0.0'], blocks: ['CYC-1'] }
    ],
    documents: [],
    pullRequests: []
  };

  const graph = buildContextGraph(ws);
  const cycles = detectDependencyCycles(graph);
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0].length, 4); // A -> B -> C -> A

  const assessment = assessReleaseConfidence(ws, { releaseName: 'v1.0.0' });
  assert.equal(assessment.verdict, 'HOLD_RELEASE');
  assert.ok(assessment.overallScore <= 49);
  assert.ok(assessment.hardGates.some((g) => g.toLowerCase().includes('cycle')));
});

test('Unknown issue key blast-radius lookup fails gracefully with found=false', () => {
  const ws = createDemoWorkspace('v2.14.0');
  const graph = buildContextGraph(ws);
  const trace = traceBlastRadius(graph, 'NOPE-999', { maxDepth: 2 });
  assert.equal(trace.found, false);
  assert.equal(trace.blastRadiusScore, 0);
  assert.equal(trace.tier, 'CONTAINED');
});

test('applySimulatedAdrEdit increments version and adds new MUST / MUST NOT guardrails', () => {
  const ws = createDemoWorkspace('v2.14.0');
  const beforeDoc = ws.documents.find((d) => d.id === 'doc-adr-014');
  const beforeCount = extractAdrGuardrails(beforeDoc).length;

  const mutated = applySimulatedAdrEdit(ws, 'doc-adr-014');
  const afterDoc = mutated.documents.find((d) => d.id === 'doc-adr-014');
  const afterCount = extractAdrGuardrails(afterDoc).length;

  assert.equal(afterDoc.version, beforeDoc.version + 1);
  assert.ok(afterCount >= beforeCount + 2, `Expected >=2 added guardrails (${beforeCount} -> ${afterCount})`);
});
