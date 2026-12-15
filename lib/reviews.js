const SAVE_CORRECTION = [
  "if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 1 then",
  "  redis.call('RPUSH', KEYS[2], ARGV[2])",
  "  return 1",
  "end",
  "return 0",
].join("\n");

export const REVIEW_PAGE_SIZE = 200;

export function reviewStore(redis, guildId) {
  const prefix = "ddf:discord:" + guildId + ":";
  return {
    async recordEvaluation(evaluation) {
      const transaction = redis.multi();
      transaction.hset(prefix + "evaluations", { [evaluation.evaluationId]: evaluation });
      transaction.hset(prefix + "latest", { [evaluation.listingId]: evaluation.evaluationId });
      await transaction.exec();
    },

    evaluation(id) {
      return redis.hget(prefix + "evaluations", id);
    },

    async latest(listingId) {
      const id = await redis.hget(prefix + "latest", listingId);
      return id ? this.evaluation(id) : null;
    },

    async saveCorrection(correction) {
      return redis.eval(SAVE_CORRECTION, [prefix + "correction-ids", prefix + "corrections"],
        [correction.id, JSON.stringify(correction)]);
    },

    async correctionPage(offset) {
      const entries = await redis.lrange(prefix + "corrections", offset, offset + REVIEW_PAGE_SIZE);
      return {
        entries: entries.slice(0, REVIEW_PAGE_SIZE),
        next: entries.length > REVIEW_PAGE_SIZE ? offset + REVIEW_PAGE_SIZE : null,
      };
    },
  };
}
