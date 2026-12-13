import { connection } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

// Catalog data is public and changes rarely, so keep responses for a short
// while: pages render without waiting on the backend for every visit.
const TTL_MS = 60_000;
const MAX_ENTRIES = 300;
const cache = new Map<string, { at: number; data: unknown }>();
const pending = new Map<string, Promise<unknown>>();

async function fetchJson(path: string): Promise<unknown> {
  const res = await fetch(`${BACKEND_URL}/api${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Backend request failed: ${res.status} ${path}`);
  return res.json();
}

/** Fetch public catalog data from the backend during server rendering. Returns null on 404. */
export async function serverGet<T>(path: string): Promise<T | null> {
  await connection(); // render per request (but from the cache below)
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data as T;

  // Share one backend request between visitors asking for the same thing.
  let request = pending.get(path);
  if (!request) {
    request = fetchJson(path)
      .then((data) => {
        if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
        cache.set(path, { at: Date.now(), data });
        return data;
      })
      .finally(() => pending.delete(path));
    pending.set(path, request);
  }
  try {
    return (await request) as T;
  } catch (err) {
    // Backend hiccup: an older copy is better than an error page.
    if (hit) return hit.data as T;
    throw err;
  }
}
