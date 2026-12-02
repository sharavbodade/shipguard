import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface ReportModalProps {
  report: any | null;
  onClose: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({ report, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!report) return null;

  const handleCopy = () => {
    navigator.clipboard?.writeText(report.markdownSummary || '');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="section-head" style={{ background: 'var(--bg-page)' }}>
          <h3 className="section-title">Pre-flight readiness brief</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn btn-sm" onClick={handleCopy}>
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy markdown'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close">
              <X size={14} />
            </button>
          </div>
        </div>
        <div style={{ padding: '10px 16px', fontSize: 12, color: 'var(--ink-secondary)', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-subtle)' }}>
          {report.title} · Space <span className="mono">{report.spaceKey}</span> ({report.mode})
        </div>
        <pre className="console-pre" style={{ flex: 1, maxHeight: '65vh' }}>
          {report.markdownSummary}
        </pre>
      </div>
    </div>
  );
};
