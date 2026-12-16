import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Calculator,
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Newspaper,
  Pause,
  Play,
  RefreshCw,
  Server,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DEFAULT_RENTAL_SCENARIO,
  GpuRentalSection,
  type RentalScenarioConfig,
} from './components/GpuRentalSection';
import { MacroTickerBar } from './components/MacroTickerBar';
import { OverviewSection } from './components/OverviewSection';
import { OfflineIndicator, PwaInstallButton } from './components/PwaInstallButton';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2
) {
  return lazy(async () => {
    let lastErr: unknown;
    for (let i = 0; i <= retries; i++) {
      try {
        return await factory();
      } catch (err) {
        lastErr = err;
        if (i < retries) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (i + 1)));
        }
      }
    }
    throw lastErr;
  });
}

const AgentChatSection = lazyWithRetry(() =>
  import('./components/AgentChatSection').then((m) => ({ default: m.AgentChatSection }))
);
const CalculatorSection = lazyWithRetry(() =>
  import('./components/CalculatorSection').then((m) => ({ default: m.CalculatorSection }))
);
const GithubSection = lazyWithRetry(() =>
  import('./components/GithubSection').then((m) => ({ default: m.GithubSection }))
);
const NewsSection = lazyWithRetry(() =>
  import('./components/NewsSection').then((m) => ({ default: m.NewsSection }))
);
const RoiInvestmentSection = lazyWithRetry(() =>
  import('./components/RoiInvestmentSection').then((m) => ({ default: m.RoiInvestmentSection }))
);
import type {
  AgentBriefing,
  AgentConfigStatus,
  ChatMessage,
  Fp8ForkForecast,
  GithubFeedResponse,
  GpuRentalMarketSnapshot,
  MacroTickerSnapshot,
  MiningRigConfig,
  NavSection,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  PriceAlertRule,
  RoiPlannerConfig,
  ScanLogEntry,
  XNewsFeedResponse,
} from './types/pearl';
import {
  computePollBackoffMs,
  DEFAULT_PEARL_REPOS,
  DEFAULT_PERYN_ADDRESS,
  DEFAULT_ROI_PLANNER_CONFIG,
  evaluatePriceAlerts,
  formatApiErrorVi,
  formatUsd,
  sanitizeCachedSnapshot,
} from './utils/pearlLogic';

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 10_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function parseJsonSafe<T>(res: Response, fallbackError: string): Promise<T> {
  const rawText = await res.text();
  if (!rawText.trim()) {
    throw new Error(fallbackError);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(fallbackError);
  }
  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : fallbackError;
    throw new Error(errMsg);
  }
  return parsed as T;
}

const STORAGE_REPOS_KEY = 'pearl_pulse_repos_v2';
const STORAGE_RIG_KEY = 'pearl_pulse_rig_v2';
const STORAGE_ALERTS_KEY = 'pearl_pulse_alerts_v1';
const STORAGE_PERYN_ADDR_KEY = 'pearl_pulse_peryn_address_v1';
const STORAGE_CUSTOM_P2P_KEY = 'pearl_pulse_custom_p2p_v1';
const STORAGE_RENTAL_SCENARIO_KEY = 'pearl_pulse_rental_scenario_v1';
const STORAGE_SNAPSHOT_CACHE_KEY = 'pearl_pulse_live_snapshot_v1';
const STORAGE_CHAT_HISTORY_KEY = 'pearl_pulse_chat_history_v1';
const STORAGE_GEMINI_KEY = 'pearl_pulse_gemini_api_key_v1';
const STORAGE_GEMINI_MODEL = 'pearl_pulse_gemini_model_v1';
const STORAGE_ROI_PLANNER_KEY = 'pearl_pulse_roi_planner_v2';

const DEFAULT_AGENT_CONFIG: AgentConfigStatus = {
  hasServerKey: false,
  defaultModel: 'gemini-2.5-flash',
  models: [
    {
      id: 'auto',
      label: 'Tự động (Khuyên dùng)',
      description: 'Ưu tiên Gemini 2.5 Flash, tự động dự phòng khi chạm hạn mức',
    },
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      description: 'Cân bằng tốc độ và chất lượng, tương thích tốt API key cá nhân',
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      description: 'Phân tích chuyên sâu dàn đào, FP8 và tối ưu lợi nhuận',
    },
    {
      id: 'gemini-2.5-flash-lite',
      label: 'Gemini 2.5 Flash-Lite',
      description: 'Phản hồi siêu nhanh, tiết kiệm hạn mức API miễn phí',
    },
    {
      id: 'gemini-2.0-flash',
      label: 'Gemini 2.0 Flash',
      description: 'Model ổn định, độ phủ rộng trên nhiều dự án Google Cloud',
    },
  ],
};

function loadSavedChatMessages(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_CHAT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0 &&
          typeof m.timestamp === 'string'
      )
      .slice(-60);
  } catch {
    return [];
  }
}

interface CachedLiveSnapshot {
  peryn: PerynMinerSnapshot | null;
  price: PearlPriceSnapshot | null;
  github: GithubFeedResponse | null;
  rental: GpuRentalMarketSnapshot | null;
  fp8: Fp8ForkForecast | null;
  news: XNewsFeedResponse | null;
  briefing: AgentBriefing | null;
  macro: MacroTickerSnapshot | null;
}

const DEFAULT_RIG: MiningRigConfig = {
  rigName: '1x 5080 + 5x 5070 Ti + 3x 5060 Ti (1,680 TH/s)',
  dailyPrlYield: 15.67,
  powerWatts: 1808,
  electricityCostVndPerKwh: 3800,
  poolFeePercent: 2,
  usdToVnd: 26500,
};

const DEFAULT_ALERTS: PriceAlertRule[] = [
  {
    id: 'alert-high-default',
    direction: 'above',
    targetUsd: 2.0,
    note: 'Mốc chốt lời trả tiền điện tháng',
    enabled: true,
    createdAt: '2026-11-29T00:00:00Z',
  },
  {
    id: 'alert-low-default',
    direction: 'below',
    targetUsd: 1.25,
    note: 'Kiểm tra lại biên lợi nhuận dàn đào',
    enabled: true,
    createdAt: '2026-11-29T00:00:00Z',
  },
];

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Tổng quan', breadcrumb: 'Tổng quan', icon: LayoutDashboard },
  { id: 'roi', label: 'Đầu tư & ROI 6T', breadcrumb: 'Bảng giá đầu tư ROI & Hòa vốn 6 tháng', icon: TrendingUp },
  { id: 'rental', label: 'Thuê AI 5070 Ti', breadcrumb: 'Đào Pearl vs Thuê AI (4x 5070 Ti)', icon: Server },
  { id: 'github', label: 'GitHub & FP8', breadcrumb: 'GitHub & Dự báo FP8', icon: GitBranch },
  { id: 'news', label: 'Tin tức X', breadcrumb: 'Tin tức X', icon: Newspaper },
  { id: 'agent', label: 'Hỏi AI Agent', breadcrumb: 'Hỏi AI Agent', icon: MessageSquare },
  { id: 'calculator', label: 'Tính lãi đào', breadcrumb: 'Tính lãi & Cảnh báo', icon: Calculator },
];

