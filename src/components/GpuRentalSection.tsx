import { useMemo, useState } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import type {
  GpuRentalMarketSnapshot,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
} from '../types/pearl';
import {
  CLORE_5070TI_MARKETPLACE_URL,
  compareMiningVsAiRental,
  formatRelativeTimeVi,
  formatUsd,
  formatVnd,
  sanitizeExternalUrl,
  VAST_5070TI_MARKETPLACE_URL,
} from '../utils/pearlLogic';

export interface RentalScenarioConfig {
  pricingMode: 'floor' | 'median';
  cloreUtilizationPercent: number;
  vastUtilizationPercent: number;
  cloreHostFeePercent: number;
  vastHostFeePercent: number;
  miningPowerWatts: number;
  rentalPowerWatts: number;
  electricityCostVndPerKwh: number;
}

export const DEFAULT_RENTAL_SCENARIO: RentalScenarioConfig = {
  pricingMode: 'floor',
  cloreUtilizationPercent: 70,
  vastUtilizationPercent: 75,
  cloreHostFeePercent: 10,
  vastHostFeePercent: 25,
  miningPowerWatts: 1100,
  rentalPowerWatts: 900,
  electricityCostVndPerKwh: 3100,
};

interface GpuRentalSectionProps {
  rental: GpuRentalMarketSnapshot | null;
  loading: boolean;
  error: string | null;
  peryn: PerynMinerSnapshot | null;
  price: PearlPriceSnapshot | null;
  effectiveP2pRate: number;
  scenario: RentalScenarioConfig;
  onChangeScenario: (next: RentalScenarioConfig) => void;
  onRefresh: () => void;
  compact?: boolean;
  onOpenFull?: () => void;
}

