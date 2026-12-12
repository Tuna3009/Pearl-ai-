import { useMemo } from 'react';
import { Activity, Flame, RefreshCw, RotateCcw, ShieldCheck, TrendingUp, Zap } from 'lucide-react';
import type {
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  RoiCompoundingMode,
  RoiPlannerConfig,
  RoiStopRule,
} from '../types/pearl';
import {
  createFp8ScenarioAEntries,
  createFp8SuperWaveEntries,
  createLiveSixMonthEntries,
  DEFAULT_ROI_BASE_PRL_PER_TH_DAY,
  DEFAULT_ROI_PLANNER_CONFIG,
  formatUsd,
  simulateSixMonthRoiPlan,
} from '../utils/pearlLogic';

interface RoiInvestmentSectionProps {
  price: PearlPriceSnapshot | null;
  effectiveP2pRate: number;
  peryn: PerynMinerSnapshot | null;
  config: RoiPlannerConfig;
  onChangeConfig: (next: RoiPlannerConfig) => void;
}

function fmtMillion(vnd: number): string {
  if (!Number.isFinite(vnd)) return '—';
  const m = vnd / 1e6;
  return `${m.toLocaleString('vi-VN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} tr`;
}

function fmtNum(val: number, digits = 0): string {
  if (!Number.isFinite(val)) return '—';
  return val.toLocaleString('vi-VN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function RoiInvestmentSection({
  price,
  effectiveP2pRate,
  peryn,
  config,
  onChangeConfig,
}: RoiInvestmentSectionProps) {
  const livePriceUsd =
    price?.priceUsd && Number.isFinite(price.priceUsd) && price.priceUsd > 0
      ? price.priceUsd
      : 1.495;
  const hasLiveGatePrice = Boolean(price?.priceUsd && price.priceUsd > 0);
  const fxRate =
    Number.isFinite(effectiveP2pRate) && effectiveP2pRate > 0 ? effectiveP2pRate : 26500;

  // Live Peryn yield ratio (PRL per TH/s per day) if available
  const livePerynRate = useMemo(() => {
    if (!peryn || peryn.hashrate24hTh <= 0 || peryn.estimatedDailyPrl <= 0) return null;
    return peryn.estimatedDailyPrl / peryn.hashrate24hTh;
  }, [peryn]);

  const effectiveRatePerThDay =
    config.usePerynLiveRate && livePerynRate ? livePerynRate : config.basePrlPerThDay;

  const sim = useMemo(
    () => simulateSixMonthRoiPlan(config, livePriceUsd, fxRate, livePerynRate),
    [config, livePriceUsd, fxRate, livePerynRate]
  );

  // Current rig live snapshot (100% network, current Gate.io price)
  const currentStats = useMemo(() => {
    const dailyPrl = sim.startHashTh * effectiveRatePerThDay;
    const monthlyPrl = dailyPrl * 30;
    const monthlyRevUsd = monthlyPrl * livePriceUsd;
    const monthlyRevVnd = monthlyRevUsd * fxRate;
    const monthlyKwh = (sim.startWatts * 24 * 30) / 1000;
    const monthlyElecVnd = monthlyKwh * config.electricityVndPerKwh;
    const monthlyNetVnd = monthlyRevVnd - monthlyElecVnd;
    const monthlyNetUsd = monthlyNetVnd / fxRate;
    const elecSharePct = monthlyRevVnd > 0 ? (monthlyElecVnd / monthlyRevVnd) * 100 : 0;
    const breakEvenUsd = monthlyPrl > 0 ? monthlyElecVnd / fxRate / monthlyPrl : 0;
    const monthsToRoiCurrent =
      monthlyNetVnd > 0 && sim.initialCapitalVnd > 0
        ? sim.initialCapitalVnd / monthlyNetVnd
        : null;
    const replacementGpuVnd = config.gpus.reduce(
      (sum, g) => sum + Math.max(0, g.qty) * Math.max(0, g.priceMillionVnd) * 1e6,
      0
    );

    return {
      dailyPrl,
      monthlyPrl,
      monthlyRevUsd,
      monthlyRevVnd,
      monthlyKwh,
      monthlyElecVnd,
      monthlyNetVnd,
      monthlyNetUsd,
      elecSharePct,
      breakEvenUsd,
      monthsToRoiCurrent,
      replacementGpuVnd,
    };
  }, [
    sim.startHashTh,
    sim.startWatts,
    sim.initialCapitalVnd,
    effectiveRatePerThDay,
    livePriceUsd,
    fxRate,
    config.electricityVndPerKwh,
    config.gpus,
  ]);

  // Per-GPU efficiency comparison at live price
  const gpuComparison = useMemo(() => {
    return config.gpus.map((g) => {
      const dailyPrl = g.hashTh * effectiveRatePerThDay;
      const monthlyPrl = dailyPrl * 30;
      const monthlyRevVnd = monthlyPrl * livePriceUsd * fxRate;
      const monthlyElecVnd = ((g.watts * 24 * 30) / 1000) * config.electricityVndPerKwh;
      const monthlyNetVnd = monthlyRevVnd - monthlyElecVnd;
      const vgaPriceVnd = g.priceMillionVnd * 1e6;
      const costPerThVnd = g.hashTh > 0 ? vgaPriceVnd / g.hashTh : 0;
      const effThPerW = g.watts > 0 ? g.hashTh / g.watts : 0;
      const roiMonths = monthlyNetVnd > 0 && vgaPriceVnd > 0 ? vgaPriceVnd / monthlyNetVnd : null;
      return {
        ...g,
        dailyPrl,
        monthlyPrl,
        monthlyRevVnd,
        monthlyElecVnd,
        monthlyNetVnd,
        costPerThVnd,
        effThPerW,
        roiMonths,
      };
    });
  }, [config.gpus, effectiveRatePerThDay, livePriceUsd, fxRate, config.electricityVndPerKwh]);

  const updateField = <K extends keyof RoiPlannerConfig>(key: K, val: RoiPlannerConfig[K]) => {
    onChangeConfig({ ...config, [key]: val });
  };

  const updateGpu = (
    idx: number,
    field: 'qty' | 'hashTh' | 'watts' | 'priceMillionVnd',
    raw: string
  ) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const nextGpus = config.gpus.map((g, i) => (i === idx ? { ...g, [field]: parsed } : g));
    onChangeConfig({ ...config, gpus: nextGpus });
  };

  const updateMonth = (
    idx: number,
    patch: Partial<{ networkPct: number; customPriceUsd: number; useLivePrice: boolean }>
  ) => {
    const nextMonths = config.months.map((m, i) => (i === idx ? { ...m, ...patch } : m));
    onChangeConfig({ ...config, months: nextMonths });
  };

  const applyPreset = (preset: 'live_cash' | 'live_reinvest' | 'fp8_a' | 'fp8_super') => {
    if (preset === 'live_cash') {
      onChangeConfig({
        ...config,
        stopRule: '0',
        months: createLiveSixMonthEntries(),
      });
    } else if (preset === 'live_reinvest') {
      onChangeConfig({
        ...config,
        stopRule: '99',
        compoundingMode: 'daily',
        months: createLiveSixMonthEntries(),
      });
    } else if (preset === 'fp8_a') {
      onChangeConfig({
        ...config,
        stopRule: '99',
        compoundingMode: 'daily',
        months: createFp8ScenarioAEntries(),
      });
    } else {
      onChangeConfig({
        ...config,
        stopRule: '99',
        compoundingMode: 'daily',
        months: createFp8SuperWaveEntries(),
      });
    }
  };

  // Detect active preset highlight
  const allLiveMonths = config.months.every((m) => m.useLivePrice && m.networkPct === 100);
  const isFp8A =
    config.months[0]?.networkPct === 35 &&
    !config.months[0]?.useLivePrice &&
    config.months[0]?.customPriceUsd === 4.0;
  const isFp8Super =
    config.months[0]?.networkPct === 30 &&
    !config.months[0]?.useLivePrice &&
    config.months[0]?.customPriceUsd === 4.0;

  // SVG Break-even 6-month progress chart dimensions
  const chartData = useMemo(() => {
    const capM = sim.initialCapitalVnd / 1e6;
    const maxCashM = Math.max(...sim.rows.map((r) => r.cumulativeCashOutVnd / 1e6), 0);
    const maxTotalM = Math.max(...sim.rows.map((r) => r.cumulativeTotalValueVnd / 1e6), 0);
    const yMax = Math.max(capM * 1.15, maxTotalM * 1.1, maxCashM * 1.1, 60);

    const W = 560;
    const H = 220;
    const pad = { top: 20, right: 20, bottom: 30, left: 54 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const xOf = (m: number) => pad.left + (m / 6) * plotW;
    const yOf = (v: number) => pad.top + ((yMax - Math.max(0, v)) / yMax) * plotH;

    const cashPoints = [
      { m: 0, v: 0 },
      ...sim.rows.map((r) => ({ m: r.month, v: r.cumulativeCashOutVnd / 1e6 })),
    ];
    const totalPoints = [
      { m: 0, v: 0 },
      ...sim.rows.map((r) => ({ m: r.month, v: r.cumulativeTotalValueVnd / 1e6 })),
    ];

    const toPolyline = (pts: Array<{ m: number; v: number }>) =>
      pts.map((p) => `${xOf(p.m).toFixed(1)},${yOf(p.v).toFixed(1)}`).join(' ');

    const areaTotal =
      `M ${xOf(0).toFixed(1)} ${yOf(0).toFixed(1)} ` +
      totalPoints.map((p) => `L ${xOf(p.m).toFixed(1)} ${yOf(p.v).toFixed(1)}`).join(' ') +
      ` L ${xOf(6).toFixed(1)} ${yOf(0).toFixed(1)} Z`;

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t));

    return {
      W,
      H,
      pad,
      capM,
      yMax,
      xOf,
      yOf,
      cashLine: toPolyline(cashPoints),
      totalLine: toPolyline(totalPoints),
      areaTotal,
      cashPoints,
      totalPoints,
      yTicks,
    };
  }, [sim]);

  return (
    <div className="space-y-6">
      {/* Header Banner + Live Sync Bar */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-300">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                {hasLiveGatePrice ? `Gate.io Live: ${formatUsd(livePriceUsd, 4)}` : `Giá mặc định: ${formatUsd(livePriceUsd, 3)}`}
              </span>
              <span className="inline-flex items-center rounded-full border border-sky-400/30 bg-sky-400/10 px-2.5 py-0.5 font-mono text-[11.5px] font-medium text-sky-200 tabular-nums">
                P2P: {fxRate.toLocaleString('vi-VN')} ₫/USDT
              </span>
              <span className="inline-flex items-center rounded-full border border-[#243957] bg-[#09111E] px-2.5 py-0.5 font-mono text-[11.5px] text-slate-300 tabular-nums">
                Dàn gốc: {fmtNum(sim.startHashTh, 0)} TH/s · {fmtNum(sim.startWatts, 0)}W
              </span>
            </div>
            <h2 className="mt-2.5 text-lg font-semibold text-slate-50 sm:text-xl">
              Bảng Giá Đầu Tư ROI &amp; Mô Phỏng Hòa Vốn 6 Tháng
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
              Tự động cập nhật theo giá PRL trực tiếp trên Gate.io và tỷ giá P2P VNĐ. Bao gồm khoản rút đưa vợ hàng tháng (tính vào tiền lời thu về) và chế độ mua cuốn chiếu 5060 Ti gắn vào đào tiếp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {livePerynRate && (
              <button
                type="button"
                onClick={() => updateField('usePerynLiveRate', !config.usePerynLiveRate)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                  config.usePerynLiveRate
                    ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-200'
                    : 'border-[#243957] bg-[#09111E] text-slate-200 hover:border-sky-400/40'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {config.usePerynLiveRate ? 'Đang dùng tỷ suất Peryn Live' : 'Đồng bộ tỷ suất Peryn'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeConfig({ ...DEFAULT_ROI_PLANNER_CONFIG })}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-sky-400/40 hover:text-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset chuẩn 1,185 TH/s
            </button>
          </div>
        </div>

        {/* 4 Top Live KPIs */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#1C2D45] pt-5 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
            <p className="text-xs font-medium text-slate-400">Hiện tại @ Giá Gate Live</p>
            <p
              className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                currentStats.monthlyNetVnd >= 0 ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {currentStats.monthlyNetVnd >= 0 ? '+' : ''}
              {fmtMillion(currentStats.monthlyNetVnd)}/th
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              {fmtNum(currentStats.dailyPrl, 2)} PRL/ngày · Điện {fmtMillion(currentStats.monthlyElecVnd)} ({currentStats.elecSharePct.toFixed(1)}%)
            </p>
          </div>

          <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
            <p className="text-xs font-medium text-slate-400">Hòa vốn gốc ({config.initialCapitalMillionVnd} tr)</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-sky-300 tabular-nums">
              {sim.estimatedMonthsToBreakEvenCash !== null
                ? `${sim.estimatedMonthsToBreakEvenCash.toFixed(1)} tháng`
                : 'Chưa hòa'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              Tiền mặt 6T: {fmtMillion(sim.totalCashReceivedVnd)} ({sim.initialCapitalVnd > 0 ? Math.round((sim.totalCashReceivedVnd / sim.initialCapitalVnd) * 100) : 0}% gốc)
            </p>
          </div>

          <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
            <p className="text-xs font-medium text-slate-400">Tổng giá trị tạo ra (6 tháng)</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-amber-300 tabular-nums">
              {fmtMillion(sim.totalCreatedValueVnd)}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              Vợ {fmtMillion(sim.totalWifeVnd)} + Dư {fmtMillion(sim.endCashReserveVnd)} + {sim.addedCards} card mới
            </p>
          </div>

          <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-4">
            <p className="text-xs font-medium text-slate-400">Dàn sau 6T · Lãi @ Giá Live</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-50 tabular-nums">
              {sim.endCardCount} card{' '}
              <span className="text-base font-semibold text-sky-300">
                ({(sim.endHashTh / 1000).toFixed(2)} PH)
              </span>
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              T7+ @ live: {sim.steadyMonthlyNetLiveVnd >= 0 ? '+' : ''}
              {fmtMillion(sim.steadyMonthlyNetLiveVnd)}/th · {fmtNum(sim.endWatts, 0)}W
            </p>
          </div>
        </div>
      </section>

      {/* Main 6-Month Break-Even & Rolling Compounding Section */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-50">
              <TrendingUp className="h-4 w-4 text-sky-400" aria-hidden="true" />
              Bảng Tính Hòa Vốn &amp; Tái Đầu Tư 6 Tháng (Cập nhật theo giá PRL hiện hành)
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Chọn nhanh chế độ chạy theo giá Gate.io hiện hành (100% mạng) hoặc kịch bản Fork FP8. Có thể bật/tắt khóa giá Live cho từng tháng riêng biệt.
            </p>
          </div>

          {/* Preset Switcher */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => applyPreset('live_cash')}
              className={`rounded-md border px-3 py-1.5 font-medium transition-colors ${
                allLiveMonths && config.stopRule === '0'
                  ? 'border-emerald-400 bg-emerald-400/15 text-emerald-200'
                  : 'border-[#243957] bg-[#09111E] text-slate-300 hover:border-sky-400/50'
              }`}
            >
              6T Giá Live (Thu tiền mặt)
            </button>
            <button
              type="button"
              onClick={() => applyPreset('live_reinvest')}
              className={`rounded-md border px-3 py-1.5 font-medium transition-colors ${
                allLiveMonths && config.stopRule !== '0'
                  ? 'border-sky-400 bg-sky-400/15 text-sky-200'
                  : 'border-[#243957] bg-[#09111E] text-slate-300 hover:border-sky-400/50'
              }`}
            >
              6T Giá Live (Cuốn chiếu)
            </button>
            <button
              type="button"
              onClick={() => applyPreset('fp8_a')}
              className={`inline-flex items-center gap-1 rounded-md border px-3 py-1.5 font-medium transition-colors ${
                isFp8A
                  ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                  : 'border-[#243957] bg-[#09111E] text-slate-300 hover:border-amber-400/50'
              }`}
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              Fork FP8 — Kịch bản A
            </button>
            <button
              type="button"
              onClick={() => applyPreset('fp8_super')}
              className={`rounded-md border px-3 py-1.5 font-medium transition-colors ${
                isFp8Super
                  ? 'border-rose-400 bg-rose-400/15 text-rose-200'
                  : 'border-[#243957] bg-[#09111E] text-slate-300 hover:border-rose-400/50'
              }`}
            >
              FP8 Siêu sóng (30%)
            </button>
          </div>
        </div>

        {/* Strategy Parameter Controls */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Vốn gốc (Tr đ)</label>
            <input
              type="number"
              min="0"
              step="5"
              value={config.initialCapitalMillionVnd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('initialCapitalMillionVnd', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Giá điện (đ/kWh)</label>
            <input
              type="number"
              min="0"
              step="100"
              value={config.electricityVndPerKwh}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('electricityVndPerKwh', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Đưa vợ T1–T2 (Tr)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={config.wifeM1M2MillionVnd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('wifeM1M2MillionVnd', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Đưa vợ T3+ (Tr)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={config.wifeM3PlusMillionVnd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('wifeM3PlusMillionVnd', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Chế độ tái đầu tư</label>
            <select
              value={config.stopRule}
              onChange={(e) => updateField('stopRule', e.target.value as RoiStopRule)}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="0">Không mua (rút 100%)</option>
              <option value="2">Chỉ mua T1</option>
              <option value="3">Mua T1–T2, dừng T3</option>
              <option value="4">Mua T1–T3, dừng T4</option>
              <option value="99">Không dừng (cả 6T)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Nhịp mua gắn dàn</label>
            <select
              value={config.compoundingMode}
              onChange={(e) => updateField('compoundingMode', e.target.value as RoiCompoundingMode)}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="daily">Cuốn chiếu theo ngày</option>
              <option value="monthly">Chốt cuối tháng</option>
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Giá 5060Ti mua (Tr)</label>
            <input
              type="number"
              min="1"
              step="0.5"
              value={config.reinvestCardPriceMillionVnd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('reinvestCardPriceMillionVnd', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Hash / Điện 1 con</label>
            <div className="mt-1 flex gap-1">
              <input
                type="number"
                min="1"
                step="1"
                value={config.reinvestCardHashTh}
                aria-label="Hashrate 1 card mua thêm (TH/s)"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0) updateField('reinvestCardHashTh', v);
                }}
                className="w-1/2 rounded-md border border-[#243957] bg-[#09111E] px-1.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
              />
              <input
                type="number"
                min="0"
                step="5"
                value={config.reinvestCardWatts}
                aria-label="Công suất 1 card mua thêm (W)"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0) updateField('reinvestCardWatts', v);
                }}
                className="w-1/2 rounded-md border border-[#243957] bg-[#09111E] px-1.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-slate-400">Phí Rig phụ (Tr)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={config.extraRigCostMillionVnd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) updateField('extraRigCostMillionVnd', v);
              }}
              className="mt-1 w-full rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        {/* 6-Month Editable Breakdown Table */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[#1C2D45] text-slate-400">
                <th className="py-2.5 pr-2 font-medium">Tháng</th>
                <th className="py-2.5 px-2 text-center font-medium">Mạng (%)</th>
                <th className="py-2.5 px-2 text-center font-medium">Giá PRL ($)</th>
                <th className="py-2.5 px-2 text-right font-medium">Sản lượng</th>
                <th className="py-2.5 px-2 text-right font-medium">Doanh thu</th>
                <th className="py-2.5 px-2 text-right font-medium">Điện (kWh / đ)</th>
                <th className="py-2.5 px-2 text-right font-medium">Lãi ròng</th>
                <th className="py-2.5 px-2 font-medium">Mua &amp; gắn thêm</th>
                <th className="py-2.5 px-2 text-right font-medium">Cuối tháng</th>
                <th className="py-2.5 pl-2 text-right font-medium">Tiền mặt lũy kế</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1C2D45]">
              {sim.rows.map((row, idx) => {
                const mCfg = config.months[idx];
                const reachedCap =
                  sim.initialCapitalVnd > 0 && row.cumulativeCashOutVnd >= sim.initialCapitalVnd;
                return (
                  <tr key={row.month} className="hover:bg-[#15243B]/45">
                    <td className="py-2.5 pr-2 font-mono font-semibold text-slate-100">
                      T{row.month}
                    </td>
                    <td className="py-2.5 px-1.5 text-center">
                      <input
                        type="number"
                        min="10"
                        max="300"
                        step="5"
                        value={mCfg.networkPct}
                        aria-label={`Phần trăm hashrate mạng tháng ${row.month}`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 5) updateMonth(idx, { networkPct: v });
                        }}
                        className="w-16 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-center font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                      />
                    </td>
                    <td className="py-2.5 px-1.5 text-center">
                      <div className="inline-flex items-center gap-1">
                        {mCfg.useLivePrice ? (
                          <span className="inline-flex items-center rounded border border-emerald-400/35 bg-emerald-400/10 px-2 py-1 font-mono text-xs font-semibold text-emerald-300">
                            {formatUsd(livePriceUsd, 3)}
                          </span>
                        ) : (
                          <input
                            type="number"
                            min="0.1"
                            max="50"
                            step="0.1"
                            value={mCfg.customPriceUsd}
                            aria-label={`Giá giả lập tháng ${row.month}`}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v) && v > 0) {
                                updateMonth(idx, { customPriceUsd: v });
                              }
                            }}
                            className="w-16 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-center font-mono text-xs text-amber-200 focus:border-sky-400 focus:outline-none"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => updateMonth(idx, { useLivePrice: !mCfg.useLivePrice })}
                          title={
                            mCfg.useLivePrice
                              ? 'Đang tự động theo giá Gate Live (bấm để nhập giá giả lập)'
                              : 'Đang dùng giá giả lập (bấm để khóa theo giá Gate Live)'
                          }
                          className={`rounded border px-1.5 py-1 text-[10.5px] font-semibold transition-colors ${
                            mCfg.useLivePrice
                              ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200'
                              : 'border-[#243957] bg-[#09111E] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {mCfg.useLivePrice ? 'LIVE' : 'Sửa'}
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-200">
                      {fmtNum(row.pearlMined, 1)} PRL
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-100">
                      {fmtMillion(row.revenueVnd)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                      <div>-{fmtMillion(row.powerCostVnd)}</div>
                      <div className="text-[11px] text-slate-500">{fmtNum(row.powerKwh, 0)} kWh</div>
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono font-semibold ${
                        row.netProfitVnd >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      {row.netProfitVnd >= 0 ? '+' : ''}
                      {fmtMillion(row.netProfitVnd)}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11.5px] text-sky-300">
                      {row.buyEvents.length > 0 ? (
                        <span>
                          <strong className="text-sky-200">+{row.cardsBought}c</strong>{' '}
                          <span className="text-slate-400">({row.buyEvents.join(', ')})</span>
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono whitespace-nowrap">
                      <div className="font-semibold text-slate-100">
                        {row.endCardCount}c · {fmtNum(row.endHashTh, 0)} TH
                      </div>
                      <div className="text-[11px] text-slate-400">{fmtNum(row.endWatts, 0)}W</div>
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          reachedCap ? 'text-emerald-300' : 'text-slate-100'
                        }`}
                      >
                        {fmtMillion(row.cumulativeCashOutVnd)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Dư: {fmtMillion(row.cashReserveVnd)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Chart + 3 Key Safety Thresholds */}
        <div className="mt-6 grid grid-cols-1 gap-5 border-t border-[#1C2D45] pt-5 lg:grid-cols-12">
          {/* Break-even Chart (7 cols) */}
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-100">
                Biểu đồ Tiến Độ Hòa Vốn 6 Tháng (so với vốn gốc {config.initialCapitalMillionVnd} tr)
              </h4>
              <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 bg-sky-400" />
                  Tổng giá trị (Tiền mặt + Card mới)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 bg-emerald-400" />
                  Tiền mặt thu về (Vợ + Dư)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-amber-400" />
                  Vốn gốc
                </span>
              </div>
            </div>

            <div className="mt-3 overflow-x-auto rounded-lg border border-[#1C2D45] bg-[#09111E] p-3">
              <svg
                viewBox={`0 0 ${chartData.W} ${chartData.H}`}
                className="h-auto w-full min-w-[340px]"
                role="img"
                aria-label="Biểu đồ tiến độ hòa vốn 6 tháng"
              >
                {chartData.yTicks.map((val) => {
                  const y = chartData.yOf(val);
                  return (
                    <g key={val}>
                      <line
                        x1={chartData.pad.left}
                        y1={y}
                        x2={chartData.W - chartData.pad.right}
                        y2={y}
                        stroke="#1C2D45"
                        strokeWidth="1"
                      />
                      <text
                        x={chartData.pad.left - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="11"
                        fill="#94A3B8"
                      >
                        {val}tr
                      </text>
                    </g>
                  );
                })}
                {[0, 1, 2, 3, 4, 5, 6].map((m) => (
                  <text
                    key={m}
                    x={chartData.xOf(m)}
                    y={chartData.H - 8}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#94A3B8"
                  >
                    T{m}
                  </text>
                ))}
                {/* Area under total value */}
                <path d={chartData.areaTotal} fill="#38BDF8" opacity="0.1" />
                {/* Initial capital dashed line */}
                {chartData.capM > 0 && (
                  <g>
                    <line
                      x1={chartData.pad.left}
                      y1={chartData.yOf(chartData.capM)}
                      x2={chartData.W - chartData.pad.right}
                      y2={chartData.yOf(chartData.capM)}
                      stroke="#FBBF24"
                      strokeWidth="1.8"
                      strokeDasharray="6,4"
                    />
                    <text
                      x={chartData.W - chartData.pad.right - 4}
                      y={Math.max(chartData.pad.top + 12, chartData.yOf(chartData.capM) - 6)}
                      textAnchor="end"
                      fontSize="11"
                      fill="#FCD34D"
                      fontWeight="600"
                    >
                      Vốn gốc: {chartData.capM.toFixed(0)} tr
                    </text>
                  </g>
                )}
                {/* Total Value Line */}
                <polyline
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  points={chartData.totalLine}
                />
                {/* Cash Received Line */}
                <polyline
                  fill="none"
                  stroke="#34D399"
                  strokeWidth="2.5"
                  points={chartData.cashLine}
                />
                {chartData.cashPoints.slice(1).map((pt) => (
                  <circle
                    key={`c-${pt.m}`}
                    cx={chartData.xOf(pt.m)}
                    cy={chartData.yOf(pt.v)}
                    r="3.5"
                    fill="#34D399"
                    stroke="#09111E"
                    strokeWidth="1.5"
                  />
                ))}
                {chartData.totalPoints.slice(1).map((pt) => (
                  <circle
                    key={`t-${pt.m}`}
                    cx={chartData.xOf(pt.m)}
                    cy={chartData.yOf(pt.v)}
                    r="3.5"
                    fill="#38BDF8"
                    stroke="#09111E"
                    strokeWidth="1.5"
                  />
                ))}
              </svg>
            </div>
          </div>

          {/* 3 Safety Price Milestones + Power Alert (5 cols) */}
          <div className="space-y-3 lg:col-span-5">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              3 Mốc Giá An Toàn Sau 6 Tháng ({sim.endCardCount} card · 100% mạng)
            </h4>

            <div className="divide-y divide-[#1C2D45] rounded-lg border border-[#1C2D45] bg-[#09111E] px-4">
              <div className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-medium text-emerald-300">
                    Tại giá Gate hiện hành ({formatUsd(livePriceUsd, 4)})
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-slate-400">
                    Đưa vợ {config.wifeM3PlusMillionVnd} tr/th, phần dư còn lại mỗi tháng
                  </p>
                </div>
                <div className="text-right font-mono">
                  <div
                    className={`text-sm font-bold tabular-nums ${
                      sim.steadyMonthlyNetLiveVnd >= 0 ? 'text-emerald-300' : 'text-rose-400'
                    }`}
                  >
                    {sim.steadyMonthlyNetLiveVnd >= 0 ? '+' : ''}
                    {fmtMillion(sim.steadyMonthlyNetLiveVnd)}/th
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    Dư sau vợ:{' '}
                    {fmtMillion(sim.steadyMonthlyNetLiveVnd - config.wifeM3PlusMillionVnd * 1e6)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-medium text-amber-300">
                    Giá tối thiểu đủ {config.wifeM3PlusMillionVnd} tr đưa vợ
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-slate-400">
                    Vừa đủ trả điện + đóng tròn tiền cho vợ mỗi tháng
                  </p>
                </div>
                <div className="font-mono text-base font-bold text-amber-300 tabular-nums">
                  {formatUsd(sim.minPriceForWifeUsd, 3)}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-medium text-rose-300">Giá PRL hòa vốn tiền điện</p>
                  <p className="mt-0.5 text-[11.5px] text-slate-400">
                    Dưới mức này mới lỗ điện ({fmtNum(sim.steadyMonthlyPowerKwh, 0)} kWh/th ·{' '}
                    {fmtMillion(sim.steadyMonthlyPowerVnd)})
                  </p>
                </div>
                <div className="font-mono text-base font-bold text-rose-300 tabular-nums">
                  {formatUsd(sim.elecBreakEvenPriceUsd, 3)}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#1C2D45] bg-[#09111E] p-3.5 text-xs text-slate-300">
              <div className="flex items-center gap-1.5 font-semibold text-sky-300">
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                Tải điện cuối T6: {fmtNum(sim.endWatts, 0)} W (~{(sim.endWatts / 220).toFixed(1)} A @ 220V)
              </div>
              <p className="mt-1 leading-relaxed text-slate-400">
                {sim.endWatts >= 2800
                  ? 'Tải trên 2.8 kW: nên chia 2 đường dây đồng riêng (2.5–4mm² + CB 20A) và lắp quạt hút nhiệt công nghiệp (~100W).'
                  : 'Tải trong tầm an toàn điện dân dụng 1 pha: dùng dây đồng 2.5–4mm² + CB riêng 20A và phòng thông thoáng là chạy 24/7 ổn định.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* GPU Inventory Editor & Per-Card ROI Efficiency Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Editable Rig Inventory (5 cols) */}
        <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5 sm:p-6 xl:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#1C2D45] pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-50">Cấu Hình Dàn Gốc Hiện Tại</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Giá trị thay thế VGA: {fmtMillion(currentStats.replacementGpuVnd)} · Điện hệ thống:{' '}
                {config.systemWatts}W
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <label htmlFor="roi-sys-watts" className="text-slate-400">
                Hệ thống (W)
              </label>
              <input
                id="roi-sys-watts"
                type="number"
                min="0"
                step="5"
                value={config.systemWatts}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0) updateField('systemWatts', v);
                }}
                className="w-16 rounded border border-[#243957] bg-[#09111E] px-2 py-1 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1C2D45] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Card</th>
                  <th className="py-2 px-1 text-center font-medium">SL</th>
                  <th className="py-2 px-1 text-right font-medium">TH/s</th>
                  <th className="py-2 px-1 text-right font-medium">W</th>
                  <th className="py-2 pl-1 text-right font-medium">Giá (Tr)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D45]">
                {config.gpus.map((g, idx) => (
                  <tr key={g.id}>
                    <td className="py-2 pr-2 font-medium text-slate-200 whitespace-nowrap">
                      {g.name}
                    </td>
                    <td className="py-2 px-1 text-center">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={g.qty}
                        aria-label={`Số lượng ${g.name}`}
                        onChange={(e) => updateGpu(idx, 'qty', e.target.value)}
                        className="w-12 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-center font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-1 text-right">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={g.hashTh}
                        aria-label={`Hashrate ${g.name}`}
                        onChange={(e) => updateGpu(idx, 'hashTh', e.target.value)}
                        className="w-16 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-right font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-1 text-right">
                      <input
                        type="number"
                        min="0"
                        step="5"
                        value={g.watts}
                        aria-label={`Công suất ${g.name}`}
                        onChange={(e) => updateGpu(idx, 'watts', e.target.value)}
                        className="w-14 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-right font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 pl-1 text-right">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={g.priceMillionVnd}
                        aria-label={`Giá mua ${g.name}`}
                        onChange={(e) => updateGpu(idx, 'priceMillionVnd', e.target.value)}
                        className="w-14 rounded border border-[#243957] bg-[#09111E] px-1.5 py-1 text-right font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11.5px] text-slate-500">
            Tỷ suất chuẩn: {(effectiveRatePerThDay * 1000).toFixed(2)} PRL / 1 PH/s / ngày (
            {config.usePerynLiveRate && livePerynRate ? 'Peryn Live' : `đo thực tế 0.9419 PRL / 101 TH/s = ${(DEFAULT_ROI_BASE_PRL_PER_TH_DAY * 1000).toFixed(2)}`}).
          </p>
        </section>

        {/* Per-Card ROI Comparison Table (7 cols) */}
        <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-5 sm:p-6 xl:col-span-7">
          <div className="border-b border-[#1C2D45] pb-3">
            <h3 className="text-base font-semibold text-slate-50">
              So Sánh Hiệu Quả Đầu Tư Từng Dòng Card (@ {formatUsd(livePriceUsd, 4)})
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Đánh giá lãi ròng riêng từng con card sau điện bậc 5 ({config.electricityVndPerKwh.toLocaleString('vi-VN')} đ/kWh), giá vốn mỗi 1 TH/s và thời gian hoàn vốn riêng VGA.
            </p>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1C2D45] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Dòng Card</th>
                  <th className="py-2 px-2 text-right font-medium">PRL / tháng</th>
                  <th className="py-2 px-2 text-right font-medium">Doanh thu</th>
                  <th className="py-2 px-2 text-right font-medium">Điện / th</th>
                  <th className="py-2 px-2 text-right font-medium">Lãi ròng / th</th>
                  <th className="py-2 px-2 text-right font-medium">Giá / 1 TH/s</th>
                  <th className="py-2 pl-2 text-right font-medium">ROI VGA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2D45]">
                {gpuComparison.map((g) => (
                  <tr key={g.id} className={g.qty === 0 ? 'opacity-50' : ''}>
                    <td className="py-2.5 pr-2 font-medium text-slate-100 whitespace-nowrap">
                      {g.name}{' '}
                      <span className="font-mono text-slate-400">(×{g.qty})</span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-200">
                      {fmtNum(g.monthlyPrl, 2)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-100">
                      {fmtMillion(g.monthlyRevVnd)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                      -{fmtMillion(g.monthlyElecVnd)}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono font-semibold ${
                        g.monthlyNetVnd >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      {g.monthlyNetVnd >= 0 ? '+' : ''}
                      {fmtMillion(g.monthlyNetVnd)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-sky-200">
                      {fmtNum(g.costPerThVnd / 1000, 1)}k đ
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono font-semibold text-amber-300">
                      {g.roiMonths !== null ? `${g.roiMonths.toFixed(1)} th` : 'Lỗ điện'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
