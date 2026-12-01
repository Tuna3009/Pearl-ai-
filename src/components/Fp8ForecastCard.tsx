import { ArrowUpRight, RefreshCw } from 'lucide-react';
import type { Fp8ForkForecast } from '../types/pearl';
import { formatRelativeTimeVi, sanitizeExternalUrl } from '../utils/pearlLogic';

interface Fp8ForecastCardProps {
  forecast: Fp8ForkForecast | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  compact?: boolean;
  onOpenFull?: () => void;
}

export function Fp8ForecastCard({
  forecast,
  loading,
  error,
  onRefresh,
  compact = false,
  onOpenFull,
}: Fp8ForecastCardProps) {
  return (
    <section
      aria-label="Phân tích và dự đoán thời điểm Pearl Fork lên FP8"
      className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
    >
      <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
            Phân tích chuyên sâu từ github.com/pearl-research-labs
            {forecast?.mainnetHeight
              ? ` · Mainnet #${forecast.mainnetHeight.toLocaleString('en-US')}`
              : ''}
          </p>
          <h2 className="mt-1.5 text-lg font-semibold text-slate-50">
            Nhận định AI Agent: Khi nào Pearl Fork lên FP8?
          </h2>
          {forecast?.updatedAt && (
            <p className="mt-1 text-xs text-slate-400">
              Đọc trực tiếp Release Notes &amp; Commit mới nhất · Cập nhật{' '}
              {formatRelativeTimeVi(forecast.updatedAt)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {compact && onOpenFull && (
            <button
              type="button"
              onClick={onOpenFull}
              className="whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-sky-300 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
            >
              Xem chi tiết kỹ thuật
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Phân tích lại tiến độ Hardfork FP8"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {loading ? 'Đang đọc GitHub...' : 'Phân tích lại'}
          </button>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      {loading && !forecast ? (
        <div className="mt-5 space-y-3">
          <div className="h-8 w-2/3 animate-pulse rounded bg-[#15243B]" />
          <div className="h-4 w-full animate-pulse rounded bg-[#15243B]/80" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-[#15243B]/80" />
        </div>
      ) : forecast ? (
        <div className="mt-5 space-y-5">
          {/* Headline Forecast Strip */}
          <div className="grid grid-cols-1 gap-5 border-b border-[#1C2D45] pb-5 md:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-slate-400">Dự đoán khung thời gian Mainnet</p>
              <p
                className="mt-1.5 text-[16px] font-semibold leading-snug text-amber-300"
                data-testid="fp8-estimated-window"
              >
                {forecast.estimatedMainnetWindow}
              </p>
              <p className="mt-1.5 text-xs text-slate-400">Độ tin cậy: {forecast.confidenceLabel}</p>
            </div>
            <div className="md:col-span-2">
              <p className="text-xs font-medium text-slate-400">Trạng thái hiện tại trong mã nguồn</p>
              <p className="mt-1.5 text-[15px] font-semibold text-slate-50">{forecast.currentStage}</p>
              <p className="mt-1.5 text-[13px] leading-[1.65] text-slate-300">
                {forecast.testnetSummary}
              </p>
            </div>
          </div>

          {/* Executive Technical Reasoning */}
          <div>
            <h3 className="text-xs font-semibold text-slate-300">Lập luận kỹ thuật từ nhịp độ Dev</h3>
            <p className="mt-2 text-[14px] leading-[1.7] text-slate-200">
              {forecast.executiveAnalysisVi}
            </p>
          </div>

          {!compact && (
            <>
              {/* Completed vs Blockers */}
              <div className="grid grid-cols-1 gap-6 border-t border-[#1C2D45] pt-5 lg:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-sky-300">
                    Hạng mục FP8 dev đã hoàn thành
                  </h3>
                  <ul className="mt-3 space-y-2.5 text-[13.5px] text-slate-300">
                    {forecast.completedMilestones.map((item, idx) => (
                      <li key={idx} className="flex gap-2.5 leading-[1.65]">
                        <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums pt-0.5">
                          0{idx + 1}.
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-amber-300">
                    Nút thắt còn lại trước khi chốt block Mainnet
                  </h3>
                  <ul className="mt-3 space-y-2.5 text-[13.5px] text-slate-300">
                    {forecast.remainingBlockers.map((item, idx) => (
                      <li key={idx} className="flex gap-2.5 leading-[1.65]">
                        <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums pt-0.5">
                          0{idx + 1}.
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Miner Preparation */}
              <div className="border-t border-[#1C2D45] pt-4">
                <h3 className="text-xs font-semibold text-sky-300">
                  Khuyến nghị chuẩn bị cho dàn GPU của bạn
                </h3>
                <p className="mt-2 text-[13.5px] leading-[1.68] text-slate-300">
                  {forecast.minerPreparationVi}
                </p>
              </div>

              {/* Direct GitHub Dev Evidence */}
              {forecast.evidence.length > 0 && (
                <div className="border-t border-[#1C2D45] pt-4">
                  <h3 className="text-xs font-semibold text-slate-300">
                    Bằng chứng Release &amp; Commit vừa đọc từ pearl-research-labs
                  </h3>
                  <ul className="mt-3 divide-y divide-[#1C2D45]/70 text-[13px]">
                    {forecast.evidence.map((ev, idx) => {
                      const safeHref = sanitizeExternalUrl(ev.url);
                      return (
                        <li
                          key={idx}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <span className="text-slate-400">
                              {ev.kind === 'release' ? 'Release' : 'Commit'} ·{' '}
                            </span>
                            {safeHref ? (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-200 transition-colors hover:text-sky-200"
                              >
                                {ev.title}
                              </a>
                            ) : (
                              <span className="text-slate-200">{ev.title}</span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                            <span>{ev.date ? formatRelativeTimeVi(ev.date) : ''}</span>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Mở ${ev.title} trên GitHub`}
                                className="text-slate-400 hover:text-sky-200"
                              >
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
