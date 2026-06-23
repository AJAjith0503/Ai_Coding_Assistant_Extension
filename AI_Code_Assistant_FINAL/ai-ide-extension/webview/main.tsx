import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";

declare const acquireVsCodeApi: any;
const vscode = acquireVsCodeApi();

// ─── SVG Icons (replaces emojis for a polished look) ─────────────────────────
const Icon = ({ name, size = 14, color = 'currentColor' }: { name: string; size?: number; color?: string }) => {
  const icons: Record<string, string> = {
    helix:    'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zm0 3c1.7 0 3.2.7 4.2 1.8L7.8 15.2C6.7 14.2 6 12.7 6 11c0-3.3 2.7-6 6-6zm0 14c-1.7 0-3.2-.7-4.2-1.8l8.4-8.4C17.3 9.8 18 11.3 18 13c0 3.3-2.7 6-6 6z',
    chat:     'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z',
    terminal: 'M4 17l6-5-6-5M12 19h8',
    zap:      'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
    undo:     'M3 7v6h6M3 13a9 9 0 11.7-4',
    redo:     'M21 7v6h-6M21 13a9 9 0 10-.7-4',
    x:        'M18 6L6 18M6 6l12 12',
    check:    'M20 6L9 17l-5-5',
    circle:   'M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0',
    send:     'M22 2L11 13M22 2l-7 20-4-9-9-4z',
    play:     'M5 3l14 9-14 9z',
    loader:   'M12 2v4m0 12v4m-7.07-2.93l2.83-2.83m8.49-8.49l2.83-2.83M2 12h4m12 0h4m-2.93 7.07l-2.83-2.83M7.76 7.76L4.93 4.93',
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}>
      <path d={icons[name] || icons.helix} />
    </svg>
  );
};

// ─── Types ────────────────────────────────────────────────────────────────────
type LogEntry = { text: string; level: 'info' | 'success' | 'error' | 'warn' | 'agent' };
type PatchFile = { path: string; content: string; isModification?: boolean; originalContent?: string | null };
type PatchStatus = 'pending' | 'accepted' | 'rejected';
type ReviewData = { file: string; verdict: string; issues: string[]; summary: string };
type TestData   = { passed: number; failed: number; total: number; failures: string[] };
type PlanStep   = { action: string; status?: 'idle' | 'running' | 'success' | 'failed'; parameters?: { path?: string; cmd?: string } };
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type ChatBubble  = ChatMessage & { id: number };

// ─── Log Classification ────────────────────────────────────────────────────────
function classifyLog(text: string): LogEntry['level'] {
  if (text.includes('❌') || text.includes('FATAL') || text.includes('ERROR') || text.includes('failed')) return 'error';
  if (text.includes('✅') || text.includes('✔') || text.includes('🎉') || text.includes('success'))   return 'success';
  if (text.includes('⚠') || text.includes('warning'))                                                 return 'warn';
  if (text.includes('🧠') || text.includes('🔍') || text.includes('🔎') || text.includes('Checking'))   return 'agent';
  return 'info';
}

const LOG_COLORS: Record<LogEntry['level'], string> = {
  info:    '#8b949e',
  success: '#3fb950',
  error:   '#f85149',
  warn:    '#d29922',
  agent:   '#58a6ff',
};

