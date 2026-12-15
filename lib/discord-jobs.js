import { randomUUID } from "node:crypto";

const MAX_QUEUE = 12;
const EXPIRES_SECONDS = 13 * 60;
const ENQUEUE = [
  "redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])",
  "if redis.call('EXISTS', KEYS[3]) == 1 then return 'existing' end",
  "if redis.call('EXISTS', KEYS[4]) == 1 then return 'rate' end",
  "if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 'busy' end",
  "redis.call('SET', KEYS[2], ARGV[4], 'EX', ARGV[5])",
  "redis.call('SET', KEYS[3], ARGV[3], 'EX', ARGV[5])",
  "redis.call('SET', KEYS[4], '1', 'EX', 90)",
  "redis.call('ZADD', KEYS[1], ARGV[6], ARGV[3])",
  "return 'queued'",
].join("\n");
const REMOVE = [
  "redis.call('ZREM', KEYS[1], ARGV[1])",
  "redis.call('DEL', KEYS[2], KEYS[3])",
  "if redis.call('GET', KEYS[4]) == ARGV[1] then redis.call('DEL', KEYS[4]) end",
  "return 1",
].join("\n");

export function discordJobs(redis, guild) {
  const prefix = "ddf:discord:" + guild + ":";
  const queue = prefix + "jobs";
  const key = (kind, id) => prefix + kind + ":" + id;
  return {
    enqueue(listing, interaction) {
      const job = {
        id: randomUUID(), listing, token: interaction.token, applicationId: interaction.application_id,
      };
      const readyAt = Date.now() + 10_000;
      return redis.eval(ENQUEUE, [queue, key("job", job.id), key("listing", listing.id),
        key("requester", interaction.member.user.id)],
      [readyAt - EXPIRES_SECONDS * 1000, MAX_QUEUE, job.id, JSON.stringify(job), EXPIRES_SECONDS, readyAt]);
    },

    async claim() {
      const ids = await redis.zrange(queue, 0, Date.now(), { byScore: true, offset: 0, count: MAX_QUEUE });
      for (const id of ids) {
        const job = await redis.get(key("job", id));
        if (!job) {
          await redis.zrem(queue, id);
          continue;
        }
        const lease = randomUUID();
        if (await redis.set(key("lease", id), lease, { nx: true, ex: 600 })) {
          return { id, listing: job.listing, lease };
        }
      }
      return null;
    },

    async accepted(id, lease) {
      if (await redis.get(key("lease", id)) !== lease) return null;
      return redis.get(key("job", id));
    },

    finish(job) {
      return redis.eval(REMOVE, [queue, key("job", job.id), key("lease", job.id), key("listing", job.listing.id)], [job.id]);
    },
  };
}
