import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentConfigStatus, ChatMessage } from '../types/pearl';
import { formatRelativeTimeVi, sanitizeExternalUrl } from '../utils/pearlLogic';

interface AgentChatSectionProps {
  messages: ChatMessage[];
  sending: boolean;
  streamingMessageId: string | null;
  contextReadySummary: string;
  agentConfig: AgentConfigStatus;
  customApiKey: string;
  selectedModel: string;
  onChangeCustomApiKey: (key: string) => void;
  onChangeSelectedModel: (model: string) => void;
  onSendMessage: (text: string) => void;
  onRetryError: (errorMessageId: string) => void;
  onStopStreaming: () => void;
  onClearChat: () => void;
}

const SUGGESTED_PROMPTS = [
  'Dàn 4x RTX 5070 Ti hiện tại nên đào Pearl trên Peryn hay cho thuê AI trên Clore.ai / Vast.ai? Lập bảng so sánh chi tiết.',
  'Phân tích chi tiết các commit gần nhất trên pearl-research-labs: khi nào Mainnet fork lên FP8?',
  'Đánh giá hiệu suất dàn đào Peryn hiện tại của tôi (hashrate, reject rate, lợi nhuận ngày)',
  'Giá PRL hôm nay trên Gate.io biến động thế nào và trên X cộng đồng đang chú ý tin gì nhất?',
];

/**
 * Renders inline Markdown safely: `code`, **bold**, *italic*, [label](url).
 */
