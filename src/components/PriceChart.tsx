import { memo, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PricePoint } from '../types/pearl';
import { convertPrlToVndViaP2p, formatUsd, formatVnd } from '../utils/pearlLogic';

interface PriceChartProps {
  points: PricePoint[];
  isPositive: boolean;
  effectiveP2pRate?: number;
}

type ChartWindowKey = 'all' | '12h' | '6h' | 'recent';

const WINDOW_TABS: Array<{ id: ChartWindowKey; label: string }> = [
  { id: 'all', label: '24 giờ' },
  { id: '12h', label: '12 giờ' },
  { id: '6h', label: '6 giờ' },
  { id: 'recent', label: 'Gần nhất' },
];

export const PriceChart = memo(function PriceChart({
  points,
  isPositive,
  effectiveP2pRate,
}: PriceChartProps) {
  const [windowKey, setWindowKey] = useState<ChartWindowKey>('all');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const visiblePoints = useMemo(() => {
    if (!Array.isArray(points) || points.length === 0) return [];
    const clean = points.filter(
      (p) => p && typeof p.priceUsd === 'number' && Number.isFinite(p.priceUsd) && p.priceUsd > 0
    );
    const total = clean.length;
    if (total === 0) return [];
    if (windowKey === 'all' || total <= 6) return clean;
    if (windowKey === '12h') return clean.slice(Math.max(0, total - Math.max(8, Math.ceil(total * 0.55))));
    if (windowKey === '6h') return clean.slice(Math.max(0, total - Math.max(6, Math.ceil(total * 0.32))));
    return clean.slice(Math.max(0, total - Math.min(total, 10)));
  }, [points, windowKey]);

  if (!visiblePoints || visiblePoints.length < 2) {
    return (
      <div className="mt-4 flex h-44 items-center justify-center rounded-lg border border-[#1C2D45] bg-[#0B1526] text-sm text-slate-400">
        Đang tích lũy điểm dữ liệu giá PRL theo thời gian thực...
      </div>
    );
  }

  const width = 640;
  const height = 192;
  const padX = 16;
  const padTop = 20;
  const padBottom = 28;

  const prices = visiblePoints.map((p) => p.priceUsd);
  let minVal = prices[0];
  let maxVal = prices[0];
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] < minVal) {
      minVal = prices[i];
      minIdx = i;
    }
    if (prices[i] > maxVal) {
      maxVal = prices[i];
      maxIdx = i;
    }
  }

  const range = maxVal - minVal || Math.max(minVal * 0.04, 0.01);
  const chartMin = minVal - range * 0.16;
  const chartMax = maxVal + range * 0.16;
  const chartSpan = chartMax - chartMin || 1;

  const coords = visiblePoints.map((point, idx) => {
    const x = padX + (idx / (visiblePoints.length - 1)) * (width - padX * 2);
    const y =
      padTop + (1 - (point.priceUsd - chartMin) / chartSpan) * (height - padTop - padBottom);
    return { x, y, point };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`;

  const strokeColor = isPositive ? '#38BDF8' : '#FB7185';
  const clampedIdx =
    selectedIndex !== null ? Math.min(Math.max(0, selectedIndex), coords.length - 1) : coords.length - 1;
  const active = coords[clampedIdx];
  const activeVnd = effectiveP2pRate
    ? convertPrlToVndViaP2p(1, active.point.priceUsd, effectiveP2pRate)
    : null;

  const pickIndexFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (relX - padX) / (width - padX * 2)));
    const idx = Math.round(ratio * (coords.length - 1));
    setSelectedIndex(idx);
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    draggingRef.current = true;
    pickIndexFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' || draggingRef.current) {
      pickIndexFromClientX(e.clientX);
    }
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <div className="pt-4">
      {/* Highlighted Chart Telemetry Strip (Contrasting Amber / Violet accents distinct from Ocean Blue) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#253B5E] bg-[#0B1526] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums">
          <span className="font-semibold text-slate-100">Mốc {active.point.time}</span>
          <span className="text-slate-600">·</span>
          <span className="font-semibold text-amber-300">{formatUsd(active.point.priceUsd, 4)}</span>
          {activeVnd !== null && (
            <span className="text-amber-200/80">({formatVnd(activeVnd)})</span>
          )}
          <span className="text-slate-600">·</span>
          <span
            className={`font-sans text-[11.5px] font-semibold ${
              active.point.isLiveTick ? 'text-orange-300' : 'text-violet-300'
            }`}
          >
            {active.point.isLiveTick ? 'Quét trực tiếp' : 'Tham chiếu 24h'}
          </span>
        </div>

        <div className="font-mono text-xs tabular-nums">
          <span className="font-sans text-slate-300">Biên độ: </span>
          <span className="font-semibold text-violet-300">
            {formatUsd(minVal, 3)} – {formatUsd(maxVal, 3)}
          </span>
        </div>
      </div>

      {/* Easy-to-Tap Timeframe & Quick Jump Controls */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Chọn khung thời gian biểu đồ giá PRL"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#1E314D] bg-[#09111E] p-1"
        >
          {WINDOW_TABS.map((tab) => {
            const activeTab = windowKey === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setWindowKey(tab.id);
                  setSelectedIndex(null);
                }}
                className={`min-h-[32px] whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                  activeTab
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:bg-[#15243B] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedIndex(minIdx)}
            className={`min-h-[32px] whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              clampedIdx === minIdx
                ? 'border-rose-400/60 bg-rose-500/15 text-rose-200'
                : 'border-[#243957] bg-[#0B1526] text-slate-300 hover:border-rose-400/40 hover:text-rose-200'
            }`}
          >
            Đáy {formatUsd(minVal, 3)}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIndex(maxIdx)}
            className={`min-h-[32px] whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              clampedIdx === maxIdx
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                : 'border-[#243957] bg-[#0B1526] text-slate-300 hover:border-amber-400/40 hover:text-amber-200'
            }`}
          >
            Đỉnh {formatUsd(maxVal, 3)}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIndex(coords.length - 1)}
            className={`min-h-[32px] whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              clampedIdx === coords.length - 1
                ? 'border-sky-400/60 bg-sky-400/15 text-sky-200'
                : 'border-[#243957] bg-[#0B1526] text-slate-300 hover:border-sky-400/40 hover:text-sky-200'
            }`}
          >
            Mới nhất
          </button>
        </div>
      </div>

      {/* Interactive Pointer & Touch Scrubbable Chart Canvas */}
      <div className="relative w-full overflow-hidden rounded-lg border border-[#1C2D45] bg-[#0B1526]/70 px-1 pt-1">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="h-44 w-full cursor-crosshair touch-none select-none sm:h-48"
          role="img"
          aria-label="Biểu đồ biến động giá Pearl PRL — chạm hoặc kéo để xem từng mốc giá"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            draggingRef.current = false;
          }}
        >
          <defs>
            <linearGradient id="prlAreaFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal gridlines */}
          {[0, 0.5, 1].map((ratio, idx) => {
            const y = padTop + ratio * (height - padTop - padBottom);
            return (
              <line
                key={idx}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#1C2D45"
                strokeWidth="1"
              />
            );
          })}

          <path d={areaPath} fill="url(#prlAreaFill)" />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Active vertical guide */}
          <line
            x1={active.x}
            y1={padTop}
            x2={active.x}
            y2={height - padBottom}
            stroke="#FBBF24"
            strokeOpacity="0.55"
            strokeDasharray="3 3"
            strokeWidth="1.2"
          />

          {/* Prominent dual-ring active point marker */}
          <circle cx={active.x} cy={active.y} r="10" fill="#FBBF24" fillOpacity="0.18" />
          <circle
            cx={active.x}
            cy={active.y}
            r="5.2"
            fill="#FBBF24"
            stroke="#09111E"
            strokeWidth="2"
          />

          {/* X-axis sparse labels */}
          {coords.map((c, idx) => {
            const isEdge = idx === 0 || idx === coords.length - 1;
            const isMiddle = idx === Math.floor(coords.length / 2);
            if (!isEdge && !isMiddle) return null;
            return (
              <text
                key={`lbl-${idx}`}
                x={c.x}
                y={height - 7}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                fill="#8DA5C4"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                {c.point.time}
              </text>
            );
          })}
        </svg>
      </div>

      {/* Tactile Point-by-Point Scrubber Bar (super easy to tap/slide on mobile & desktop) */}
      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedIndex(Math.max(0, clampedIdx - 1))}
          disabled={clampedIdx <= 0}
          aria-label="Xem mốc giá trước đó"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#243957] bg-[#0B1526] text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex flex-1 items-center gap-2.5 rounded-md border border-[#1E314D] bg-[#0B1526] px-3 py-1.5">
          <label htmlFor="prl-chart-scrubber" className="sr-only">
            Kéo để xem giá PRL theo từng mốc thời gian
          </label>
          <input
            id="prl-chart-scrubber"
            type="range"
            min={0}
            max={coords.length - 1}
            step={1}
            value={clampedIdx}
            onChange={(e) => setSelectedIndex(Number(e.target.value))}
            className="h-2 w-full cursor-pointer accent-amber-400"
          />
          <span className="shrink-0 font-mono text-[11px] font-medium text-slate-400 tabular-nums">
            {clampedIdx + 1}/{coords.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setSelectedIndex(Math.min(coords.length - 1, clampedIdx + 1))}
          disabled={clampedIdx >= coords.length - 1}
          aria-label="Xem mốc giá kế tiếp"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#243957] bg-[#0B1526] text-slate-200 transition-colors hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
