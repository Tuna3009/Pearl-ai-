import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import type { DevSentiment, Fp8ForkForecast, GithubFeedResponse } from '../types/pearl';
import {
  classifyGithubUpdateSentiment,
  DEFAULT_PEARL_REPOS,
  extractMatchedPearlKeywords,
  formatRelativeTimeVi,
  PEARL_TRACKED_KEYWORDS,
  sanitizeExternalUrl,
  summarizeGithubSentiments,
  validateGithubRepoSlug,
} from '../utils/pearlLogic';
import { Fp8ForecastCard } from './Fp8ForecastCard';

interface GithubSectionProps {
  github: GithubFeedResponse | null;
  loading: boolean;
  error: string | null;
  trackedSlugs: string[];
  onAddRepo: (slug: string) => void;
  onRemoveRepo: (slug: string) => void;
  onRefresh: () => void;
  fp8: Fp8ForkForecast | null;
  fp8Loading: boolean;
  fp8Error: string | null;
  onRefreshFp8: () => void;
}

const DEFAULT_SLUG_SET = new Set(DEFAULT_PEARL_REPOS.map((r) => r.slug.toLowerCase()));

function sentimentColor(sentiment: DevSentiment): string {
  if (sentiment === 'Tích cực') return 'text-sky-300';
  if (sentiment === 'Tiêu cực') return 'text-rose-400';
  return 'text-slate-400';
}

