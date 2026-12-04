import type { GoogleGenAI } from '@google/genai';
import type {
  AgentBriefing,
  AgentConfigStatus,
  AgentModelOption,
  Fp8ForkForecast,
  GithubFeedResponse,
  GroundingSource,
  NewsCategory,
  NewsSentiment,
  PearlPriceSnapshot,
  PerynMinerSnapshot,
  XNewsFeedResponse,
  XNewsItem,
} from '../src/types/pearl.ts';
import {
  formatRelativeTimeVi,
  sanitizeExternalUrl,
  type RawRssItem,
} from '../src/utils/pearlLogic.ts';
import type { PearlDevDeepDigest } from './githubService.ts';

export const AVAILABLE_GEMINI_MODELS: AgentModelOption[] = [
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
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    description: 'Model thế hệ mới (nếu tài khoản API đã mở quyền)',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: 'Model AI Studio Preview (nếu tài khoản hỗ trợ)',
  },
];

const DEFAULT_PRIMARY_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
const FALLBACK_MODEL_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-2.0-flash',
  'gemini-2.5-pro',
] as const;

const DEFAULT_CHAT_SOURCES: GroundingSource[] = [
  { title: 'Gate.io Spot — PEARL/USDT', url: 'https://www.gate.com/trade/PEARL_USDT' },
  { title: 'Gate.io P2P — USDT/VND', url: 'https://www.gate.com/p2p/sell/USDT-VND' },
  { title: 'GitHub pearl-research-labs/pearl', url: 'https://github.com/pearl-research-labs/pearl' },
  { title: 'X chính thức (@prlnet)', url: 'https://x.com/prlnet' },
];

type GenAiModule = typeof import('@google/genai');
type GenerateContentConfig = NonNullable<
  Parameters<GoogleGenAI['models']['generateContent']>[0]['config']
>;
let cachedSdkModule: GenAiModule | null = null;
let cachedServerClient: GoogleGenAI | null = null;
let cachedServerApiKey = '';

export function sanitizeGeminiApiKey(raw: string | undefined | null): string {
  if (!raw) return '';
  let cleaned = raw.replace(/[\r\n]+/g, '').trim();
  if (/^GEMINI_API_KEY\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^GEMINI_API_KEY\s*=/i, '').trim();
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || /^MY_GEMINI_API_KEY$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function hasServerGeminiKey(): boolean {
  return Boolean(sanitizeGeminiApiKey(process.env.GEMINI_API_KEY));
}

export function getGeminiPublicConfig(): AgentConfigStatus {
  return {
    hasServerKey: hasServerGeminiKey(),
    defaultModel: DEFAULT_PRIMARY_MODEL,
    models: AVAILABLE_GEMINI_MODELS,
  };
}

function sanitizeRequestedModel(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  if (!cleaned || cleaned === 'auto') return '';
  // Allow standard Gemini model IDs only
  if (!/^[a-zA-Z0-9._-]{3,64}$/.test(cleaned)) return '';
  return cleaned;
}

function resolveCandidateModels(requestedModel?: string | null): string[] {
  const custom = sanitizeRequestedModel(requestedModel);
  const ordered = [custom || DEFAULT_PRIMARY_MODEL, ...FALLBACK_MODEL_CHAIN];
  const unique: string[] = [];
  for (const m of ordered) {
    if (m && !unique.includes(m)) {
      unique.push(m);
    }
  }
  return unique;
}

function supportsThinkingLevel(model: string): boolean {
  return /^gemini-(?:3|4)/i.test(model);
}

function buildModelConfig(
  model: string,
  baseConfig: GenerateContentConfig | undefined,
  sdk: GenAiModule,
  preferLowThinking = false
): GenerateContentConfig | undefined {
  const next: GenerateContentConfig = { ...(baseConfig || {}) };
  if (preferLowThinking && supportsThinkingLevel(model) && sdk.ThinkingLevel?.LOW) {
    next.thinkingConfig = { thinkingLevel: sdk.ThinkingLevel.LOW };
  } else {
    delete next.thinkingConfig;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

interface RawGeminiModelEntry {
  name?: string;
  supportedGenerationMethods?: string[];
}

export async function discoverAvailableGeminiModels(apiKey: string): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Use x-goog-api-key header so both legacy AIza... and 2026 Google AI Studio AQ.... keys work natively
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      {
        headers: { 'x-goog-api-key': apiKey },
        signal: controller.signal,
      }
    );
    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(bodyText || `HTTP ${res.status}`);
    }
    const parsed = JSON.parse(bodyText) as { models?: RawGeminiModelEntry[] };
    const rawModels = Array.isArray(parsed.models) ? parsed.models : [];

    const chatIds: string[] = [];
    for (const m of rawModels) {
      const methods = Array.isArray(m.supportedGenerationMethods)
        ? m.supportedGenerationMethods
        : [];
      if (!methods.includes('generateContent')) continue;
      const id = typeof m.name === 'string' ? m.name.replace(/^models\//, '').trim() : '';
      if (!id) continue;
      const lower = id.toLowerCase();
      if (!lower.startsWith('gemini-')) continue;
      if (
        lower.includes('embedding') ||
        lower.includes('imagen') ||
        lower.includes('veo') ||
        lower.includes('tts') ||
        lower.includes('audio') ||
        lower.includes('robotics') ||
        lower.includes('computer-use') ||
        lower.includes('image-generation') ||
        lower.includes('-image') ||
        lower.includes('live-')
      ) {
        continue;
      }
      if (!chatIds.includes(id)) {
        chatIds.push(id);
      }
    }

    const score = (id: string): number => {
      const l = id.toLowerCase();
      if (l === 'gemini-2.5-flash') return 100;
      if (l === 'gemini-flash-latest') return 95;
      if (l === 'gemini-2.5-flash-lite') return 90;
      if (l.startsWith('gemini-3') && l.includes('flash')) return 88;
      if (l.startsWith('gemini-2.5-flash')) return 85;
      if (l === 'gemini-2.5-pro') return 80;
      if (l === 'gemini-2.0-flash') return 75;
      if (l.includes('flash')) return 60;
      if (l.includes('pro')) return 50;
      return 30;
    };

    return chatIds.sort((a, b) => score(b) - score(a));
  } finally {
    clearTimeout(timer);
  }
}

