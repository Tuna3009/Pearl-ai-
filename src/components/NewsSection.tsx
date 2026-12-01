import { useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import type { NewsCategory, NewsSentiment, XNewsFeedResponse } from '../types/pearl';
import { filterNewsItems, formatRelativeTimeVi, sanitizeExternalUrl } from '../utils/pearlLogic';

interface NewsSectionProps {
  news: XNewsFeedResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

const CATEGORIES: Array<NewsCategory | 'Tất cả'> = [
  'Tất cả',
  'Cập nhật Miner',
  'Giá & Sàn',
  'Phát triển Core',
  'Cộng đồng X',
];

const SENTIMENTS: Array<NewsSentiment | 'Tất cả'> = ['Tất cả', 'Tích cực', 'Trung lập', 'Cảnh báo'];

export function NewsSection({ news, loading, error, onRefresh }: NewsSectionProps) {
  const [category, setCategory] = useState<NewsCategory | 'Tất cả'>('Tất cả');
  const [sentiment, setSentiment] = useState<NewsSentiment | 'Tất cả'>('Tất cả');
  const [query, setQuery] = useState('');

  const filteredItems = filterNewsItems(news?.items || [], category, sentiment, query);

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Luồng tin tức trên X &amp; Cộng đồng Pearl (PRL)
            </h2>
            <p className="mt-1.5 max-w-2xl text-[13.5px] leading-[1.65] text-slate-300">
              {news?.summaryVi ||
                'AI Agent tự động quét X (Twitter) và nguồn cộng đồng để cập nhật nhanh biến động miner, pool đào và sàn giao dịch PRL.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            {news?.updatedAt && <span>Quét lúc {formatRelativeTimeVi(news.updatedAt)}</span>}
            <a
              href="https://x.com/prlnet"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#243957] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
            >
              X @prlnet
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="whitespace-nowrap rounded-md border border-[#243957] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-sky-400/40 hover:bg-[#15243B] disabled:opacity-50"
            >
              {loading ? 'Đang quét X...' : 'Quét lại tin X'}
            </button>
          </div>
        </div>

        {/* Search & Interactive Segmented Filters */}
        <div className="mt-5 flex flex-col gap-4 border-t border-[#1C2D45] pt-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative w-full md:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <label htmlFor="x-news-search" className="sr-only">
                Tìm kiếm tin tức Pearl trên X
              </label>
              <input
                id="x-news-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm theo từ khóa (VD: FP8, Gate, Peryn, pool)..."
                className="w-full rounded-md border border-[#243957] bg-[#09111E] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1">
              {SENTIMENTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSentiment(s)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    sentiment === s
                      ? 'bg-[#182942] text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1 self-start">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  category === cat
                    ? 'bg-[#182942] text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Editorial Feed */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E]">
        {loading && !news ? (
          <div className="space-y-4 p-6">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded bg-[#15243B]" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-400">
              Không tìm thấy tin tức phù hợp với bộ lọc hiện tại.
            </p>
            {(category !== 'Tất cả' || sentiment !== 'Tất cả' || query) && (
              <button
                type="button"
                onClick={() => {
                  setCategory('Tất cả');
                  setSentiment('Tất cả');
                  setQuery('');
                }}
                className="mt-3 text-xs font-semibold text-sky-300 hover:text-sky-200"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[#1C2D45]">
            {filteredItems.map((item) => {
              const safeUrl = sanitizeExternalUrl(item.sourceUrl);
              const sentimentTone =
                item.sentiment === 'Tích cực'
                  ? 'text-sky-300'
                  : item.sentiment === 'Cảnh báo'
                    ? 'text-amber-300'
                    : 'text-slate-400';

              return (
                <li key={item.id} className="p-6 transition-colors hover:bg-[#15243B]/40">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 max-w-3xl">
                      <p className="text-xs text-slate-400">
                        <span className="font-medium text-slate-200">{item.authorOrHandle}</span>
                        {' · '}
                        {item.category}
                        {' · '}
                        <span className={`font-medium ${sentimentTone}`}>{item.sentiment}</span>
                        {' · '}
                        {item.publishedLabel}
                      </p>
                      <h3 className="mt-1.5 text-[16px] font-semibold leading-snug text-slate-50">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="transition-colors hover:text-sky-200"
                          >
                            {item.headline}
                          </a>
                        ) : (
                          item.headline
                        )}
                      </h3>
                      <p className="mt-2 text-[13.5px] leading-[1.68] text-slate-300">{item.summary}</p>
                    </div>

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
                      >
                        Mở nguồn
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Verified Grounding Sources */}
      {news && news.sources.length > 0 && (
        <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5">
          <h3 className="text-xs font-semibold text-slate-300">Nguồn xác thực từ lần quét gần nhất</h3>
          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {news.sources.map((src, idx) => {
              const safeHref = sanitizeExternalUrl(src.url);
              if (!safeHref) return null;
              return (
                <a
                  key={idx}
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-400 transition-colors hover:text-sky-200"
                >
                  <span className="max-w-[220px] truncate">{src.title}</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