export function GithubSection({
  github,
  loading,
  error,
  trackedSlugs,
  onAddRepo,
  onRemoveRepo,
  onRefresh,
  fp8,
  fp8Loading,
  fp8Error,
  onRefreshFp8,
}: GithubSectionProps) {
  const [keywordFilter, setKeywordFilter] = useState<string>('Tất cả');
  const [sentimentFilter, setSentimentFilter] = useState<'Tất cả' | DevSentiment>('Tất cả');
  const [repoInput, setRepoInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const check = validateGithubRepoSlug(repoInput);
    if (!check.valid || !check.normalized) {
      setFormError(check.error || 'Tên repository không hợp lệ.');
      return;
    }
    if (trackedSlugs.some((s) => s.toLowerCase() === check.normalized!.toLowerCase())) {
      setFormError('Repository này đã có trong danh sách theo dõi.');
      return;
    }
    if (trackedSlugs.length >= 10) {
      setFormError('Tối đa theo dõi cùng lúc 10 repository để tránh vượt giới hạn GitHub API.');
      return;
    }
    setFormError(null);
    onAddRepo(check.normalized);
    setRepoInput('');
  };

  // Compute sentiment summary dynamically for active keyword filter across official Pearl team repos
  const sentimentSummary = useMemo(() => {
    const sentiments: DevSentiment[] = [];
    for (const repo of github?.repos || []) {
      if (repo.latestRelease) {
        const kw =
          repo.latestRelease.matchedKeywords ||
          extractMatchedPearlKeywords(
            `${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`,
            repo.slug
          );
        if (keywordFilter === 'Tất cả' || kw.includes(keywordFilter)) {
          sentiments.push(
            repo.latestRelease.sentiment ||
              classifyGithubUpdateSentiment(
                `${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`
              )
          );
        }
      }
      for (const c of repo.recentCommits) {
        const kw = c.matchedKeywords || extractMatchedPearlKeywords(c.message, repo.slug);
        if (keywordFilter === 'Tất cả' || kw.includes(keywordFilter)) {
          sentiments.push(c.sentiment || classifyGithubUpdateSentiment(c.message));
        }
      }
    }
    return summarizeGithubSentiments(sentiments);
  }, [github, keywordFilter]);

  const posPct =
    sentimentSummary.total > 0
      ? Math.round((sentimentSummary.positive / sentimentSummary.total) * 100)
      : 0;
  const neuPct =
    sentimentSummary.total > 0
      ? Math.round((sentimentSummary.neutral / sentimentSummary.total) * 100)
      : 0;
  const negPct = sentimentSummary.total > 0 ? Math.max(0, 100 - posPct - neuPct) : 0;

  const repos = github?.repos || [];

  return (
    <div className="space-y-6">
      {/* Deep FP8 Hardfork Forecast from pearl-research-labs */}
      <Fp8ForecastCard
        forecast={fp8}
        loading={fp8Loading}
        error={fp8Error}
        onRefresh={onRefreshFp8}
      />

      {/* Team Pearl GitHub Controls, Keyword Filters & Sentiment Summary */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
              github.com/pearl-research-labs
            </p>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-50">
              Cập nhật GitHub chính thức của Team Pearl
            </h2>
            <p className="mt-1 text-[13.5px] leading-[1.6] text-slate-400">
              Theo dõi trực tiếp các kho của đội ngũ Pearl (pearl, pips, blockbook) theo từ khóa #pearl, #prl, #pearlcoin, #fp8, pearl và tự động tổng hợp sắc thái.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <div className="flex-1 sm:w-72">
              <label htmlFor="custom-github-repo" className="sr-only">
                Thêm GitHub repository (owner/repo)
              </label>
              <input
                id="custom-github-repo"
                type="text"
                value={repoInput}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Thêm kho khác (owner/repo)"
                className="w-full rounded-md border border-[#243957] bg-[#09111E] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Thêm Repo
            </button>
          </form>
        </div>

        {formError && (
          <p role="alert" className="mt-3 text-xs font-medium text-rose-400">
            {formError}
          </p>
        )}

        {/* Auto-Synthesized Tích cực / Trung lập / Tiêu cực Breakdown */}
        <div className="mt-5 border-t border-[#1C2D45] pt-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5">
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-xs tabular-nums">
                <span className="text-sky-300">
                  Tích cực: <strong>{sentimentSummary.positive}</strong> ({posPct}%)
                </span>
                <span className="text-slate-300">
                  Trung lập: <strong>{sentimentSummary.neutral}</strong> ({neuPct}%)
                </span>
                <span className="text-rose-400">
                  Tiêu cực: <strong>{sentimentSummary.negative}</strong> ({negPct}%)
                </span>
              </div>
              <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[#182942]">
                <div className="bg-sky-400 transition-all" style={{ width: `${posPct}%` }} />
                <div className="bg-slate-500 transition-all" style={{ width: `${neuPct}%` }} />
                <div className="bg-rose-400 transition-all" style={{ width: `${negPct}%` }} />
              </div>
            </div>
            <p className="text-[13px] leading-[1.6] text-slate-300 lg:col-span-7">
              {sentimentSummary.summaryVi}
            </p>
          </div>
        </div>

        {/* Interactive Keyword + Sentiment Filters */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[#1C2D45] pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1">
              {(['Tất cả', ...PEARL_TRACKED_KEYWORDS] as const).map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => setKeywordFilter(kw)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                    keywordFilter === kw
                      ? 'bg-[#182942] text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {kw}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1">
              {(['Tất cả', 'Tích cực', 'Trung lập', 'Tiêu cực'] as const).map((sent) => (
                <button
                  key={sent}
                  type="button"
                  onClick={() => setSentimentFilter(sent)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    sentimentFilter === sent
                      ? 'bg-[#182942] text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sent}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span>
              Đang theo dõi: <strong className="font-mono text-slate-200">{trackedSlugs.length}</strong> kho
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="whitespace-nowrap font-semibold text-sky-300 transition-colors hover:text-sky-200 disabled:opacity-50"
            >
              {loading ? 'Đang đồng bộ...' : 'Làm mới GitHub'}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Repository List */}
      {loading && repos.length === 0 ? (
        <div className="space-y-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-xl border border-[#1C2D45] bg-[#101C2E]"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {repos.map((repo) => {
            const safeRepoUrl = sanitizeExternalUrl(repo.htmlUrl);
            const safeReleaseUrl = sanitizeExternalUrl(repo.latestRelease?.url);
            const isDefault = DEFAULT_SLUG_SET.has(repo.slug.toLowerCase());

            const filteredCommits = repo.recentCommits.filter((commit) => {
              const kw =
                commit.matchedKeywords || extractMatchedPearlKeywords(commit.message, repo.slug);
              const sent = commit.sentiment || classifyGithubUpdateSentiment(commit.message);
              const matchKw = keywordFilter === 'Tất cả' || kw.includes(keywordFilter);
              const matchSent = sentimentFilter === 'Tất cả' || sent === sentimentFilter;
              return matchKw && matchSent;
            });

            const releaseSentiment: DevSentiment | null = repo.latestRelease
              ? repo.latestRelease.sentiment ||
                classifyGithubUpdateSentiment(
                  `${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`
                )
              : null;

            const releaseKeywords = repo.latestRelease
              ? repo.latestRelease.matchedKeywords ||
                extractMatchedPearlKeywords(
                  `${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`,
                  repo.slug
                )
              : [];

            return (
              <article
                key={repo.slug}
                className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-semibold text-slate-50">
                      {safeRepoUrl ? (
                        <a
                          href={safeRepoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 transition-colors hover:text-sky-200"
                        >
                          <span>{repo.slug}</span>
                          <ArrowUpRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        </a>
                      ) : (
                        repo.slug
                      )}
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      {repo.label} · {repo.category} · Nhánh {repo.defaultBranch} · Cập nhật{' '}
                      {formatRelativeTimeVi(repo.pushedAt)}
                    </p>
                    <p className="mt-2 text-[13.5px] leading-[1.6] text-slate-300">{repo.description}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-5">
                    {!isDefault && (
                      <button
                        type="button"
                        onClick={() => onRemoveRepo(repo.slug)}
                        aria-label={`Xóa theo dõi ${repo.slug}`}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[#15243B] hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {repo.errorMessage && (
                  <p className="mt-3 text-xs text-amber-300">{repo.errorMessage}</p>
                )}

                <div className="mt-5 grid grid-cols-1 gap-6 border-t border-[#1C2D45] pt-4 lg:grid-cols-12">
                  {/* Latest Release */}
                  <div className="lg:col-span-5">
                    <h4 className="text-xs font-semibold text-slate-300">Bản phát hành mới nhất</h4>
                    {repo.latestRelease ? (
                      <div className="mt-2">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                          {safeReleaseUrl ? (
                            <a
                              href={safeReleaseUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-sm font-semibold text-sky-300 transition-colors hover:text-sky-200"
                            >
                              {repo.latestRelease.tagName}
                            </a>
                          ) : (
                            <span className="font-mono text-sm font-semibold text-sky-300">
                              {repo.latestRelease.tagName}
                            </span>
                          )}
                          {releaseSentiment && (
                            <span className={`font-semibold ${sentimentColor(releaseSentiment)}`}>
                              · {releaseSentiment}
                            </span>
                          )}
                          <span className="text-slate-400">
                            · {formatRelativeTimeVi(repo.latestRelease.publishedAt)}
                          </span>
                        </div>
                        {releaseKeywords.length > 0 && (
                          <p className="mt-1 font-mono text-xs text-slate-400">
                            {releaseKeywords.join(' ')}
                          </p>
                        )}
                        <p className="mt-1.5 line-clamp-3 text-[13px] leading-[1.6] text-slate-300">
                          {repo.latestRelease.notesPreview}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-400">
                        Kho này chưa tạo tag Release chính thức (cập nhật trực tiếp theo commit).
                      </p>
                    )}
                  </div>

                  {/* Recent Commits */}
                  <div className="lg:col-span-7">
                    <h4 className="text-xs font-semibold text-slate-300">
                      Commit gần đây ({filteredCommits.length})
                    </h4>
                    {filteredCommits.length > 0 ? (
                      <ul className="mt-2.5 divide-y divide-[#1C2D45]/70">
                        {filteredCommits.slice(0, 6).map((commit) => {
                          const commitHref = sanitizeExternalUrl(commit.url);
                          const sent =
                            commit.sentiment || classifyGithubUpdateSentiment(commit.message);
                          const kws =
                            commit.matchedKeywords ||
                            extractMatchedPearlKeywords(commit.message, repo.slug);

                          return (
                            <li
                              key={`${repo.slug}-${commit.sha}`}
                              className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 text-[13px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <span className={`text-xs font-semibold ${sentimentColor(sent)}`}>
                                  {sent}
                                </span>{' '}
                                <span className="text-slate-600">·</span>{' '}
                                {commitHref ? (
                                  <a
                                    href={commitHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono text-xs text-sky-300 hover:text-sky-200 hover:underline"
                                  >
                                    {commit.sha}
                                  </a>
                                ) : (
                                  <span className="font-mono text-xs text-sky-300">{commit.sha}</span>
                                )}{' '}
                                <span className="text-slate-200">{commit.message}</span>
                                {kws.length > 0 && (
                                  <span className="ml-2 font-mono text-xs text-slate-500">
                                    {kws.slice(0, 3).join(' ')}
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 text-xs text-slate-400 tabular-nums">
                                {commit.author} · {formatRelativeTimeVi(commit.date)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-slate-400">
                        Không có commit nào khớp bộ lọc từ khóa/sắc thái hiện tại.
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
