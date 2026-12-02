/**
 * Live Forge Event Trigger Handler (`shipguard-context-trigger`).
 *
 * Subscribes to:
 *  - avi:confluence:updated:page  -> Recomputes SHA-256 section fingerprint and fires
 *                                    real-time Drift Alerts when ADRs/Runbooks change.
 *  - avi:jira:updated:issue       -> Logs blocker/status/fixVersion state changes.
 *  - avi:jira:created:issue       -> Indexes newly created release work items.
 */

import { computeDocumentFingerprint } from '../engine/hash.js';
import { fetchSingleConfluencePage } from '../services/atlassianClient.js';
import { appendAuditEvent, getBaselines, saveBaseline } from '../services/storageService.js';

export async function handleProductEvent(event, context) {
  const eventType = event?.eventType ?? 'unknown';
  console.log(`[ShipGuard Trigger] Received ${eventType}`, {
    installContext: context?.installContext
  });

  if (eventType === 'avi:confluence:updated:page') {
    const pageId = event?.content?.id ?? event?.page?.id;
    if (!pageId) return { handled: false, reason: 'Missing page ID in event payload' };

    try {
      const page = await fetchSingleConfluencePage(pageId, true);
      const currentFp = computeDocumentFingerprint(page);
      const baselines = await getBaselines();
      const prevFp = baselines[page.id];

      if (!prevFp) {
        await saveBaseline(page.id, currentFp);
        await appendAuditEvent({
          kind: 'BASELINE_CAPTURED',
          severity: 'INFO',
          docId: page.id,
          title: `Captured baseline SHA-256 for ${page.code}`,
          detail: `${page.title} (v${page.version}, hash ${currentFp.shortHash})`
        });
        return { handled: true, driftDetected: false, hash: currentFp.shortHash };
      }

      if (prevFp.fullHash !== currentFp.fullHash) {
        await appendAuditEvent({
          kind: 'LIVE_ADR_DRIFT',
          severity: 'CRITICAL',
          docId: page.id,
          title: `Live Context Drift detected on ${page.code} (v${page.version})`,
          detail: `Hash mutated ${prevFp.shortHash} -> ${currentFp.shortHash} on "${page.title}". Downstream release confidence recomputation required.`
        });
        return {
          handled: true,
          driftDetected: true,
          previousHash: prevFp.shortHash,
          currentHash: currentFp.shortHash
        };
      }

      return { handled: true, driftDetected: false, hash: currentFp.shortHash };
    } catch (err) {
      console.error('[ShipGuard Trigger] Confluence drift check error:', err?.message ?? err);
      return { handled: false, error: err?.message };
    }
  }

  if (eventType === 'avi:jira:updated:issue' || eventType === 'avi:jira:created:issue') {
    const issueKey = event?.issue?.key ?? 'UNKNOWN';
    const summary = event?.issue?.fields?.summary ?? '';
    const changedFields = (event?.changelog?.items ?? []).map((i) => i.field).filter(Boolean);

    await appendAuditEvent({
      kind: eventType === 'avi:jira:created:issue' ? 'JIRA_CREATED' : 'JIRA_UPDATED',
      severity: changedFields.includes('status') || changedFields.includes('priority') ? 'WARN' : 'INFO',
      issueKey,
      title: `${issueKey} ${eventType === 'avi:jira:created:issue' ? 'added to' : 'updated in'} context graph`,
      detail:
        changedFields.length > 0
          ? `Changed fields: ${changedFields.join(', ')} — ${summary}`
          : summary || 'Issue context refreshed.'
    });

    return { handled: true, issueKey, changedFields };
  }

  return { handled: false, eventType };
}
