import type {
  DevSentiment,
  Fp8EvidenceItem,
  GithubCommitItem,
  GithubFeedResponse,
  GithubReleaseItem,
  GithubRepoSnapshot,
} from '../src/types/pearl.ts';
import {
  classifyGithubUpdateSentiment,
  DEFAULT_PEARL_REPOS,
  extractMatchedPearlKeywords,
  parseGithubAtomFeed,
  sanitizeExternalUrl,
  summarizeGithubSentiments,
  validateGithubRepoSlug,
} from '../src/utils/pearlLogic.ts';
import { drainResponseBody, setBoundedCache } from './httpClient.ts';

interface RepoCacheEntry {
  snapshot: GithubRepoSnapshot;
  fetchedAt: number;
}

const CACHE_TTL_MS = 2 * 60 * 1000;
const repoCache = new Map<string, RepoCacheEntry>();
const inFlightRepo = new Map<string, Promise<{ snapshot: GithubRepoSnapshot; rateLimited: boolean }>>();

function buildGithubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'PearlPulse-MinerAgent/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getRepoMeta(slug: string): { label: string; category: 'Core Node' | 'Miner' | 'Công cụ' } {
  const known = DEFAULT_PEARL_REPOS.find(
    (item) => item.slug.toLowerCase() === slug.toLowerCase()
  );
  if (known) {
    return { label: known.label, category: known.category };
  }
  const lower = slug.toLowerCase();
  if (lower === 'pearl-research-labs/pips') {
    return { label: 'Pearl Improvement Proposals (PIPs)', category: 'Core Node' };
  }
  if (lower === 'pearl-research-labs/blockbook') {
    return { label: 'Pearl Blockbook Explorer', category: 'Core Node' };
  }
  const repoName = slug.split('/')[1] || slug;
  if (repoName.toLowerCase().includes('miner')) {
    return { label: repoName, category: 'Miner' };
  }
  if (repoName.toLowerCase().includes('node') || repoName.toLowerCase() === 'pearl') {
    return { label: repoName, category: 'Core Node' };
  }
  return { label: repoName, category: 'Công cụ' };
}

/**
 * Fetches live commits & releases from GitHub public Atom feeds (zero REST API rate limit).
 */