export function isAqAuthKey(apiKey: string): boolean {
  return apiKey.startsWith('AQ.');
}

const VERTEX_EXPRESS_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
] as const;

export async function testGeminiApiKey(overrideApiKey?: string): Promise<{
  ok: true;
  keySource: 'custom' | 'server';
  keyMode: 'vertex-express' | 'ai-studio';
  availableModels: string[];
  recommendedModel: string;
}> {
  const customKey = sanitizeGeminiApiKey(overrideApiKey);
  const serverKey = sanitizeGeminiApiKey(process.env.GEMINI_API_KEY);
  const apiKey = customKey || serverKey;
  if (!apiKey) {
    throw new Error(
      'Chưa có GEMINI_API_KEY hợp lệ. Hãy dán mã AIza... hoặc AQ.... từ Google AI Studio vào ô API Key cá nhân rồi bấm Lưu.'
    );
  }

  // First try standard Gemini Developer API (works for both AIza... and 2026 Google AI Studio AQ.... keys)
  try {
    const availableModels = await discoverAvailableGeminiModels(apiKey);
    if (availableModels.length > 0) {
      return {
        ok: true,
        keySource: customKey ? 'custom' : 'server',
        keyMode: 'ai-studio',
        availableModels,
        recommendedModel: availableModels[0],
      };
    }
  } catch (devApiErr) {
    // Only if this is an AQ.* key AND the Developer API rejected it, try Vertex AI Express Mode
    if (!isAqAuthKey(apiKey)) {
      throw devApiErr;
    }
    try {
      const { sdk } = await getGeminiContext(apiKey);
      const vertexAi = new sdk.GoogleGenAI({ vertexai: true, apiKey });
      const { modelUsed } = await generateContentWithFallback(vertexAi, sdk, {
        contents: 'Reply with OK',
        requestedModel: 'gemini-2.5-flash',
        preferLowThinking: false,
        maxAttemptsPerPrimary: 1,
      });
      const ordered = [modelUsed, ...VERTEX_EXPRESS_MODELS.filter((m) => m !== modelUsed)];
      return {
        ok: true,
        keySource: customKey ? 'custom' : 'server',
        keyMode: 'vertex-express',
        availableModels: ordered,
        recommendedModel: modelUsed,
      };
    } catch {
      throw devApiErr;
    }
  }

  throw new Error(
    'Khóa API hợp lệ nhưng không tìm thấy model Gemini hỗ trợ chat nào khả dụng cho dự án này.'
  );
}

function createGenAiClient(sdk: GenAiModule, apiKey: string): GoogleGenAI {
  // Always use standard Gemini Developer API (generativelanguage.googleapis.com) by default:
  // both legacy AIza... keys and 2026 Google AI Studio AQ.... auth keys use this endpoint.
  return new sdk.GoogleGenAI({ apiKey });
}

async function getGeminiContext(
  overrideApiKey?: string
): Promise<{ ai: GoogleGenAI; sdk: GenAiModule; apiKey: string }> {
  const customKey = sanitizeGeminiApiKey(overrideApiKey);
  const serverKey = sanitizeGeminiApiKey(process.env.GEMINI_API_KEY);
  const apiKey = customKey || serverKey;

  if (!apiKey) {
    throw new Error(
      'Chưa có GEMINI_API_KEY hợp lệ. Hãy nhập API key (AIza... hoặc AQ....) trong nút "Cài đặt AI" ở góc trên khung chat, hoặc cấu hình GEMINI_API_KEY trong file .env.local / Render Environment.'
    );
  }

  if (!cachedSdkModule) {
    cachedSdkModule = await import('@google/genai');
  }

  // Never cache a user-supplied per-request key in the shared server singleton
  if (customKey) {
    return {
      ai: createGenAiClient(cachedSdkModule, customKey),
      sdk: cachedSdkModule,
      apiKey: customKey,
    };
  }

  if (!cachedServerClient || cachedServerApiKey !== serverKey) {
    cachedServerApiKey = serverKey;
    cachedServerClient = createGenAiClient(cachedSdkModule, serverKey);
  }

  return { ai: cachedServerClient, sdk: cachedSdkModule, apiKey: serverKey };
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  return (
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('500') ||
    upper.includes('INTERNAL') ||
    upper.includes('429') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('FETCH FAILED') ||
    upper.includes('TIMEOUT')
  );
}

function isInvalidApiKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  return (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('INVALID API KEY')
  );
}

function isNonFallbackFatalError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  return (
    isInvalidApiKeyError(err) ||
    upper.includes('LOCATION IS NOT SUPPORTED') ||
    upper.includes('USER LOCATION')
  );
}

function isNotFoundModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  return upper.includes('404') || upper.includes('NOT_FOUND');
}