const INTERVAL_OPTIONS = [
  { label: '1 phút', seconds: 60 },
  { label: '3 phút', seconds: 180 },
  { label: '5 phút', seconds: 300 },
  { label: '15 phút', seconds: 900 },
];

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Persisted miner preferences
  const [trackedSlugs, setTrackedSlugs] = useState<string[]>(() =>
    loadFromStorage(
      STORAGE_REPOS_KEY,
      DEFAULT_PEARL_REPOS.map((r) => r.slug)
    )
  );
  const [perynAddress, setPerynAddress] = useState<string>(() =>
    loadFromStorage(STORAGE_PERYN_ADDR_KEY, DEFAULT_PERYN_ADDRESS)
  );
  const [customP2pRate, setCustomP2pRate] = useState<number | null>(() =>
    loadFromStorage<number | null>(STORAGE_CUSTOM_P2P_KEY, null)
  );
  const [rigConfig, setRigConfig] = useState<MiningRigConfig>(() =>
    loadFromStorage(STORAGE_RIG_KEY, DEFAULT_RIG)
  );
  const [alerts, setAlerts] = useState<PriceAlertRule[]>(() =>
    loadFromStorage(STORAGE_ALERTS_KEY, DEFAULT_ALERTS)
  );
  const [rentalScenario, setRentalScenario] = useState<RentalScenarioConfig>(() =>
    loadFromStorage(STORAGE_RENTAL_SCENARIO_KEY, DEFAULT_RENTAL_SCENARIO)
  );
  const [roiPlannerConfig, setRoiPlannerConfig] = useState<RoiPlannerConfig>(() => {
    const saved = loadFromStorage<Partial<RoiPlannerConfig> | null>(STORAGE_ROI_PLANNER_KEY, null);
    if (!saved || typeof saved !== 'object') return DEFAULT_ROI_PLANNER_CONFIG;
    return {
      ...DEFAULT_ROI_PLANNER_CONFIG,
      ...saved,
      gpus:
        Array.isArray(saved.gpus) && saved.gpus.length > 0
          ? saved.gpus
          : DEFAULT_ROI_PLANNER_CONFIG.gpus,
      months:
        Array.isArray(saved.months) && saved.months.length === 6
          ? saved.months
          : DEFAULT_ROI_PLANNER_CONFIG.months,
    };
  });

  // Auto-update schedule state
  const [intervalSeconds, setIntervalSeconds] = useState<number>(180);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(true);
  const [countdownSec, setCountdownSec] = useState<number>(180);

  // Instant-boot hydration from last known live telemetry (strictly validated so stale/corrupted cache never crashes)
  const initialSnapshot = useMemo(
    () =>
      sanitizeCachedSnapshot(
        loadFromStorage<unknown>(STORAGE_SNAPSHOT_CACHE_KEY, null)
      ),
    []
  );

  // Live feeds state
  const [github, setGithub] = useState<GithubFeedResponse | null>(initialSnapshot?.github ?? null);
  const [githubLoading, setGithubLoading] = useState<boolean>(!initialSnapshot?.github);
  const [githubError, setGithubError] = useState<string | null>(null);

  const [price, setPrice] = useState<PearlPriceSnapshot | null>(initialSnapshot?.price ?? null);
  const [priceLoading, setPriceLoading] = useState<boolean>(!initialSnapshot?.price);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [priceTickDirection, setPriceTickDirection] = useState<'up' | 'down' | 'flat'>('flat');
  const lastPriceRef = useRef<number | null>(initialSnapshot?.price?.priceUsd ?? null);

  const [peryn, setPeryn] = useState<PerynMinerSnapshot | null>(
    initialSnapshot?.peryn?.address === perynAddress ? initialSnapshot.peryn : null
  );
  const [perynLoading, setPerynLoading] = useState<boolean>(
    !(initialSnapshot?.peryn?.address === perynAddress)
  );
  const [perynError, setPerynError] = useState<string | null>(null);

  const [fp8, setFp8] = useState<Fp8ForkForecast | null>(initialSnapshot?.fp8 ?? null);
  const [fp8Loading, setFp8Loading] = useState<boolean>(!initialSnapshot?.fp8);
  const [fp8Error, setFp8Error] = useState<string | null>(null);

  const [news, setNews] = useState<XNewsFeedResponse | null>(initialSnapshot?.news ?? null);
  const [newsLoading, setNewsLoading] = useState<boolean>(!initialSnapshot?.news);
  const [newsError, setNewsError] = useState<string | null>(null);

  const [rental, setRental] = useState<GpuRentalMarketSnapshot | null>(
    initialSnapshot?.rental ?? null
  );
  const [rentalLoading, setRentalLoading] = useState<boolean>(!initialSnapshot?.rental);
  const [rentalError, setRentalError] = useState<string | null>(null);

  const [briefing, setBriefing] = useState<AgentBriefing | null>(initialSnapshot?.briefing ?? null);
  const [briefingLoading, setBriefingLoading] = useState<boolean>(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const [macro, setMacro] = useState<MacroTickerSnapshot | null>(initialSnapshot?.macro ?? null);
  const [btcTickDir, setBtcTickDir] = useState<'up' | 'down' | 'flat'>('flat');
  const [xauTickDir, setXauTickDir] = useState<'up' | 'down' | 'flat'>('flat');
  const lastBtcRef = useRef<number | null>(initialSnapshot?.macro?.btc?.priceUsd ?? null);
  const lastXauRef = useRef<number | null>(initialSnapshot?.macro?.xau?.priceUsd ?? null);

  const [agentConfig, setAgentConfig] = useState<AgentConfigStatus>(DEFAULT_AGENT_CONFIG);
  const [customGeminiKey, setCustomGeminiKey] = useState<string>(() =>
    loadFromStorage<string>(STORAGE_GEMINI_KEY, '')
  );
  const [selectedGeminiModel, setSelectedGeminiModel] = useState<string>(() =>
    loadFromStorage<string>(STORAGE_GEMINI_MODEL, 'auto')
  );
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => loadSavedChatMessages());
  const [chatSending, setChatSending] = useState<boolean>(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const customGeminiKeyRef = useRef(customGeminiKey);
  customGeminiKeyRef.current = customGeminiKey;
  const selectedGeminiModelRef = useRef(selectedGeminiModel);
  selectedGeminiModelRef.current = selectedGeminiModel;

  const [scanLogs, setScanLogs] = useState<ScanLogEntry[]>([]);
  const [isScanningAll, setIsScanningAll] = useState<boolean>(false);

  const trackedSlugsRef = useRef(trackedSlugs);
  trackedSlugsRef.current = trackedSlugs;
  const perynAddressRef = useRef(perynAddress);
  perynAddressRef.current = perynAddress;
  const scanInFlightRef = useRef(false);

  const appendLog = useCallback((kind: ScanLogEntry['kind'], message: string) => {
    setScanLogs((prev) => [
      {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        kind,
        message,
      },
      ...prev.slice(0, 14),
    ]);
  }, []);

  // Sync preferences to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_REPOS_KEY, JSON.stringify(trackedSlugs));
    } catch {
      // Ignore storage quota errors
    }
  }, [trackedSlugs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PERYN_ADDR_KEY, JSON.stringify(perynAddress));
    } catch {
      // Ignore
    }
  }, [perynAddress]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_RIG_KEY, JSON.stringify(rigConfig));
    } catch {
      // Ignore
    }
  }, [rigConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_ALERTS_KEY, JSON.stringify(alerts));
    } catch {
      // Ignore
    }
  }, [alerts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_RENTAL_SCENARIO_KEY, JSON.stringify(rentalScenario));
    } catch {
      // Ignore
    }
  }, [rentalScenario]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_ROI_PLANNER_KEY, JSON.stringify(roiPlannerConfig));
    } catch {
      // Ignore
    }
  }, [roiPlannerConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_GEMINI_KEY, JSON.stringify(customGeminiKey));
    } catch {
      // Ignore
    }
  }, [customGeminiKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_GEMINI_MODEL, JSON.stringify(selectedGeminiModel));
    } catch {
      // Ignore
    }
  }, [selectedGeminiModel]);

  useEffect(() => {
    if (chatSending) return;
    try {
      const toSave = chatMessages.filter((m) => m.content.trim().length > 0).slice(-60);
      window.localStorage.setItem(STORAGE_CHAT_HISTORY_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore storage quota errors
    }
  }, [chatMessages, chatSending]);

  // Load server AI agent config (whether server GEMINI_API_KEY is present & model catalog)
  useEffect(() => {
    let active = true;
    fetchWithTimeout('/api/agent/config', {}, 8000)
      .then((res) => (res.ok ? (res.json() as Promise<AgentConfigStatus>) : null))
      .then((cfg) => {
        if (active && cfg && Array.isArray(cfg.models) && cfg.models.length > 0) {
          setAgentConfig(cfg);
        }
      })
      .catch(() => {
        // Keep DEFAULT_AGENT_CONFIG fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchGithubData = useCallback(
    async (slugs: string[], force = false): Promise<GithubFeedResponse | null> => {
      setGithubLoading(true);
      setGithubError(null);
      try {
        const params = new URLSearchParams();
        if (slugs.length > 0) params.set('repos', slugs.join(','));
        if (force) params.set('force', '1');
        const res = await fetchWithTimeout(`/api/github?${params.toString()}`, {}, 15_000);
        const feed = await parseJsonSafe<GithubFeedResponse>(res, 'Không thể tải GitHub.');
        setGithub(feed);
        return feed;
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi kết nối GitHub.');
        setGithubError(msg);
        return null;
      } finally {
        setGithubLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CUSTOM_P2P_KEY, JSON.stringify(customP2pRate));
    } catch {
      // Ignore
    }
  }, [customP2pRate]);

  // Unified effective P2P USDT -> VND rate across the entire web app
  const effectiveP2pRate =
    customP2pRate ?? price?.p2p?.sellUsdtVnd ?? rigConfig.usdToVnd ?? 26460;

  // Automatically sync calculator VND/USDT rate when live P2P updates (if user didn't lock a custom rate)
  useEffect(() => {
    const liveRate = customP2pRate ?? price?.p2p?.sellUsdtVnd;
    if (liveRate && liveRate > 0) {
      setRigConfig((prev) =>
        prev.usdToVnd === liveRate ? prev : { ...prev, usdToVnd: liveRate }
      );
    }
  }, [customP2pRate, price?.p2p?.sellUsdtVnd]);

  const applyPriceSnapshot = useCallback((snap: PearlPriceSnapshot) => {
    if (snap.priceUsd !== null && lastPriceRef.current !== null) {
      if (snap.priceUsd > lastPriceRef.current) {
        setPriceTickDirection('up');
      } else if (snap.priceUsd < lastPriceRef.current) {
        setPriceTickDirection('down');
      } else {
        setPriceTickDirection('flat');
      }
    }
    if (snap.priceUsd !== null) {
      lastPriceRef.current = snap.priceUsd;
    }
    setPrice(snap);
  }, []);

  // Keep browser tab title updated with live PRL price & 24h change (e.g. "PRL $1.5624 +4.4% · Pearl Pulse")
  useEffect(() => {
    if (
      price?.priceUsd !== null &&
      price?.priceUsd !== undefined &&
      Number.isFinite(price.priceUsd)
    ) {
      const priceStr = formatUsd(price.priceUsd, 4);
      const pctStr =
        price.change24hPercent !== null &&
        price.change24hPercent !== undefined &&
        Number.isFinite(price.change24hPercent)
          ? ` ${price.change24hPercent >= 0 ? '+' : ''}${price.change24hPercent.toFixed(1)}%`
          : '';
      document.title = `PRL ${priceStr}${pctStr} · Pearl Pulse`;
    } else {
      document.title = 'PRL · Pearl Pulse';
    }
  }, [price?.priceUsd, price?.change24hPercent]);

  const fetchPriceData = useCallback(
    async (force = false): Promise<PearlPriceSnapshot | null> => {
      setPriceLoading(true);
      setPriceError(null);
      try {
        const res = await fetchWithTimeout(`/api/price${force ? '?force=1' : ''}`, {}, 12_000);
        const snap = await parseJsonSafe<PearlPriceSnapshot>(
          res,
          'Không thể cập nhật giá PEARL từ Gate.io.'
        );
        applyPriceSnapshot(snap);
        return snap;
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi tải giá PEARL từ sàn Gate.io.');
        setPriceError(msg);
        return null;
      } finally {
        setPriceLoading(false);
      }
    },
    [applyPriceSnapshot]
  );

  const applyMacroSnapshot = useCallback((snap: MacroTickerSnapshot) => {
    const nextBtc = snap.btc?.priceUsd ?? null;
    if (nextBtc !== null && lastBtcRef.current !== null) {
      setBtcTickDir(
        nextBtc > lastBtcRef.current ? 'up' : nextBtc < lastBtcRef.current ? 'down' : 'flat'
      );
    }
    if (nextBtc !== null) lastBtcRef.current = nextBtc;

    const nextXau = snap.xau?.priceUsd ?? null;
    if (nextXau !== null && lastXauRef.current !== null) {
      setXauTickDir(
        nextXau > lastXauRef.current ? 'up' : nextXau < lastXauRef.current ? 'down' : 'flat'
      );
    }
    if (nextXau !== null) lastXauRef.current = nextXau;

    setMacro(snap);
  }, []);

  // Self-healing sequential live tick loop (PRL + BTC + XAU in 1 single HTTP request, zero overlap, exponential backoff on blips)
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    let active = true;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const scheduleNext = () => {
      if (!active) return;
      const baseMs = document.visibilityState === 'hidden' ? 15_000 : 6000;
      const delayMs = computePollBackoffMs(baseMs, consecutiveFailures, 45_000);
      timerId = window.setTimeout(() => void pollOnce(), delayMs);
    };

    const pollOnce = async () => {
      if (!active) return;
      if (navigator.onLine === false) {
        scheduleNext();
        return;
      }
      try {
        const res = await fetchWithTimeout('/api/live-ticks', {}, 9000);
        if (!res.ok) {
          consecutiveFailures += 1;
        } else {
          const payload = (await res.json()) as {
            price?: PearlPriceSnapshot | null;
            macro?: MacroTickerSnapshot | null;
          };
          if (active) {
            if (payload.price?.priceUsd) applyPriceSnapshot(payload.price);
            if (payload.macro?.btc?.priceUsd || payload.macro?.xau?.priceUsd) {
              applyMacroSnapshot(payload.macro);
            }
          }
          consecutiveFailures = 0;
        }
      } catch {
        consecutiveFailures += 1;
      } finally {
        scheduleNext();
      }
    };

    scheduleNext();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [autoRefreshEnabled, applyPriceSnapshot, applyMacroSnapshot]);

  // Self-healing sequential 30-second live Peryn mining profit & hashrate loop (zero overlap, backoff on 503/network drops)
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    let active = true;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const scheduleNext = () => {
      if (!active) return;
      const delayMs = computePollBackoffMs(30_000, consecutiveFailures, 90_000);
      timerId = window.setTimeout(() => void pollPeryn(), delayMs);
    };

    const pollPeryn = async () => {
      if (!active) return;
      if (document.visibilityState === 'hidden' || navigator.onLine === false) {
        scheduleNext();
        return;
      }
      try {
        const params = new URLSearchParams({ address: perynAddressRef.current });
        const res = await fetchWithTimeout(`/api/peryn?${params.toString()}`, {}, 14_000);
        if (!res.ok) {
          consecutiveFailures += 1;
        } else {
          const snap = (await res.json()) as PerynMinerSnapshot;
          if (active && snap?.address) {
            setPeryn(snap);
            setPerynError(null);
          }
          consecutiveFailures = 0;
        }
      } catch {
        consecutiveFailures += 1;
      } finally {
        scheduleNext();
      }
    };

    scheduleNext();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [autoRefreshEnabled]);

  // Self-healing sequential 5-minute live Clore.ai & Vast.ai 4x RTX 5070 Ti rental price loop
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    let active = true;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const scheduleNext = () => {
      if (!active) return;
      const delayMs = computePollBackoffMs(300_000, consecutiveFailures, 600_000);
      timerId = window.setTimeout(() => void pollRental(), delayMs);
    };

    const pollRental = async () => {
      if (!active) return;
      if (document.visibilityState === 'hidden' || navigator.onLine === false) {
        scheduleNext();
        return;
      }
      try {
        const res = await fetchWithTimeout('/api/gpu-rental?gpuCount=4', {}, 15_000);
        if (!res.ok) {
          consecutiveFailures += 1;
        } else {
          const snap = (await res.json()) as GpuRentalMarketSnapshot;
          if (active && snap?.clore) {
            setRental(snap);
          }
          consecutiveFailures = 0;
        }
      } catch {
        consecutiveFailures += 1;
      } finally {
        scheduleNext();
      }
    };

    scheduleNext();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [autoRefreshEnabled]);

  const fetchPerynData = useCallback(
    async (address: string, force = false): Promise<PerynMinerSnapshot | null> => {
      setPerynLoading(true);
      setPerynError(null);
      try {
        const params = new URLSearchParams({ address });
        if (force) params.set('force', '1');
        const res = await fetchWithTimeout(`/api/peryn?${params.toString()}`, {}, 15_000);
        const snap = await parseJsonSafe<PerynMinerSnapshot>(
          res,
          'Không thể lấy dữ liệu đào từ Peryn.'
        );
        setPeryn(snap);
        return snap;
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi kết nối pool Peryn.');
        setPerynError(msg);
        return null;
      } finally {
        setPerynLoading(false);
      }
    },
    []
  );

  const fetchFp8Forecast = useCallback(
    async (mainnetHeight: number | null, force = false): Promise<Fp8ForkForecast | null> => {
      setFp8Loading(true);
      setFp8Error(null);
      try {
        const params = new URLSearchParams();
        if (mainnetHeight) params.set('mainnetHeight', String(mainnetHeight));
        if (force) params.set('force', '1');
        const headers: Record<string, string> = {};
        if (customGeminiKeyRef.current.trim()) {
          headers['x-gemini-api-key'] = customGeminiKeyRef.current.trim();
        }
        const res = await fetchWithTimeout(`/api/fp8-forecast?${params.toString()}`, { headers }, 22_000);
        const forecast = await parseJsonSafe<Fp8ForkForecast>(
          res,
          'Không thể phân tích lịch FP8.'
        );
        setFp8(forecast);
        return forecast;
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi phân tích tiến độ FP8.');
        setFp8Error(msg);
        return null;
      } finally {
        setFp8Loading(false);
      }
    },
    []
  );

  const fetchNewsData = useCallback(async (force = false): Promise<XNewsFeedResponse | null> => {
    setNewsLoading(true);
    setNewsError(null);
    try {
      const res = await fetchWithTimeout(`/api/x-news${force ? '?force=1' : ''}`, {}, 20_000);
      const feed = await parseJsonSafe<XNewsFeedResponse>(res, 'Không thể quét tin tức trên X.');
      setNews(feed);
      return feed;
    } catch (err) {
      const msg = formatApiErrorVi(err, 'Lỗi tải tin X.');
      setNewsError(msg);
      return null;
    } finally {
      setNewsLoading(false);
    }
  }, []);

  const fetchRentalData = useCallback(
    async (force = false): Promise<GpuRentalMarketSnapshot | null> => {
      setRentalLoading(true);
      setRentalError(null);
      try {
        const res = await fetchWithTimeout(
          `/api/gpu-rental?gpuCount=4${force ? '&force=1' : ''}`,
          {},
          16_000
        );
        const snap = await parseJsonSafe<GpuRentalMarketSnapshot>(
          res,
          'Không thể tải giá thuê GPU 4x 5070 Ti.'
        );
        setRental(snap);
        return snap;
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi tải giá thuê Clore.ai & Vast.ai.');
        setRentalError(msg);
        return null;
      } finally {
        setRentalLoading(false);
      }
    },
    []
  );

  const fetchAgentBriefing = useCallback(
    async (
      gh: GithubFeedResponse | null,
      pr: PearlPriceSnapshot | null,
      nw: XNewsFeedResponse | null,
      py: PerynMinerSnapshot | null,
      fp: Fp8ForkForecast | null,
      force = false
    ) => {
      setBriefingLoading(true);
      setBriefingError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customGeminiKeyRef.current.trim()) {
          headers['x-gemini-api-key'] = customGeminiKeyRef.current.trim();
        }
        const res = await fetchWithTimeout(
          '/api/agent/brief',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ github: gh, price: pr, news: nw, peryn: py, fp8: fp, force }),
          },
          22_000
        );
        const data = await parseJsonSafe<AgentBriefing>(res, 'Không thể tạo tóm tắt AI Agent.');
        setBriefing(data);
      } catch (err) {
        const msg = formatApiErrorVi(err, 'Lỗi tổng hợp bản tin AI.');
        setBriefingError(msg);
      } finally {
        setBriefingLoading(false);
      }
    },
    []
  );

  // Persist latest real telemetry snapshot (debounced) for 0ms instant boot on next open
  useEffect(() => {
    if (!peryn && !price && !github && !rental && !macro) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: CachedLiveSnapshot = {
          peryn,
          price,
          github,
          rental,
          fp8,
          news,
          briefing,
          macro,
        };
        window.localStorage.setItem(STORAGE_SNAPSHOT_CACHE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [peryn, price, github, rental, fp8, news, briefing, macro]);

  // If Peryn had a transient 503 with no data yet, auto-retry smoothly after 8 seconds
  useEffect(() => {
    if (!perynError || peryn) return;
    const retryTimer = window.setTimeout(() => {
      void fetchPerynData(perynAddressRef.current, false);
    }, 8000);
    return () => window.clearTimeout(retryTimer);
  }, [perynError, peryn, fetchPerynData]);

  // Immediately refresh live PRL/BTC/XAU & Peryn when returning from background/locked phone or regaining network (debounced & overlap-safe)
  useEffect(() => {
    let resumeInFlight = false;
    const handleResume = () => {
      if (document.visibilityState !== 'visible' || !autoRefreshEnabled || resumeInFlight) return;
      resumeInFlight = true;
      void Promise.allSettled([
        fetchWithTimeout('/api/live-ticks', {}, 9000)
          .then((res) => (res.ok ? res.json() : null))
          .then((payload: { price?: PearlPriceSnapshot | null; macro?: MacroTickerSnapshot | null } | null) => {
            if (payload?.price?.priceUsd) applyPriceSnapshot(payload.price);
            if (payload?.macro?.btc?.priceUsd || payload?.macro?.xau?.priceUsd) {
              applyMacroSnapshot(payload.macro);
            }
          }),
        fetchPerynData(perynAddressRef.current, false),
      ]).finally(() => {
        resumeInFlight = false;
      });
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
    };
  }, [autoRefreshEnabled, applyPriceSnapshot, applyMacroSnapshot, fetchPerynData]);

  const runFullScan = useCallback(
    async (force = false, reasonLabel = 'Quét tự động') => {
      if (scanInFlightRef.current && !force) return;
      scanInFlightRef.current = true;
      setIsScanningAll(true);
      setCountdownSec(intervalSeconds);
      const forceAi = force && reasonLabel === 'Quét thủ công';

      let ghData: GithubFeedResponse | null = null;
      let prData: PearlPriceSnapshot | null = null;
      let pyData: PerynMinerSnapshot | null = null;
      let rtData: GpuRentalMarketSnapshot | null = null;

      try {
        if (!force) {
          // Fast single-round-trip bootstrap for initial load (reduces 4 parallel cold requests to 1)
          try {
            const params = new URLSearchParams({ address: perynAddressRef.current });
            if (trackedSlugsRef.current.length > 0) {
              params.set('repos', trackedSlugsRef.current.join(','));
            }
            const res = await fetchWithTimeout(`/api/bootstrap?${params.toString()}`, {}, 18_000);
            const boot = await parseJsonSafe<{
              peryn: PerynMinerSnapshot | null;
              perynError: string | null;
              price: PearlPriceSnapshot | null;
              priceError: string | null;
              github: GithubFeedResponse | null;
              githubError: string | null;
              rental: GpuRentalMarketSnapshot | null;
              rentalError: string | null;
              macro?: MacroTickerSnapshot | null;
            }>(res, 'Không thể tải dữ liệu khởi động.');

            if (boot.macro) {
              applyMacroSnapshot(boot.macro);
            }

            if (boot.peryn) {
              setPeryn(boot.peryn);
              setPerynError(null);
              pyData = boot.peryn;
            } else if (boot.perynError) {
              setPerynError(boot.perynError);
            }
            setPerynLoading(false);

            if (boot.price) {
              applyPriceSnapshot(boot.price);
              setPriceError(null);
              prData = boot.price;
            } else if (boot.priceError) {
              setPriceError(boot.priceError);
            }
            setPriceLoading(false);

            if (boot.github) {
              setGithub(boot.github);
              setGithubError(null);
              ghData = boot.github;
            } else if (boot.githubError) {
              setGithubError(boot.githubError);
            }
            setGithubLoading(false);

            if (boot.rental) {
              setRental(boot.rental);
              setRentalError(null);
              rtData = boot.rental;
            } else if (boot.rentalError) {
              setRentalError(boot.rentalError);
            }
            setRentalLoading(false);
          } catch {
            // Fall back to individual parallel fetches if bootstrap fails
            const [ghRes, prRes, pyRes, rtRes] = await Promise.all([
              fetchGithubData(trackedSlugsRef.current, false),
              fetchPriceData(false),
              fetchPerynData(perynAddressRef.current, false),
              fetchRentalData(false),
            ]);
            ghData = ghRes;
            prData = prRes;
            pyData = pyRes;
            rtData = rtRes;
          }
        } else {
          const [ghRes, prRes, pyRes, rtRes, macroRes] = await Promise.all([
            fetchGithubData(trackedSlugsRef.current, true),
            fetchPriceData(true),
            fetchPerynData(perynAddressRef.current, true),
            fetchRentalData(true),
            fetchWithTimeout('/api/macro-ticker?force=1', {}, 10_000)
              .then((r) => (r.ok ? (r.json() as Promise<MacroTickerSnapshot>) : null))
              .catch(() => null),
          ]);
          ghData = ghRes;
          prData = prRes;
          pyData = pyRes;
          rtData = rtRes;
          if (macroRes) applyMacroSnapshot(macroRes);
        }

        // Secondary AI & news feeds load in parallel right after primary dashboard is already interactive
        const [nwData, fp8Data] = await Promise.all([
          fetchNewsData(forceAi),
          fetchFp8Forecast(pyData?.mainnetHeight ?? null, forceAi),
        ]);

        const priceText = prData?.priceUsd ? formatUsd(prData.priceUsd, 4) : 'chưa rõ giá';
        const perynText = pyData
          ? `Peryn ${pyData.estimatedDailyPrl.toFixed(2)} PRL/ngày (${pyData.hashrate1hTh.toFixed(0)} TH/s)`
          : 'Peryn chưa đồng bộ';
        const rentalText =
          rtData?.clore.floorDailyUsd || rtData?.vast.floorDailyUsd
            ? ` · Thuê 4x5070Ti Clore ${rtData.clore.floorDailyUsd ? `$${rtData.clore.floorDailyUsd}` : '—'} / Vast ${rtData.vast.floorDailyUsd ? `$${rtData.vast.floorDailyUsd}` : '—'}/ngày`
            : '';
        appendLog(
          'scan',
          `${reasonLabel} hoàn tất: ${perynText} · PRL ${priceText}${rentalText} · ${ghData?.repos.length ?? 0} kho GitHub · ${nwData?.items.length ?? 0} tin X`
        );

        await fetchAgentBriefing(ghData, prData, nwData, pyData, fp8Data, forceAi);
      } finally {
        scanInFlightRef.current = false;
        setIsScanningAll(false);
      }
    },
    [
      intervalSeconds,
      applyPriceSnapshot,
      applyMacroSnapshot,
      fetchGithubData,
      fetchPriceData,
      fetchPerynData,
      fetchNewsData,
      fetchRentalData,
      fetchFp8Forecast,
      fetchAgentBriefing,
      appendLog,
    ]
  );

  // Initial scan on mount
  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void runFullScan(false, 'Khởi động Agent');
  }, [runFullScan]);

  // Real auto-update countdown loop (pauses work while tab is hidden, never calls side-effects inside state updater)
  const countdownRef = useRef(intervalSeconds);
  useEffect(() => {
    countdownRef.current = intervalSeconds;
    setCountdownSec(intervalSeconds);
  }, [intervalSeconds]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (countdownRef.current <= 1) {
        countdownRef.current = intervalSeconds;
        setCountdownSec(intervalSeconds);
        // Periodic background refresh uses server SWR caches (force=false) to avoid hammering upstream APIs
        void runFullScan(false, 'Quét định kỳ');
      } else {
        countdownRef.current -= 1;
        setCountdownSec(countdownRef.current);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRefreshEnabled, intervalSeconds, runFullScan]);

  // Evaluate triggered price alerts
  const triggeredAlerts = useMemo(
    () => evaluatePriceAlerts(price?.priceUsd ?? null, alerts),
    [price?.priceUsd, alerts]
  );
  const triggeredAlertIds = useMemo(
    () => new Set(triggeredAlerts.map((a) => a.id)),
    [triggeredAlerts]
  );

  // Peryn address change handler
  const handleChangePerynAddress = (nextAddress: string) => {
    setPerynAddress(nextAddress);
    appendLog('scan', `Đổi ví theo dõi Peryn sang ${nextAddress.slice(0, 14)}...`);
    void fetchPerynData(nextAddress, true);
  };

  const handleSyncPerynToCalculator = (dailyPrl: number) => {
    setRigConfig((prev) => ({
      ...prev,
      dailyPrlYield: dailyPrl,
      poolFeePercent: peryn?.feePct ?? prev.poolFeePercent,
    }));
    setActiveNav('calculator');
  };

  // Repo management handlers
  const handleAddRepo = (slug: string) => {
    const next = [...trackedSlugs, slug];
    setTrackedSlugs(next);
    appendLog('github', `Đã thêm kho GitHub ${slug} vào danh sách theo dõi`);
    void fetchGithubData(next, false);
  };

  const handleRemoveRepo = (slug: string) => {
    const next = trackedSlugs.filter((s) => s.toLowerCase() !== slug.toLowerCase());
    setTrackedSlugs(next);
    setGithub((prev) =>
      prev
        ? { ...prev, repos: prev.repos.filter((r) => r.slug.toLowerCase() !== slug.toLowerCase()) }
        : prev
    );
    appendLog('github', `Đã gỡ kho GitHub ${slug}`);
  };

  // Price alert handlers
  const handleAddAlert = (rule: Omit<PriceAlertRule, 'id' | 'createdAt'>) => {
    const created: PriceAlertRule = {
      ...rule,
      id: `alert-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setAlerts((prev) => [created, ...prev]);
    appendLog(
      'alert',
      `Đã đặt cảnh báo khi PRL ${rule.direction === 'above' ? 'vượt' : 'giảm dưới'} ${formatUsd(rule.targetUsd, 3)}`
    );
  };

  const handleToggleAlert = (id: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)));
  };

  const handleDeleteAlert = (id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  // Build concise live context for AI Agent chat (includes Peryn + FP8 + GitHub + Price + X)
  const liveContextSummary = useMemo(() => {
    const perynLine = peryn
      ? `Dàn đào Peryn (${peryn.address.slice(0, 14)}...): Hashrate 1h=${peryn.hashrate1hTh} TH/s, 24h=${peryn.hashrate24hTh} TH/s, Ước tính/ngày=${peryn.estimatedDailyPrl.toFixed(2)} PRL, Thực nhận 24h=${peryn.credited24hPrl.toFixed(2)} PRL, Balance=${peryn.balancePrl.toFixed(2)} PRL, Reject=${peryn.rejectRatePercent}%, Worker online=${peryn.onlineWorkers}/${peryn.totalWorkers}, Block Mainnet=${peryn.mainnetHeight ?? 'N/A'}`
      : 'Dàn đào Peryn: đang tải';
    const fp8Line = fp8
      ? `Dự báo FP8 Hardfork: ${fp8.currentStage} | Khung thời gian: ${fp8.estimatedMainnetWindow} | Phân tích: ${fp8.executiveAnalysisVi} | Blockers: ${fp8.remainingBlockers.join('; ')}`
      : 'Dự báo FP8: đang phân tích';
    const priceLine = price?.priceUsd
      ? `Giá PRL: $${price.priceUsd} (24h: ${price.change24hPercent?.toFixed(2) ?? 'N/A'}%), sàn: ${price.exchangeNote}`
      : 'Giá PRL: đang cập nhật';
    const repoLine = (github?.repos || [])
      .slice(0, 5)
      .map(
        (r) =>
          `${r.slug} (release: ${r.latestRelease?.tagName || 'none'}, commit: ${r.recentCommits[0]?.message || 'N/A'})`
      )
      .join('; ');
    const newsLine = (news?.items || [])
      .slice(0, 4)
      .map((n) => `[${n.category}] ${n.headline}`)
      .join('; ');
    const rentalLine = rental
      ? `Giá cho thuê AI 4x RTX 5070 Ti: Clore.ai sàn $${rental.clore.floorDailyUsd ?? 'N/A'}/ngày (trung vị $${rental.clore.medianDailyUsd ?? 'N/A'}/ngày, đang thuê ${rental.clore.rentedMatchingRigs}/${rental.clore.totalMatchingRigs} dàn 4x, phí chủ máy ~10%) | Vast.ai sàn $${rental.vast.floorHourlyUsd ?? 'N/A'}/giờ ($${rental.vast.floorDailyUsd ?? 'N/A'}/ngày, trung vị $${rental.vast.medianDailyUsd ?? 'N/A'}/ngày, ${rental.vast.availableMatchingRigs} dàn đang mở, phí chủ máy ~25%) | Tỷ giá P2P ${effectiveP2pRate} VND/USDT`
      : 'Giá cho thuê AI 4x RTX 5070 Ti: đang tải';
    return `${perynLine}\n${fp8Line}\n${priceLine}\n${rentalLine}\nGitHub: ${repoLine || 'chưa có'}\nTin X: ${newsLine || 'chưa có'}`;
  }, [peryn, fp8, github, price, news, rental, effectiveP2pRate]);

  const handleStopChat = useCallback(() => {
    chatAbortRef.current?.abort();
  }, []);

  const streamAgentReply = useCallback(
    async (
      promptText: string,
      historyPayload: Array<{ role: 'user' | 'assistant'; content: string }>,
      botMsgId: string
    ) => {
      const controller = new AbortController();
      chatAbortRef.current = controller;
      setChatSending(true);
      setStreamingMessageId(botMsgId);

      let accumulated = '';
      let streamErrorMessage: string | null = null;
      let receivedDone = false;

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customGeminiKeyRef.current.trim()) {
          headers['x-gemini-api-key'] = customGeminiKeyRef.current.trim();
        }

        const res = await fetch('/api/agent/chat/stream', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            message: promptText,
            history: historyPayload,
            contextSummary: liveContextSummary,
            model: selectedGeminiModelRef.current,
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
          // Handle JSON error or fallback non-streaming response cleanly
          const parsed = await parseJsonSafe<{
            reply?: string;
            modelUsed?: string;
            sources?: ChatMessage['sources'];
          }>(
            res,
            'AI Agent tạm thời không thể phản hồi lúc này. Vui lòng thử gửi lại sau vài giây.'
          );
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId
                ? {
                    ...m,
                    content: parsed.reply || 'AI Agent chưa trả về nội dung.',
                    modelUsed: parsed.modelUsed,
                    sources: parsed.sources || [],
                    isError: false,
                  }
                : m
            )
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        const processEventBlock = (rawBlock: string) => {
          const lines = rawBlock.split(/\r?\n/);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
          } catch {
            return;
          }

          if (eventName === 'chunk' && typeof payload.text === 'string') {
            accumulated += payload.text;
            const nextText = accumulated;
            setChatMessages((prev) =>
              prev.map((m) => (m.id === botMsgId ? { ...m, content: nextText } : m))
            );
          } else if (eventName === 'done') {
            receivedDone = true;
            const modelUsed =
              typeof payload.modelUsed === 'string' ? payload.modelUsed : undefined;
            const sources = Array.isArray(payload.sources)
              ? (payload.sources as ChatMessage['sources'])
              : [];
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === botMsgId
                  ? {
                      ...m,
                      content: accumulated.trim() || 'AI Agent chưa trả về nội dung.',
                      modelUsed,
                      sources,
                      isError: false,
                    }
                  : m
              )
            );
          } else if (eventName === 'error') {
            streamErrorMessage =
              typeof payload.error === 'string'
                ? payload.error
                : 'AI Agent gặp sự cố khi xử lý câu hỏi.';
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (value) {
            buffer += decoder.decode(value, { stream: !done });
            const blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              if (block.trim()) processEventBlock(block);
            }
          }
          if (done) {
            if (buffer.trim()) processEventBlock(buffer);
            break;
          }
        }

        if (streamErrorMessage) {
          throw new Error(streamErrorMessage);
        }
        if (!receivedDone && !accumulated.trim()) {
          throw new Error('Kết nối tới AI Agent bị ngắt trước khi nhận phản hồi.');
        }
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError');

        if (isAbort) {
          setChatMessages((prev) => {
            if (!accumulated.trim()) {
              return prev.filter((m) => m.id !== botMsgId);
            }
            return prev.map((m) =>
              m.id === botMsgId
                ? { ...m, content: `${accumulated.trim()}\n\n*(Đã dừng tạo phản hồi)*` }
                : m
            );
          });
        } else {
          const errText = formatApiErrorVi(
            err,
            'AI Agent tạm thời gián đoạn kết nối. Bạn vui lòng bấm gửi lại sau ít giây.'
          );
          setChatMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId
                ? {
                    ...m,
                    content: accumulated.trim()
                      ? `${accumulated.trim()}\n\n> ⚠️ Kết nối gián đoạn: ${errText}`
                      : errText,
                    isError: !accumulated.trim(),
                  }
                : m
            )
          );
        }
      } finally {
        if (chatAbortRef.current === controller) {
          chatAbortRef.current = null;
        }
        setChatSending(false);
        setStreamingMessageId(null);
      }
    },
    [liveContextSummary]
  );

  const handleSendChat = useCallback(
    async (text: string) => {
      if (chatSending) return;
      const nowIso = new Date().toISOString();
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: nowIso,
      };
      const botMsgId = `msg-a-${Date.now() + 1}`;
      const botPlaceholder: ChatMessage = {
        id: botMsgId,
        role: 'assistant',
        content: '',
        timestamp: nowIso,
      };
      const historyPayload = chatMessages
        .filter((m) => !m.isError && m.content.trim().length > 0)
        .slice(-12)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      setChatMessages((prev) => [...prev, userMsg, botPlaceholder]);
      await streamAgentReply(text, historyPayload, botMsgId);
    },
    [chatMessages, chatSending, streamAgentReply]
  );

  const handleRetryChatError = useCallback(
    async (errorMessageId: string) => {
      if (chatSending) return;
      const errorIdx = chatMessages.findIndex((m) => m.id === errorMessageId);
      if (errorIdx < 0) return;

      // Find the preceding user message to resend cleanly without duplicating it
      let userIdx = -1;
      for (let i = errorIdx - 1; i >= 0; i--) {
        if (chatMessages[i].role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return;

      const promptText = chatMessages[userIdx].content;
      const historyPayload = chatMessages
        .slice(0, userIdx)
        .filter((m) => !m.isError && m.content.trim().length > 0)
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const botMsgId = `msg-a-${Date.now()}`;
      const botPlaceholder: ChatMessage = {
        id: botMsgId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
      };

      // Replace the failed error bubble in place to preserve chronological order
      setChatMessages((prev) =>
        prev.map((m) => (m.id === errorMessageId ? botPlaceholder : m))
      );
      await streamAgentReply(promptText, historyPayload, botMsgId);
    },
    [chatMessages, chatSending, streamAgentReply]
  );

  const currentNavItem = NAV_ITEMS.find((i) => i.id === activeNav) || NAV_ITEMS[0];
  const formattedCountdown = `${String(Math.floor(countdownSec / 60)).padStart(2, '0')}:${String(
    countdownSec % 60
  ).padStart(2, '0')}`;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-[#1C2D45] px-6">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveNav('overview');
              setMobileMenuOpen(false);
            }}
            className="font-display text-[19px] font-bold tracking-[-0.02em] text-slate-50 whitespace-nowrap"
          >
            Pearl <span className="text-sky-300">Pulse</span>
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Đóng thanh điều hướng"
            className="rounded-md p-1.5 text-slate-400 hover:bg-[#15243B] hover:text-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Điều hướng chính" className="space-y-1 px-3 py-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveNav(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-400/12 text-sky-200'
                    : 'text-slate-400 hover:bg-[#15243B]/70 hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-sky-300' : ''}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Continuous Auto-Update Controller */}
      <div className="border-t border-[#1C2D45] p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-300">Tự động cập nhật</span>
          <span className="font-mono font-medium text-sky-300 tabular-nums">
            {autoRefreshEnabled ? formattedCountdown : 'Tạm dừng'}
          </span>
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <label htmlFor="auto-refresh-interval" className="sr-only">
            Chu kỳ quét tự động
          </label>
          <select
            id="auto-refresh-interval"
            value={intervalSeconds}
            onChange={(e) => {
              const sec = Number(e.target.value);
              setIntervalSeconds(sec);
              setCountdownSec(sec);
            }}
            className="flex-1 rounded-md border border-[#243957] bg-[#09111E] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            {INTERVAL_OPTIONS.map((opt) => (
              <option key={opt.seconds} value={opt.seconds}>
                Mỗi {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAutoRefreshEnabled((v) => !v)}
            aria-label={autoRefreshEnabled ? 'Tạm dừng tự động quét' : 'Tiếp tục tự động quét'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#243957] text-slate-300 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
          >
            {autoRefreshEnabled ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#09111E] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-[#1C2D45] bg-[#0C1626] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-[#050A12]/70 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 border-r border-[#1C2D45] bg-[#0C1626]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="lg:pl-60">
        {/* Sticky Top Stack: Live PRL/USD, BTC/USD & XAU/USD Horizontal Bar + Header (follows scroll everywhere) */}
        <div className="sticky top-0 z-20">
          <MacroTickerBar
            price={price}
            prlDirection={priceTickDirection}
            macro={macro}
            btcDirection={btcTickDir}
            xauDirection={xauTickDir}
          />

          {/* Strict SaaS Top Header Bar */}
          <header className="flex h-14 items-center justify-between gap-6 border-b border-[#1C2D45] bg-[#09111E]/95 px-4 backdrop-blur-sm sm:h-16 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Mở menu điều hướng"
                className="rounded-md p-2 text-slate-400 hover:bg-[#15243B] hover:text-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-[14px]">
                <span className="hidden font-medium text-slate-400 sm:inline whitespace-nowrap">
                  Pearl Pulse
                </span>
                <span className="hidden text-slate-600 sm:inline" aria-hidden="true">
                  /
                </span>
                <h1 className="truncate font-semibold tracking-[-0.01em] text-slate-50">
                  {currentNavItem.breadcrumb}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <PwaInstallButton />
              <button
                type="button"
                onClick={() => void runFullScan(true, 'Quét thủ công')}
                disabled={isScanningAll}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-sky-400 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:opacity-60 sm:gap-2 sm:px-4"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isScanningAll ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {isScanningAll ? 'Đang quét...' : 'Quét dữ liệu ngay'}
                </span>
                <span className="sm:hidden">{isScanningAll ? 'Quét...' : 'Quét'}</span>
              </button>
            </div>
          </header>
        </div>

        <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-8">
          {activeNav === 'overview' && (
            <OverviewSection
              price={price}
              priceLoading={priceLoading}
              priceError={priceError}
              priceTickDirection={priceTickDirection}
              effectiveP2pRate={effectiveP2pRate}
              customP2pRate={customP2pRate}
              onChangeCustomP2pRate={setCustomP2pRate}
              peryn={peryn}
              perynLoading={perynLoading}
              perynError={perynError}
              perynAddress={perynAddress}
              onChangePerynAddress={handleChangePerynAddress}
              onRefreshPeryn={() => void fetchPerynData(perynAddress, true)}
              onSyncPerynToCalculator={handleSyncPerynToCalculator}
              fp8={fp8}
              fp8Loading={fp8Loading}
              fp8Error={fp8Error}
              onRefreshFp8={() => void fetchFp8Forecast(peryn?.mainnetHeight ?? null, true)}
              github={github}
              githubLoading={githubLoading}
              news={news}
              newsLoading={newsLoading}
              newsError={newsError}
              briefing={briefing}
              briefingLoading={briefingLoading}
              briefingError={briefingError}
              triggeredAlerts={triggeredAlerts}
              scanLogs={scanLogs}
              onRefreshBriefing={() =>
                void fetchAgentBriefing(github, price, news, peryn, fp8, true)
              }
              rental={rental}
              rentalLoading={rentalLoading}
              rentalError={rentalError}
              rentalScenario={rentalScenario}
              onChangeRentalScenario={setRentalScenario}
              onRefreshRental={() => void fetchRentalData(true)}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'rental' && (
            <GpuRentalSection
              rental={rental}
              loading={rentalLoading}
              error={rentalError}
              peryn={peryn}
              price={price}
              effectiveP2pRate={effectiveP2pRate}
              scenario={rentalScenario}
              onChangeScenario={setRentalScenario}
              onRefresh={() => void fetchRentalData(true)}
            />
          )}

          <Suspense
            fallback={
              <div className="space-y-4">
                <div className="h-36 animate-pulse rounded-xl border border-[#1C2D45] bg-[#101C2E]" />
                <div className="h-56 animate-pulse rounded-xl border border-[#1C2D45] bg-[#101C2E]" />
              </div>
            }
          >
            {activeNav === 'roi' && (
              <RoiInvestmentSection
                price={price}
                effectiveP2pRate={effectiveP2pRate}
                peryn={peryn}
                config={roiPlannerConfig}
                onChangeConfig={setRoiPlannerConfig}
              />
            )}

            {activeNav === 'github' && (
              <GithubSection
                github={github}
                loading={githubLoading}
                error={githubError}
                trackedSlugs={trackedSlugs}
                onAddRepo={handleAddRepo}
                onRemoveRepo={handleRemoveRepo}
                onRefresh={() => void fetchGithubData(trackedSlugs, true)}
                fp8={fp8}
                fp8Loading={fp8Loading}
                fp8Error={fp8Error}
                onRefreshFp8={() => void fetchFp8Forecast(peryn?.mainnetHeight ?? null, true)}
              />
            )}

            {activeNav === 'news' && (
              <NewsSection
                news={news}
                loading={newsLoading}
                error={newsError}
                onRefresh={() => void fetchNewsData(true)}
              />
            )}

            {activeNav === 'agent' && (
              <AgentChatSection
                messages={chatMessages}
                sending={chatSending}
                streamingMessageId={streamingMessageId}
                contextReadySummary={`Đã nạp: Gate ${price?.priceUsd ? formatUsd(price.priceUsd, 4) : 'đang quét'} · P2P ${effectiveP2pRate.toLocaleString('vi-VN')} ₫/USDT · Peryn ${peryn ? `${peryn.estimatedDailyPrl.toFixed(2)} PRL/ngày` : 'đang quét'} · FP8 & ${github?.repos.length ?? 0} kho GitHub`}
                agentConfig={agentConfig}
                customApiKey={customGeminiKey}
                selectedModel={selectedGeminiModel}
                onChangeCustomApiKey={setCustomGeminiKey}
                onChangeSelectedModel={setSelectedGeminiModel}
                onSendMessage={(text) => void handleSendChat(text)}
                onRetryError={(errId) => void handleRetryChatError(errId)}
                onStopStreaming={handleStopChat}
                onClearChat={() => {
                  setChatMessages([]);
                  try {
                    window.localStorage.removeItem(STORAGE_CHAT_HISTORY_KEY);
                  } catch {
                    // Ignore
                  }
                }}
              />
            )}

            {activeNav === 'calculator' && (
              <CalculatorSection
                currentPriceUsd={price?.priceUsd ?? null}
                liveP2pRate={price?.p2p?.sellUsdtVnd ?? null}
                livePerynDailyPrl={peryn?.estimatedDailyPrl ?? null}
                livePerynFeePct={peryn?.feePct ?? null}
                rigConfig={rigConfig}
                onUpdateRigConfig={setRigConfig}
                alerts={alerts}
                triggeredAlertIds={triggeredAlertIds}
                onAddAlert={handleAddAlert}
                onToggleAlert={handleToggleAlert}
                onDeleteAlert={handleDeleteAlert}
              />
            )}
          </Suspense>
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}
