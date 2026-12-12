import type {
  AgentBriefing,
  DevSentiment,
  Fp8ForkForecast,
  GithubFeedResponse,
  GithubSentimentSummary,
  GpuRentalListing,
  GpuRentalMarketSnapshot,
  MacroTickerSnapshot,
  MiningProfitResult,
  MiningRigConfig,
  MiningVsRentalResult,
  NewsCategory,
  NewsSentiment,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  PriceAlertRule,
  RentalComparisonOption,
  RentalPlatformSummary,
  RoiPlannerConfig,
  SixMonthScenarioEntry,
  SixMonthSimRow,
  SixMonthSimSummary,
  XNewsFeedResponse,
  XNewsItem,
} from '../types/pearl';

export const CLORE_5070TI_MARKETPLACE_URL =
  'https://clore.ai/marketplace?gc=2-19&sk=price&sd=asc';
export const VAST_5070TI_MARKETPLACE_URL =
  'https://cloud.vast.ai/?gpu_option=rtx+5070+ti&gpuModelNames=rtx5070Ti&offerGpuNumIn=4';

export const PEARL_TRACKED_KEYWORDS = [
  '#pearl',
  '#prl',
  '#pearlcoin',
  '#fp8',
  'pearl',
] as const;

export const DEFAULT_PEARL_REPOS = [
  {
    slug: 'pearl-research-labs/pearl',
    label: 'Pearl Core Node & FP8',
    category: 'Core Node' as const,
  },
  {
    slug: 'pearl-research-labs/pips',
    label: 'Đề xuất giao thức (PIPs)',
    category: 'Core Node' as const,
  },
  {
    slug: 'pearl-research-labs/blockbook',
    label: 'Pearl Blockbook Explorer',
    category: 'Công cụ' as const,
  },
];

const GITHUB_SLUG_REGEX = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/;

/**
 * Validates and normalizes a GitHub repository slug ("owner/repo").
 * Rejects URLs, path traversal segments, and malformed inputs.
 */
export function validateGithubRepoSlug(raw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Vui lòng nhập tên repository theo định dạng owner/repo.' };
  }

  if (trimmed.includes('://') || trimmed.includes('..') || trimmed.includes(' ')) {
    return {
      valid: false,
      error: 'Định dạng không hợp lệ. Chỉ nhập owner/repo (ví dụ: nicett/pearltools).',
    };
  }

  if (!GITHUB_SLUG_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Repository chỉ được chứa chữ cái, số, dấu chấm, gạch ngang và đúng 1 dấu "/".',
    };
  }

  const [owner, repo] = trimmed.split('/');
  if (!owner || !repo || owner === '.' || repo === '.') {
    return { valid: false, error: 'Tên owner hoặc repo không hợp lệ.' };
  }

  return { valid: true, normalized: `${owner}/${repo}` };
}

/**
 * Ensures external links only use safe http/https protocols.
 */
export function sanitizeExternalUrl(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Calculates daily and monthly Pearl (PRL) mining revenue, electricity cost,
 * net profit, break-even price, and profit margin.
 */
export function calculateMiningProfitability(
  priceUsd: number,
  config: MiningRigConfig
): MiningProfitResult {
  const safePrice = Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : 0;
  const safeYield = Number.isFinite(config.dailyPrlYield) && config.dailyPrlYield > 0 ? config.dailyPrlYield : 0;
  const safeWatts = Number.isFinite(config.powerWatts) && config.powerWatts > 0 ? config.powerWatts : 0;
  const safeElecVnd =
    Number.isFinite(config.electricityCostVndPerKwh) && config.electricityCostVndPerKwh > 0
      ? config.electricityCostVndPerKwh
      : 0;
  const safeFee =
    Number.isFinite(config.poolFeePercent) && config.poolFeePercent >= 0 && config.poolFeePercent <= 100
      ? config.poolFeePercent
      : 0;
  const safeRate = Number.isFinite(config.usdToVnd) && config.usdToVnd > 0 ? config.usdToVnd : 25400;

  const netDailyPrl = safeYield * (1 - safeFee / 100);
  const dailyRevenueUsd = netDailyPrl * safePrice;
  const dailyRevenueVnd = dailyRevenueUsd * safeRate;

  const dailyPowerKwh = (safeWatts * 24) / 1000;
  const dailyPowerCostVnd = dailyPowerKwh * safeElecVnd;
  const dailyPowerCostUsd = dailyPowerCostVnd / safeRate;

  const dailyNetProfitUsd = dailyRevenueUsd - dailyPowerCostUsd;
  const dailyNetProfitVnd = dailyRevenueVnd - dailyPowerCostVnd;

  const monthlyNetProfitUsd = dailyNetProfitUsd * 30;
  const monthlyNetProfitVnd = dailyNetProfitVnd * 30;

  const breakEvenPriceUsd = netDailyPrl > 0 ? dailyPowerCostUsd / netDailyPrl : 0;
  const profitMarginPercent =
    dailyRevenueUsd > 0 ? (dailyNetProfitUsd / dailyRevenueUsd) * 100 : 0;

  return {
    netDailyPrl,
    dailyRevenueUsd,
    dailyRevenueVnd,
    dailyPowerKwh,
    dailyPowerCostVnd,
    dailyPowerCostUsd,
    dailyNetProfitUsd,
    dailyNetProfitVnd,
    monthlyNetProfitUsd,
    monthlyNetProfitVnd,
    breakEvenPriceUsd,
    profitMarginPercent,
  };
}

/**
 * Evaluates active price alerts against the current PRL price in USD.
 */
export function evaluatePriceAlerts(
  currentPriceUsd: number | null,
  alerts: PriceAlertRule[]
): PriceAlertRule[] {
  if (currentPriceUsd === null || !Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) {
    return [];
  }
  return alerts.filter((rule) => {
    if (!rule.enabled || !Number.isFinite(rule.targetUsd) || rule.targetUsd <= 0) {
      return false;
    }
    return rule.direction === 'above'
      ? currentPriceUsd >= rule.targetUsd
      : currentPriceUsd <= rule.targetUsd;
  });
}

/**
 * Filters X/Twitter news items by category, sentiment, and free-text query.
 */
export function filterNewsItems(
  items: XNewsItem[],
  category: NewsCategory | 'Tất cả',
  sentiment: NewsSentiment | 'Tất cả',
  searchQuery: string
): XNewsItem[] {
  const q = searchQuery.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'Tất cả' && item.category !== category) return false;
    if (sentiment !== 'Tất cả' && item.sentiment !== sentiment) return false;
    if (!q) return true;
    const haystack = `${item.headline} ${item.summary} ${item.authorOrHandle} ${item.sourceTitle}`.toLowerCase();
    return haystack.includes(q);
  });
}

/**
 * Formats an ISO timestamp into a concise Vietnamese relative time string.
 */
export function formatRelativeTimeVi(isoDate: string, nowMs: number = Date.now()): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return 'Không rõ thời gian';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} ngày trước`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths} tháng trước`;
}

