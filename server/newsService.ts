import type {
  GroundingSource,
  NewsCategory,
  NewsSentiment,
  XNewsFeedResponse,
  XNewsItem,
} from '../src/types/pearl.ts';
import { formatRelativeTimeVi, parseGoogleNewsRss, type RawRssItem } from '../src/utils/pearlLogic.ts';
import { translateAndClassifyNewsWithGemini } from './gemini.ts';
import { drainResponseBody } from './httpClient.ts';

const X_PEARL_RSS_URL =
  'https://news.google.com/rss/search?q=site:x.com+%28prlnet+OR+%22%23pearl%22+OR+%22%23prl%22+OR+pearlcoin+OR+%22%23fp8%22+OR+PearlHash+OR+pearlresearch%29&hl=en-US&gl=US&ceid=US:en';

const CRYPTO_PEARL_RSS_URL =
  'https://news.google.com/rss/search?q=%28prlnet+OR+pearlcoin+OR+pearlresearch+OR+PearlHash+OR+%22Pearl+mining%22+OR+%22FP8+mining%22%29+crypto&hl=en-US&gl=US&ceid=US:en';

const CACHE_TTL_MS = 10 * 60 * 1000;
let cachedNews: { data: XNewsFeedResponse; fetchedAt: number } | null = null;
let inFlightNews: Promise<XNewsFeedResponse> | null = null;

async function fetchRss(url: string, isX: boolean): Promise<RawRssItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml',
        'User-Agent': 'PearlPulse-MinerAgent/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      await drainResponseBody(res);
      return [];
    }
    const xml = await res.text();
    return parseGoogleNewsRss(xml, isX);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function isRelevantPearlItem(item: RawRssItem): boolean {
  const lower = item.title.toLowerCase();
  // Filter out unrelated meme coins or generic price ticker stub pages
  if (lower.includes('tom pearl') || lower.includes('girl with a pearl')) return false;
  if (lower.includes('live price, marketcap and chart') || lower.includes('price today')) {
    return false;
  }
  return (
    lower.includes('pearl') ||
    lower.includes('prl') ||
    lower.includes('prlnet') ||
    lower.includes('fp8') ||
    lower.includes('mining') ||
    lower.includes('inference')
  );
}

function classifyFallback(item: RawRssItem): {
  category: NewsCategory;
  sentiment: NewsSentiment;
} {
  const lower = item.title.toLowerCase();
  let category: NewsCategory = item.isFromX ? 'Cộng đồng X' : 'Giá & Sàn';
  if (lower.includes('miner') || lower.includes('mining') || lower.includes('fp8') || lower.includes('gpu')) {
    category = 'Cập nhật Miner';
  } else if (lower.includes('quant') || lower.includes('inference') || lower.includes('research') || lower.includes('node')) {
    category = 'Phát triển Core';
  } else if (lower.includes('price') || lower.includes('surge') || lower.includes('exchange') || lower.includes('bitcoin')) {
    category = 'Giá & Sàn';
  }

  let sentiment: NewsSentiment = 'Trung lập';
  if (lower.includes('surge') || lower.includes('partnership') || lower.includes('milestone') || lower.includes('exciting') || lower.includes('faster')) {
    sentiment = 'Tích cực';
  } else if (lower.includes('warning') || lower.includes('risk') || lower.includes('slowdown') || lower.includes('drop')) {
    sentiment = 'Cảnh báo';
  }

  return { category, sentiment };
}

export async function fetchLivePearlXNews(forceRefresh = false): Promise<XNewsFeedResponse> {
  const now = Date.now();
  if (!forceRefresh && cachedNews && now - cachedNews.fetchedAt < CACHE_TTL_MS) {
    return cachedNews.data;
  }
  if (!forceRefresh && inFlightNews) {
    return inFlightNews;
  }

  const job = (async (): Promise<XNewsFeedResponse> => {

  const [xItems, cryptoItems] = await Promise.all([
    fetchRss(X_PEARL_RSS_URL, true),
    fetchRss(CRYPTO_PEARL_RSS_URL, false),
  ]);

  const seenTitles = new Set<string>();
  const combined: RawRssItem[] = [];

  for (const item of [...xItems, ...cryptoItems]) {
    if (!isRelevantPearlItem(item)) continue;
    const key = item.title.toLowerCase().slice(0, 60);
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    combined.push(item);
    if (combined.length >= 10) break;
  }

  const sources: GroundingSource[] = [
    { title: 'X chính thức (@prlnet)', url: 'https://x.com/prlnet' },
    ...combined.slice(0, 6).map((c) => ({
      title: c.source,
      url: c.link,
    })),
  ];

  // Try Gemini 4 Hydrogen (plain generation, no limited search tool!) to translate & analyze in Vietnamese
  let enriched: { summaryVi: string; items: XNewsItem[] } | null = null;
  if (combined.length > 0) {
    try {
      enriched = await translateAndClassifyNewsWithGemini(combined);
    } catch {
      enriched = null;
    }
  }

  const finalItems: XNewsItem[] =
    enriched && enriched.items.length > 0
      ? enriched.items
      : combined.map((raw, idx) => {
          const { category, sentiment } = classifyFallback(raw);
          const pubLabel = raw.pubDate ? formatRelativeTimeVi(raw.pubDate) : 'Gần đây';
          return {
            id: `rss-${now}-${idx}`,
            headline: raw.title.slice(0, 120),
            summary: `Tin được trích xuất trực tiếp từ ${raw.source}. Nhấn "Mở nguồn" để xem nội dung đầy đủ bài đăng gốc.`,
            authorOrHandle: raw.isFromX ? '@prlnet / X' : raw.source,
            publishedLabel: pubLabel,
            sentiment,
            category,
            sourceUrl: raw.link,
            sourceTitle: raw.source,
          };
        });

  const feed: XNewsFeedResponse = {
    updatedAt: new Date().toISOString(),
    items: finalItems,
    sources,
    summaryVi:
      enriched?.summaryVi ||
      `Đã tổng hợp ${finalItems.length} bài đăng trên X (@prlnet) và tin tức mới nhất về hệ sinh thái đào Pearl (PRL).`,
  };

  cachedNews = { data: feed, fetchedAt: Date.now() };
  return feed;
  })();

  if (!forceRefresh) inFlightNews = job;
  try {
    return await job;
  } finally {
    if (inFlightNews === job) inFlightNews = null;
  }
}
