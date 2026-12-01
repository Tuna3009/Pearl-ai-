import type {
  GateLiveTrade,
  MacroTickerSnapshot,
  P2pQuoteItem,
  P2pUsdtVndSnapshot,
  PearlPriceSnapshot,
  PricePoint,
} from '../src/types/pearl.ts';
import {
  computeMedianRate,
  convertPrlToVndViaP2p,
  parseGateCandlesticks,
  parseGateSpotTicker,
  parseSwissquoteXauUsd,
} from '../src/utils/pearlLogic.ts';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { drainResponseBody } from './httpClient.ts';

// Fixed allowlisted public market endpoints
const GATE_TICKER_URL = 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=PEARL_USDT';
const GATE_BTC_TICKER_URL = 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT';
const GATE_XAUT_TICKER_URL = 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=XAUT_USDT';
const SWISSQUOTE_XAU_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';
const GOLD_API_XAU_URL = 'https://api.gold-api.com/price/XAU';
const GATE_CANDLES_URL =
  'https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=PEARL_USDT&interval=15m&limit=96';
const GATE_TRADES_URL =
  'https://api.gateio.ws/api/v4/spot/trades?currency_pair=PEARL_USDT&limit=6';
const COINGECKO_COIN_URL =
  'https://api.coingecko.com/api/v3/coins/pearl-2?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false';

const BINANCE_P2P_URL = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
const OKX_P2P_SELL_USDT_URL =
  'https://www.okx.com/v3/c2c/tradingOrders/books?quoteCurrency=vnd&baseCurrency=usdt&side=buy&paymentMethod=all&userType=certified&showTrade=false&showFollow=false&showAlreadyTraded=false&isAbleFilter=false';
const OKX_P2P_BUY_USDT_URL =
  'https://www.okx.com/v3/c2c/tradingOrders/books?quoteCurrency=vnd&baseCurrency=usdt&side=sell&paymentMethod=all&userType=certified&showTrade=false&showFollow=false&showAlreadyTraded=false&isAbleFilter=false';
const BYBIT_P2P_URL = 'https://api2.bybit.com/fiat/otc/item/online';

const GATE_TRADE_URL = 'https://www.gate.com/trade/PEARL_USDT';
const GATE_P2P_URL = 'https://www.gate.com/p2p/sell/USDT-VND';

// Granular TTL caches for fast live ticks without upstream socket exhaustion
const TICKER_TTL_MS = 5 * 1000;
const CANDLES_TTL_MS = 45 * 1000;
const P2P_TTL_MS = 45 * 1000;
const MCAP_TTL_MS = 5 * 60 * 1000;
const MARKET_DISK_CACHE_FILE = path.join(os.tmpdir(), 'pearl-pulse-market-cache.json');

interface GateTickerParsed {
  last: number;
  highestBid: number | null;
  lowestAsk: number | null;
  change24hPercent: number | null;
  high24h: number | null;
  low24h: number | null;
  quoteVolumeUsdt: number | null;
  baseVolumePrl: number | null;
}

let cachedTicker: { data: GateTickerParsed; trades: GateLiveTrade[]; fetchedAt: number } | null =
  null;
let cachedCandles: { points: PricePoint[]; fetchedAt: number } | null = null;
let cachedP2p: { data: P2pUsdtVndSnapshot; fetchedAt: number } | null = null;
let cachedMeta: { marketCapUsd: number | null; totalVolumeUsd: number | null; fetchedAt: number } | null =
  null;
let lastFullSnapshot: PearlPriceSnapshot | null = null;
let inFlightP2p: Promise<P2pUsdtVndSnapshot> | null = null;
let inFlightTicker: Promise<{ ticker: GateTickerParsed; trades: GateLiveTrade[] }> | null = null;
const MACRO_TTL_MS = 5 * 1000;
let cachedMacro: { data: MacroTickerSnapshot; fetchedAt: number } | null = null;
let inFlightMacro: Promise<MacroTickerSnapshot> | null = null;

