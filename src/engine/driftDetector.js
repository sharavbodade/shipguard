/**
 * ShipGuard Contextual ADR Drift, Guardrail Compliance, and Postmortem Echo Engine.
 *
 * Performs deterministic engineering verification rather than opaque LLM guesswork:
 *  1. SHA-256 section-level drift detection against persisted Forge KVS baselines
 *  2. Structured ADR guardrail extraction (MUST / MUST NOT / INVARIANT / SLA / REQUIREMENT)
 *  3. TF-IDF + Service + Domain similarity matching against historical Postmortems
 */

import { computeDocumentFingerprint, normalizeContent } from './hash.js';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'must', 'not',
  'have', 'will', 'are', 'was', 'were', 'been', 'being', 'your', 'our', 'all', 'any',
  'can', 'should', 'using', 'used', 'via', 'per', 'only', 'also', 'than', 'then',
  'after', 'before', 'during', 'under', 'over', 'between', 'across', 'issue', 'page',
  'update', 'change', 'system', 'team', 'release', 'sprint'
]);

const DOMAIN_SIGNAL_TERMS = new Set([
  'idempotency', 'idempotent', 'ledger', 'double-charge', 'replay', 'rollback', 'migration',
  'schema', 'deadlock', 'webhook', 'retry', 'backoff', 'timeout', 'circuit-breaker',
  'cache', 'invalidation', 'auth', 'oauth', 'token', 'rate-limit', 'concurrency',
  'transaction', 'lock', 'checkout', 'payment', 'settlement', 'canary', 'feature-flag',
  'dual-write', 'backfill', 'replication', 'failover', 'latency', 'p99', 'encryption', 'pii'
]);

function tokenize(text) {
  const clean = normalizeContent(text)
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, ' ');
  return clean
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

/**
 * Extracts explicit engineering guardrails from Confluence ADR / RFC text.
 * Matches lines containing MUST NOT, MUST, INVARIANT, SLA, or REQUIREMENT directives.
 * @param {object} doc
 */
export function extractAdrGuardrails(doc) {
  const normalized = normalizeContent(doc.body ?? doc.content ?? '');
  const lines = normalized.split('\n');
  const guardrails = [];
  let idx = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/^[-*•]\s*/, '').trim();
    if (!line || line.startsWith('#')) continue;

    const directiveMatch = line.match(
      /\b(MUST NOT|INVARIANT|MUST|SLA|REQUIREMENT|DEPRECATION)\b\s*:?\s*(.+)/i
    );
    if (!directiveMatch) continue;

    const directive = directiveMatch[1].toUpperCase();
    const ruleText = line;
    const severity =
      directive === 'MUST NOT' || directive === 'INVARIANT'
        ? 'CRITICAL'
        : directive === 'MUST' || directive === 'SLA'
          ? 'HIGH'
          : 'MEDIUM';

    const keywords = [...new Set(tokenize(directiveMatch[2]))].filter(
      (t) => DOMAIN_SIGNAL_TERMS.has(t) || t.length >= 5
    );

    guardrails.push({
      id: `${doc.id}:gr-${++idx}`,
      docId: doc.id,
      docCode: doc.code ?? doc.id,
      docTitle: doc.title,
      directive,
      severity,
      ruleText,
      keywords: keywords.slice(0, 8),
      services: doc.services ?? []
    });
  }

  return guardrails;
}

/**
 * Detects upstream Confluence ADR & Runbook drift by comparing current SHA-256
 * section fingerprints against stored baselines and user acknowledgments.
 *
 * @param {object} workspaceData
 * @param {Record<string, object>} [baselines]
 * @param {Record<string, object>} [acknowledgments]
 */
