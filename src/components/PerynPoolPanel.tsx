import { memo, useState, type FormEvent } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import type { PerynMinerSnapshot } from '../types/pearl';
import {
  formatRelativeTimeVi,
  formatUsd,
  formatVnd,
  sanitizeExternalUrl,
  validatePearlAddress,
} from '../utils/pearlLogic';

interface PerynPoolPanelProps {
  peryn: PerynMinerSnapshot | null;
  loading: boolean;
  error: string | null;
  currentPriceUsd: number | null;
  usdToVnd: number;
  currentAddress: string;
  onChangeAddress: (address: string) => void;
  onRefresh: () => void;
  compact?: boolean;
  onSyncToCalculator?: (dailyPrl: number) => void;
  priceTickDirection?: 'up' | 'down' | 'flat';
}

export const PerynPoolPanel = memo(function PerynPoolPanel({
  peryn,
  loading,
  error,
  currentPriceUsd,
  usdToVnd,
  currentAddress,
  onChangeAddress,
  onRefresh,
  compact = false,
  onSyncToCalculator,
  priceTickDirection = 'flat',
}: PerynPoolPanelProps) {
  const [editing, setEditing] = useState(false);
  const [addressInput, setAddressInput] = useState(currentAddress);
  const [inputError, setInputError] = useState<string | null>(null);

  const handleAddressSubmit = (e: FormEvent) => {
    e.preventDefault();
    const check = validatePearlAddress(addressInput);
    if (!check.valid || !check.address) {
      setInputError(check.error || 'Địa chỉ ví Pearl không hợp lệ.');
      return;
    }
    setInputError(null);
    setEditing(false);
    onChangeAddress(check.address);
  };

  const dailyPrl = peryn ? peryn.estimatedDailyPrl : 0;
  const credited24hPrl = peryn ? peryn.credited24hPrl : 0;
  const dailyUsd = currentPriceUsd && dailyPrl > 0 ? dailyPrl * currentPriceUsd : null;
  const dailyVnd = dailyUsd !== null ? dailyUsd * usdToVnd : null;
  const credited24hUsd =
    currentPriceUsd && credited24hPrl > 0 ? credited24hPrl * currentPriceUsd : null;
  const balanceUsd =
    currentPriceUsd && peryn ? peryn.balancePrl * currentPriceUsd : null;
  const safePoolUrl = sanitizeExternalUrl(peryn?.poolUrl || `https://app.peryn.ai/address/${currentAddress}`);

  return (
    <section
      aria-label="Theo dõi dàn đào Peryn trực tiếp"
      className="rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#1C2D45] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
            Pool Peryn trực tiếp · Cập nhật 25s · {peryn?.schemeLabel || 'PPS+ 2%'}
            {peryn?.mainnetHeight ? ` · Mainnet #${peryn.mainnetHeight.toLocaleString('en-US')}` : ''}
          </p>
          <h2 className="mt-1.5 text-lg font-semibold text-slate-50 sm:text-[19px]">
            Lợi nhuận đào mỗi ngày của ví bạn
          </h2>
          <p className="mt-1 truncate font-mono text-[12px] text-slate-400">
            {currentAddress}
            {peryn?.lastShareAt ? ` · Share gần nhất ${formatRelativeTimeVi(peryn.lastShareAt)}` : ''}
            {peryn?.updatedAt
              ? ` · Đồng bộ ${new Date(peryn.updatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {safePoolUrl && (
            <a
              href={safePoolUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
            >
              Mở Peryn
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              setAddressInput(currentAddress);
              setInputError(null);
              setEditing((v) => !v);
            }}
            className="whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B]"
          >
            {editing ? 'Đóng' : 'Đổi địa chỉ'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Cập nhật dữ liệu đào Peryn"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:bg-[#15243B] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Cập nhật
          </button>
        </div>
      </div>

      {/* Inline Address Switcher */}
      {editing && (
        <form onSubmit={handleAddressSubmit} className="mt-4 border-b border-[#1C2D45] pb-4">
          <label htmlFor="peryn-address-input" className="block text-xs font-medium text-slate-300">
            Nhập link Peryn hoặc địa chỉ ví Pearl (prl1...)
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="peryn-address-input"
              type="text"
              value={addressInput}
              onChange={(e) => {
                setAddressInput(e.target.value);
                if (inputError) setInputError(null);
              }}
              placeholder="https://app.peryn.ai/address/prl1..."
              className="min-w-0 flex-1 rounded-md border border-[#243957] bg-[#09111E] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 whitespace-nowrap rounded-md bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
            >
              Lưu &amp; Đồng bộ
            </button>
          </div>
          {inputError && (
            <p role="alert" className="mt-2 text-xs font-medium text-rose-400">
              {inputError}
            </p>
          )}
        </form>
      )}

      {error && (
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
            peryn
              ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>
            {peryn
              ? 'Pool Peryn vừa phản hồi chậm — đang hiển thị số liệu gần nhất và tự đồng bộ lại.'
              : error}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="shrink-0 font-semibold underline underline-offset-2 hover:text-white disabled:opacity-50"
          >
            Thử lại ngay
          </button>
        </div>
      )}

      {loading && !peryn ? (
        <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded bg-[#15243B]" />
          ))}
        </div>
      ) : peryn ? (
        <>
          {/* Primary Live Daily Mining Profit & Hashrate Strip */}
          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-5">
            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Ước tính đào / ngày</p>
              <p
                className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-sky-300 tabular-nums"
                data-testid="peryn-est-daily-prl"
              >
                {peryn.estimatedDailyPrl.toFixed(2)} PRL
              </p>
              <p
                data-testid="peryn-est-daily-vnd"
                className={`mt-1 font-mono text-[12.5px] font-medium tabular-nums transition-colors duration-300 ${
                  priceTickDirection === 'up'
                    ? 'text-sky-200'
                    : priceTickDirection === 'down'
                      ? 'text-rose-300'
                      : 'text-slate-300'
                }`}
              >
                {dailyUsd !== null ? `${formatVnd(dailyVnd)} · ${formatUsd(dailyUsd, 2)}` : 'Đang tính VND'}
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Thực nhận 24h qua</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
                {peryn.credited24hPrl.toFixed(2)} PRL
              </p>
              <p className="mt-1 font-mono text-[12.5px] text-slate-400 tabular-nums">
                {credited24hUsd !== null
                  ? `${formatVnd(credited24hUsd * usdToVnd)} · ${formatUsd(credited24hUsd, 2)}`
                  : 'PPS+ đã cộng'}
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Hashrate (1h / 24h)</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
                {peryn.hashrate1hTh.toFixed(0)} TH/s
              </p>
              <p className="mt-1 font-mono text-[12.5px] text-slate-400 tabular-nums">
                TB 24h: {peryn.hashrate24hTh.toFixed(0)} TH/s · Reject {peryn.rejectRatePercent}%
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Số dư chờ trả / Đã trả</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
                {peryn.balancePrl.toFixed(2)} PRL
              </p>
              <p className="mt-1 font-mono text-[12.5px] text-slate-400 tabular-nums">
                {balanceUsd !== null ? `${formatUsd(balanceUsd, 2)} · ` : ''}
                Đã trả {peryn.paidTotalPrl.toFixed(2)} PRL
              </p>
            </div>

            <div>
              <p className="text-[12.5px] font-medium text-slate-400">Trạng thái GPU / Mạng</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
                {peryn.onlineWorkers}/{peryn.totalWorkers} online
              </p>
              <p className="mt-1 font-mono text-[12.5px] text-slate-400 tabular-nums">
                {peryn.networkHashrateEh ? `Mạng ${peryn.networkHashrateEh} EH/s` : 'Mainnet'}
                {peryn.networkSharePercent ? ` · ${peryn.networkSharePercent.toFixed(4)}%` : ''}
              </p>
            </div>
          </div>

          {onSyncToCalculator && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#1C2D45] pt-4 text-[13px]">
              <span className="text-slate-400">
                Trả thưởng tự động mỗi 2 giờ từ {peryn.minPayoutPrl} PRL · Hợp lệ{' '}
                <strong className="font-mono font-medium text-slate-200 tabular-nums">
                  {peryn.acceptedShares24h.toLocaleString('en-US')}
                </strong>{' '}
                shares/24h
              </span>
              <button
                type="button"
                onClick={() => onSyncToCalculator(Number(peryn.estimatedDailyPrl.toFixed(2)))}
                className="whitespace-nowrap font-semibold text-sky-300 transition-colors hover:text-sky-200"
              >
                Đồng bộ {peryn.estimatedDailyPrl.toFixed(2)} PRL/ngày vào máy tính lãi
              </button>
            </div>
          )}

          {/* Detailed Workers & Payouts (shown in full mode) */}
          {!compact && (
            <div className="mt-5 grid grid-cols-1 gap-6 border-t border-[#1C2D45] pt-5 lg:grid-cols-2">
              {/* Workers Table */}
              <div>
                <h3 className="text-[13px] font-semibold text-slate-200">
                  Máy đào / Worker ({peryn.workers.length})
                </h3>
                {peryn.workers.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">Chưa ghi nhận worker hoạt động.</p>
                ) : (
                  <div className="mt-2.5 overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[#1C2D45] text-xs text-slate-400">
                          <th className="py-2 pr-3 font-medium">Worker</th>
                          <th className="py-2 pr-3 font-medium">Trạng thái</th>
                          <th className="py-2 pr-3 text-right font-medium">24h TH/s</th>
                          <th className="py-2 text-right font-medium">Shares 24h</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1C2D45]/70">
                        {peryn.workers.map((w) => (
                          <tr key={w.name}>
                            <td className="py-2.5 pr-3 font-mono text-slate-100">{w.name}</td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={
                                  w.online ? 'font-medium text-sky-300' : 'font-medium text-rose-400'
                                }
                              >
                                {w.online ? 'Online' : 'Offline'}
                              </span>
                              {w.lastShareAt && (
                                <span className="text-slate-400">
                                  {' · '}
                                  {formatRelativeTimeVi(w.lastShareAt)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono text-slate-200 tabular-nums">
                              {w.hashrate24hTh.toFixed(0)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-slate-300 tabular-nums">
                              {w.accepted24h.toLocaleString('en-US')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent Payouts */}
              <div>
                <h3 className="text-[13px] font-semibold text-slate-200">
                  Lịch sử trả thưởng gần nhất
                </h3>
                {peryn.recentPayouts.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">Chưa có giao dịch trả thưởng nào.</p>
                ) : (
                  <ul className="mt-2.5 divide-y divide-[#1C2D45]/70 text-[13px]">
                    {peryn.recentPayouts.slice(0, 4).map((p, idx) => (
                      <li key={p.txid || idx} className="flex items-center justify-between gap-3 py-2.5">
                        <div>
                          <span className="font-mono font-semibold text-slate-100 tabular-nums">
                            +{p.amountPrl.toFixed(3)} PRL
                          </span>
                          <span className="text-slate-400">
                            {' · '}
                            {p.at ? formatRelativeTimeVi(p.at) : p.status}
                          </span>
                        </div>
                        {p.explorerUrl ? (
                          <a
                            href={p.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-xs text-sky-300 hover:text-sky-200 hover:underline"
                          >
                            {p.txid.slice(0, 8)}...
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="text-slate-400">{p.status}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
});
