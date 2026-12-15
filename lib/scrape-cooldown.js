export const DEFAULT_HTTP_402_PAUSE = 6 * 60 * 60;
const MAX_PAUSE = 48 * 60 * 60;
const KEY = "ddf:kleinanzeigen:http402";

export function retryDelay(value, now = Date.now()) {
  if (!value) return DEFAULT_HTTP_402_PAUSE;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isNaN(seconds) ? DEFAULT_HTTP_402_PAUSE : Math.max(1, Math.min(MAX_PAUSE, seconds));
}

export function scrapeCooldown(redis, now = Date.now) {
  let until = 0;
  return {
    async remaining() {
      const local = Math.ceil((until - now()) / 1000);
      if (local > 0) return local;
      if (!redis) return 0;
      try {
        return Math.max(0, await redis.ttl(KEY));
      } catch {
        return 0;
      }
    },
    async pause(seconds) {
      until = Math.max(until, now() + seconds * 1000);
      if (!redis) return;
      try {
        await redis.set(KEY, "402", { nx: true, ex: seconds });
      } catch {
        // Przerwa lokalna obowiązuje także podczas awarii magazynu.
      }
    },
  };
}
