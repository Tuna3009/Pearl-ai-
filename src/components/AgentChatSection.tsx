import { useRef, useState, useEffect, type FormEvent } from 'react';
import { ArrowUpRight, Send, Trash2 } from 'lucide-react';
import type { ChatMessage } from '../types/pearl';
import { formatRelativeTimeVi, sanitizeExternalUrl } from '../utils/pearlLogic';

interface AgentChatSectionProps {
  messages: ChatMessage[];
  sending: boolean;
  contextReadySummary: string;
  onSendMessage: (text: string) => void;
  onClearChat: () => void;
}

const SUGGESTED_PROMPTS = [
  'Dàn 4x RTX 5070 Ti hiện tại nên đào Pearl trên Peryn hay cho thuê AI trên Clore.ai / Vast.ai?',
  'Phân tích chi tiết các commit gần nhất trên pearl-research-labs: khi nào Mainnet fork lên FP8?',
  'Đánh giá hiệu suất dàn đào Peryn hiện tại của tôi (hashrate, reject rate, lợi nhuận ngày)',
  'Giá PRL hôm nay trên Gate.io biến động thế nào và trên X cộng đồng đang chú ý tin gì nhất?',
];

/**
 * Renders safe plain-text & basic bold/bullet formatting without dangerouslySetInnerHTML.
 */
function SafeFormattedMessage({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-200">
      {lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={lineIdx} className="h-1" />;

        const isBullet = /^[-*•]\s+/.test(trimmed);
        const cleanLine = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : trimmed;
        const segments = cleanLine.split(/(\*\*[^*]+\*\*)/g);

        const rendered = segments.map((seg, segIdx) => {
          if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
            return (
              <strong key={segIdx} className="font-semibold text-slate-50">
                {seg.slice(2, -2)}
              </strong>
            );
          }
          return <span key={segIdx}>{seg}</span>;
        });

        if (isBullet) {
          return (
            <div key={lineIdx} className="flex gap-2 pl-1">
              <span className="text-sky-300" aria-hidden="true">
                ·
              </span>
              <p className="flex-1">{rendered}</p>
            </div>
          );
        }

        return <p key={lineIdx}>{rendered}</p>;
      })}
    </div>
  );
}

export function AgentChatSection({
  messages,
  sending,
  contextReadySummary,
  onSendMessage,
  onClearChat,
}: AgentChatSectionProps) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    onSendMessage(trimmed);
    setInput('');
  };

  return (
    <section className="flex h-[calc(100vh-10.5rem)] min-h-[540px] flex-col rounded-xl border border-[#1C2D45] bg-[#101C2E]">
      {/* Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1C2D45] px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-50">Trợ lý AI Agent đào coin Pearl</h2>
          <p className="mt-1 text-xs text-slate-400">{contextReadySummary}</p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearChat}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-[#15243B] hover:text-slate-100"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Xóa hội thoại
          </button>
        )}
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-2xl py-8">
            <h3 className="text-lg font-semibold text-slate-50">
              Hỏi trực tiếp về dàn đào Peryn, giá Gate.io, GitHub FP8 hoặc thuê AI
            </h3>
            <p className="mt-2 text-[13.5px] leading-[1.68] text-slate-300">
              AI Agent đã nạp sẵn lợi nhuận dàn Peryn, giá PEARL/USDT trên Gate.io (quy đổi P2P VND), tiến độ GitHub Team Pearl, giá cho thuê 4x RTX 5070 Ti và tin tức mới nhất trên X.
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
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3.5 ${
                    msg.role === 'user'
                      ? 'bg-sky-400/15 border border-sky-400/35 text-slate-50'
                      : msg.isError
                        ? 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                        : 'border border-[#1C2D45] bg-[#09111E] text-slate-200'
                  }`}
                >
                  <p className="mb-1.5 text-xs text-slate-400">
                    {msg.role === 'user' ? 'Bạn' : 'Pearl Pulse Agent'} ·{' '}
                    {formatRelativeTimeVi(msg.timestamp)}
                  </p>
                  <SafeFormattedMessage content={msg.content} />

                  {msg.isError && !sending && (
                    <div className="mt-3 border-t border-rose-400/20 pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          const lastUser = [...messages]
                            .reverse()
                            .find((m) => m.role === 'user');
                          if (lastUser) onSendMessage(lastUser.content);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-300/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/25"
                      >
                        Thử gửi lại
                      </button>
                    </div>
                  )}

                  {msg.sources && msg.sources.length > 0 && (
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
            ))}

            {sending && (
              <div className="flex items-start">
                <div className="rounded-xl border border-[#1C2D45] bg-[#09111E] px-4 py-3 text-xs text-slate-300">
                  Pearl Pulse Agent đang đối chiếu dữ liệu Peryn, Gate.io, GitHub và tin tức mới nhất...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-[#1C2D45] px-4 py-3.5 sm:gap-3 sm:px-6 sm:py-4"
      >
        <label htmlFor="agent-chat-input" className="sr-only">
          Nhập câu hỏi cho Pearl Pulse AI Agent
        </label>
        <input
          id="agent-chat-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder="Hỏi AI Agent về lợi nhuận đào, FP8, giá PRL hoặc cho thuê AI..."
          className="min-w-0 flex-1 rounded-md border border-[#243957] bg-[#09111E] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none disabled:opacity-60 sm:px-4"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-3.5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-50 sm:gap-2 sm:px-4"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Gửi câu hỏi</span>
          <span className="sm:hidden">Gửi</span>
        </button>
      </form>
    </section>
  );
}
