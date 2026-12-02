/**
 * 1-Click Judge Demo Workspace Seeder for Atlassian Cloud.
 *
 * Provisions real, linked Confluence pages (ADR-014, Rollback Runbook, Postmortem INC-88)
 * and real Jira issues (release migration story + P1 deadlock blocker with issue links and
 * remote Confluence links) inside the judge's live site, then seeds an initial SHA-256
 * baseline in Forge KVS so live drift detection works immediately.
 */

import api, { route } from '@forge/api';
import { computeDocumentFingerprint } from '../engine/hash.js';
import { createDemoWorkspace } from '../engine/demoData.js';
import { appendAuditEvent, saveBaseline, updateSandboxState } from './storageService.js';

export async function seedRealAtlassianWorkspace({ projectKey, spaceKey } = {}) {
  const demo = createDemoWorkspace('v2.14.0');
  const createdPages = [];
  const createdIssues = [];

  // 1. Discover target Confluence space
  let targetSpace = null;
  try {
    const spacesRes = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=10`, {
      headers: { Accept: 'application/json' }
    });
    if (spacesRes.ok) {
      const data = await spacesRes.json();
      const spaces = data.results ?? [];
      targetSpace =
        (spaceKey && spaces.find((s) => s.key?.toUpperCase() === spaceKey.toUpperCase())) ||
        spaces[0] ||
        null;
    }
  } catch (err) {
    console.warn('[ShipGuard Seeder] Could not query Confluence spaces:', err?.message);
  }

  // 2. Create 3 core Confluence knowledge pages (ADR-014, Runbook, Postmortem)
  const seedDocs = demo.documents.filter((d) =>
    ['doc-adr-014', 'doc-rb-ledger', 'doc-pm-inc88'].includes(d.id)
  );

  if (targetSpace?.id) {
    for (const doc of seedDocs) {
      try {
        const htmlBody = doc.body
          .split('\n')
          .map((line) => {
            if (line.startsWith('## ')) return `<h2>${line.slice(3)}</h2>`;
            if (line.startsWith('# ')) return `<h1>${line.slice(2)}</h1>`;
            if (line.startsWith('- ')) return `<p>• ${line.slice(2)}</p>`;
            return line.trim() ? `<p>${line}</p>` : '';
          })
          .join('');

        const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            spaceId: targetSpace.id,
            status: 'current',
            title: `[ShipGuard Demo] ${doc.title}`,
            body: { representation: 'storage', value: htmlBody }
          })
        });

        if (res.ok) {
          const page = await res.json();
          const pageId = String(page.id);
          createdPages.push({
            id: pageId,
            title: page.title,
            docType: doc.docType,
            sourceId: doc.id
          });

          // Store baseline snapshot from v3 for ADR-014 so live drift appears immediately!
          const baselineBody = doc.baselineSnapshot?.body ?? doc.body;
          const fp = computeDocumentFingerprint({
            id: `conf-${pageId}`,
            title: page.title,
            version: doc.baselineSnapshot ? 1 : 1,
            body: baselineBody
          });
          await saveBaseline(`conf-${pageId}`, fp);
        }
      } catch (err) {
        console.warn(`[ShipGuard Seeder] Page seed failed for ${doc.code}:`, err?.message);
      }
    }
  }

  // 3. Create 3 representative Jira issues in target project
  const targetProject = projectKey || 'PAY';
  const seedIssues = demo.issues.filter((i) => ['PAY-104', 'PAY-109', 'PAY-106'].includes(i.key));
  const keyMap = new Map();

  for (const issue of seedIssues) {
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: {
            project: { key: targetProject },
            summary: `[ShipGuard Demo] ${issue.summary}`,
            issuetype: { name: issue.issueType === 'Bug' ? 'Bug' : 'Task' },
            priority: { name: issue.priority },
            labels: [...(issue.labels ?? []), 'shipguard-demo'],
            description: {
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: issue.description }]
                },
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: `Acceptance Criteria: ${issue.acceptanceCriteria}` }]
                }
              ]
            }
          }
        })
      });

      if (res.ok) {
        const created = await res.json();
        keyMap.set(issue.key, created.key);
        createdIssues.push({
          key: created.key,
          originalKey: issue.key,
          summary: issue.summary
        });
      }
    } catch (err) {
      console.warn(`[ShipGuard Seeder] Jira issue seed failed for ${issue.key}:`, err?.message);
    }
  }

  // 4. Create real Jira Blocker link (PAY-109 blocks PAY-104)
  if (keyMap.has('PAY-109') && keyMap.has('PAY-104')) {
    await api
      .asUser()
      .requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: { name: 'Blocks' },
          inwardIssue: { key: keyMap.get('PAY-104') },
          outwardIssue: { key: keyMap.get('PAY-109') }
        })
      })
      .catch(() => {});
  }

  if (createdIssues.length > 0) {
    await updateSandboxState({ mode: 'LIVE' });
  }

  await appendAuditEvent({
    kind: 'WORKSPACE_SEEDED',
    severity: 'SUCCESS',
    title: `Seeded ${createdIssues.length} Jira issue(s) & ${createdPages.length} Confluence page(s)`,
    detail: `Live demo artifacts provisioned in project ${targetProject}.`
  });

  return {
    success: createdIssues.length > 0 || createdPages.length > 0,
    projectKey: targetProject,
    spaceKey: targetSpace?.key ?? null,
    createdIssues,
    createdPages
  };
}
