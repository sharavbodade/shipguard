/**
 * Forge Key-Value Store (@forge/kvs) persistence layer for ShipGuard.
 * Stores SHA-256 document baselines, drift acknowledgments, mitigation records,
 * sandbox demo overrides, and the live event-driven audit log.
 */

import { kvs } from '@forge/kvs';

const KEYS = {
  BASELINES: 'sg:baselines',
  ACKS: 'sg:acks',
  MITIGATIONS: 'sg:mitigations',
  AUDIT_LOG: 'sg:audit-log',
  SANDBOX_STATE: 'sg:sandbox-state'
};

const MAX_AUDIT_EVENTS = 40;

async function safeGet(key, fallback) {
  try {
    const val = await kvs.get(key);
    return val ?? fallback;
  } catch (err) {
    console.warn(`[ShipGuard KVS] Failed reading ${key}:`, err?.message ?? err);
    return fallback;
  }
}

async function safeSet(key, value) {
  try {
    await kvs.set(key, value);
    return true;
  } catch (err) {
    console.warn(`[ShipGuard KVS] Failed writing ${key}:`, err?.message ?? err);
    return false;
  }
}

export async function getBaselines() {
  return safeGet(KEYS.BASELINES, {});
}

export async function saveBaseline(docId, fingerprint) {
  const current = await getBaselines();
  current[docId] = {
    ...fingerprint,
    savedAt: new Date().toISOString()
  };
  await safeSet(KEYS.BASELINES, current);
  return current[docId];
}

export async function getAcknowledgments() {
  return safeGet(KEYS.ACKS, {});
}

export async function saveAcknowledgment(docId, acknowledgedHash, actor = 'Release Engineer') {
  const acks = await getAcknowledgments();
  acks[docId] = {
    docId,
    acknowledgedHash,
    acknowledgedBy: actor,
    acknowledgedAt: new Date().toISOString()
  };
  await safeSet(KEYS.ACKS, acks);
  return acks[docId];
}

export async function getMitigationState() {
  return safeGet(KEYS.MITIGATIONS, {
    mitigatedIds: [],
    createdTasks: [],
    publishedReports: []
  });
}

export async function recordMitigationTask(record) {
  const state = await getMitigationState();
  if (record.mitigationRefId && !state.mitigatedIds.includes(record.mitigationRefId)) {
    state.mitigatedIds.push(record.mitigationRefId);
  }
  state.createdTasks.unshift({
    ...record,
    createdAt: new Date().toISOString()
  });
  state.createdTasks = state.createdTasks.slice(0, 25);
  await safeSet(KEYS.MITIGATIONS, state);
  return state;
}

export async function recordPublishedReport(report) {
  const state = await getMitigationState();
  state.publishedReports.unshift({
    ...report,
    publishedAt: new Date().toISOString()
  });
  state.publishedReports = state.publishedReports.slice(0, 15);
  await safeSet(KEYS.MITIGATIONS, state);
  return state;
}

export async function getAuditLog() {
  return safeGet(KEYS.AUDIT_LOG, []);
}

export async function appendAuditEvent(event) {
  const log = await getAuditLog();
  const entry = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...event
  };
  const updated = [entry, ...log].slice(0, MAX_AUDIT_EVENTS);
  await safeSet(KEYS.AUDIT_LOG, updated);
  return entry;
}

export async function getSandboxState() {
  return safeGet(KEYS.SANDBOX_STATE, {
    mode: 'AUTO', // 'AUTO' | 'SANDBOX' | 'LIVE'
    releaseName: 'v2.14.0',
    resolvedBlockers: [],
    simulatedEdits: 0,
    customDocs: null
  });
}

export async function updateSandboxState(patch) {
  const current = await getSandboxState();
  const next = { ...current, ...patch };
  await safeSet(KEYS.SANDBOX_STATE, next);
  return next;
}

export async function resetSandboxState() {
  await safeSet(KEYS.ACKS, {});
  await safeSet(KEYS.MITIGATIONS, {
    mitigatedIds: [],
    createdTasks: [],
    publishedReports: []
  });
  await safeSet(KEYS.SANDBOX_STATE, {
    mode: 'AUTO',
    releaseName: 'v2.14.0',
    resolvedBlockers: [],
    simulatedEdits: 0,
    customDocs: null
  });
  await appendAuditEvent({
    kind: 'SANDBOX_RESET',
    severity: 'INFO',
    title: 'Sandbox scenario reset to baseline state',
    detail: 'Cleared acknowledgments, simulated ADR edits, and mitigation overrides.'
  });
  return true;
}