// ─── Simple Markdown & Code Block Parser ──────────────────────────────────────
function renderMarkdown(text: string) {
  if (!text) return null;
  const parts = text.split(/(```[\s\S]*?```)/g);

  return parts.map((part, index) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const match = part.match(/```(\w*)\n([\s\S]*?)```/);
      const lang = match ? match[1] : 'code';
      const code = match ? match[2] : part.slice(3, -3);

      return (
        <div key={index} style={{ margin: '10px 0', border: '1px solid #30363d', borderRadius: 6, overflow: 'hidden', background: '#0d1117' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', background: '#161b22', borderBottom: '1px solid #30363d', fontSize: 10, fontFamily: 'sans-serif', color: '#8b949e', textTransform: 'uppercase' }}>
            <span>{lang || 'code'}</span>
            <button
              onClick={() => navigator.clipboard.writeText(code)}
              style={{ background: 'transparent', color: '#58a6ff', border: 'none', cursor: 'pointer', fontSize: 10, fontWeight: 'bold' }}>
              Copy
            </button>
          </div>
          <pre style={{ margin: 0, padding: 12, overflowX: 'auto', fontSize: 11, fontFamily: 'Consolas, monospace', color: '#c9d1d9', lineHeight: 1.4 }}>
            <code>{code}</code>
          </pre>
        </div>
      );
    }

    // Inline formatting: Bold, backticks, lines
    const lines = part.split('\n').map((line, lIdx) => {
      let content: React.ReactNode = line;
      
      // Headers
      if (line.startsWith('### ')) {
        return <h4 key={lIdx} style={{ color: '#58a6ff', margin: '8px 0 4px', fontSize: 13 }}>{line.slice(4)}</h4>;
      }
      if (line.startsWith('## ')) {
        return <h3 key={lIdx} style={{ color: '#58a6ff', margin: '12px 0 6px', fontSize: 14 }}>{line.slice(3)}</h3>;
      }
      if (line.startsWith('# ')) {
        return <h2 key={lIdx} style={{ color: '#58a6ff', margin: '16px 0 8px', fontSize: 16 }}>{line.slice(2)}</h2>;
      }
      
      // Bullets
      if (line.startsWith('- ') || line.startsWith('* ')) {
        return <li key={lIdx} style={{ margin: '3px 0 3px 12px', fontSize: 12, color: '#c9d1d9' }}>{line.slice(2)}</li>;
      }

      return <p key={lIdx} style={{ margin: '0 0 4px 0', fontSize: 12, color: '#c9d1d9', lineHeight: 1.5 }}>{content}</p>;
    });

    return <div key={index}>{lines}</div>;
  });
}

