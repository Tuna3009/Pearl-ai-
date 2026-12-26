import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMiningProfitability,
  classifyGithubUpdateSentiment,
  compareMiningVsAiRental,
  computeMedianRate,
  computePollBackoffMs,
  convertPrlToVndViaP2p,
  createFp8ScenarioAEntries,
  DEFAULT_PEARL_REPOS,
  DEFAULT_PERYN_ADDRESS,
  DEFAULT_ROI_PLANNER_CONFIG,
  estimatePerynDailyPrl,
  evaluatePriceAlerts,
  extractMatchedPearlKeywords,
  filterNewsItems,
  formatApiErrorVi,
  formatRelativeTimeVi,
  grainsToPrl,
  parseCloreMarketplace5070Ti,
  parseGateCandlesticks,
  parseGateSpotTicker,
  parseGithubAtomFeed,
  parseGoogleNewsRss,
  parseSwissquoteXauUsd,
  parseVastBundles5070Ti,
  sanitizeCachedSnapshot,
  sanitizeExternalUrl,
  simulateSixMonthRoiPlan,
  summarizeGithubSentiments,
  validateGithubRepoSlug,
  validatePearlAddress,
} from './pearlLogic';
import type { PriceAlertRule, XNewsItem } from '../types/pearl';

test('validateGithubRepoSlug accepts valid owner/repo and rejects unsafe inputs', () => {
  assert.deepEqual(validateGithubRepoSlug('  nicett/pearltools  '), {
    valid: true,
    normalized: 'nicett/pearltools',
  });
  assert.equal(validateGithubRepoSlug('pearl-research-labs/pearl').valid, true);
  assert.equal(validateGithubRepoSlug('').valid, false);
  assert.equal(validateGithubRepoSlug('https://github.com/nicett/pearltools').valid, false);
  assert.equal(validateGithubRepoSlug('../etc/passwd').valid, false);
  assert.equal(validateGithubRepoSlug('owner/repo/extra').valid, false);
  assert.equal(validateGithubRepoSlug('owner only').valid, false);
});

test('sanitizeExternalUrl allows http/https and blocks dangerous protocols', () => {
  assert.equal(sanitizeExternalUrl('https://github.com/pearl-research-labs/pearl'), 'https://github.com/pearl-research-labs/pearl');
  assert.equal(sanitizeExternalUrl('http://example.com/prl'), 'http://example.com/prl');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeExternalUrl('not-a-url'), '');
});

test('calculateMiningProfitability computes accurate revenue, power cost, net profit, and break-even price', () => {
  const result = calculateMiningProfitability(1.65, {
    rigName: '2x RTX 4090',
    dailyPrlYield: 10,
    powerWatts: 750,
    electricityCostVndPerKwh: 3000,
    poolFeePercent: 1,
    usdToVnd: 25000,
  });

  // Net PRL = 10 * 0.99 = 9.9
  assert.ok(Math.abs(result.netDailyPrl - 9.9) < 1e-6);
  // Daily revenue = 9.9 * 1.65 = 16.335 USD
  assert.ok(Math.abs(result.dailyRevenueUsd - 16.335) < 1e-6);
  // Daily kWh = 750 * 24 / 1000 = 18 kWh
  assert.equal(result.dailyPowerKwh, 18);
  // Daily power cost VND = 18 * 3000 = 54,000 VND = 2.16 USD
  assert.equal(result.dailyPowerCostVnd, 54000);
  assert.ok(Math.abs(result.dailyPowerCostUsd - 2.16) < 1e-6);
  // Net profit USD = 16.335 - 2.16 = 14.175 USD
  assert.ok(Math.abs(result.dailyNetProfitUsd - 14.175) < 1e-6);
  // Break-even price = 2.16 / 9.9 ≈ 0.21818 USD
  assert.ok(Math.abs(result.breakEvenPriceUsd - 2.16 / 9.9) < 1e-6);
});

