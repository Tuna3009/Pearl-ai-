import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import type {
  AgentBriefing,
  DevSentiment,
  Fp8ForkForecast,
  GithubFeedResponse,
  GpuRentalMarketSnapshot,
  NavSection,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  PriceAlertRule,
  ScanLogEntry,
  XNewsFeedResponse,
} from '../types/pearl';
import {
  classifyGithubUpdateSentiment,
  convertPrlToVndViaP2p,
  extractMatchedPearlKeywords,
  formatCompactUsd,
  formatRelativeTimeVi,
  formatUsd,
  formatVnd,
  PEARL_TRACKED_KEYWORDS,
  sanitizeExternalUrl,
  summarizeGithubSentiments,
} from '../utils/pearlLogic';
import { Fp8ForecastCard } from './Fp8ForecastCard';
import { GpuRentalSection, type RentalScenarioConfig } from './GpuRentalSection';
import { PerynPoolPanel } from './PerynPoolPanel';
import { PriceChart } from './PriceChart';

interface OverviewSectionProps {
  price: PearlPriceSnapshot | null;
  priceLoading: boolean;
  priceError: string | null;
  priceTickDirection: 'up' | 'down' | 'flat';
  effectiveP2pRate: number;
  customP2pRate: number | null;
  onChangeCustomP2pRate: (rate: number | null) => void;
  peryn: PerynMinerSnapshot | null;
  perynLoading: boolean;
  perynError: string | null;
  perynAddress: string;
  onChangePerynAddress: (address: string) => void;
  onRefreshPeryn: () => void;
  onSyncPerynToCalculator: (dailyPrl: number) => void;
  fp8: Fp8ForkForecast | null;
  fp8Loading: boolean;
  fp8Error: string | null;
  onRefreshFp8: () => void;
  github: GithubFeedResponse | null;
  githubLoading: boolean;
  news: XNewsFeedResponse | null;
  newsLoading: boolean;
  newsError: string | null;
  briefing: AgentBriefing | null;
  briefingLoading: boolean;
  briefingError: string | null;
  triggeredAlerts: PriceAlertRule[];
  scanLogs: ScanLogEntry[];
  onRefreshBriefing: () => void;
  rental: GpuRentalMarketSnapshot | null;
  rentalLoading: boolean;
  rentalError: string | null;
  rentalScenario: RentalScenarioConfig;
  onChangeRentalScenario: (next: RentalScenarioConfig) => void;
  onRefreshRental: () => void;
  onNavigate: (section: NavSection) => void;
}

interface FlatGithubActivityItem {
  id: string;
  repoSlug: string;
  kind: 'Release' | 'Commit';
  refCode: string;
  title: string;
  author: string;
  date: string;
  url: string;
  sentiment: DevSentiment;
  keywords: string[];
}

function sentimentColorClass(sentiment: DevSentiment): string {
  if (sentiment === 'Tích cực') return 'text-sky-300';
  if (sentiment === 'Tiêu cực') return 'text-rose-400';
  return 'text-slate-400';
}