export function detectAdrDrift(workspaceData, baselines = {}, acknowledgments = {}) {
  const docs = workspaceData.documents ?? [];
  const issues = workspaceData.issues ?? [];
  const driftAlerts = [];
  const fingerprints = {};

  for (const doc of docs) {
    const fp = computeDocumentFingerprint(doc);
    fingerprints[doc.id] = fp;

    const baseline = baselines[doc.id] ?? doc.baselineSnapshot ?? null;
    if (!baseline) continue;

    const baselineFp = baseline.fullHash
      ? baseline
      : computeDocumentFingerprint({
          id: doc.id,
          title: doc.title,
          version: baseline.version ?? Math.max(1, (doc.version ?? 2) - 1),
          body: baseline.body ?? baseline.content ?? ''
        });

    if (baselineFp.fullHash === fp.fullHash) {
      continue;
    }

    const ack = acknowledgments[doc.id];
    const isAcknowledged = Boolean(ack && ack.acknowledgedHash === fp.fullHash);

    // Compute exact section-level diff
    const baseSections = new Map((baselineFp.sections ?? []).map((s) => [s.heading, s]));
    const currSections = new Map((fp.sections ?? []).map((s) => [s.heading, s]));
    const changedSections = [];

    for (const [heading, curr] of currSections.entries()) {
      const prev = baseSections.get(heading);
      if (!prev) {
        changedSections.push({
          heading,
          changeType: 'ADDED',
          previousExcerpt: '',
          currentExcerpt: curr.text.slice(0, 220)
        });
      } else if (prev.hash !== curr.hash) {
        changedSections.push({
          heading,
          changeType: 'MODIFIED',
          previousExcerpt: prev.text.slice(0, 220),
          currentExcerpt: curr.text.slice(0, 220)
        });
      }
    }
    for (const [heading, prev] of baseSections.entries()) {
      if (!currSections.has(heading)) {
        changedSections.push({
          heading,
          changeType: 'REMOVED',
          previousExcerpt: prev.text.slice(0, 220),
          currentExcerpt: ''
        });
      }
    }

    // Identify every Jira issue impacted by this document (direct link or shared service)
    const affectedIssues = issues
      .filter((issue) => {
        const directLink = (issue.linkedDocIds ?? []).includes(doc.id);
        const sharedService = (issue.services ?? issue.components ?? []).some((s) =>
          (doc.services ?? []).map((ds) => ds.toLowerCase()).includes(s.toLowerCase())
        );
        return directLink || sharedService;
      })
      .map((i) => ({
        key: i.key,
        summary: i.summary,
        status: i.status,
        priority: i.priority
      }));

    const severity =
      String(doc.docType).toUpperCase() === 'ADR' && affectedIssues.length > 0
        ? 'CRITICAL'
        : 'HIGH';

    driftAlerts.push({
      id: `drift:${doc.id}:v${fp.version}`,
      docId: doc.id,
      docCode: doc.code ?? doc.id,
      docTitle: doc.title,
      docType: String(doc.docType ?? 'ADR').toUpperCase(),
      previousVersion: baselineFp.version ?? Math.max(1, fp.version - 1),
      currentVersion: fp.version,
      previousHash: baselineFp.shortHash ?? baselineFp.fullHash.slice(0, 12),
      currentHash: fp.shortHash,
      currentFullHash: fp.fullHash,
      updatedAt: doc.updatedAt,
      updatedBy: doc.author ?? 'Architecture Guild',
      severity,
      acknowledged: isAcknowledged,
      acknowledgedBy: ack?.acknowledgedBy ?? null,
      acknowledgedAt: ack?.acknowledgedAt ?? null,
      changedSections,
      affectedIssues,
      summary: `${doc.code ?? doc.title} changed from v${baselineFp.version ?? 1} to v${fp.version} (${changedSections.length} section(s) modified), affecting ${affectedIssues.length} active Jira work item(s).`
    });
  }

  return {
    fingerprints,
    driftAlerts
  };
}

/**
 * Evaluates active Jira issues against extracted ADR guardrails, identifying
 * unverified or conflicting requirements before code ships.
 *
 * @param {object} workspaceData
 * @param {Set<string>} [mitigatedIds]
 */