test('evaluatePriceAlerts detects above and below triggers and ignores disabled alerts', () => {
  const rules: PriceAlertRule[] = [
    { id: '1', direction: 'above', targetUsd: 1.6, note: 'Chốt lời', enabled: true, createdAt: '2026-11-29T00:00:00Z' },
    { id: '2', direction: 'below', targetUsd: 1.5, note: 'Báo giảm', enabled: true, createdAt: '2026-11-29T00:00:00Z' },
    { id: '3', direction: 'above', targetUsd: 1.0, note: 'Tắt rồi', enabled: false, createdAt: '2026-11-29T00:00:00Z' },
  ];

  const triggeredHigh = evaluatePriceAlerts(1.66, rules);
  assert.deepEqual(triggeredHigh.map((r) => r.id), ['1']);

  const triggeredLow = evaluatePriceAlerts(1.42, rules);
  assert.deepEqual(triggeredLow.map((r) => r.id), ['2']);

  assert.deepEqual(evaluatePriceAlerts(null, rules), []);
});

test('filterNewsItems filters by category, sentiment, and keyword', () => {
  const sample: XNewsItem[] = [
    {
      id: 'a',
      headline: 'N7Miner phát hành bản tăng hashrate 12%',
      summary: 'Tối ưu nhân INT8 cho RTX 4090',
      authorOrHandle: '@N7Miner',
      publishedLabel: '2 giờ trước',
      sentiment: 'Tích cực',
      category: 'Cập nhật Miner',
      sourceUrl: 'https://x.com/n7miner',
      sourceTitle: 'X',
    },
    {
      id: 'b',
      headline: 'SafeTrade bảo trì ví nạp rút PRL',
      summary: 'Tạm ngưng rút 2 giờ để nâng cấp node',
      authorOrHandle: '@SafeTradeEx',
      publishedLabel: '4 giờ trước',
      sentiment: 'Cảnh báo',
      category: 'Giá & Sàn',
      sourceUrl: 'https://x.com/safetrade',
      sourceTitle: 'X',
    },
  ];

  assert.equal(filterNewsItems(sample, 'Tất cả', 'Tất cả', '').length, 2);
  assert.equal(filterNewsItems(sample, 'Cập nhật Miner', 'Tất cả', '').length, 1);
  assert.equal(filterNewsItems(sample, 'Tất cả', 'Cảnh báo', '').length, 1);
  assert.equal(filterNewsItems(sample, 'Tất cả', 'Tất cả', 'safetrade').length, 1);
  assert.equal(filterNewsItems(sample, 'Cập nhật Miner', 'Cảnh báo', '').length, 0);
});

test('formatRelativeTimeVi outputs Vietnamese relative timestamps', () => {
  const base = Date.parse('2026-11-29T12:00:00Z');
  assert.equal(formatRelativeTimeVi('2026-11-29T11:59:40Z', base), 'Vừa xong');
  assert.equal(formatRelativeTimeVi('2026-11-29T11:45:00Z', base), '15 phút trước');
  assert.equal(formatRelativeTimeVi('2026-11-29T09:00:00Z', base), '3 giờ trước');
  assert.equal(formatRelativeTimeVi('2026-11-27T12:00:00Z', base), '2 ngày trước');
});

