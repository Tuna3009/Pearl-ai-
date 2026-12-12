export type NavSection = 'overview' | 'roi' | 'rental' | 'github' | 'news' | 'agent' | 'calculator';

export interface GroundingSource {
  title: string;
  url: string;
}

export type DevSentiment = 'Tích cực' | 'Trung lập' | 'Tiêu cực';

export interface GithubCommitItem {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
  sentiment?: DevSentiment;
  matchedKeywords?: string[];
}

export interface GithubReleaseItem {
  tagName: string;
  name: string;
  publishedAt: string;
  url: string;
  notesPreview: string;
  sentiment?: DevSentiment;
  matchedKeywords?: string[];
}

export interface GithubRepoSnapshot {
  slug: string;
  label: string;
  category: 'Core Node' | 'Miner' | 'Công cụ';
  description: string;
  stars: number;
  forks: number;
  openIssues: number;
  defaultBranch: string;
  pushedAt: string;
  htmlUrl: string;
  latestRelease: GithubReleaseItem | null;
  recentCommits: GithubCommitItem[];
  status: 'live' | 'cached' | 'error';
  errorMessage?: string;
}

export interface GithubSentimentSummary {
  positive: number;
  neutral: number;
  negative: number;
  total: number;
  dominant: DevSentiment;
  summaryVi: string;
  activeKeywords: string[];
}

export interface GithubFeedResponse {
  updatedAt: string;
  rateLimited: boolean;
  repos: GithubRepoSnapshot[];
  sentimentSummary?: GithubSentimentSummary;
}

export interface PricePoint {
  time: string;
  priceUsd: number;
  isLiveTick?: boolean;
}

export interface P2pQuoteItem {
  exchange: string;
  sellUsdtVnd: number | null;
  buyUsdtVnd: number | null;
  merchantName?: string;
}

export interface P2pUsdtVndSnapshot {
  sellUsdtVnd: number;
  buyUsdtVnd: number | null;
  sourceLabel: string;
  gateP2pUrl: string;
  quotes: P2pQuoteItem[];
  updatedAt: string;
}

export interface GateLiveTrade {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  amount: number;
  timestampMs: number;
}

export interface PearlPriceSnapshot {
  symbol: string;
  name: string;
  priceUsd: number | null;
  priceVnd: number | null;
  highestBidUsd?: number | null;
  lowestAskUsd?: number | null;
  gatePair?: string;
  gateTradeUrl?: string;
  p2p?: P2pUsdtVndSnapshot | null;
  recentTrades?: GateLiveTrade[];
  change24hPercent: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  exchangeNote: string;
  algorithm: string;
  blockRewardPrl: number;
  blockTimeSec: number;
  summaryVi: string;
  sources: GroundingSource[];
  history: PricePoint[];
  updatedAt: string;
  dataQuality: 'gate-live' | 'live-search' | 'coingecko' | 'unavailable';
  errorMessage?: string;
}

export interface MacroAssetQuote {
  symbol: 'BTC/USD' | 'XAU/USD';
  label: string;
  priceUsd: number | null;
  change24hPercent: number | null;
  high24hUsd: number | null;
  low24hUsd: number | null;
  sourceLabel: string;
  externalUrl: string;
}

export interface MacroTickerSnapshot {
  btc: MacroAssetQuote;
  xau: MacroAssetQuote;
  updatedAt: string;
}

export type NewsSentiment = 'Tích cực' | 'Trung lập' | 'Cảnh báo';
export type NewsCategory = 'Cập nhật Miner' | 'Giá & Sàn' | 'Phát triển Core' | 'Cộng đồng X';

export interface XNewsItem {
  id: string;
  headline: string;
  summary: string;
  authorOrHandle: string;
  publishedLabel: string;
  sentiment: NewsSentiment;
  category: NewsCategory;
  sourceUrl: string;
  sourceTitle: string;
}

export interface XNewsFeedResponse {
  updatedAt: string;
  items: XNewsItem[];
  sources: GroundingSource[];
  summaryVi: string;
  errorMessage?: string;
}

