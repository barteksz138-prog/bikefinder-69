import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { bridgeHandler } from "../api/discord-bridge.js";
import { interactionResponse, verifyDiscordRequest } from "../lib/discord-interactions.js";
import { makeEvaluation } from "../lib/discord-bot.js";
import { discordJobs } from "../lib/discord-jobs.js";
import { listingUrl } from "../lib/listing-url.js";
import { retryDelay, scrapeCooldown } from "../lib/scrape-cooldown.js";
import scrapeHandler from "../api/scrape.js";

const link = "https://www.kleinanzeigen.de/s-anzeige/rower/123456789-217-1234";
const evaluation = {
  url: link, title: "Testowy rower", verdict: "rejected", model: "model-testowy",
  reason: "Opis wskazywał inne przeznaczenie.", category: "mtb",
};
const env = { DISCORD_GUILD_ID: "12345678901234567", DISCORD_FEEDBACK_CHANNEL_ID: "feedback" };
const member = { user: { id: "reader" }, permissions: "32" };
const interaction = (type, data, extra = {}) => ({
  type, data, guild_id: env.DISCORD_GUILD_ID, channel_id: "panel", member, id: "interaction", ...extra,
});
const input = (custom_id, value) => ({ component: { type: 4, custom_id, value } });

function response() {
  const state = { headers: {} };
  return {
    state,
    setHeader(name, value) { state.headers[name.toLowerCase()] = value; return this; },
    status(code) { state.status = code; return this; },
    json(data) { state.body = data; return this; },
    send(data) { state.body = data; return this; },
  };
}

test("listing links accept short and long forms from Kleinanzeigen only", () => {
  assert.equal(listingUrl(link + "?tracking=123").url, link);
  assert.equal(listingUrl("https://kleinanzeigen.de/s-anzeige/123456789").id, "123456789");
  assert.equal(listingUrl("https://kleinanzeigen.de.evil.test/s-anzeige/123456789"), null);
  assert.equal(listingUrl("https://user@kleinanzeigen.de/s-anzeige/123456789"), null);
});

test("Discord signature binds the original body and expires", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const key = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex");
  const time = String(Math.floor(Date.now() / 1000));
  const body = Buffer.from('{"type":1}');
  const signature = sign(null, Buffer.concat([Buffer.from(time), body]), privateKey).toString("hex");
  const headers = new Headers({ "x-signature-timestamp": time, "x-signature-ed25519": signature });
  assert.equal(verifyDiscordRequest(headers, body, key), true);
  assert.equal(verifyDiscordRequest(headers, Buffer.from('{"type":2}'), key), false);
  assert.equal(verifyDiscordRequest(headers, body, key, Date.now() + 400_000), false);
  assert.equal(verifyDiscordRequest(new Headers(), body, key), false);
});

test("the two panels expose the right actions and enforce permissions", () => {
  const args = { env };
  const panel = interaction(2, { name: "panel" });
  assert.equal(interactionResponse(panel, args).data.components[0].components[0].label, "Sprawdź rower");
  assert.equal(interactionResponse({ ...panel, channel_id: "feedback" }, args)
    .data.components[0].components[0].label, "Pobierz dane");
  assert.equal(interactionResponse({ ...panel, member: { ...member, permissions: "0" } }, args).data.flags, 64);
  assert.equal(interactionResponse({ ...panel, guild_id: "foreign" }, args).data.flags, 64);
});

test("cached assessment, queueing a new link and corrections use the same flow", async () => {
  const savedEvaluation = makeEvaluation(evaluation);
  let deferred, saved, queued;
  const args = { env, defer: (work) => { deferred = work; return { type: 5 }; }, store: {
    latest: async () => savedEvaluation,
    evaluation: async () => savedEvaluation,
    saveCorrection: async (value) => { saved = value; },
  }, queueCheck: async (value) => { queued = value; return "queued"; } };

  const lookup = interaction(5, { custom_id: "bike:lookup", components: [input("url", link)] });
  assert.equal(interactionResponse(lookup, args).type, 5);
  const review = await deferred();
  assert.equal(review.embeds[0].fields[1].value, "model-testowy");
  assert.equal(review.embeds[0].fields[2].value, evaluation.reason);
  const custom_id = review.components[0].components[0].custom_id;
  assert.equal(interactionResponse(interaction(3, { custom_id }), args).type, 9);
  interactionResponse(interaction(5, {
    custom_id: custom_id.replace(":correct:", ":save:"),
    components: [input("reason", "Zła kategoria"), input("expected", "Zatwierdzony")],
  }), args);
  await deferred();
  assert.equal(saved.evaluation, savedEvaluation);
  assert.equal(saved.reason, "Zła kategoria");
  assert.equal(saved.expected, "Zatwierdzony");

  interactionResponse(lookup, { ...args, store: { latest: async () => null } });
  assert.match((await deferred()).content, /trafił do kolejki/);
  assert.equal(queued.id, "123456789");
});

