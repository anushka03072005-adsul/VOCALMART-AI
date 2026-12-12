import { connection } from "next/server";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

/** Fetch from the backend during server rendering. Returns null on 404. */
export async function serverGet<T>(path: string): Promise<T | null> {
  await connection(); // always render with fresh catalog data
  const res = await fetch(`${BACKEND_URL}/api${path}`, {
    headers: { Accept: "application/json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Backend request failed: ${res.status} ${path}`);
  return (await res.json()) as T;
}