export interface AgentBriefing {
  updatedAt: string;
  headline: string;
  minerAction: 'Nên cập nhật ngay' | 'Theo dõi sát' | 'Vận hành ổn định';
  executiveSummary: string;
  githubHighlights: string[];
  marketHighlights: string[];
  xSentimentHighlights: string[];
  recommendedSteps: string[];
  sources: GroundingSource[];
  errorMessage?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  sources?: GroundingSource[];
  isError?: boolean;
  modelUsed?: string;
}

export interface AgentModelOption {
  id: string;
  label: string;
  description: string;
}

export interface AgentConfigStatus {
  hasServerKey: boolean;
  defaultModel: string;
  models: AgentModelOption[];
}

export interface MiningRigConfig {
  rigName: string;
  dailyPrlYield: number;
  powerWatts: number;
  electricityCostVndPerKwh: number;
  poolFeePercent: number;
  usdToVnd: number;
}

export interface MiningProfitResult {
  netDailyPrl: number;
  dailyRevenueUsd: number;
  dailyRevenueVnd: number;
  dailyPowerKwh: number;
  dailyPowerCostVnd: number;
  dailyPowerCostUsd: number;
  dailyNetProfitUsd: number;
  dailyNetProfitVnd: number;
  monthlyNetProfitUsd: number;
  monthlyNetProfitVnd: number;
  breakEvenPriceUsd: number;
  profitMarginPercent: number;
}

export interface PriceAlertRule {
  id: string;
  direction: 'above' | 'below';
  targetUsd: number;
  note: string;
  enabled: boolean;
  createdAt: string;
}

export interface ScanLogEntry {
  id: string;
  timestamp: string;
  kind: 'scan' | 'alert' | 'github' | 'error';
  message: string;
}

export interface PerynWorkerItem {
  name: string;
  online: boolean;
  hashrate1hTh: number;
  hashrate24hTh: number;
  accepted24h: number;
  rejected24h: number;
  lastShareAt: string;
}

export interface PerynPayoutItem {
  amountPrl: number;
  status: string;
  at: string;
  txid: string;
  explorerUrl: string;
}

export interface PerynDayEarning {
  day: string;
  predictedPrl: number;
  actualPrl: number;
}

export interface PerynMinerSnapshot {
  address: string;
  poolUrl: string;
  network: string;
  hashrate1hTh: number;
  hashrate24hTh: number;
  acceptedShares24h: number;
  rejectedShares24h: number;
  rejectRatePercent: number;
  onlineWorkers: number;
  totalWorkers: number;
  balancePrl: number;
  paidTotalPrl: number;
  credited24hPrl: number;
  estimatedDailyPrl: number;
  minPayoutPrl: number;
  feePct: number;
  schemeLabel: string;
  networkHashrateEh: number | null;
  networkSharePercent: number | null;
  mainnetHeight: number | null;
  lastShareAt: string | null;
  workers: PerynWorkerItem[];
  recentPayouts: PerynPayoutItem[];
  dailyHistory: PerynDayEarning[];
  updatedAt: string;
}

export interface Fp8EvidenceItem {
  title: string;
  date: string;
  repo: string;
  url: string;
  kind: 'release' | 'commit';
}

export interface Fp8ForkForecast {
  updatedAt: string;
  currentStage: string;
  estimatedMainnetWindow: string;
  confidenceLabel: string;
  mainnetHeight: number | null;
  testnetSummary: string;
  executiveAnalysisVi: string;
  completedMilestones: string[];
  remainingBlockers: string[];
  minerPreparationVi: string;
  evidence: Fp8EvidenceItem[];
}

export type RentalPlatformId = 'clore' | 'vast';

export interface GpuRentalListing {
  id: string;
  platform: RentalPlatformId;
  gpuLabel: string;
  gpuCount: number;
  dailyUsdGross: number;
  hourlyUsdGross: number;
  spotDailyUsd: number | null;
  rented: boolean;
  verified: boolean;
  reliabilityPercent: number | null;
  location: string;
  specsSummary: string;
}

