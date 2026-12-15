import { timingSafeEqual } from "node:crypto";
import { Redis } from "@upstash/redis";
import { DISCORD_API, buttonRow, correctionButton, evaluationMessage, makeEvaluation, NO_MENTIONS } from "../lib/discord-bot.js";
import { discordJobs } from "../lib/discord-jobs.js";
import { reviewStore } from "../lib/reviews.js";
import { editReply } from "./discord-interactions.js";

const SNOWFLAKE = /^\d{17,20}$/;
const UUID = /^[\da-f-]{36}$/i;

function authorized(req, secret) {
  if (!secret || secret.length < 24) return false;
  const expected = Buffer.from("Bearer " + secret);
  const presented = Buffer.from(req.headers.authorization ?? "");
  return expected.length === presented.length && timingSafeEqual(expected, presented);
}

export function channelsFor(env) {
  return {
    deal: env.DISCORD_DEAL_CHANNEL_ID || null,
    road: env.DISCORD_ROAD_CHANNEL_ID || env.DISCORD_DEAL_CHANNEL_ID || null,
    near: env.DISCORD_NEAR_CHANNEL_ID || null,
    uncertain: env.DISCORD_UNCERTAIN_CHANNEL_ID || null,
    status: env.DISCORD_STATUS_CHANNEL_ID || env.DISCORD_DEAL_CHANNEL_ID || null,
  };
}

function reply(res, status, error) {
  return res.status(status).json({ ok: false, status, retryAfter: null, error });
}

function displayPayload(raw, evaluation, noticeId) {
  const content = typeof raw?.content === "string" ? raw.content.slice(0, 2000) : undefined;
  const embeds = Array.isArray(raw?.embeds) ? raw.embeds.slice(0, 1) : undefined;
  return {
    ...(content || embeds?.length ? { content, embeds } : evaluation ? evaluationMessage(evaluation) : {}),
    allowed_mentions: NO_MENTIONS,
    ...(evaluation ? { components: [buttonRow(correctionButton(evaluation.evaluationId))] } : {}),
    ...(typeof noticeId === "string" && /^[\da-z-]{1,25}$/i.test(noticeId)
      ? { nonce: noticeId, enforce_nonce: true } : {}),
  };
}

export function bridgeHandler({ env = process.env, redisFactory = () => Redis.fromEnv(), fetchImpl = fetch } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") return reply(res, 405, "Dozwolony tylko POST.");
    if (!authorized(req, env.DISCORD_BRIDGE_KEY)) return reply(res, 401, "Zły klucz połączenia skanera.");
    if (!SNOWFLAKE.test(env.DISCORD_GUILD_ID ?? "") || !env.DISCORD_BOT_TOKEN) {
      return reply(res, 503, "Bot Discord wymaga konfiguracji na Vercelu.");
    }
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body).length > 24_000) {
      return reply(res, 400, "Niepoprawne dane skanera.");
    }
    const channels = channelsFor(env);
    if (body.action === "config") {
      if (!SNOWFLAKE.test(channels.deal ?? "")) return reply(res, 503, "Ustaw kanał okazji na Vercelu.");
      return res.status(200).json({ ok: true, channels: {
        near: SNOWFLAKE.test(channels.near ?? ""), uncertain: SNOWFLAKE.test(channels.uncertain ?? ""),
      } });
    }

    try {
      const redis = redisFactory();
      const store = reviewStore(redis, env.DISCORD_GUILD_ID);
      if (body.action === "claim") {
        return res.status(200).json({ ok: true, job: await discordJobs(redis, env.DISCORD_GUILD_ID).claim() });
      }
      if (body.action === "complete") {
        if (!UUID.test(body.id ?? "") || !UUID.test(body.lease ?? "")) return reply(res, 400, "Niepoprawne zlecenie.");
        const jobs = discordJobs(redis, env.DISCORD_GUILD_ID);
        const job = await jobs.accepted(body.id, body.lease);
        if (!job) return reply(res, 409, "Zlecenie wygasło.");
        let result;
        if (body.evaluation) {
          const evaluation = makeEvaluation({ ...body.evaluation, url: job.listing.url });
          await store.recordEvaluation(evaluation);
          result = evaluationMessage(evaluation);
        } else {
          result = { content: String(body.error || "Ocena się nie powiodła.").slice(0, 400), allowed_mentions: NO_MENTIONS };
        }
        try {
          await editReply({ application_id: job.applicationId, token: job.token }, result);
        } finally {
          await jobs.finish(job);
        }
        return res.status(200).json({ ok: true });
      }
      if (body.action === "record") {
        await store.recordEvaluation(makeEvaluation(body.evaluation));
        return res.status(200).json({ ok: true });
      }
      if (body.action !== "publish" || !Object.hasOwn(channels, body.category)) return reply(res, 400, "Nieznana akcja.");
      const destination = channels[body.category];
      if (!SNOWFLAKE.test(destination ?? "")) return reply(res, 503, "Brak skonfigurowanego kanału.");
      const evaluation = body.category === "status" || body.test === true ? null : makeEvaluation(body.evaluation);
      if (evaluation) await store.recordEvaluation(evaluation);

      const response = await fetchImpl(DISCORD_API + "/channels/" + destination + "/messages", {
        method: "POST",
        headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify(displayPayload(body.payload, evaluation, body.noticeId)),
        signal: AbortSignal.timeout(8000),
      });
      const information = await response.json().catch(() => null);
      const retryAfter = Number(response.headers.get("retry-after")) || information?.retry_after || null;
      return res.status(200).json({ ok: response.ok, status: response.status, retryAfter,
        error: response.ok ? null : "Discord HTTP " + response.status });
    } catch (error) {
      console.error("Bike Finder bridge failure:", error?.name ?? "Error");
      return reply(res, 502, "Nie udało się wykonać akcji Discord.");
    }
  };
}

export default bridgeHandler();