export function OverviewSection({
  price,
  priceLoading,
  priceError,
  priceTickDirection,
  effectiveP2pRate,
  customP2pRate,
  onChangeCustomP2pRate,
  peryn,
  perynLoading,
  perynError,
  perynAddress,
  onChangePerynAddress,
  onRefreshPeryn,
  onSyncPerynToCalculator,
  fp8,
  fp8Loading,
  fp8Error,
  onRefreshFp8,
  github,
  githubLoading,
  news,
  newsLoading,
  newsError,
  briefing,
  briefingLoading,
  briefingError,
  triggeredAlerts,
  scanLogs,
  onRefreshBriefing,
  rental,
  rentalLoading,
  rentalError,
  rentalScenario,
  onChangeRentalScenario,
  onRefreshRental,
  onNavigate,
}: OverviewSectionProps) {
  const [editingP2p, setEditingP2p] = useState(false);
  const [p2pInput, setP2pInput] = useState(String(effectiveP2pRate));
  const [p2pError, setP2pError] = useState<string | null>(null);
  const [selectedKeyword, setSelectedKeyword] = useState<string>('Tất cả');
  const [selectedSentiment, setSelectedSentiment] = useState<'Tất cả' | DevSentiment>('Tất cả');

  const isPositive = (price?.change24hPercent ?? 0) >= 0;
  const effectivePriceVnd = convertPrlToVndViaP2p(1, price?.priceUsd, effectiveP2pRate);
  const safeGateSpotUrl = sanitizeExternalUrl(
    price?.gateTradeUrl || 'https://www.gate.com/trade/PEARL_USDT'
  );
  const safeGateP2pUrl = sanitizeExternalUrl(
    price?.p2p?.gateP2pUrl || 'https://www.gate.com/p2p/sell/USDT-VND'
  );

  const handleP2pSubmit = (e: FormEvent) => {
    e.preventDefault();
    const val = Math.round(Number(p2pInput.replace(/[.,\s]/g, '')));
    if (!Number.isFinite(val) || val < 20000 || val > 35000) {
      setP2pError('Nhập tỷ giá P2P hợp lệ từ 20,000 đến 35,000 VND/USDT.');
      return;
    }
    setP2pError(null);
    setEditingP2p(false);
    onChangeCustomP2pRate(val);
  };

  const priceColorClass =
    priceTickDirection === 'up'
      ? 'text-sky-200'
      : priceTickDirection === 'down'
        ? 'text-rose-300'
        : 'text-slate-50';

  // Flatten official Pearl team GitHub releases & commits with keyword + sentiment tags
  const allGithubUpdates = useMemo<FlatGithubActivityItem[]>(() => {
    const items: FlatGithubActivityItem[] = [];
    for (const repo of github?.repos || []) {
      if (repo.latestRelease) {
        const text = `${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`;
        items.push({
          id: `rel-${repo.slug}-${repo.latestRelease.tagName}`,
          repoSlug: repo.slug,
          kind: 'Release',
          refCode: repo.latestRelease.tagName,
          title: repo.latestRelease.name,
          author: 'pearl-research-labs',
          date: repo.latestRelease.publishedAt,
          url: repo.latestRelease.url,
          sentiment: repo.latestRelease.sentiment || classifyGithubUpdateSentiment(text),
          keywords:
            repo.latestRelease.matchedKeywords && repo.latestRelease.matchedKeywords.length > 0
              ? repo.latestRelease.matchedKeywords
              : extractMatchedPearlKeywords(text, repo.slug),
        });
      }
      for (const c of repo.recentCommits) {
        items.push({
          id: `com-${repo.slug}-${c.sha}`,
          repoSlug: repo.slug,
          kind: 'Commit',
          refCode: c.sha,
          title: c.message,
          author: c.author,
          date: c.date,
          url: c.url,
          sentiment: c.sentiment || classifyGithubUpdateSentiment(c.message),
          keywords:
            c.matchedKeywords && c.matchedKeywords.length > 0
              ? c.matchedKeywords
              : extractMatchedPearlKeywords(c.message, repo.slug),
        });
      }
    }
    return items.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }, [github]);

  const keywordMatchedUpdates = useMemo(() => {
    if (selectedKeyword === 'Tất cả') return allGithubUpdates;
    return allGithubUpdates.filter((item) => item.keywords.includes(selectedKeyword));
  }, [allGithubUpdates, selectedKeyword]);

  const activeSentimentSummary = useMemo(() => {
    if (selectedKeyword === 'Tất cả' && github?.sentimentSummary) {
      return github.sentimentSummary;
    }
    return summarizeGithubSentiments(keywordMatchedUpdates.map((item) => item.sentiment));
  }, [selectedKeyword, github?.sentimentSummary, keywordMatchedUpdates]);

  const filteredGithubUpdates = useMemo(() => {
    if (selectedSentiment === 'Tất cả') return keywordMatchedUpdates;
    return keywordMatchedUpdates.filter((item) => item.sentiment === selectedSentiment);
  }, [keywordMatchedUpdates, selectedSentiment]);

  const posPct =
    activeSentimentSummary.total > 0
      ? Math.round((activeSentimentSummary.positive / activeSentimentSummary.total) * 100)
      : 0;
  const neuPct =
    activeSentimentSummary.total > 0
      ? Math.round((activeSentimentSummary.neutral / activeSentimentSummary.total) * 100)
      : 0;
  const negPct =
    activeSentimentSummary.total > 0 ? Math.max(0, 100 - posPct - neuPct) : 0;

  return (
    <div className="space-y-6">
      {/* Triggered Price Alerts Banner (only visible when real thresholds cross) */}
      {triggeredAlerts.length > 0 && (
        <section
          aria-label="Cảnh báo giá PRL đã kích hoạt"
          className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-sm font-semibold text-amber-200">
              Cảnh báo giá PRL đã chạm ngưỡng ({triggeredAlerts.length})
            </p>
            <p className="mt-1 text-sm text-amber-100/80">
              {triggeredAlerts
                .map(
                  (a) =>
                    `${a.direction === 'above' ? 'Vượt trên' : 'Giảm dưới'} ${formatUsd(a.targetUsd, 3)}${a.note ? ` (${a.note})` : ''}`
                )
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('calculator')}
            className="shrink-0 whitespace-nowrap rounded-md border border-amber-400/40 px-3.5 py-2 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-500/20"
          >
            Quản lý cảnh báo
          </button>
        </section>
      )}

      {/* #1 FIRST: Live Daily Mining Profit & Workers (Peryn Pool) */}
      <PerynPoolPanel
        peryn={peryn}
        loading={perynLoading}
        error={perynError}
        currentPriceUsd={price?.priceUsd ?? null}
        usdToVnd={effectiveP2pRate}
        currentAddress={perynAddress}
        onChangeAddress={onChangePerynAddress}
        onRefresh={onRefreshPeryn}
        onSyncToCalculator={onSyncPerynToCalculator}
        priceTickDirection={priceTickDirection}
      />

      {/* #2 SECOND: Gate.io PEARL/USDT Live Price + P2P VND & AI Agent Briefing */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Price & P2P VND Panel (7 cols) */}
        <section
          aria-label="Giá PEARL/USDT trực tiếp sàn Gate.io và quy đổi P2P VND"
          className="flex flex-col justify-between rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6 xl:col-span-7"
        >
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
                  Gate.io Spot · PEARL/USDT · Cập nhật mỗi 5 giây
                </p>
                {priceLoading && !price ? (
                  <div className="mt-2 h-10 w-52 animate-pulse rounded bg-[#15243B]" />
                ) : (
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2
                      data-testid="gate-live-price-usd"
                      className={`font-mono text-3xl font-semibold tracking-tight tabular-nums transition-colors duration-300 sm:text-4xl ${priceColorClass}`}
                    >
                      {price?.priceUsd !== null && price?.priceUsd !== undefined
                        ? formatUsd(price.priceUsd, 4)
                        : 'Chưa có giá'}
                    </h2>
                    {price?.change24hPercent !== null && price?.change24hPercent !== undefined && (
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          isPositive ? 'text-sky-300' : 'text-rose-400'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {price.change24hPercent.toFixed(2)}% (24h)
                      </span>
                    )}
                  </div>
                )}

                {/* Direct Pearl -> VND Conversion using Live P2P USDT/VND */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                  <p
                    data-testid="gate-live-price-vnd"
                    className="font-mono text-[17px] font-semibold text-sky-300 tabular-nums"
                  >
                    {effectivePriceVnd !== null
                      ? `1 PRL ≈ ${formatVnd(effectivePriceVnd)}`
                      : 'Đang quy đổi VND'}
                  </p>
                  {price?.highestBidUsd && price?.lowestAskUsd && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#2C4266] bg-[#0B1526] px-2.5 py-1 font-mono text-xs tabular-nums">
                      <span className="text-slate-400">Bid</span>
                      <span className="font-semibold text-amber-300">
                        ${price.highestBidUsd.toFixed(4)}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">Ask</span>
                      <span className="font-semibold text-rose-300">
                        ${price.lowestAskUsd.toFixed(4)}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-end gap-2 text-right text-xs">
                <p className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 font-mono font-semibold text-amber-200 tabular-nums">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  {price?.updatedAt
                    ? `Nhịp giá: ${new Date(price.updatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}`
                    : 'Đang tải'}
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {safeGateSpotUrl && (
                    <a
                      href={safeGateSpotUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-indigo-400/45 bg-indigo-500/15 px-3 py-1 font-semibold text-indigo-200 transition-colors hover:border-indigo-300/70 hover:bg-indigo-500/25 hover:text-white"
                    >
                      Gate Spot
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {safeGateP2pUrl && (
                    <a
                      href={safeGateP2pUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/15 px-3 py-1 font-semibold text-amber-200 transition-colors hover:border-amber-300/70 hover:bg-amber-500/25 hover:text-white"
                    >
                      Gate P2P
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            {priceError && (
              <p className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {priceError}
              </p>
            )}

            <PriceChart
              points={price?.history || []}
              isPositive={isPositive}
              effectiveP2pRate={effectiveP2pRate}
            />
          </div>

          {/* Live P2P USDT -> VND Exchange Rate Strip */}
          <div className="mt-4 border-t border-[#1C2D45] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <div className="min-w-0">
                <p className="font-medium text-slate-200">
                  Tỷ giá P2P USDT → VND:{' '}
                  <span
                    data-testid="live-p2p-usdt-vnd"
                    className="font-mono font-semibold text-sky-300 tabular-nums"
                  >
                    {effectiveP2pRate.toLocaleString('vi-VN')} ₫/USDT
                  </span>
                  {customP2pRate ? (
                    <span className="ml-1.5 text-xs text-amber-300">(Tùy chỉnh Gate P2P)</span>
                  ) : price?.p2p?.buyUsdtVnd ? (
                    <span className="ml-1.5 font-mono text-xs text-slate-400 tabular-nums">
                      · Mua vào: {price.p2p.buyUsdtVnd.toLocaleString('vi-VN')} ₫
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {price?.p2p?.quotes && price.p2p.quotes.length > 0
                    ? price.p2p.quotes
                        .map(
                          (q) =>
                            `${q.exchange}: ${q.sellUsdtVnd ? q.sellUsdtVnd.toLocaleString('vi-VN') : '—'} ₫`
                        )
                        .join(' · ')
                    : price?.p2p?.sourceLabel || 'Tự động cập nhật theo sổ lệnh P2P USDT/VND'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {customP2pRate !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeCustomP2pRate(null);
                      setEditingP2p(false);
                    }}
                    className="whitespace-nowrap text-xs font-medium text-sky-300 transition-colors hover:text-sky-200"
                  >
                    Dùng P2P tự động
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setP2pInput(String(effectiveP2pRate));
                    setP2pError(null);
                    setEditingP2p((v) => !v);
                  }}
                  className="whitespace-nowrap rounded-md border border-[#243957] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B]"
                >
                  {editingP2p ? 'Đóng' : 'Chỉnh tỷ giá P2P'}
                </button>
              </div>
            </div>

            {editingP2p && (
              <form onSubmit={handleP2pSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <label htmlFor="custom-p2p-input" className="sr-only">
                  Nhập tỷ giá P2P USDT/VND trên sàn Gate
                </label>
                <input
                  id="custom-p2p-input"
                  type="number"
                  min="20000"
                  max="35000"
                  step="10"
                  value={p2pInput}
                  onChange={(e) => {
                    setP2pInput(e.target.value);
                    if (p2pError) setP2pError(null);
                  }}
                  placeholder="VD: 26500"
                  className="min-w-0 flex-1 rounded-md border border-[#243957] bg-[#09111E] px-3 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="shrink-0 whitespace-nowrap rounded-md bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
                >
                  Áp dụng VND/USDT
                </button>
              </form>
            )}
            {p2pError && (
              <p role="alert" className="mt-1.5 text-xs text-rose-400">
                {p2pError}
              </p>
            )}
          </div>

          {/* 4-column flat KPI strip separated by subtle hairlines */}
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#1C2D45] pt-4 sm:grid-cols-4">
            <div>
              <p className="text-xs font-medium text-slate-400">KL 24h (Gate)</p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {formatCompactUsd(price?.volume24hUsd)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Cao / Thấp 24h</p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {price?.high24hUsd && price?.low24hUsd
                  ? `$${price.low24hUsd.toFixed(3)}–$${price.high24hUsd.toFixed(3)}`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Vốn hóa ước tính</p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {formatCompactUsd(price?.marketCapUsd)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Phần thưởng khối</p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {price?.blockRewardPrl ? `${price.blockRewardPrl.toLocaleString('en-US')} PRL` : '2,132 PRL'}
              </p>
            </div>
          </div>

          {/* Latest Matched Gate Trades Strip */}
          {price?.recentTrades && price.recentTrades.length > 0 && (
            <div className="mt-4 border-t border-[#1C2D45]/80 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Khớp lệnh Gate.io gần nhất:</span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                  {price.recentTrades.slice(0, 4).map((t) => (
                    <span key={t.id} className={t.side === 'buy' ? 'text-sky-300' : 'text-rose-400'}>
                      {t.side === 'buy' ? 'Mua' : 'Bán'} ${t.price.toFixed(4)} ({t.amount.toFixed(1)} PRL)
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* AI Agent Miner Briefing (5 cols) */}
        <section className="flex flex-col justify-between rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6 xl:col-span-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
                  Bản tin tổng hợp AI Agent
                </p>
                <h2 className="mt-1.5 text-lg font-semibold leading-snug text-slate-50">
                  {briefing?.headline || 'Phân tích nhanh cho thợ đào Pearl'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onRefreshBriefing}
                disabled={briefingLoading}
                aria-label="Phân tích lại bản tin AI Agent"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${briefingLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Tổng hợp lại
              </button>
            </div>

            {briefing?.minerAction && (
              <p className="mt-2.5 text-xs text-slate-400">
                Khuyến nghị:{' '}
                <span
                  className={`font-semibold ${
                    briefing.minerAction === 'Nên cập nhật ngay'
                      ? 'text-amber-300'
                      : briefing.minerAction === 'Vận hành ổn định'
                        ? 'text-sky-300'
                        : 'text-sky-200'
                  }`}
                >
                  {briefing.minerAction}
                </span>
                {' · '}
                {formatRelativeTimeVi(briefing.updatedAt)}
              </p>
            )}

            {briefingError && (
              <p className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {briefingError}
              </p>
            )}

            {briefingLoading && !briefing ? (
              <div className="mt-5 space-y-3">
                <div className="h-4 w-full animate-pulse rounded bg-[#15243B]" />
                <div className="h-4 w-5/6 animate-pulse rounded bg-[#15243B]" />
                <div className="h-4 w-4/6 animate-pulse rounded bg-[#15243B]" />
              </div>
            ) : briefing ? (
              <div className="mt-4 space-y-4">
                <p className="text-[13.5px] leading-[1.68] text-slate-300">
                  {briefing.executiveSummary}
                </p>

                {briefing.recommendedSteps.length > 0 && (
                  <div className="border-t border-[#1C2D45] pt-4">
                    <h3 className="text-xs font-semibold text-slate-200">Hành động đề xuất</h3>
                    <ol className="mt-2.5 space-y-2.5 text-[13.5px] text-slate-300">
                      {briefing.recommendedSteps.map((step, i) => (
                        <li key={i} className="flex gap-2.5 leading-[1.6]">
                          <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums pt-0.5">
                            0{i + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-4 text-[13.5px] leading-[1.65] text-slate-400">
                AI Agent sẽ tự động tổng hợp dữ liệu ngay khi hoàn tất quét dàn đào Peryn, giá Gate.io, GitHub Team Pearl và tin tức X.
              </p>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-[#1C2D45] pt-4">
            <span className="text-xs text-slate-400">
              Cần hỏi sâu hơn về FP8 hoặc lợi nhuận dàn đào?
            </span>
            <button
              type="button"
              onClick={() => onNavigate('agent')}
              className="whitespace-nowrap text-xs font-semibold text-sky-300 transition-colors hover:text-sky-200"
            >
              Mở khung chat Agent
            </button>
          </div>
        </section>
      </div>

      {/* #3 THIRD: Official Pearl Team GitHub Updates (Keywords + Sentiment) & FP8 Forecast */}
      <section
        aria-label="Cập nhật GitHub Team Pearl theo từ khóa và tổng hợp sắc thái"
        className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
      >
        <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
              GitHub chính thức Team Pearl · github.com/pearl-research-labs
            </p>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-50">
              Cập nhật GitHub Pearl theo từ khóa &amp; Tổng hợp sắc thái
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
              Theo dõi kho mã nguồn của đội ngũ Pearl (pearl, pips, blockbook) theo #pearl, #prl, #pearlcoin, #fp8, pearl.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('github')}
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-sky-300 transition-colors hover:text-sky-200"
          >
            Xem toàn bộ GitHub ({github?.repos.length ?? 0} kho)
          </button>
        </div>

        {/* Auto-Synthesized Sentiment Breakdown Bar */}
        <div
          data-testid="github-sentiment-summary"
          className="mt-4 border-b border-[#1C2D45] pb-4"
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-5">
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-xs tabular-nums">
                <span className="text-sky-300">
                  Tích cực: <strong>{activeSentimentSummary.positive}</strong> ({posPct}%)
                </span>
                <span className="text-slate-300">
                  Trung lập: <strong>{activeSentimentSummary.neutral}</strong> ({neuPct}%)
                </span>
                <span className="text-rose-400">
                  Tiêu cực: <strong>{activeSentimentSummary.negative}</strong> ({negPct}%)
                </span>
              </div>
              <div
                aria-label="Biểu đồ tỷ lệ sắc thái cập nhật GitHub Pearl"
                className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[#182942]"
              >
                <div className="bg-sky-400 transition-all" style={{ width: `${posPct}%` }} />
                <div className="bg-slate-500 transition-all" style={{ width: `${neuPct}%` }} />
                <div className="bg-rose-400 transition-all" style={{ width: `${negPct}%` }} />
              </div>
            </div>
            <p className="text-[13px] leading-[1.6] text-slate-300 lg:col-span-7">
              {activeSentimentSummary.summaryVi}
            </p>
          </div>
        </div>

        {/* Interactive Keyword & Sentiment Filters */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1">
            {(['Tất cả', ...PEARL_TRACKED_KEYWORDS] as const).map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => setSelectedKeyword(kw)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                  selectedKeyword === kw
                    ? 'bg-[#182942] text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {kw}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09111E] p-1">
            {(['Tất cả', 'Tích cực', 'Trung lập', 'Tiêu cực'] as const).map((sent) => (
              <button
                key={sent}
                type="button"
                onClick={() => setSelectedSentiment(sent)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  selectedSentiment === sent
                    ? 'bg-[#182942] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sent}
              </button>
            ))}
          </div>
        </div>

        {githubLoading && !github ? (
          <div className="mt-4 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-[#15243B]" />
            ))}
          </div>
        ) : filteredGithubUpdates.length === 0 ? (
          <p className="mt-4 text-[13px] text-slate-400">
            Không có cập nhật GitHub nào khớp bộ lọc từ khóa &ldquo;{selectedKeyword}&rdquo; và sắc thái &ldquo;{selectedSentiment}&rdquo;.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[#1C2D45]/80">
            {filteredGithubUpdates.slice(0, 7).map((item) => {
              const safeHref = sanitizeExternalUrl(item.url);
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-1.5 py-3.5 first:pt-1.5 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                      <span className={`font-semibold ${sentimentColorClass(item.sentiment)}`}>
                        {item.sentiment}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-slate-400">{item.repoSlug}</span>
                      <span className="text-slate-600">·</span>
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono font-semibold text-sky-300 hover:text-sky-200 hover:underline"
                        >
                          {item.kind === 'Release' ? `Release ${item.refCode}` : item.refCode}
                        </a>
                      ) : (
                        <span className="font-mono text-sky-300">{item.refCode}</span>
                      )}
                      {item.keywords.length > 0 && (
                        <span className="font-mono text-slate-500">
                          {item.keywords.slice(0, 4).join(' ')}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-[14px] text-slate-100">
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="transition-colors hover:text-sky-200"
                        >
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                    </p>
                  </div>

                  <span className="shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                    {item.author} · {formatRelativeTimeVi(item.date)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* FP8 Hardfork Forecast Digest (Directly paired with Pearl Team GitHub) */}
      <Fp8ForecastCard
        forecast={fp8}
        loading={fp8Loading}
        error={fp8Error}
        onRefresh={onRefreshFp8}
        compact
        onOpenFull={() => onNavigate('github')}
      />

      {/* #4 FOURTH: Mining Pearl vs AI GPU Rental (4x RTX 5070 Ti on Clore.ai & Vast.ai) */}
      <GpuRentalSection
        rental={rental}
        loading={rentalLoading}
        error={rentalError}
        peryn={peryn}
        price={price}
        effectiveP2pRate={effectiveP2pRate}
        scenario={rentalScenario}
        onChangeScenario={onChangeRentalScenario}
        onRefresh={onRefreshRental}
        compact
        onOpenFull={() => onNavigate('rental')}
      />

      {/* #5 FIFTH: Latest X / Twitter Signals */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#1C2D45] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Tin nóng trên X &amp; Cộng đồng PRL
            </h2>
            <p className="mt-1 text-[13px] text-slate-400">
              AI Agent lọc tin theo #pearl, #prl, #pearlcoin, #fp8 trên X (@prlnet)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('news')}
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-sky-300 transition-colors hover:text-sky-200"
          >
            Mở luồng tin ({news?.items.length ?? 0})
          </button>
        </div>

        {newsError && (
          <p className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {newsError}
          </p>
        )}

        {newsLoading && !news ? (
          <div className="mt-4 space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded bg-[#15243B]" />
            ))}
          </div>
        ) : news && news.items.length > 0 ? (
          <ul className="divide-y divide-[#1C2D45]/80">
            {news.items.slice(0, 4).map((item) => {
              const safeHref = sanitizeExternalUrl(item.sourceUrl);
              const sentimentColor =
                item.sentiment === 'Tích cực'
                  ? 'text-sky-300'
                  : item.sentiment === 'Cảnh báo'
                    ? 'text-amber-300'
                    : 'text-slate-400';

              return (
                <li key={item.id} className="py-4 first:pt-4 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-400">
                        <span className="font-medium text-slate-200">{item.authorOrHandle}</span>
                        {' · '}
                        {item.category}
                        {' · '}
                        <span className={`font-medium ${sentimentColor}`}>{item.sentiment}</span>
                        {' · '}
                        {item.publishedLabel}
                      </p>
                      <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-slate-50">
                        {safeHref ? (
                          <a
                            href={safeHref}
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
                      <p className="mt-1.5 line-clamp-2 text-[13px] leading-[1.6] text-slate-300">
                        {item.summary}
                      </p>
                    </div>
                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Mở nguồn bài viết: ${item.headline}`}
                        className="shrink-0 p-1 text-slate-400 transition-colors hover:text-sky-200"
                      >
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-4 text-[13.5px] text-slate-400">
            Chưa có bài đăng mới nào được trích xuất. Nhấn &ldquo;Quét dữ liệu ngay&rdquo; để AI Agent tìm kiếm trên X.
          </p>
        )}
      </section>

      {/* Compact Real Agent Scan History */}
      {scanLogs.length > 0 && (
        <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5">
          <h2 className="text-sm font-semibold text-slate-200">Nhật ký quét tự động gần đây</h2>
          <ul className="mt-3 divide-y divide-[#1C2D45]/70 text-xs">
            {scanLogs.slice(0, 5).map((log) => (
              <li key={log.id} className="flex items-center justify-between gap-4 py-2.5">
                <span
                  className={
                    log.kind === 'alert'
                      ? 'text-amber-300'
                      : log.kind === 'error'
                        ? 'text-rose-300'
                        : 'text-slate-300'
                  }
                >
                  {log.message}
                </span>
                <span className="shrink-0 font-mono text-slate-400 tabular-nums">
                  {formatRelativeTimeVi(log.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