// Hydrate last-known-good price & macro snapshots from tmp disk on server restart (best-effort)
try {
  if (fs.existsSync(MARKET_DISK_CACHE_FILE)) {
    const raw = JSON.parse(fs.readFileSync(MARKET_DISK_CACHE_FILE, 'utf8')) as {
      price?: PearlPriceSnapshot | null;
      macro?: MacroTickerSnapshot | null;
    };
    if (raw?.price && typeof raw.price.priceUsd === 'number' && Array.isArray(raw.price.history)) {
      lastFullSnapshot = raw.price;
    }
    if (raw?.macro && raw.macro.btc && raw.macro.xau) {
      cachedMacro = { data: raw.macro, fetchedAt: 0 };
    }
  }
} catch {
  // Ignore unreadable tmp cache
}

let lastMarketDiskWriteAt = 0;
function persistMarketCacheToDisk() {
  const now = Date.now();
  if (now - lastMarketDiskWriteAt < 15_000) return;
  lastMarketDiskWriteAt = now;
  try {
    fs.writeFileSync(
      MARKET_DISK_CACHE_FILE,
      JSON.stringify({ price: lastFullSnapshot, macro: cachedMacro?.data ?? null }),
      'utf8'
    );
  } catch {
    // Best-effort tmp disk write only
  }
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 5500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function toFiniteNumber(val: unknown): number | null {
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function formatNowTimeLabel(): string {
  return new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

async function fetchBinanceP2pQuote(): Promise<P2pQuoteItem | null> {
  try {
    const [sellRes, buyRes] = await Promise.allSettled([
      fetchWithTimeout(BINANCE_P2P_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiat: 'VND',
          page: 1,
          rows: 5,
          tradeType: 'SELL',
          asset: 'USDT',
          publisherType: 'merchant',
          transAmount: 5000000,
        }),
      }),
      fetchWithTimeout(BINANCE_P2P_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fiat: 'VND',
          page: 1,
          rows: 5,
          tradeType: 'BUY',
          asset: 'USDT',
          publisherType: 'merchant',
          transAmount: 5000000,
        }),
      }),
    ]);

    let sellRate: number | null = null;
    let buyRate: number | null = null;
    let merchantName: string | undefined;

    if (sellRes.status === 'fulfilled' && sellRes.value.ok) {
      const json = (await sellRes.value.json()) as {
        data?: Array<{ adv?: { price?: string }; advertiser?: { nickName?: string } }>;
      };
      const prices = (json.data || []).map((x) => Number(x.adv?.price));
      sellRate = computeMedianRate(prices);
      merchantName = json.data?.[0]?.advertiser?.nickName;
    } else if (sellRes.status === 'fulfilled') {
      await drainResponseBody(sellRes.value);
    }

    if (buyRes.status === 'fulfilled' && buyRes.value.ok) {
      const json = (await buyRes.value.json()) as {
        data?: Array<{ adv?: { price?: string } }>;
      };
      const prices = (json.data || []).map((x) => Number(x.adv?.price));
      buyRate = computeMedianRate(prices);
    } else if (buyRes.status === 'fulfilled') {
      await drainResponseBody(buyRes.value);
    }

    if (!sellRate && !buyRate) return null;
    return {
      exchange: 'Binance P2P',
      sellUsdtVnd: sellRate,
      buyUsdtVnd: buyRate,
      merchantName,
    };
  } catch {
    return null;
  }
}

async function fetchOkxP2pQuote(): Promise<P2pQuoteItem | null> {
  try {
    const [sellRes, buyRes] = await Promise.allSettled([
      fetchWithTimeout(OKX_P2P_SELL_USDT_URL),
      fetchWithTimeout(OKX_P2P_BUY_USDT_URL),
    ]);

    let sellRate: number | null = null;
    let buyRate: number | null = null;
    let merchantName: string | undefined;

    if (sellRes.status === 'fulfilled' && sellRes.value.ok) {
      const json = (await sellRes.value.json()) as {
        data?: { buy?: Array<{ price?: string; nickName?: string }> };
      };
      const ads = (json.data?.buy || []).slice(0, 6);
      sellRate = computeMedianRate(ads.map((x) => Number(x.price)));
      merchantName = ads[0]?.nickName;
    } else if (sellRes.status === 'fulfilled') {
      await drainResponseBody(sellRes.value);
    }

    if (buyRes.status === 'fulfilled' && buyRes.value.ok) {
      const json = (await buyRes.value.json()) as {
        data?: { sell?: Array<{ price?: string }> };
      };
      const ads = (json.data?.sell || []).slice(0, 6);
      buyRate = computeMedianRate(ads.map((x) => Number(x.price)));
    } else if (buyRes.status === 'fulfilled') {
      await drainResponseBody(buyRes.value);
    }

    if (!sellRate && !buyRate) return null;
    return {
      exchange: 'OKX P2P',
      sellUsdtVnd: sellRate,
      buyUsdtVnd: buyRate,
      merchantName,
    };
  } catch {
    return null;
  }
}