function shouldTryFallbackModel(err: unknown): boolean {
  if (isNonFallbackFatalError(err)) return false;
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  return (
    upper.includes('429') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('503') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('404') ||
    upper.includes('NOT_FOUND') ||
    upper.includes('403') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('INVALID_ARGUMENT') ||
    upper.includes('UNSUPPORTED') ||
    upper.includes('NOT SUPPORTED') ||
    upper.includes('400')
  );
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  sdk: GenAiModule,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config?: GenerateContentConfig;
    requestedModel?: string | null;
    preferLowThinking?: boolean;
    maxAttemptsPerPrimary?: number;
    apiKey?: string;
  }
): Promise<{ response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; modelUsed: string }> {
  const candidates = resolveCandidateModels(params.requestedModel);
  const tried = new Set<string>();
  const primaryAttempts = params.maxAttemptsPerPrimary ?? 2;
  let lastErr: unknown;
  let preferredErr: unknown;

  const tryList = async (models: string[], isPrimaryBatch: boolean) => {
    for (let idx = 0; idx < models.length; idx++) {
      const model = models[idx];
      if (tried.has(model)) continue;
      tried.add(model);

      const attempts = isPrimaryBatch && idx === 0 ? primaryAttempts : 1;
      const modelConfig = buildModelConfig(model, params.config, sdk, params.preferLowThinking);

      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: params.contents,
            config: modelConfig,
          });
          return { response, modelUsed: model };
        } catch (err) {
          lastErr = err;
          if (!preferredErr && !isNotFoundModelError(err)) {
            preferredErr = err;
          }
          if (attempt < attempts && isRetryableGeminiError(err)) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 900));
            continue;
          }
          break;
        }
      }

      if (isNonFallbackFatalError(lastErr) || !shouldTryFallbackModel(lastErr)) {
        return null;
      }
    }
    return null;
  };

  const firstPass = await tryList(candidates, true);
  if (firstPass) return firstPass;

  // Dynamic fallback: query Google's live /v1beta/models list for this exact API key
  if (params.apiKey && !isNonFallbackFatalError(lastErr) && shouldTryFallbackModel(lastErr)) {
    try {
      const discovered = await discoverAvailableGeminiModels(params.apiKey);
      const freshModels = discovered.filter((m) => !tried.has(m)).slice(0, 4);
      if (freshModels.length > 0) {
        const secondPass = await tryList(freshModels, false);
        if (secondPass) return secondPass;
      }
    } catch {
      // Ignore discovery error and surface original generation error
    }
  }

  // Secondary fallback for Vertex AI Express Mode AQ.* keys if Gemini Developer API rejects the key
  if (params.apiKey && isAqAuthKey(params.apiKey)) {
    try {
      const vertexAi = new sdk.GoogleGenAI({ vertexai: true, apiKey: params.apiKey });
      for (const vModel of VERTEX_EXPRESS_MODELS) {
        try {
          const response = await vertexAi.models.generateContent({
            model: vModel,
            contents: params.contents,
            config: buildModelConfig(vModel, params.config, sdk, false),
          });
          return { response, modelUsed: vModel };
        } catch {
          // Try next Vertex Express model
        }
      }
    } catch {
      // Preserve primary Gemini Developer API error
    }
  }

  throw preferredErr || lastErr;
}

function parseJsonBlock<T>(rawText: string | undefined): T | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const VALID_SENTIMENTS: NewsSentiment[] = ['Tích cực', 'Trung lập', 'Cảnh báo'];
const VALID_CATEGORIES: NewsCategory[] = [
  'Cập nhật Miner',
  'Giá & Sàn',
  'Phát triển Core',
  'Cộng đồng X',
];

let briefCache: { data: AgentBriefing; fetchedAt: number } | null = null;
let inFlightBrief: Promise<AgentBriefing> | null = null;
const BRIEF_TTL_MS = 10 * 60 * 1000;

/**
 * Translates real fetched X / Pearl RSS items into Vietnamese miner-focused summaries
 * with category & sentiment classification.
 */
export async function translateAndClassifyNewsWithGemini(
  rawItems: RawRssItem[],
  overrideApiKey?: string
): Promise<{ summaryVi: string; items: XNewsItem[] }> {
  const { ai, sdk } = await getGeminiContext(overrideApiKey);
  const now = Date.now();

  const indexedInput = rawItems
    .slice(0, 8)
    .map(
      (item, idx) =>
        `[${idx}] (${item.isFromX ? 'X/Twitter' : item.source} | ${item.pubDate || 'Gần đây'}) ${item.title}`
    )
    .join('\n');

  const prompt = `Dưới đây là danh sách các bài đăng thực tế vừa thu thập từ X (@prlnet) và các trang tin crypto về dự án coin Pearl (PRL - PearlHash PoUW):

${indexedInput}

Hãy dịch, biên tập ngắn gọn bằng tiếng Việt tự nhiên cho thợ đào (miner) Pearl và phân loại từng mục.
Trả về DUY NHẤT 1 khối JSON \`\`\`json ... \`\`\`:
{
  "summaryVi": "Tóm tắt 2 câu về xu hướng thảo luận mới nhất trên X về Pearl (PRL).",
  "items": [
    {
      "index": 0,
      "headline": "Tiêu đề tiếng Việt ngắn gọn, súc tích (tối đa 95 ký tự)",
      "summary": "Tóm tắt 2 câu bằng tiếng Việt nêu rõ ý chính và tác động tới người đào/giữ PRL",
      "authorOrHandle": "@prlnet hoặc tên nguồn gọn",
      "sentiment": "Tích cực" | "Trung lập" | "Cảnh báo",
      "category": "Cập nhật Miner" | "Giá & Sàn" | "Phát triển Core" | "Cộng đồng X"
    }
  ]
}`;

  const { response } = await generateContentWithFallback(ai, sdk, {
    contents: prompt,
    preferLowThinking: true,
    config: {
      systemInstruction:
        'Bạn là biên tập viên AI chuyên dịch và phân tích tin tức X cho cộng đồng thợ đào coin Pearl (PRL) tại Việt Nam. Trung thực với nguồn gốc, không bịa đặt số liệu.',
    },
  });

  const parsed = parseJsonBlock<{
    summaryVi?: string;
    items?: Array<{
      index?: number;
      headline?: string;
      summary?: string;
      authorOrHandle?: string;
      sentiment?: string;
      category?: string;
    }>;
  }>(response.text);

  const translatedItems: XNewsItem[] = [];
  for (const entry of parsed?.items || []) {
    const idx = typeof entry.index === 'number' ? entry.index : -1;
    const raw = rawItems[idx];
    if (!raw || !entry.headline) continue;

    const sentiment = VALID_SENTIMENTS.includes(entry.sentiment as NewsSentiment)
      ? (entry.sentiment as NewsSentiment)
      : 'Trung lập';
    const category = VALID_CATEGORIES.includes(entry.category as NewsCategory)
      ? (entry.category as NewsCategory)
      : raw.isFromX
        ? 'Cộng đồng X'
        : 'Giá & Sàn';

    translatedItems.push({
      id: `xnews-${now}-${idx}`,
      headline: String(entry.headline).slice(0, 120),
      summary: String(entry.summary || raw.title).slice(0, 380),
      authorOrHandle: String(entry.authorOrHandle || (raw.isFromX ? '@prlnet · X' : raw.source)).slice(0, 50),
      publishedLabel: raw.pubDate ? formatRelativeTimeVi(raw.pubDate) : 'Gần đây',
      sentiment,
      category,
      sourceUrl: sanitizeExternalUrl(raw.link),
      sourceTitle: raw.source,
    });
  }

  return {
    summaryVi:
      parsed?.summaryVi ||
      'Đã cập nhật và biên tập các tín hiệu mới nhất từ X (@prlnet) và cộng đồng Pearl (PRL).',
    items: translatedItems,
  };
}