export function formatUsd(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Math.round(value))} ₫`;
}

export interface RawRssItem {
  title: string;
  link: string;
  pubDate: string;
  source: string;
  isFromX: boolean;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure parser for Google News RSS XML items without external XML dependencies.
 */
export function parseGoogleNewsRss(xml: string, defaultIsX = false): RawRssItem[] {
  if (!xml || typeof xml !== 'string') return [];
  const items: RawRssItem[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);

  for (const match of itemMatches) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const rawTitle = decodeXmlEntities(titleMatch?.[1] || '');
    const link = sanitizeExternalUrl(decodeXmlEntities(linkMatch?.[1] || ''));
    const pubDate = decodeXmlEntities(dateMatch?.[1] || '');
    const source = decodeXmlEntities(sourceMatch?.[1] || (defaultIsX ? 'X' : 'Tin tức'));

    if (!rawTitle || !link) continue;

    // Strip trailing " - Source Name" suffix from Google News titles
    const cleanedTitle = rawTitle.replace(/\s+-\s+(X|Twitter|[^-]{2,40})$/, '').trim() || rawTitle;
    const isFromX =
      defaultIsX || source.toLowerCase() === 'x' || rawTitle.endsWith(' - X');

    items.push({
      title: cleanedTitle,
      link,
      pubDate,
      source: isFromX ? 'X (@prlnet / Cộng đồng)' : source,
      isFromX,
    });
  }

  return items;
}

/**
 * Converts raw Gemini/upstream API error messages into concise Vietnamese text.
 */
export function formatApiErrorVi(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return fallback;

  // Prevent double-formatting an error already translated to Vietnamese by the backend
  const trimmedRaw = raw.trim();
  if (
    trimmedRaw.startsWith('Khóa GEMINI_API_KEY') ||
    trimmedRaw.startsWith('Khóa Gemini API') ||
    trimmedRaw.startsWith('AI Agent tạm') ||
    trimmedRaw.startsWith('Máy chủ AI Gemini') ||
    trimmedRaw.startsWith('Máy chủ hiện ở khu vực') ||
    trimmedRaw.startsWith('Model Gemini đang chọn') ||
    trimmedRaw.startsWith('Chưa có GEMINI_API_KEY')
  ) {
    return trimmedRaw;
  }

  // Unwrap structured JSON errors (single object, array, or prefixed text + JSON) from @google/genai
  let extractedMessage = trimmedRaw;
  let extractedStatus = '';
  let extractedCode = '';
  const firstBrace = trimmedRaw.indexOf('{');
  const lastBrace = trimmedRaw.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace && trimmedRaw.includes('"error"')) {
    const jsonSlice = trimmedRaw.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(jsonSlice) as {
        error?: { message?: unknown; status?: unknown; code?: unknown };
      };
      if (parsed?.error) {
        if (typeof parsed.error.message === 'string' && parsed.error.message.trim()) {
          extractedMessage = parsed.error.message.replace(/\s+/g, ' ').trim();
        }
        if (typeof parsed.error.status === 'string') {
          extractedStatus = parsed.error.status;
        }
        if (typeof parsed.error.code === 'number' || typeof parsed.error.code === 'string') {
          extractedCode = String(parsed.error.code);
        }
      }
    } catch {
      const msgMatch = jsonSlice.match(/"message"\s*:\s*"([^"]{3,300})"/);
      if (msgMatch) {
        extractedMessage = msgMatch[1].replace(/\\n/g, ' ').trim();
      }
      const statusMatch = jsonSlice.match(/"status"\s*:\s*"([A-Z_]+)"/);
      if (statusMatch) extractedStatus = statusMatch[1];
      const codeMatch = jsonSlice.match(/"code"\s*:\s*(\d{3})/);
      if (codeMatch) extractedCode = codeMatch[1];
    }
  }

  const combined = `${extractedCode} ${extractedStatus} ${extractedMessage} ${trimmedRaw}`;
  const upper = combined.toUpperCase();

  if (upper.includes('API_KEY_INVALID') || upper.includes('API KEY NOT VALID') || upper.includes('INVALID API KEY')) {
    return 'Khóa GEMINI_API_KEY chưa hợp lệ. Hãy kiểm tra lại mã AIza... hoặc AQ.... (không dấu ngoặc kép/khoảng trắng) trong "Cài đặt AI", .env.local hoặc Render Environment.';
  }
  if (upper.includes('LOCATION IS NOT SUPPORTED') || upper.includes('USER LOCATION')) {
    return `Máy chủ hiện ở khu vực chưa được Gemini API hỗ trợ (${extractedMessage.slice(0, 140)}).`;
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('"CODE":429') || upper.includes(' 429 ') || extractedCode === '429' || upper.includes('QUOTA')) {
    return 'AI Agent tạm chạm giới hạn lượt gọi API (429/Quota). Vui lòng đợi 1 phút, chuyển sang model nhẹ hơn (Gemini 2.5 Flash-Lite) hoặc kiểm tra hạn mức tại aistudio.google.com.';
  }
  if (upper.includes('PERMISSION_DENIED') || upper.includes('403') || extractedCode === '403') {
    const detail = extractedMessage.startsWith('{') ? '' : ` (${extractedMessage.slice(0, 160)})`;
    return `Khóa Gemini API bị từ chối quyền truy cập (403). Hãy kiểm tra lại quyền API key hoặc đổi Model trong "Cài đặt AI".${detail}`;
  }
  if (upper.includes('UNAVAILABLE') || upper.includes('OVERLOADED') || upper.includes('"CODE":503') || extractedCode === '503') {
    return 'Máy chủ AI Gemini đang quá tải tạm thời (503). Vui lòng thử gửi lại sau vài giây hoặc đổi sang model khác trong "Cài đặt AI".';
  }
  if (upper.includes('NOT_FOUND') || extractedCode === '404') {
    return `Model Gemini đang chọn không khả dụng cho khóa API này (404). Hãy mở "Cài đặt AI" → bấm "Kiểm tra khóa & tải Model" để chọn model được hỗ trợ.`;
  }
  if (
    upper.includes('EXPECTED PATTERN') ||
    upper.includes('UNEXPECTED TOKEN') ||
    upper.includes('FAILED TO FETCH') ||
    upper.includes('LOAD FAILED')
  ) {
    return fallback;
  }
  if (extractedMessage.trim().startsWith('{') && extractedMessage.includes('"error"')) {
    return fallback;
  }
  return extractedMessage.slice(0, 240);
}

export const DEFAULT_PERYN_ADDRESS =
  'prl1p6r8fgak8mget7w55yd2tx3vxhqe8365phc04vw4qudmn3ttk59jqx93kaa';

const PEARL_ADDRESS_REGEX = /^prl1[a-z0-9]{20,90}$/;

/**
 * Accepts either a raw Pearl bech32 address ("prl1...") or a full Peryn dashboard URL
 * ("https://app.peryn.ai/address/prl1...") and returns a strictly validated address.
 */
export function validatePearlAddress(raw: string): {
  valid: boolean;
  address?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Vui lòng nhập địa chỉ ví Pearl (prl1...) hoặc link Peryn.' };
  }

  let candidate = trimmed;
  if (trimmed.includes('peryn.ai/address/')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname !== 'app.peryn.ai' && parsed.hostname !== 'peryn.ai') {
        return { valid: false, error: 'Chỉ hỗ trợ liên kết từ app.peryn.ai hoặc địa chỉ prl1...' };
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      candidate = segments[segments.length - 1] || '';
    } catch {
      return { valid: false, error: 'Đường dẫn Peryn không hợp lệ.' };
    }
  }

  const normalized = candidate.toLowerCase();
  if (!PEARL_ADDRESS_REGEX.test(normalized)) {
    return {
      valid: false,
      error: 'Địa chỉ Pearl không hợp lệ (cần bắt đầu bằng prl1 và chỉ gồm chữ thường/số).',
    };
  }

  return { valid: true, address: normalized };
}

/**
 * Converts Peryn grain integer strings (1 PRL = 1e8 grains) to PRL floating number.
 */
export function grainsToPrl(grains: string | number | null | undefined): number {
  if (grains === null || grains === undefined) return 0;
  const num = typeof grains === 'number' ? grains : Number(String(grains).trim());
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num / 1e8;
}

/**
 * Estimates daily PRL output from 24h hashrate vs live network hashrate.
 */
export function estimatePerynDailyPrl(
  minerHashrateHs: number,
  networkHashrateHs: number | null,
  feePct: number,
  blockRewardPrl = 2131.36,
  blockTimeSec = 181
): number {
  if (
    !Number.isFinite(minerHashrateHs) ||
    minerHashrateHs <= 0 ||
    !networkHashrateHs ||
    !Number.isFinite(networkHashrateHs) ||
    networkHashrateHs <= 0
  ) {
    return 0;
  }
  const blocksPerDay = 86400 / blockTimeSec;
  const share = minerHashrateHs / networkHashrateHs;
  const feeMultiplier = Math.max(0, 1 - (Number.isFinite(feePct) ? feePct : 2) / 100);
  return share * blocksPerDay * blockRewardPrl * feeMultiplier;
}

export interface GithubAtomEntry {
  id: string;
  title: string;
  updated: string;
  url: string;
  author: string;
  contentText: string;
}

function stripHtmlTags(html: string): string {
  return decodeXmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|h1|h2|h3|div)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Pure parser for GitHub public Atom feeds (commits.atom / releases.atom).
 * Enables zero-rate-limit reading of Pearl developer commits and full release notes.
 */
export function parseGithubAtomFeed(xml: string): GithubAtomEntry[] {
  if (!xml || typeof xml !== 'string') return [];
  const entries: GithubAtomEntry[] = [];
  const matches = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi);

  for (const match of matches) {
    const block = match[1];
    const id = decodeXmlEntities((block.match(/<id>([\s\S]*?)<\/id>/i) || [])[1] || '');
    const title = decodeXmlEntities((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const updated = decodeXmlEntities((block.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1] || '');
    const linkMatch = block.match(/<link[^>]*href="([^"]+)"/i);
    const url = sanitizeExternalUrl(decodeXmlEntities(linkMatch?.[1] || ''));
    const author = decodeXmlEntities(
      (block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i) || [])[1] ||
        'pearl-research-labs'
    );
    const contentRaw = (block.match(/<content[^>]*>([\s\S]*?)<\/content>/i) || [])[1] || '';
    const contentText = stripHtmlTags(decodeXmlEntities(contentRaw));

    if (!title) continue;
    entries.push({
      id,
      title,
      updated,
      url,
      author,
      contentText,
    });
  }

  return entries;
}

/**
 * Computes the median of valid positive numeric rates (protects against single spoofed P2P ads).
 */
export function computeMedianRate(rates: number[], minValid = 20000, maxValid = 35000): number | null {
  const valid = rates
    .filter((n) => Number.isFinite(n) && n >= minValid && n <= maxValid)
    .sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return Math.round(valid[mid]);
  return Math.round((valid[mid - 1] + valid[mid]) / 2);
}

/**
 * Converts a PRL amount to VND using live Gate PEARL_USDT price and P2P USDT/VND rate.
 */
export function convertPrlToVndViaP2p(
  prlAmount: number,
  prlUsdtPrice: number | null | undefined,
  usdtVndRate: number | null | undefined
): number | null {
  if (
    !Number.isFinite(prlAmount) ||
    prlAmount < 0 ||
    !prlUsdtPrice ||
    !Number.isFinite(prlUsdtPrice) ||
    prlUsdtPrice <= 0 ||
    !usdtVndRate ||
    !Number.isFinite(usdtVndRate) ||
    usdtVndRate <= 0
  ) {
    return null;
  }
  return Math.round(prlAmount * prlUsdtPrice * usdtVndRate);
}

/**
 * Parses Gate.io v4 spot candlestick rows:
 * [timestampSec, quoteVolume, close, high, low, open, baseVolume, isClosed]
 */
export function parseGateCandlesticks(
  rows: unknown,
  maxPoints = 28
): Array<{ time: string; priceUsd: number; isLiveTick?: boolean }> {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const parsed: Array<{ tsMs: number; close: number }> = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const tsSec = Number(row[0]);
    const close = Number(row[2]);
    if (Number.isFinite(tsSec) && tsSec > 0 && Number.isFinite(close) && close > 0) {
      parsed.push({ tsMs: tsSec * 1000, close });
    }
  }

  if (parsed.length === 0) return [];
  parsed.sort((a, b) => a.tsMs - b.tsMs);

  const step = Math.max(1, Math.floor(parsed.length / maxPoints));
  const points: Array<{ time: string; priceUsd: number; isLiveTick?: boolean }> = [];
  const formatTime = (ms: number) =>
    new Date(ms).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

  for (let i = 0; i < parsed.length; i += step) {
    points.push({
      time: formatTime(parsed[i].tsMs),
      priceUsd: Number(parsed[i].close.toFixed(4)),
      isLiveTick: false,
    });
  }

  const last = parsed[parsed.length - 1];
  const lastLabel = formatTime(last.tsMs);
  const lastPoint = {
    time: lastLabel,
    priceUsd: Number(last.close.toFixed(4)),
    isLiveTick: true,
  };
  if (points.length === 0 || points[points.length - 1].time !== lastLabel) {
    points.push(lastPoint);
  } else {
    points[points.length - 1] = lastPoint;
  }

  return points.slice(-(maxPoints + 2));
}

/**
 * Classifies a Pearl team GitHub release or commit into Vietnamese sentiment:
 * Tích cực (optimizations/features/security hardening), Tiêu cực (blockers/bugs/not scheduled/regressions), or Trung lập (maintenance/docs/deps).
 */
export function classifyGithubUpdateSentiment(text: string): DevSentiment {
  const raw = text || '';
  const headline = (raw.split('\n')[0] || raw).toLowerCase();
  const lower = raw.toLowerCase();

  // Check severe negative/regression signals on headline or body
  if (
    headline.includes('revert') ||
    headline.includes('rollback') ||
    headline.includes('regression') ||
    headline.includes('broken') ||
    headline.includes('crash') ||
    headline.includes('panic') ||
    headline.includes('vulnerability') ||
    headline.includes('exploit') ||
    headline.includes('hotfix') ||
    headline.includes('delay') ||
    headline.includes('postpone') ||
    headline.includes('reschedule') ||
    /\bfix(\(|:|\s)/.test(headline)
  ) {
    return 'Tiêu cực';
  }

  // Positive signals (performance gains, FP8 features, Stratum, security hardening, milestone releases)
  if (
    /\bperf(\(|:|\s)/.test(headline) ||
    /\bfeat(\(|:|\s)/.test(headline) ||
    headline.includes('release v') ||
    headline.includes('fp8') ||
    headline.includes('hardfork') ||
    headline.includes('stratum') ||
    headline.includes('harden') ||
    headline.includes('security:') ||
    headline.includes('improve') ||
    headline.includes('faster') ||
    headline.includes('speed') ||
    headline.includes('optimiz')
  ) {
    return 'Tích cực';
  }

  // Fallback body check for explicit bug/crash fixes when headline is generic
  if (
    lower.includes('vulnerability') ||
    lower.includes('regression') ||
    lower.includes('hotfix') ||
    /\bfix(\(|:|\s)/.test(lower)
  ) {
    return 'Tiêu cực';
  }

  return 'Trung lập';
}

/**
 * Maps a Pearl GitHub update to relevant tracked keywords (#pearl, #prl, #pearlcoin, #fp8, pearl).
 */
export function extractMatchedPearlKeywords(text: string, repoSlug = ''): string[] {
  const combined = `${repoSlug} ${text}`.toLowerCase();
  const matched: string[] = [];

  if (
    combined.includes('fp8') ||
    combined.includes('v4') ||
    combined.includes('certificate version 4') ||
    combined.includes('plonky2') ||
    combined.includes('prover') ||
    combined.includes('verifier') ||
    combined.includes('zkpow')
  ) {
    matched.push('#fp8');
  }

  if (
    combined.includes('prl') ||
    combined.includes('mainnet') ||
    combined.includes('testnet') ||
    combined.includes('consensus') ||
    combined.includes('stratum') ||
    combined.includes('p2p') ||
    combined.includes('pip') ||
    combined.includes('hardfork')
  ) {
    matched.push('#prl');
  }

  if (
    combined.includes('pearlcoin') ||
    combined.includes('blockbook') ||
    combined.includes('txscript') ||
    combined.includes('chain') ||
    combined.includes('miner') ||
    combined.includes('reward') ||
    combined.includes('block')
  ) {
    matched.push('#pearlcoin');
  }

  if (combined.includes('pearl')) {
    matched.push('#pearl');
    matched.push('pearl');
  }

  return Array.from(new Set(matched));
}

/**
 * Aggregates Tích cực / Trung lập / Tiêu cực counts across Pearl team GitHub releases and commits.
 */
export function summarizeGithubSentiments(
  sentiments: DevSentiment[]
): GithubSentimentSummary {
  let positive = 0;
  let neutral = 0;
  let negative = 0;

  for (const s of sentiments) {
    if (s === 'Tích cực') positive += 1;
    else if (s === 'Tiêu cực') negative += 1;
    else neutral += 1;
  }

  const total = positive + neutral + negative;
  let dominant: DevSentiment = 'Trung lập';
  if (positive >= neutral && positive >= negative && positive > 0) {
    dominant = 'Tích cực';
  } else if (negative > positive && negative >= neutral) {
    dominant = 'Tiêu cực';
  }

  let summaryVi = 'Chưa có đủ cập nhật GitHub từ đội ngũ Pearl để tổng hợp sắc thái.';
  if (total > 0) {
    const posPct = Math.round((positive / total) * 100);
    const negPct = Math.round((negative / total) * 100);
    if (dominant === 'Tích cực') {
      summaryVi = `Nhịp phát triển từ team Pearl đang nghiêng về Tích cực (${posPct}% tính năng mới, tối ưu FP8/Plonky2 & bảo mật); ghi nhận ${negative} mục Tiêu cực/cần lưu ý (sửa lỗi hoặc mốc chưa ấn định Mainnet) và ${neutral} mục Trung lập.`;
    } else if (dominant === 'Tiêu cực') {
      summaryVi = `Các cập nhật gần đây có tỷ trọng Tiêu cực/sửa lỗi cao (${negPct}%), thợ đào cần theo dõi sát ghi chú phát hành trước khi nâng cấp node hoặc đổi cấu hình.`;
    } else {
      summaryVi = `Các cập nhật gần đây chủ yếu ở mức Trung lập (${neutral}/${total} mục bảo trì, tài liệu, nâng cấp thư viện), xen kẽ ${positive} cập nhật Tích cực và ${negative} mục sửa lỗi/cần chú ý.`;
    }
  }

  return {
    positive,
    neutral,
    negative,
    total,
    dominant,
    summaryVi,
    activeKeywords: [...PEARL_TRACKED_KEYWORDS],
  };
}

function computeMedianNumber(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return (valid[mid - 1] + valid[mid]) / 2;
}

function computeAverageNumber(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) return null;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

function parseGpuCountPrefix(gpuLabel: string): number {
  const match = gpuLabel.match(/^(\d+)\s*x\b/i);
  if (!match) return 1;
  const count = Number(match[1]);
  return Number.isFinite(count) && count > 0 ? count : 1;
}

/**
 * Parses raw Clore.ai `/v1/marketplace` servers array for RTX 5070 Ti rigs
 * matching the target GPU count (default: 4x RTX 5070 Ti).
 * Clore marketplace USD prices are expressed in USD per 24h (day) for the entire server.
 */
export function parseCloreMarketplace5070Ti(
  serversInput: unknown,
  targetGpuCount = 4
): RentalPlatformSummary {
  const servers = Array.isArray(serversInput) ? serversInput : [];
  const all5070Ti: Array<Record<string, unknown>> = [];
  const matchingListings: GpuRentalListing[] = [];

  for (const raw of servers) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const specs = (item.specs && typeof item.specs === 'object'
      ? item.specs
      : {}) as Record<string, unknown>;
    const gpuLabel = String(specs.gpu || '').trim();
    if (!gpuLabel.toLowerCase().includes('5070 ti')) continue;

    all5070Ti.push(item);
    const gpuCount = parseGpuCountPrefix(gpuLabel);
    if (gpuCount !== targetGpuCount) continue;

    const price = (item.price && typeof item.price === 'object'
      ? item.price
      : {}) as Record<string, unknown>;
    const usdObj = (price.usd && typeof price.usd === 'object'
      ? price.usd
      : {}) as Record<string, unknown>;
    const origObj = (price.original_usd && typeof price.original_usd === 'object'
      ? price.original_usd
      : {}) as Record<string, unknown>;
    const btcOrig = (origObj.bitcoin && typeof origObj.bitcoin === 'object'
      ? origObj.bitcoin
      : {}) as Record<string, unknown>;
    const cloreOrig = (origObj['CLORE-Blockchain'] && typeof origObj['CLORE-Blockchain'] === 'object'
      ? origObj['CLORE-Blockchain']
      : {}) as Record<string, unknown>;

    const candidateDaily = [
      Number(usdObj.on_demand_usd),
      Number(usdObj.on_demand_clore),
      Number(usdObj.on_demand_btc),
      Number(btcOrig.on_demand),
      Number(cloreOrig.on_demand),
    ].find((n) => Number.isFinite(n) && n > 0);

    if (!candidateDaily) continue;

    const spotCandidate = [
      Number(usdObj.spot),
      Number(cloreOrig.spot),
      Number(btcOrig.spot),
    ].find((n) => Number.isFinite(n) && n > 0);

    const netObj = (specs.net && typeof specs.net === 'object'
      ? specs.net
      : {}) as Record<string, unknown>;
    const country = String(netObj.cc || 'N/A').slice(0, 8);
    const ramGb = Number(specs.ram);
    const pcieWidth = Number(specs.pcie_width);
    const cpuShort = String(specs.cpu || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28);
    const reliabilityRaw = Number(item.reliability);
    const reliabilityPercent =
      Number.isFinite(reliabilityRaw) && reliabilityRaw >= 0
        ? Math.min(100, Math.round(reliabilityRaw * 1000) / 10)
        : null;

    const specParts: string[] = [];
    if (Number.isFinite(ramGb) && ramGb > 0) specParts.push(`${Math.round(ramGb)}GB RAM`);
    if (Number.isFinite(pcieWidth) && pcieWidth > 0) specParts.push(`PCIe x${pcieWidth}`);
    if (cpuShort && cpuShort.toLowerCase() !== 'unknown cpu') specParts.push(cpuShort);

    matchingListings.push({
      id: `clore-${String(item.id ?? matchingListings.length)}`,
      platform: 'clore',
      gpuLabel,
      gpuCount,
      dailyUsdGross: Number(candidateDaily.toFixed(2)),
      hourlyUsdGross: Number((candidateDaily / 24).toFixed(4)),
      spotDailyUsd: spotCandidate ? Number(spotCandidate.toFixed(2)) : null,
      rented: Boolean(item.rented),
      verified: Boolean(reliabilityPercent !== null && reliabilityPercent >= 80),
      reliabilityPercent,
      location: country,
      specsSummary: specParts.join(' · ') || 'Cấu hình tiêu chuẩn',
    });
  }

  matchingListings.sort((a, b) => a.dailyUsdGross - b.dailyUsdGross);

  const rentedMatching = matchingListings.filter((l) => l.rented).length;
  const availableMatching = matchingListings.length - rentedMatching;
  const all5070TiRented = all5070Ti.filter((s) => Boolean(s.rented)).length;
  const dailyPrices = matchingListings.map((l) => l.dailyUsdGross);

  const floorDailyUsd = dailyPrices.length > 0 ? dailyPrices[0] : null;
  const medianDailyUsd = computeMedianNumber(dailyPrices);
  const avgDailyUsd = computeAverageNumber(dailyPrices);

  return {
    platform: 'clore',
    name: 'Clore.ai',
    marketplaceUrl: CLORE_5070TI_MARKETPLACE_URL,
    defaultHostFeePercent: 10,
    totalMatchingRigs: matchingListings.length,
    rentedMatchingRigs: rentedMatching,
    availableMatchingRigs: availableMatching,
    matchingOccupancyPercent:
      matchingListings.length > 0
        ? Math.round((rentedMatching / matchingListings.length) * 1000) / 10
        : null,
    all5070TiTotalRigs: all5070Ti.length,
    all5070TiRentedRigs: all5070TiRented,
    all5070TiOccupancyPercent:
      all5070Ti.length > 0
        ? Math.round((all5070TiRented / all5070Ti.length) * 1000) / 10
        : null,
    floorDailyUsd: floorDailyUsd !== null ? Number(floorDailyUsd.toFixed(2)) : null,
    medianDailyUsd: medianDailyUsd !== null ? Number(medianDailyUsd.toFixed(2)) : null,
    avgDailyUsd: avgDailyUsd !== null ? Number(avgDailyUsd.toFixed(2)) : null,
    floorHourlyUsd: floorDailyUsd !== null ? Number((floorDailyUsd / 24).toFixed(4)) : null,
    medianHourlyUsd: medianDailyUsd !== null ? Number((medianDailyUsd / 24).toFixed(4)) : null,
    listings: matchingListings.slice(0, 12),
    status: 'live',
  };
}

/**
 * Parses Vast.ai `/api/v0/bundles/` offers array for RTX 5070 Ti rigs.
 * Vast `dph_base` is USD per hour for the entire multi-GPU instance.
 */
export function parseVastBundles5070Ti(
  offersInput: unknown,
  targetGpuCount = 4
): RentalPlatformSummary {
  const offers = Array.isArray(offersInput) ? offersInput : [];
  const matchingListings: GpuRentalListing[] = [];

  for (const raw of offers) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const gpuName = String(item.gpu_name || '').trim();
    const numGpus = Number(item.num_gpus);
    if (!gpuName.toLowerCase().includes('5070') || numGpus !== targetGpuCount) continue;

    const dphBase = Number(item.dph_base ?? item.dph_total);
    if (!Number.isFinite(dphBase) || dphBase <= 0) continue;

    const minBid = Number(item.min_bid);
    const reliabilityRaw = Number(item.reliability2 ?? item.reliability);
    const reliabilityPercent =
      Number.isFinite(reliabilityRaw) && reliabilityRaw >= 0
        ? Math.min(100, Math.round(reliabilityRaw * 1000) / 10)
        : null;

    const inetDown = Number(item.inet_down);
    const inetUp = Number(item.inet_up);
    const ramMb = Number(item.cpu_ram);
    const specParts: string[] = [];
    if (Number.isFinite(ramMb) && ramMb > 0) specParts.push(`${Math.round(ramMb / 1024)}GB RAM`);
    if (Number.isFinite(inetDown) && inetDown > 0) {
      specParts.push(
        `${Math.round(inetDown)}/${Number.isFinite(inetUp) ? Math.round(inetUp) : 0} Mbps`
      );
    }

    const dailyUsdGross = Number((dphBase * 24).toFixed(2));
    matchingListings.push({
      id: `vast-${String(item.id ?? matchingListings.length)}`,
      platform: 'vast',
      gpuLabel: `${numGpus}x ${gpuName}`,
      gpuCount: numGpus,
      dailyUsdGross,
      hourlyUsdGross: Number(dphBase.toFixed(4)),
      spotDailyUsd:
        Number.isFinite(minBid) && minBid > 0 ? Number((minBid * 24).toFixed(2)) : null,
      rented: Boolean(item.rented),
      verified: String(item.verification || '').toLowerCase() === 'verified' || Boolean(item.verified),
      reliabilityPercent,
      location: String(item.geolocation || 'N/A').slice(0, 28),
      specsSummary: specParts.join(' · ') || 'Cấu hình tiêu chuẩn',
    });
  }

  matchingListings.sort((a, b) => a.dailyUsdGross - b.dailyUsdGross);

  const rentedMatching = matchingListings.filter((l) => l.rented).length;
  const availableMatching = matchingListings.length - rentedMatching;
  const dailyPrices = matchingListings.map((l) => l.dailyUsdGross);
  const floorDailyUsd = dailyPrices.length > 0 ? dailyPrices[0] : null;
  const medianDailyUsd = computeMedianNumber(dailyPrices);
  const avgDailyUsd = computeAverageNumber(dailyPrices);

  return {
    platform: 'vast',
    name: 'Vast.ai',
    marketplaceUrl: VAST_5070TI_MARKETPLACE_URL,
    defaultHostFeePercent: 25,
    totalMatchingRigs: matchingListings.length,
    rentedMatchingRigs: rentedMatching,
    availableMatchingRigs: availableMatching,
    matchingOccupancyPercent: null,
    all5070TiTotalRigs: null,
    all5070TiRentedRigs: null,
    all5070TiOccupancyPercent: null,
    floorDailyUsd: floorDailyUsd !== null ? Number(floorDailyUsd.toFixed(2)) : null,
    medianDailyUsd: medianDailyUsd !== null ? Number(medianDailyUsd.toFixed(2)) : null,
    avgDailyUsd: avgDailyUsd !== null ? Number(avgDailyUsd.toFixed(2)) : null,
    floorHourlyUsd: floorDailyUsd !== null ? Number((floorDailyUsd / 24).toFixed(4)) : null,
    medianHourlyUsd: medianDailyUsd !== null ? Number((medianDailyUsd / 24).toFixed(4)) : null,
    listings: matchingListings.slice(0, 12),
    status: 'live',
  };
}

export interface CompareMiningVsRentalInput {
  pearlDailyGrossUsd: number;
  cloreDailyGrossUsd: number | null;
  vastDailyGrossUsd: number | null;
  usdToVnd: number;
  electricityCostVndPerKwh: number;
  miningPowerWatts: number;
  rentalPowerWatts: number;
  cloreHostFeePercent: number;
  vastHostFeePercent: number;
  cloreUtilizationPercent: number;
  vastUtilizationPercent: number;
}

/**
 * Compares net daily & monthly profit (USD and VND) of mining Pearl vs renting out
 * a 4x RTX 5070 Ti rig on Clore.ai or Vast.ai after host fees, utilization, and power.
 */
export function compareMiningVsAiRental(
  input: CompareMiningVsRentalInput
): MiningVsRentalResult {
  const rate = Math.max(1000, input.usdToVnd || 26460);
  const elecVnd = Math.max(0, input.electricityCostVndPerKwh || 0);
  const miningWatts = Math.max(0, input.miningPowerWatts || 0);
  const rentalWatts = Math.max(0, input.rentalPowerWatts || 0);

  const miningPowerVnd = (miningWatts / 1000) * 24 * elecVnd;
  const miningPowerUsd = miningPowerVnd / rate;
  const pearlGrossUsd = Math.max(0, input.pearlDailyGrossUsd || 0);
  const pearlNetUsd = pearlGrossUsd - miningPowerUsd;
  const pearlNetVnd = Math.round(pearlNetUsd * rate);

  const buildRentalOption = (
    id: 'clore' | 'vast',
    label: string,
    grossDailyUsd: number | null,
    feePct: number,
    utilPct: number
  ): RentalComparisonOption => {
    const safeFee = Math.min(60, Math.max(0, feePct));
    const safeUtil = Math.min(100, Math.max(0, utilPct));
    const available = grossDailyUsd !== null && Number.isFinite(grossDailyUsd) && grossDailyUsd > 0;
    const gross = available ? grossDailyUsd : 0;

    // Idle rig consumes ~22% of full-load rental watts when waiting for a renter
    const effectiveWatts = rentalWatts * (safeUtil / 100) + rentalWatts * 0.22 * (1 - safeUtil / 100);
    const powerVnd = (effectiveWatts / 1000) * 24 * elecVnd;
    const powerUsd = powerVnd / rate;

    const hostTakeHomeUsd = gross * (1 - safeFee / 100) * (safeUtil / 100);
    const netUsd = available ? hostTakeHomeUsd - powerUsd : -powerUsd;
    const netVnd = Math.round(netUsd * rate);

    return {
      id,
      label,
      grossDailyUsd: Number(gross.toFixed(2)),
      platformFeePercent: safeFee,
      utilizationPercent: safeUtil,
      powerWatts: Math.round(effectiveWatts),
      dailyPowerCostVnd: Math.round(powerVnd),
      dailyPowerCostUsd: Number(powerUsd.toFixed(2)),
      netDailyUsd: Number(netUsd.toFixed(2)),
      netDailyVnd: netVnd,
      netMonthlyVnd: Math.round(netVnd * 30),
      available,
      noteVi: available
        ? `Phí sàn ${safeFee}% · Tỷ lệ kín khách ${safeUtil}%`
        : 'Chưa có dữ liệu giá trực tiếp',
    };
  };

  const pearl: RentalComparisonOption = {
    id: 'pearl',
    label: 'Đào Pearl (Peryn)',
    grossDailyUsd: Number(pearlGrossUsd.toFixed(2)),
    platformFeePercent: 0,
    utilizationPercent: 100,
    powerWatts: Math.round(miningWatts),
    dailyPowerCostVnd: Math.round(miningPowerVnd),
    dailyPowerCostUsd: Number(miningPowerUsd.toFixed(2)),
    netDailyUsd: Number(pearlNetUsd.toFixed(2)),
    netDailyVnd: pearlNetVnd,
    netMonthlyVnd: Math.round(pearlNetVnd * 30),
    available: pearlGrossUsd > 0,
    noteVi: 'Chạy 24/24 ổn định, không lo trống khách thuê',
  };

  const clore = buildRentalOption(
    'clore',
    'Cho thuê Clore.ai (4x 5070 Ti)',
    input.cloreDailyGrossUsd,
    input.cloreHostFeePercent,
    input.cloreUtilizationPercent
  );

  const vast = buildRentalOption(
    'vast',
    'Cho thuê Vast.ai (4x 5070 Ti)',
    input.vastDailyGrossUsd,
    input.vastHostFeePercent,
    input.vastUtilizationPercent
  );

  const ranked = [pearl, clore, vast]
    .filter((o) => o.available)
    .sort((a, b) => b.netDailyVnd - a.netDailyVnd);

  const best = ranked[0] || pearl;
  const second = ranked[1] || best;
  const leadOverSecondVndPerDay = Math.max(0, best.netDailyVnd - second.netDailyVnd);

  let verdictHeadlineVi = '';
  let verdictDetailVi = '';

  if (best.id === 'pearl') {
    verdictHeadlineVi = `Đào Pearl đang lãi hơn ${formatVnd(leadOverSecondVndPerDay)}/ngày`;
    verdictDetailVi = `Với mức lấp đầy giả định (Clore ${clore.utilizationPercent}%, Vast ${vast.utilizationPercent}%) và phí sàn (Clore ${clore.platformFeePercent}%, Vast ${vast.platformFeePercent}%), giữ dàn 4x RTX 5070 Ti đào Pearl trên Peryn cho dòng tiền đều hơn và tránh rủi ro máy nhàn rỗi.`;
  } else if (best.id === 'vast') {
    verdictHeadlineVi = `Cho thuê trên Vast.ai đang cao hơn ${formatVnd(leadOverSecondVndPerDay)}/ngày`;
    verdictDetailVi = `Giá sàn 4x RTX 5070 Ti trên Vast.ai sau trừ phí 25% và điện vẫn nhỉnh hơn đào Pearl nếu bạn giữ tỷ lệ kín khách đạt ${vast.utilizationPercent}%. Bạn có thể cấu hình tự động đào Pearl làm tác vụ nền (default job) khi máy trống khách.`;
  } else {
    verdictHeadlineVi = `Cho thuê trên Clore.ai đang cao hơn ${formatVnd(leadOverSecondVndPerDay)}/ngày`;
    verdictDetailVi = `Với phí chủ máy thấp (${clore.platformFeePercent}%), Clore.ai cho biên lợi nhuận tốt nếu dàn 4x RTX 5070 Ti đạt tỷ lệ lấp đầy ${clore.utilizationPercent}%. Lưu ý kiểm tra số dàn đang có khách thuê thực tế trên Clore trước khi đặt giá.`;
  }

  return {
    pearl,
    clore,
    vast,
    bestOptionId: best.id,
    bestOptionLabel: best.label,
    leadOverSecondVndPerDay,
    verdictHeadlineVi,
    verdictDetailVi,
  };
}

export interface SanitizedCachedSnapshot {
  peryn: PerynMinerSnapshot | null;
  price: PearlPriceSnapshot | null;
  github: GithubFeedResponse | null;
  rental: GpuRentalMarketSnapshot | null;
  fp8: Fp8ForkForecast | null;
  news: XNewsFeedResponse | null;
  briefing: AgentBriefing | null;
  macro: MacroTickerSnapshot | null;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses Swissquote live BBO interbank XAU/USD Spot feed and returns mid price.
 */
export function parseSwissquoteXauUsd(raw: unknown): {
  mid: number;
  bid: number;
  ask: number;
} | null {
  if (!Array.isArray(raw)) return null;
  for (const venue of raw) {
    if (!isObjectRecord(venue) || !Array.isArray(venue.spreadProfilePrices)) continue;
    for (const profile of venue.spreadProfilePrices) {
      if (!isObjectRecord(profile)) continue;
      const bid = Number(profile.bid);
      const ask = Number(profile.ask);
      if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 500 && ask > 500) {
        return {
          bid: Number(bid.toFixed(2)),
          ask: Number(ask.toFixed(2)),
          mid: Number(((bid + ask) / 2).toFixed(2)),
        };
      }
    }
  }
  return null;
}

/**
 * Parses a Gate.io v4 spot ticker array response (BTC_USDT, XAUT_USDT, etc.).
 */
export function parseGateSpotTicker(raw: unknown): {
  last: number;
  change24hPercent: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
} | null {
  const row = Array.isArray(raw) ? raw[0] : null;
  if (!isObjectRecord(row)) return null;
  const last = Number(row.last);
  if (!Number.isFinite(last) || last <= 0) return null;
  const chg = Number(row.change_percentage);
  const hi = Number(row.high_24h);
  const lo = Number(row.low_24h);
  return {
    last,
    change24hPercent: Number.isFinite(chg) ? chg : null,
    high24hUsd: Number.isFinite(hi) && hi > 0 ? hi : null,
    low24hUsd: Number.isFinite(lo) && lo > 0 ? lo : null,
  };
}

/**
 * Validates each slice of a persisted localStorage snapshot before UI hydration.
 * Any malformed or schema-drifted slice is safely dropped to null instead of crashing renderers.
 */
export function sanitizeCachedSnapshot(raw: unknown): SanitizedCachedSnapshot {
  const empty: SanitizedCachedSnapshot = {
    peryn: null,
    price: null,
    github: null,
    rental: null,
    fp8: null,
    news: null,
    briefing: null,
    macro: null,
  };
  if (!isObjectRecord(raw)) return empty;

  const perynCandidate = raw.peryn;
  const peryn =
    isObjectRecord(perynCandidate) &&
    typeof perynCandidate.address === 'string' &&
    typeof perynCandidate.estimatedDailyPrl === 'number' &&
    Number.isFinite(perynCandidate.estimatedDailyPrl) &&
    typeof perynCandidate.credited24hPrl === 'number' &&
    typeof perynCandidate.hashrate1hTh === 'number' &&
    typeof perynCandidate.hashrate24hTh === 'number' &&
    typeof perynCandidate.balancePrl === 'number' &&
    typeof perynCandidate.paidTotalPrl === 'number' &&
    Array.isArray(perynCandidate.workers) &&
    Array.isArray(perynCandidate.recentPayouts)
      ? (perynCandidate as unknown as PerynMinerSnapshot)
      : null;

  const priceCandidate = raw.price;
  const price =
    isObjectRecord(priceCandidate) &&
    (priceCandidate.priceUsd === null ||
      (typeof priceCandidate.priceUsd === 'number' && Number.isFinite(priceCandidate.priceUsd))) &&
    Array.isArray(priceCandidate.history)
      ? (priceCandidate as unknown as PearlPriceSnapshot)
      : null;

  const githubCandidate = raw.github;
  const github =
    isObjectRecord(githubCandidate) &&
    Array.isArray(githubCandidate.repos) &&
    githubCandidate.repos.every(
      (r) => isObjectRecord(r) && typeof r.slug === 'string' && Array.isArray(r.recentCommits)
    )
      ? (githubCandidate as unknown as GithubFeedResponse)
      : null;

  const rentalCandidate = raw.rental;
  const rental =
    isObjectRecord(rentalCandidate) &&
    isObjectRecord(rentalCandidate.clore) &&
    Array.isArray(rentalCandidate.clore.listings) &&
    isObjectRecord(rentalCandidate.vast) &&
    Array.isArray(rentalCandidate.vast.listings)
      ? (rentalCandidate as unknown as GpuRentalMarketSnapshot)
      : null;

  const fp8Candidate = raw.fp8;
  const fp8 =
    isObjectRecord(fp8Candidate) &&
    typeof fp8Candidate.currentStage === 'string' &&
    Array.isArray(fp8Candidate.completedMilestones) &&
    Array.isArray(fp8Candidate.remainingBlockers) &&
    Array.isArray(fp8Candidate.evidence)
      ? (fp8Candidate as unknown as Fp8ForkForecast)
      : null;

  const newsCandidate = raw.news;
  const news =
    isObjectRecord(newsCandidate) && Array.isArray(newsCandidate.items)
      ? (newsCandidate as unknown as XNewsFeedResponse)
      : null;

  const briefCandidate = raw.briefing;
  const briefing =
    isObjectRecord(briefCandidate) &&
    typeof briefCandidate.headline === 'string' &&
    Array.isArray(briefCandidate.recommendedSteps)
      ? (briefCandidate as unknown as AgentBriefing)
      : null;

  const macroCandidate = raw.macro;
  const macro =
    isObjectRecord(macroCandidate) &&
    isObjectRecord(macroCandidate.btc) &&
    isObjectRecord(macroCandidate.xau) &&
    typeof macroCandidate.updatedAt === 'string'
      ? (macroCandidate as unknown as MacroTickerSnapshot)
      : null;

  return { peryn, price, github, rental, fp8, news, briefing, macro };
}

/**
 * Computes the next sequential polling delay with exponential backoff on consecutive failures,
 * preventing browser connection exhaustion when the network drops or server restarts.
 */
export function computePollBackoffMs(
  baseMs: number,
  consecutiveFailures: number,
  maxMs = 30_000
): number {
  const safeBase = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 6000;
  const safeMax = Number.isFinite(maxMs) && maxMs >= safeBase ? maxMs : Math.max(safeBase, 30_000);
  const failures = Math.max(
    0,
    Math.floor(Number.isFinite(consecutiveFailures) ? consecutiveFailures : 0)
  );
  if (failures === 0) return safeBase;
  const multiplier = Math.min(8, Math.pow(1.6, Math.min(failures, 6)));
  return Math.min(safeMax, Math.round(safeBase * multiplier));
}

export const DEFAULT_ROI_BASE_PRL_PER_TH_DAY = 0.9419 / 101;

export function createLiveSixMonthEntries(): SixMonthScenarioEntry[] {
  return [1, 2, 3, 4, 5, 6].map((month) => ({
    month,
    networkPct: 100,
    customPriceUsd: 1.495,
    useLivePrice: true,
  }));
}

export function createFp8ScenarioAEntries(): SixMonthScenarioEntry[] {
  return [
    { month: 1, networkPct: 35, customPriceUsd: 4.0, useLivePrice: false },
    { month: 2, networkPct: 50, customPriceUsd: 3.8, useLivePrice: false },
    { month: 3, networkPct: 65, customPriceUsd: 3.5, useLivePrice: false },
    { month: 4, networkPct: 80, customPriceUsd: 3.0, useLivePrice: false },
    { month: 5, networkPct: 95, customPriceUsd: 2.5, useLivePrice: false },
    { month: 6, networkPct: 100, customPriceUsd: 2.2, useLivePrice: true },
  ];
}

export function createFp8SuperWaveEntries(): SixMonthScenarioEntry[] {
  return [
    { month: 1, networkPct: 30, customPriceUsd: 4.0, useLivePrice: false },
    { month: 2, networkPct: 35, customPriceUsd: 4.0, useLivePrice: false },
    { month: 3, networkPct: 45, customPriceUsd: 3.8, useLivePrice: false },
    { month: 4, networkPct: 60, customPriceUsd: 3.2, useLivePrice: false },
    { month: 5, networkPct: 80, customPriceUsd: 2.6, useLivePrice: false },
    { month: 6, networkPct: 100, customPriceUsd: 2.2, useLivePrice: true },
  ];
}

export const DEFAULT_ROI_PLANNER_CONFIG: RoiPlannerConfig = {
  initialCapitalMillionVnd: 150,
  electricityVndPerKwh: 3800,
  systemWatts: 138,
  basePrlPerThDay: DEFAULT_ROI_BASE_PRL_PER_TH_DAY,
  usePerynLiveRate: false,
  gpus: [
    { id: '5070ti', name: 'RTX 5070 Ti (16GB)', qty: 4, hashTh: 220.5, watts: 225, priceMillionVnd: 34 },
    { id: '5060ti', name: 'RTX 5060 Ti (8GB)', qty: 3, hashTh: 101, watts: 100, priceMillionVnd: 15 },
    { id: 'custom', name: 'Card mở rộng (tùy chọn)', qty: 0, hashTh: 240, watts: 220, priceMillionVnd: 42 },
  ],
  compoundingMode: 'daily',
  stopRule: '99',
  wifeM1M2MillionVnd: 20,
  wifeM3PlusMillionVnd: 13,
  reinvestCardPriceMillionVnd: 16,
  reinvestCardHashTh: 101,
  reinvestCardWatts: 95,
  extraRigCostMillionVnd: 0,
  extraRigSlots: 6,
  extraRigWatts: 0,
  months: createLiveSixMonthEntries(),
};

/**
 * Simulates 6-month break-even & rolling GPU compounding plan using live Gate.io PRL price
 * (for months with useLivePrice=true) and live P2P USDT/VND exchange rate.
 */
export function simulateSixMonthRoiPlan(
  config: RoiPlannerConfig,
  livePriceUsd: number,
  usdToVnd: number,
  livePrlPerThDay?: number | null
): SixMonthSimSummary {
  const safeLivePrice = Number.isFinite(livePriceUsd) && livePriceUsd > 0 ? livePriceUsd : 1.495;
  const safeFx = Number.isFinite(usdToVnd) && usdToVnd > 0 ? usdToVnd : 26500;
  const safeElec =
    Number.isFinite(config.electricityVndPerKwh) && config.electricityVndPerKwh >= 0
      ? config.electricityVndPerKwh
      : 3800;
  const safeRate =
    config.usePerynLiveRate &&
    livePrlPerThDay !== null &&
    livePrlPerThDay !== undefined &&
    Number.isFinite(livePrlPerThDay) &&
    livePrlPerThDay > 0
      ? livePrlPerThDay
      : Number.isFinite(config.basePrlPerThDay) && config.basePrlPerThDay > 0
        ? config.basePrlPerThDay
        : DEFAULT_ROI_BASE_PRL_PER_TH_DAY;

  let startCardCount = 0;
  let startHashTh = 0;
  let startGpuWatts = 0;
  for (const g of config.gpus) {
    const q = Math.max(0, Math.floor(Number.isFinite(g.qty) ? g.qty : 0));
    const h = Math.max(0, Number.isFinite(g.hashTh) ? g.hashTh : 0);
    const w = Math.max(0, Number.isFinite(g.watts) ? g.watts : 0);
    startCardCount += q;
    startHashTh += q * h;
    startGpuWatts += q * w;
  }

  const sysW = Math.max(0, Number.isFinite(config.systemWatts) ? config.systemWatts : 0);
  const startWatts = startHashTh > 0 ? startGpuWatts + sysW : 0;

  let hash = startHashTh;
  let watts = startWatts;
  let addedCards = 0;
  let addedRigs = 0;
  let freeSlots = 0;
  let fund = 0;
  let totalWifeVnd = 0;

  const initialCapitalVnd = Math.max(
    0,
    (Number.isFinite(config.initialCapitalMillionVnd) ? config.initialCapitalMillionVnd : 150) * 1e6
  );
  const cardPriceVnd = Math.max(
    0,
    (Number.isFinite(config.reinvestCardPriceMillionVnd) ? config.reinvestCardPriceMillionVnd : 16) * 1e6
  );
  const cardHashTh = Math.max(0, Number.isFinite(config.reinvestCardHashTh) ? config.reinvestCardHashTh : 101);
  const cardWatts = Math.max(0, Number.isFinite(config.reinvestCardWatts) ? config.reinvestCardWatts : 95);
  const rigCostVnd = Math.max(
    0,
    (Number.isFinite(config.extraRigCostMillionVnd) ? config.extraRigCostMillionVnd : 0) * 1e6
  );
  const rigSlots = Math.max(1, Math.floor(Number.isFinite(config.extraRigSlots) ? config.extraRigSlots : 6));
  const rigSysWatts = Math.max(0, Number.isFinite(config.extraRigWatts) ? config.extraRigWatts : 0);
  const stopMonthNum = config.stopRule === '0' ? 0 : Number.parseInt(config.stopRule, 10) || 99;

  const rows: SixMonthSimRow[] = [];
  let cashBreakEvenMonth: number | null = null;
  let totalValueBreakEvenMonth: number | null = null;

  for (const entry of config.months) {
    const netRatio = Math.max(0.05, (Number.isFinite(entry.networkPct) && entry.networkPct > 0 ? entry.networkPct : 100) / 100);
    const effectivePriceUsd = entry.useLivePrice
      ? safeLivePrice
      : Number.isFinite(entry.customPriceUsd) && entry.customPriceUsd > 0
        ? entry.customPriceUsd
        : safeLivePrice;
    const wifeTargetVnd = Math.max(
      0,
      (entry.month <= 2 ? config.wifeM1M2MillionVnd : config.wifeM3PlusMillionVnd) * 1e6
    );

    let mPearl = 0;
    let mRev = 0;
    let mKwh = 0;
    let mElec = 0;
    let mWife = 0;
    let mCards = 0;
    let mRigs = 0;
    const buyEvents: string[] = [];

    const canBuyThisMonth = stopMonthNum > 0 && entry.month < stopMonthNum && cardPriceVnd > 0;

    if (config.compoundingMode === 'daily') {
      let wifeLeft = wifeTargetVnd;
      for (let d = 1; d <= 30; d += 1) {
        const pDay = (hash * safeRate) / netRatio;
        const rDay = pDay * effectivePriceUsd * safeFx;
        const kwhDay = (watts * 24) / 1000;
        const eDay = kwhDay * safeElec;
        const nDay = rDay - eDay;

        mPearl += pDay;
        mRev += rDay;
        mKwh += kwhDay;
        mElec += eDay;

        let avail = nDay;
        if (wifeLeft > 0 && avail > 0) {
          const take = Math.min(wifeLeft, avail);
          wifeLeft -= take;
          mWife += take;
          totalWifeVnd += take;
          avail -= take;
        }
        fund += avail;

        let guard = 0;
        while (canBuyThisMonth && guard < 50) {
          guard += 1;
          if (rigCostVnd === 0 && fund >= cardPriceVnd) {
            fund -= cardPriceVnd;
            addedCards += 1;
            mCards += 1;
            hash += cardHashTh;
            watts += cardWatts;
            buyEvents.push(`N${d}:+1c`);
          } else if (rigCostVnd > 0 && freeSlots > 0 && fund >= cardPriceVnd) {
            fund -= cardPriceVnd;
            freeSlots -= 1;
            addedCards += 1;
            mCards += 1;
            hash += cardHashTh;
            watts += cardWatts;
            buyEvents.push(`N${d}:+1c`);
          } else if (rigCostVnd > 0 && freeSlots === 0 && fund >= rigCostVnd + cardPriceVnd) {
            fund -= rigCostVnd + cardPriceVnd;
            addedRigs += 1;
            mRigs += 1;
            freeSlots = Math.max(0, rigSlots - 1);
            addedCards += 1;
            mCards += 1;
            hash += cardHashTh;
            watts += rigSysWatts + cardWatts;
            buyEvents.push(`N${d}:Rig#${addedRigs + 1}+1c`);
          } else {
            break;
          }
        }
      }
    } else {
      mPearl = ((hash * safeRate) / netRatio) * 30;
      mRev = mPearl * effectivePriceUsd * safeFx;
      mKwh = (watts * 24 * 30) / 1000;
      mElec = mKwh * safeElec;
      const mNet = mRev - mElec;
      const take = Math.min(wifeTargetVnd, Math.max(0, mNet));
      mWife = take;
      totalWifeVnd += take;
      fund += mNet - take;

      let guard = 0;
      while (canBuyThisMonth && guard < 50) {
        guard += 1;
        if (rigCostVnd === 0 && fund >= cardPriceVnd) {
          fund -= cardPriceVnd;
          addedCards += 1;
          mCards += 1;
          hash += cardHashTh;
          watts += cardWatts;
        } else if (rigCostVnd > 0 && freeSlots > 0 && fund >= cardPriceVnd) {
          fund -= cardPriceVnd;
          freeSlots -= 1;
          addedCards += 1;
          mCards += 1;
          hash += cardHashTh;
          watts += cardWatts;
        } else if (rigCostVnd > 0 && freeSlots === 0 && fund >= rigCostVnd + cardPriceVnd) {
          fund -= rigCostVnd + cardPriceVnd;
          addedRigs += 1;
          mRigs += 1;
          freeSlots = Math.max(0, rigSlots - 1);
          addedCards += 1;
          mCards += 1;
          hash += cardHashTh;
          watts += rigSysWatts + cardWatts;
        } else {
          break;
        }
      }
      if (mCards > 0 || mRigs > 0) {
        buyEvents.push(`${mRigs > 0 ? `+${mRigs} Rig, ` : ''}+${mCards} card`);
      }
    }

    const mNet = mRev - mElec;
    const hwVal = addedCards * cardPriceVnd + addedRigs * rigCostVnd;
    const cumCashOut = totalWifeVnd + fund;
    const cumTotalVal = cumCashOut + hwVal;

    if (cashBreakEvenMonth === null && initialCapitalVnd > 0 && cumCashOut >= initialCapitalVnd) {
      cashBreakEvenMonth = entry.month;
    }
    if (totalValueBreakEvenMonth === null && initialCapitalVnd > 0 && cumTotalVal >= initialCapitalVnd) {
      totalValueBreakEvenMonth = entry.month;
    }

    rows.push({
      month: entry.month,
      networkPct: entry.networkPct,
      effectivePriceUsd,
      usedLivePrice: entry.useLivePrice,
      pearlMined: mPearl,
      revenueVnd: mRev,
      powerKwh: mKwh,
      powerCostVnd: mElec,
      netProfitVnd: mNet,
      wifeWithdrawnVnd: mWife,
      cardsBought: mCards,
      rigsBought: mRigs,
      buyEvents,
      endCardCount: startCardCount + addedCards,
      endHashTh: hash,
      endWatts: watts,
      cashReserveVnd: fund,
      cumulativeCashOutVnd: cumCashOut,
      cumulativeTotalValueVnd: cumTotalVal,
      roiRecoveredPercent: initialCapitalVnd > 0 ? (cumTotalVal / initialCapitalVnd) * 100 : 0,
    });
  }

  const totalCashReceivedVnd = totalWifeVnd + fund;
  const addedHardwareValueVnd = addedCards * cardPriceVnd + addedRigs * rigCostVnd;
  const totalCreatedValueVnd = totalCashReceivedVnd + addedHardwareValueVnd;

  // Post-6-month steady-state at 100% network & CURRENT LIVE PEARL PRICE
  const steadyMonthlyPearl = hash * safeRate * 30;
  const steadyMonthlyPowerKwh = (watts * 24 * 30) / 1000;
  const steadyMonthlyPowerVnd = steadyMonthlyPowerKwh * safeElec;
  const steadyMonthlyRevenueLiveVnd = steadyMonthlyPearl * safeLivePrice * safeFx;
  const steadyMonthlyNetLiveVnd = steadyMonthlyRevenueLiveVnd - steadyMonthlyPowerVnd;

  const ongoingWifeVnd = Math.max(0, config.wifeM3PlusMillionVnd * 1e6);
  const elecBreakEvenPriceUsd =
    steadyMonthlyPearl > 0 ? steadyMonthlyPowerVnd / safeFx / steadyMonthlyPearl : 0;
  const minPriceForWifeUsd =
    steadyMonthlyPearl > 0
      ? (steadyMonthlyPowerVnd + ongoingWifeVnd) / safeFx / steadyMonthlyPearl
      : 0;

  let estimatedMonthsToBreakEvenCash: number | null = null;
  if (initialCapitalVnd <= 0) {
    estimatedMonthsToBreakEvenCash = 0;
  } else if (totalCashReceivedVnd >= initialCapitalVnd) {
    // Interpolate exact month within the 6-month window
    let prevCash = 0;
    for (const r of rows) {
      if (r.cumulativeCashOutVnd >= initialCapitalVnd) {
        const gain = r.cumulativeCashOutVnd - prevCash;
        const frac = gain > 0 ? (initialCapitalVnd - prevCash) / gain : 1;
        estimatedMonthsToBreakEvenCash = r.month - 1 + Math.max(0, Math.min(1, frac));
        break;
      }
      prevCash = r.cumulativeCashOutVnd;
    }
  } else if (steadyMonthlyNetLiveVnd > 0) {
    const remaining = initialCapitalVnd - totalCashReceivedVnd;
    estimatedMonthsToBreakEvenCash = rows.length + remaining / steadyMonthlyNetLiveVnd;
  }

  return {
    rows,
    startCardCount,
    startHashTh,
    startWatts,
    endCardCount: startCardCount + addedCards,
    addedCards,
    addedRigs,
    endHashTh: hash,
    endWatts: watts,
    totalWifeVnd,
    endCashReserveVnd: fund,
    totalCashReceivedVnd,
    addedHardwareValueVnd,
    totalCreatedValueVnd,
    initialCapitalVnd,
    cashBreakEvenMonth,
    totalValueBreakEvenMonth,
    steadyMonthlyPowerKwh,
    steadyMonthlyPowerVnd,
    steadyMonthlyRevenueLiveVnd,
    steadyMonthlyNetLiveVnd,
    minPriceForWifeUsd,
    elecBreakEvenPriceUsd,
    estimatedMonthsToBreakEvenCash,
  };
}





