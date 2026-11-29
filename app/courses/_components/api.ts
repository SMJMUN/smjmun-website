"use client";

export class CourseApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** fetch() wrapper for /api/courses/*. Never redirects on its own. */
export async function courseApi<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  const init: RequestInit = { method: method ?? (body === undefined ? "GET" : "POST"), cache: "no-store" };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new CourseApiError(0, "Network error. Check your connection and try again.", "NETWORK");
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    const j = json as { error?: string; code?: string } | null;
    throw new CourseApiError(res.status, j?.error ?? `Request failed (${res.status})`, j?.code);
  }
  return json as T;
}

export function loginHref(next?: string) {
  const path = next ?? (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/courses");
  return `/courses/login?next=${encodeURIComponent(path)}`;
}
