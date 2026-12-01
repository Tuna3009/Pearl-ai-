import { memo } from 'react';
import type { MacroTickerSnapshot, PearlPriceSnapshot } from '../types/pearl';
import { sanitizeExternalUrl } from '../utils/pearlLogic';

interface MacroTickerBarProps {
  price: PearlPriceSnapshot | null;
  prlDirection: 'up' | 'down' | 'flat';
  macro: MacroTickerSnapshot | null;
  btcDirection: 'up' | 'down' | 'flat';
  xauDirection: 'up' | 'down' | 'flat';
}

function formatTickerPrice(value: number | null | undefined, digits: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function tickPriceColor(direction: 'up' | 'down' | 'flat'): string {
  if (direction === 'up') return 'text-sky-200';
  if (direction === 'down') return 'text-rose-300';
  return 'text-slate-50';
}

export const MacroTickerBar = memo(function MacroTickerBar({
  price,
  prlDirection,
  macro,
  btcDirection,
  xauDirection,
}: MacroTickerBarProps) {
  const btc = macro?.btc ?? null;
  const xau = macro?.xau ?? null;

  const prlUrl = sanitizeExternalUrl('https://www.gate.com/trade/PEARL_USDT');
  const btcUrl = sanitizeExternalUrl(btc?.externalUrl || 'https://www.gate.com/trade/BTC_USDT');
  const xauUrl = sanitizeExternalUrl(
    xau?.externalUrl || 'https://www.tradingview.com/symbols/XAUUSD/'
  );

  const prlChg = price?.change24hPercent ?? null;
  const btcChg = btc?.change24hPercent ?? null;
  const xauChg = xau?.change24hPercent ?? null;

  const latestTimestamp = (() => {
    const pMs = price?.updatedAt ? new Date(price.updatedAt).getTime() : 0;
    const mMs = macro?.updatedAt ? new Date(macro.updatedAt).getTime() : 0;
    const maxMs = Math.max(Number.isFinite(pMs) ? pMs : 0, Number.isFinite(mMs) ? mMs : 0);
    return maxMs > 0 ? new Date(maxMs) : null;
  })();

  const updatedTimeLabel = latestTimestamp
    ? latestTimestamp.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : null;

  return (
    <div
      data-testid="macro-ticker-bar"
      aria-label="Thanh giá trực tiếp PRL/USD, BTC/USD và XAU/USD"
      className="flex min-h-[38px] items-center justify-between gap-2 border-b border-[#1C2D45] bg-[#070E1A]/95 px-2.5 py-1.5 backdrop-blur-md sm:min-h-[40px] sm:gap-3 sm:px-6 lg:px-8"
    >
      <div
        data-testid="macro-ticker-row"
        className="flex min-w-0 flex-1 items-center justify-between gap-1.5 overflow-x-auto sm:justify-start sm:gap-5"
      >
        {/* PRL/USD (Pearl / Gate.io Spot) */}
        <a
          href={prlUrl || undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap text-[11px] transition-opacity hover:opacity-90 sm:gap-1.5 sm:text-[13px]"
        >
          <span className="font-semibold tracking-[0.01em] text-sky-300">
            PRL<span className="hidden sm:inline">/USD</span>
          </span>
          <span
            data-testid="macro-prl-price"
            className={`font-mono font-semibold tabular-nums transition-colors duration-300 ${tickPriceColor(prlDirection)}`}
          >
            {price?.priceUsd !== null && price?.priceUsd !== undefined
              ? formatTickerPrice(price.priceUsd, 4)
              : 'Đang tải...'}
          </span>
          {prlChg !== null && (
            <span
              className={`font-mono text-[10px] font-medium tabular-nums sm:text-xs ${
                prlChg >= 0 ? 'text-sky-300' : 'text-rose-400'
              }`}
            >
              <span className="sm:hidden">
                {prlChg >= 0 ? '+' : ''}
                {prlChg.toFixed(1)}%
              </span>
              <span className="hidden sm:inline">
                {prlChg >= 0 ? '+' : ''}
                {prlChg.toFixed(2)}%
              </span>
            </span>
          )}
        </a>

        <span className="h-3.5 w-px shrink-0 bg-[#243957]" aria-hidden="true" />

        {/* BTC/USD */}
        <a
          href={btcUrl || undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap text-[11px] transition-opacity hover:opacity-90 sm:gap-1.5 sm:text-[13px]"
        >
          <span className="font-semibold tracking-[0.01em] text-amber-300">
            BTC<span className="hidden sm:inline">/USD</span>
          </span>
          <span
            data-testid="macro-btc-price"
            className={`font-mono font-semibold tabular-nums transition-colors duration-300 ${tickPriceColor(btcDirection)}`}
          >
            {btc?.priceUsd !== null && btc?.priceUsd !== undefined ? (
              <>
                <span className="sm:hidden">{formatTickerPrice(btc.priceUsd, 0)}</span>
                <span className="hidden sm:inline">{formatTickerPrice(btc.priceUsd, 1)}</span>
              </>
            ) : (
              'Đang tải...'
            )}
          </span>
          {btcChg !== null && (
            <span
              className={`font-mono text-[10px] font-medium tabular-nums sm:text-xs ${
                btcChg >= 0 ? 'text-sky-300' : 'text-rose-400'
              }`}
            >
              <span className="sm:hidden">
                {btcChg >= 0 ? '+' : ''}
                {btcChg.toFixed(1)}%
              </span>
              <span className="hidden sm:inline">
                {btcChg >= 0 ? '+' : ''}
                {btcChg.toFixed(2)}%
              </span>
            </span>
          )}
          {btc?.low24hUsd && btc?.high24hUsd && (
            <span className="hidden font-mono text-[11px] text-slate-400 tabular-nums 2xl:inline">
              · {formatTickerPrice(btc.low24hUsd, 0)}–{formatTickerPrice(btc.high24hUsd, 0)}
            </span>
          )}
        </a>

        <span className="h-3.5 w-px shrink-0 bg-[#243957]" aria-hidden="true" />

        {/* XAU/USD (Spot Gold) */}
        <a
          href={xauUrl || undefined}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap text-[11px] transition-opacity hover:opacity-90 sm:gap-1.5 sm:text-[13px]"
        >
          <span className="font-semibold tracking-[0.01em] text-yellow-300">
            XAU<span className="hidden sm:inline">/USD</span>
          </span>
          <span
            data-testid="macro-xau-price"
            className={`font-mono font-semibold tabular-nums transition-colors duration-300 ${tickPriceColor(xauDirection)}`}
          >
            {xau?.priceUsd !== null && xau?.priceUsd !== undefined ? (
              <>
                <span className="sm:hidden">{formatTickerPrice(xau.priceUsd, 1)}</span>
                <span className="hidden sm:inline">{formatTickerPrice(xau.priceUsd, 2)}</span>
              </>
            ) : (
              'Đang tải...'
            )}
          </span>
          {xauChg !== null && (
            <span
              className={`font-mono text-[10px] font-medium tabular-nums sm:text-xs ${
                xauChg >= 0 ? 'text-sky-300' : 'text-rose-400'
              }`}
            >
              <span className="sm:hidden">
                {xauChg >= 0 ? '+' : ''}
                {xauChg.toFixed(1)}%
              </span>
              <span className="hidden sm:inline">
                {xauChg >= 0 ? '+' : ''}
                {xauChg.toFixed(2)}%
              </span>
            </span>
          )}
          {xau?.sourceLabel && (
            <span className="hidden text-[11px] text-slate-400 2xl:inline">
              · {xau.sourceLabel}
            </span>
          )}
        </a>
      </div>

      {updatedTimeLabel && (
        <span className="hidden shrink-0 font-mono text-[11px] text-slate-400 tabular-nums lg:inline">
          Trực tiếp · {updatedTimeLabel}
        </span>
      )}
    </div>
  );
});