function renderInlineMarkdown(text: string): ReactNode[] {
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\[[^\]]+\]\([^)]+\)|\*[^*\s][^*]*\*)/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={`t-${keyIdx++}`}>{text.slice(lastIndex, match.index)}</span>);
    }
    const token = match[0];

    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded bg-[#15243B] px-1.5 py-0.5 font-mono text-[12.5px] text-sky-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      ((token.startsWith('**') && token.endsWith('**')) ||
        (token.startsWith('__') && token.endsWith('__'))) &&
      token.length > 4
    ) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-slate-50">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic text-slate-100">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const safeHref = linkMatch ? sanitizeExternalUrl(linkMatch[2]) : '';
      if (linkMatch && safeHref) {
        parts.push(
          <a
            key={`a-${keyIdx++}`}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-sky-300 underline decoration-sky-400/50 underline-offset-2 hover:text-sky-200"
          >
            {linkMatch[1]}
            <ArrowUpRight className="inline h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        );
      } else {
        parts.push(<span key={`l-${keyIdx++}`}>{token}</span>);
      }
    } else {
      parts.push(<span key={`r-${keyIdx++}`}>{token}</span>);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(<span key={`e-${keyIdx++}`}>{text.slice(lastIndex)}</span>);
  }
  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-[#243957] bg-[#060C16]">
      <div className="flex items-center justify-between border-b border-[#1C2D45] bg-[#0B1526] px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase tracking-wide">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-300 transition-colors hover:bg-[#15243B] hover:text-slate-100"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300">Đã chép</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>Chép</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/**
 * Full safe Markdown renderer (headings, tables, fenced code blocks, lists, quotes, inline styles)
 * built purely with React elements (no dangerouslySetInnerHTML).
 */
function SafeMarkdownMessage({ content, isStreaming }: { content: string; isStreaming?: boolean }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```lang ... ```
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      blocks.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparator(lines[i])) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-[#1C2D45] bg-[#0B1526]"
        >
          <table className="min-w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#1C2D45] bg-[#101E34] text-slate-200">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3 py-2 font-semibold whitespace-nowrap">
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D45]/70">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#132238]/60">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-slate-300">
                      {renderInlineMarkdown(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-2 border-[#1C2D45]" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingClass =
        level === 1
          ? 'text-base font-bold text-slate-50 pt-1'
          : level === 2
            ? 'text-[15px] font-semibold text-sky-200 pt-1'
            : 'text-sm font-semibold text-slate-100 pt-0.5';
      blocks.push(
        <p key={`h-${i}`} className={headingClass}>
          {renderInlineMarkdown(headingMatch[2])}
        </p>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="border-l-2 border-sky-400/60 bg-[#0D1A2E] py-1.5 pl-3 pr-2 text-xs leading-relaxed text-slate-300"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInlineMarkdown(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="mt-0.5 text-sky-300" aria-hidden="true">
                ·
              </span>
              <span className="flex-1">{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Array<{ num: string; text: string }> = [];
      while (i < lines.length) {
        const om = lines[i].trim().match(/^(\d+)[.)]\s+(.+)$/);
        if (!om) break;
        items.push({ num: om[1], text: om[2] });
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1.5 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="min-w-[1.25rem] font-mono text-xs font-semibold text-sky-300">
                {item.num}.
              </span>
              <span className="flex-1">{renderInlineMarkdown(item.text)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph
    blocks.push(<p key={`p-${i}`}>{renderInlineMarkdown(trimmed)}</p>);
    i += 1;
  }

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-200">
      {blocks}
      {isStreaming && (
        <span
          className="inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-sky-300 align-middle"
          aria-label="Đang trả lời"
        />
      )}
    </div>
  );
}

export function AgentChatSection({
  messages,
  sending,
  streamingMessageId,
  contextReadySummary,
  agentConfig,
  customApiKey,
  selectedModel,
  onChangeCustomApiKey,
  onChangeSelectedModel,
  onSendMessage,
  onRetryError,
  onStopStreaming,
  onClearChat,
}: AgentChatSectionProps) {
  const [input, setInput] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(customApiKey);
  const [showKey, setShowKey] = useState(false);
  const [keySavedFlash, setKeySavedFlash] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    models?: string[];
  } | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setApiKeyDraft(customApiKey);
  }, [customApiKey]);

  const lastMessageContentLen = messages[messages.length - 1]?.content.length ?? 0;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: sending ? 'auto' : 'smooth' });
  }, [messages.length, lastMessageContentLen, sending]);

  // Auto-resize textarea height up to 140px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  const hasAnyKey = Boolean(customApiKey.trim() || agentConfig.hasServerKey);
  const activeModelOption =
    agentConfig.models.find((m) => m.id === selectedModel) || agentConfig.models[0];

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    onSendMessage(trimmed);
    setInput('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleSaveApiKey = () => {
    onChangeCustomApiKey(apiKeyDraft.trim());
    setTestResult(null);
    setKeySavedFlash(true);
    window.setTimeout(() => setKeySavedFlash(false), 1800);
  };

  const handleTestKey = async () => {
    const trimmed = apiKeyDraft.trim();
    if (trimmed !== customApiKey) {
      onChangeCustomApiKey(trimmed);
    }
    setTestingKey(true);
    setTestResult(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (trimmed) {
        headers['x-gemini-api-key'] = trimmed;
      }
      const res = await fetch('/api/agent/test-key', { method: 'POST', headers });
      const data = (await res.json()) as {
        ok?: boolean;
        availableModels?: string[];
        recommendedModel?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTestResult({
          ok: false,
          message: data.error || 'Khóa API chưa kết nối được tới Google Gemini.',
        });
      } else {
        const models = Array.isArray(data.availableModels) ? data.availableModels : [];
        if (data.recommendedModel) {
          onChangeSelectedModel(data.recommendedModel);
        }
        setTestResult({
          ok: true,
          models,
          message: `Kết nối thành công! Tìm thấy ${models.length} model khả dụng — đã tự chọn ${data.recommendedModel || models[0] || 'gemini-2.5-flash'}.`,
        });
      }
    } catch {
      setTestResult({
        ok: false,
        message: 'Không thể kiểm tra kết nối tới máy chủ lúc này.',
      });
    } finally {
      setTestingKey(false);
    }
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section className="flex h-[calc(100vh-10.5rem)] min-h-[560px] flex-col rounded-xl border border-[#1C2D45] bg-[#101C2E]">
      {/* Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1C2D45] px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-50">Trợ lý AI Agent đào coin Pearl</h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                customApiKey.trim()
                  ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300'
                  : agentConfig.hasServerKey
                    ? 'border-sky-400/35 bg-sky-500/10 text-sky-300'
                    : 'border-amber-400/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {customApiKey.trim()
                ? 'Khóa cá nhân'
                : agentConfig.hasServerKey
                  ? 'Khóa máy chủ'
                  : 'Chưa có API Key'}
              {activeModelOption ? ` · ${activeModelOption.id === 'auto' ? agentConfig.defaultModel : activeModelOption.id}` : ''}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">{contextReadySummary}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            aria-expanded={settingsOpen}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              settingsOpen || !hasAnyKey
                ? 'border-sky-400/60 bg-sky-400/15 text-sky-200'
                : 'border-[#243957] text-slate-300 hover:bg-[#15243B] hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Cài đặt AI
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              disabled={sending}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-[#15243B] hover:text-slate-100 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Xóa hội thoại
            </button>
          )}
        </div>
      </div>

      {/* Collapsible AI Settings Panel (Model + Personal Gemini API Key) */}
      {settingsOpen && (
        <div className="border-b border-[#1C2D45] bg-[#0B1526] px-5 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                Cấu hình Gemini API & Model
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Chọn model phù hợp hoặc nhập Gemini API Key cá nhân (lưu trên trình duyệt này, gửi trực tiếp tới server Pearl Pulse khi chat).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Đóng cài đặt AI"
              className="rounded p-1 text-slate-400 hover:bg-[#15243B] hover:text-slate-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Model selector */}
            <div>
              <label
                htmlFor="agent-model-select"
                className="block text-xs font-medium text-slate-300"
              >
                Model Gemini
              </label>
              <select
                id="agent-model-select"
                value={selectedModel}
                onChange={(e) => onChangeSelectedModel(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                {agentConfig.models.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
                {(testResult?.models || [])
                  .filter((id) => !agentConfig.models.some((m) => m.id === id))
                  .map((id) => (
                    <option key={id} value={id}>
                      {id} (từ khóa API)
                    </option>
                  ))}
              </select>
              {activeModelOption && (
                <p className="mt-1 text-[11px] text-slate-400">{activeModelOption.description}</p>
              )}
            </div>

            {/* Personal API key */}
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="agent-api-key-input"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-300"
                >
                  <KeyRound className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                  Gemini API Key cá nhân (tùy chọn)
                </label>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[11px] text-sky-300 hover:text-sky-200 hover:underline"
                >
                  Lấy key miễn phí
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    id="agent-api-key-input"
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder={
                      agentConfig.hasServerKey
                        ? 'Để trống để dùng khóa máy chủ (.env / Render)'
                        : 'Dán mã AIza... hoặc AQ.... của bạn vào đây'
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full rounded-md border border-[#243957] bg-[#09111E] py-2 pl-3 pr-9 font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Ẩn API key' : 'Hiện API key'}
                    className="absolute inset-y-0 right-2 inline-flex items-center text-slate-400 hover:text-slate-200"
                  >
                    {showKey ? (
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleSaveApiKey}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-400 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
                >
                  {keySavedFlash ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Đã lưu
                    </>
                  ) : (
                    'Lưu'
                  )}
                </button>
                {customApiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setApiKeyDraft('');
                      onChangeCustomApiKey('');
                    }}
                    title="Xóa khóa cá nhân"
                    className="inline-flex shrink-0 items-center rounded-md border border-[#243957] px-2.5 py-2 text-xs text-slate-300 hover:border-rose-400/50 hover:text-rose-200"
                  >
                    Xóa
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-400">
                  {customApiKey
                    ? 'Đang ưu tiên dùng khóa cá nhân của bạn.'
                    : agentConfig.hasServerKey
                      ? 'Máy chủ đã cấu hình sẵn GEMINI_API_KEY.'
                      : 'Máy chủ chưa có GEMINI_API_KEY — hãy dán key vào đây hoặc thêm vào .env.local.'}
                </p>
                <button
                  type="button"
                  onClick={() => void handleTestKey()}
                  disabled={testingKey}
                  className="inline-flex items-center gap-1 rounded border border-sky-400/40 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/20 disabled:opacity-50"
                >
                  {testingKey ? 'Đang kiểm tra...' : 'Kiểm tra khóa & tải Model'}
                </button>
              </div>
              {testResult && (
                <p
                  className={`mt-2 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${
                    testResult.ok
                      ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  {testResult.message}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Missing API Key Banner */}
      {!hasAnyKey && !settingsOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/25 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-200 sm:px-6">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>
              Chưa cấu hình <code className="font-mono">GEMINI_API_KEY</code>. Bấm{' '}
              <strong>Cài đặt AI</strong> để dán khóa cá nhân (bắt đầu bằng <code className="font-mono">AIza...</code>) và dùng ngay.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-md border border-amber-300/40 bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-400/25"
          >
            Nhập API Key ngay
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-2xl py-6">
            <h3 className="text-lg font-semibold text-slate-50">
              Hỏi trực tiếp về dàn đào Peryn, giá Gate.io, GitHub FP8 hoặc thuê AI
            </h3>
            <p className="mt-2 text-[13.5px] leading-[1.68] text-slate-300">
              AI Agent đã nạp sẵn lợi nhuận dàn Peryn, giá PEARL/USDT trên Gate.io (quy đổi P2P VND), tiến độ GitHub Team Pearl, giá cho thuê 4x RTX 5070 Ti và tin tức mới nhất trên X. Hội thoại được lưu tự động trên trình duyệt.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSendMessage(prompt)}
                  className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4 text-left text-[13px] leading-[1.6] text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#12243B] hover:text-slate-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.map((msg) => {
              const isStreamingThis = sending && streamingMessageId === msg.id;
              const isEmptyStreaming = isStreamingThis && !msg.content.trim();

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-xl px-4 py-3.5 sm:max-w-[88%] ${
                      msg.role === 'user'
                        ? 'border border-sky-400/35 bg-sky-400/15 text-slate-50'
                        : msg.isError
                          ? 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                          : 'border border-[#1C2D45] bg-[#09111E] text-slate-200'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        <span className="font-medium text-slate-300">
                          {msg.role === 'user' ? 'Bạn' : 'Pearl Pulse Agent'}
                        </span>
                        <span>·</span>
                        <span>{formatRelativeTimeVi(msg.timestamp)}</span>
                        {msg.role === 'assistant' && msg.modelUsed && !msg.isError && (
                          <span className="rounded bg-[#15243B] px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                            {msg.modelUsed}
                          </span>
                        )}
                      </div>

                      {msg.role === 'assistant' && !msg.isError && msg.content.trim() && !isStreamingThis && (
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg.id, msg.content)}
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition-colors hover:bg-[#15243B] hover:text-slate-100"
                          title="Sao chép phản hồi"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                              <span className="text-emerald-300">Đã chép</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span className="hidden sm:inline">Chép</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {isEmptyStreaming ? (
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="inline-block h-2 w-2 animate-ping rounded-full bg-sky-400" />
                        <span>
                          Pearl Pulse Agent đang đối chiếu dữ liệu Peryn, Gate.io, GitHub và tổng hợp câu trả lời...
                        </span>
                      </div>
                    ) : (
                      <SafeMarkdownMessage content={msg.content} isStreaming={isStreamingThis} />
                    )}

                    {msg.isError && !sending && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-rose-400/20 pt-2.5">
                        <button
                          type="button"
                          onClick={() => onRetryError(msg.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-rose-300/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Thử gửi lại
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettingsOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#243957] bg-[#0B1526] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#15243B]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                          Đổi Model / API Key
                        </button>
                      </div>
                    )}

                    {msg.sources && msg.sources.length > 0 && !isStreamingThis && (
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-[#1C2D45] pt-2.5 text-xs">
                        {msg.sources.map((src, idx) => {
                          const safeHref = sanitizeExternalUrl(src.url);
                          if (!safeHref) return null;
                          return (
                            <a
                              key={idx}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 hover:underline"
                            >
                              <span className="max-w-[200px] truncate">{src.title}</span>
                              <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 border-t border-[#1C2D45] px-4 py-3.5 sm:gap-3 sm:px-6 sm:py-4"
      >
        <label htmlFor="agent-chat-input" className="sr-only">
          Nhập câu hỏi cho Pearl Pulse AI Agent
        </label>
        <textarea
          ref={textareaRef}
          id="agent-chat-input"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
          placeholder="Hỏi AI Agent về lợi nhuận đào, FP8, giá PRL hoặc thuê AI... (Enter để gửi, Shift+Enter xuống dòng)"
          className="max-h-[140px] min-h-[42px] min-w-0 flex-1 resize-none rounded-md border border-[#243957] bg-[#09111E] px-3.5 py-2.5 text-sm leading-snug text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-60 sm:px-4"
        />

        {sending ? (
          <button
            type="button"
            onClick={onStopStreaming}
            className="inline-flex h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-rose-400/50 bg-rose-500/20 px-3.5 text-sm font-semibold text-rose-100 transition-colors hover:bg-rose-500/30 sm:gap-2 sm:px-4"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Dừng</span>
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="inline-flex h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-3.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-50 sm:gap-2 sm:px-4"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Gửi câu hỏi</span>
            <span className="sm:hidden">Gửi</span>
          </button>
        )}
      </form>
    </section>
  );
}