export interface RentalPlatformSummary {
  platform: RentalPlatformId;
  name: string;
  marketplaceUrl: string;
  defaultHostFeePercent: number;
  totalMatchingRigs: number;
  rentedMatchingRigs: number;
  availableMatchingRigs: number;
  matchingOccupancyPercent: number | null;
  all5070TiTotalRigs: number | null;
  all5070TiRentedRigs: number | null;
  all5070TiOccupancyPercent: number | null;
  floorDailyUsd: number | null;
  medianDailyUsd: number | null;
  avgDailyUsd: number | null;
  floorHourlyUsd: number | null;
  medianHourlyUsd: number | null;
  listings: GpuRentalListing[];
  status: 'live' | 'error';
  errorMessage?: string;
}

export interface GpuRentalMarketSnapshot {
  gpuModel: string;
  gpuCount: number;
  updatedAt: string;
  clore: RentalPlatformSummary;
  vast: RentalPlatformSummary;
}

export interface RentalComparisonOption {
  id: 'pearl' | 'clore' | 'vast';
  label: string;
  grossDailyUsd: number;
  platformFeePercent: number;
  utilizationPercent: number;
  powerWatts: number;
  dailyPowerCostVnd: number;
  dailyPowerCostUsd: number;
  netDailyUsd: number;
  netDailyVnd: number;
  netMonthlyVnd: number;
  available: boolean;
  noteVi: string;
}

export interface MiningVsRentalResult {
  pearl: RentalComparisonOption;
  clore: RentalComparisonOption;
  vast: RentalComparisonOption;
  bestOptionId: 'pearl' | 'clore' | 'vast';
  bestOptionLabel: string;
  leadOverSecondVndPerDay: number;
  verdictHeadlineVi: string;
  verdictDetailVi: string;
}

export interface RoiGpuItem {
  id: string;
  name: string;
  qty: number;
  hashTh: number;
  watts: number;
  priceMillionVnd: number;
}

export interface SixMonthScenarioEntry {
  month: number;
  networkPct: number;
  customPriceUsd: number;
  useLivePrice: boolean;
}

export type RoiCompoundingMode = 'daily' | 'monthly';
export type RoiStopRule = '0' | '2' | '3' | '4' | '99';

export interface RoiPlannerConfig {
  initialCapitalMillionVnd: number;
  electricityVndPerKwh: number;
  systemWatts: number;
  basePrlPerThDay: number;
  usePerynLiveRate: boolean;
  gpus: RoiGpuItem[];
  compoundingMode: RoiCompoundingMode;
  stopRule: RoiStopRule;
  wifeM1M2MillionVnd: number;
  wifeM3PlusMillionVnd: number;
  reinvestCardPriceMillionVnd: number;
  reinvestCardHashTh: number;
  reinvestCardWatts: number;
  extraRigCostMillionVnd: number;
  extraRigSlots: number;
  extraRigWatts: number;
  months: SixMonthScenarioEntry[];
}

export interface SixMonthSimRow {
  month: number;
  networkPct: number;
  effectivePriceUsd: number;
  usedLivePrice: boolean;
  pearlMined: number;
  revenueVnd: number;
  powerKwh: number;
  powerCostVnd: number;
  netProfitVnd: number;
  wifeWithdrawnVnd: number;
  cardsBought: number;
  rigsBought: number;
  buyEvents: string[];
  endCardCount: number;
  endHashTh: number;
  endWatts: number;
  cashReserveVnd: number;
  cumulativeCashOutVnd: number;
  cumulativeTotalValueVnd: number;
  roiRecoveredPercent: number;
}

export interface SixMonthSimSummary {
  rows: SixMonthSimRow[];
  startCardCount: number;
  startHashTh: number;
  startWatts: number;
  endCardCount: number;
  addedCards: number;
  addedRigs: number;
  endHashTh: number;
  endWatts: number;
  totalWifeVnd: number;
  endCashReserveVnd: number;
  totalCashReceivedVnd: number;
  addedHardwareValueVnd: number;
  totalCreatedValueVnd: number;
  initialCapitalVnd: number;
  cashBreakEvenMonth: number | null;
  totalValueBreakEvenMonth: number | null;
  steadyMonthlyPowerKwh: number;
  steadyMonthlyPowerVnd: number;
  steadyMonthlyRevenueLiveVnd: number;
  steadyMonthlyNetLiveVnd: number;
  minPriceForWifeUsd: number;
  elecBreakEvenPriceUsd: number;
  estimatedMonthsToBreakEvenCash: number | null;
}


