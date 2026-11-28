import { tooMany } from "./http";

/**
 * Small fixed-window limiter, per server instance. On serverless this is a
 * best-effort brake (each warm instance has its own window), which is enough
 * to stop a runaway client loop hammering playback/heartbeat.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
    }
    return;
  }
  b.count += 1;
  if (b.count > max) throw tooMany();
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
