import React, { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { callResolver } from '../api/bridge';

interface McpRovoViewProps {
  projectKey: string;
  releaseName: string;
  onActionSideEffect?: () => void;
}

const MCP_TOOLS = [
  {
    key: 'assess-release-confidence',
    verb: 'GET',
    desc: '5-pillar release confidence score, verdict, hard gates, and ranked mitigations.',
    defaultArgs: (projectKey: string, releaseName: string) => ({ projectKey, releaseName })
  },
  {
    key: 'trace-issue-blast-radius',
    verb: 'GET',
    desc: 'Multi-hop Teamwork Graph traversal (depth 1–4) and shortest risk paths.',
    defaultArgs: () => ({ issueKey: 'PAY-104', maxDepth: 3 })
  },
  {
    key: 'check-adr-drift',
    verb: 'GET',
    desc: 'SHA-256 Confluence ADR drift diffs, guardrails, and TF-IDF postmortem echoes.',
    defaultArgs: (projectKey: string) => ({ projectKey, issueKey: 'PAY-104' })
  },
  {
    key: 'create-mitigation-task',
    verb: 'CREATE',
    desc: 'Creates a linked Jira mitigation task with guardrail and outage context.',
    defaultArgs: () => ({
      parentIssueKey: 'PAY-104',
      title: 'Run INC-88 idempotency replay stress test prior to v2.14.0 cutover',
      rationale: 'Flagged by ShipGuard pre-PR MCP check due to INC-88 outage echo.',
      priority: 'High'
    })
  },
  {
    key: 'publish-readiness-report',
    verb: 'CREATE',
    desc: 'Publishes a timestamped Pre-Flight Release Readiness Brief into Confluence.',
    defaultArgs: (projectKey: string, releaseName: string) => ({
      projectKey,
      releaseName,
      spaceKey: 'ARCH'
    })
  }
];

export const McpRovoView: React.FC<McpRovoViewProps> = ({
  projectKey,
  releaseName,
  onActionSideEffect
}) => {
  const [selectedTool, setSelectedTool] = useState(MCP_TOOLS[0].key);
  const [argsJson, setArgsJson] = useState(
    JSON.stringify(MCP_TOOLS[0].defaultArgs(projectKey, releaseName), null, 2)
  );
  const [running, setRunning] = useState(false);
  const [resultJson, setResultJson] = useState<string>('');
  const [copiedConfig, setCopiedConfig] = useState(false);

  const activeTool = MCP_TOOLS.find((t) => t.key === selectedTool) ?? MCP_TOOLS[0];

  const handleSelectTool = (toolKey: string) => {
    setSelectedTool(toolKey);
    const tool = MCP_TOOLS.find((t) => t.key === toolKey) ?? MCP_TOOLS[0];
    setArgsJson(JSON.stringify(tool.defaultArgs(projectKey, releaseName), null, 2));
    setResultJson('');
  };

  const handleRunTool = async () => {
    setRunning(true);
    try {
      const parsed = argsJson.trim() ? JSON.parse(argsJson) : {};
      const res = await callResolver('invokeMcpToolPreview', {
        toolKey: selectedTool,
        args: parsed
      });
      setResultJson(JSON.stringify(res, null, 2));
      if (selectedTool === 'create-mitigation-task' || selectedTool === 'publish-readiness-report') {
        onActionSideEffect?.();
      }
    } catch (err: any) {
      setResultJson(JSON.stringify({ error: err?.message || String(err) }, null, 2));
    } finally {
      setRunning(false);
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        'atlassian-shipguard': {
          command: 'npx',
          args: ['-y', 'mcp-remote', 'https://mcp.atlassian.com/v1/sse']
        }
      }
    },
    null,
    2
  );

  const copySnippet = () => {
    navigator.clipboard?.writeText(mcpSnippet);
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 1800);
  };

  return (
    <div>
      {/* Interactive MCP Tool Console */}
      <div className="split-frame" style={{ gridTemplateColumns: '380px 1fr' }}>
        <div className="split-main" style={{ borderRight: '1px solid var(--border)' }}>
          <div className="pane-toolbar">
            <strong style={{ fontSize: 13 }}>Registered MCP & Rovo actions</strong>
            <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              tag: shipgrd
            </span>
          </div>

          <div>
            {MCP_TOOLS.map((tool) => {
              const active = selectedTool === tool.key;
              return (
                <button
                  key={tool.key}
                  type="button"
                  onClick={() => handleSelectTool(tool.key)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--border-subtle)',
                    borderLeft: `3px solid ${active ? 'var(--accent)' : 'transparent'}`,
                    background: active ? 'var(--accent-tint)' : 'var(--bg-page)',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-primary)' }}>
                      {tool.key}
                    </span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)', fontWeight: 600 }}>
                      {tool.verb}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                    {tool.desc}
                  </div>
                </button>
              );
            })}
          </div>

          <div style={{ padding: 14, background: 'var(--bg-subtle)', flex: 1 }}>
            <div className="block-heading">Arguments (JSON)</div>
            <textarea
              value={argsJson}
              onChange={(e) => setArgsJson(e.target.value)}
              rows={5}
              className="json-input"
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: 10 }}
              disabled={running}
              onClick={handleRunTool}
            >
              <Play size={13} />
              {running ? 'Running…' : `Execute ${activeTool.key}`}
            </button>
          </div>
        </div>

        <div className="split-main">
          <div className="pane-toolbar">
            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
              Response · {activeTool.key}
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              Exposed via <span className="mono">rovo:mcp</span> & <span className="mono">rovo:agent</span>
            </span>
          </div>

          {resultJson ? (
            <pre className="console-pre" style={{ flex: 1, maxHeight: 540 }}>
              {resultJson}
            </pre>
          ) : (
            <div style={{ padding: 36, color: 'var(--ink-muted)', fontSize: 12.5 }}>
              Select a tool on the left and click <strong>Execute {activeTool.key}</strong> to inspect the
              exact JSON payload returned to Rovo agents and external MCP clients.
            </div>
          )}
        </div>
      </div>

      {/* Quiet Reference Strip: Rovo Agent Skill + IDE MCP Config */}
      <div className="grid-2">
        <div className="section-frame" style={{ marginTop: 0 }}>
          <div className="section-head">
            <h3 className="section-title">Rovo agent & skill (`release-readiness-audit`)</h3>
            <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              rovo:agent + rovo:skill
            </span>
          </div>
          <div style={{ padding: 14, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            <p style={{ margin: '0 0 10px' }}>
              <strong>ShipGuard Release Officer</strong> loads{' '}
              <span className="mono">skills/release-readiness-audit/SKILL.md</span> to audit all five release
              pillars using grounded graph data before recommending sign-off.
            </p>
            <div className="block-heading">Conversation starters</div>
            <ul style={{ margin: 0, paddingLeft: 16, lineHeight: 1.7 }}>
              <li>Is our upcoming release safe to ship right now?</li>
              <li>Trace the blast radius and ADR drift for this Jira issue</li>
              <li>Check if any past incident postmortems warn about our current sprint changes</li>
            </ul>
          </div>
        </div>

        <div className="section-frame" style={{ marginTop: 0 }}>
          <div className="section-head">
            <h3 className="section-title">MCP client configuration</h3>
            <button type="button" className="btn btn-sm" onClick={copySnippet}>
              {copiedConfig ? <Check size={12} /> : <Copy size={12} />}
              {copiedConfig ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="console-pre" style={{ maxHeight: 190 }}>
            {mcpSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
};
