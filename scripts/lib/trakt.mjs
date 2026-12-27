// Trakt API v2 client (zero dependencies, native fetch).
// Queries cumulative totalPlays & watchers (/shows/{imdb_id}/stats) and upcoming anticipated list
// (/shows/anticipated), anchored strictly by IMDb ID.
// Gracefully degrades (returns null / empty Map) when TRAKT_CLIENT_ID is unset or a show is missing.
import { sleep } from "./util.mjs";

const TRAKT_BASE = "https://api.trakt.tv";
const UA = "DoPGazette/1.0 (+https://github.com/ngnmphuc/dop-gazette)";

export function getTraktClientId(override) {
  return String(override ?? process.env.TRAKT_CLIENT_ID ?? "").trim();
}

export function hasTraktKey(override) {
  return getTraktClientId(override).length > 0;
}

export function formatCompactCount(n, suffix = "") {
  const num = Number(n || 0);
  if (!Number.isFinite(num) || num <= 0) return "";
  let s;
  if (num >= 1e9) s = (num / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  else if (num >= 1e6) s = (num / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  else if (num >= 1e3) s = (num / 1e3).toFixed(num >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  else s = String(Math.round(num));
  return suffix ? `${s} ${suffix}` : s;
}

export const formatPlays = (n) => formatCompactCount(n, "plays");
export const formatAnticipated = (n) => formatCompactCount(n, "anticipated");
export const formatWatchers = (n) => formatCompactCount(n, "watchers");

export function traktClient({
  clientId = getTraktClientId(),
  base = process.env.TRAKT_API || TRAKT_BASE,
  gap = 120,
  fetchFn = fetch,
} = {}) {
  const key = String(clientId || "").trim();
  let last = 0;
  const stat = { ok: true, n: 0, failed: 0, skipped: !key };

  async function get(endpoint) {
    if (!key) return null;
    for (let i = 0; i < 3; i++) {
      const w = last + gap - Date.now();
      if (w > 0) await sleep(w);
      last = Date.now();
      try {
        const res = await fetchFn(base + endpoint, {
          headers: {
            "content-type": "application/json",
            "trakt-api-version": "2",
            "trakt-api-key": key,
            "user-agent": UA,
          },
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status === 503) {
          const ra = Number(res.headers?.get?.("retry-after") || 0);
          await sleep(Math.min(15000, (ra > 0 ? ra * 1000 : 1500 * (i + 1))));
          continue;
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        stat.n++;
        return await res.json();
      } catch (err) {
        if (i === 2) {
          stat.failed++;
          stat.err = String(err?.message || err).slice(0, 120);
          if (stat.failed >= 8) stat.ok = false;
          return undefined;
        }
        await sleep(500 * (i + 1));
      }
    }
    return undefined;
  }

  /**
   * Fetch cumulative stats for a TV series anchored strictly by IMDb ID.
   * Returns { totalPlays, watchers, collectedEpisodes, lists } or null.
   */
  async function showStats(imdbId) {
    const id = String(imdbId || "").trim().toLowerCase();
    if (!key || !/^tt\d+$/.test(id)) return null;
    const raw = await get(`/shows/${encodeURIComponent(id)}/stats`);
    if (!raw || typeof raw !== "object") return null;
    return {
      totalPlays: Number(raw.plays || 0) || 0,
      watchers: Number(raw.watchers || 0) || 0,
      collectedEpisodes: Number(raw.collected_episodes || 0) || 0,
      lists: Number(raw.lists || 0) || 0,
    };
  }

  /**
   * Fetch Trakt anticipated TV shows (Map of imdbId -> { anticipatedCount, title, year }).
   */
  async function anticipatedShows(limit = 100) {
    const out = new Map();
    if (!key) return out;
    const raw = await get(`/shows/anticipated?limit=${Math.max(10, Math.min(200, limit))}`);
    if (!Array.isArray(raw)) return out;
    for (const row of raw) {
      const imdb = String(row?.show?.ids?.imdb || "").trim().toLowerCase();
      const count = Number(row?.list_count || 0) || 0;
      if (!/^tt\d+$/.test(imdb) || count <= 0) continue;
      out.set(imdb, {
        anticipatedCount: count,
        title: String(row?.show?.title || "").trim(),
        year: Number(row?.show?.year || 0) || 0,
      });
    }
    return out;
  }

  return { on: Boolean(key), get, showStats, anticipatedShows, stat };
}