test("the bridge authenticates the scanner and attaches corrections for every destination", async () => {
  const published = [];
  let persisted = 0;
  const tx = { hset() {}, async exec() { persisted++; } };
  const auth = {
    ...env, DISCORD_BOT_TOKEN: "fake", DISCORD_BRIDGE_KEY: "test-key-not-a-real-secret",
    DISCORD_DEAL_CHANNEL_ID: "10000000000000000", DISCORD_NEAR_CHANNEL_ID: "10000000000000001",
    DISCORD_UNCERTAIN_CHANNEL_ID: "10000000000000002", DISCORD_ROAD_CHANNEL_ID: "10000000000000003",
  };
  const handler = bridgeHandler({ env: auth, redisFactory: () => ({ multi: () => tx }),
    fetchImpl: async (url, options) => {
      published.push({ url, options });
      return Response.json({ id: "message" });
    } });
  const denied = response();
  await handler({ method: "POST", headers: {}, body: { action: "publish" } }, denied);
  assert.equal(denied.state.status, 401);
  assert.equal(published.length, 0);
  for (const category of ["deal", "near", "uncertain", "road"]) {
    const res = response();
    await handler({ method: "POST", headers: { authorization: "Bearer " + auth.DISCORD_BRIDGE_KEY },
      body: { action: "publish", category, evaluation, payload: { content: "Test" }, noticeId: "test-" + category },
    }, res);
    assert.equal(res.state.body.ok, true);
  }
  assert.equal(persisted, 4);
  assert.equal(new Set(published.map(({ url }) => url)).size, 4);
  for (const { options } of published) {
    const data = JSON.parse(options.body);
    assert.deepEqual(data.allowed_mentions, { parse: [] });
    assert.match(data.components[0].components[0].custom_id, /^bike:correct:/);
    assert.equal(data.enforce_nonce, true);
  }
});

test("exports corrections only from the feedback channel", async () => {
  let deferred;
  const entries = [{ reason: "Przykładowa uwaga" }];
  const args = { env, defer: (work) => { deferred = work; }, store: {
    correctionPage: async () => ({ entries, next: 200 }),
  } };
  const download = interaction(3, { custom_id: "bike:download:0" });
  assert.equal(interactionResponse(download, args).data.flags, 64);
  interactionResponse({ ...download, channel_id: "feedback" }, args);
  const result = await deferred();
  assert.deepEqual(JSON.parse(result.file.text), entries);
  assert.equal(result.components[0].components[0].custom_id, "bike:download:200");
});

test("queued work exposes the URL to the scanner without its Discord token", async () => {
  const job = { id: "job", listing: { id: "123456789", url: link }, token: "fake" };
  const redis = {
    zrange: async () => ["job"], get: async () => job,
    set: async (_key, _lease, options) => { assert.equal(options.nx, true); return "OK"; },
  };
  const claim = await discordJobs(redis, env.DISCORD_GUILD_ID).claim();
  assert.equal(claim.listing.url, link);
  assert.equal(claim.token, undefined);
  assert.equal(typeof claim.lease, "string");
});

test("a 402 pauses outgoing requests and sends Retry-After to the browser", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return new Response("payment required", { status: 402, headers: { "Retry-After": "80" } });
  });
  const req = { method: "GET", query: { url: link } };
  for (let i = 0; i < 2; i++) {
    const res = response();
    await scrapeHandler(req, res);
    assert.equal(res.state.status, 402);
    assert.ok(Number(res.state.headers["retry-after"]) >= 79);
  }
  assert.equal(requests, 1);
  assert.equal(retryDelay(null), 21600);
  let time = 0;
  const cooldown = scrapeCooldown(null, () => time);
  await cooldown.pause(80);
  time += 81_000;
  assert.equal(await cooldown.remaining(), 0);
});