async function fetchRepoViaAtomFallback(
  slug: string,
  cachedSnapshot?: GithubRepoSnapshot
): Promise<GithubRepoSnapshot> {
  const meta = getRepoMeta(slug);
  const [owner, repo] = slug.split('/');
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);

  const atomHeaders = {
    Accept: 'application/atom+xml, application/xml, text/xml',
    'User-Agent': 'PearlPulse-MinerAgent/1.0',
  };

  const commitsUrl = `https://github.com/${encodedOwner}/${encodedRepo}/commits.atom`;
  const releasesUrl = `https://github.com/${encodedOwner}/${encodedRepo}/releases.atom`;

  const [commitsRes, releasesRes] = await Promise.allSettled([
    fetchWithTimeout(commitsUrl, atomHeaders),
    fetchWithTimeout(releasesUrl, atomHeaders),
  ]);

  let recentCommits: GithubCommitItem[] = cachedSnapshot?.recentCommits || [];
  let latestPush = cachedSnapshot?.pushedAt || new Date().toISOString();

  if (commitsRes.status === 'fulfilled' && commitsRes.value.ok) {
    const entries = parseGithubAtomFeed(await commitsRes.value.text());
    if (entries.length > 0) {
      latestPush = entries[0].updated || latestPush;
      recentCommits = entries.slice(0, 8).map((entry) => {
        const shaMatch = entry.url.match(/\/commit\/([0-9a-f]{7,40})/i);
        const message = entry.title.slice(0, 140);
        return {
          sha: shaMatch ? shaMatch[1].slice(0, 7) : 'commit',
          message,
          author: entry.author || owner,
          date: entry.updated || new Date().toISOString(),
          url: entry.url,
          sentiment: classifyGithubUpdateSentiment(message),
          matchedKeywords: extractMatchedPearlKeywords(message, slug),
        };
      });
    }
  } else if (commitsRes.status === 'fulfilled') {
    await drainResponseBody(commitsRes.value);
  }

  let latestRelease: GithubReleaseItem | null = cachedSnapshot?.latestRelease || null;
  if (releasesRes.status === 'fulfilled' && releasesRes.value.ok) {
    const entries = parseGithubAtomFeed(await releasesRes.value.text());
    if (entries.length > 0) {
      const top = entries[0];
      const tagMatch = top.url.match(/\/releases\/tag\/([^/?#]+)/i);
      const tagName = tagMatch ? decodeURIComponent(tagMatch[1]) : top.title.slice(0, 24);
      const notesPreview = top.contentText
        ? top.contentText.slice(0, 280)
        : 'Xem ghi chú phát hành trên GitHub.';
      latestRelease = {
        tagName,
        name: top.title,
        publishedAt: top.updated || new Date().toISOString(),
        url: top.url,
        notesPreview,
        sentiment: classifyGithubUpdateSentiment(`${top.title} ${notesPreview}`),
        matchedKeywords: extractMatchedPearlKeywords(`${top.title} ${notesPreview}`, slug),
      };
      if (Date.parse(top.updated) > Date.parse(latestPush)) {
        latestPush = top.updated;
      }
    }
  } else if (releasesRes.status === 'fulfilled') {
    await drainResponseBody(releasesRes.value);
  }

  return {
    slug,
    label: meta.label,
    category: meta.category,
    description:
      cachedSnapshot?.description ||
      `Đồng bộ trực tiếp qua luồng cập nhật công khai GitHub (${slug}).`,
    stars: cachedSnapshot?.stars || 0,
    forks: cachedSnapshot?.forks || 0,
    openIssues: cachedSnapshot?.openIssues || 0,
    defaultBranch: cachedSnapshot?.defaultBranch || (slug === 'pearl-research-labs/pearl' ? 'master' : 'main'),
    pushedAt: latestPush,
    htmlUrl: `https://github.com/${encodedOwner}/${encodedRepo}`,
    latestRelease,
    recentCommits,
    status: 'live',
  };
}

async function fetchSingleRepo(
  slug: string,
  forceRefresh: boolean
): Promise<{ snapshot: GithubRepoSnapshot; rateLimited: boolean }> {
  const key = slug.toLowerCase();
  const cached = repoCache.get(key);
  const now = Date.now();

  if (!forceRefresh && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return {
      snapshot: { ...cached.snapshot, status: 'cached' },
      rateLimited: false,
    };
  }

  if (!forceRefresh) {
    const existing = inFlightRepo.get(key);
    if (existing) return existing;
  }

  const job = (async (): Promise<{ snapshot: GithubRepoSnapshot; rateLimited: boolean }> => {
    const meta = getRepoMeta(slug);
    const [owner, repo] = slug.split('/');
    const encodedOwner = encodeURIComponent(owner);
    const encodedRepo = encodeURIComponent(repo);

  const repoApiUrl = `https://api.github.com/repos/${encodedOwner}/${encodedRepo}`;
  const commitsApiUrl = `https://api.github.com/repos/${encodedOwner}/${encodedRepo}/commits?per_page=8`;
  const releaseApiUrl = `https://api.github.com/repos/${encodedOwner}/${encodedRepo}/releases/latest`;
  const headers = buildGithubHeaders();

  try {
    const repoRes = await fetchWithTimeout(repoApiUrl, headers);
    if (repoRes.status === 403 || repoRes.status === 429) {
      await drainResponseBody(repoRes);
      // Seamless zero-rate-limit fallback to GitHub Atom feeds!
      const atomSnapshot = await fetchRepoViaAtomFallback(slug, cached?.snapshot);
      setBoundedCache(repoCache, key, { snapshot: atomSnapshot, fetchedAt: now }, 30);
      return { snapshot: atomSnapshot, rateLimited: false };
    }

    if (!repoRes.ok) {
      await drainResponseBody(repoRes);
      const atomSnapshot = await fetchRepoViaAtomFallback(slug, cached?.snapshot);
      if (atomSnapshot.recentCommits.length > 0 || atomSnapshot.latestRelease) {
        setBoundedCache(repoCache, key, { snapshot: atomSnapshot, fetchedAt: now }, 30);
        return { snapshot: atomSnapshot, rateLimited: false };
      }
      return {
        snapshot: {
          slug,
          label: meta.label,
          category: meta.category,
          description: `Không tìm thấy hoặc không thể truy cập repository (${repoRes.status}).`,
          stars: 0,
          forks: 0,
          openIssues: 0,
          defaultBranch: 'main',
          pushedAt: new Date().toISOString(),
          htmlUrl: `https://github.com/${encodedOwner}/${encodedRepo}`,
          latestRelease: null,
          recentCommits: [],
          status: 'error',
          errorMessage:
            repoRes.status === 404
              ? 'Repository không tồn tại hoặc đang ở chế độ riêng tư.'
              : `Lỗi GitHub API (HTTP ${repoRes.status}).`,
        },
        rateLimited: false,
      };
    }

    const repoData = (await repoRes.json()) as Record<string, unknown>;

    const [commitsResult, releaseResult] = await Promise.allSettled([
      fetchWithTimeout(commitsApiUrl, headers),
      fetchWithTimeout(releaseApiUrl, headers),
    ]);

    let recentCommits: GithubCommitItem[] = [];
    if (commitsResult.status === 'fulfilled' && commitsResult.value.ok) {
      const commitsRaw = (await commitsResult.value.json()) as Array<Record<string, unknown>>;
      recentCommits = commitsRaw.slice(0, 8).map((item) => {
        const commitObj = (item.commit as Record<string, unknown>) || {};
        const authorObj = (commitObj.author as Record<string, unknown>) || {};
        const messageFull = String(commitObj.message || 'Cập nhật mã nguồn');
        const message = messageFull.split('\n')[0].slice(0, 140);
        return {
          sha: String(item.sha || '').slice(0, 7),
          message,
          author: String(authorObj.name || 'Contributor'),
          date: String(authorObj.date || new Date().toISOString()),
          url: sanitizeExternalUrl(String(item.html_url || '')),
          sentiment: classifyGithubUpdateSentiment(message),
          matchedKeywords: extractMatchedPearlKeywords(message, slug),
        };
      });
    }

    let latestRelease: GithubReleaseItem | null = null;
    if (releaseResult.status === 'fulfilled' && releaseResult.value.ok) {
      const relRaw = (await releaseResult.value.json()) as Record<string, unknown>;
      const rawBody = String(relRaw.body || '').replace(/\r/g, '').trim();
      const name = String(relRaw.name || relRaw.tag_name || 'Bản phát hành mới');
      const notesPreview = rawBody ? rawBody.slice(0, 280) : 'Không có ghi chú phát hành chi tiết.';
      latestRelease = {
        tagName: String(relRaw.tag_name || ''),
        name,
        publishedAt: String(relRaw.published_at || new Date().toISOString()),
        url: sanitizeExternalUrl(String(relRaw.html_url || '')),
        notesPreview,
        sentiment: classifyGithubUpdateSentiment(`${name} ${notesPreview}`),
        matchedKeywords: extractMatchedPearlKeywords(`${name} ${notesPreview}`, slug),
      };
    }

    const snapshot: GithubRepoSnapshot = {
      slug: String(repoData.full_name || slug),
      label: meta.label,
      category: meta.category,
      description: String(repoData.description || 'Dự án trong hệ sinh thái đào coin Pearl (PRL).'),
      stars: Number(repoData.stargazers_count || 0),
      forks: Number(repoData.forks_count || 0),
      openIssues: Number(repoData.open_issues_count || 0),
      defaultBranch: String(repoData.default_branch || 'main'),
      pushedAt: String(repoData.pushed_at || repoData.updated_at || new Date().toISOString()),
      htmlUrl: sanitizeExternalUrl(
        String(repoData.html_url || `https://github.com/${encodedOwner}/${encodedRepo}`)
      ),
      latestRelease,
      recentCommits,
      status: 'live',
    };

    setBoundedCache(repoCache, key, { snapshot, fetchedAt: now }, 30);
    return { snapshot, rateLimited: false };
  } catch {
    const atomSnapshot = await fetchRepoViaAtomFallback(slug, cached?.snapshot);
    setBoundedCache(repoCache, key, { snapshot: atomSnapshot, fetchedAt: Date.now() }, 30);
    return { snapshot: atomSnapshot, rateLimited: false };
  }
  })();

  if (!forceRefresh) inFlightRepo.set(key, job);
  try {
    return await job;
  } finally {
    if (inFlightRepo.get(key) === job) inFlightRepo.delete(key);
  }
}

export async function fetchGithubFeed(
  requestedSlugs: string[],
  forceRefresh = false
): Promise<GithubFeedResponse> {
  const uniqueSlugs: string[] = [];
  const seen = new Set<string>();

  for (const raw of requestedSlugs) {
    const validated = validateGithubRepoSlug(raw);
    if (validated.valid && validated.normalized) {
      const lower = validated.normalized.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        uniqueSlugs.push(validated.normalized);
      }
    }
    if (uniqueSlugs.length >= 10) break;
  }

  const finalSlugs =
    uniqueSlugs.length > 0 ? uniqueSlugs : DEFAULT_PEARL_REPOS.map((r) => r.slug);

  const results = await Promise.all(
    finalSlugs.map((slug) => fetchSingleRepo(slug, forceRefresh))
  );

  const rateLimited = results.some((r) => r.rateLimited);
  const repos = results
    .map((r) => r.snapshot)
    .sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt));

  const allSentiments: DevSentiment[] = [];
  for (const repo of repos) {
    if (repo.latestRelease) {
      allSentiments.push(
        repo.latestRelease.sentiment ||
          classifyGithubUpdateSentiment(`${repo.latestRelease.name} ${repo.latestRelease.notesPreview}`)
      );
    }
    for (const c of repo.recentCommits) {
      allSentiments.push(c.sentiment || classifyGithubUpdateSentiment(c.message));
    }
  }

  return {
    updatedAt: new Date().toISOString(),
    rateLimited,
    repos,
    sentimentSummary: summarizeGithubSentiments(allSentiments),
  };
}