export async function generateMinerBriefing(
  github: GithubFeedResponse | null,
  price: PearlPriceSnapshot | null,
  news: XNewsFeedResponse | null,
  forceRefresh = false,
  peryn: PerynMinerSnapshot | null = null,
  fp8: Fp8ForkForecast | null = null,
  overrideApiKey?: string
): Promise<AgentBriefing> {
  const now = Date.now();
  if (!forceRefresh && briefCache && now - briefCache.fetchedAt < BRIEF_TTL_MS) {
    return briefCache.data;
  }
  if (!forceRefresh && inFlightBrief) {
    return inFlightBrief;
  }

  const job = (async (): Promise<AgentBriefing> => {
    const githubDigest = (github?.repos || [])
      .slice(0, 5)
      .map(
        (r) =>
          `- ${r.slug}: release=${r.latestRelease?.tagName || 'chưa có'}, push cuối=${r.pushedAt}, commit mới nhất="${r.recentCommits[0]?.message || 'không rõ'}"`
      )
      .join('\n');

    const newsDigest = (news?.items || [])
      .slice(0, 5)
      .map((n) => `- [${n.category} | ${n.sentiment}] ${n.headline}: ${n.summary}`)
      .join('\n');

    const priceDigest = price
      ? `Giá PRL hiện tại: ${price.priceUsd !== null ? `$${price.priceUsd} (${price.priceVnd ?? ''} VND)` : 'chưa có'} | Biến động 24h: ${price.change24hPercent !== null ? `${price.change24hPercent.toFixed(2)}%` : 'N/A'} | Biên độ 24h: ${price.low24hUsd ?? '?'} - ${price.high24hUsd ?? '?'} USD | Khối lượng 24h: ${price.volume24hUsd ?? 'N/A'} USD | Sàn: ${price.exchangeNote}`
      : 'Chưa có dữ liệu giá.';

    const perynDigest = peryn
      ? `Dàn đào Peryn của thợ đào (${peryn.address.slice(0, 14)}...): Hashrate 1h=${peryn.hashrate1hTh} TH/s, 24h=${peryn.hashrate24hTh} TH/s | Worker online: ${peryn.onlineWorkers}/${peryn.totalWorkers} | Thực nhận 24h: ${peryn.credited24hPrl.toFixed(2)} PRL | Ước tính/ngày: ${peryn.estimatedDailyPrl.toFixed(2)} PRL | Số dư chờ rút: ${peryn.balancePrl.toFixed(2)} PRL | Reject 24h: ${peryn.rejectRatePercent}% | Block Mainnet: ${peryn.mainnetHeight ?? 'N/A'}`
      : 'Chưa có dữ liệu pool Peryn.';

    const fp8Digest = fp8
      ? `Trạng thái FP8 Hardfork: ${fp8.currentStage} | Dự báo Mainnet: ${fp8.estimatedMainnetWindow}`
      : '';

    const prompt = `Dựa trên dữ liệu thực tế vừa quét dưới đây về đồng coin Pearl (PRL) và dàn đào Peryn của người dùng, hãy đóng vai AI Agent trợ lý kỹ thuật cho thợ đào Việt Nam và tạo bản báo cáo hành động nhanh.

DỮ LIỆU DÀN ĐÀO PERYN CỦA NGƯỜI DÙNG:
${perynDigest}

DỮ LIỆU GITHUB & FP8:
${githubDigest || 'Chưa có dữ liệu GitHub'}
${fp8Digest}

DỮ LIỆU GIÁ & MẠNG LƯỚI:
${priceDigest}

DỮ LIỆU TIN TỨC X:
${newsDigest || 'Chưa có dữ liệu X'}

Trả về DUY NHẤT 1 khối JSON \`\`\`json ... \`\`\`:
{
  "headline": "Tiêu đề nhận định chính trong 1 câu ngắn gọn",
  "minerAction": "Nên cập nhật ngay" | "Theo dõi sát" | "Vận hành ổn định",
  "executiveSummary": "Đoạn nhận định tổng hợp 2-3 câu súc tích, nhắc rõ tình hình dàn đào Peryn hiện tại, giá PRL và tiến độ FP8.",
  "githubHighlights": ["2-3 gạch đầu dòng ngắn gọn về trạng thái GitHub/FP8"],
  "marketHighlights": ["2-3 gạch đầu dòng về giá PRL và doanh thu dàn đào"],
  "xSentimentHighlights": ["2-3 gạch đầu dòng về tín hiệu cộng đồng X"],
  "recommendedSteps": ["3 hành động cụ thể thợ đào nên làm ngay hôm nay"]
}`;

    type BriefParsed = {
      headline?: string;
      minerAction?: AgentBriefing['minerAction'];
      executiveSummary?: string;
      githubHighlights?: string[];
      marketHighlights?: string[];
      xSentimentHighlights?: string[];
      recommendedSteps?: string[];
    };

    let parsed: BriefParsed | null = null;
    try {
      const { ai, sdk } = await getGeminiContext(overrideApiKey);
      const { response } = await generateContentWithFallback(ai, sdk, {
        contents: prompt,
        preferLowThinking: true,
        config: {
          systemInstruction:
            'Bạn là AI Agent điều hành dàn trâu đào coin Pearl (PRL). Viết tiếng Việt thực chiến, trực diện, không sáo rỗng, ưu tiên an toàn ví, hiệu suất miner và lợi nhuận ròng.',
        },
      });
      parsed = parseJsonBlock<BriefParsed>(response.text);
    } catch (err) {
      console.warn('[agent-brief] Gemini unavailable, synthesizing live telemetry briefing:', err);
    }

    const validActions: AgentBriefing['minerAction'][] = [
      'Nên cập nhật ngay',
      'Theo dõi sát',
      'Vận hành ổn định',
    ];

    const livePerynRate = peryn ? `${peryn.hashrate1hTh.toFixed(0)} TH/s` : '';
    const liveDailyPrl = peryn ? `${peryn.estimatedDailyPrl.toFixed(2)} PRL/ngày` : '';
    const livePriceStr = price?.priceUsd ? `$${price.priceUsd.toFixed(4)}` : '';
    const latestCoreTag =
      github?.repos.find((r) => r.slug === 'pearl-research-labs/pearl')?.latestRelease?.tagName ||
      'v1.6.0';

    const fallbackHeadline =
      peryn && price?.priceUsd
        ? `Dàn Peryn đạt ${livePerynRate} (~${liveDailyPrl}), PRL ở mức ${livePriceStr} — theo dõi tiến độ FP8 ${latestCoreTag}`
        : 'Bản tin tổng hợp Pearl (PRL): Peryn, GitHub FP8, Giá & X';

    const fallbackSummary =
      peryn && price?.priceUsd
        ? `Dàn đào Peryn (${peryn.onlineWorkers}/${peryn.totalWorkers} worker online) đang chạy ${livePerynRate} (reject ${peryn.rejectRatePercent}%), ước tính thu về ${liveDailyPrl} (~$${(peryn.estimatedDailyPrl * price.priceUsd).toFixed(2)}/ngày ở mức giá ${livePriceStr}). Về mã nguồn, pearl-research-labs vừa ra mắt ${latestCoreTag} kích hoạt FP8 (V4) trên testnet nhưng chưa chốt chiều cao block Mainnet.`
        : 'AI Agent đã hoàn tất tổng hợp dữ liệu mới nhất từ dàn đào Peryn, các kho mã nguồn GitHub (bao gồm tiến độ FP8), giá PRL và thảo luận trên X.';

    const fallbackSteps: string[] = [
      peryn
        ? `Duy trì cấu hình dàn đào Peryn hiện tại (${peryn.hashrate1hTh.toFixed(0)} TH/s, tỷ lệ reject ${peryn.rejectRatePercent}% ổn định) và kiểm tra thanh toán tự động mỗi 2 giờ.`
        : 'Kiểm tra kết nối pool Peryn và tỷ lệ share hợp lệ của dàn đào GPU.',
      `Theo dõi sát bản phát hành tiếp theo sau ${latestCoreTag} từ pearl-research-labs bổ sung Certificate V4 cho reference miner trước khi Mainnet ấn định block FP8.`,
      'Đối chiếu doanh thu ngày từ Peryn trong mục Tính lãi đào để chủ động ngưỡng chốt lời trả tiền điện theo biến động giá PRL.',
    ];

    const briefing: AgentBriefing = {
      updatedAt: new Date().toISOString(),
      headline: parsed?.headline || fallbackHeadline,
      minerAction: validActions.includes(parsed?.minerAction as AgentBriefing['minerAction'])
        ? (parsed!.minerAction as AgentBriefing['minerAction'])
        : peryn && peryn.onlineWorkers > 0
          ? 'Vận hành ổn định'
          : 'Theo dõi sát',
      executiveSummary: parsed?.executiveSummary || fallbackSummary,
      githubHighlights:
        Array.isArray(parsed?.githubHighlights) && parsed.githubHighlights.length > 0
          ? parsed.githubHighlights.slice(0, 4).map(String)
          : [
              `pearl-research-labs/pearl đã phát hành ${latestCoreTag} (FP8 V4 trên testnet, chưa ấn định Mainnet).`,
            ],
      marketHighlights:
        Array.isArray(parsed?.marketHighlights) && parsed.marketHighlights.length > 0
          ? parsed.marketHighlights.slice(0, 4).map(String)
          : livePriceStr
            ? [`Giá PRL trực tiếp ở mức ${livePriceStr}, dàn Peryn ước tính ${liveDailyPrl || 'đang đồng bộ'}.`]
            : [],
      xSentimentHighlights:
        Array.isArray(parsed?.xSentimentHighlights) && parsed.xSentimentHighlights.length > 0
          ? parsed.xSentimentHighlights.slice(0, 4).map(String)
          : [],
      recommendedSteps:
        Array.isArray(parsed?.recommendedSteps) && parsed.recommendedSteps.length > 0
          ? parsed.recommendedSteps.slice(0, 4).map(String)
          : fallbackSteps,
      sources: [...(price?.sources || []), ...(news?.sources || [])].slice(0, 8),
    };

    briefCache = { data: briefing, fetchedAt: Date.now() };
    return briefing;
  })();

  if (!forceRefresh) inFlightBrief = job;
  try {
    return await job;
  } finally {
    if (inFlightBrief === job) inFlightBrief = null;
  }
}

