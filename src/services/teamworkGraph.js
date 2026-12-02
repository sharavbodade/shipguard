/**
 * Atlassian Teamwork Graph API integration via Forge `@forge/api`.
 *
 * Uses typed GraphQL curated queries through `api.asUser().requestTeamworkGraph(...)`
 * to enrich ShipGuard's cross-product context graph with Jira work items, linked
 * Confluence pages, and development PR signals, with graceful degradation if a
 * test site does not yet have Teamwork Graph populated.
 */

import api from '@forge/api';

const CURATED_USER_WORK_QUERY = `
  query shipguard_assignedWork($userId: ID!) {
    atlassianUserAssignedJiraWorkItems(userId: $userId, first: 25) {
      edges {
        node {
          ... on JiraWorkItem {
            id
            title
            status
          }
        }
      }
    }
  }
`;

const CURATED_COLLABORATED_PAGES_QUERY = `
  query shipguard_recentPages($userId: ID!) {
    atlassianUserCreatedConfluencePages(userId: $userId, first: 25) {
      edges {
        node {
          ... on ConfluencePage {
            id
            title
          }
        }
      }
    }
  }
`;

/**
 * Fetches cross-product context edges from Atlassian Teamwork Graph when running
 * in an authenticated user context.
 *
 * @param {{ accountId?: string, cloudId?: string, issues?: any[], documents?: any[] }} params
 */
export async function queryTeamworkGraphContext({ accountId, cloudId, issues = [], documents = [] }) {
  const telemetry = {
    provider: 'Atlassian Teamwork Graph API',
    executedAt: new Date().toISOString(),
    queriesAttempted: ['shipguard_assignedWork', 'shipguard_recentPages'],
    status: 'UNAVAILABLE',
    nodesDiscovered: 0,
    relationsDiscovered: 0,
    fallbackReason: null
  };

  const relations = [];

  if (!accountId || typeof api?.asUser !== 'function') {
    telemetry.status = 'APP_CONTEXT_FALLBACK';
    telemetry.fallbackReason = 'No user accountId available; synthesized graph from Jira & Confluence APIs.';
    return { relations, telemetry };
  }

  const userAri = accountId.startsWith('ari:')
    ? accountId
    : `ari:cloud:identity::user/${accountId}`;

  try {
    const userClient = api.asUser();
    if (typeof userClient?.requestTeamworkGraph !== 'function') {
      telemetry.status = 'SDK_FALLBACK';
      telemetry.fallbackReason = 'requestTeamworkGraph not exposed in current runtime; using REST graph synthesis.';
      return { relations, telemetry };
    }

    const [workRes, pageRes] = await Promise.allSettled([
      userClient.requestTeamworkGraph(CURATED_USER_WORK_QUERY, { userId: userAri }),
      userClient.requestTeamworkGraph(CURATED_COLLABORATED_PAGES_QUERY, { userId: userAri })
    ]);

    const workNodes = [];
    const pageNodes = [];

    if (workRes.status === 'fulfilled') {
      const payload = typeof workRes.value?.json === 'function' ? await workRes.value.json() : workRes.value;
      const edges = payload?.data?.atlassianUserAssignedJiraWorkItems?.edges ?? [];
      for (const edge of edges) {
        if (edge?.node) workNodes.push(edge.node);
      }
    }

    if (pageRes.status === 'fulfilled') {
      const payload = typeof pageRes.value?.json === 'function' ? await pageRes.value.json() : pageRes.value;
      const edges = payload?.data?.atlassianUserCreatedConfluencePages?.edges ?? [];
      for (const edge of edges) {
        if (edge?.node) pageNodes.push(edge.node);
      }
    }

    // Correlate discovered Teamwork Graph nodes with active workspace issues & docs
    const docByTitle = new Map(documents.map((d) => [String(d.title ?? '').toLowerCase(), d]));
    const issueByTitle = new Map(issues.map((i) => [String(i.summary ?? '').toLowerCase(), i]));

    for (const wn of workNodes) {
      const matchedIssue = issueByTitle.get(String(wn.title ?? '').toLowerCase());
      if (!matchedIssue) continue;
      for (const pn of pageNodes) {
        const matchedDoc = docByTitle.get(String(pn.title ?? '').toLowerCase());
        if (!matchedDoc) continue;
        relations.push({
          source: matchedIssue.key,
          target: matchedDoc.id,
          type: String(matchedDoc.docType).toUpperCase() === 'RUNBOOK' ? 'HAS_RUNBOOK' : 'GOVERNED_BY_ADR',
          label: 'Teamwork Graph: Collaborator Context Link'
        });
      }
    }

    telemetry.status = workNodes.length + pageNodes.length > 0 ? 'LIVE_CONNECTED' : 'CONNECTED_EMPTY';
    telemetry.nodesDiscovered = workNodes.length + pageNodes.length;
    telemetry.relationsDiscovered = relations.length;
    telemetry.cloudId = cloudId ?? null;
  } catch (err) {
    telemetry.status = 'FALLBACK_ACTIVE';
    telemetry.fallbackReason = err?.message ?? 'Teamwork Graph scope/endpoint unavailable on site.';
    console.info('[ShipGuard TeamworkGraph] Graceful fallback active:', telemetry.fallbackReason);
  }

  return { relations, telemetry };
}