export interface PearlDevDeepDigest {
  releasesText: string;
  commitsText: string;
  pipsText: string;
  evidence: Fp8EvidenceItem[];
}

/**
 * Reads deep full developer updates across github.com/pearl-research-labs
 * (full release notes of pearl, recent commits on pearl, pips, and blockbook)
 * via rate-limit-free GitHub public Atom feeds for FP8 hardfork forecasting.
 */
export async function fetchPearlResearchLabsDeepDigest(): Promise<PearlDevDeepDigest> {
  const atomHeaders = {
    Accept: 'application/atom+xml, application/xml, text/xml',
    'User-Agent': 'PearlPulse-MinerAgent/1.0',
  };

  const [releasesRes, pearlCommitsRes, pipsCommitsRes, blockbookCommitsRes] =
    await Promise.allSettled([
      fetchWithTimeout('https://github.com/pearl-research-labs/pearl/releases.atom', atomHeaders),
      fetchWithTimeout('https://github.com/pearl-research-labs/pearl/commits.atom', atomHeaders),
      fetchWithTimeout('https://github.com/pearl-research-labs/pips/commits.atom', atomHeaders),
      fetchWithTimeout('https://github.com/pearl-research-labs/blockbook/commits.atom', atomHeaders),
    ]);

  const evidence: Fp8EvidenceItem[] = [];
  let releasesText = '';
  if (releasesRes.status === 'fulfilled' && releasesRes.value.ok) {
    const entries = parseGithubAtomFeed(await releasesRes.value.text()).slice(0, 6);
    releasesText = entries
      .map(
        (e) =>
          `=== RELEASE: ${e.title} (${e.updated}) ===\n${e.contentText.slice(0, 2200)}`
      )
      .join('\n\n');
    for (const e of entries.slice(0, 3)) {
      evidence.push({
        title: e.title,
        date: e.updated,
        repo: 'pearl-research-labs/pearl',
        url: e.url || 'https://github.com/pearl-research-labs/pearl/releases',
        kind: 'release',
      });
    }
  }

  let commitsText = '';
  if (pearlCommitsRes.status === 'fulfilled' && pearlCommitsRes.value.ok) {
    const entries = parseGithubAtomFeed(await pearlCommitsRes.value.text()).slice(0, 20);
    commitsText = entries
      .map((e) => `- [${e.updated.slice(0, 10)}] ${e.title} (${e.author})`)
      .join('\n');
    for (const e of entries.slice(0, 5)) {
      evidence.push({
        title: e.title,
        date: e.updated,
        repo: 'pearl-research-labs/pearl',
        url: e.url || 'https://github.com/pearl-research-labs/pearl/commits',
        kind: 'commit',
      });
    }
  }

  let pipsText = '';
  if (pipsCommitsRes.status === 'fulfilled' && pipsCommitsRes.value.ok) {
    const entries = parseGithubAtomFeed(await pipsCommitsRes.value.text()).slice(0, 8);
    pipsText = entries
      .map((e) => `- [pips | ${e.updated.slice(0, 10)}] ${e.title}`)
      .join('\n');
  }
  if (blockbookCommitsRes.status === 'fulfilled' && blockbookCommitsRes.value.ok) {
    const entries = parseGithubAtomFeed(await blockbookCommitsRes.value.text()).slice(0, 5);
    const bb = entries
      .map((e) => `- [blockbook | ${e.updated.slice(0, 10)}] ${e.title}`)
      .join('\n');
    pipsText = [pipsText, bb].filter(Boolean).join('\n');
  }

  return {
    releasesText,
    commitsText,
    pipsText,
    evidence: evidence.slice(0, 8),
  };
}