let fp8Cache: { data: Fp8ForkForecast; fetchedAt: number } | null = null;
let inFlightFp8: Promise<Fp8ForkForecast> | null = null;
const FP8_TTL_MS = 15 * 60 * 1000;

/**
 * Deeply reads all recent releases & commits from github.com/pearl-research-labs
 * and synthesizes an evidence-backed Vietnamese assessment of when Mainnet will hardfork to FP8.
 */
export async function analyzeFp8HardforkWithGemini(
  digest: PearlDevDeepDigest,
  mainnetHeight: number | null,
  forceRefresh = false,
  overrideApiKey?: string
): Promise<Fp8ForkForecast> {
  const now = Date.now();
  if (!forceRefresh && fp8Cache && now - fp8Cache.fetchedAt < FP8_TTL_MS) {
    return {
      ...fp8Cache.data,
      mainnetHeight: mainnetHeight ?? fp8Cache.data.mainnetHeight,
    };
  }
  if (!forceRefresh && inFlightFp8) {
    return inFlightFp8;
  }

  const job = (async (): Promise<Fp8ForkForecast> => {
    const todayStr = new Date().toISOString().slice(0, 10);

    const prompt = `Hôm nay là ngày ${todayStr}. Chiều cao block Mainnet Pearl hiện tại: ${mainnetHeight ? mainnetHeight.toLocaleString('en-US') : 'khoảng 150,000+'}.
Hãy đọc RẤT KỸ toàn bộ ghi chú phát hành (Release Notes) và danh sách Commit mới nhất từ tổ chức GitHub chính thức https://github.com/pearl-research-labs dưới đây để đưa ra nhận định kỹ thuật có căn cứ về việc **KHI NÀO PEARL MAINNET SẼ HARDFORK LÊN FP8 (Certificate V4)**.

=== FULL RELEASE NOTES (pearl-research-labs/pearl) ===
${digest.releasesText ? digest.releasesText.slice(0, 3500) : 'Chưa tải được release notes.'}

=== 20 COMMITS MỚI NHẤT (pearl-research-labs/pearl) ===
${digest.commitsText ? digest.commitsText.slice(0, 1800) : 'Chưa tải được commits.'}

=== CẬP NHẬT KHÁC TRONG ORG (pips / blockbook) ===
${digest.pipsText ? digest.pipsText.slice(0, 900) : 'Không có commit gần đây.'}

Yêu cầu phân tích:
1. Chỉ ra CHÍNH XÁC những gì dev đã hoàn thành (dẫn chứng cụ thể số PR, tag v1.6.0, ngày kích hoạt testnet/testnet2, tối ưu benchmark verifier, Python bindings Fp8Prover/Fp8Verifier...).
2. Chỉ ra CHÍNH XÁC những nút thắt (blockers) dev xác nhận CHƯA xong trước khi ấn định chiều cao block trên Mainnet (ví dụ: reference miner vllm-miner & pearl-gateway chưa hỗ trợ cert V4, pool & miner bên thứ 3 cần tích hợp, kiểm thử ổn định testnet2...).
3. Dựa trên nhịp độ release thực tế (khoảng cách giữa v1.5.5 -> v1.5.7 -> v1.5.8 -> v1.6.0) và danh sách việc còn lại, đưa ra dự đoán khung thời gian khả dĩ nhất để Mainnet fork lên FP8, kèm mức độ tự tin trung thực (tuyệt đối KHÔNG bịa số block kích hoạt mainnet nếu dev ghi rõ chưa có).
4. Đưa ra lời khuyên thực chiến cho thợ đào GPU đang chạy trên Peryn chuẩn bị gì trước thời điểm FP8.`;

    type Fp8ParsedResult = {
      currentStage?: string;
      estimatedMainnetWindow?: string;
      confidenceLabel?: string;
      testnetSummary?: string;
      executiveAnalysisVi?: string;
      completedMilestones?: string[];
      remainingBlockers?: string[];
      minerPreparationVi?: string;
    };

    let parsed: Fp8ParsedResult | null = null;

    try {
      const { ai, sdk } = await getGeminiContext(overrideApiKey);
      const { Type } = sdk;
      const { response } = await generateContentWithFallback(ai, sdk, {
        contents: prompt,
        preferLowThinking: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              currentStage: {
                type: Type.STRING,
                description:
                  'Tóm tắt giai đoạn hiện tại trong 1 dòng (VD: Đã kích hoạt trên Testnet & Testnet2 — Chưa ấn định block Mainnet)',
              },
              estimatedMainnetWindow: {
                type: Type.STRING,
                description: 'Khung thời gian dự đoán có căn cứ cho Mainnet hardfork FP8',
              },
              confidenceLabel: {
                type: Type.STRING,
                description: 'Mức độ tự tin ngắn gọn kèm yếu tố phụ thuộc chính',
              },
              testnetSummary: {
                type: Type.STRING,
                description:
                  '1-2 câu tóm tắt chính xác thông số kích hoạt testnet/testnet2 và trạng thái mainnet từ release notes',
              },
              executiveAnalysisVi: {
                type: Type.STRING,
                description:
                  'Đoạn phân tích chuyên sâu 3-4 câu giải thích cơ sở dự đoán dựa trên tốc độ code của dev pearl-research-labs',
              },
              completedMilestones: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '4-5 hạng mục FP8 dev đã merge/release kèm dẫn chứng cụ thể',
              },
              remainingBlockers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3-4 nút thắt bắt buộc phải xong trước khi ấn định ngày fork Mainnet',
              },
              minerPreparationVi: {
                type: Type.STRING,
                description: '2-3 câu lời khuyên thiết thực cho thợ đào GPU đang chạy trên Peryn',
              },
            },
            required: [
              'currentStage',
              'estimatedMainnetWindow',
              'confidenceLabel',
              'testnetSummary',
              'executiveAnalysisVi',
              'completedMilestones',
              'remainingBlockers',
              'minerPreparationVi',
            ],
          },
          systemInstruction:
            'Bạn là kỹ sư giao thức blockchain cấp cao chuyên đọc mã nguồn và commit của Pearl Research Labs. Mọi nhận định về thời điểm Hardfork FP8 phải bám sát 100% bằng chứng commit/release thực tế, không suy diễn vô căn cứ, trình bày bằng tiếng Việt sắc bén, dễ hiểu cho thợ đào.',
        },
      });
      parsed = parseJsonBlock<Fp8ParsedResult>(response.text);
    } catch (err) {
      console.warn('[fp8-forecast] Gemini temporarily unavailable, using live GitHub digest parser:', err);
    }

    const latestReleaseTitle = digest.evidence.find((e) => e.kind === 'release')?.title || 'v1.6.0';
    const hasMainnetScheduled =
      /mainnet activation height:\s*\d+/i.test(digest.releasesText) &&
      !/mainnet has no activation height/i.test(digest.releasesText);
    const testnetBlockMatch = digest.releasesText.match(/testnet block\s+(\d[\d,]*)/i);
    const testnet2BlockMatch = digest.releasesText.match(/testnet2 block\s+(\d[\d,]*)/i);
    const minerV4Pending = /version 4 support for the miner is planned for a later release/i.test(
      digest.releasesText
    );

    const fallbackCompleted: string[] = [
      `Đã phát hành ${latestReleaseTitle} bổ sung Certificate V4 (FP8), verifier và Python bindings (Fp8Prover/Fp8Verifier) vào node & SPV client.`,
      `Đã kích hoạt FP8 trên testnet${testnetBlockMatch ? ` (block #${testnetBlockMatch[1]})` : ''} và testnet2${testnet2BlockMatch ? ` (block #${testnet2BlockMatch[1]})` : ''}; đồng bộ xác thực tương thích ngược toàn bộ chuỗi mainnet V1–V3.`,
      'Tối ưu hóa bộ kiểm chứng Plonky2 một lượt Horner (PR #545) giúp giảm thời gian verify chứng chỉ xuống còn 4.7ms đơn luồng / 1.72ms đa luồng.',
      'Nâng cấp giao thức P2P lên v3, bổ sung Stratum pool mode (#536) và worker tách tiến trình ZK proving (#535) cho pearl-gateway.',
    ];

    const fallbackBlockers: string[] = [
      minerV4Pending
        ? 'Reference miner (vllm-miner & pearl-gateway) mới chỉ tạo được chứng chỉ V1–V3; dev xác nhận hỗ trợ V4 sẽ có trong một bản phát hành sau.'
        : 'Hoàn thiện và kiểm thử ổn định bộ tạo chứng chỉ V4 trên các phần mềm đào GPU phổ biến (N7Miner, pearl-miner, GlintMiner).',
      'Chưa có bản phát hành ấn định chiều cao block kích hoạt Mainnet (Mainnet hiện vẫn từ chối block V4 trước bước xác thực).',
      'Các pool đào (như Peryn) và miner bên thứ 3 cần tích hợp trường requiredcertversion: 4 & ancestorheaders từ getblocktemplate và nâng cấp đồng loạt trước giờ G.',
    ];

    const forecast: Fp8ForkForecast = {
      updatedAt: new Date().toISOString(),
      currentStage:
        parsed?.currentStage ||
        (hasMainnetScheduled
          ? 'Đã công bố mốc block kích hoạt FP8 trên Mainnet'
          : `FP8 (V4) đã chạy trên Testnet & Testnet2 (${latestReleaseTitle}) — Chưa ấn định block Mainnet`),
      estimatedMainnetWindow:
        parsed?.estimatedMainnetWindow ||
        'Dự kiến cuối tháng 12/2026 – giữa tháng 01/2027 (sau khi phát hành bản Miner V4)',
      confidenceLabel:
        parsed?.confidenceLabel || 'Trung bình · Phụ thuộc trực tiếp vào bản phát hành Miner V4',
      mainnetHeight,
      testnetSummary:
        parsed?.testnetSummary ||
        `Theo ghi chú ${latestReleaseTitle}, FP8 (Certificate V4) đã kích hoạt tại testnet block ${testnetBlockMatch?.[1] || '67,415'} và testnet2 block ${testnet2BlockMatch?.[1] || '150,283'}. Mainnet hiện chưa có chiều cao block kích hoạt và vẫn giữ nguyên luật đồng thuận V1–V3.`,
      executiveAnalysisVi:
        parsed?.executiveAnalysisVi ||
        `Đội ngũ pearl-research-labs vừa hoàn tất phần lõi đồng thuận, tối ưu verifier Plonky2 và kích hoạt FP8 trên cả hai mạng thử nghiệm trong ${latestReleaseTitle}. Tuy nhiên dev nêu rõ bộ miner tham chiếu (vllm-miner và pearl-gateway) chưa tạo được chứng chỉ V4 và sẽ ra mắt ở bản phát hành sau. Với nhịp độ merge ~1–2 tuần/bản cùng thời gian cho các pool như Peryn và N7Miner/pearl-miner cập nhật, mốc khả dĩ nhất để Mainnet fork lên FP8 là sau bản Miner V4 khoảng 3–6 tuần.`,
      completedMilestones:
        Array.isArray(parsed?.completedMilestones) && parsed.completedMilestones.length > 0
          ? parsed.completedMilestones.slice(0, 6).map(String)
          : fallbackCompleted,
      remainingBlockers:
        Array.isArray(parsed?.remainingBlockers) && parsed.remainingBlockers.length > 0
          ? parsed.remainingBlockers.slice(0, 5).map(String)
          : fallbackBlockers,
      minerPreparationVi:
        parsed?.minerPreparationVi ||
        'Hiện tại dàn đào trên Peryn vẫn vận hành bình thường theo luật V1–V3 và chưa cần đổi cấu hình gấp. Bạn nên theo dõi sát bản release tiếp theo của pearl-research-labs bổ sung Miner V4, đồng thời kiểm tra khả năng hỗ trợ tính toán FP8 phần cứng của dàn GPU (RTX 40/50 series có lợi thế lớn) và cập nhật sớm N7Miner/pearl-miner ngay khi dev công bố chiều cao block Mainnet.',
      evidence: digest.evidence,
    };

    fp8Cache = { data: forecast, fetchedAt: Date.now() };
    return forecast;
  })();

  if (!forceRefresh) inFlightFp8 = job;
  try {
    return await job;
  } finally {
    if (inFlightFp8 === job) inFlightFp8 = null;
  }
}