async function fetchBybitP2pQuote(): Promise<P2pQuoteItem | null> {
  try {
    const [sellRes, buyRes] = await Promise.allSettled([
      fetchWithTimeout(BYBIT_P2P_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: '',
          tokenId: 'USDT',
          currencyId: 'VND',
          payment: [],
          side: '0',
          size: '5',
          page: '1',
          amount: '5000000',
        }),
      }),
      fetchWithTimeout(BYBIT_P2P_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: '',
          tokenId: 'USDT',
          currencyId: 'VND',
          payment: [],
          side: '1',
          size: '5',
          page: '1',
          amount: '5000000',
        }),
      }),
    ]);

    let sellRate: number | null = null;
    let buyRate: number | null = null;
    let merchantName: string | undefined;

    if (sellRes.status === 'fulfilled' && sellRes.value.ok) {
      const json = (await sellRes.value.json()) as {
        result?: { items?: Array<{ price?: string; nickName?: string }> };
      };
      const items = (json.result?.items || []).slice(0, 5);
      sellRate = computeMedianRate(items.map((x) => Number(x.price)));
      merchantName = items[0]?.nickName;
    } else if (sellRes.status === 'fulfilled') {
      await drainResponseBody(sellRes.value);
    }

    if (buyRes.status === 'fulfilled' && buyRes.value.ok) {
      const json = (await buyRes.value.json()) as {
        result?: { items?: Array<{ price?: string }> };
      };
      const items = (json.result?.items || []).slice(0, 5);
      buyRate = computeMedianRate(items.map((x) => Number(x.price)));
    } else if (buyRes.status === 'fulfilled') {
      await drainResponseBody(buyRes.value);
    }

    if (!sellRate && !buyRate) return null;
    return {
      exchange: 'Bybit P2P',
      sellUsdtVnd: sellRate,
      buyUsdtVnd: buyRate,
      merchantName,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches live Vietnamese P2P USDT/VND merchant orderbook rates (Bán USDT -> VND & Mua USDT)
 * aggregated across Binance P2P, OKX P2P, and Bybit P2P as live P2P cash-out benchmark for Gate.
 */
export async function fetchLiveP2pUsdtVnd(forceRefresh = false): Promise<P2pUsdtVndSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedP2p && now - cachedP2p.fetchedAt < P2P_TTL_MS) {
    return cachedP2p.data;
  }
  if (!forceRefresh && inFlightP2p) {
    return inFlightP2p;
  }

  const job = (async () => {
    const results = await Promise.all([
      fetchBinanceP2pQuote(),
      fetchOkxP2pQuote(),
      fetchBybitP2pQuote(),
    ]);

    const quotes = results.filter((q): q is P2pQuoteItem => q !== null);
    const sellMedian = computeMedianRate(
      quotes.map((q) => q.sellUsdtVnd).filter((v): v is number => v !== null)
    );
    const buyMedian = computeMedianRate(
      quotes.map((q) => q.buyUsdtVnd).filter((v): v is number => v !== null)
    );

    if (sellMedian !== null) {
      const names = quotes.map((q) => q.exchange.replace(' P2P', '')).join(' · ');
      const snap: P2pUsdtVndSnapshot = {
        sellUsdtVnd: sellMedian,
        buyUsdtVnd: buyMedian,
        sourceLabel: `P2P USDT/VND trực tiếp (${names}) · Tham chiếu xả Gate P2P`,
        gateP2pUrl: GATE_P2P_URL,
        quotes,
        updatedAt: new Date().toISOString(),
      };
      cachedP2p = { data: snap, fetchedAt: Date.now() };
      return snap;
    }

    if (cachedP2p) {
      return cachedP2p.data;
    }

    return {
      sellUsdtVnd: 26450,
      buyUsdtVnd: 26510,
      sourceLabel: 'Tỷ giá P2P USDT/VND dự phòng',
      gateP2pUrl: GATE_P2P_URL,
      quotes: [],
      updatedAt: new Date().toISOString(),
    };
  })();

  if (!forceRefresh) inFlightP2p = job;
  try {
    return await job;
  } finally {
    if (inFlightP2p === job) inFlightP2p = null;
  }
}

