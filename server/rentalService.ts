import type { GpuRentalMarketSnapshot, RentalPlatformSummary } from '../src/types/pearl.ts';
import {
  CLORE_5070TI_MARKETPLACE_URL,
  parseCloreMarketplace5070Ti,
  parseVastBundles5070Ti,
  VAST_5070TI_MARKETPLACE_URL,
} from '../src/utils/pearlLogic.ts';
import { drainResponseBody } from './httpClient.ts';

const CLORE_API_URL = 'https://api.clore.ai/v1/marketplace';
const VAST_API_BASE = 'https://console.vast.ai/api/v0/bundles/';
const CACHE_TTL_MS = 5 * 60_000;

interface RentalCacheEntry {
  fetchedAt: number;
  data: GpuRentalMarketSnapshot;
}

const rentalCache = new Map<number, RentalCacheEntry>();

function buildErrorPlatformSummary(
  platform: 'clore' | 'vast',
  message: string
): RentalPlatformSummary {
  return {
    platform,
    name: platform === 'clore' ? 'Clore.ai' : 'Vast.ai',
    marketplaceUrl:
      platform === 'clore' ? CLORE_5070TI_MARKETPLACE_URL : VAST_5070TI_MARKETPLACE_URL,
    defaultHostFeePercent: platform === 'clore' ? 10 : 25,
    totalMatchingRigs: 0,
    rentedMatchingRigs: 0,
    availableMatchingRigs: 0,
    matchingOccupancyPercent: null,
    all5070TiTotalRigs: null,
    all5070TiRentedRigs: null,
    all5070TiOccupancyPercent: null,
    floorDailyUsd: null,
    medianDailyUsd: null,
    avgDailyUsd: null,
    floorHourlyUsd: null,
    medianHourlyUsd: null,
    listings: [],
    status: 'error',
    errorMessage: message,
  };
}

async function fetchClore5070Ti(targetGpuCount: number): Promise<RentalPlatformSummary> {
  try {
    const res = await fetch(CLORE_API_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PearlPulse/1.0',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      await drainResponseBody(res);
      return buildErrorPlatformSummary(
        'clore',
        `Clore.ai API phản hồi mã ${res.status}. Bạn có thể mở trực tiếp trang Clore.ai để kiểm tra.`
      );
    }

    const json = (await res.json()) as { servers?: unknown };
    return parseCloreMarketplace5070Ti(json?.servers, targetGpuCount);
  } catch (err) {
    console.error('[rentalService] Clore.ai fetch error:', err);
    return buildErrorPlatformSummary(
      'clore',
      'Tạm thời không kết nối được Clore.ai Marketplace. Vui lòng thử lại sau.'
    );
  }
}

async function fetchVast5070Ti(targetGpuCount: number): Promise<RentalPlatformSummary> {
  try {
    const queryObj = {
      rentable: { eq: true },
      num_gpus: { eq: targetGpuCount },
      gpu_name: { eq: 'RTX 5070 Ti' },
      order: [['dph_total', 'asc']],
      limit: 30,
    };

    const params = new URLSearchParams({ q: JSON.stringify(queryObj) });
    const res = await fetch(`${VAST_API_BASE}?${params.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PearlPulse/1.0',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      await drainResponseBody(res);
      return buildErrorPlatformSummary(
        'vast',
        `Vast.ai API phản hồi mã ${res.status}. Bạn có thể mở trực tiếp trang Vast.ai để kiểm tra.`
      );
    }

    const json = (await res.json()) as { offers?: unknown };
    return parseVastBundles5070Ti(json?.offers, targetGpuCount);
  } catch (err) {
    console.error('[rentalService] Vast.ai fetch error:', err);
    return buildErrorPlatformSummary(
      'vast',
      'Tạm thời không kết nối được Vast.ai Marketplace. Vui lòng thử lại sau.'
    );
  }
}

const inFlightRental = new Map<number, Promise<GpuRentalMarketSnapshot>>();
const STALE_TTL_MS = 20 * 60 * 1000;

async function refreshRentalSnapshot(
  gpuCount: number,
  previous?: RentalCacheEntry
): Promise<GpuRentalMarketSnapshot> {
  const existing = inFlightRental.get(gpuCount);
  if (existing) return existing;

  const job = (async () => {
    const [cloreRaw, vastRaw] = await Promise.all([
      fetchClore5070Ti(gpuCount),
      fetchVast5070Ti(gpuCount),
    ]);

    const clore =
      cloreRaw.status === 'error' && previous?.data.clore.status === 'live'
        ? previous.data.clore
        : cloreRaw;
    const vast =
      vastRaw.status === 'error' && previous?.data.vast.status === 'live'
        ? previous.data.vast
        : vastRaw;

    const snapshot: GpuRentalMarketSnapshot = {
      gpuModel: 'NVIDIA GeForce RTX 5070 Ti',
      gpuCount,
      updatedAt: new Date().toISOString(),
      clore,
      vast,
    };

    rentalCache.set(gpuCount, { fetchedAt: Date.now(), data: snapshot });
    return snapshot;
  })();

  inFlightRental.set(gpuCount, job);
  try {
    return await job;
  } finally {
    inFlightRental.delete(gpuCount);
  }
}

export async function fetchGpuRentalMarket(
  gpuCountInput = 4,
  force = false
): Promise<GpuRentalMarketSnapshot> {
  const gpuCount = Math.min(8, Math.max(1, Math.round(Number(gpuCountInput) || 4)));
  const cached = rentalCache.get(gpuCount);
  if (!force && cached) {
    const age = Date.now() - cached.fetchedAt;
    if (age < CACHE_TTL_MS) {
      return cached.data;
    }
    if (age < STALE_TTL_MS) {
      void refreshRentalSnapshot(gpuCount, cached).catch(() => {});
      return cached.data;
    }
  }

  return refreshRentalSnapshot(gpuCount, cached);
}