export function evaluateGuardrailCompliance(workspaceData, mitigatedIds = new Set()) {
  const issues = workspaceData.issues ?? [];
  const adrs = (workspaceData.documents ?? []).filter(
    (d) => String(d.docType ?? '').toUpperCase() === 'ADR'
  );
  const prs = workspaceData.pullRequests ?? [];

  const allGuardrails = adrs.flatMap((adr) => extractAdrGuardrails(adr));
  const findings = [];

  for (const issue of issues) {
    if (['done', 'closed', 'resolved', 'shipped'].includes(String(issue.status ?? '').toLowerCase())) {
      continue;
    }

    const issueServices = new Set((issue.services ?? issue.components ?? []).map((s) => s.toLowerCase()));
    const linkedPrText = prs
      .filter((pr) => (pr.issueKeys ?? []).includes(issue.key))
      .map((pr) => `${pr.title} ${pr.notes ?? ''} ${(pr.changedPaths ?? []).join(' ')}`)
      .join(' ');

    const combinedText = `${issue.summary ?? ''} ${issue.description ?? ''} ${issue.acceptanceCriteria ?? ''} ${(issue.labels ?? []).join(' ')} ${linkedPrText}`.toLowerCase();
    const issueTokens = new Set(tokenize(combinedText));

    for (const gr of allGuardrails) {
      const linkedDirectly = (issue.linkedDocIds ?? []).includes(gr.docId);
      const sharesService = gr.services.some((s) => issueServices.has(s.toLowerCase()));
      if (!linkedDirectly && !sharesService) continue;

      const findingId = `guardrail:${issue.key}:${gr.id}`;
      if (mitigatedIds.has(findingId)) continue;

      const ruleLower = gr.ruleText.toLowerCase();

      // Check 1: Direct conflict on MUST NOT prohibitions (e.g., "MUST NOT bypass", "MUST NOT drop")
      let violated = false;
      let reason = '';

      if (gr.directive === 'MUST NOT') {
        const forbiddenTokens = gr.keywords.filter((kw) => issueTokens.has(kw));
        const explicitlyAvoids =
          combinedText.includes('verified against') ||
          combinedText.includes('compliant with') ||
          combinedText.includes(`satisfies ${gr.docCode.toLowerCase()}`);
        if (forbiddenTokens.length >= 2 && !explicitlyAvoids) {
          violated = true;
          reason = `${issue.key} touches forbidden scope (${forbiddenTokens.slice(0, 3).join(', ')}) covered by ${gr.docCode} without explicit compliance verification.`;
        }
      } else {
        // Check 2: Required invariant/SLA/MUST safeguard missing from acceptance criteria & PR notes
        const requiredSignals = gr.keywords.filter((kw) => DOMAIN_SIGNAL_TERMS.has(kw));
        const targetSignals = requiredSignals.length > 0 ? requiredSignals : gr.keywords.slice(0, 3);
        const matchedSignals = targetSignals.filter((kw) => issueTokens.has(kw));
        const coverageRatio = targetSignals.length > 0 ? matchedSignals.length / targetSignals.length : 1;

        // If the ticket is directly governed by the ADR or modifies its core service, expect guardrail terms in spec/AC
        if (targetSignals.length >= 2 && coverageRatio < 0.5) {
          violated = true;
          const missing = targetSignals.filter((kw) => !issueTokens.has(kw));
          reason = `${issue.key} does not reference required ${gr.directive} safeguard terms (${missing.slice(0, 3).join(', ')}) mandated by ${gr.docCode}.`;
        }
      }

      if (violated) {
        findings.push({
          id: findingId,
          issueKey: issue.key,
          issueSummary: issue.summary,
          docId: gr.docId,
          docCode: gr.docCode,
          docTitle: gr.docTitle,
          directive: gr.directive,
          severity: gr.severity,
          ruleText: gr.ruleText,
          reason
        });
      }
    }
  }

  return {
    totalGuardrailsExtracted: allGuardrails.length,
    guardrails: allGuardrails,
    findings
  };
}

/**
 * Institutional Memory Engine: Matches active issues/releases against historical
 * Confluence Postmortems using TF-IDF cosine similarity + service overlap +
 * domain risk terms, and checks whether preventative safeguards are satisfied.
 *
 * @param {object} workspaceData
 * @param {Set<string>} [mitigatedIds]
 */