async function fetchGateLiveTickerAndTrades(
  forceRefresh = false
): Promise<{ ticker: GateTickerParsed; trades: GateLiveTrade[] }> {
  const now = Date.now();
  if (!forceRefresh && cachedTicker && now - cachedTicker.fetchedAt < TICKER_TTL_MS) {
    return { ticker: cachedTicker.data, trades: cachedTicker.trades };
  }
  if (!forceRefresh && inFlightTicker) {
    return inFlightTicker;
  }

  const job = (async () => {
    const [tickerRes, tradesRes] = await Promise.allSettled([
      fetchWithTimeout(GATE_TICKER_URL, {}, 5000),
      fetchWithTimeout(GATE_TRADES_URL, {}, 5000),
    ]);

    if (tickerRes.status !== 'fulfilled' || !tickerRes.value.ok) {
      if (tickerRes.status === 'fulfilled') await drainResponseBody(tickerRes.value);
      if (tradesRes.status === 'fulfilled') await drainResponseBody(tradesRes.value);
      if (cachedTicker) {
        return { ticker: cachedTicker.data, trades: cachedTicker.trades };
      }
      throw new Error('Không thể kết nối trực tiếp tới Gate.io Spot API (PEARL_USDT).');
    }

    const tickerArr = (await tickerRes.value.json()) as Array<Record<string, unknown>>;
    const row = Array.isArray(tickerArr) ? tickerArr[0] : null;
    const last = toFiniteNumber(row?.last);
    if (!row || last === null || last <= 0) {
      if (tradesRes.status === 'fulfilled') await drainResponseBody(tradesRes.value);
      if (cachedTicker) {
        return { ticker: cachedTicker.data, trades: cachedTicker.trades };
      }
      throw new Error('Dữ liệu giá PEARL_USDT từ Gate.io không hợp lệ.');
    }

    const parsedTicker: GateTickerParsed = {
      last,
      highestBid: toFiniteNumber(row.highest_bid),
      lowestAsk: toFiniteNumber(row.lowest_ask),
      change24hPercent: toFiniteNumber(row.change_percentage),
      high24h: toFiniteNumber(row.high_24h),
      low24h: toFiniteNumber(row.low_24h),
      quoteVolumeUsdt: toFiniteNumber(row.quote_volume),
      baseVolumePrl: toFiniteNumber(row.base_volume),
    };

    let trades: GateLiveTrade[] = cachedTicker?.trades || [];
    if (tradesRes.status === 'fulfilled' && tradesRes.value.ok) {
      try {
        const rawTrades = (await tradesRes.value.json()) as Array<Record<string, unknown>>;
        if (Array.isArray(rawTrades)) {
          trades = rawTrades
            .slice(0, 5)
            .map((t) => ({
              id: String(t.id || ''),
              side: String(t.side) === 'sell' ? ('sell' as const) : ('buy' as const),
              price: Number(t.price || 0),
              amount: Number(t.amount || 0),
              timestampMs: Math.round(Number(t.create_time_ms || Number(t.create_time || 0) * 1000)),
            }))
            .filter((t) => t.id && Number.isFinite(t.price) && t.price > 0);
        }
      } catch {
        // Keep previous cached trades on parse error
      }
    } else if (tradesRes.status === 'fulfilled') {
      await drainResponseBody(tradesRes.value);
    }

    cachedTicker = { data: parsedTicker, trades, fetchedAt: Date.now() };
    return { ticker: parsedTicker, trades };
  })();

  if (!forceRefresh) inFlightTicker = job;
  try {
    return await job;
  } finally {
    if (inFlightTicker === job) inFlightTicker = null;
  }
}

async function fetchGateCandles(forceRefresh = false): Promise<PricePoint[]> {
  const now = Date.now();
  if (!forceRefresh && cachedCandles && now - cachedCandles.fetchedAt < CANDLES_TTL_MS) {
    return cachedCandles.points;
  }

  try {
    const res = await fetchWithTimeout(GATE_CANDLES_URL, {}, 6000);
    if (res.ok) {
      const rows = (await res.json()) as unknown;
      const points = parseGateCandlesticks(rows, 28);
      if (points.length > 0) {
        cachedCandles = { points, fetchedAt: now };
        return points;
      }
    } else {
      await drainResponseBody(res);
    }
  } catch {
    // Fall back to cached candles
  }
  return cachedCandles?.points || [];
}

