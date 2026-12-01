import { useState, type FormEvent } from 'react';
import { Bell, Plus, Trash2 } from 'lucide-react';
import type { MiningRigConfig, PriceAlertRule } from '../types/pearl';
import {
  calculateMiningProfitability,
  formatUsd,
  formatVnd,
} from '../utils/pearlLogic';

interface CalculatorSectionProps {
  currentPriceUsd: number | null;
  liveP2pRate?: number | null;
  livePerynDailyPrl?: number | null;
  livePerynFeePct?: number | null;
  rigConfig: MiningRigConfig;
  onUpdateRigConfig: (next: MiningRigConfig) => void;
  alerts: PriceAlertRule[];
  triggeredAlertIds: Set<string>;
  onAddAlert: (rule: Omit<PriceAlertRule, 'id' | 'createdAt'>) => void;
  onToggleAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
}

export function CalculatorSection({
  currentPriceUsd,
  liveP2pRate = null,
  livePerynDailyPrl = null,
  livePerynFeePct = null,
  rigConfig,
  onUpdateRigConfig,
  alerts,
  triggeredAlertIds,
  onAddAlert,
  onToggleAlert,
  onDeleteAlert,
}: CalculatorSectionProps) {
  const [customPriceOverride, setCustomPriceOverride] = useState<string>('');
  const [alertDirection, setAlertDirection] = useState<'above' | 'below'>('above');
  const [alertTargetInput, setAlertTargetInput] = useState('');
  const [alertNote, setAlertNote] = useState('');
  const [alertFormError, setAlertFormError] = useState<string | null>(null);

  const parsedOverride = Number(customPriceOverride);
  const effectivePriceUsd =
    customPriceOverride.trim() !== '' && Number.isFinite(parsedOverride) && parsedOverride > 0
      ? parsedOverride
      : currentPriceUsd ?? 1.65;

  const result = calculateMiningProfitability(effectivePriceUsd, rigConfig);
  const isProfitable = result.dailyNetProfitUsd >= 0;

  const handleNumberChange = (field: keyof MiningRigConfig, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    onUpdateRigConfig({ ...rigConfig, [field]: num });
  };

  const handleAlertSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = Number(alertTargetInput);
    if (!Number.isFinite(target) || target <= 0) {
      setAlertFormError('Vui lòng nhập mức giá mục tiêu USD lớn hơn 0.');
      return;
    }
    setAlertFormError(null);
    onAddAlert({
      direction: alertDirection,
      targetUsd: Number(target.toFixed(4)),
      note: alertNote.trim().slice(0, 60),
      enabled: true,
    });
    setAlertTargetInput('');
    setAlertNote('');
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Mining Profitability Calculator (7 cols) */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6 xl:col-span-7">
        <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Tính toán lợi nhuận đào Pearl (PRL)
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-[1.6] text-slate-400">
              Tự động áp giá Gate.io ({currentPriceUsd ? formatUsd(currentPriceUsd, 4) : 'giả định $1.6500'}) × tỷ giá P2P ({rigConfig.usdToVnd.toLocaleString('vi-VN')} ₫/USDT) để tính lãi ròng thực nhận.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {liveP2pRate !== null && liveP2pRate > 0 && rigConfig.usdToVnd !== liveP2pRate && (
              <button
                type="button"
                onClick={() => onUpdateRigConfig({ ...rigConfig, usdToVnd: liveP2pRate })}
                className="whitespace-nowrap rounded-md border border-[#243957] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B]"
              >
                Áp P2P ({liveP2pRate.toLocaleString('vi-VN')} ₫)
              </button>
            )}
            {livePerynDailyPrl !== null && livePerynDailyPrl > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateRigConfig({
                    ...rigConfig,
                    dailyPrlYield: Number(livePerynDailyPrl.toFixed(2)),
                    poolFeePercent:
                      livePerynFeePct !== null && livePerynFeePct !== undefined
                        ? livePerynFeePct
                        : rigConfig.poolFeePercent,
                    usdToVnd: liveP2pRate && liveP2pRate > 0 ? liveP2pRate : rigConfig.usdToVnd,
                  })
                }
                className="whitespace-nowrap rounded-md border border-sky-400/40 bg-sky-400/12 px-3 py-2 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-400/20"
              >
                Áp từ Peryn ({livePerynDailyPrl.toFixed(2)} PRL/ngày)
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="rig-name" className="block text-xs font-medium text-slate-300">
              Tên dàn máy / Cấu hình GPU
            </label>
            <input
              id="rig-name"
              type="text"
              value={rigConfig.rigName}
              onChange={(e) => onUpdateRigConfig({ ...rigConfig, rigName: e.target.value })}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="daily-prl" className="block text-xs font-medium text-slate-300">
              Sản lượng đào mỗi ngày (PRL / 24h)
            </label>
            <input
              id="daily-prl"
              type="number"
              min="0"
              step="0.5"
              value={rigConfig.dailyPrlYield}
              onChange={(e) => handleNumberChange('dailyPrlYield', e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="power-watts" className="block text-xs font-medium text-slate-300">
              Công suất tiêu thụ (Watt)
            </label>
            <input
              id="power-watts"
              type="number"
              min="0"
              step="10"
              value={rigConfig.powerWatts}
              onChange={(e) => handleNumberChange('powerWatts', e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="elec-cost" className="block text-xs font-medium text-slate-300">
              Giá điện (VND / kWh)
            </label>
            <input
              id="elec-cost"
              type="number"
              min="0"
              step="100"
              value={rigConfig.electricityCostVndPerKwh}
              onChange={(e) => handleNumberChange('electricityCostVndPerKwh', e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="pool-fee" className="block text-xs font-medium text-slate-300">
              Phí Pool &amp; Dev Fee (%)
            </label>
            <input
              id="pool-fee"
              type="number"
              min="0"
              max="50"
              step="0.5"
              value={rigConfig.poolFeePercent}
              onChange={(e) => handleNumberChange('poolFeePercent', e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="p2p-rate-input" className="block text-xs font-medium text-slate-300">
              Tỷ giá P2P USDT → VND (₫ / USDT)
            </label>
            <input
              id="p2p-rate-input"
              type="number"
              min="20000"
              max="35000"
              step="10"
              value={rigConfig.usdToVnd}
              onChange={(e) => handleNumberChange('usdToVnd', e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="price-override" className="block text-xs font-medium text-slate-300">
              Giả lập giá PRL (USDT — để trống dùng giá Gate)
            </label>
            <input
              id="price-override"
              type="number"
              min="0"
              step="0.05"
              value={customPriceOverride}
              onChange={(e) => setCustomPriceOverride(e.target.value)}
              placeholder={currentPriceUsd ? currentPriceUsd.toFixed(4) : '1.6600'}
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 tabular-nums focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Clean Tabular Result Matrix (separated by hairline dividers, zero nested cards) */}
        <div className="mt-6 border-t border-[#1C2D45] pt-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Lợi nhuận ròng / ngày</p>
              <p
                className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                  isProfitable ? 'text-sky-300' : 'text-rose-400'
                }`}
                data-testid="daily-net-profit-usd"
              >
                {formatUsd(result.dailyNetProfitUsd, 2)}
              </p>
              <p className="mt-1 font-mono text-[13px] text-slate-300 tabular-nums">
                ≈ {formatVnd(result.dailyNetProfitVnd)}
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Lợi nhuận ròng ước tính / 30 ngày</p>
              <p
                className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                  isProfitable ? 'text-sky-300' : 'text-rose-400'
                }`}
              >
                {formatUsd(result.monthlyNetProfitUsd, 2)}
              </p>
              <p className="mt-1 font-mono text-[13px] text-slate-300 tabular-nums">
                ≈ {formatVnd(result.monthlyNetProfitVnd)}
              </p>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[#1C2D45] pt-4 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-slate-400">Doanh thu / ngày</dt>
              <dd className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {formatUsd(result.dailyRevenueUsd, 2)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Tiền điện / ngày</dt>
              <dd className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {formatVnd(result.dailyPowerCostVnd)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Giá PRL hòa vốn</dt>
              <dd className="mt-1 font-mono text-[15px] font-semibold text-amber-300 tabular-nums">
                {formatUsd(result.breakEvenPriceUsd, 4)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-400">Biên lợi nhuận</dt>
              <dd className="mt-1 font-mono text-[15px] font-semibold text-slate-100 tabular-nums">
                {result.profitMarginPercent.toFixed(1)}%
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Price Alert Rules Manager (5 cols) */}
      <section className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6 xl:col-span-5">
        <div className="border-b border-[#1C2D45] pb-4">
          <h2 className="text-lg font-semibold text-slate-50">Cảnh báo biến động giá PRL</h2>
          <p className="mt-1.5 text-[13.5px] leading-[1.6] text-slate-400">
            AI Agent kiểm tra các mốc giá này sau mỗi chu kỳ quét tự động và ghi nhận ngay khi chạm ngưỡng.
          </p>
        </div>

        <form onSubmit={handleAlertSubmit} className="mt-5 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="alert-direction" className="block text-xs font-medium text-slate-300">
                Điều kiện
              </label>
              <select
                id="alert-direction"
                value={alertDirection}
                onChange={(e) => setAlertDirection(e.target.value as 'above' | 'below')}
                className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="above">Khi giá vượt trên</option>
                <option value="below">Khi giá giảm dưới</option>
              </select>
            </div>

            <div>
              <label htmlFor="alert-target" className="block text-xs font-medium text-slate-300">
                Mốc giá (USD)
              </label>
              <input
                id="alert-target"
                type="number"
                min="0"
                step="0.01"
                value={alertTargetInput}
                onChange={(e) => {
                  setAlertTargetInput(e.target.value);
                  if (alertFormError) setAlertFormError(null);
                }}
                placeholder="VD: 1.85"
                className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="alert-note" className="block text-xs font-medium text-slate-300">
              Ghi chú hành động (không bắt buộc)
            </label>
            <input
              id="alert-note"
              type="text"
              value={alertNote}
              onChange={(e) => setAlertNote(e.target.value)}
              placeholder="VD: Chốt 30% PRL trả tiền điện"
              className="mt-1.5 w-full rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          {alertFormError && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {alertFormError}
            </p>
          )}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-300"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tạo mốc cảnh báo
          </button>
        </form>

        <div className="mt-6 border-t border-[#1C2D45] pt-4">
          <h3 className="text-xs font-semibold text-slate-300">
            Danh sách mốc đang theo dõi ({alerts.length})
          </h3>
          {alerts.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">
              Chưa có mốc cảnh báo nào. Hãy thêm mốc giá trên để theo dõi tự động.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#1C2D45]">
              {alerts.map((rule) => {
                const isTriggered = triggeredAlertIds.has(rule.id);
                return (
                  <li key={rule.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-medium text-slate-100">
                        <Bell
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isTriggered ? 'text-amber-300' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-mono tabular-nums">
                          {rule.direction === 'above' ? '≥' : '≤'} {formatUsd(rule.targetUsd, 3)}
                        </span>
                        {isTriggered && (
                          <span className="text-xs font-semibold text-amber-300">Đã chạm</span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {rule.note || (rule.direction === 'above' ? 'Cảnh báo tăng giá' : 'Cảnh báo giảm giá')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleAlert(rule.id)}
                        className="whitespace-nowrap rounded border border-[#243957] px-2.5 py-1 text-xs text-slate-200 transition-colors hover:bg-[#15243B]"
                      >
                        {rule.enabled ? 'Đang bật' : 'Đã tắt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAlert(rule.id)}
                        aria-label={`Xóa cảnh báo ${formatUsd(rule.targetUsd, 3)}`}
                        className="rounded p-1.5 text-slate-400 transition-colors hover:bg-[#15243B] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
