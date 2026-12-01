import type {
  BaseMedia,
  EmbedRecent,
  EmbedSession,
  HistoryItem,
  SessionItem,
  SessionsResponse,
} from "../types/media";
import { getSeriesThumbnailUrl, getThumbnailUrl } from "./api";
import { configuredSources, SessionSource } from "./sessionSources";
import { serverCache } from "./serverCache";
import { GET as plexHistory } from "../src/app/api/plex/history/route";
import { GET as jellyfinHistory } from "../src/app/api/jellyfin/history/route";

const RECENT_COUNT = 3;
// Fetched per source; extra rows cover repeats of the same item
const RECENT_FETCH = 12;
const RECENT_CACHE_KEY = "embed:recent";
const RECENT_CACHE_TTL = 60_000;

const HISTORY_ROUTES: Record<SessionSource, (request: Request) => Promise<Response>> = {
  plex: plexHistory,
  jellyfin: jellyfinHistory,
};

/**
 * Origins allowed to embed, from EMBED_ORIGINS (comma-separated, e.g.
 * `https://calebvanlue.com,https://www.calebvanlue.com`). Empty means the
 * embed is off.
 */
export function embedOrigins(): string[] {
  return (process.env.EMBED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/** CORS headers for an allowed origin, or null if the request's origin isn't allowed. */
export function corsHeaders(request: Request): Record<string, string> | null {
  const origin = request.headers.get("origin");
  const allowed = embedOrigins();
  if (allowed.length === 0) return null;
  // Same-origin requests and tools like curl send no Origin header
  if (!origin) return { Vary: "Origin" };
  if (!allowed.includes(origin)) return null;
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

type Item = SessionItem<BaseMedia>;

function session(
  item: Item,
  kind: EmbedSession["kind"],
  title: string,
  subtitle: string,
  thumb: string | null
): EmbedSession {
  return {
    id: `${item.source}:${item.id}`,
    source: item.source,
    kind,
    title,
    subtitle,
    state: item.state,
    viewOffset: item.viewOffset,
    duration: item.duration,
    thumb: thumb ?? undefined,
  };
}

/**
 * Media-only view of the hub's sessions: no users, players or stream details.
 * Several people on the same item collapse into one entry, preferring one
 * that's playing.
 */
export function toEmbedSessions(data: SessionsResponse): EmbedSession[] {
  const all: EmbedSession[] = [
    ...data.tracks.map((t) =>
      session(
        t,
        "track",
        t.title,
        [t.artist, t.album].filter(Boolean).join(" · "),
        getThumbnailUrl(t, { quality: "medium", width: 300 })
      )
    ),
    ...data.movies.map((m) =>
      session(
        m,
        "movie",
        m.title,
        m.year ? String(m.year) : "",
        getThumbnailUrl(m, { quality: "medium", width: 300 })
      )
    ),
    ...data.episodes.map((e) =>
      session(
        e,
        "episode",
        e.showTitle,
        `S${e.season} · E${e.episode} — ${e.title}`,
        getSeriesThumbnailUrl(e) ?? getThumbnailUrl(e, { quality: "medium", width: 300 })
      )
    ),
  ];

  const byItem = new Map<string, EmbedSession>();
  for (const entry of all) {
    const existing = byItem.get(entry.id);
    if (!existing || (existing.state !== "playing" && entry.state === "playing")) {
      byItem.set(entry.id, entry);
    }
  }
  // Playing first, otherwise in the order the servers reported them
  return [...byItem.values()].sort(
    (a, b) => Number(b.state === "playing") - Number(a.state === "playing")
  );
}

// Picks fields one by one so userName can't slip through
function toRecent(item: HistoryItem): EmbedRecent {
  return {
    id: `${item.source}:${item.id}`,
    source: item.source,
    kind: item.type,
    title: item.displayTitle,
    // Plex history writes a movie's year as "(2020)"
    subtitle: item.displaySubtitle.replace(/^\((\d{4})\)$/, "$1"),
    thumb: item.thumb,
    viewedAt: item.viewedAt,
  };
}

async function historyFrom(source: SessionSource): Promise<HistoryItem[]> {
  try {
    const response = await HISTORY_ROUTES[source](
      new Request(`http://embed.local/api/${source}/history?limit=${RECENT_FETCH}`)
    );
    if (!response.ok) return [];
    const body = (await response.json()) as { items?: HistoryItem[] };
    return body.items ?? [];
  } catch (error) {
    console.error(`Embed: ${source} history failed:`, error);
    return [];
  }
}

/** The last few distinct things played across every server, media only. Never throws. */
export async function recentForEmbed(): Promise<EmbedRecent[]> {
  const cached = serverCache.get<EmbedRecent[]>(RECENT_CACHE_KEY);
  if (cached) return cached;

  const items = (await Promise.all(configuredSources().map(historyFrom))).flat();
  items.sort((a, b) => b.viewedAt - a.viewedAt);

  const seen = new Set<string>();
  const recent: EmbedRecent[] = [];
  for (const item of items) {
    const entry = toRecent(item);
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    recent.push(entry);
    if (recent.length === RECENT_COUNT) break;
  }

  serverCache.set(RECENT_CACHE_KEY, recent, RECENT_CACHE_TTL);
  return recent;
}