// ─── Line-by-Line Diff Generator ──────────────────────────────────────────────
function DiffViewer({ original, modified }: { original: string | null | undefined, modified: string }) {
  const origLines = (original || '').split('\n');
  const modLines = modified.split('\n');
  const renderedDiff: React.ReactNode[] = [];

  // Simple line-by-line diff mapping
  let oIdx = 0, mIdx = 0;
  while (oIdx < origLines.length || mIdx < modLines.length) {
    const origLine = origLines[oIdx];
    const modLine = modLines[mIdx];

    if (origLine === modLine) {
      if (origLine !== undefined) {
        renderedDiff.push(
          <div key={`eq-${oIdx}-${mIdx}`} style={{ display: 'flex', fontSize: 11, fontFamily: 'monospace', padding: '1px 8px', color: '#8b949e' }}>
            <span style={{ width: 20, minWidth: 20, userSelect: 'none', opacity: 0.3 }}>{oIdx + 1}</span>
            <span style={{ marginLeft: 8, whiteSpace: 'pre-wrap' }}>{origLine}</span>
          </div>
        );
      }
      oIdx++;
      mIdx++;
    } else {
      // Show deletion if original line is not in modified sequence
      if (origLine !== undefined && !modLines.slice(mIdx, mIdx + 5).includes(origLine)) {
        renderedDiff.push(
          <div key={`del-${oIdx}`} style={{ display: 'flex', background: 'rgba(248,81,73,0.15)', fontSize: 11, fontFamily: 'monospace', padding: '1px 8px', color: '#ff7b72' }}>
            <span style={{ width: 20, minWidth: 20, userSelect: 'none', color: '#da3633' }}>-</span>
            <span style={{ marginLeft: 8, whiteSpace: 'pre-wrap' }}>{origLine}</span>
          </div>
        );
        oIdx++;
      } else if (modLine !== undefined) {
        // Show addition
        renderedDiff.push(
          <div key={`add-${mIdx}`} style={{ display: 'flex', background: 'rgba(63,185,80,0.15)', fontSize: 11, fontFamily: 'monospace', padding: '1px 8px', color: '#7ee787' }}>
            <span style={{ width: 20, minWidth: 20, userSelect: 'none', color: '#238636' }}>+</span>
            <span style={{ marginLeft: 8, whiteSpace: 'pre-wrap' }}>{modLine}</span>
          </div>
        );
        mIdx++;
      } else {
        oIdx++;
        mIdx++;
      }
    }
  }

  return (
    <div style={{ background: '#090d13', padding: '6px 0', maxHeight: 200, overflowY: 'auto', borderTop: '1px solid #30363d' }}>
      {renderedDiff}
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function PlanCard({ steps }: { steps: PlanStep[] }) {
  return (
    <div style={{ background: 'rgba(22,27,34,0.9)', border: '1px solid #30363d', borderRadius: 8, padding: 12, marginBottom: 10 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: '#58a6ff', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        📋 Execution Stages
      </div>
      {steps.map((s, i) => {
        const isFile = s.action === 'create_file' || s.action === 'modify_file';
        const label  = s.parameters?.path ?? s.parameters?.cmd ?? s.action;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid #21262d' }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: isFile ? '#2ea44f' : '#db6d28' }} />
            <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#c9d1d9', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {label}
            </span>
            <span style={{ fontSize: 9, color: '#8b949e', background: '#30363d', padding: '1px 6px', borderRadius: 4 }}>
              {s.action.replace('_', ' ')}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function PatchCard({ file, onAccept, onReject, status }: {
  file: PatchFile; status: PatchStatus;
  onAccept: () => void; onReject: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const borderColor = status === 'accepted' ? '#2ea44f' : status === 'rejected' ? '#da3633' : '#30363d';
  const badge = status === 'accepted' ? { text: '✓ Accepted', color: '#2ea44f' }
              : status === 'rejected' ? { text: '✗ Rejected', color: '#da3633' }
              : { text: '● Pending Approval', color: '#db6d28' };

  return (
    <div style={{ border: `1px solid ${borderColor}`, borderRadius: 8, overflow: 'hidden', marginBottom: 8, background: '#161b22', transition: 'border-color 0.2s' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#21262d', cursor: 'pointer' }}
        onClick={() => setExpanded(e => !e)}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 10, background: file.isModification ? 'rgba(219,109,40,0.15)' : 'rgba(46,164,79,0.15)',
            color: file.isModification ? '#db6d28' : '#2ea44f', padding: '2px 6px', borderRadius: 4, fontWeight: 700 }}>
            {file.isModification ? 'DIFF' : 'NEW'}
          </span>
          <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#c9d1d9', fontWeight: 600 }}>{file.path}</span>
        </div>
        <span style={{ fontSize: 11, color: badge.color, fontWeight: 700 }}>{badge.text}</span>
      </div>

      {expanded && (
        <>
          <DiffViewer original={file.originalContent} modified={file.content} />
          {status === 'pending' && (
            <div style={{ display: 'flex', gap: 8, padding: '8px 12px', background: '#0d1117', borderTop: '1px solid #30363d' }}>
              <button onClick={onAccept} style={btnStyle('#2ea44f', '#ffffff')}>✓ Accept File</button>
              <button onClick={onReject} style={btnStyle('transparent', '#ff7b72', true)}>✗ Reject</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ReviewCard({ data }: { data: ReviewData }) {
  const ok = data.verdict === 'APPROVED';
  return (
    <div style={{ border: `1px solid ${ok ? '#30363d' : 'rgba(218,54,51,0.4)'}`, borderRadius: 8, padding: '10px 12px', marginBottom: 6, background: ok ? '#161b22' : 'rgba(218,54,51,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#58a6ff' }}>{data.file}</span>
        <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: ok ? 'rgba(46,164,79,0.15)' : 'rgba(218,54,51,0.15)', color: ok ? '#56d364' : '#ff7b72' }}>
          {ok ? 'APPROVED' : 'NEEDS FIX'}
        </span>
      </div>
      <div style={{ fontSize: 11, color: '#8b949e', marginTop: 6 }}>{data.summary}</div>
      {data.issues.length > 0 && (
        <ul style={{ margin: '6px 0 0 0', padding: '0 0 0 16px', fontSize: 11, color: '#f0883e' }}>
          {data.issues.map((iss, i) => <li key={i} style={{ marginBottom: 2 }}>{iss}</li>)}
        </ul>
      )}
    </div>
  );
}

function TestCard({ data }: { data: TestData }) {
  const allPass = data.failed === 0 && data.total > 0;
  return (
    <div style={{ border: `1px solid ${allPass ? '#30363d' : 'rgba(218,54,51,0.4)'}`, borderRadius: 8, padding: '10px 12px', marginBottom: 6, background: '#161b22' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #21262d', paddingBottom: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 'bold', color: '#c9d1d9' }}>🧪 Automated Verification</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: allPass ? '#56d364' : '#ff7b72' }}>
          {allPass ? 'PASSED' : 'FAILED'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 12, fontSize: 11, color: '#8b949e' }}>
        <span>Total: <strong>{data.total}</strong></span>
        <span style={{ color: '#56d364' }}>Passed: <strong>{data.passed}</strong></span>
        {data.failed > 0 && <span style={{ color: '#ff7b72' }}>Failed: <strong>{data.failed}</strong></span>}
      </div>
      {data.failures.map((f, i) => (
        <div key={i} style={{ fontSize: 10, fontFamily: 'monospace', color: '#ff7b72', background: '#0d1117', padding: 6, borderRadius: 4, marginTop: 6, overflowX: 'auto' }}>
          {f}
        </div>
      ))}
    </div>
  );
}

function btnStyle(bg: string, color: string, outline?: boolean): React.CSSProperties {
  return {
    flex: 1,
    padding: '6px 10px',
    background: bg,
    color,
    border: outline ? `1px solid ${color}` : 'none',
    borderRadius: 6,
    cursor: 'pointer',
    fontWeight: 600,
    fontSize: 11,
    textAlign: 'center',
  };
}

// ─── Main App ─────────────────────────────────────────────────────────────────

function App() {
  const [task, setTask]               = useState('');
  const [logs, setLogs]               = useState<LogEntry[]>([]);
  const [plan, setPlan]               = useState<PlanStep[]>([]);
  const [patches, setPatches]         = useState<PatchFile[]>([]);
  const [patchStatus, setPatchStatus] = useState<Record<string, PatchStatus>>({});
  const [reviews, setReviews]         = useState<ReviewData[]>([]);
  const [testResult, setTestResult]   = useState<TestData | null>(null);
  const [running, setRunning]         = useState(false);
  const [canUndo, setCanUndo]         = useState(false);
  const [canRedo, setCanRedo]         = useState(false);
  const [model, setModel]             = useState('qwen2.5-coder:7b');
  const [fastMode, setFastMode]       = useState(false);
  const [activeTab, setActiveTab]     = useState<'chat' | 'console'>('chat');
  // ── Conversation Memory ──
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatBubbles, setChatBubbles] = useState<ChatBubble[]>([]);
  const [bubbleId, setBubbleId]       = useState(0);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll chat bubbles
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatBubbles]);

  // Auto-scroll console logs
  useEffect(() => { logsEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [logs]);

  // Message receiver
  useEffect(() => {
    vscode.postMessage({ type: 'getHistoryStatus' });

    const handler = (e: MessageEvent) => {
      const m = e.data;
      switch (m.type) {
        case 'log':
          setLogs(l => [...l, { text: m.data, level: classifyLog(m.data) }]);
          break;
        case 'token':
          setLogs(l => {
            if (l.length === 0) return [{ text: m.data, level: 'agent' }];
            const last = l[l.length - 1];
            if (last.level === 'agent') {
              return [...l.slice(0, -1), { ...last, text: last.text + m.data }];
            }
            return [...l, { text: m.data, level: 'agent' }];
          });
          break;
        case 'plan':
          setPlan(m.data);
          break;
        case 'patch':
          setPatches(m.data);
          setPatchStatus(Object.fromEntries(m.data.map((p: PatchFile) => [p.path, 'pending'])));
          break;
        case 'review':
          setReviews(r => [...r, m.data]);
          break;
        case 'tests':
          setTestResult(m.data);
          break;
        case 'historyStatus':
          setCanUndo(m.data.canUndo);
          setCanRedo(m.data.canRedo);
          break;
        case 'error':
          setLogs(l => [...l, { text: `❌ ${m.data}`, level: 'error' }]);
          setRunning(false);
          break;
        case 'done': {
          setLogs(l => [...l, { text: m.data, level: 'success' }]);
          // Save assistant response to conversation history
          setLogs(currentLogs => {
            const agentLog = currentLogs.find(l => l.level === 'agent');
            if (agentLog && agentLog.text) {
              setChatHistory(h => [...h, { role: 'assistant', content: agentLog.text }]);
              setBubbleId(id => {
                setChatBubbles(b => [...b, { id: id + 1, role: 'assistant', content: agentLog.text }]);
                return id + 1;
              });
            }
            return currentLogs;
          });
          setRunning(false);
          break;
        }
      }
    };

    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // Resume when all patches resolved
  useEffect(() => {
    if (patches.length === 0) return;
    const allResolved = patches.every(p => patchStatus[p.path] !== 'pending');
    if (allResolved) {
      vscode.postMessage({ type: 'resolveExecution' });
    }
  }, [patchStatus, patches]);

  const clearChat = () => {
    setChatHistory([]);
    setChatBubbles([]);
    setBubbleId(0);
    setLogs([]);
    setPlan([]);
    setPatches([]);
    setPatchStatus({});
    setReviews([]);
    setTestResult(null);
  };

  const runTask = () => {
    if (!task.trim() || running) return;
    // Save user message to conversation memory
    const userMsg = task.trim();
    setChatHistory(h => [...h, { role: 'user', content: userMsg }]);
    setBubbleId(id => {
      setChatBubbles(b => [...b, { id: id + 1, role: 'user', content: userMsg }]);
      return id + 1;
    });
    setLogs([]);
    setPlan([]);
    setPatches([]);
    setPatchStatus({});
    setReviews([]);
    setTestResult(null);
    setRunning(true);
    // Send conversation history with the message for multi-turn context
    vscode.postMessage({ type: 'run', task: userMsg, settings: { fastMode, model, history: chatHistory } });
    setTask('');
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      runTask();
    }
  };

  const acceptPatch = (p: PatchFile) => {
    vscode.postMessage({ type: 'applySinglePatch', patchItem: p });
    setPatchStatus(s => ({ ...s, [p.path]: 'accepted' }));
  };

  const rejectPatch = (p: PatchFile) => {
    setPatchStatus(s => ({ ...s, [p.path]: 'rejected' }));
  };

  const acceptAll = () => {
    const pending = patches.filter(p => patchStatus[p.path] === 'pending');
    if (pending.length) vscode.postMessage({ type: 'applyPatch', patch: pending });
    setPatchStatus(s => Object.fromEntries(patches.map(p => [p.path, 'accepted'])));
  };

  const rejectAll = () => {
    setPatchStatus(s => Object.fromEntries(patches.map(p => [p.path, 'rejected'])));
  };

  // Find current agent stream text (for the active response)
  const agentResponse = logs.find(l => l.level === 'agent')?.text || '';

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', background: '#0d1117', color: '#c9d1d9', minHeight: '100vh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
      
      {/* ── Header Dashboard ── */}
      <div style={{ padding: '12px 14px', borderBottom: '1px solid #30363d', display: 'flex', flexDirection: 'column', gap: 8, background: '#161b22' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0f6fc', display: 'flex', alignItems: 'center', gap: 6 }}>
              <img src={(window as any).HELIX_LOGO_URI} alt="Helix" width={16} height={16} style={{ borderRadius: '3px' }} /> Helix
            </div>
            <div style={{ fontSize: 10, color: '#8b949e', marginTop: 1 }}>Multi-Agent Coding Engine · 100% Local</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {chatBubbles.length > 0 && (
              <button onClick={clearChat} style={{ background: 'transparent', color: '#8b949e', border: '1px solid #30363d', borderRadius: 4, padding: '2px 6px', fontSize: 9, cursor: 'pointer', fontWeight: 600 }} title="Clear conversation">✕ Clear</button>
            )}
            <span style={{ fontSize: 10, color: '#3fb950', background: 'rgba(56,139,253,0.1)', padding: '2px 6px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 3 }}><Icon name="circle" size={8} color="#3fb950" /> Online</span>
            {chatHistory.length > 0 && (
              <span style={{ fontSize: 9, color: '#58a6ff', background: 'rgba(56,139,253,0.1)', padding: '2px 6px', borderRadius: 10 }}>{Math.ceil(chatHistory.length / 2)} turns</span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <select value={model} onChange={e => setModel(e.target.value)} style={{ flex: 1, background: '#0d1117', color: '#c9d1d9', border: '1px solid #30363d', borderRadius: 4, padding: '3px 6px', fontSize: 11, outline: 'none' }}>
            <option value="qwen2.5-coder:7b">qwen2.5-coder:7b</option>
            <option value="deepseek-coder:6.7b">deepseek-coder:6.7b</option>
            <option value="llama3.2:1b">llama3.2:1b</option>
          </select>

          <button onClick={() => vscode.postMessage({ type: 'undo' })} disabled={!canUndo} style={{ background: canUndo ? '#21262d' : 'transparent', color: canUndo ? '#58a6ff' : '#484f58', border: '1px solid #30363d', borderRadius: 4, padding: '3px 8px', fontSize: 11, cursor: canUndo ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: 3 }}><Icon name="undo" size={12} /> Undo</button>
          <button onClick={() => vscode.postMessage({ type: 'redo' })} disabled={!canRedo} style={{ background: canRedo ? '#21262d' : 'transparent', color: canRedo ? '#3fb950' : '#484f58', border: '1px solid #30363d', borderRadius: 4, padding: '3px 8px', fontSize: 11, cursor: canRedo ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: 3 }}><Icon name="redo" size={12} /> Redo</button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
          <label style={{ fontSize: 11, color: '#8b949e', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
            <input type="checkbox" checked={fastMode} onChange={e => setFastMode(e.target.checked)} style={{ cursor: 'pointer', accentColor: '#58a6ff' }} />
            <Icon name="zap" size={12} color="#58a6ff" /> Fast Mode (Auto-Pilot / Skip Approvals)
          </label>
        </div>
      </div>

      {/* ── View Switcher Tabs ── */}
      <div style={{ display: 'flex', borderBottom: '1px solid #30363d', background: '#0d1117' }}>
        <button onClick={() => setActiveTab('chat')} style={{ flex: 1, padding: '8px 0', background: activeTab === 'chat' ? '#161b22' : 'transparent', color: activeTab === 'chat' ? '#58a6ff' : '#8b949e', border: 'none', borderBottom: activeTab === 'chat' ? '2px solid #58a6ff' : 'none', cursor: 'pointer', fontSize: 11, fontWeight: 'bold', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 4 }}><Icon name="chat" size={12} /> Chat</button>
        <button onClick={() => setActiveTab('console')} style={{ flex: 1, padding: '8px 0', background: activeTab === 'console' ? '#161b22' : 'transparent', color: activeTab === 'console' ? '#58a6ff' : '#8b949e', border: 'none', borderBottom: activeTab === 'console' ? '2px solid #58a6ff' : 'none', cursor: 'pointer', fontSize: 11, fontWeight: 'bold', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <Icon name="terminal" size={12} /> Console {running && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#db6d28', display: 'inline-block' }} />}
        </button>
      </div>

      {/* ── Scrollable Content Area ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        
        {activeTab === 'chat' ? (
          <>
            {/* Conversation Bubbles */}
            {chatBubbles.length === 0 && !agentResponse && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', padding: '40px 20px', textAlign: 'center', color: '#8b949e' }}>
                <div style={{ marginBottom: 12 }}>
                  <img src={(window as any).HELIX_LOGO_URI} alt="Helix" width={48} height={48} style={{ borderRadius: '8px', opacity: 0.9, boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }} />
                </div>
                <div style={{ fontSize: 13, fontWeight: 'bold', color: '#c9d1d9', marginBottom: 4 }}>Start Helix</div>
                <div style={{ fontSize: 11 }}>Ask Helix to build widgets, edit files, or explain the project structure.</div>
                <div style={{ fontSize: 10, marginTop: 8, color: '#484f58' }}>Helix remembers your conversation for follow-up questions.</div>
              </div>
            )}

            {chatBubbles.map(bubble => (
              <div key={bubble.id} style={{ display: 'flex', justifyContent: bubble.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 6 }}>
                <div style={{
                  maxWidth: '88%',
                  padding: '8px 12px',
                  borderRadius: bubble.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                  background: bubble.role === 'user' ? 'rgba(56,139,253,0.15)' : '#161b22',
                  border: `1px solid ${bubble.role === 'user' ? 'rgba(56,139,253,0.3)' : '#30363d'}`,
                  fontSize: 12, color: '#c9d1d9',
                }}>
                  {bubble.role === 'user' ? (
                    <span>{bubble.content}</span>
                  ) : (
                    renderMarkdown(bubble.content)
                  )}
                </div>
              </div>
            ))}

            {/* Current streaming response */}
            {agentResponse && running && (
              <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 6 }}>
                <div style={{ maxWidth: '88%', padding: '8px 12px', borderRadius: '12px 12px 12px 2px', background: '#161b22', border: '1px solid #30363d', fontSize: 12, color: '#c9d1d9' }}>
                  {renderMarkdown(agentResponse)}
                  <span style={{ display: 'inline-block', width: 6, height: 14, background: '#58a6ff', marginLeft: 2, animation: 'blink 1s infinite', verticalAlign: 'middle' }} />
                </div>
              </div>
            )}

            <div ref={chatEndRef} />

            {/* Stages / Plan */}
            {plan.length > 0 && <PlanCard steps={plan} />}

            {/* Proposed Patches / Code Diff Panel */}
            {patches.length > 0 && (
              <div style={{ border: '1px solid #30363d', borderRadius: 8, overflow: 'hidden', marginTop: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: '#161b22', borderBottom: '1px solid #30363d' }}>
                  <span style={{ fontSize: 11, fontWeight: 'bold', color: '#58a6ff' }}>Proposed Patches</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={acceptAll} style={{ ...btnStyle('#2ea44f', '#ffffff'), padding: '4px 8px' }}>Accept All</button>
                    <button onClick={rejectAll} style={{ ...btnStyle('transparent', '#ff7b72', true), padding: '4px 8px' }}>Reject All</button>
                  </div>
                </div>
                <div style={{ padding: 8, background: '#0d1117' }}>
                  {patches.map((p, i) => (
                    <PatchCard key={i} file={p} status={patchStatus[p.path] ?? 'pending'}
                      onAccept={() => acceptPatch(p)} onReject={() => rejectPatch(p)} />
                  ))}
                </div>
              </div>
            )}

            {/* Verification & Reviews */}
            {testResult && <TestCard data={testResult} />}
            {reviews.length > 0 && (
              <div>
                <div style={{ fontSize: 10, fontWeight: 700, color: '#8b949e', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>Code Reviews</div>
                {reviews.map((r, i) => <ReviewCard key={i} data={r} />)}
              </div>
            )}
          </>
        ) : (
          /* Console Tab */
          <div style={{ background: '#010409', border: '1px solid #30363d', borderRadius: 8, padding: '10px 12px', flex: 1, fontFamily: 'Consolas, monospace', fontSize: 11, overflowY: 'auto' }}>
            <div style={{ color: '#8b949e', borderBottom: '1px solid #21262d', paddingBottom: 6, marginBottom: 8, fontSize: 10, textTransform: 'uppercase' }}>Helix Pipeline Stream</div>
            {logs.length > 0 ? (
              logs.map((log, i) => (
                <div key={i} style={{ color: LOG_COLORS[log.level], lineHeight: 1.6, marginBottom: 4, whiteSpace: 'pre-wrap' }}>
                  {log.level === 'error' ? '✖ ' : log.level === 'success' ? '✔ ' : ''}{log.text}
                </div>
              ))
            ) : (
              <div style={{ color: '#484f58', textAlign: 'center', paddingTop: 40 }}>Console is empty. Run a task to stream logs.</div>
            )}
            <div ref={logsEndRef} />
          </div>
        )}
      </div>

      {/* ── Input Box ── */}
      <div style={{ padding: '12px 14px', borderTop: '1px solid #30363d', background: '#161b22' }}>
        <textarea
          value={task}
          onChange={e => setTask(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Tell Helix what to build... (Enter to send, Shift+Enter for new line)"
          rows={3}
          disabled={running}
          style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 6, border: '1px solid #30363d', background: '#0d1117', color: '#c9d1d9', fontSize: 12, resize: 'none', outline: 'none', fontFamily: 'inherit', marginBottom: 8 }}
        />
        <button
          onClick={runTask}
          disabled={running || !task.trim()}
          style={{ width: '100%', padding: '8px 0', background: running ? '#21262d' : '#238636', color: running ? '#8b949e' : '#ffffff', border: 'none', borderRadius: 6, cursor: running ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: 12, transition: 'background-color 0.2s' }}>
          {running ? (<><Icon name="loader" size={13} color="#8b949e" /> Helix Running...</>) : (<><Icon name="play" size={13} /> Run Helix</>)}
        </button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('app')!).render(<App />);
