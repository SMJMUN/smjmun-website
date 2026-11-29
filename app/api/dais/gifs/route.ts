import { NextResponse } from "next/server";
import { route } from "@/lib/live-command/http";

export const dynamic = "force-dynamic";

/**
 * GIF search for chat, proxied through GIPHY so the API key stays on the
 * server. Disabled (UI hides the GIF button) unless GIPHY_API_KEY is set.
 */
export const GET = route(async (request) => {
  const key = process.env.GIPHY_API_KEY?.trim();
  if (!key) return NextResponse.json({ enabled: false, gifs: [] });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 50);
  const endpoint = q
    ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=12&rating=g`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=12&rating=g`;
  const res = await fetch(endpoint, { cache: "no-store" });
  if (!res.ok) return NextResponse.json({ enabled: true, gifs: [] });
  const json = (await res.json()) as { data?: { id: string; images?: { fixed_width?: { url: string }; fixed_width_small?: { url: string } } }[] };
  const gifs = (json.data ?? [])
    .map((g) => ({ id: g.id, url: g.images?.fixed_width?.url ?? "", thumb: g.images?.fixed_width_small?.url ?? g.images?.fixed_width?.url ?? "" }))
    .filter((g) => g.url.startsWith("https://"));
  return NextResponse.json({ enabled: true, gifs });
});