function buildChatPayload(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  liveContextSummary: string
) {
  // Build strictly alternating user -> model turns so Gemini never rejects malformed history
  const sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const m of history.slice(-14)) {
    if (!m || typeof m.content !== 'string' || !m.content.trim()) continue;
    const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    if (sanitizedHistory.length === 0 && role === 'model') continue;
    const prev = sanitizedHistory[sanitizedHistory.length - 1];
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${m.content.trim()}`.slice(0, 2000);
    } else {
      sanitizedHistory.push({
        role,
        parts: [{ text: m.content.trim().slice(0, 2000) }],
      });
    }
  }
  if (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1].role === 'user') {
    sanitizedHistory.pop();
  }

  const nowIso = new Date().toISOString();
  const contextSection = liveContextSummary.trim()
    ? `\n\nDỮ LIỆU TRỰC TIẾP HỆ THỐNG VỪA QUÉT (tính đến ${nowIso}):\n${liveContextSummary.slice(0, 3600)}`
    : '';

  const systemInstruction =
    'Bạn là Pearl Pulse AI Agent — chuyên gia theo dõi coin Pearl (PRL, Proof-of-Useful-Work / PearlHash) cho thợ đào Việt Nam. ' +
    'Dựa trực tiếp vào dữ liệu thực tế vừa quét được cung cấp bên dưới để trả lời chính xác, thực chiến bằng tiếng Việt rõ ràng. ' +
    'Bạn có thể dùng định dạng Markdown (tiêu đề, in đậm, gạch đầu dòng, bảng so sánh, khối lệnh) để trình bày dễ đọc. ' +
    'Nếu thông tin nằm ngoài dữ liệu hiện có, hãy nêu rõ phạm vi để tránh đoán mò. Luôn lưu ý an toàn ví và xác minh checksum khi cập nhật phần mềm miner.' +
    contextSection;

  const contents = [
    ...sanitizedHistory,
    {
      role: 'user' as const,
      parts: [{ text: userMessage.slice(0, 2500) }],
    },
  ];

  return { contents, systemInstruction };
}

export async function chatWithPearlAgent(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  liveContextSummary: string,
  options: { apiKey?: string; model?: string } = {}
): Promise<{ reply: string; modelUsed: string; sources: GroundingSource[] }> {
  const { ai, sdk, apiKey } = await getGeminiContext(options.apiKey);
  const { contents, systemInstruction } = buildChatPayload(
    userMessage,
    history,
    liveContextSummary
  );

  const { response, modelUsed } = await generateContentWithFallback(ai, sdk, {
    contents,
    requestedModel: options.model,
    preferLowThinking: true,
    apiKey,
    config: { systemInstruction },
  });

  return {
    reply:
      response.text?.trim() ||
      'Xin lỗi, Agent chưa nhận được phản hồi đầy đủ. Bạn hãy thử đặt lại câu hỏi.',
    modelUsed,
    sources: DEFAULT_CHAT_SOURCES,
  };
}

export async function streamChatWithPearlAgent(
  userMessage: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  liveContextSummary: string,
  options: {
    apiKey?: string;
    model?: string;
    signal?: AbortSignal;
    onChunk: (delta: string) => void;
  }
): Promise<{ reply: string; modelUsed: string; sources: GroundingSource[]; aborted: boolean }> {
  const { ai, sdk, apiKey } = await getGeminiContext(options.apiKey);
  const { contents, systemInstruction } = buildChatPayload(
    userMessage,
    history,
    liveContextSummary
  );
  const candidates = resolveCandidateModels(options.model);
  const tried = new Set<string>();
  let lastErr: unknown;
  let preferredErr: unknown;

  const tryStreamModels = async (models: string[]) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);

      if (options.signal?.aborted) {
        return { reply: '', modelUsed: model, sources: DEFAULT_CHAT_SOURCES, aborted: true };
      }

      let emittedAny = false;
      let fullText = '';
      const modelConfig = buildModelConfig(model, { systemInstruction }, sdk, true);

      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: modelConfig,
        });

        for await (const chunk of stream) {
          if (options.signal?.aborted) {
            return {
              reply: fullText.trim(),
              modelUsed: model,
              sources: DEFAULT_CHAT_SOURCES,
              aborted: true,
            };
          }
          const delta = chunk.text || '';
          if (delta) {
            emittedAny = true;
            fullText += delta;
            options.onChunk(delta);
          }
        }

        if (fullText.trim()) {
          return {
            reply: fullText.trim(),
            modelUsed: model,
            sources: DEFAULT_CHAT_SOURCES,
            aborted: false,
          };
        }
        lastErr = new Error('Model không trả về nội dung.');
      } catch (err) {
        lastErr = err;
        if (!preferredErr && !isNotFoundModelError(err)) {
          preferredErr = err;
        }
        const errPreview = err instanceof Error ? err.message.slice(0, 180) : String(err);
        console.warn(`[agent-chat-stream] model "${model}" failed:`, errPreview);

        if (options.signal?.aborted) {
          return {
            reply: fullText.trim(),
            modelUsed: model,
            sources: DEFAULT_CHAT_SOURCES,
            aborted: true,
          };
        }
        if (emittedAny) {
          throw err;
        }
        if (isNonFallbackFatalError(err) || !shouldTryFallbackModel(err)) {
          return null;
        }
      }
    }
    return null;
  };

  const firstPass = await tryStreamModels(candidates);
  if (firstPass) return firstPass;

  // Dynamic model discovery fallback: ask Google directly which models this API key supports
  if (!isNonFallbackFatalError(lastErr) && shouldTryFallbackModel(lastErr)) {
    try {
      const discovered = await discoverAvailableGeminiModels(apiKey);
      const freshModels = discovered.filter((m) => !tried.has(m)).slice(0, 4);
      if (freshModels.length > 0) {
        const secondPass = await tryStreamModels(freshModels);
        if (secondPass) return secondPass;
      }
    } catch (discErr) {
      console.warn(
        '[agent-chat-stream] model discovery failed:',
        discErr instanceof Error ? discErr.message.slice(0, 160) : String(discErr)
      );
    }
  }

  // Secondary fallback for Vertex AI Express Mode AQ.* keys if Gemini Developer API rejects the key
  if (isAqAuthKey(apiKey) && !options.signal?.aborted) {
    try {
      const vertexAi = new sdk.GoogleGenAI({ vertexai: true, apiKey });
      for (const vModel of VERTEX_EXPRESS_MODELS) {
        let emittedAny = false;
        let fullText = '';
        try {
          const stream = await vertexAi.models.generateContentStream({
            model: vModel,
            contents,
            config: { systemInstruction },
          });
          for await (const chunk of stream) {
            if (options.signal?.aborted) {
              return {
                reply: fullText.trim(),
                modelUsed: vModel,
                sources: DEFAULT_CHAT_SOURCES,
                aborted: true,
              };
            }
            const delta = chunk.text || '';
            if (delta) {
              emittedAny = true;
              fullText += delta;
              options.onChunk(delta);
            }
          }
          if (fullText.trim()) {
            return {
              reply: fullText.trim(),
              modelUsed: vModel,
              sources: DEFAULT_CHAT_SOURCES,
              aborted: false,
            };
          }
        } catch (vErr) {
          if (emittedAny) throw vErr;
        }
      }
    } catch {
      // Preserve primary Gemini Developer API error
    }
  }

  throw preferredErr || lastErr;
}