test('parseGoogleNewsRss extracts items and blocks unsafe URLs', () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item>
      <title>Introducing PearlQuant for @prlnet &amp; FP8 mining - X</title>
      <link>https://news.google.com/rss/articles/abc123</link>
      <pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate>
      <source url="https://x.com">X</source>
    </item>
    <item>
      <title>Malicious link item</title>
      <link>javascript:alert(1)</link>
      <pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate>
    </item>
  </channel></rss>`;

  const parsed = parseGoogleNewsRss(xml, true);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Introducing PearlQuant for @prlnet & FP8 mining');
  assert.equal(parsed[0].isFromX, true);
  assert.equal(parsed[0].link, 'https://news.google.com/rss/articles/abc123');
});

test('formatApiErrorVi translates raw 429 JSON errors and Safari pattern errors into clean Vietnamese', () => {
  const msg = formatApiErrorVi(
    new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'),
    'Lỗi mặc định'
  );
  assert.ok(msg.includes('giới hạn'));
  assert.ok(!msg.includes('RESOURCE_EXHAUSTED'));

  const safariMsg = formatApiErrorVi(
    new SyntaxError('The string did not match the expected pattern.'),
    'AI Agent tạm gián đoạn.'
  );
  assert.equal(safariMsg, 'AI Agent tạm gián đoạn.');
});

test('validatePearlAddress parses raw prl1 addresses and app.peryn.ai URLs while rejecting unsafe URLs', () => {
  assert.deepEqual(validatePearlAddress(DEFAULT_PERYN_ADDRESS), {
    valid: true,
    address: DEFAULT_PERYN_ADDRESS,
  });
  assert.deepEqual(
    validatePearlAddress(`https://app.peryn.ai/address/${DEFAULT_PERYN_ADDRESS}`),
    {
      valid: true,
      address: DEFAULT_PERYN_ADDRESS,
    }
  );
  assert.equal(validatePearlAddress('https://evil.com/address/prl1abc').valid, false);
  assert.equal(validatePearlAddress('btc1invalidaddress').valid, false);
  assert.equal(validatePearlAddress('').valid, false);
});

test('grainsToPrl and estimatePerynDailyPrl compute accurate PRL amounts', () => {
  assert.ok(Math.abs(grainsToPrl('710678657') - 7.10678657) < 1e-6);
  assert.equal(grainsToPrl('0'), 0);
  const est = estimatePerynDailyPrl(745e12, 97.1e18, 2, 2131.36, 181);
  // Expect ~7.65 PRL/day at 745 TH/s out of 97.1 EH/s
  assert.ok(est > 6.5 && est < 8.5);
});

test('parseGithubAtomFeed parses release and commit entries cleanly', () => {
  const atom = `<?xml version="1.0"?><feed>
    <entry>
      <id>tag:github.com,2008:Repository/1214991373/v1.6.0</id>
      <updated>2026-11-29T14:14:27Z</updated>
      <link rel="alternate" href="https://github.com/pearl-research-labs/pearl/releases/tag/v1.6.0"/>
      <title>Release v1.6.0 - FP8 hardfork on test networks</title>
      <content type="html">&lt;p&gt;Mainnet has no activation height.&lt;/p&gt;</content>
    </entry>
  </feed>`;
  const entries = parseGithubAtomFeed(atom);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Release v1.6.0 - FP8 hardfork on test networks');
  assert.equal(entries[0].contentText, 'Mainnet has no activation height.');
});

test('computeMedianRate ignores outliers and computes clean P2P USDT/VND median', () => {
  assert.equal(computeMedianRate([26464, 26461, 26431, 999999, 100]), 26461);
  assert.equal(computeMedianRate([26460, 26470]), 26465);
  assert.equal(computeMedianRate([500, NaN, -1]), null);
});

test('convertPrlToVndViaP2p converts PRL via Gate USDT price and live P2P VND rate', () => {
  assert.equal(convertPrlToVndViaP2p(1, 1.6688, 26461), Math.round(1.6688 * 26461));
  assert.equal(convertPrlToVndViaP2p(7.5, 1.67, 26500), Math.round(7.5 * 1.67 * 26500));
  assert.equal(convertPrlToVndViaP2p(5, null, 26500), null);
});

test('parseGateCandlesticks parses Gate.io v4 spot candlestick rows into PricePoint array', () => {
  const rows = [
    ['1795955400', '11838.94', '1.6288', '1.6441', '1.6261', '1.6424', '7234.3', 'true'],
    ['1795956300', '12222.72', '1.6351', '1.6441', '1.6274', '1.6290', '7473.2', 'true'],
    ['1795957200', '15756.82', '1.6688', '1.6700', '1.6300', '1.6351', '9612.8', 'true'],
  ];
  const points = parseGateCandlesticks(rows, 20);
  assert.equal(points.length, 3);
  assert.equal(points[0].priceUsd, 1.6288);
  assert.equal(points[2].priceUsd, 1.6688);
  assert.equal(points[2].isLiveTick, true);
});