async function fetchMarketMeta(): Promise<{ marketCapUsd: number | null; totalVolumeUsd: number | null }> {
  const now = Date.now();
  if (cachedMeta && now - cachedMeta.fetchedAt < MCAP_TTL_MS) {
    return { marketCapUsd: cachedMeta.marketCapUsd, totalVolumeUsd: cachedMeta.totalVolumeUsd };
  }
  try {
    const res = await fetchWithTimeout(COINGECKO_COIN_URL, {}, 5000);
    if (res.ok) {
      const data = (await res.json()) as {
        market_data?: { market_cap?: { usd?: number }; total_volume?: { usd?: number } };
      };
      const marketCapUsd =
        typeof data.market_data?.market_cap?.usd === 'number'
          ? data.market_data.market_cap.usd
          : null;
      const totalVolumeUsd =
        typeof data.market_data?.total_volume?.usd === 'number'
          ? data.market_data.total_volume.usd
          : null;
      cachedMeta = { marketCapUsd, totalVolumeUsd, fetchedAt: now };
      return { marketCapUsd, totalVolumeUsd };
    } else {
      await drainResponseBody(res);
    }
  } catch {
    // Ignore optional market cap enrichment errors
  }
  return {
    marketCapUsd: cachedMeta?.marketCapUsd ?? null,
    totalVolumeUsd: cachedMeta?.totalVolumeUsd ?? null,
  };
}

function appendLiveTickToHistory(baseHistory: PricePoint[], livePrice: number): PricePoint[] {
  const label = formatNowTimeLabel();
  const nextPoint: PricePoint = {
    time: label,
    priceUsd: Number(livePrice.toFixed(4)),
    isLiveTick: true,
  };
  if (baseHistory.length === 0) return [nextPoint];
  const copy = [...baseHistory];
  if (copy[copy.length - 1].time === label) {
    copy[copy.length - 1] = nextPoint;
  } else {
    copy.push(nextPoint);
  }
  return copy.slice(-30);
}

let inFlightPrice: Promise<PearlPriceSnapshot> | null = null;

/**
 * Full live market snapshot from Gate.io Spot (PEARL_USDT) + 24h candlesticks + live P2P USDT/VND.
 * CoinGecko market-cap enrichment is fetched non-blockingly so Gate.io never waits on CoinGecko.
 */