export function GpuRentalSection({
  rental,
  loading,
  error,
  peryn,
  price,
  effectiveP2pRate,
  scenario,
  onChangeScenario,
  onRefresh,
  compact = false,
  onOpenFull,
}: GpuRentalSectionProps) {
  const [showCustomControls, setShowCustomControls] = useState(false);

  const pearlDailyGrossUsd = useMemo(() => {
    if (!peryn || !price?.priceUsd) return 0;
    return peryn.estimatedDailyPrl * price.priceUsd;
  }, [peryn, price?.priceUsd]);

  const cloreGrossUsd =
    scenario.pricingMode === 'median'
      ? (rental?.clore.medianDailyUsd ?? rental?.clore.floorDailyUsd ?? null)
      : (rental?.clore.floorDailyUsd ?? null);

  const vastGrossUsd =
    scenario.pricingMode === 'median'
      ? (rental?.vast.medianDailyUsd ?? rental?.vast.floorDailyUsd ?? null)
      : (rental?.vast.floorDailyUsd ?? null);

  const comparison = useMemo(
    () =>
      compareMiningVsAiRental({
        pearlDailyGrossUsd,
        cloreDailyGrossUsd: cloreGrossUsd,
        vastDailyGrossUsd: vastGrossUsd,
        usdToVnd: effectiveP2pRate,
        electricityCostVndPerKwh: scenario.electricityCostVndPerKwh,
        miningPowerWatts: scenario.miningPowerWatts,
        rentalPowerWatts: scenario.rentalPowerWatts,
        cloreHostFeePercent: scenario.cloreHostFeePercent,
        vastHostFeePercent: scenario.vastHostFeePercent,
        cloreUtilizationPercent: scenario.cloreUtilizationPercent,
        vastUtilizationPercent: scenario.vastUtilizationPercent,
      }),
    [pearlDailyGrossUsd, cloreGrossUsd, vastGrossUsd, effectiveP2pRate, scenario]
  );

  const safeCloreUrl = sanitizeExternalUrl(
    rental?.clore.marketplaceUrl || CLORE_5070TI_MARKETPLACE_URL
  );
  const safeVastUrl = sanitizeExternalUrl(
    rental?.vast.marketplaceUrl || VAST_5070TI_MARKETPLACE_URL
  );

  const optionsList = [
    {
      data: comparison.pearl,
      subMetric: peryn
        ? `${peryn.estimatedDailyPrl.toFixed(2)} PRL/ngày · 24/24`
        : 'Đang đồng bộ Peryn',
      linkUrl: null as string | null,
      linkLabel: null as string | null,
    },
    {
      data: comparison.clore,
      subMetric:
        rental?.clore.floorDailyUsd !== null && rental?.clore.floorDailyUsd !== undefined
          ? `Sàn ${formatUsd(rental.clore.floorDailyUsd, 2)}/ngày · Đang thuê ${rental.clore.rentedMatchingRigs}/${rental.clore.totalMatchingRigs} dàn 4x`
          : rental?.clore.errorMessage || 'Đang tải Clore.ai...',
      linkUrl: safeCloreUrl,
      linkLabel: 'Mở Clore.ai',
    },
    {
      data: comparison.vast,
      subMetric:
        rental?.vast.floorHourlyUsd !== null && rental?.vast.floorHourlyUsd !== undefined
          ? `Sàn ${formatUsd(rental.vast.floorHourlyUsd, 3)}/giờ (${formatUsd(rental.vast.floorDailyUsd, 2)}/ngày) · ${rental.vast.availableMatchingRigs} dàn đang mở`
          : rental?.vast.errorMessage || 'Đang tải Vast.ai...',
      linkUrl: safeVastUrl,
      linkLabel: 'Mở Vast.ai',
    },
  ];

  // Compact card for Overview
  if (compact) {
    return (
      <section
        aria-label="So sánh lợi nhuận Đào Pearl và Cho thuê AI dàn 4x RTX 5070 Ti"
        className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
      >
        <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
              Quyết định vận hành dàn 4x RTX 5070 Ti · Clore.ai &amp; Vast.ai trực tiếp
            </p>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-50">
              {loading && !rental
                ? 'Đang so sánh Đào Pearl vs Cho thuê AI (4x RTX 5070 Ti)...'
                : comparison.verdictHeadlineVi}
            </h2>
            <p className="mt-1 text-[13px] leading-[1.6] text-slate-400">
              Đã trừ phí sàn (Clore {scenario.cloreHostFeePercent}%, Vast {scenario.vastHostFeePercent}%), tiền điện {scenario.electricityCostVndPerKwh.toLocaleString('vi-VN')} ₫/kWh và tỷ lệ kín khách (Clore {scenario.cloreUtilizationPercent}%, Vast {scenario.vastUtilizationPercent}%).
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenFull && (
              <button
                type="button"
                onClick={onOpenFull}
                className="whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-sky-300 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
              >
                Mở sổ giá &amp; tùy chỉnh
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Cập nhật giá thuê AI trên Clore.ai và Vast.ai"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Cập nhật
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {optionsList.map(({ data, subMetric, linkUrl, linkLabel }) => {
            const isBest = comparison.bestOptionId === data.id && data.available;
            return (
              <div
                key={data.id}
                className={`rounded-lg border p-4 ${
                  isBest
                    ? 'border-sky-400/45 bg-[#12243B]'
                    : 'border-[#1C2D45] bg-[#09111E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-medium text-slate-200">{data.label}</p>
                  {isBest && (
                    <span className="text-xs font-semibold text-sky-300">Hiệu quả nhất</span>
                  )}
                </div>
                <p
                  className={`mt-2 font-mono text-[22px] font-semibold tracking-tight tabular-nums ${
                    isBest ? 'text-sky-300' : 'text-slate-50'
                  }`}
                >
                  {data.available ? `${formatVnd(data.netDailyVnd)}/ngày` : '—'}
                </p>
                <p className="mt-1 font-mono text-xs text-slate-300 tabular-nums">
                  {data.available
                    ? `${formatUsd(data.netDailyUsd, 2)} ròng · ${formatVnd(data.netMonthlyVnd)}/tháng`
                    : 'Đang chờ dữ liệu'}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{subMetric}</p>
                {linkUrl && linkLabel && (
                  <a
                    href={linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2.5 inline-flex items-center gap-0.5 text-xs font-semibold text-sky-300 transition-colors hover:text-sky-200"
                  >
                    {linkLabel}
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  // Full Dedicated View ("Thuê AI 5070 Ti")
  return (
    <div className="space-y-6">
      {/* Top Verdict & Direct Links Header */}
      <section
        aria-label="Phân tích so sánh Đào Pearl và Cho thuê AI dàn 4x RTX 5070 Ti"
        className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
      >
        <div className="flex flex-col gap-4 border-b border-[#1C2D45] pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
              Dàn mục tiêu: 4x NVIDIA GeForce RTX 5070 Ti · Tỷ giá P2P{' '}
              {effectiveP2pRate.toLocaleString('vi-VN')} ₫/USDT
              {rental?.updatedAt ? ` · Cập nhật ${formatRelativeTimeVi(rental.updatedAt)}` : ''}
            </p>
            <h2
              data-testid="rental-verdict-headline"
              className="mt-1.5 text-xl font-semibold text-slate-50"
            >
              {loading && !rental
                ? 'Đang quét giá thị trường Clore.ai & Vast.ai...'
                : comparison.verdictHeadlineVi}
            </h2>
            <p className="mt-2 max-w-3xl text-[14px] leading-[1.68] text-slate-300">
              {comparison.verdictDetailVi}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {safeCloreUrl && (
              <a
                href={safeCloreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
              >
                Clore.ai 5070 Ti
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
            {safeVastUrl && (
              <a
                href={safeVastUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
              >
                Vast.ai 4x 5070 Ti
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Quét lại giá cho thuê AI trên Clore và Vast"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Quét giá thuê
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-4 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}

        {/* 3-Column Financial Comparison Matrix */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {optionsList.map(({ data, subMetric }) => {
            const isBest = comparison.bestOptionId === data.id && data.available;
            return (
              <div
                key={data.id}
                data-testid={`rental-card-${data.id}`}
                className={`rounded-lg border p-5 ${
                  isBest
                    ? 'border-sky-400/50 bg-[#12243B]'
                    : 'border-[#1C2D45] bg-[#09111E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-slate-100">{data.label}</h3>
                  {isBest && (
                    <span className="text-xs font-semibold text-sky-300">Lựa chọn tối ưu</span>
                  )}
                </div>

                <p
                  className={`mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                    isBest ? 'text-sky-300' : 'text-slate-50'
                  }`}
                >
                  {data.available ? `${formatVnd(data.netDailyVnd)}` : '—'}
                  <span className="ml-1 text-xs font-normal text-slate-400">/ngày ròng</span>
                </p>

                <p className="mt-1 font-mono text-xs text-slate-300 tabular-nums">
                  {data.available
                    ? `${formatUsd(data.netDailyUsd, 2)}/ngày · Ước tính ${formatVnd(data.netMonthlyVnd)}/tháng`
                    : 'Chưa có dữ liệu'}
                </p>

                <dl className="mt-4 space-y-2 border-t border-[#1C2D45] pt-3 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Doanh thu gộp (100%)</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">
                      {data.available ? `${formatUsd(data.grossDailyUsd, 2)}/ngày` : '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Phí sàn / Tỷ lệ kín khách</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">
                      {data.platformFeePercent}% · {data.utilizationPercent}%
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-400">Tiền điện ({data.powerWatts}W TB)</dt>
                    <dd className="font-mono text-rose-300 tabular-nums">
                      -{formatVnd(data.dailyPowerCostVnd)}/ngày
                    </dd>
                  </div>
                </dl>

                <p className="mt-3 border-t border-[#1C2D45]/80 pt-3 text-xs leading-relaxed text-slate-400">
                  {subMetric}
                </p>
              </div>
            );
          })}
        </div>

        {/* Interactive Scenario Controls */}
        <div className="mt-6 border-t border-[#1C2D45] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-slate-100">
                Giả lập kịch bản cho thuê dàn 4x RTX 5070 Ti
              </h3>
              <p className="mt-0.5 text-[13px] text-slate-400">
                Thay đổi tỷ lệ có khách thuê, mốc giá sàn/trung vị, phí sàn và tiền điện để xem khi nào nên chuyển dàn sang cho thuê AI.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-[#09111E] p-1">
                <button
                  type="button"
                  onClick={() => onChangeScenario({ ...scenario, pricingMode: 'floor' })}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    scenario.pricingMode === 'floor'
                      ? 'bg-[#182942] text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Giá sàn cạnh tranh
                </button>
                <button
                  type="button"
                  onClick={() => onChangeScenario({ ...scenario, pricingMode: 'median' })}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    scenario.pricingMode === 'median'
                      ? 'bg-[#182942] text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Giá trung vị (Median)
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowCustomControls((v) => !v)}
                className="whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B]"
              >
                {showCustomControls ? 'Ẩn cấu hình điện & phí' : 'Chỉnh điện & phí sàn'}
              </button>
            </div>
          </div>

          {/* Quick Utilization Presets + Sliders */}
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <label htmlFor="clore-util-range" className="font-medium text-slate-200">
                  Tỷ lệ có khách thuê trên Clore.ai
                </label>
                <span className="font-mono font-semibold text-sky-300 tabular-nums">
                  {scenario.cloreUtilizationPercent}%
                </span>
              </div>
              <input
                id="clore-util-range"
                type="range"
                min={10}
                max={100}
                step={5}
                value={scenario.cloreUtilizationPercent}
                onChange={(e) =>
                  onChangeScenario({
                    ...scenario,
                    cloreUtilizationPercent: Number(e.target.value),
                  })
                }
                className="mt-2.5 w-full accent-sky-400"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  Thực tế Clore 4x 5070 Ti hiện tại:{' '}
                  <strong className="font-mono text-slate-200">
                    {rental?.clore.matchingOccupancyPercent !== null &&
                    rental?.clore.matchingOccupancyPercent !== undefined
                      ? `${rental.clore.matchingOccupancyPercent}% (${rental.clore.rentedMatchingRigs}/${rental.clore.totalMatchingRigs})`
                      : '—'}
                  </strong>
                </span>
                {rental?.clore.all5070TiOccupancyPercent !== null &&
                  rental?.clore.all5070TiOccupancyPercent !== undefined && (
                    <span>
                      Toàn bộ 5070 Ti: {rental.clore.all5070TiOccupancyPercent}%
                    </span>
                  )}
              </div>
            </div>

            <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <label htmlFor="vast-util-range" className="font-medium text-slate-200">
                  Tỷ lệ có khách thuê trên Vast.ai
                </label>
                <span className="font-mono font-semibold text-sky-300 tabular-nums">
                  {scenario.vastUtilizationPercent}%
                </span>
              </div>
              <input
                id="vast-util-range"
                type="range"
                min={10}
                max={100}
                step={5}
                value={scenario.vastUtilizationPercent}
                onChange={(e) =>
                  onChangeScenario({
                    ...scenario,
                    vastUtilizationPercent: Number(e.target.value),
                  })
                }
                className="mt-2.5 w-full accent-sky-400"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-400">Kịch bản nhanh:</span>
                {[
                  { label: 'Thấp 40%', clore: 40, vast: 40 },
                  { label: 'Trung bình 70%', clore: 70, vast: 75 },
                  { label: 'Kín lịch 95%', clore: 95, vast: 95 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onChangeScenario({
                        ...scenario,
                        cloreUtilizationPercent: preset.clore,
                        vastUtilizationPercent: preset.vast,
                      })
                    }
                    className="rounded border border-[#243957] px-2 py-0.5 text-xs text-slate-300 transition-colors hover:border-sky-400/50 hover:text-sky-200"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {showCustomControls && (
            <div className="mt-4 grid grid-cols-2 gap-4 rounded-lg border border-[#1C2D45] bg-[#09111E] p-4 sm:grid-cols-5">
              <div>
                <label htmlFor="clore-fee-input" className="block text-xs text-slate-400">
                  Phí Clore (%)
                </label>
                <input
                  id="clore-fee-input"
                  type="number"
                  min={0}
                  max={40}
                  step={0.5}
                  value={scenario.cloreHostFeePercent}
                  onChange={(e) =>
                    onChangeScenario({
                      ...scenario,
                      cloreHostFeePercent: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-[#243957] bg-[#101C2E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="vast-fee-input" className="block text-xs text-slate-400">
                  Phí Vast.ai (%)
                </label>
                <input
                  id="vast-fee-input"
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={scenario.vastHostFeePercent}
                  onChange={(e) =>
                    onChangeScenario({
                      ...scenario,
                      vastHostFeePercent: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-[#243957] bg-[#101C2E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="mining-watts-input" className="block text-xs text-slate-400">
                  Điện đào Pearl (W)
                </label>
                <input
                  id="mining-watts-input"
                  type="number"
                  min={100}
                  max={5000}
                  step={50}
                  value={scenario.miningPowerWatts}
                  onChange={(e) =>
                    onChangeScenario({
                      ...scenario,
                      miningPowerWatts: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-[#243957] bg-[#101C2E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rental-watts-input" className="block text-xs text-slate-400">
                  Điện thuê AI (W)
                </label>
                <input
                  id="rental-watts-input"
                  type="number"
                  min={100}
                  max={5000}
                  step={50}
                  value={scenario.rentalPowerWatts}
                  onChange={(e) =>
                    onChangeScenario({
                      ...scenario,
                      rentalPowerWatts: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-[#243957] bg-[#101C2E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="elec-price-input" className="block text-xs text-slate-400">
                  Giá điện (₫/kWh)
                </label>
                <input
                  id="elec-price-input"
                  type="number"
                  min={0}
                  max={10000}
                  step={100}
                  value={scenario.electricityCostVndPerKwh}
                  onChange={(e) =>
                    onChangeScenario({
                      ...scenario,
                      electricityCostVndPerKwh: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="mt-1.5 w-full rounded border border-[#243957] bg-[#101C2E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Two Live Orderbook Tables Side by Side */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Clore.ai 4x RTX 5070 Ti Live Market */}
        <section
          aria-label="Sổ giá cho thuê 4x RTX 5070 Ti trực tiếp trên Clore.ai"
          className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#1C2D45] pb-4">
            <div>
              <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
                Clore.ai Marketplace · Sắp xếp giá tăng dần
              </p>
              <h3 className="mt-1.5 text-base font-semibold text-slate-50">
                Dàn 4x RTX 5070 Ti trên Clore.ai ({rental?.clore.totalMatchingRigs ?? 0} dàn)
              </h3>
              {rental?.clore.all5070TiTotalRigs !== null &&
                rental?.clore.all5070TiTotalRigs !== undefined && (
                  <p className="mt-1 text-xs text-slate-400">
                    Đang có khách thuê: {rental.clore.rentedMatchingRigs}/{rental.clore.totalMatchingRigs} dàn 4x ({rental.clore.matchingOccupancyPercent ?? 0}%) · Toàn bộ 5070 Ti: {rental.clore.all5070TiRentedRigs}/{rental.clore.all5070TiTotalRigs} ({rental.clore.all5070TiOccupancyPercent ?? 0}%)
                  </p>
                )}
            </div>
            {safeCloreUrl && (
              <a
                href={safeCloreUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-semibold text-sky-300 hover:text-sky-200"
              >
                Xem sàn
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          {rental?.clore.errorMessage && (
            <p className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {rental.clore.errorMessage}
            </p>
          )}

          {loading && !rental ? (
            <div className="mt-4 space-y-2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-[#15243B]" />
              ))}
            </div>
          ) : rental && rental.clore.listings.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#1C2D45] text-xs text-slate-400">
                    <th className="pb-2.5 font-medium">Máy / Khu vực</th>
                    <th className="pb-2.5 text-right font-medium">Giá/ngày</th>
                    <th className="pb-2.5 text-right font-medium">Quy đổi VND</th>
                    <th className="pb-2.5 text-right font-medium">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D45]/70">
                  {rental.clore.listings.slice(0, 10).map((rig) => (
                    <tr key={rig.id} className="hover:bg-[#15243B]/40">
                      <td className="py-3 pr-3">
                        <p className="font-mono text-slate-100">
                          #{rig.id.replace('clore-', '')} · {rig.location}
                        </p>
                        <p className="mt-0.5 truncate max-w-[220px] text-xs text-slate-400">
                          {rig.specsSummary}
                        </p>
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-slate-100 tabular-nums whitespace-nowrap">
                        {formatUsd(rig.dailyUsdGross, 2)}
                        <span className="block text-xs font-normal text-slate-400">
                          {formatUsd(rig.hourlyUsdGross, 3)}/h
                        </span>
                      </td>
                      <td className="py-3 text-right font-mono text-sky-300 tabular-nums whitespace-nowrap">
                        {formatVnd(Math.round(rig.dailyUsdGross * effectiveP2pRate))}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            rig.rented ? 'text-sky-300' : 'text-slate-400'
                          }`}
                        >
                          {rig.rented ? 'Đang thuê' : 'Còn trống'}
                        </span>
                        {rig.reliabilityPercent !== null && (
                          <span className="block font-mono text-xs text-slate-400 tabular-nums">
                            Rel {rig.reliabilityPercent}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-[13px] text-slate-400">
              Chưa tìm thấy dàn 4x RTX 5070 Ti nào trên Clore.ai.
            </p>
          )}
        </section>

        {/* Vast.ai 4x RTX 5070 Ti Live Market */}
        <section
          aria-label="Sổ giá cho thuê 4x RTX 5070 Ti trực tiếp trên Vast.ai"
          className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#1C2D45] pb-4">
            <div>
              <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
                Vast.ai Marketplace · Lọc đúng 4x RTX 5070 Ti
              </p>
              <h3 className="mt-1.5 text-base font-semibold text-slate-50">
                Dàn 4x RTX 5070 Ti đang mở trên Vast.ai ({rental?.vast.totalMatchingRigs ?? 0} dàn)
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Giá niêm yết theo giờ × 24h · Chủ máy nhận ~{100 - scenario.vastHostFeePercent}% sau phí sàn Vast.ai (25% tiêu chuẩn).
              </p>
            </div>
            {safeVastUrl && (
              <a
                href={safeVastUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-semibold text-sky-300 hover:text-sky-200"
              >
                Xem sàn
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>

          {rental?.vast.errorMessage && (
            <p className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {rental.vast.errorMessage}
            </p>
          )}

          {loading && !rental ? (
            <div className="mt-4 space-y-2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-[#15243B]" />
              ))}
            </div>
          ) : rental && rental.vast.listings.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#1C2D45] text-xs text-slate-400">
                    <th className="pb-2.5 font-medium">Máy / Vị trí</th>
                    <th className="pb-2.5 text-right font-medium">Giá/giờ · Ngày</th>
                    <th className="pb-2.5 text-right font-medium">Thực nhận (75%)</th>
                    <th className="pb-2.5 text-right font-medium">Độ ổn định</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1C2D45]/70">
                  {rental.vast.listings.slice(0, 10).map((rig) => {
                    const hostNetDailyUsd =
                      rig.dailyUsdGross * (1 - scenario.vastHostFeePercent / 100);
                    return (
                      <tr key={rig.id} className="hover:bg-[#15243B]/40">
                        <td className="py-3 pr-3">
                          <p className="font-medium text-slate-100">{rig.location}</p>
                          <p className="mt-0.5 truncate max-w-[220px] text-xs text-slate-400">
                            {rig.specsSummary}
                          </p>
                        </td>
                        <td className="py-3 text-right font-mono font-semibold text-slate-100 tabular-nums whitespace-nowrap">
                          {formatUsd(rig.hourlyUsdGross, 3)}/h
                          <span className="block text-xs font-normal text-slate-400">
                            {formatUsd(rig.dailyUsdGross, 2)}/ngày
                          </span>
                        </td>
                        <td className="py-3 text-right font-mono text-sky-300 tabular-nums whitespace-nowrap">
                          {formatVnd(Math.round(hostNetDailyUsd * effectiveP2pRate))}
                          <span className="block text-xs text-slate-400">
                            {formatUsd(hostNetDailyUsd, 2)}/ngày
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${
                              rig.verified ? 'text-sky-300' : 'text-slate-400'
                            }`}
                          >
                            {rig.verified ? 'Verified' : 'Unverified'}
                          </span>
                          {rig.reliabilityPercent !== null && (
                            <span className="block font-mono text-xs text-slate-400 tabular-nums">
                              {rig.reliabilityPercent}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-[13px] text-slate-400">
              Hiện không có máy 4x RTX 5070 Ti nào đang mở sẵn trên Vast.ai (có thể đã được thuê hết).
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