test('DEFAULT_PEARL_REPOS tracks only official pearl-research-labs repositories', () => {
  assert.ok(DEFAULT_PEARL_REPOS.length >= 2);
  for (const repo of DEFAULT_PEARL_REPOS) {
    assert.ok(repo.slug.startsWith('pearl-research-labs/'));
  }
});

test('classifyGithubUpdateSentiment and extractMatchedPearlKeywords classify Pearl dev commits accurately', () => {
  assert.equal(
    classifyGithubUpdateSentiment('perf(plonky2): restore single Horner pass in evaluate_polynomials'),
    'Tích cực'
  );
  assert.equal(
    classifyGithubUpdateSentiment('Release v1.6.0 - FP8 hardfork on test networks\nNot scheduled on mainnet yet'),
    'Tích cực'
  );
  assert.equal(
    classifyGithubUpdateSentiment('fix(consensus): prevent node panic on reorg (#541)'),
    'Tiêu cực'
  );
  assert.equal(
    classifyGithubUpdateSentiment('chore(chain): remove unused PrunedBlockDispatcher (#544)'),
    'Trung lập'
  );

  const kw = extractMatchedPearlKeywords(
    'feat(consensus): FP8 (V4) hardfork on mainnet/testnet',
    'pearl-research-labs/pearl'
  );
  assert.ok(kw.includes('#fp8'));
  assert.ok(kw.includes('#prl'));
  assert.ok(kw.includes('#pearl'));
  assert.ok(kw.includes('pearl'));

  const summary = summarizeGithubSentiments(['Tích cực', 'Tích cực', 'Trung lập', 'Tiêu cực']);
  assert.equal(summary.positive, 2);
  assert.equal(summary.neutral, 1);
  assert.equal(summary.negative, 1);
  assert.equal(summary.total, 4);
  assert.equal(summary.dominant, 'Tích cực');
});

test('parseCloreMarketplace5070Ti filters 4x RTX 5070 Ti and computes floor, median, and occupancy', () => {
  const sampleServers = [
    {
      id: 101,
      rented: false,
      reliability: 0.92,
      price: { usd: { on_demand_usd: 16.5, spot: 0 } },
      specs: { gpu: '4x NVIDIA GeForce RTX 5070 Ti', ram: 64, pcie_width: 16, net: { cc: 'DE' }, cpu: 'AMD EPYC' },
    },
    {
      id: 102,
      rented: true,
      reliability: 0.99,
      price: { usd: { on_demand_usd: 18.0, spot: 15.0 } },
      specs: { gpu: '4x NVIDIA GeForce RTX 5070 Ti', ram: 128, pcie_width: 16, net: { cc: 'US' }, cpu: 'Ryzen 9' },
    },
    {
      id: 103,
      rented: true,
      reliability: 0.95,
      price: { usd: { on_demand_usd: 4.0, spot: 0 } },
      specs: { gpu: '1x NVIDIA GeForce RTX 5070 Ti', ram: 32, pcie_width: 16, net: { cc: 'CZ' } },
    },
    {
      id: 104,
      rented: false,
      reliability: 0.95,
      price: { usd: { on_demand_usd: 30.0, spot: 0 } },
      specs: { gpu: '4x NVIDIA GeForce RTX 4090', ram: 128 },
    },
  ];

  const summary = parseCloreMarketplace5070Ti(sampleServers, 4);
  assert.equal(summary.totalMatchingRigs, 2);
  assert.equal(summary.rentedMatchingRigs, 1);
  assert.equal(summary.matchingOccupancyPercent, 50);
  assert.equal(summary.all5070TiTotalRigs, 3);
  assert.equal(summary.all5070TiRentedRigs, 2);
  assert.equal(summary.floorDailyUsd, 16.5);
  assert.equal(summary.medianDailyUsd, 17.25);
  assert.equal(summary.listings[0].id, 'clore-101');
});