export async function fetchLivePearlPrice(forceRefresh = false): Promise<PearlPriceSnapshot> {
  if (!forceRefresh && inFlightPrice) {
    return inFlightPrice;
  }

  // Trigger optional market cap refresh in background without delaying live Gate.io price
  if (!cachedMeta || Date.now() - cachedMeta.fetchedAt >= MCAP_TTL_MS) {
    void fetchMarketMeta().catch(() => {});
  }

  const job = (async () => {
    const [{ ticker, trades }, candles, p2p] = await Promise.all([
      fetchGateLiveTickerAndTrades(forceRefresh),
      fetchGateCandles(forceRefresh),
      fetchLiveP2pUsdtVnd(forceRefresh),
    ]);
    const meta = {
      marketCapUsd: cachedMeta?.marketCapUsd ?? null,
      totalVolumeUsd: cachedMeta?.totalVolumeUsd ?? null,
    };

    const priceUsd = ticker.last;
    const priceVnd = convertPrlToVndViaP2p(1, priceUsd, p2p.sellUsdtVnd);
    const change24h = ticker.change24hPercent;
    const history = appendLiveTickToHistory(candles, priceUsd);

  const trendText =
    change24h === null
      ? 'đang đi ngang'
      : change24h >= 3
        ? `tăng mạnh +${change24h.toFixed(2)}% trong 24 giờ`
        : change24h >= 0
          ? `tăng nhẹ +${change24h.toFixed(2)}% trong 24 giờ`
          : `điều chỉnh ${change24h.toFixed(2)}% trong 24 giờ`;

  const rangeText =
    ticker.low24h !== null && ticker.high24h !== null
      ? ` Biên độ 24h trên Gate.io: $${ticker.low24h.toFixed(4)} – $${ticker.high24h.toFixed(4)}.`
      : '';

  const snapshot: PearlPriceSnapshot = {
    symbol: 'PRL',
    name: 'Pearl (PoUW)',
    priceUsd,
    priceVnd,
    highestBidUsd: ticker.highestBid,
    lowestAskUsd: ticker.lowestAsk,
    gatePair: 'PEARL_USDT',
    gateTradeUrl: GATE_TRADE_URL,
    p2p,
    recentTrades: trades,
    change24hPercent: change24h,
    high24hUsd: ticker.high24h,
    low24hUsd: ticker.low24h,
    volume24hUsd: ticker.quoteVolumeUsdt ?? meta.totalVolumeUsd,
    marketCapUsd: meta.marketCapUsd,
    exchangeNote: 'Gate.io Spot (PEARL/USDT)',
    algorithm: 'PearlHash (PoUW / FP8-INT8 Tensor)',
    blockRewardPrl: 2132,
    blockTimeSec: 181,
    summaryVi: `Giá trực tiếp từ sàn Gate.io (PEARL/USDT) hiện ${trendText}.${rangeText} Quy đổi theo tỷ giá bán P2P ${p2p.sellUsdtVnd.toLocaleString('vi-VN')} ₫/USDT.`,
    sources: [
      { title: 'Gate.io Spot — PEARL/USDT', url: GATE_TRADE_URL },
      { title: 'Gate.io P2P — Bán USDT/VND', url: GATE_P2P_URL },
    ],
    history,
    updatedAt: new Date().toISOString(),
    dataQuality: 'gate-live',
  };

    lastFullSnapshot = snapshot;
    persistMarketCacheToDisk();
    return snapshot;
  })();

  if (!forceRefresh) {
    inFlightPrice = job;
  }
  try {
    return await job;
  } finally {
    if (inFlightPrice === job) {
      inFlightPrice = null;
    }
  }
}

/**
 * Ultra-fast continuous live tick endpoint (polled every ~6 seconds by the web client).
 * Refreshes Gate.io Spot PEARL_USDT ticker + latest trades + live P2P USDT/VND without extra overhead.
 * Always falls back cleanly to lastFullSnapshot if Gate.io briefly hiccups.
 */
export async function fetchGateLiveTick(): Promise<PearlPriceSnapshot> {
  if (!lastFullSnapshot) {
    return fetchLivePearlPrice(false);
  }

  try {
    const [{ ticker, trades }, p2p] = await Promise.all([
      fetchGateLiveTickerAndTrades(false),
      fetchLiveP2pUsdtVnd(false),
    ]);

    const priceUsd = ticker.last;
    const priceVnd = convertPrlToVndViaP2p(1, priceUsd, p2p.sellUsdtVnd);
    const history = appendLiveTickToHistory(
      cachedCandles?.points || lastFullSnapshot.history,
      priceUsd
    );

    const next: PearlPriceSnapshot = {
      ...lastFullSnapshot,
      priceUsd,
      priceVnd,
      highestBidUsd: ticker.highestBid,
      lowestAskUsd: ticker.lowestAsk,
      change24hPercent: ticker.change24hPercent,
      high24hUsd: ticker.high24h,
      low24hUsd: ticker.low24h,
      volume24hUsd: ticker.quoteVolumeUsdt ?? lastFullSnapshot.volume24hUsd,
      p2p,
      recentTrades: trades,
      history,
      updatedAt: new Date().toISOString(),
      dataQuality: 'gate-live',
    };

    lastFullSnapshot = next;
    persistMarketCacheToDisk();
    return next;
  } catch {
    return lastFullSnapshot;
  }
}

/**
 * Fetches live BTC/USD (Gate.io BTC_USDT) and Spot Gold XAU/USD (Swissquote interbank Spot +
 * Gate.io XAUT_USDT 24h change/fallback + Gold-API fallback) for the sticky top ticker bar.
 */
