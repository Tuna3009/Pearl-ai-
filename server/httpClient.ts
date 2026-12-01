/**
 * Leak-safe HTTP fetch helpers for Node.js Undici.
 * Always drains/cancels unused response bodies on non-200 or failed parses so sockets
 * and buffers are returned immediately to the pool under long-running continuous polling.
 */

export async function drainResponseBody(res: Response | null | undefined): Promise<void> {
  if (!res || res.bodyUsed || !res.body) return;
  try {
    await res.body.cancel();
  } catch {
    // Ignore already-closed stream errors
  }
}

export async function safeFetch(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonSafe<T = unknown>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number }> {
  let res: Response | null = null;
  try {
    res = await safeFetch(url, options, timeoutMs);
    if (!res.ok) {
      await drainResponseBody(res);
      return { ok: false, status: res.status };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch {
    await drainResponseBody(res);
    return { ok: false, status: 0 };
  }
}

export async function fetchTextSafe(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7500
): Promise<{ ok: true; status: number; text: string } | { ok: false; status: number }> {
  let res: Response | null = null;
  try {
    res = await safeFetch(url, options, timeoutMs);
    if (!res.ok) {
      await drainResponseBody(res);
      return { ok: false, status: res.status };
    }
    const text = await res.text();
    return { ok: true, status: res.status, text };
  } catch {
    await drainResponseBody(res);
    return { ok: false, status: 0 };
  }
}

/**
 * Keeps an in-memory Map bounded to a maximum number of entries (FIFO eviction)
 * so long-running processes can never leak RAM from varied query parameters.
 */
export function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}
