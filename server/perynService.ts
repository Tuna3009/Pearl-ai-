import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  PerynDayEarning,
  PerynMinerSnapshot,
  PerynPayoutItem,
  PerynWorkerItem,
} from '../src/types/pearl.ts';
import {
  DEFAULT_PERYN_ADDRESS,
  estimatePerynDailyPrl,
  grainsToPrl,
  sanitizeExternalUrl,
  validatePearlAddress,
} from '../src/utils/pearlLogic.ts';
import { drainResponseBody, setBoundedCache } from './httpClient.ts';

const PERYN_FRESH_TTL_MS = 25 * 1000; // Fresh for 25s
const PERYN_STALE_TTL_MS = 30 * 60 * 1000; // Serve stale instantly up to 30m while refreshing in background
const LIVE_POOL_TTL_MS = 60 * 1000; // Global network stats only need 60s refresh
const PERYN_DISK_CACHE_FILE = path.join(os.tmpdir(), 'pearl-pulse-peryn-cache.json');

const perynCache = new Map<string, { data: PerynMinerSnapshot; fetchedAt: number }>();
const inFlightPeryn = new Map<string, Promise<PerynMinerSnapshot>>();

// Hydrate last-known-good Peryn cache from tmp disk on server restart (best-effort)
try {
  if (fs.existsSync(PERYN_DISK_CACHE_FILE)) {
    const raw = JSON.parse(fs.readFileSync(PERYN_DISK_CACHE_FILE, 'utf8')) as Record<
      string,
      { data?: PerynMinerSnapshot; fetchedAt?: number }
    >;
    if (raw && typeof raw === 'object') {
      for (const [addr, entry] of Object.entries(raw)) {
        if (entry?.data?.address && typeof entry.fetchedAt === 'number') {
          perynCache.set(addr, { data: entry.data, fetchedAt: entry.fetchedAt });
        }
      }
    }
  }
} catch {
  // Ignore unreadable tmp cache
}

function persistPerynCacheToDisk() {
  try {
    const obj: Record<string, { data: PerynMinerSnapshot; fetchedAt: number }> = {};
    for (const [addr, entry] of perynCache.entries()) {
      obj[addr] = entry;
    }
    fs.writeFileSync(PERYN_DISK_CACHE_FILE, JSON.stringify(obj), 'utf8');
  } catch {
    // Best-effort tmp disk write only
  }
}

let livePoolCache: {
  networkHashrateHs: number | null;
  mainnetHeight: number | null;
  fetchedAt: number;
} | null = null;
let inFlightLivePool: Promise<{
  networkHashrateHs: number | null;
  mainnetHeight: number | null;
}> | null = null;