test('parseVastBundles5070Ti converts hourly dph_base to daily USD and sorts ascending', () => {
  const offers = [
    {
      id: 201,
      gpu_name: 'RTX 5070 Ti',
      num_gpus: 4,
      dph_base: 1.25,
      min_bid: 0.9,
      verification: 'verified',
      reliability2: 0.991,
      geolocation: 'US',
      cpu_ram: 131072,
      inet_down: 1000,
      inet_up: 800,
      rented: false,
    },
    {
      id: 202,
      gpu_name: 'RTX 5070 Ti',
      num_gpus: 4,
      dph_base: 0.85,
      min_bid: 0.6,
      verification: 'verified',
      reliability2: 0.985,
      geolocation: 'CN',
      cpu_ram: 65536,
      inet_down: 500,
      inet_up: 500,
      rented: false,
    },
    {
      id: 203,
      gpu_name: 'RTX 5070 Ti',
      num_gpus: 1,
      dph_base: 0.2,
      rented: false,
    },
  ];

  const summary = parseVastBundles5070Ti(offers, 4);
  assert.equal(summary.totalMatchingRigs, 2);
  assert.equal(summary.floorHourlyUsd, 0.85);
  assert.equal(summary.floorDailyUsd, 20.4);
  assert.equal(summary.medianDailyUsd, 25.2);
  assert.equal(summary.listings[0].id, 'vast-202');
});

test('compareMiningVsAiRental picks highest net VND/day strategy across Pearl, Clore, and Vast', () => {
  // Scenario A: Low utilization (40%) makes steady 24/7 Pearl mining win
  const lowUtil = compareMiningVsAiRental({
    pearlDailyGrossUsd: 13.0,
    cloreDailyGrossUsd: 16.5,
    vastDailyGrossUsd: 19.6,
    usdToVnd: 26500,
    electricityCostVndPerKwh: 3100,
    miningPowerWatts: 1100,
    rentalPowerWatts: 900,
    cloreHostFeePercent: 10,
    vastHostFeePercent: 25,
    cloreUtilizationPercent: 40,
    vastUtilizationPercent: 40,
  });
  assert.equal(lowUtil.bestOptionId, 'pearl');
  assert.ok(lowUtil.pearl.netDailyVnd > lowUtil.clore.netDailyVnd);
  assert.ok(lowUtil.pearl.netDailyVnd > lowUtil.vast.netDailyVnd);

  // Scenario B: High utilization (95%) on Vast with $26/day makes Vast win
  const highUtil = compareMiningVsAiRental({
    pearlDailyGrossUsd: 13.0,
    cloreDailyGrossUsd: 16.5,
    vastDailyGrossUsd: 26.0,
    usdToVnd: 26500,
    electricityCostVndPerKwh: 3100,
    miningPowerWatts: 1100,
    rentalPowerWatts: 900,
    cloreHostFeePercent: 10,
    vastHostFeePercent: 25,
    cloreUtilizationPercent: 85,
    vastUtilizationPercent: 95,
  });
  assert.equal(highUtil.bestOptionId, 'vast');
  assert.ok(highUtil.leadOverSecondVndPerDay > 0);
});