export async function fetchMacroBtcXauTicker(
  forceRefresh = false
): Promise<MacroTickerSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedMacro && now - cachedMacro.fetchedAt < MACRO_TTL_MS) {
    return cachedMacro.data;
  }
  if (!forceRefresh && inFlightMacro) {
    return inFlightMacro;
  }

  const job = (async (): Promise<MacroTickerSnapshot> => {
    const [btcRes, swissRes, xautRes] = await Promise.allSettled([
      fetchWithTimeout(GATE_BTC_TICKER_URL, {}, 4500),
      fetchWithTimeout(SWISSQUOTE_XAU_URL, {}, 4500),
      fetchWithTimeout(GATE_XAUT_TICKER_URL, {}, 4500),
    ]);

    let btcParsed: ReturnType<typeof parseGateSpotTicker> = null;
    if (btcRes.status === 'fulfilled' && btcRes.value.ok) {
      try {
        btcParsed = parseGateSpotTicker(await btcRes.value.json());
      } catch {
        btcParsed = null;
      }
    } else if (btcRes.status === 'fulfilled') {
      await drainResponseBody(btcRes.value);
    }

    let swissXau: ReturnType<typeof parseSwissquoteXauUsd> = null;
    if (swissRes.status === 'fulfilled' && swissRes.value.ok) {
      try {
        swissXau = parseSwissquoteXauUsd(await swissRes.value.json());
      } catch {
        swissXau = null;
      }
    } else if (swissRes.status === 'fulfilled') {
      await drainResponseBody(swissRes.value);
    }

    let xautParsed: ReturnType<typeof parseGateSpotTicker> = null;
    if (xautRes.status === 'fulfilled' && xautRes.value.ok) {
      try {
        xautParsed = parseGateSpotTicker(await xautRes.value.json());
      } catch {
        xautParsed = null;
      }
    } else if (xautRes.status === 'fulfilled') {
      await drainResponseBody(xautRes.value);
    }

    // Secondary fallback for XAU/USD if both Swissquote and XAUT are momentarily unavailable
    let goldApiPrice: number | null = null;
    if (!swissXau && !xautParsed) {
      try {
        const gRes = await fetchWithTimeout(GOLD_API_XAU_URL, {}, 4500);
        if (gRes.ok) {
          const gJson = (await gRes.json()) as { price?: unknown };
          const p = toFiniteNumber(gJson?.price);
          if (p && p > 500) goldApiPrice = Number(p.toFixed(2));
        } else {
          await drainResponseBody(gRes);
        }
      } catch {
        goldApiPrice = null;
      }
    }

    const prev = cachedMacro?.data;

    const btcPrice = btcParsed?.last ?? prev?.btc.priceUsd ?? null;
    const xauPrice = swissXau?.mid ?? xautParsed?.last ?? goldApiPrice ?? prev?.xau.priceUsd ?? null;
    const xauSource = swissXau
      ? 'Spot XAU/USD'
      : xautParsed
        ? 'XAUT Spot'
        : goldApiPrice
          ? 'Gold Spot'
          : prev?.xau.sourceLabel || 'Spot XAU/USD';

    const snapshot: MacroTickerSnapshot = {
      btc: {
        symbol: 'BTC/USD',
        label: 'Bitcoin',
        priceUsd: btcPrice,
        change24hPercent: btcParsed?.change24hPercent ?? prev?.btc.change24hPercent ?? null,
        high24hUsd: btcParsed?.high24hUsd ?? prev?.btc.high24hUsd ?? null,
        low24hUsd: btcParsed?.low24hUsd ?? prev?.btc.low24hUsd ?? null,
        sourceLabel: 'Gate Spot',
        externalUrl: 'https://www.gate.com/trade/BTC_USDT',
      },
      xau: {
        symbol: 'XAU/USD',
        label: 'Vàng thế giới',
        priceUsd: xauPrice,
        change24hPercent: xautParsed?.change24hPercent ?? prev?.xau.change24hPercent ?? null,
        high24hUsd: xautParsed?.high24hUsd ?? prev?.xau.high24hUsd ?? null,
        low24hUsd: xautParsed?.low24hUsd ?? prev?.xau.low24hUsd ?? null,
        sourceLabel: xauSource,
        externalUrl: 'https://www.tradingview.com/symbols/XAUUSD/',
      },
      updatedAt: new Date().toISOString(),
    };

    if (snapshot.btc.priceUsd !== null || snapshot.xau.priceUsd !== null) {
      cachedMacro = { data: snapshot, fetchedAt: Date.now() };
      persistMarketCacheToDisk();
    }
    return snapshot;
  })();

  if (!forceRefresh) inFlightMacro = job;
  try {
    return await job;
  } finally {
    if (inFlightMacro === job) inFlightMacro = null;
  }
}