async function fetchJsonOnce(url: string, timeoutMs = 7000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://app.peryn.ai/',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/**
 * Retries transient Peryn 503/502/timeout responses automatically (Peryn's Caddy/backend
 * briefly returns HTTP 503 with Retry-After during pool cache rebuilds and recovers in 1-2s).
 */
async function fetchPerynWithRetry(
  url: string,
  maxAttempts = 4,
  timeoutMs = 7500
): Promise<Response> {
  let lastResponse: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let delayMs = attempt * 850;
    try {
      const res = await fetchJsonOnce(url, timeoutMs);
      if (res.ok || !isRetryableStatus(res.status) || attempt === maxAttempts) {
        return res;
      }
      lastResponse = res;
      const retryAfterSec = Number(res.headers.get('retry-after'));
      await drainResponseBody(res);
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
        delayMs = Math.min(2800, Math.max(900, Math.round(retryAfterSec * 250)));
      }
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) {
        throw err;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  if (lastResponse) return lastResponse;
  throw lastError || new Error('Không thể kết nối máy chủ Peryn.');
}

async function fetchLivePoolMeta(): Promise<{
  networkHashrateHs: number | null;
  mainnetHeight: number | null;
}> {
  const now = Date.now();
  if (livePoolCache && now - livePoolCache.fetchedAt < LIVE_POOL_TTL_MS) {
    return {
      networkHashrateHs: livePoolCache.networkHashrateHs,
      mainnetHeight: livePoolCache.mainnetHeight,
    };
  }
  if (inFlightLivePool) {
    return inFlightLivePool;
  }

  const job = (async () => {
    try {
      const res = await fetchPerynWithRetry('https://app.peryn.ai/api/pool/live', 2, 5000);
      if (res.ok) {
        const liveData = (await res.json()) as {
          networkStats?: { hashrate?: number; height?: number };
        };
        const networkHashrateHs =
          typeof liveData.networkStats?.hashrate === 'number'
            ? liveData.networkStats.hashrate
            : livePoolCache?.networkHashrateHs ?? null;
        const mainnetHeight =
          typeof liveData.networkStats?.height === 'number'
            ? liveData.networkStats.height
            : livePoolCache?.mainnetHeight ?? null;
        livePoolCache = { networkHashrateHs, mainnetHeight, fetchedAt: Date.now() };
        return { networkHashrateHs, mainnetHeight };
      }
      await drainResponseBody(res);
    } catch {
      // Optional live telemetry; preserve previous values
    }
    return {
      networkHashrateHs: livePoolCache?.networkHashrateHs ?? null,
      mainnetHeight: livePoolCache?.mainnetHeight ?? null,
    };
  })();

  inFlightLivePool = job;
  try {
    return await job;
  } finally {
    inFlightLivePool = null;
  }
}

async function fetchAndCachePeryn(
  address: string,
  cached?: { data: PerynMinerSnapshot; fetchedAt: number }
): Promise<PerynMinerSnapshot> {
  const existing = inFlightPeryn.get(address);
  if (existing) {
    return existing;
  }

  const job = (async () => {
    // Strictly fixed Peryn API host (SSRF-safe)
    const addressUrl = `https://app.peryn.ai/api/pool/address/${encodeURIComponent(address)}`;

    const [addrResult, liveMeta] = await Promise.all([
      fetchPerynWithRetry(addressUrl, 4, 7500).then(
        (res) => ({ ok: true as const, res }),
        (err) => ({ ok: false as const, err })
      ),
      fetchLivePoolMeta(),
    ]);

    if (!addrResult.ok || !addrResult.res.ok) {
      if (addrResult.ok) {
        await drainResponseBody(addrResult.res);
      }
      if (cached) {
        return cached.data;
      }
      const status = addrResult.ok ? addrResult.res.status : 'timeout';
      throw new Error(
        status === 404
          ? 'Không tìm thấy địa chỉ ví này trên pool Peryn.'
          : status === 503
            ? 'Pool Peryn đang tạm bảo trì hoặc bận (503). Hệ thống sẽ tự động thử lại sau ít giây.'
            : `Không thể lấy dữ liệu đào từ Peryn (mã lỗi: ${status}).`
      );
    }

    const addrData = (await addrResult.res.json()) as {
      address?: string;
      network?: string;
      hashrate?: { lastHour?: number; last24h?: number };
      shares?: { accepted24h?: number; rejected24h?: number };
      prl?: {
        owedGrains?: string;
        paidGrains?: string;
        ppsDayGrains?: string;
        minPayoutGrains?: string;
      };
      fpps?: { active?: boolean; feePct?: number; pplnsFeePct?: number };
      workers?: Array<{
        name?: string;
        online?: boolean;
        hashrate1h?: number;
        hashrate24h?: number;
        accepted24h?: number;
        lastShareAt?: string;
        credit?: { last24h?: { rejected?: number } };
      }>;
      payouts?: Array<{
        amountGrains?: string;
        status?: string;
        at?: string;
        txids?: Array<{ txid?: string; href?: string }>;
      }>;
      prlDays?: Array<{
        day?: string;
        predictedGrains?: string;
        actualGrains?: string;
      }>;
    };

    const { networkHashrateHs, mainnetHeight } = liveMeta;

    const hashrate1hHs = Number(addrData.hashrate?.lastHour || 0);
    const hashrate24hHs = Number(addrData.hashrate?.last24h || 0);
    const accepted24h = Number(addrData.shares?.accepted24h || 0);
    const rejected24h = Number(addrData.shares?.rejected24h || 0);
    const totalShares24h = accepted24h + rejected24h;
    const rejectRatePercent =
      totalShares24h > 0 ? Number(((rejected24h / totalShares24h) * 100).toFixed(2)) : 0;

    const isFpps = Boolean(addrData.fpps?.active);
    const feePct = isFpps
      ? Number(addrData.fpps?.feePct ?? 2)
      : Number(addrData.fpps?.pplnsFeePct ?? 1);
    const schemeLabel = isFpps ? `PPS+ ${feePct}%` : `PPLNS ${feePct}%`;

    const balancePrl = grainsToPrl(addrData.prl?.owedGrains);
    const paidTotalPrl = grainsToPrl(addrData.prl?.paidGrains);
    const credited24hPrl = grainsToPrl(addrData.prl?.ppsDayGrains);
    const minPayoutPrl = grainsToPrl(addrData.prl?.minPayoutGrains || '100000000');

    const estimatedFromHashrate = estimatePerynDailyPrl(
      hashrate24hHs || hashrate1hHs,
      networkHashrateHs,
      feePct
    );
    const estimatedDailyPrl =
      estimatedFromHashrate > 0 ? estimatedFromHashrate : credited24hPrl;

    const workers: PerynWorkerItem[] = (addrData.workers || []).map((w) => ({
      name: String(w.name || 'default'),
      online: Boolean(w.online),
      hashrate1hTh: Number((Number(w.hashrate1h || 0) / 1e12).toFixed(1)),
      hashrate24hTh: Number((Number(w.hashrate24h || 0) / 1e12).toFixed(1)),
      accepted24h: Number(w.accepted24h || 0),
      rejected24h: Number(w.credit?.last24h?.rejected || 0),
      lastShareAt: String(w.lastShareAt || ''),
    }));

    const recentPayouts: PerynPayoutItem[] = (addrData.payouts || []).slice(0, 6).map((p) => {
      const firstTx = p.txids?.[0];
      return {
        amountPrl: grainsToPrl(p.amountGrains),
        status: String(p.status || 'sent'),
        at: String(p.at || ''),
        txid: String(firstTx?.txid || ''),
        explorerUrl: sanitizeExternalUrl(firstTx?.href),
      };
    });

    const dailyHistory: PerynDayEarning[] = (addrData.prlDays || [])
      .map((d) => ({
        day: String(d.day || '').slice(0, 10),
        predictedPrl: grainsToPrl(d.predictedGrains),
        actualPrl: grainsToPrl(d.actualGrains),
      }))
      .filter((d) => d.day && (d.actualPrl > 0 || d.predictedPrl > 0))
      .slice(-7);

    const lastShareAt =
      workers
        .map((w) => w.lastShareAt)
        .filter(Boolean)
        .sort()
        .reverse()[0] || null;

    const snapshot: PerynMinerSnapshot = {
      address,
      poolUrl: `https://app.peryn.ai/address/${address}`,
      network: String(addrData.network || 'mainnet'),
      hashrate1hTh: Number((hashrate1hHs / 1e12).toFixed(1)),
      hashrate24hTh: Number((hashrate24hHs / 1e12).toFixed(1)),
      acceptedShares24h: accepted24h,
      rejectedShares24h: rejected24h,
      rejectRatePercent,
      onlineWorkers: workers.filter((w) => w.online).length,
      totalWorkers: workers.length,
      balancePrl: Number(balancePrl.toFixed(4)),
      paidTotalPrl: Number(paidTotalPrl.toFixed(4)),
      credited24hPrl: Number(credited24hPrl.toFixed(4)),
      estimatedDailyPrl: Number(estimatedDailyPrl.toFixed(4)),
      minPayoutPrl: Number(minPayoutPrl.toFixed(2)),
      feePct,
      schemeLabel,
      networkHashrateEh:
        networkHashrateHs && networkHashrateHs > 0
          ? Number((networkHashrateHs / 1e18).toFixed(2))
          : null,
      networkSharePercent:
        networkHashrateHs && networkHashrateHs > 0 && hashrate24hHs > 0
          ? Number(((hashrate24hHs / networkHashrateHs) * 100).toFixed(5))
          : null,
      mainnetHeight,
      lastShareAt,
      workers,
      recentPayouts,
      dailyHistory,
      updatedAt: new Date().toISOString(),
    };

    setBoundedCache(perynCache, address, { data: snapshot, fetchedAt: Date.now() }, 20);
    persistPerynCacheToDisk();
    return snapshot;
  })();

  inFlightPeryn.set(address, job);
  try {
    return await job;
  } finally {
    inFlightPeryn.delete(address);
  }
}

export async function fetchPerynMinerStats(
  rawAddress: string | undefined,
  forceRefresh = false
): Promise<PerynMinerSnapshot> {
  const check = validatePearlAddress(rawAddress || DEFAULT_PERYN_ADDRESS);
  if (!check.valid || !check.address) {
    throw new Error(check.error || 'Địa chỉ ví Pearl không hợp lệ.');
  }

  const address = check.address;
  const now = Date.now();
  const cached = perynCache.get(address);

  if (!forceRefresh && cached) {
    const age = now - cached.fetchedAt;
    if (age < PERYN_FRESH_TTL_MS) {
      return cached.data;
    }
    // Stale-while-revalidate: serve instantly and refresh silently in background!
    if (age < PERYN_STALE_TTL_MS) {
      void fetchAndCachePeryn(address, cached).catch(() => {});
      return cached.data;
    }
  }

  return fetchAndCachePeryn(address, cached);
}