test('sanitizeCachedSnapshot isolates malformed or schema-drifted localStorage slices safely', () => {
  const empty = sanitizeCachedSnapshot(null);
  assert.equal(empty.peryn, null);
  assert.equal(empty.price, null);

  const partial = sanitizeCachedSnapshot({
    peryn: { address: DEFAULT_PERYN_ADDRESS, estimatedDailyPrl: 'bad' }, // missing arrays + wrong type
    price: { priceUsd: 1.7, history: [{ time: '10:00', priceUsd: 1.7 }] }, // valid
    github: { repos: [{ slug: 'pearl-research-labs/pearl' }] }, // missing recentCommits array
    rental: { clore: { listings: [] }, vast: null }, // invalid vast
    fp8: { currentStage: 'Testnet', completedMilestones: [], remainingBlockers: [], evidence: [] }, // valid
    news: { items: [] }, // valid
    briefing: { headline: 'OK', recommendedSteps: ['Step 1'] }, // valid
  });

  assert.equal(partial.peryn, null);
  assert.equal(partial.price?.priceUsd, 1.7);
  assert.equal(partial.github, null);
  assert.equal(partial.rental, null);
  assert.equal(partial.fp8?.currentStage, 'Testnet');
  assert.equal(partial.news?.items.length, 0);
  assert.equal(partial.briefing?.headline, 'OK');
  assert.equal(partial.macro, null);
});

test('parseSwissquoteXauUsd and parseGateSpotTicker parse live BTC and XAU/USD feeds accurately', () => {
  const xau = parseSwissquoteXauUsd([
    {
      spreadProfilePrices: [
        { spreadProfile: 'prime', bid: 3661.5, ask: 3662.3 },
      ],
    },
  ]);
  assert.deepEqual(xau, { bid: 3661.5, ask: 3662.3, mid: 3661.9 });
  assert.equal(parseSwissquoteXauUsd([]), null);

  const btc = parseGateSpotTicker([
    { last: '59916.2', change_percentage: '1.08', high_24h: '60986.1', low_24h: '58252.6' },
  ]);
  assert.deepEqual(btc, {
    last: 59916.2,
    change24hPercent: 1.08,
    high24hUsd: 60986.1,
    low24hUsd: 58252.6,
  });
  assert.equal(parseGateSpotTicker([{ last: '0' }]), null);
});

test('computePollBackoffMs scales polling intervals smoothly on failures and caps at maxMs', () => {
  assert.equal(computePollBackoffMs(6000, 0, 30_000), 6000);
  assert.equal(computePollBackoffMs(6000, 1, 30_000), 9600);
  assert.equal(computePollBackoffMs(6000, 2, 30_000), 15360);
  assert.equal(computePollBackoffMs(6000, 5, 30_000), 30_000);
  assert.equal(computePollBackoffMs(6000, 99, 30_000), 30_000);
  assert.equal(computePollBackoffMs(6000, -3, 30_000), 6000);
});

test('simulateSixMonthRoiPlan computes live-price 6-month break-even and FP8 rolling compounding accurately', () => {
  // Live price mode (1945 TH/s, 2058W, $1.495, 26500 VND, 3800 VND/kWh, cash-only)
  const liveCash = simulateSixMonthRoiPlan(
    { ...DEFAULT_ROI_PLANNER_CONFIG, stopRule: '0' },
    1.495,
    26500
  );
  assert.equal(liveCash.startHashTh, 1945);
  assert.equal(liveCash.startWatts, 2058);
  assert.equal(liveCash.rows.length, 6);
  assert.equal(liveCash.addedCards, 0);
  assert.ok(liveCash.rows[0].netProfitVnd > 15_850_000 && liveCash.rows[0].netProfitVnd < 16_000_000);
  assert.ok(liveCash.elecBreakEvenPriceUsd > 0.37 && liveCash.elecBreakEvenPriceUsd < 0.41);

  // FP8 Scenario A unlimited daily rolling
  const fp8 = simulateSixMonthRoiPlan(
    {
      ...DEFAULT_ROI_PLANNER_CONFIG,
      stopRule: '99',
      compoundingMode: 'daily',
      months: createFp8ScenarioAEntries().map((m) =>
        m.month === 6 ? { ...m, useLivePrice: false, customPriceUsd: 2.2 } : m
      ),
    },
    1.495,
    26500
  );
  assert.equal(fp8.endCardCount, 56);
  assert.equal(fp8.addedCards, 46);
  assert.equal(fp8.totalWifeVnd, 105_000_000);
  assert.ok(fp8.minPriceForWifeUsd > 0.69 && fp8.minPriceForWifeUsd < 0.75);
});