export function detectPostmortemEchoes(workspaceData, mitigatedIds = new Set()) {
  const issues = workspaceData.issues ?? [];
  const postmortems = (workspaceData.documents ?? []).filter(
    (d) => String(d.docType ?? '').toUpperCase() === 'POSTMORTEM'
  );

  if (postmortems.length === 0 || issues.length === 0) {
    return [];
  }

  // Build corpus IDF across all issues + postmortems
  const corpusDocs = [
    ...issues.map((i) => tokenize(`${i.summary} ${i.description ?? ''} ${(i.services ?? []).join(' ')} ${(i.labels ?? []).join(' ')}`)),
    ...postmortems.map((p) => tokenize(`${p.title} ${p.body ?? p.content ?? ''} ${(p.services ?? []).join(' ')}`))
  ];
  const docCount = corpusDocs.length;
  const df = new Map();
  for (const tokens of corpusDocs) {
    for (const uniqueToken of new Set(tokens)) {
      df.set(uniqueToken, (df.get(uniqueToken) ?? 0) + 1);
    }
  }

  const toTfIdfVector = (tokens) => {
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const vec = new Map();
    let normSq = 0;
    for (const [t, count] of tf.entries()) {
      const idf = Math.log((docCount + 1) / ((df.get(t) ?? 0) + 1)) + 1;
      const domainBoost = DOMAIN_SIGNAL_TERMS.has(t) ? 1.85 : 1.0;
      const val = (count / Math.max(1, tokens.length)) * idf * domainBoost;
      vec.set(t, val);
      normSq += val * val;
    }
    return { vec, norm: Math.sqrt(normSq) || 1 };
  };

  const cosineSimilarity = (a, b) => {
    let dot = 0;
    const sharedTerms = [];
    for (const [term, valA] of a.vec.entries()) {
      const valB = b.vec.get(term);
      if (valB) {
        dot += valA * valB;
        sharedTerms.push({ term, score: valA * valB });
      }
    }
    sharedTerms.sort((x, y) => y.score - x.score);
    return {
      score: dot / (a.norm * b.norm),
      sharedTerms: sharedTerms.slice(0, 6).map((s) => s.term)
    };
  };

  const pmVectors = postmortems.map((pm) => ({
    pm,
    vector: toTfIdfVector(
      tokenize(`${pm.title} ${pm.body ?? pm.content ?? ''} ${(pm.services ?? []).join(' ')}`)
    ),
    services: new Set((pm.services ?? []).map((s) => s.toLowerCase()))
  }));

  const echoes = [];

  for (const issue of issues) {
    if (['done', 'closed', 'resolved', 'shipped'].includes(String(issue.status ?? '').toLowerCase())) {
      continue;
    }

    const issueText = `${issue.summary ?? ''} ${issue.description ?? ''} ${issue.acceptanceCriteria ?? ''} ${(issue.services ?? issue.components ?? []).join(' ')} ${(issue.labels ?? []).join(' ')}`;
    const issueVector = toTfIdfVector(tokenize(issueText));
    const issueServices = new Set((issue.services ?? issue.components ?? []).map((s) => s.toLowerCase()));

    for (const { pm, vector, services } of pmVectors) {
      const echoId = `echo:${issue.key}:${pm.id}`;
      if (mitigatedIds.has(echoId)) continue;

      const { score: lexicalSim, sharedTerms } = cosineSimilarity(issueVector, vector);
      const sharedServices = [...issueServices].filter((s) => services.has(s));
      const serviceBoost = sharedServices.length > 0 ? 0.32 : 0;
      const directLinkBoost = (issue.linkedDocIds ?? []).includes(pm.id) ? 0.2 : 0;
      const similarity = Math.min(0.99, lexicalSim * 0.95 + serviceBoost + directLinkBoost);

      if (similarity < 0.34) continue;

      // Check whether postmortem preventative safeguards appear satisfied in issue text
      const safeguards = pm.preventativeSafeguards ?? [];
      const lowerIssue = issueText.toLowerCase();
      const missingSafeguards = safeguards.filter((sg) => {
        const sgTokens = tokenize(sg).filter((t) => DOMAIN_SIGNAL_TERMS.has(t) || t.length >= 6);
        if (sgTokens.length === 0) return false;
        const hits = sgTokens.filter((t) => lowerIssue.includes(t));
        return hits.length / sgTokens.length < 0.5;
      });

      echoes.push({
        id: echoId,
        issueKey: issue.key,
        issueSummary: issue.summary,
        postmortemId: pm.id,
        postmortemCode: pm.code ?? pm.id,
        postmortemTitle: pm.title,
        severity: pm.severity ?? 'P1',
        incidentDate: pm.incidentDate ?? pm.updatedAt,
        similarityPercent: Math.round(similarity * 100),
        sharedServices,
        sharedTerms,
        missingSafeguards,
        safeguardVerified: missingSafeguards.length === 0,
        summary: `${issue.key} matches historical ${pm.severity ?? 'P1'} outage ${pm.code ?? pm.title} (${Math.round(similarity * 100)}% similarity via ${sharedServices.join(', ') || sharedTerms.slice(0, 2).join(', ')}).`
      });
    }
  }

  return echoes.sort((a, b) => b.similarityPercent - a.similarityPercent);
}
